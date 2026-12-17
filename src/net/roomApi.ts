/**
 * The "meeting point" that lets a phone find the host screen.
 *
 * Phones talk to the host screen directly (browser to browser). To set that link up,
 * each side has to hand the other a short block of connection details. This
 * file is the mailbox where those are dropped off and picked up:
 *
 *   1. The host screen claims a room code and checks its mailbox every few seconds.
 *   2. A phone drops an "offer" into the room's mailbox.
 *   3. The host screen picks it up and leaves an "answer" for that phone.
 *   4. The phone collects the answer. From then on the two talk directly and
 *      this mailbox is not involved in the game at all.
 *
 * Experimental, and only when the host screen has switched it on ("reach" below): a
 * phone that cannot open a direct link, typically one on mobile data, can
 * pass its game messages through this mailbox instead. That is slower (both
 * sides have to keep looking in the mailbox) and it is the only time game
 * traffic touches the server:
 *
 *   - the phone leaves numbered batches of messages for the host screen ("up");
 *   - the host screen leaves each phone a box holding the newest snapshot ("down").
 *
 * The logic is written against a tiny key/value interface so the same code
 * runs on Netlify (backed by Netlify Blobs), in local development (backed by
 * a plain in-memory map) and in the unit tests.
 */
// With its extension, because the Vite config loads this file directly (for the local stand-in).
import { TURN_TTL_SECONDS } from './turn.ts'

/** The storage this needs: text values under text keys. */
export interface KV {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
  delete(key: string): Promise<void>
  /** Every key that starts with `prefix`. */
  list(prefix: string): Promise<string[]>
  /**
   * Change a value only if nobody changed it in the meantime. `change` gets the
   * current value (null if there is none) and returns the new one, or null to
   * leave it alone. Many requests can arrive at the same moment, each its own
   * function call, so a plain read-then-write could let all of them past a
   * limit; this reads again and retries when another write got in first.
   * Returns the value written, or null if `change` said no (or it stayed too
   * busy to get a write in, which a limit should treat as no).
   */
  update(key: string, change: (current: string | null) => string | null): Promise<string | null>
}

export interface RoomReply {
  status: number
  body: Record<string, unknown>
}

/**
 * How phones may reach the host screen. The host screen chooses; phones are told when they knock.
 *   near   the direct link only, which in practice means the same Wi-Fi
 *   far    the direct link first, then Cloudflare TURN, then the site relay (Gone Phishin’s default)
 *   relay  experimental, for testing: every phone goes through the relay
 */
export type RoomReach = 'near' | 'far' | 'relay'

export function isRoomReach(value: unknown): value is RoomReach {
  return value === 'near' || value === 'far' || value === 'relay'
}

/** A helper server for making the direct link, in the shape browsers expect. */
export interface IceServer {
  urls: string[]
  username?: string
  credential?: string
}

/**
 * The outcome of asking for relay passes (see turn.ts): the servers to use,
 * or the reason there are none.
 */
export type TurnResult = { ice: IceServer[] } | { ice: null; why: 'not-set-up' | 'refused' | 'unreachable' | 'limit' }

/** Extras the mailbox can call on. Left out in local development and tests. */
export interface RoomServices {
  /** Hands out short-lived passes for a faster relay service, when one has been set up. */
  turn?: () => Promise<TurnResult>
}

/** One numbered batch of messages a relayed phone left for the host screen. */
export interface RelayBatch {
  peer: string
  seq: number
  messages: string[]
  /** When it was left, so phones that arrive together are greeted in the order they came. */
  at: number
}

/** What the host screen leaves for one relayed phone: the newest message of each kind. */
export interface RelayBox {
  peer: string
  seq: number
  messages: string[]
  /** The host screen has hung up on this phone; it should start over. */
  closed: boolean
}

/** Letters used in room codes. No vowels, so a code can never spell a word. */
export const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'
export const CODE_LENGTH = 4

/** A room whose host screen has not checked in for this long is treated as gone. */
export const ROOM_IDLE_MS = 2 * 60 * 1000
/** Offers and answers nobody collected are thrown away after this long. */
export const MESSAGE_TTL_MS = 60 * 1000
const MAX_SDP_LENGTH = 12_000
const MAX_WAITING_OFFERS = 30
// Limits for the relay, so nobody can fill the storage through it.
const MAX_UP_MESSAGES = 30
const MAX_UP_TEXT = 2_000
const MAX_DOWN_MESSAGES = 6
const MAX_DOWN_TEXT = 60_000
const MAX_RELAY_PEERS = 48
const MAX_BATCHES_PER_VISIT = 80
/** A phone sends one batch at a time and the host screen collects them all on each visit, so a pile this big means nobody is collecting. */
const MAX_BATCHES_PER_PEER = 8
/**
 * The most fast-relay passes one room hands to knocking phones while a pass
 * lasts: two for each phone of a full room (24 phones). Phones keep
 * the pass they were given (asking again after 45 minutes, and carrying on
 * with the old one while it lasts if none is given), so this stops someone
 * knocking over and over from eating the whole day's allowance (turn.ts).
 */
