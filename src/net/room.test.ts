import { describe, expect, it, vi } from 'vitest'
import type { SavedRoom } from '../utils/storage.ts'
import { blobsKV, type BlobStore } from './blobsKV.ts'
import { handleRoomRequest, memoryStore, ROOM_PASSES, type TurnResult } from './roomApi.ts'
import { takeDailyPass, TURN_TTL_SECONDS } from './turn.ts'
import { claimIsNewer } from './useRoomGuest.ts'
import { ghostOf, LOBBY_GRACE_MS, nameClash, tidyLobby, withoutPhone } from './useRoomHost.ts'

// ---- the host screen's lobby list ------------------------------------------------------

const entry = (name: string, fish = 'guppy') => ({ token: `tok-${name}`, id: `id-${name}`, name, fish })
const MAYA = entry('Maya', 'koi')
const THEO = entry('Theo', 'eel')
const PRIYA = entry('Priya', 'tuna')

function lobby(seats: string[] = []): SavedRoom {
  return { code: 'BCDF', hostKey: 'host-key-0001', roster: [MAYA, THEO, PRIYA], seats }
}

const NOW = 10_000_000
const onlineOnly = (...who: { token: string }[]) => (token: string) => who.some((p) => p.token === token)
/** When each phone was last connected; anyone not listed was seen just now. */
const seenAt = (times: Record<string, number>) => (token: string) => times[token] ?? NOW

describe('tidying the lobby', () => {
  it('takes off phones that have been gone longer than the grace period', () => {
    const tidy = tidyLobby(lobby(), onlineOnly(MAYA), seenAt({ [THEO.token]: NOW - LOBBY_GRACE_MS - 1, [PRIYA.token]: NOW - 5_000 }), NOW)
    expect(tidy.roster.map((p) => p.name)).toEqual(['Maya', 'Priya'])
  })

  it('leaves a lobby alone when nobody has been gone long, returning the very same object', () => {
    const room = lobby()
    expect(tidyLobby(room, onlineOnly(MAYA), seenAt({ [THEO.token]: NOW - 20_000 }), NOW)).toBe(room)
  })

  it('clears out last session’s guests the next time the host screen is opened', () => {
    // Nobody is connected yet when the page opens; everyone was last seen a week ago.
    const weekAgo = NOW - 7 * 24 * 60 * 60_000
    expect(tidyLobby(lobby(), () => false, () => weekAgo, NOW).roster).toEqual([])
  })

  it('keeps everyone after a quick page reload, so the phones can come back', () => {
    const room = lobby()
    expect(tidyLobby(room, () => false, () => NOW - 3_000, NOW)).toBe(room)
  })

  it('never touches a game in progress: a dropped phone keeps its seat and score', () => {
    const room = lobby([MAYA.token, THEO.token, PRIYA.token])
    expect(tidyLobby(room, () => false, () => 0, NOW)).toBe(room)
  })
})

describe('taking a phone out of the room', () => {
  it('takes it off the list and, mid-game, empties its seat without moving the others', () => {
    const out = withoutPhone(lobby([MAYA.token, THEO.token, PRIYA.token]), THEO.token)
    expect(out.roster.map((p) => p.name)).toEqual(['Maya', 'Priya'])
    expect(out.seats).toEqual([MAYA.token, '', PRIYA.token])
  })
})

describe('two people with the same name', () => {
  it('suggests a free name with a number on the end', () => {
    expect(nameClash([MAYA, THEO], 'maya', ['tok-new'])).toBe('maya2')
    expect(nameClash([MAYA, entry('Maya2'), THEO], 'Maya', ['tok-new'])).toBe('Maya3')
  })

  it('lets a free name through, and a phone keep its own name', () => {
    expect(nameClash([MAYA, THEO], 'Zoe', ['tok-new'])).toBeNull()
    expect(nameClash([MAYA, THEO], 'Maya', [MAYA.token])).toBeNull()
  })

  it('keeps a suggestion inside the 16-character limit', () => {
    const long = entry('Bartholomew-Jone')
    expect(nameClash([long], 'Bartholomew-Jone', ['tok-new'])).toBe('Bartholomew-Jon2')
  })
})

