import { useCallback, useEffect, useRef, useState } from 'react'
import { loadPhoneIdentity, loadRemoteIdentity, savePhoneIdentity, saveRemoteIdentity } from '../utils/storage.ts'
import { callRoomApi, canLinkDirectly, type Link, randomId, readIceList, type RoomError, startGuestLink } from './peer.ts'
import { type GuestMessage, type HostMessage, type PhoneState, PROTOCOL_VERSION, type RefusalReason } from './protocol.ts'
import type { RemoteState } from './remote.ts'
import { openGuestRelay } from './relay.ts'
import { type IceServer, isRoomReach, type RoomReach } from './roomApi.ts'

export type GuestStatus =
  | 'idle' // not trying to join
  | 'connecting' // first attempt
  | 'online'
  | 'reconnecting' // was online, lost the line, trying again
  | 'failed' // gave up; the player can retry
  | 'refused' // the host screen said no

/**
 * How this phone's messages reach the host screen:
 *   direct  straight from device to device (the usual way, on the same Wi-Fi)
 *   turn    a direct-style link passing through the Cloudflare relay
 *   relay   the slower site relay, through the mailbox
 */
export type GuestRoute = 'direct' | 'turn' | 'relay'

const ANSWER_POLL_MS = 700
const ANSWER_WAIT_MS = 20_000
const OPEN_WAIT_MS = 12_000
/** When the relay is there to fall back on, don't wait as long for a direct link that isn't coming. */
const OPEN_WAIT_WITH_FALLBACK_MS = 5_000
/** How long a relayed phone waits for the host screen's first reply. */
const RELAY_WAIT_MS = 15_000
const MAX_ATTEMPTS = 6
/** A fast-relay pass is reused for this long before asking for a new one (each lasts two hours). */
const PASS_KEPT_MS = 45 * 60_000
/**
 * When no fresh pass is given (the room's or the day's share is used up), an older one is
 * still used while it has a good while left to run.
 */
const PASS_USABLE_MS = 100 * 60_000
/** Where this tab keeps its fast-relay pass, so a page reload reuses it instead of taking another. */
const PASS_KEY = 'gone-phishin:turn-pass:v1'
/** Tabs of this browser tell each other on this channel which one is playing (see "Two tabs on one phone" below). */
const TABS_CHANNEL = 'gone-phishin-phone-tabs'

// Keyed by plain text rather than by RefusalReason, so a reason added to the protocol
// later still works here: until it has its own sentence, the general one below is shown.
const REFUSALS: Partial<Record<string, string>> = {
  full: 'This room is full: 24 players is the most a game can take. Pair up with someone near you and play on their phone.',
  started: 'The game started while this phone was away. Join again to play from here, starting at 0 points.',
  removed: 'The instructor closed the room or removed you from it.',
  cleared: 'That game is over, and the room has been cleared for a new one. Join again to play.',
  'name-taken': 'Someone in this room already has that name. Pick another one.',
  'name-blocked': 'That name isn’t allowed. Pick another one.',
  'remote-expired': 'This remote code has expired. On the host screen, open Host remote again and scan the new code.',
  replaced: 'Another phone is now the host remote. To use this one instead, open Host remote on the host screen and scan the code again.',
}

/** Why the host screen turned this phone away, and the name it suggests instead (for a name that is taken). */
export interface Refusal {
  reason: RefusalReason
  suggest: string | null
}

type Pass = { room: string; servers: IceServer[]; at: number }

function loadPass(): Pass | null {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(PASS_KEY) ?? 'null') as Partial<Pass> | null
    if (!saved || typeof saved.room !== 'string' || typeof saved.at !== 'number') return null
    const servers = readIceList(saved.servers)
    return servers.length > 0 ? { room: saved.room, servers, at: saved.at } : null
  } catch {
    return null
  }
}

