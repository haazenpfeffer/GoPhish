/**
 * The site relay (experimental): a slower stand-in for the direct link, for
 * a phone that cannot reach the host screen directly. That is typical on mobile data,
 * where the phone company's network blocks incoming connections.
 *
 * Nothing is kept running for it. Each side simply visits the room's mailbox
 * (roomApi.ts) every second or so: the phone drops off what it wants to say
 * and picks up the newest snapshot; the host screen does the reverse during its normal
 * check-in. Both ends are wrapped as a `Link`, the same shape as a direct
 * line, so the rest of the app cannot tell the difference.
 *
 * Every visit to the mailbox is a call to the Netlify function and uses a
 * little of the site's monthly allowance, which is why both ends slow down
 * when nothing is happening and stop entirely when the page is hidden.
 *
 * What passes through is exactly what the direct line would carry: the
 * phone's requests (its first one includes its private token, which the
 * mailbox deletes as soon as the host screen has collected it) and the host screen's
 * snapshots. Nothing secret is in them: each phone is only ever sent what it may see.
 */
import { callRoomApi, type Link, type LinkEvents, type RoomError } from './peer.ts'
import type { RelayBatch, RelayBox } from './roomApi.ts'

type RoomCall = (body: Record<string, unknown>) => Promise<Record<string, unknown>>

// ---- phone side --------------------------------------------------------------

/** How soon after the player does something their message leaves the phone. */
const SEND_DELAY_MS = 120
/** Look often just after this phone acted, to see the result quickly. */
const AFTER_SEND_POLL_MS = 900
const AFTER_SEND_WINDOW_MS = 6_000
/** While the game is moving. */
const ACTIVE_POLL_MS = 2_000
const ACTIVE_WINDOW_MS = 90_000
/** While nothing has changed for a while (a quiet lobby, a break). */
const QUIET_POLL_MS = 4_000
/** While the phone is locked or showing another app: just wait, without calling. */
const HIDDEN_WAIT_MS = 3_000
/** Say "still here" at least this often, so the host screen can tell a phone has gone. */
const HEARTBEAT_MS = 12_000
/** Give up after this many failed visits in a row; the phone then reconnects from scratch. */
const MAX_FAILURES = 5
const MAX_QUEUE = 30

/**
 * Phone side: a line to the host screen through the mailbox.
 *
 * `canWait` picks out messages that are not worth a visit of their own (the
 * "where I'm hovering" updates); only the newest of those is kept and it
 * rides along with the next visit.
 */