describe('someone rejoining the lobby from another browser', () => {
  it('takes over the place of a disconnected entry with the same name', () => {
    expect(ghostOf([MAYA, THEO, PRIYA], 'Theo', onlineOnly(MAYA, PRIYA))).toBe(THEO.token)
    // Capitals and stray spaces don't matter.
    expect(ghostOf([MAYA, THEO, PRIYA], ' theo ', onlineOnly(MAYA, PRIYA))).toBe(THEO.token)
  })

  it('never replaces a phone that is connected, or someone with another name', () => {
    expect(ghostOf([MAYA, THEO, PRIYA], 'Theo', onlineOnly(MAYA, THEO, PRIYA))).toBeNull()
    expect(ghostOf([MAYA, THEO, PRIYA], 'Zoe', () => false)).toBeNull()
  })
})

// ---- two tabs on one phone --------------------------------------------------------------

describe('two tabs of one phone claiming the game', () => {
  it('steps aside for a tab that connected later, not for one that connected earlier', () => {
    const mine = { at: 5_000, tab: 'tab-mmmm' }
    expect(claimIsNewer({ at: 6_000, tab: 'tab-aaaa' }, mine)).toBe(true)
    // An older claim that was slow to arrive (the other tab was busy or asleep) changes nothing.
    expect(claimIsNewer({ at: 4_000, tab: 'tab-zzzz' }, mine)).toBe(false)
  })

  it('lets exactly one of two tabs play when their claims cross', () => {
    // Both tabs connect at once and each hears the other's claim after making its own.
    for (const [a, b] of [
      [{ at: 7_000, tab: 'tab-aaaa' }, { at: 7_010, tab: 'tab-bbbb' }],
      [{ at: 7_000, tab: 'tab-aaaa' }, { at: 7_000, tab: 'tab-bbbb' }], // the same millisecond
    ]) {
      const aSteps = claimIsNewer(b!, a!)
      const bSteps = claimIsNewer(a!, b!)
      expect(aSteps !== bSteps).toBe(true)
    }
  })

  it('ignores a claim without a time (from an older copy of the site)', () => {
    expect(claimIsNewer({ tab: 'tab-zzzz' }, { at: 5_000, tab: 'tab-mmmm' })).toBe(false)
  })
})

// ---- fast-relay passes per room ------------------------------------------------------

const CODE = 'BCDF'
const HOST = 'host-key-0001'
const PASS: TurnResult = { ice: [{ urls: ['turn:turn.example.com:3478'], username: 'u', credential: 'c' }] }

async function farRoom(now = 1000) {
  const kv = memoryStore()
  await handleRoomRequest({ op: 'host', code: CODE, hostKey: HOST, reach: 'far' }, kv, now)
  return kv
}