function savePass(pass: Pass): void {
  try {
    window.sessionStorage.setItem(PASS_KEY, JSON.stringify(pass))
  } catch {
    // Not kept: the next reload just asks for another.
  }
}

/** A tab's claim to be the one playing: when it was made, and a random name for the tab (to settle a tie). */
export interface TabClaim {
  at: number
  tab: string
}

/**
 * Whether another tab's claim came after this tab's own, so this tab should step aside.
 * An older one was only slow to arrive (a busy or waking tab), and this tab's own claim
 * reaches that tab too: if both stepped aside, neither would play.
 */
export function claimIsNewer(theirs: { at?: unknown; tab?: unknown }, mine: TabClaim): boolean {
  const at = typeof theirs.at === 'number' ? theirs.at : 0
  return at > mine.at || (at === mine.at && String(theirs.tab) > mine.tab)
}

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms))

/** An error carrying a short reason the retry logic below understands. */
const problemOf = (reason: string) => Object.assign(new Error(reason), { reason })

/** Who this phone is in the room: a player, or the instructor's host remote (src/net/remote.ts). */
type Identity =
  | { kind: 'player'; code: string; token: string; name: string; fish: string }
  | { kind: 'remote'; code: string; token: string; key: string }

/** The first message on every line: who this phone is. */
function helloFor(who: Identity): GuestMessage {
  return who.kind === 'player'
    ? { v: PROTOCOL_VERSION, t: 'join', token: who.token, name: who.name, fish: who.fish }
    : { v: PROTOCOL_VERSION, t: 'remote', token: who.token, key: who.key }
}

/**
 * A phone's side of phone-controller play: joins a room, keeps the line to
 * the host screen alive (reconnecting after the screen locks or the Wi-Fi blips) and
 * exposes the latest snapshot the host screen sent. The host remote uses it
 * too (`joinAsRemote`), and gets its own view (`remote`) instead.
 *
 * The line is a direct one whenever that is possible. If the host screen has the
 * experimental "phones away from this Wi-Fi" option on and no direct line can
 * be made, the phone switches to the site relay by itself.
 */
