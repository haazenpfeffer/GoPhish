import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Link, LinkEvents } from './peer.ts'
import { createHostRelay, openGuestRelay, readBatches, RELAY_SILENT_MS } from './relay.ts'
import { handleRoomRequest, type KV, memoryStore, type RoomReach, type TurnResult } from './roomApi.ts'
import { DEFAULT_DAILY_PASSES, handOutTurnPass, hasRelay, mintTurnServers, readDailyLimit, readIceServers, takeDailyPass } from './turn.ts'

const CODE = 'BCDF'
const HOST = 'host-key-0001'
const PHONE = 'phone-id-0001'
const OTHER_PHONE = 'phone-id-0002'

const TURN_SERVERS = [{ urls: ['turn:turn.example.com:3478?transport=udp'], username: 'u', credential: 'c' }]
const turnReady = async (): Promise<TurnResult> => ({ ice: TURN_SERVERS })

/** Open a room on a fresh mailbox. */
async function openRoom(reach: RoomReach, kv: KV = memoryStore(), now = 1000) {
  await handleRoomRequest({ op: 'host', code: CODE, hostKey: HOST, reach }, kv, now)
  return kv
}

describe('how a room can be reached', () => {
  it('is the direct link only unless the host screen says otherwise', async () => {
    const kv = memoryStore()
    await handleRoomRequest({ op: 'host', code: CODE, hostKey: HOST }, kv, 1000)
    expect((await handleRoomRequest({ op: 'knock', code: CODE }, kv, 2000, { turn: turnReady })).body).toEqual({ ok: true, reach: 'near' })
  })

  it('tells a knocking phone there is no such room', async () => {
    expect(await handleRoomRequest({ op: 'knock', code: CODE }, memoryStore(), 1000)).toMatchObject({ status: 404, body: { error: 'no-room' } })
  })

  it('hands out fast-relay passes only in a room that lets far-away phones in', async () => {
    const kv = await openRoom('far')
    expect((await handleRoomRequest({ op: 'knock', code: CODE }, kv, 2000, { turn: turnReady })).body).toEqual({
      ok: true,
      reach: 'far',
      ice: TURN_SERVERS,
    })
    // No fast relay set up: the phone is simply told the reach.
    expect((await handleRoomRequest({ op: 'knock', code: CODE }, kv, 2000)).body).toEqual({ ok: true, reach: 'far' })
    // "Everything through the site relay" has no use for passes.
    await handleRoomRequest({ op: 'host', code: CODE, hostKey: HOST, reach: 'relay' }, kv, 3000)
    expect((await handleRoomRequest({ op: 'knock', code: CODE }, kv, 4000, { turn: turnReady })).body).toEqual({ ok: true, reach: 'relay' })
  })

  it('does not mint another pass for a phone that says it still holds one', async () => {
    const kv = await openRoom('far')
    const turn = vi.fn(turnReady)
    expect((await handleRoomRequest({ op: 'knock', code: CODE, ice: false }, kv, 2000, { turn })).body).toEqual({ ok: true, reach: 'far' })
    expect(turn).not.toHaveBeenCalled()
    await handleRoomRequest({ op: 'knock', code: CODE }, kv, 3000, { turn })
    expect(turn).toHaveBeenCalledTimes(1)
  })

  it('gives the host screen passes when it asks, or the reason there are none', async () => {
    const kv = await openRoom('far')
    const ask = { op: 'host', code: CODE, hostKey: HOST, reach: 'far', ice: true }
    expect((await handleRoomRequest(ask, kv, 2000, { turn: turnReady })).body).toMatchObject({ ice: TURN_SERVERS })
    expect((await handleRoomRequest(ask, kv, 3000)).body).toMatchObject({ turn: 'not-set-up' })
    const refused = await handleRoomRequest(ask, kv, 4000, { turn: async () => ({ ice: null, why: 'refused' }) })
    expect(refused.body).toMatchObject({ turn: 'refused' })
    expect(refused.body.ice).toBeUndefined()
    // A room that keeps to the direct link never asks the provider.
    const turn = vi.fn(turnReady)
    await handleRoomRequest({ op: 'host', code: CODE, hostKey: HOST, ice: true }, kv, 5000, { turn })
    expect(turn).not.toHaveBeenCalled()
  })
})