describe('fast-relay passes handed to knocking phones', () => {
  it('stop at the room’s share, however often someone knocks', async () => {
    const kv = await farRoom()
    const turn = vi.fn(async () => PASS)
    for (let i = 0; i < ROOM_PASSES; i++) {
      expect((await handleRoomRequest({ op: 'knock', code: CODE }, kv, 2000, { turn })).body).toHaveProperty('ice')
    }
    const after = await handleRoomRequest({ op: 'knock', code: CODE }, kv, 2000, { turn })
    // Still told how to reach the room (the site relay works without a pass), just not given one.
    expect(after.body).toEqual({ ok: true, reach: 'far' })
    expect(turn).toHaveBeenCalledTimes(ROOM_PASSES)
  })

  it('start counting again once the earliest passes have run out', async () => {
    const kv = await farRoom()
    const turn = vi.fn(async () => PASS)
    for (let i = 0; i < ROOM_PASSES; i++) await handleRoomRequest({ op: 'knock', code: CODE }, kv, 2000, { turn })
    const later = 2000 + TURN_TTL_SECONDS * 1000 + 1
    // The host screen keeps checking in, so the room is still open.
    await handleRoomRequest({ op: 'host', code: CODE, hostKey: HOST, reach: 'far' }, kv, later)
    expect((await handleRoomRequest({ op: 'knock', code: CODE }, kv, later, { turn })).body).toHaveProperty('ice')
  })

  it('count only passes actually handed out', async () => {
    const kv = await farRoom()
    const failing = vi.fn(async (): Promise<TurnResult> => ({ ice: null, why: 'limit' }))
    for (let i = 0; i < ROOM_PASSES + 5; i++) await handleRoomRequest({ op: 'knock', code: CODE }, kv, 2000, { turn: failing })
    // A phone that says it holds a pass is not counted either.
    for (let i = 0; i < 5; i++) await handleRoomRequest({ op: 'knock', code: CODE, ice: false }, kv, 2000, { turn: failing })
    expect((await handleRoomRequest({ op: 'knock', code: CODE }, kv, 2000, { turn: async () => PASS })).body).toHaveProperty('ice')
  })

  it('stop at the room’s share even when everyone knocks at once', async () => {
    const kv = await farRoom()
    const turn = vi.fn(async () => PASS)
    const replies = await Promise.all(
      Array.from({ length: 300 }, () => handleRoomRequest({ op: 'knock', code: CODE }, kv, 2000, { turn })),
    )
    expect(replies.filter((r) => 'ice' in r.body)).toHaveLength(ROOM_PASSES)
    expect(turn).toHaveBeenCalledTimes(ROOM_PASSES)
  })

  it('count the host screen’s own passes toward the room’s share', async () => {
    const kv = await farRoom()
    const turn = vi.fn(async () => PASS)
    for (let i = 0; i < ROOM_PASSES; i++) {
      const reply = await handleRoomRequest({ op: 'host', code: CODE, hostKey: HOST, reach: 'far', ice: true }, kv, 2000, { turn })
      expect(reply.body).toHaveProperty('ice')
    }
    const tv = await handleRoomRequest({ op: 'host', code: CODE, hostKey: HOST, reach: 'far', ice: true }, kv, 2000, { turn })
    expect(tv.body).toMatchObject({ turn: 'limit' })
    expect((await handleRoomRequest({ op: 'knock', code: CODE }, kv, 2000, { turn })).body).not.toHaveProperty('ice')
  })

  it('are counted per room', async () => {
    const kv = await farRoom()
    await handleRoomRequest({ op: 'host', code: 'GHJK', hostKey: HOST, reach: 'far' }, kv, 1000)
    const turn = async () => PASS
    for (let i = 0; i < ROOM_PASSES; i++) await handleRoomRequest({ op: 'knock', code: CODE }, kv, 2000, { turn })
    expect((await handleRoomRequest({ op: 'knock', code: 'GHJK' }, kv, 2000, { turn })).body).toHaveProperty('ice')
  })
})

// ---- the host screen's half-made connections --------------------------------------------------

/** A stand-in for the browser's connection object, enough for `acceptGuestOffer`. */
class FakeConnection {
  static made: FakeConnection[] = []
  static badOffers = false
  closed = 0
  iceGatheringState = 'complete'
  localDescription = { sdp: 'answer-sdp' }
  private listeners = new Map<string, (event: unknown) => void>()
  constructor() {
    FakeConnection.made.push(this)
  }
  addEventListener(type: string, listener: (event: unknown) => void) {
    this.listeners.set(type, listener)
  }
  async setRemoteDescription() {
    if (FakeConnection.badOffers) throw new Error('garbled offer')
  }
  async createAnswer() {
    return {}
  }
  async setLocalDescription() {}
  close() {
    this.closed++
  }
  /** The phone's line arrives, already open. */
  arrive() {
    const channel = { readyState: 'open', addEventListener: () => {}, close: () => {}, send: () => {} }
    this.listeners.get('datachannel')?.({ channel })
  }
}