export function useRoomGuest() {
  const [status, setStatus] = useState<GuestStatus>('idle')
  const [problem, setProblem] = useState<string | null>(null)
  const [state, setState] = useState<PhoneState | null>(null)
  /** The host remote's view, when this phone is the remote. */
  const [remote, setRemote] = useState<RemoteState | null>(null)
  /** The route of the live line, or the one being tried while connecting. */
  const [route, setRoute] = useState<GuestRoute | null>(null)
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  /** Once the direct line has failed in this room, reconnecting goes straight to the relay. */
  const preferRelay = useRef(false)
  /** The fast-relay pass this phone was last given, so reconnecting (or reloading) doesn't use up another. */
  const [savedPass] = useState(loadPass) // read once, when the page opens
  const pass = useRef<Pass | null>(savedPass)
  /** How this tab tells other tabs of this browser that it is the one playing. */
  const tabs = useRef<BroadcastChannel | null>(null)
  /** When this tab last said so, and a random name for it (to settle claims made in the same millisecond). */
  const claim = useRef<TabClaim>({ at: 0, tab: '' })
  claim.current.tab ||= randomId(8)

  const link = useRef<Link | null>(null)
  /** Goes up every time a new attempt starts, so an older attempt knows to stop. */
  const attempt = useRef(0)
  const identity = useRef<Identity | null>(null)
  const wasOnline = useRef(false)
  const statusRef = useRef(status)
  statusRef.current = status

  const connect = useCallback(async () => {
    const who = identity.current
    if (!who) return
    const code = who.code
    const mine = ++attempt.current
    const current = () => mine === attempt.current

    link.current?.close()
    link.current = null
    setProblem(null)
    // Any other tab of this browser that joined as this same phone steps aside (see "Two tabs on one phone").
    claim.current.at = Date.now()
    tabs.current?.postMessage({ t: 'mine', token: who.token, room: code, at: claim.current.at, tab: claim.current.tab })

    const hello = helloFor(who)

    /** Act on something the host screen sent. */
    const onHostMessage = (text: string) => {
      if (!current()) return
      let message: HostMessage
      try {
        message = JSON.parse(text) as HostMessage
      } catch {
        return
      }
      if (message.t === 'state') {
        wasOnline.current = true
        setState(message.state)
        setStatus('online')
      } else if (message.t === 'remote') {
        wasOnline.current = true
        setRemote(message.state)
        setStatus('online')
      } else if (message.t === 'refused') {
        attempt.current++ // stop retrying
        setProblem(REFUSALS[message.reason] ?? 'The host didn’t let this phone in.')
        setRefusal({ reason: message.reason, suggest: typeof message.suggest === 'string' ? message.suggest : null })
        setStatus('refused')
      }
    }

    /** Losing the line that was in use means starting over. */
    const onLost = (lost: Link) => {
      if (current() && link.current === lost && statusRef.current !== 'refused') void connect()
    }

    /** Make the direct line. Throws with a reason when it can't be done. */
    const connectDirectly = async (relayServers: IceServer[], openWait: number) => {
      if (!canLinkDirectly()) throw problemOf('no-direct')
      let opened: (() => void) | null = null
      const open = new Promise<void>((resolve) => (opened = resolve))
      const peer = randomId(16)
      // 1. Prepare a line and post the offer to the room's mailbox.
      const prepared = await startGuestLink(
        { onOpen: () => opened?.(), onMessage: onHostMessage, onClose: (lost) => onLost(lost) },
        relayServers,
      )
      try {
        if (!current()) throw problemOf('stale')
        await callRoomApi({ op: 'offer', code, peer, sdp: prepared.offer })

        // 2. Wait for the host screen's answer.
        let answer: string | null = null
        for (const until = Date.now() + ANSWER_WAIT_MS; Date.now() < until && current(); ) {
          const reply = await callRoomApi({ op: 'answer', code, peer })
          if (typeof reply.sdp === 'string') {
            answer = reply.sdp
            break
          }
          await sleep(ANSWER_POLL_MS)
        }
        if (!current()) throw problemOf('stale')
        if (!answer) throw problemOf('no-answer')
        await prepared.accept(answer)

        // 3. Wait for the line to open, then say who this phone is.
        const inTime = await Promise.race([open.then(() => true), sleep(openWait).then(() => false)])
        if (!current()) throw problemOf('stale')
        if (!inTime) throw problemOf('no-route')
      } catch (error) {
        prepared.link.close() // hang up the half-made line
        throw error
      }
      link.current = prepared.link
      prepared.link.send(hello)
      // Find out whether the line goes device to device or through the Cloudflare relay.
      void prepared.route().then((found) => {
        if (link.current === prepared.link) setRoute(found)
      })
    }

    /** Use the site relay (experimental): slower, but it works from any connection. */
    const connectThroughRelay = async () => {
      let heard: (() => void) | null = null
      const firstReply = new Promise<boolean>((resolve) => (heard = () => resolve(true)))
      let gone: (() => void) | null = null
      const hungUp = new Promise<boolean>((resolve) => (gone = () => resolve(false)))
      const relay = openGuestRelay({
        code,
        peer: randomId(16),
        events: {
          onOpen: () => {},
          onMessage: (text) => {
            heard?.()
            onHostMessage(text)
          },
          onClose: (lost) => {
            gone?.()
            onLost(lost)
          },
        },
      })
      relay.send(hello)
      const answered = await Promise.race([firstReply, hungUp, sleep(RELAY_WAIT_MS).then(() => false)])
      if (!current() || !answered) {
        relay.close()
        throw problemOf(current() ? 'no-answer' : 'stale')
      }
      link.current = relay
      preferRelay.current = true
    }

    for (let tries = 1; current(); tries++) {
      setStatus(wasOnline.current ? 'reconnecting' : 'connecting')
      try {
        // Ask the room how it can be reached. An ordinary room allows the direct line only.
        const kept = pass.current && pass.current.room === code && Date.now() - pass.current.at < PASS_KEPT_MS ? pass.current : null
        const knock = await callRoomApi({ op: 'knock', code, ...(kept ? { ice: false } : {}) }).catch((error: unknown) => {
          // For the minute or two a new version takes to roll out, the service may not know this question yet.
          if ((error as Partial<RoomError>)?.reason === 'bad-request') return {} as Record<string, unknown>
          throw error
        })
        if (!current()) return
        const reach: RoomReach = isRoomReach(knock.reach) ? knock.reach : 'near'

        let useRelay = reach === 'relay' || (reach === 'far' && (preferRelay.current || !canLinkDirectly()))
        if (!useRelay) {
          setRoute('direct')
          try {
            const fresh = readIceList(knock.ice)
            if (fresh.length > 0) {
              pass.current = { room: code, servers: fresh, at: Date.now() }
              savePass(pass.current)
            }
            const older = pass.current && pass.current.room === code && Date.now() - pass.current.at < PASS_USABLE_MS ? pass.current : null
            const relayServers = reach === 'far' ? (fresh.length > 0 ? fresh : (older?.servers ?? [])) : []
            await connectDirectly(relayServers, reach === 'far' ? OPEN_WAIT_WITH_FALLBACK_MS : OPEN_WAIT_MS)
            return
          } catch (error) {
            // Found the host screen's mailbox but no path to the host screen itself: that is what the relay is for.
            const reason = (error as Partial<RoomError>)?.reason
            if (!current() || reach !== 'far' || reason !== 'no-route') throw error
            useRelay = true
          }
        }
        setRoute('relay')
        await connectThroughRelay()
        return
      } catch (error) {
        if (!current()) return
        const reason = (error as Partial<RoomError>)?.reason
        if (reason === 'no-room') {
          setProblem(
            // Already in this room earlier: the host screen has closed it, the code isn't wrong.
            wasOnline.current
              ? `The host screen has closed room ${code}. Ask the host to open the game on the host screen again, then try again.`
              : `There’s no open room with the code ${code}. Check the code on the host screen.`,
          )
          setStatus('failed')
          return
        }
        if (reason === 'no-direct') {
          setProblem('The game needs a direct connection to the host screen, and this browser can’t make one. Try another browser on this phone.')
          setStatus('failed')
          return
        }
        if (tries >= MAX_ATTEMPTS) {
          setProblem(
            reason === 'no-route'
              ? 'This phone found the room but couldn’t connect to the host screen. Try switching this phone between Wi-Fi and mobile data, then try again.'
              : reason === 'no-answer'
                ? 'The host screen didn’t answer. Check that the game is still open on the host screen, then try again.'
                : 'Couldn’t reach the Gone Phishin’ site. Check this phone’s internet connection, then try again.',
          )
          setStatus('failed')
          return
        }
        await sleep(Math.min(6000, 800 * tries))
      }
    }
  }, [])

  /** Join (or re-join) a room with a name and a fish. */
  const join = useCallback(
    (code: string, name: string, fish: string) => {
      // The token is this phone's private id; keeping it lets the host screen recognize the phone when it reconnects.
      const token = loadPhoneIdentity().token ?? randomId(24)
      identity.current = { kind: 'player', code, token, name, fish }
      savePhoneIdentity({ token, name, fish, room: code })
      setRefusal(null)
      wasOnline.current = false
      preferRelay.current = false
      void connect()
    },
    [connect],
  )

  /**
   * Connect as the host remote. `key` is the one-time key from the QR code;
   * empty when this phone paired before and is only coming back (its own
   * saved token is what the host screen recognizes then).
   */
  const joinAsRemote = useCallback(
    (code: string, key: string) => {
      // Its own token, never the player one: a phone can be in the game and be the remote in another tab.
      const token = loadRemoteIdentity().token ?? randomId(24)
      identity.current = { kind: 'remote', code, token, key }
      saveRemoteIdentity({ token, room: code })
      setRefusal(null)
      wasOnline.current = false
      preferRelay.current = false
      void connect()
    },
    [connect],
  )

  const send = useCallback((message: GuestMessage) => link.current?.send(message), [])

  /**
   * Change name or fish while waiting in the lobby, over the line already open
   * (a fresh "join" from a phone the host screen knows counts as a change).
   */
  const rename = useCallback((name: string, fish: string) => {
    const who = identity.current
    if (!who || who.kind !== 'player' || !link.current) return
    identity.current = { ...who, name, fish }
    savePhoneIdentity({ token: who.token, name, fish, room: who.code })
    link.current.send({ v: PROTOCOL_VERSION, t: 'join', token: who.token, name, fish } satisfies GuestMessage)
  }, [])

  /** Drop the line and connect again from scratch (the "Reconnect" button), trying the direct line first. */
  const retry = useCallback(() => {
    preferRelay.current = false
    void connect()
  }, [connect])

  /** Walk away from the room: hang up and forget it, so this phone doesn't rejoin by itself. */
  const leave = useCallback(() => {
    attempt.current++
    // Say goodbye first, so the host screen can take this phone off its list straight away.
    const line = link.current
    line?.send({ v: PROTOCOL_VERSION, t: 'bye' } satisfies GuestMessage)
    window.setTimeout(() => line?.close(), 150)
    link.current = null
    const who = identity.current
    if (who?.kind === 'player') savePhoneIdentity({ token: who.token, name: who.name, fish: who.fish })
    if (who?.kind === 'remote') saveRemoteIdentity({ token: who.token })
    identity.current = null
    wasOnline.current = false
    preferRelay.current = false
    setState(null)
    setRemote(null)
    setProblem(null)
    setRefusal(null)
    setRoute(null)
    setStatus('idle')
  }, [])

  // Two tabs on one phone (the QR code scanned twice, a tab left from last time) share the
  // saved identity, and the host screen keeps one line per phone: each tab's hello would knock the
  // other off, which would reconnect and knock the first off, forever. So the tab that
  // connects last plays, and the other steps aside until the player wants it back.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel(TABS_CHANNEL)
    tabs.current = channel
    channel.onmessage = (event: MessageEvent) => {
      const data = event.data as { t?: unknown; token?: unknown; room?: unknown; at?: unknown; tab?: unknown } | null
      const who = identity.current
      if (data?.t !== 'mine' || !who || data.token !== who.token || data.room !== who.code) return
      if (!claimIsNewer(data, claim.current)) return // only a claim made after this tab's own counts
      attempt.current++ // stop any attempt under way
      const line = link.current
      link.current = null
      line?.close() // no goodbye: that would take the player out of the lobby
      wasOnline.current = false
      setState(null)
      setRemote(null)
      setRoute(null)
      setProblem(
        who.kind === 'remote'
          ? 'The host remote is open in another tab, so this tab has stepped aside. Tap Try again to use it here instead.'
          : 'This phone joined the game in another tab, so this tab has stepped aside. Tap Try again to play from this tab instead.',
      )
      setStatus('failed')
    }
    return () => {
      channel.close()
      tabs.current = null
    }
  }, [])

  // Coming back to the tab (unlocking the phone) is the moment to repair a dead line.
  useEffect(() => {
    const onVisible = () => {
      const dead = !link.current?.open
      if (document.visibilityState === 'visible' && dead && identity.current && statusRef.current !== 'refused') {
        void connect()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [connect])

  // Leaving the page hangs up.
  useEffect(
    () => () => {
      attempt.current++
      link.current?.close()
    },
    [],
  )

  return { status, problem, refusal, state, remote, route, join, joinAsRemote, rename, send, retry, leave }
}