describe('the relay mailbox', () => {
  it('is closed unless the host screen has switched it on', async () => {
    const kv = await openRoom('near')
    const reply = await handleRoomRequest({ op: 'relay', code: CODE, peer: PHONE, have: 0, seq: 1, up: ['hi'] }, kv, 2000)
    expect(reply).toMatchObject({ status: 403, body: { error: 'no-relay' } })
    expect(await kv.list(`${CODE}/up/`)).toEqual([])
    expect((await handleRoomRequest({ op: 'relay', code: 'XZXZ', peer: PHONE, have: 0 }, kv, 2000)).status).toBe(404)
  })

  it('carries a phone’s batches to the host screen in order, exactly once', async () => {
    const kv = await openRoom('far')
    const say = (peer: string, seq: number, up: string[]) => handleRoomRequest({ op: 'relay', code: CODE, peer, have: 0, seq, up }, kv, 2000)
    await say(PHONE, 2, ['second'])
    await say(OTHER_PHONE, 1, ['other'])
    await say(PHONE, 1, ['first', 'also first'])
    await say(PHONE, 1, ['first', 'also first']) // the same batch again, as after a lost reply

    const visit = await handleRoomRequest({ op: 'host', code: CODE, hostKey: HOST, reach: 'far' }, kv, 3000)
    expect(visit.body.up).toEqual([
      { peer: PHONE, seq: 1, messages: ['first', 'also first'], at: 2000 },
      { peer: PHONE, seq: 2, messages: ['second'], at: 2000 },
      { peer: OTHER_PHONE, seq: 1, messages: ['other'], at: 2000 },
    ])
    expect((await handleRoomRequest({ op: 'host', code: CODE, hostKey: HOST, reach: 'far' }, kv, 4000)).body.up).toEqual([])
  })

  it('hands a phone its box only when it holds something new', async () => {
    const kv = await openRoom('far')
    const leave = (seq: number, messages: string[], closed = false) =>
      handleRoomRequest({ op: 'host', code: CODE, hostKey: HOST, reach: 'far', down: [{ peer: PHONE, seq, messages, closed }] }, kv, 2000)
    const look = async (have: number) => (await handleRoomRequest({ op: 'relay', code: CODE, peer: PHONE, have }, kv, 3000)).body

    expect(await look(0)).toEqual({ ok: true }) // nothing yet
    await leave(1, ['snapshot 1'])
    expect(await look(0)).toEqual({ ok: true, seq: 1, messages: ['snapshot 1'], closed: false })
    expect(await look(1)).toEqual({ ok: true }) // already seen
    await leave(2, ['snapshot 2'])
    expect(await look(1)).toMatchObject({ seq: 2, messages: ['snapshot 2'] })
    // Another phone's id opens nothing.
    expect((await handleRoomRequest({ op: 'relay', code: CODE, peer: OTHER_PHONE, have: 0 }, kv, 3000)).body).toEqual({ ok: true })
  })

  it('tells a phone when the host screen has hung up, even after the note is cleared away', async () => {
    const kv = await openRoom('far')
    const host = (extra: Record<string, unknown>) => handleRoomRequest({ op: 'host', code: CODE, hostKey: HOST, reach: 'far', ...extra }, kv, 2000)
    const look = async (have: number) => (await handleRoomRequest({ op: 'relay', code: CODE, peer: PHONE, have }, kv, 3000)).body

    await host({ down: [{ peer: PHONE, seq: 1, messages: ['snapshot'], closed: false }] })
    await host({ down: [{ peer: PHONE, seq: 2, messages: ['snapshot'], closed: true }] })
    expect(await look(1)).toMatchObject({ seq: 2, closed: true })
    expect(await look(2)).toEqual({ ok: true, closed: true })

    expect((await host({})).body.boxes).toEqual([PHONE])
    await handleRoomRequest({ op: 'relay', code: CODE, peer: PHONE, have: 2, seq: 9, up: ['late'] }, kv, 2500)
    const cleared = await host({ drop: [PHONE] })
    expect(cleared.body).toMatchObject({ boxes: [], up: [] })
    expect(await kv.list(`${CODE}/`)).toEqual([`${CODE}/host`])
    expect(await look(2)).toEqual({ ok: true, closed: true })
  })

  it('clears everything away when the host screen switches the relay off', async () => {
    const kv = await openRoom('far')
    await handleRoomRequest({ op: 'relay', code: CODE, peer: PHONE, have: 0, seq: 1, up: ['hi'] }, kv, 2000)
    await handleRoomRequest({ op: 'host', code: CODE, hostKey: HOST, reach: 'far', down: [{ peer: OTHER_PHONE, seq: 1, messages: ['x'], closed: false }] }, kv, 2100)
    const off = await handleRoomRequest({ op: 'host', code: CODE, hostKey: HOST }, kv, 3000)
    expect(off.body).toEqual({ ok: true, offers: [] })
    expect(await kv.list(`${CODE}/`)).toEqual([`${CODE}/host`])
    expect((await handleRoomRequest({ op: 'relay', code: CODE, peer: PHONE, have: 0 }, kv, 4000)).status).toBe(403)
  })

  it('rejects malformed or oversized relay requests', async () => {
    const kv = await openRoom('far')
    const bad = [
      { op: 'relay', code: CODE, peer: 'x', have: 0 },
      { op: 'relay', code: CODE, peer: PHONE, have: 0, up: ['no number'] },
      { op: 'relay', code: CODE, peer: PHONE, have: 0, seq: 0, up: [] },
      { op: 'relay', code: CODE, peer: PHONE, have: 0, seq: 1, up: 'text' },
      { op: 'relay', code: CODE, peer: PHONE, have: 0, seq: 1, up: [42] },
      { op: 'relay', code: CODE, peer: PHONE, have: 0, seq: 1, up: ['x'.repeat(2001)] },
      { op: 'relay', code: CODE, peer: PHONE, have: 0, seq: 1, up: Array.from({ length: 31 }, () => 'x') },
    ]
    for (const request of bad) expect((await handleRoomRequest(request, kv, 2000)).status).toBe(400)
    // Boxes that don't make sense are skipped rather than stored.
    await handleRoomRequest(
      { op: 'host', code: CODE, hostKey: HOST, reach: 'far', down: [{ peer: PHONE, seq: 'one', messages: [] }, { peer: '!', seq: 1, messages: [] }, null] },
      kv,
      3000,
    )
    expect(await kv.list(`${CODE}/down/`)).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// The two ends of a relayed line, talking through a real (in-memory) mailbox.
// ---------------------------------------------------------------------------

describe('a relayed line', () => {
  let kv: KV
  let reach: RoomReach
  /** Set to make the next visit by the phone lose its reply on the way back. */
  let loseNextReply: boolean

  /** What a browser's call to the room function does, minus the network. */
  const call = async (body: Record<string, unknown>) => {
    const reply = await handleRoomRequest(body, kv, Date.now())
    if (body.op === 'relay' && loseNextReply) {
      loseNextReply = false
      throw Object.assign(new Error('lost'), { reason: 'offline' })
    }
    if (reply.status !== 200) throw Object.assign(new Error('refused'), { reason: reply.body.error })
    return reply.body
  }

  /** Everything the host screen's end reports, in order. */
  let tvLog: string[]
  let tvLinks: Link[]
  let hub: ReturnType<typeof createHostRelay>
  const newHub = () =>
    createHostRelay(
      {
        onOpen: (link) => {
          tvLinks.push(link)
          tvLog.push('open')
        },
        onMessage: (text) => tvLog.push(text),
        onClose: () => tvLog.push('close'),
      },
      () => {},
    )

  /** One check-in by the host screen. */
  const tvVisit = async () => {
    const out = hub.outgoing(Date.now())
    const reply = await call({ op: 'host', code: CODE, hostKey: HOST, reach, down: out.down, drop: out.drop })
    out.settle()
    if (reach !== 'near') hub.receive(readBatches(reply.up), reply.boxes as string[], Date.now())
  }

  /** Let time pass, with the host screen checking in every second. */
  const run = async (seconds: number) => {
    for (let i = 0; i < seconds; i++) {
      await vi.advanceTimersByTimeAsync(1000)
      await tvVisit()
    }
  }

  let phoneLog: string[]
  const phoneEvents: LinkEvents = {
    onOpen: () => phoneLog.push('open'),
    onMessage: (text) => phoneLog.push(text),
    onClose: () => phoneLog.push('close'),
  }
  const openPhone = (peer = PHONE) =>
    openGuestRelay({ code: CODE, peer, events: phoneEvents, call, canWait: (m) => (m as { t?: string }).t === 'aim' })

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
    kv = memoryStore()
    reach = 'far'
    loseNextReply = false
    tvLog = []
    tvLinks = []
    phoneLog = []
    hub = newHub()
    await tvVisit()
  })
  afterEach(() => vi.useRealTimers())

  it('carries a hello to the host screen and a snapshot back', async () => {
    const phone = openPhone()
    phone.send({ t: 'hello', name: 'Ana' })
    await run(1)
    expect(tvLog).toEqual(['open', '{"t":"hello","name":"Ana"}'])
    expect(hub.active).toBe(1)
    expect(tvLinks[0]!.relayed).toBe(true)

    tvLinks[0]!.send({ t: 'state', n: 1 })
    expect(hub.pending).toBe(true)
    await run(3)
    expect(phoneLog).toEqual(['open', '{"t":"state","n":1}'])
    expect(hub.pending).toBe(false)
    phone.close()
  })

  it('greets phones that arrive together in the order they came', async () => {
    // "phone-id-0002" sorts after "phone-id-0001" but speaks first.
    await call({ op: 'relay', code: CODE, peer: OTHER_PHONE, have: 0, seq: 1, up: ['second id, first to arrive'] })
    await vi.advanceTimersByTimeAsync(200)
    await call({ op: 'relay', code: CODE, peer: PHONE, have: 0, seq: 1, up: ['first id, second to arrive'] })
    await call({ op: 'relay', code: CODE, peer: OTHER_PHONE, have: 0, seq: 2, up: ['and again'] })
    await run(1)
    expect(tvLog).toEqual(['open', 'second id, first to arrive', 'and again', 'open', 'first id, second to arrive'])
  })

  it('keeps only the newest snapshot for a phone that has not looked yet', async () => {
    const phone = openPhone()
    phone.send({ t: 'hello' })
    await run(1)
    tvLinks[0]!.send({ t: 'state', n: 1 })
    tvLinks[0]!.send({ t: 'state', n: 2 })
    await run(3)
    tvLinks[0]!.send({ t: 'state', n: 3 })
    await run(3)
    expect(phoneLog).toEqual(['open', '{"t":"state","n":2}', '{"t":"state","n":3}'])
    phone.close()
  })

  it('still delivers a newer snapshot after the host screen lost the mailbox’s reply', async () => {
    const phone = openPhone()
    phone.send({ t: 'hello' })
    await run(1)
    tvLinks[0]!.send({ t: 'state', n: 1 })
    // The mailbox stores this box, but its reply never reaches the host screen.
    const out = hub.outgoing(Date.now())
    await call({ op: 'host', code: CODE, hostKey: HOST, reach, down: out.down, drop: out.drop })
    await vi.advanceTimersByTimeAsync(2000) // the phone collects it
    tvLinks[0]!.send({ t: 'state', n: 2 })
    await run(3)
    expect(phoneLog).toEqual(['open', '{"t":"state","n":1}', '{"t":"state","n":2}'])
    phone.close()
  })

  it('does not act twice on a batch whose reply was lost', async () => {
    const phone = openPhone()
    phone.send({ t: 'hello' })
    await run(1)
    loseNextReply = true
    phone.send({ t: 'place', cell: 1 })
    await run(8)
    expect(tvLog.filter((entry) => entry.includes('place'))).toHaveLength(1)
    phone.close()
  })

  it('lets hover updates ride along instead of making their own trips', async () => {
    const phone = openPhone()
    phone.send({ t: 'hello' })
    await run(8) // well past the "just acted" window
    const before = tvLog.length
    phone.send({ t: 'aim', cell: 1 })
    phone.send({ t: 'aim', cell: 2 })
    phone.send({ t: 'aim', cell: 3 })
    await vi.advanceTimersByTimeAsync(300)
    await tvVisit()
    expect(tvLog.slice(before)).toEqual([]) // not rushed out
    await run(3)
    expect(tvLog.slice(before)).toEqual(['{"t":"aim","cell":3}']) // and only the newest
    phone.close()
  })

  it('delivers a goodbye even though the phone hangs up straight after', async () => {
    const phone = openPhone()
    phone.send({ t: 'hello' })
    await run(1)
    phone.send({ t: 'bye' })
    phone.close()
    expect(phoneLog.at(-1)).toBe('close')
    await run(1)
    expect(tvLog).toContain('{"t":"bye"}')
  })

  it('tells a phone it was hung up on, and the refusal that came first', async () => {
    const phone = openPhone()
    phone.send({ t: 'hello' })
    await run(1)
    tvLinks[0]!.send({ t: 'refused', reason: 'full' })
    tvLinks[0]!.close()
    expect(tvLog.at(-1)).toBe('close')
    expect(hub.active).toBe(0)
    await run(3)
    expect(phoneLog).toEqual(['open', '{"t":"refused","reason":"full"}', 'close'])
    expect(phone.open).toBe(false)
  })

  it('treats a phone that has gone silent as disconnected', async () => {
    // A phone that said hello and then vanished (battery, tunnel, closed tab).
    await call({ op: 'relay', code: CODE, peer: PHONE, have: 0, seq: 1, up: ['{"t":"hello"}'] })
    await run(1)
    expect(hub.active).toBe(1)
    await run(RELAY_SILENT_MS / 1000 + 2)
    expect(tvLog.at(-1)).toBe('close')
    expect(hub.active).toBe(0)
  })

  it('keeps a quiet but present phone connected', async () => {
    const phone = openPhone()
    phone.send({ t: 'hello' })
    await run(RELAY_SILENT_MS / 1000 + 20)
    expect(hub.active).toBe(1)
    expect(tvLog).not.toContain('close')
    phone.close()
  })

  it('does not blame phones for the host screen’s own absence', async () => {
    const phone = openPhone()
    phone.send({ t: 'hello' })
    await run(1)
    // The host screen's tab is hidden for a minute; the phone keeps visiting.
    await vi.advanceTimersByTimeAsync(60_000)
    await run(2)
    expect(hub.active).toBe(1)
    phone.close()
  })

  it('makes a phone start over after the host screen page was refreshed', async () => {
    const phone = openPhone()
    phone.send({ t: 'hello' })
    await run(1)
    tvLinks[0]!.send({ t: 'state', n: 1 })
    await run(3)

    hub = newHub() // the refreshed host screen remembers no relayed phones
    tvLog = []
    phone.send({ t: 'place', cell: 1 })
    await run(4)
    expect(tvLog).toEqual([]) // not acted on: this host screen never met that connection
    expect(phoneLog.at(-1)).toBe('close')

    // The mailbox is tidied once the note has had time to be read.
    await run(70)
    expect(await kv.list(`${CODE}/`)).toEqual([`${CODE}/host`])
  })

  it('clears out a box left behind by a phone that never came back', async () => {
    const phone = openPhone()
    phone.send({ t: 'hello' })
    await run(1)
    tvLinks[0]!.send({ t: 'state', n: 1 })
    await run(3)
    phone.close()
    expect(await kv.list(`${CODE}/down/`)).toHaveLength(1)
    hub = newHub()
    await run(2)
    expect(await kv.list(`${CODE}/`)).toEqual([`${CODE}/host`])
  })

  it('stops the phone when the relay is switched off or the room goes away', async () => {
    const phone = openPhone()
    phone.send({ t: 'hello' })
    await run(1)
    reach = 'near'
    await run(6)
    expect(phoneLog.at(-1)).toBe('close')

    reach = 'far'
    await run(1)
    phoneLog = []
    const second = openPhone(OTHER_PHONE)
    second.send({ t: 'hello' })
    await run(1)
    await call({ op: 'close', code: CODE, hostKey: HOST })
    await vi.advanceTimersByTimeAsync(6000)
    expect(phoneLog.at(-1)).toBe('close')
    expect(second.open).toBe(false)
  })

  it('slows down when nothing is happening', async () => {
    const counted = vi.fn(call)
    const phone = openGuestRelay({ code: CODE, peer: PHONE, events: phoneEvents, call: counted })
    phone.send({ t: 'hello' })
    await run(1)
    tvLinks[0]!.send({ t: 'state', n: 1 })
    await run(10)
    counted.mockClear()
    await run(60) // the game is moving along: news arrived within the last minute and a half
    const active = counted.mock.calls.length
    await run(120) // let the news grow old
    counted.mockClear()
    await run(60)
    const quiet = counted.mock.calls.length
    expect(active).toBeGreaterThanOrEqual(25)
    expect(active).toBeLessThanOrEqual(35)
    expect(quiet).toBeGreaterThanOrEqual(12)
    expect(quiet).toBeLessThanOrEqual(18)
    phone.close()
  })
})

describe('the fast relay (Cloudflare) passes', () => {
  const reply = {
    iceServers: [
      { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:53'] },
      {
        urls: [
          'turn:turn.cloudflare.com:3478?transport=udp',
          'turn:turn.cloudflare.com:53?transport=udp',
          'turns:turn.cloudflare.com:443?transport=tcp',
        ],
        username: 'name',
        credential: 'pass',
      },
    ],
  }

  it('reads the provider’s reply, leaving out addresses browsers refuse', () => {
    expect(readIceServers(reply)).toEqual([
      { urls: ['stun:stun.cloudflare.com:3478'] },
      { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'name', credential: 'pass' },
    ])
  })

  it('also reads the older single-server shape, and ignores junk', () => {
    const single = { iceServers: { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'name', credential: 'pass' } }
    expect(readIceServers(single)).toHaveLength(1)
    expect(hasRelay(readIceServers(single))).toBe(true)
    expect(readIceServers(null)).toEqual([])
    expect(readIceServers({ iceServers: [null, 4, { urls: 'https://example.com' }, { urls: ['turn:relay.example:3478'] }] })).toEqual([])
    expect(hasRelay(readIceServers({ iceServers: [{ urls: 'stun:stun.example.com:3478' }] }))).toBe(false)
  })

  it('stays off until both values are present, without calling anyone', async () => {
    const fetcher = vi.fn()
    expect(await mintTurnServers({ keyId: undefined, apiToken: undefined, fetch: fetcher })).toEqual({ ice: null, why: 'not-set-up' })
    expect(await mintTurnServers({ keyId: 'key', apiToken: '', fetch: fetcher })).toEqual({ ice: null, why: 'not-set-up' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('asks the provider for a short-lived pass and never sends the secret anywhere else', async () => {
    const fetcher = vi.fn(async () => Response.json(reply, { status: 201 }))
    const result = await mintTurnServers({ keyId: 'key-id', apiToken: 'secret-token', fetch: fetcher as unknown as typeof fetch })
    expect(result.ice).toHaveLength(2)
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://rtc.live.cloudflare.com/v1/turn/keys/key-id/credentials/generate-ice-servers')
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer secret-token')
    expect(JSON.parse(init.body as string).ttl).toBeGreaterThan(3600)
    expect(JSON.stringify(result)).not.toContain('secret-token')
  })

  it('reports wrong values and outages differently', async () => {
    const answer = (status: number) => (async () => Response.json({}, { status })) as unknown as typeof fetch
    expect(await mintTurnServers({ keyId: 'k', apiToken: 't', fetch: answer(401) })).toEqual({ ice: null, why: 'refused' })
    expect(await mintTurnServers({ keyId: 'k', apiToken: 't', fetch: answer(503) })).toEqual({ ice: null, why: 'unreachable' })
    const broken = (async () => {
      throw new Error('network down')
    }) as unknown as typeof fetch
    expect(await mintTurnServers({ keyId: 'k', apiToken: 't', fetch: broken })).toEqual({ ice: null, why: 'unreachable' })
    // A reply with no usable relay in it is no use either.
    const empty = (async () => Response.json({ iceServers: [] })) as unknown as typeof fetch
    expect(await mintTurnServers({ keyId: 'k', apiToken: 't', fetch: empty })).toEqual({ ice: null, why: 'refused' })
  })
})

describe('the daily allowance of fast-relay passes', () => {
  const DAY = 24 * 60 * 60 * 1000
  const NOON = Date.UTC(2026, 10, 11, 12)

  it('counts passes and stops at the limit, then starts again the next day', async () => {
    const kv = memoryStore()
    expect(await takeDailyPass(kv, NOON, 2)).toBe(true)
    expect(await takeDailyPass(kv, NOON + 1000, 2)).toBe(true)
    expect(await takeDailyPass(kv, NOON + 2000, 2)).toBe(false)
    expect(await takeDailyPass(kv, NOON + 3000, 2)).toBe(false)
    // Tomorrow is a new allowance, and yesterday's count is cleared away.
    expect(await takeDailyPass(kv, NOON + DAY, 2)).toBe(true)
    expect(await kv.list('turn-passes/')).toEqual(['turn-passes/2026-11-12'])
  })

  it('can be switched to zero to stop hand-outs entirely', async () => {
    expect(await takeDailyPass(memoryStore(), NOON, 0)).toBe(false)
  })

  it('reads the optional limit setting, falling back to the default', () => {
    expect(readDailyLimit(undefined)).toBe(DEFAULT_DAILY_PASSES)
    expect(readDailyLimit('')).toBe(DEFAULT_DAILY_PASSES)
    expect(readDailyLimit('lots')).toBe(DEFAULT_DAILY_PASSES)
    expect(readDailyLimit('-5')).toBe(DEFAULT_DAILY_PASSES)
    expect(readDailyLimit('40')).toBe(40)
    expect(readDailyLimit('0')).toBe(0)
  })

  it('stops asking Cloudflare once the allowance is gone, and never counts when the keys are missing', async () => {
    const kv = memoryStore()
    const fetcher = vi.fn(async () =>
      Response.json({ iceServers: [{ urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'c' }] }, { status: 201 }),
    )
    const ask = (keys: boolean, now: number) =>
      handOutTurnPass({
        keyId: keys ? 'key' : undefined,
        apiToken: keys ? 'token' : undefined,
        dailyLimit: 2,
        kv,
        now,
        fetch: fetcher as unknown as typeof fetch,
      })

    expect(await ask(false, NOON)).toEqual({ ice: null, why: 'not-set-up' })
    expect(await kv.list('turn-passes/')).toEqual([])
    expect((await ask(true, NOON)).ice).toHaveLength(1)
    expect((await ask(true, NOON)).ice).toHaveLength(1)
    expect(await ask(true, NOON)).toEqual({ ice: null, why: 'limit' })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('tells the host screen when the allowance is the reason', async () => {
    const kv = await openRoom('far')
    const reply = await handleRoomRequest({ op: 'host', code: CODE, hostKey: HOST, reach: 'far', ice: true }, kv, 2000, {
      turn: async () => ({ ice: null, why: 'limit' }),
    })
    expect(reply.body).toMatchObject({ turn: 'limit' })
  })
})

describe('the fast relay under its older address', () => {
  it('is tried when the newer address is not found', async () => {
    const seen: string[] = []
    const fetcher = (async (url: string) => {
      seen.push(url)
      if (url.endsWith('generate-ice-servers')) return Response.json({}, { status: 404 })
      return Response.json({ iceServers: { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'c' } }, { status: 201 })
    }) as unknown as typeof fetch
    const result = await mintTurnServers({ keyId: 'key-id', apiToken: 't', fetch: fetcher })
    expect(result.ice).toHaveLength(1)
    expect(seen).toEqual([
      'https://rtc.live.cloudflare.com/v1/turn/keys/key-id/credentials/generate-ice-servers',
      'https://rtc.live.cloudflare.com/v1/turn/keys/key-id/credentials/generate',
    ])
  })

  it('reports wrong values when neither address knows the key', async () => {
    const fetcher = (async () => Response.json({}, { status: 404 })) as unknown as typeof fetch
    expect(await mintTurnServers({ keyId: 'k', apiToken: 't', fetch: fetcher })).toEqual({ ice: null, why: 'refused' })
  })
})