export function openGuestRelay(options: {
  code: string
  /** A fresh random id for this connection. Only this phone and the host screen know it. */
  peer: string
  events: LinkEvents
  canWait?: (message: unknown) => boolean
  /** Replaceable for tests. */
  call?: RoomCall
}): Link {
  const { code, peer, events } = options
  const call = options.call ?? callRoomApi

  let closed = false
  let busy = false
  let kicked = false
  let opened = false
  let timer: ReturnType<typeof setTimeout> | undefined
  /** Messages waiting to go, oldest first. */
  let queue: string[] = []
  /** The newest "can wait" message, if any. */
  let waiting: string | null = null
  /** The batch being delivered. It keeps its number until it has arrived, so a retry is not counted twice. */
  let sending: { seq: number; up: string[] } | null = null
  let seq = 0
  /** The number of the newest box this phone has seen. */
  let have = 0
  let failures = 0
  let lastDelivery = 0
  let lastActed = 0
  let lastNews = Date.now()

  const hidden = () => typeof document !== 'undefined' && document.hidden
  const schedule = (ms: number) => {
    clearTimeout(timer)
    timer = setTimeout(() => void visit(), ms)
  }
  const onVisible = () => {
    if (!hidden() && !closed && !busy) schedule(0)
  }

  const shut = (sayGoodbye: boolean) => {
    if (closed) return
    closed = true
    clearTimeout(timer)
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
    // Anything not yet sent (typically "I'm leaving") goes out in one last delivery.
    if (sayGoodbye && queue.length > 0) void call({ op: 'relay', code, peer, have, seq: ++seq, up: queue }).catch(() => {})
    events.onClose(link)
  }

  /** One visit to the mailbox: drop off, pick up, decide when to come back. */
  const visit = async () => {
    if (closed) return
    if (busy) {
      kicked = true
      return
    }
    if (hidden()) return schedule(HIDDEN_WAIT_MS)

    busy = true
    if (!sending && (queue.length > 0 || waiting !== null || Date.now() - lastDelivery >= HEARTBEAT_MS)) {
      // An empty batch is the "still here" signal.
      sending = { seq: ++seq, up: waiting !== null ? [waiting, ...queue] : queue }
      queue = []
      waiting = null
    }
    try {
      const reply = await call({ op: 'relay', code, peer, have, ...(sending ?? {}) })
      if (closed) return
      failures = 0
      if (sending) {
        lastDelivery = Date.now()
        sending = null
      }
      if (!opened) {
        opened = true
        events.onOpen(link)
      }
      if (typeof reply.seq === 'number' && reply.seq > have && Array.isArray(reply.messages)) {
        have = reply.seq
        lastNews = Date.now()
        for (const text of reply.messages) {
          if (typeof text === 'string') events.onMessage(text, link)
          if (closed) return
        }
      }
      if (reply.closed === true) return shut(false)
    } catch (error) {
      if (closed) return
      const reason = (error as Partial<RoomError>)?.reason
      // The room has gone, the relay was switched off, or the connection is hopeless.
      if (reason === 'no-room' || reason === 'no-relay' || ++failures >= MAX_FAILURES) return shut(false)
    } finally {
      busy = false
    }

    if (kicked || queue.length > 0) {
      kicked = false
      return schedule(SEND_DELAY_MS)
    }
    const now = Date.now()
    if (now - lastActed < AFTER_SEND_WINDOW_MS) return schedule(AFTER_SEND_POLL_MS)
    schedule(now - Math.max(lastNews, lastActed) < ACTIVE_WINDOW_MS ? ACTIVE_POLL_MS : QUIET_POLL_MS)
  }

  const link: Link = {
    send(message) {
      if (closed) return
      const text = JSON.stringify(message)
      if (options.canWait?.(message)) {
        waiting = text
        return
      }
      if (queue.length >= MAX_QUEUE) queue.shift()
      queue.push(text)
      lastActed = Date.now()
      if (busy) kicked = true
      else schedule(SEND_DELAY_MS)
    },
    close: () => shut(true),
    get open() {
      return !closed
    },
    relayed: true,
  }

  // Unlocking the phone is the moment to catch up.
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
  schedule(SEND_DELAY_MS)
  return link
}

// ---- host screen side -----------------------------------------------------------------

/** A relayed phone that has said nothing for this long is treated as gone. */
export const RELAY_SILENT_MS = 40_000
/** How long a "the host screen hung up" note stays in the mailbox for a phone to find. */
const NOTE_KEPT_MS = 60_000
/** A gap this long between the host screen's own visits says nothing about the phones. */
const CHECK_GAP_MS = 8_000
/** More relayed phones than a full game needs (24 players), with room for reconnects. */
const MAX_RELAY_LINKS = 32
const MAX_TRACKED = 48

interface RelayPeer {
  id: string
  link: Link | null
  /** The number of the newest batch taken from this phone. */
  lastSeq: number
  heard: number
  /** The newest message of each kind, waiting to be (or already) left in the phone's box. */
  latest: Map<string, string>
  /** Goes up with every change; `sent` is the version last left in the mailbox. */
  version: number
  sent: number
  boxSeq: number
  closedAt: number | null
}

export interface HostRelay {
  /** Hand in what the host screen's check-in collected. */
  receive(batches: readonly RelayBatch[], boxes: readonly string[], now: number): void
  /** What to leave in the mailbox on the next check-in. Call `settle` once it has been delivered. */
  outgoing(now: number): { down: RelayBox[]; drop: string[]; settle: () => void }
  /** How many relayed phones are connected. */
  readonly active: number
  /** True when something is waiting to be left in the mailbox. */
  readonly pending: boolean
  closeAll(): void
  /** Forget everything without telling anyone (the room itself has gone). */
  reset(): void
}

/**
 * host screen side: turns what relayed phones leave in the mailbox into `Link`s that
 * behave like direct lines. `wake` is called when a link has something to
 * send, so the host screen can visit the mailbox sooner.
 *
 * A link here keeps only the newest message of each kind (`t`). That suits
 * what the host screen sends, which is always a complete, fresh picture: an older
 * snapshot that was never collected is simply replaced.
 */
