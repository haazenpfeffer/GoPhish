import { useCallback, useEffect, useRef, useState } from 'react'
import { firstFreeFish } from '../utils/avatars.ts'
import { sameName, suggestName } from '../utils/names.ts'
import { loadRoom, saveRoom, type SavedRoom } from '../utils/storage.ts'
import { acceptGuestOffer, callRoomApi, type Link, randomId, readIceList, type RoomError } from './peer.ts'
import { agedMessage, type GuestMessage, type HostMessage, parseGuestMessage, PROTOCOL_VERSION, type RefusalReason, type RosterEntry } from './protocol.ts'
import { createHostRelay, readBatches } from './relay.ts'
import { sameSecret } from './remote.ts'
import { type IceServer, randomRoomCode, type RoomReach } from './roomApi.ts'

export type RoomStatus =
  | 'closed' // phones are not in use
  | 'opening'
  | 'open'
  | 'paused' // nobody has touched the game for a long while, so the room is resting
  | 'trouble' // the room service can't be reached

/** How keenly to watch for phones wanting to join. */
export type RoomPace = 'fast' | 'slow' | 'paused'

/**
 * Whether the optional Cloudflare relay can be used (experimental):
 *   ready        passes are being handed out
 *   not-set-up   its two values have not been added in Netlify's settings
 *   refused      the values are there but Cloudflare rejected them
 *   unreachable  Cloudflare did not answer
 *   limit        today's allowance of passes is used up (see turn.ts)
 * Null until the host screen has asked, which it only does with "far" reach.
 */
export type TurnStatus = 'ready' | 'not-set-up' | 'refused' | 'unreachable' | 'limit'

export interface RoomHost {
  /** The code phones type to join, or null when no room is open. */
  code: string | null
  status: RoomStatus
  /** A sentence explaining what is wrong, when status is "trouble". */
  problem: string | null
  roster: RosterEntry[]
  /** Phone tokens in seating order once a game has started (late arrivals are added at the end); empty in the lobby. */
  seats: string[]
  /** State of the optional Cloudflare relay; null when it has not been asked about. */
  turn: TurnStatus | null
  /**
   * True when a newer tab or window of this browser has taken the room over
   * (status is then "trouble", with a sentence saying so). Reloading this page takes it back.
   */
  elsewhere: boolean
  /**
   * Take someone out of the room, by their public id. Mid-game their seat is
   * emptied (kept in its place), so they can't come back until the next game.
   */
  remove: (id: string) => void
  /**
   * Fix the seating (the current roster order) as a game starts. With `only`,
   * just those phones are seated and everyone else comes off the list (pass
   * the connected ones, so a phone that left without saying goodbye is not
   * given a seat). Returns the seated tokens, in seating order.
   */
  takeSeats: (only?: readonly string[]) => string[]
  /** Let everyone back into a lobby, ready for a new game. */
  clearSeats: () => void
  /** Send every phone away and empty the list, for a new group (each phone is told, and can join again). */
  clearRoom: () => void
  send: (token: string, message: HostMessage) => void
  /** The host remote (src/net/remote.ts): whether a phone is paired as one, and whether it is connected right now. */
  remote: { paired: boolean; online: boolean }
  /** Send the host remote its view. The last one is kept, so a remote that reconnects gets it at once. */
  sendRemote: (message: HostMessage) => void
  /** Sign the host remote out: it is told, and must be paired again (with a fresh QR code) to come back. */
  unpairRemote: () => void
}

/** Phone messages for the game itself (not the host remote's). */
export type PlayerMessage = Exclude<GuestMessage, { t: 'remote' } | { t: 'control' }>

interface Options {
  /** Whether players join by phone. Turning it off closes the room. */
  enabled: boolean
  /** Asked before each look at the mailbox. */
  pace: () => RoomPace
  /** How phones may reach this host screen. Anything but "near" is experimental. */
  reach: RoomReach
  /** Milliseconds since anyone last did anything in the game. */
  idle: () => number
  /**
   * Decide whether a phone may come in. Return null to admit it. `known` is true for a
   * phone already on the list (reconnecting); `headcount` is how many are listed besides it.
   */
  admit: (phone: { token: string; name: string; known: boolean; headcount: number }) => RefusalReason | null
  onMessage: (token: string, message: PlayerMessage) => void
  /**
   * The one-time key in the Host remote window's QR code, while that window
   * is open; null while it is closed, so no new remote can pair.
   */
  pairKey: string | null
  /** A phone has just paired as the host remote, with the key. */
  onPaired: () => void
  /** A request from the paired host remote. */
  onControl: (message: Extract<GuestMessage, { t: 'control' }>) => void
}