export const ROOM_PASSES = 48
const ROOM_PASS_WINDOW_MS = TURN_TTL_SECONDS * 1000

const CODE_PATTERN = new RegExp(`^[${CODE_LETTERS}]{${CODE_LENGTH}}$`)
const ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/

export function isRoomCode(value: unknown): value is string {
  return typeof value === 'string' && CODE_PATTERN.test(value)
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value)
}

function isSdp(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_SDP_LENGTH
}

const fail = (status: number, error: string): RoomReply => ({ status, body: { error } })
const ok = (body: Record<string, unknown> = {}): RoomReply => ({ status: 200, body: { ok: true, ...body } })

interface HostRecord {
  key: string
  seen: number
  /** Missing in records written before the relay existed; that means "near". */
  reach?: RoomReach
}
interface Parcel {
  sdp: string
  at: number
}
interface StoredBatch {
  seq: number
  messages: string[]
  at: number
}
interface StoredBox {
  seq: number
  messages: string[]
  closed: boolean
}

/** How many passes a room has handed out since `since`. */
interface PassTally {
  count: number
  since: number
}

/**
 * Count one fast-relay pass against the room's share, for a phone or the host screen
 * itself. Returns false, without counting, once the share is used up. The pass
 * is counted before it is asked for, so many requests at once can't all slip
 * under the limit; if none comes, `returnRoomPass` gives the place back.
 */
async function takeRoomPass(kv: KV, code: string, now: number): Promise<boolean> {
  const written = await kv.update(`${code}/passes`, (current) => {
    const stored = parse<PassTally>(current)
    const tally = stored && now - stored.since < ROOM_PASS_WINDOW_MS ? stored : { count: 0, since: now }
    return tally.count < ROOM_PASSES ? JSON.stringify({ count: tally.count + 1, since: tally.since } satisfies PassTally) : null
  })
  return written !== null
}

/** Give back a place counted by `takeRoomPass` when no pass came of it. */
async function returnRoomPass(kv: KV, code: string): Promise<void> {
  await kv.update(`${code}/passes`, (current) => {
    const stored = parse<PassTally>(current)
    return stored && stored.count > 0 ? JSON.stringify({ count: stored.count - 1, since: stored.since } satisfies PassTally) : null
  })
}

const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) < 1e9

function isTextList(value: unknown, maxItems: number, maxLength: number): value is string[] {
  return Array.isArray(value) && value.length <= maxItems && value.every((v) => typeof v === 'string' && v.length <= maxLength)
}

/** Batches are stored under their number, padded so they list in order. */
const batchKey = (code: string, peer: string, seq: number) => `${code}/up/${peer}/${String(seq).padStart(9, '0')}`