export function createHostRelay(events: LinkEvents, wake: () => void): HostRelay {
  const peers = new Map<string, RelayPeer>()
  /** Boxes found in the mailbox that belong to nobody this host screen knows (left from before a page refresh). */
  const orphans = new Set<string>()
  let lastCheck = 0

  const track = (id: string, now: number, closed: boolean): RelayPeer => {
    const peer: RelayPeer = {
      id,
      link: null,
      lastSeq: 0,
      heard: now,
      latest: new Map(),
      version: closed ? 1 : 0,
      sent: 0,
      boxSeq: 0,
      closedAt: closed ? now : null,
    }
    if (!closed) {
      const link: Link = {
        send(message) {
          if (peer.closedAt !== null) return
          const kind = String((message as { t?: unknown } | null)?.t ?? '')
          peer.latest.set(kind, JSON.stringify(message))
          peer.version++
          wake()
        },
        close() {
          if (peer.closedAt !== null) return
          peer.closedAt = Date.now()
          peer.version++
          events.onClose(link)
          wake()
        },
        get open() {
          return peer.closedAt === null
        },
        relayed: true,
      }
      peer.link = link
    }
    peers.set(id, peer)
    return peer
  }

  const liveCount = () => [...peers.values()].filter((p) => p.closedAt === null).length

  return {
    receive(batches, boxes, now) {
      // After a pause in the host screen's own visits (its tab was hidden), give every phone a fresh start on the silence clock.
      if (lastCheck !== 0 && now - lastCheck > CHECK_GAP_MS) for (const peer of peers.values()) peer.heard = now
      lastCheck = now

      // Each phone's batches in their own order; phones in the order they first spoke
      // (the first to join a room hosts it, so arrival order matters).
      const firstSpoke = new Map<string, number>()
      for (const batch of batches) firstSpoke.set(batch.peer, Math.min(batch.at, firstSpoke.get(batch.peer) ?? Infinity))
      const ordered = [...batches].sort((a, b) =>
        a.peer === b.peer ? a.seq - b.seq : firstSpoke.get(a.peer)! - firstSpoke.get(b.peer)! || (a.peer < b.peer ? -1 : 1),
      )
      for (const batch of ordered) {
        let peer = peers.get(batch.peer)
        if (!peer) {
          // A connection starts with batch number 1. Anything else is a phone
          // carrying on from before this page was refreshed: tell it to start over.
          if (batch.seq !== 1 || liveCount() >= MAX_RELAY_LINKS) {
            if (peers.size < MAX_TRACKED) track(batch.peer, now, true)
            continue
          }
          peer = track(batch.peer, now, false)
          events.onOpen(peer.link!)
        }
        if (peer.closedAt !== null || batch.seq <= peer.lastSeq) continue
        peer.lastSeq = batch.seq
        peer.heard = now
        for (const text of batch.messages) {
          if (peer.closedAt !== null) break
          events.onMessage(text, peer.link!)
        }
      }

      for (const peer of peers.values()) {
        if (peer.closedAt === null && now - peer.heard > RELAY_SILENT_MS) peer.link?.close()
      }
      for (const id of boxes) if (!peers.has(id)) orphans.add(id)
    },

    outgoing(now) {
      const down: RelayBox[] = []
      const drop = [...orphans]
      const delivered: [RelayPeer, number][] = []
      for (const peer of peers.values()) {
        if (peer.closedAt !== null && now - peer.closedAt > NOTE_KEPT_MS) {
          drop.push(peer.id)
        } else if (peer.sent !== peer.version) {
          // Numbered as it is offered, not once the mailbox confirms it: if the confirmation is lost
          // after the box was stored, the next offer must still carry a higher number, or the
          // mailbox (which only hands over newer boxes) would keep the phone on the old one.
          peer.boxSeq++
          down.push({ peer: peer.id, seq: peer.boxSeq, messages: [...peer.latest.values()], closed: peer.closedAt !== null })
          delivered.push([peer, peer.version])
        }
      }
      return {
        down,
        drop,
        settle() {
          for (const [peer, version] of delivered) peer.sent = version
          for (const id of drop) {
            peers.delete(id)
            orphans.delete(id)
          }
        },
      }
    },

    get active() {
      return liveCount()
    },
    get pending() {
      return orphans.size > 0 || [...peers.values()].some((p) => p.sent !== p.version)
    },
    closeAll() {
      for (const peer of [...peers.values()]) peer.link?.close()
    },
    reset() {
      peers.clear()
      orphans.clear()
      lastCheck = 0
    },
  }
}

/** Read the batches out of a check-in reply, ignoring anything malformed. */
export function readBatches(value: unknown): RelayBatch[] {
  if (!Array.isArray(value)) return []
  return (value as Record<string, unknown>[]).filter(
    (b): b is Record<string, unknown> & RelayBatch =>
      typeof b === 'object' &&
      b !== null &&
      typeof b.peer === 'string' &&
      typeof b.seq === 'number' &&
      typeof b.at === 'number' &&
      Array.isArray(b.messages) &&
      b.messages.every((m) => typeof m === 'string'),
  )
}