const FAST_POLL_MS = 2000
const SLOW_POLL_MS = 6000
const RESTING_POLL_MS = 3000
const TROUBLE_POLL_MS = 6000
// With a relayed phone connected, the mailbox is the game's phone line, so it is checked much more often.
const RELAY_POLL_MS = 1000
const RELAY_QUIET_POLL_MS = 2500
const RELAY_QUIET_AFTER_MS = 2 * 60_000
/** A relayed phone is waiting on something: visit the mailbox almost at once. */
const SOON_MS = 120
/** Ask for a fresh Cloudflare pass this often; each one lasts two hours. */
const ICE_REFRESH_MS = 60 * 60_000
/** A phone that connects but never says who it is gets dropped after this long. */
const HELLO_TIMEOUT_MS = 10_000
/** A connection made for a phone's offer is given up if it has not opened by then. */
const ABANDON_MS = 30_000
/**
 * At most this many of those half-made connections at once. A browser allows a
 * few hundred per page, and anyone who sees the room code can post offers, so
 * offers beyond this are dropped (an honest phone simply tries again).
 */
const MAX_HALF_OPEN = 30
/** How often the lobby is tidied and the "last seen" times are saved. */
const SWEEP_MS = 15_000
/** A phone that left a lobby without saying goodbye comes off the list after this long. */
export const LOBBY_GRACE_MS = 90_000
/** Held by the one tab of this browser that runs the room (see "one tab hosts" below). */
const TAB_LOCK = 'gone-phishin:tv-room'

const randomInt = (max: number) => crypto.getRandomValues(new Uint32Array(1))[0]! % max

function freshRoom(): SavedRoom {
  return { code: randomRoomCode(randomInt), hostKey: randomId(24), roster: [], seats: [] }
}

type Entry = SavedRoom['roster'][number]
type IsOnline = (token: string) => boolean

/**
 * The room without one phone: off the list, and mid-game its seat emptied.
 * A seat is emptied, never taken out, so the seating order never shifts under
 * a game in progress. (A real token is never empty, so no phone matches an
 * emptied seat, and the phone can't come back until the seats are cleared for
 * the next game.)
 */
export function withoutPhone(room: SavedRoom, token: string): SavedRoom {
  return {
    ...room,
    roster: room.roster.filter((p) => p.token !== token),
    seats: room.seats.map((t) => (t === token ? '' : t)),
  }
}

/**
 * Tidy a lobby: phones that have been gone for longer than LOBBY_GRACE_MS (a
 * tab closed without leaving, last week's guests) come off the list. A game in
 * progress is left alone: a player whose phone drops keeps their seat and
 * score, shown grayed out. Returns the same object when nothing changes.
 */
export function tidyLobby(room: SavedRoom, online: IsOnline, lastSeen: (token: string) => number, now: number): SavedRoom {
  if (room.seats.length > 0) return room
  const roster = room.roster.filter((p) => online(p.token) || now - lastSeen(p.token) < LOBBY_GRACE_MS)
  return roster.length === room.roster.length ? room : { ...room, roster }
}

/**
 * Whether a joining phone's name is already taken by someone else in the room
 * (ignoring capitals). Returns a free name to suggest instead ("Dana2"), or null
 * when the name is free. `except` is a listed token whose name doesn't count:
 * the phone itself, or the disconnected entry it is taking over.
 */
export function nameClash(roster: readonly Entry[], name: string, except: readonly string[]): string | null {
  const others = roster.filter((p) => !except.includes(p.token)).map((p) => p.name)
  return others.some((other) => sameName(other, name)) ? suggestName(name, others) : null
}