describe('connections the host screen makes for phones’ offers', () => {
  const events = { onOpen: vi.fn(), onMessage: vi.fn(), onClose: vi.fn() }

  async function withFakes(run: (accept: typeof import('./peer.ts').acceptGuestOffer) => Promise<void>) {
    FakeConnection.made = []
    FakeConnection.badOffers = false
    vi.stubGlobal('RTCPeerConnection', FakeConnection)
    try {
      await run((await import('./peer.ts')).acceptGuestOffer)
    } finally {
      vi.unstubAllGlobals()
    }
  }

  it('are closed at once when the offer is garbled', async () => {
    await withFakes(async (accept) => {
      FakeConnection.badOffers = true
      await expect(accept('v=0 garbage', events)).rejects.toThrow()
      expect(FakeConnection.made[0]!.closed).toBe(1)
    })
  })

  it('are closed when given up on before the phone connects', async () => {
    await withFakes(async (accept) => {
      const { abandon } = await accept('offer-sdp', events)
      abandon()
      expect(FakeConnection.made[0]!.closed).toBe(1)
    })
  })

  it('are left alone once the phone’s line has opened', async () => {
    await withFakes(async (accept) => {
      const { abandon } = await accept('offer-sdp', events)
      FakeConnection.made[0]!.arrive()
      expect(events.onOpen).toHaveBeenCalled()
      abandon()
      expect(FakeConnection.made[0]!.closed).toBe(0)
    })
  })
})

// ---- the daily allowance and the storage it is counted in ---------------------------

describe('the day’s allowance of fast-relay passes', () => {
  it('is never overshot, even by a burst of requests', async () => {
    const kv = memoryStore()
    const taken = await Promise.all(Array.from({ length: 500 }, () => takeDailyPass(kv, 1_700_000_000_000, 150)))
    expect(taken.filter(Boolean)).toHaveLength(150)
  })
})

/**
 * A stand-in for a Netlify Blobs store that keeps an ETag (a version
 * fingerprint) per key, and lets other calls run between a read and a write,
 * as separate function calls would.
 */
function fakeBlobStore(): BlobStore {
  const data = new Map<string, { data: string; etag: string }>()
  let version = 0
  const pause = () => new Promise((resolve) => setTimeout(resolve, Math.random() * 3))
  return {
    get: async (key) => {
      await pause()
      return data.get(key)?.data ?? null
    },
    getWithMetadata: async (key) => {
      await pause()
      const entry = data.get(key)
      return entry ? { ...entry } : null
    },
    set: async (key, value, options = {}) => {
      await pause()
      const entry = data.get(key)
      if (options.onlyIfNew && entry) return { modified: false }
      if (options.onlyIfMatch !== undefined && entry?.etag !== options.onlyIfMatch) return { modified: false }
      data.set(key, { data: value, etag: `v${++version}` })
      return { modified: true }
    },
    delete: async (key) => void data.delete(key),
    list: async ({ prefix }) => ({ blobs: [...data.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }),
  }
}

describe('the Netlify storage', () => {
  it('counts every change exactly once when many land at the same moment', async () => {
    const kv = blobsKV(fakeBlobStore())
    const add = () => kv.update('count', (current) => String((Number(current) || 0) + 1))
    const results = await Promise.all(Array.from({ length: 6 }, add))
    // Each change either landed (and is counted) or gave up after too many retries: never lost or doubled.
    expect(Number(await kv.get('count'))).toBe(results.filter((r) => r !== null).length)
  })

  it('never lets a burst past a limit', async () => {
    const kv = blobsKV(fakeBlobStore())
    const results = await Promise.all(
      Array.from({ length: 40 }, () => kv.update('count', (current) => ((Number(current) || 0) < 5 ? String((Number(current) || 0) + 1) : null))),
    )
    expect(Number(await kv.get('count'))).toBeLessThanOrEqual(5)
    expect(results.filter((r) => r !== null).length).toBe(Number(await kv.get('count')))
  })
})