function parse<T>(text: string | null): T | null {
  if (!text) return null
  try {
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

async function liveHost(kv: KV, code: string, now: number): Promise<HostRecord | null> {
  const host = parse<HostRecord>(await kv.get(`${code}/host`))
  return host && now - host.seen < ROOM_IDLE_MS ? host : null
}

/**
 * Handle one request. `input` is the parsed JSON body; `now` is the current
 * time in milliseconds.
 *
 *   { op: 'host',   code, hostKey, answers?: [{ peer, sdp }] }  host screen check-in: leaves answers, collects offers
 *   { op: 'offer',  code, peer, sdp }                            phone asks to join
 *   { op: 'answer', code, peer }                                 phone collects the host screen's reply
 *   { op: 'close',  code, hostKey }                              host screen closes the room
 *
 * For the experimental relay:
 *
 *   { op: 'knock', code, ice?: false }                           phone asks how this room can be reached
 *   { op: 'relay', code, peer, have, seq?, up?: [text] }         relayed phone: leaves a batch, collects its box
 *   the host screen's check-in also takes  reach, down: [box], drop: [peer], ice: true
 *   and also returns              up: [batch], boxes: [peer], ice or turn
 */
export async function handleRoomRequest(input: unknown, kv: KV, now: number, services: RoomServices = {}): Promise<RoomReply> {
  if (typeof input !== 'object' || input === null) return fail(400, 'bad-request')
  const req = input as Record<string, unknown>
  const code = req.code
  if (!isRoomCode(code)) return fail(400, 'bad-code')

  switch (req.op) {
    case 'host': {
      if (!isId(req.hostKey)) return fail(400, 'bad-request')
      const reach: RoomReach = isRoomReach(req.reach) ? req.reach : 'near'
      const current = await liveHost(kv, code, now)
      // Someone else's host screen is using this code right now.
      if (current && current.key !== req.hostKey) return fail(409, 'code-taken')

      // A brand-new claim starts from an empty mailbox.
      if (!current) {
        for (const key of await kv.list(`${code}/`)) await kv.delete(key)
      }
      // Refresh the "host screen is here" stamp, but not on every single check-in.
      if (!current || now - current.seen > 15_000 || (current.reach ?? 'near') !== reach) {
        await kv.set(`${code}/host`, JSON.stringify({ key: req.hostKey, seen: now, reach } satisfies HostRecord))
      }

      if (Array.isArray(req.answers)) {
        for (const answer of req.answers.slice(0, MAX_WAITING_OFFERS) as Record<string, unknown>[]) {
          if (isId(answer?.peer) && isSdp(answer?.sdp)) {
            await kv.set(`${code}/answer/${answer.peer}`, JSON.stringify({ sdp: answer.sdp, at: now } satisfies Parcel))
          }
        }
      }

      // One look at everything in this room's mailbox serves the rest of the visit.
      const keys = await kv.list(`${code}/`)
      const offerPrefix = `${code}/offer/`
      const upPrefix = `${code}/up/`
      const downPrefix = `${code}/down/`

      const offers: { peer: string; sdp: string }[] = []
      for (const key of keys.filter((k) => k.startsWith(offerPrefix))) {
        const parcel = parse<Parcel>(await kv.get(key))
        await kv.delete(key)
        if (parcel && now - parcel.at < MESSAGE_TTL_MS) offers.push({ peer: key.slice(offerPrefix.length), sdp: parcel.sdp })
      }

      const upKeys = keys.filter((k) => k.startsWith(upPrefix))
      const boxPeers = new Set(keys.filter((k) => k.startsWith(downPrefix)).map((k) => k.slice(downPrefix.length)))

      if (reach === 'near') {
        // The relay is off: clear away anything it left behind.
        for (const key of upKeys) await kv.delete(key)
        for (const peer of boxPeers) await kv.delete(downPrefix + peer)
        return ok({ offers })
      }

      // Forget phones the host screen has finished with.
      const dropped = new Set(Array.isArray(req.drop) ? req.drop.slice(0, MAX_RELAY_PEERS).filter(isId) : [])
      for (const peer of dropped) {
        if (boxPeers.delete(peer)) await kv.delete(downPrefix + peer)
        for (const key of upKeys.filter((k) => k.startsWith(`${upPrefix}${peer}/`))) await kv.delete(key)
      }

      // Leave each relayed phone its newest snapshot.
      if (Array.isArray(req.down)) {
        for (const box of req.down.slice(0, MAX_RELAY_PEERS) as Record<string, unknown>[]) {
          if (!isId(box?.peer) || !isCount(box.seq) || !isTextList(box.messages, MAX_DOWN_MESSAGES, MAX_DOWN_TEXT)) continue
          const stored: StoredBox = { seq: box.seq, messages: box.messages, closed: box.closed === true }
          await kv.set(downPrefix + box.peer, JSON.stringify(stored))
          boxPeers.add(box.peer)
        }
      }

      // Collect what relayed phones left, oldest first for each phone.
      const up: RelayBatch[] = []
      for (const key of upKeys.sort().slice(0, MAX_BATCHES_PER_VISIT)) {
        const peer = key.slice(upPrefix.length).split('/')[0] ?? ''
        if (dropped.has(peer)) continue
        const batch = parse<StoredBatch>(await kv.get(key))
        await kv.delete(key)
        if (batch && now - batch.at < MESSAGE_TTL_MS) up.push({ peer, seq: batch.seq, messages: batch.messages, at: batch.at })
      }

      const body: Record<string, unknown> = { offers, up, boxes: [...boxPeers] }
      // Passes for the faster relay service, when the host screen asks and one is set up. The host screen's
      // passes come out of the room's share too, so a room can't be used to drain the day's allowance.
      if (req.ice === true && reach === 'far') {
        let turn: TurnResult = { ice: null, why: 'not-set-up' }
        if (services.turn) {
          if (await takeRoomPass(kv, code, now)) {
            turn = await services.turn().catch((): TurnResult => ({ ice: null, why: 'unreachable' }))
            if (!turn.ice) await returnRoomPass(kv, code)
          } else {
            turn = { ice: null, why: 'limit' }
          }
        }
        if (turn.ice) body.ice = turn.ice
        else body.turn = turn.why
      }
      return ok(body)
    }

    case 'knock': {
      const host = await liveHost(kv, code, now)
      if (!host) return fail(404, 'no-room')
      const reach = host.reach ?? 'near'
      const body: Record<string, unknown> = { reach }
      // A phone that still holds a pass says so (`ice: false`) and is not given another.
      // Past the room's share, the phone is simply not given one (it can still use the site relay).
      if (reach === 'far' && services.turn && req.ice !== false && (await takeRoomPass(kv, code, now))) {
        const turn = await services.turn().catch(() => null)
        if (turn?.ice) body.ice = turn.ice
        else await returnRoomPass(kv, code)
      }
      return ok(body)
    }

    case 'relay': {
      if (!isId(req.peer)) return fail(400, 'bad-request')
      const boxKey = `${code}/down/${req.peer}`
      const [host, boxText] = await Promise.all([liveHost(kv, code, now), kv.get(boxKey)])
      if (!host) return fail(404, 'no-room')
      if ((host.reach ?? 'near') === 'near') return fail(403, 'no-relay')

      // Leave a batch for the host screen. Sending the same number twice just overwrites it.
      if (req.up !== undefined) {
        if (!isCount(req.seq) || !isTextList(req.up, MAX_UP_MESSAGES, MAX_UP_TEXT)) return fail(400, 'bad-request')
        const key = batchKey(code, req.peer, req.seq)
        // Caps per phone and per room, so nobody can fill the storage with batches the host screen never collects.
        const waiting = await kv.list(`${code}/up/`)
        if (!waiting.includes(key)) {
          const mine = waiting.filter((k) => k.startsWith(`${code}/up/${req.peer}/`)).length
          if (mine >= MAX_BATCHES_PER_PEER || waiting.length >= MAX_BATCHES_PER_VISIT) return fail(429, 'busy')
        }
        await kv.set(key, JSON.stringify({ seq: req.seq, messages: req.up, at: now } satisfies StoredBatch))
      }

      // Hand over the box if it holds something this phone has not seen.
      const have = Number.isInteger(req.have) ? (req.have as number) : 0
      const box = parse<StoredBox>(boxText)
      // A phone that had a box and now has none was dropped by the host screen.
      if (!box) return ok(have > 0 ? { closed: true } : {})
      if (box.seq > have) return ok({ seq: box.seq, messages: box.messages, closed: box.closed })
      return ok(box.closed ? { closed: true } : {})
    }

    case 'offer': {
      if (!isId(req.peer) || !isSdp(req.sdp)) return fail(400, 'bad-request')
      if (!(await liveHost(kv, code, now))) return fail(404, 'no-room')
      if ((await kv.list(`${code}/offer/`)).length >= MAX_WAITING_OFFERS) return fail(429, 'busy')
      await kv.delete(`${code}/answer/${req.peer}`) // a fresh attempt must not pick up an old reply
      await kv.set(`${code}/offer/${req.peer}`, JSON.stringify({ sdp: req.sdp, at: now } satisfies Parcel))
      return ok()
    }

    case 'answer': {
      if (!isId(req.peer)) return fail(400, 'bad-request')
      const key = `${code}/answer/${req.peer}`
      const parcel = parse<Parcel>(await kv.get(key))
      if (parcel) {
        await kv.delete(key)
        if (now - parcel.at < MESSAGE_TTL_MS) return ok({ sdp: parcel.sdp })
      }
      if (!(await liveHost(kv, code, now))) return fail(404, 'no-room')
      return ok({ waiting: true })
    }

    case 'close': {
      if (!isId(req.hostKey)) return fail(400, 'bad-request')
      const current = await liveHost(kv, code, now)
      if (current && current.key !== req.hostKey) return fail(403, 'not-yours')
      for (const key of await kv.list(`${code}/`)) await kv.delete(key)
      return ok()
    }

    default:
      return fail(400, 'bad-request')
  }
}

/** A plain in-memory store, used for local development and tests. */
export function memoryStore(): KV {
  const data = new Map<string, string>()
  return {
    get: async (key) => data.get(key) ?? null,
    set: async (key, value) => void data.set(key, value),
    delete: async (key) => void data.delete(key),
    list: async (prefix) => [...data.keys()].filter((key) => key.startsWith(prefix)),
    update: async (key, change) => {
      // Nothing can run between this read and write (no await), so no other request can slip in.
      const next = change(data.get(key) ?? null)
      if (next !== null) data.set(key, next)
      return next
    },
  }
}

/** A fresh random room code. */
export function randomRoomCode(randomInt: (max: number) => number): string {
  let code = ''
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_LETTERS[randomInt(CODE_LETTERS.length)]
  return code
}