/**
 * A new phone joining a lobby under the name of someone listed but not
 * connected is almost always that same person, back from another browser or a
 * private tab. Returns the token of that left-behind entry, so the newcomer can
 * take its place instead of leaving a ghost to be seated; null if there is none.
 */
export function ghostOf(roster: readonly Entry[], name: string, online: IsOnline): string | null {
  return roster.find((p) => !online(p.token) && sameName(p.name, name))?.token ?? null
}

/** When a saved entry's phone was last connected (stored with the room, so a later visit can tell). */
function savedSeen(entry: Entry): number | null {
  const seen = (entry as Entry & { seen?: unknown }).seen
  return typeof seen === 'number' && Number.isFinite(seen) ? seen : null
}

/**
 * The room this host screen had open, if any, with the people who have long gone taken
 * off its lobby. Fills `seen` with when each listed phone was last connected.
 */
function reopenRoom(seen: Map<string, number>, now: number): SavedRoom {
  const saved = loadRoom()
  if (!saved) return freshRoom()
  // Rooms saved before this was recorded count as just seen, so nobody is dropped by mistake.
  for (const p of saved.roster) seen.set(p.token, Math.min(savedSeen(p) ?? now, now))
  return tidyLobby(saved, () => false, (token) => seen.get(token) ?? now, now)
}

function explain(error: unknown): string {
  const reason = (error as Partial<RoomError>)?.reason
  if (!navigator.onLine) return 'This device is offline, so phones can’t join until it’s back online.'
  if (reason === 'offline') return 'Can’t reach the Gone Phishin’ site, so phones can’t join right now. Check this device’s internet connection.'
  if (reason === 'http-404' || reason === 'http-405') {
    return 'Joining by phone doesn’t work at this address. It needs the site running on Netlify, or locally with npm run dev.'
  }
  return `Something went wrong on the Gone Phishin’ site (${reason ?? 'unknown'}). Trying again…`
}

/**
 * The host screen's side of phone play: keeps a room open, watches the mailbox for
 * phones that want to join, and holds a direct line to each one.
 *
 * Phones only play. The instructor runs the game from the host screen itself,
 * or from their own phone paired as the host remote (remote.ts): it reaches
 * the room the same way, but says hello as the remote, is never on the list
 * of players, and only ever asks for what the host screen's own keys do.
 */
export function useRoomHost(options: Options): RoomHost {
  /** When each listed phone was last connected, by token. Saved with the room. */
  const lastSeen = useRef(new Map<string, number>())
  const [room, setRoom] = useState<SavedRoom | null>(() => (options.enabled ? reopenRoom(lastSeen.current, Date.now()) : null))
  /** Connected phones by token; the value says whether that phone is on the site relay. */
  const [online, setOnline] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [status, setStatus] = useState<RoomStatus>(room ? 'opening' : 'closed')
  const [problem, setProblem] = useState<string | null>(null)
  const [turn, setTurn] = useState<TurnStatus | null>(null)
  /** True once another tab of this browser has taken the room over. */
  const [elsewhere, setElsewhere] = useState(false)

  // The latest values, readable from timers and connection callbacks.
  const latest = useRef(options)
  latest.current = options
  const roomRef = useRef(room)
  roomRef.current = room

  /** Open lines by phone token. */
  const links = useRef(new Map<string, Link>())
  /** Which token each line belongs to, once the phone has introduced itself. */
  const owners = useRef(new Map<Link, string>())
  const answers = useRef<{ peer: string; sdp: string }[]>([])
  /** Passes for the optional Cloudflare relay, and when they were fetched. */
  const ice = useRef<{ servers: IceServer[]; at: number }>({ servers: [], at: 0 })
  /** Brings the next look at the mailbox forward. Set while a room is open. */
  const checkSoon = useRef<(() => void) | null>(null)
  /** Connections made for phones' offers that have not opened yet, each with a way to give up on it. */
  const halfOpen = useRef(new Set<{ abandon: () => void }>())
  /** The last snapshot sent to each phone, so one that reconnects can be given it again at once. */
  const lastState = useRef(new Map<string, { message: HostMessage; at: number }>())
  /** False once another tab has taken the room: this one then stops saving it. */
  const holding = useRef(true)
  /** The host remote's line, while it is connected, and the last view sent to it. */
  const remoteLine = useRef<Link | null>(null)
  const lastRemote = useRef<{ message: HostMessage; at: number } | null>(null)
  const [remoteOnline, setRemoteOnline] = useState(false)

  const isOnline = (token: string) => links.current.has(token)

  /** Save the room, noting that every connected phone was seen just now. */
  const persist = (next: SavedRoom) => {
    if (!holding.current) return
    const now = Date.now()
    for (const token of links.current.keys()) lastSeen.current.set(token, now)
    saveRoom({ ...next, roster: next.roster.map((p) => ({ ...p, seen: lastSeen.current.get(p.token) ?? now })) })
  }
  const persistRef = useRef(persist)
  persistRef.current = persist

  const update = useCallback((change: (room: SavedRoom) => SavedRoom) => {
    setRoom((current) => {
      if (!current) return current
      const next = change(current)
      if (next === current) return current
      persistRef.current(next)
      roomRef.current = next
      return next
    })
  }, [])

  const refreshOnline = () => setOnline(new Map([...links.current].map(([token, link]) => [token, link.relayed])))

  const dropAllLinks = () => {
    remoteLine.current?.close()
    remoteLine.current = null
    setRemoteOnline(false)
    for (const link of [...owners.current.keys()]) link.close()
    relay.current?.closeAll() // relayed phones that had not introduced themselves yet
    for (const pending of [...halfOpen.current]) pending.abandon()
    halfOpen.current.clear()
    links.current.clear()
    owners.current.clear()
    setOnline(new Map())
  }

  /** Forget what was kept for phones that are no longer on the list. */
  const forget = (tokens: Iterable<string>) => {
    for (const token of tokens) {
      lastState.current.delete(token)
      lastSeen.current.delete(token)
    }
  }

  // ---- a phone's line ------------------------------------------------------

  const refuse = (link: Link, reason: RefusalReason, suggest?: string) => {
    link.send({ v: PROTOCOL_VERSION, t: 'refused', reason, ...(suggest ? { suggest } : {}) } satisfies HostMessage)
    window.setTimeout(() => link.close(), 300)
  }

  const handleHello = (link: Link, message: Extract<GuestMessage, { t: 'join' }>) => {
    const current = roomRef.current
    // The host remote's line never becomes a player's.
    if (!current || link === remoteLine.current) return
    // One line speaks for one phone. An honest phone never says hello under a second
    // token on the same line; ignoring it stops one line from filling the room with made-up players.
    const owner = owners.current.get(link)
    if (owner && owner !== message.token) return
    const known = current.roster.some((p) => p.token === message.token)
    // Someone back in the lobby from another browser takes over their old, disconnected place.
    const ghost = !known && current.seats.length === 0 ? ghostOf(current.roster, message.name, isOnline) : null
    const refusal = latest.current.admit({
      token: message.token,
      name: message.name,
      known,
      headcount: current.roster.length - (known || ghost ? 1 : 0),
    })
    if (refusal) return refuse(link, refusal)
    // Two people may not share a name (only a newcomer, or a phone renaming itself in the lobby, is checked).
    const renaming = known && current.seats.length === 0
    if (!known || renaming) {
      const suggest = nameClash(current.roster, message.name, [message.token, ...(ghost ? [ghost] : [])])
      if (suggest) return refuse(link, 'name-taken', suggest)
    }

    // A phone that reconnects replaces its old line.
    const previous = links.current.get(message.token)
    if (previous && previous !== link) {
      owners.current.delete(previous)
      previous.close()
      // The old line may have died quietly while the game moved on. Who is connected
      // has not changed, so no fresh snapshot would follow: send the newest one now.
      const last = lastState.current.get(message.token)
      if (last) link.send(agedMessage(last.message, Date.now() - last.at))
    }
    links.current.set(message.token, link)
    owners.current.set(link, message.token)
    lastSeen.current.set(message.token, Date.now())
    if (ghost) forget([ghost])

    update((r) => {
      const inLobby = r.seats.length === 0
      // Two players must never share a fish: a fish someone else has is swapped for the first free one.
      const fishFor = (except: string | null) => {
        const taken = r.roster.filter((p) => p.token !== message.token && p.token !== except).map((p) => p.fish)
        return taken.includes(message.fish) ? firstFreeFish(taken) : message.fish
      }
      if (r.roster.some((p) => p.token === message.token)) {
        // Name and fish can still be changed in the lobby, not mid-game.
        return inLobby
          ? { ...r, roster: r.roster.map((p) => (p.token === message.token ? { ...p, name: message.name, fish: fishFor(null) } : p)) }
          : r
      }
      const entry = { token: message.token, id: randomId(8), name: message.name, fish: fishFor(ghost) }
      if (ghost && r.roster.some((p) => p.token === ghost)) {
        // Same place in the line.
        return { ...r, roster: r.roster.map((p) => (p.token === ghost ? entry : p)) }
      }
      // Someone arriving after the start gets a seat at the end; the game adds them at 0 points.
      return { ...r, roster: [...r.roster, entry], seats: inLobby ? r.seats : [...r.seats, message.token] }
    })
    refreshOnline()
  }

  /**
   * The host remote says hello: with the token it paired with before (it is
   * reconnecting), or with the key from the QR code, accepted only while the
   * Host remote window is open. One remote at a time: a new one signs the old one out.
   */
  const handleRemoteHello = (link: Link, message: Extract<GuestMessage, { t: 'remote' }>) => {
    const current = roomRef.current
    // A player's line can't turn into the remote.
    if (!current || owners.current.has(link)) return
    const known = current.remote !== undefined && sameSecret(current.remote, message.token)
    const key = latest.current.pairKey
    const pairing = !known && key !== null && sameSecret(key, message.key)
    if (!known && !pairing) return refuse(link, 'remote-expired')
    const previous = remoteLine.current
    if (previous && previous !== link) {
      // The same remote on a fresh line replaces its old one quietly; a newly paired phone signs the old remote out.
      if (pairing) refuse(previous, 'replaced')
      else previous.close()
    }
    remoteLine.current = link
    setRemoteOnline(true)
    // The newest view at once (the game may have moved on while the line was down).
    const last = lastRemote.current
    if (last) link.send(agedMessage(last.message, Date.now() - last.at))
    if (pairing) {
      update((r) => ({ ...r, remote: message.token }))
      latest.current.onPaired()
    }
  }

  /** Forget the paired remote (it must be paired again, with a fresh QR code). */
  const forgetRemote = () => {
    remoteLine.current = null
    lastRemote.current = null
    setRemoteOnline(false)
    update((r) => {
      if (r.remote === undefined) return r
      const { remote: _gone, ...rest } = r
      return rest
    })
  }

  const linkEvents = {
    onOpen: (link: Link) => {
      window.setTimeout(() => {
        if (!owners.current.has(link) && link !== remoteLine.current) link.close()
      }, HELLO_TIMEOUT_MS)
    },
    onMessage: (text: string, link: Link) => {
      const message = parseGuestMessage(text)
      if (!message) {
        // Malformed, or from an older or newer copy of the site: dropped, and noted for anyone debugging.
        console.warn('Gone Phishin’: dropped a message a phone sent that the game can’t read.')
        return
      }
      if (message.t === 'join') return handleHello(link, message)
      if (message.t === 'remote') return handleRemoteHello(link, message)
      if (link === remoteLine.current) {
        if (message.t === 'control') latest.current.onControl(message)
        // "Stop being the remote", from the remote itself.
        if (message.t === 'bye') {
          forgetRemote()
          window.setTimeout(() => link.close(), 150)
        }
        return
      }
      const token = owners.current.get(link)
      if (token && message.t !== 'control') latest.current.onMessage(token, message)
    },
    onClose: (link: Link) => {
      if (link === remoteLine.current) {
        remoteLine.current = null
        setRemoteOnline(false)
        return
      }
      const token = owners.current.get(link)
      owners.current.delete(link)
      if (token && links.current.get(token) === link) {
        links.current.delete(token)
        lastSeen.current.set(token, Date.now())
        refreshOnline()
      }
    },
  }
  const events = useRef(linkEvents)
  events.current = linkEvents

  // Phones on the site relay (experimental) appear as lines too, so everything above treats them alike.
  const relay = useRef<ReturnType<typeof createHostRelay> | null>(null)
  relay.current ??= createHostRelay(
    {
      onOpen: (link) => events.current.onOpen(link),
      onMessage: (text, link) => events.current.onMessage(text, link),
      onClose: (link) => events.current.onClose(link),
    },
    () => checkSoon.current?.(),
  )

  // ---- watching the mailbox -------------------------------------------------

  const code = room?.code ?? null
  const hostKey = room?.hostKey ?? null
  useEffect(() => {
    // While another tab has the room, this one leaves the mailbox alone.
    if (!code || !hostKey || elsewhere) return
    const hub = relay.current!
    let stopped = false
    let timer = 0
    let checking = false
    let again = false

    const later = (ms: number) => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void check(), ms)
    }
    checkSoon.current = () => {
      if (stopped) return
      if (checking) again = true
      else later(SOON_MS)
    }

    const check = async () => {
      if (stopped || checking) return
      const pace = latest.current.pace()
      // A hidden tab or a long-idle game doesn't need the mailbox: look again shortly.
      if (document.hidden || pace === 'paused') {
        if (pace === 'paused') setStatus('paused')
        return later(RESTING_POLL_MS)
      }

      const reach = latest.current.reach
      const far = reach !== 'near'
      // Switching the relay off hangs up on the phones that were using it.
      if (!far) {
        if (hub.active > 0) hub.closeAll()
        hub.reset()
      }

      checking = true
      let wait = pace === 'fast' ? FAST_POLL_MS : SLOW_POLL_MS
      const outgoing = answers.current.splice(0)
      const relayed = far ? hub.outgoing(Date.now()) : null
      const askForPass = reach === 'far' && (ice.current.at === 0 || Date.now() - ice.current.at > ICE_REFRESH_MS)
      try {
        const reply = await callRoomApi({
          op: 'host',
          code,
          hostKey,
          answers: outgoing,
          ...(relayed ? { reach, down: relayed.down, drop: relayed.drop } : {}),
          ...(askForPass ? { ice: true } : {}),
        })
        if (stopped) return
        setStatus('open')
        setProblem(null)
        relayed?.settle()
        if (askForPass) {
          const servers = readIceList(reply.ice)
          ice.current = { servers, at: Date.now() }
          const why = reply.turn
          setTurn(servers.length > 0 ? 'ready' : why === 'refused' || why === 'unreachable' || why === 'limit' ? why : 'not-set-up')
        }

        const offers = (Array.isArray(reply.offers) ? (reply.offers as { peer: string; sdp: string }[]) : []).slice(
          0,
          Math.max(0, MAX_HALF_OPEN - halfOpen.current.size),
        )
        // Answering an offer takes a moment (up to 2.5 s), so they are all answered at once.
        await Promise.all(
          offers.map(async (offer) => {
            const pending = { abandon: () => {}, opened: false }
            try {
              const { answer, abandon } = await acceptGuestOffer(
                offer.sdp,
                {
                  onOpen: (link) => {
                    pending.opened = true
                    halfOpen.current.delete(pending)
                    events.current.onOpen(link)
                  },
                  onMessage: (text, link) => events.current.onMessage(text, link),
                  onClose: (link) => events.current.onClose(link),
                },
                reach === 'far' ? ice.current.servers : [],
              )
              if (stopped) return abandon()
              answers.current.push({ peer: offer.peer, sdp: answer })
              if (pending.opened) return
              // A phone that never finishes connecting must not leave its connection behind.
              pending.abandon = abandon
              halfOpen.current.add(pending)
              window.setTimeout(() => {
                if (halfOpen.current.delete(pending)) abandon()
              }, ABANDON_MS)
            } catch {
              // A garbled offer; the phone will simply try again.
            }
          }),
        )
        if (stopped) return

        if (far) {
          hub.receive(readBatches(reply.up), Array.isArray(reply.boxes) ? (reply.boxes as string[]).filter((b) => typeof b === 'string') : [], Date.now())
          if (hub.active > 0) wait = latest.current.idle() < RELAY_QUIET_AFTER_MS ? RELAY_POLL_MS : RELAY_QUIET_POLL_MS
        }
        // A phone is waiting on these, so deliver them right away.
        if (answers.current.length > 0 || (far && hub.pending)) wait = SOON_MS
      } catch (error) {
        if (stopped) return
        answers.current.unshift(...outgoing)
        if ((error as Partial<RoomError>)?.reason === 'code-taken') {
          // Another host screen is using this code. Take a fresh one.
          update((r) => ({ ...r, code: randomRoomCode(randomInt) }))
          return
        }
        setStatus('trouble')
        setProblem(explain(error))
        wait = TROUBLE_POLL_MS
      } finally {
        checking = false
      }
      if (again) wait = Math.min(wait, SOON_MS)
      again = false
      later(wait)
    }
    void check()

    return () => {
      stopped = true
      checkSoon.current = null
      window.clearTimeout(timer)
      // Relayed phones belong to the room that just went away.
      hub.reset()
    }
  }, [code, hostKey, update, elsewhere])

  // Changing how phones may reach the host screen takes effect on the next look, so look now.
  const reach = options.reach
  useEffect(() => {
    if (reach !== 'far') {
      ice.current = { servers: [], at: 0 }
      setTurn(null)
    }
    checkSoon.current?.()
  }, [reach])

  // Closing the page drops every line; phones notice and reconnect by themselves.
  useEffect(() => dropAllLinks, [])

  // ---- tidying the lobby ------------------------------------------------------

  // Now and then: take phones that left the lobby without a goodbye off the list, and save
  // when the connected ones were last seen (so a later visit can tell who has long gone).
  useEffect(() => {
    if (!code) return
    const sweep = () => {
      const current = roomRef.current
      if (!current || !holding.current) return
      const now = Date.now()
      for (const token of links.current.keys()) lastSeen.current.set(token, now)
      const tidy = tidyLobby(current, isOnline, (token) => lastSeen.current.get(token) ?? now, now)
      if (tidy !== current) {
        forget(current.roster.filter((p) => !tidy.roster.includes(p)).map((p) => p.token))
        update((r) => tidyLobby(r, isOnline, (token) => lastSeen.current.get(token) ?? now, now))
      } else if (links.current.size > 0) {
        persistRef.current(current)
      }
    }
    const timer = window.setInterval(sweep, SWEEP_MS)
    // Leaving the page is the last chance to note who was here.
    const onHide = () => {
      if (roomRef.current) persistRef.current(roomRef.current)
    }
    window.addEventListener('pagehide', onHide)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('pagehide', onHide)
    }
    // `isOnline` and `forget` only read refs.
  }, [code, update])

  // ---- one tab hosts -----------------------------------------------------------

  // Two tabs (or the installed app and a tab) of one browser share the saved room. If both
  // ran it, each phone would land on whichever looked in the mailbox first. So the room
  // follows the newest tab: it takes a browser lock, and a tab that loses it steps aside.
  const enabled = options.enabled
  useEffect(() => {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
    if (!enabled || !locks) return // browsers without locks carry on as before
    let finished = false
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    locks
      .request(TAB_LOCK, { steal: true }, () => {
        if (!finished) {
          holding.current = true
          setElsewhere(false)
        }
        return held
      })
      .catch((error: unknown) => {
        // Taken by a newer tab. Any other refusal (a browser set to keep no site data says
        // "SecurityError") means no lock can be had here, so this tab carries on as before.
        if (finished || (error as { name?: unknown } | null)?.name !== 'AbortError') return
        holding.current = false
        setElsewhere(true)
      })
    return () => {
      finished = true
      release()
    }
  }, [enabled])

  useEffect(() => {
    if (!elsewhere) return
    // Hang up without a word: the phones reconnect by themselves and reach the other tab.
    dropAllLinks()
    setStatus('trouble')
    setProblem('Gone Phishin’ was opened in another tab or window on this device, so the room moved there. Reload this page to bring it back here.')
  }, [elsewhere])

  // ---- opening and closing follow the "join by phone" choice -----------------

  useEffect(() => {
    const current = roomRef.current
    if (enabled && !current) {
      // Normally there is no saved room here; there is one when another tab has it open.
      const opened = reopenRoom(lastSeen.current, Date.now())
      saveRoom(opened)
      roomRef.current = opened
      setRoom(opened)
      setStatus('opening')
      setProblem(null)
    } else if (!enabled && current) {
      // A room that moved to another tab is that tab's to close.
      if (holding.current) {
        // Tell the mailbox, so the code is free again at once. If this fails the room simply expires.
        void callRoomApi({ op: 'close', code: current.code, hostKey: current.hostKey }).catch(() => {})
        for (const link of [...links.current.values(), ...(remoteLine.current ? [remoteLine.current] : [])]) {
          link.send({ v: PROTOCOL_VERSION, t: 'refused', reason: 'removed' } satisfies HostMessage)
        }
        saveRoom(null)
      }
      window.setTimeout(dropAllLinks, 200)
      roomRef.current = null
      setRoom(null)
      setStatus('closed')
      setProblem(null)
    }
    // `dropAllLinks` only touches refs, so it is safe to leave out of the list.
  }, [enabled])

  // ---- controls --------------------------------------------------------------

  const remove = useCallback(
    (id: string) => {
      const entry = roomRef.current?.roster.find((p) => p.id === id)
      if (!entry) return
      const link = links.current.get(entry.token)
      if (link) refuse(link, 'removed')
      forget([entry.token])
      update((r) => withoutPhone(r, entry.token))
    },
    // `forget` and `refuse` only read refs.
    [update],
  )

  const takeSeats = useCallback(
    (only?: readonly string[]) => {
      const roster = roomRef.current?.roster ?? []
      const seats = roster.filter((p) => !only || only.includes(p.token)).map((p) => p.token)
      const left = roster.filter((p) => !seats.includes(p.token))
      // Anyone left out is told the game has started without them; they can join the next one.
      for (const p of left) {
        const link = links.current.get(p.token)
        if (link) refuse(link, 'started')
      }
      forget(left.map((p) => p.token))
      update((r) => ({ ...r, roster: only ? r.roster.filter((p) => seats.includes(p.token)) : r.roster, seats }))
      return seats
    },
    // `forget` and `refuse` only read refs.
    [update],
  )

  /** Back to a lobby: anyone who has been gone a while comes off the list straight away. */
  const clearSeats = useCallback(
    () =>
      update((r) => {
        if (r.seats.length === 0) return r
        const now = Date.now()
        return tidyLobby({ ...r, seats: [] }, isOnline, (token) => lastSeen.current.get(token) ?? now, now)
      }),
    // `isOnline` only reads refs.
    [update],
  )

  const clearRoom = useCallback(
    () => {
      const roster = roomRef.current?.roster ?? []
      for (const p of roster) {
        const link = links.current.get(p.token)
        if (link) refuse(link, 'cleared')
      }
      forget(roster.map((p) => p.token))
      update((r) => ({ ...r, roster: [], seats: [] }))
    },
    // `forget` and `refuse` only read refs.
    [update],
  )

  const send = useCallback((token: string, message: HostMessage) => {
    if (message.t === 'state') lastState.current.set(token, { message, at: Date.now() })
    links.current.get(token)?.send(message)
  }, [])

  const sendRemote = useCallback((message: HostMessage) => {
    lastRemote.current = { message, at: Date.now() }
    remoteLine.current?.send(message)
  }, [])

  const unpairRemote = useCallback(
    () => {
      const line = remoteLine.current
      if (line) refuse(line, 'removed')
      forgetRemote()
    },
    // `refuse` and `forgetRemote` only read refs and `update`.
    [update],
  )

  return {
    code,
    status,
    problem,
    // Fields picked one by one: the saved "last seen" time must not reach the phones, or
    // change the roster (and so resend every snapshot) each time it is refreshed.
    roster: (room?.roster ?? []).map((p) => ({
      token: p.token,
      id: p.id,
      name: p.name,
      fish: p.fish,
      online: online.has(p.token),
      relayed: online.get(p.token) === true,
    })),
    seats: room?.seats ?? [],
    turn,
    elsewhere,
    remove,
    takeSeats,
    clearSeats,
    clearRoom,
    send,
    remote: { paired: room?.remote !== undefined, online: remoteOnline },
    sendRemote,
    unpairRemote,
  }
}
