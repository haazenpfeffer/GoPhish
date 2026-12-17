import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/*
 * The sound engine runs in a browser, so these tests give it a pretend one: a
 * window and document that send events, and an AudioContext that records what
 * it is asked to do instead of making sound. `allowed` plays the browser's
 * part: whether it lets sound start right now.
 */

class FakeParam {
  value: number
  targets: number[] = []
  constructor(value = 0) {
    this.value = value
  }
  setValueAtTime() {}
  linearRampToValueAtTime() {}
  exponentialRampToValueAtTime(value: number) {
    if (!(value > 0)) throw new RangeError('exponential ramps need a value above zero')
  }
  setTargetAtTime(value: number) {
    this.targets.push(value)
  }
  cancelScheduledValues() {}
}

class FakeNode {
  connections = new Set<unknown>()
  connect<T>(to: T): T {
    this.connections.add(to)
    return to
  }
  disconnect() {
    this.connections.clear()
  }
}

class FakeSource extends FakeNode {
  frequency = new FakeParam(440)
  detune = new FakeParam(0)
  type = 'sine'
  buffer: unknown = null
  private ctx: FakeContext
  constructor(ctx: FakeContext) {
    super()
    this.ctx = ctx
  }
  start(at = 0) {
    this.ctx.started.push(at)
  }
  stop() {}
}

class FakeContext extends EventTarget {
  static allowed = false
  static made: FakeContext[] = []
  state = 'suspended'
  currentTime = 0
  sampleRate = 48000
  destination = new FakeNode()
  /** Start times of every oscillator and noise burst, in order. */
  started: number[] = []
  gains: (FakeNode & { gain: FakeParam })[] = []
  resumes = 0
  suspends = 0
  constructor() {
    super()
    FakeContext.made.push(this)
  }
  setState(state: string) {
    if (state === this.state) return
    this.state = state
    this.dispatchEvent(new Event('statechange'))
  }
  // Like a real browser, it only starts a moment later (and only if allowed).
  resume() {
    this.resumes++
    return Promise.resolve().then(() => {
      if (FakeContext.allowed) this.setState('running')
    })
  }
  suspend() {
    this.suspends++
    this.setState('suspended')
    return Promise.resolve()
  }
  createGain() {
    const node = Object.assign(new FakeNode(), { gain: new FakeParam(1) })
    this.gains.push(node)
    return node
  }
  createOscillator() {
    return new FakeSource(this)
  }
  createBufferSource() {
    return new FakeSource(this)
  }
  createBuffer(_channels: number, length: number, sampleRate: number) {
    return { sampleRate, getChannelData: () => new Float32Array(length) }
  }
  createBiquadFilter() {
    return Object.assign(new FakeNode(), { type: 'lowpass', frequency: new FakeParam(), Q: new FakeParam() })
  }
  createConvolver() {
    return Object.assign(new FakeNode(), { buffer: null })
  }
  createStereoPanner() {
    return Object.assign(new FakeNode(), { pan: new FakeParam() })
  }
  createDynamicsCompressor() {
    const p = () => new FakeParam()
    return Object.assign(new FakeNode(), { threshold: p(), knee: p(), ratio: p(), attack: p(), release: p() })
  }
  /** The volume knob: the gain that feeds the speakers. */
  get volume() {
    return this.gains.find((g) => g.connections.has(this.destination))!
  }
}

type Sound = typeof import('./sound.ts')

let win: EventTarget
let doc: EventTarget & { hidden: boolean }
let activation: { isActive: boolean; hasBeenActive: boolean }
let vibrate: ReturnType<typeof vi.fn>

/** A fresh copy of the sound module in a fresh pretend browser. */
async function load(): Promise<Sound> {
  vi.resetModules()
  FakeContext.allowed = false
  FakeContext.made = []
  win = Object.assign(new EventTarget(), {
    AudioContext: FakeContext,
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
  })
  doc = Object.assign(new EventTarget(), { hidden: false })
  activation = { isActive: false, hasBeenActive: false }
  vibrate = vi.fn()
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', doc)
  vi.stubGlobal('navigator', { userActivation: activation, vibrate })
  const sound = await import('./sound.ts')
  sound.listenForSoundUnlock()
  return sound
}

/** The user taps or presses a key: the browser counts it, and allows sound from now on. */
async function gesture(type = 'click') {
  activation.isActive = true
  activation.hasBeenActive = true
  FakeContext.allowed = true
  win.dispatchEvent(new Event(type))
  await flush()
}

/** Let the pretend browser finish what it started (it answers on the next tick). */
async function flush() {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}
const ctx = () => FakeContext.made[0]!

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('starting sound (browsers want a tap first)', () => {
  it('waits for a tap, and drops sounds asked for meanwhile instead of saving them up', async () => {
    const sound = await load()
    expect(sound.isSoundLocked()).toBe(true)
    sound.playJoin(0)
    sound.playClue()
    expect(FakeContext.made.length === 0 || ctx().started.length === 0).toBe(true)

    await gesture('click')
    expect(ctx().state).toBe('running')
    expect(sound.isSoundLocked()).toBe(false)
    // Nothing from before the tap bursts out now.
    expect(ctx().started.filter((t) => t > 0)).toEqual([])
  })

  it('is started by taps that count (lifting a finger, a click, a key), not by a finger going down', async () => {
    const sound = await load()
    activation.isActive = true
    FakeContext.allowed = true
    win.dispatchEvent(new Event('pointerdown'))
    await flush()
    expect(FakeContext.made).toHaveLength(0)

    for (const type of ['touchend', 'pointerup', 'keydown']) {
      const fresh = await load()
      await gesture(type)
      expect(fresh.isSoundLocked()).toBe(false)
    }
    expect(sound).toBeDefined()
  })

  it('keeps listening until sound really starts', async () => {
    const sound = await load()
    // A key the browser doesn't count (Esc, say) is ignored...
    activation.isActive = false
    win.dispatchEvent(new Event('keydown'))
    await flush()
    expect(sound.isSoundLocked()).toBe(true)
    // ...and a tap the browser still refuses doesn't stop it listening.
    activation.isActive = true
    win.dispatchEvent(new Event('click'))
    await flush()
    expect(ctx().state).toBe('suspended')
    await gesture('touchend')
    expect(sound.isSoundLocked()).toBe(false)
  })

  it('keeps sounds asked for during the tap that starts it', async () => {
    const sound = await load()
    activation.isActive = true
    FakeContext.allowed = true
    win.dispatchEvent(new Event('click'))
    // Still starting (it takes the browser a moment) when the button's own handler plays a sound:
    expect(ctx().state).toBe('suspended')
    sound.playJoined()
    const queued = ctx().started.length
    expect(queued).toBeGreaterThan(1)
    await flush()
    expect(ctx().state).toBe('running')
  })

  it('does not give up while sound is switched off, and starts once it is back on', async () => {
    const sound = await load()
    sound.setMuted(true)
    expect(sound.isSoundLocked()).toBe(false) // off is not "locked"
    await gesture('click')
    expect(FakeContext.made).toHaveLength(0)
    sound.setMuted(false)
    expect(sound.isSoundLocked()).toBe(true)
    await gesture('click')
    expect(sound.isSoundLocked()).toBe(false)
  })

  it('starts again on the next tap after an iPhone interrupts it (a call, the screen lock)', async () => {
    const sound = await load()
    await gesture('click')
    ctx().setState('interrupted')
    expect(sound.isSoundLocked()).toBe(true)
    sound.playPop(1)
    await gesture('touchend')
    expect(ctx().state).toBe('running')
  })

  it('lets a button start sound directly with unlockSound', async () => {
    const sound = await load()
    FakeContext.allowed = true
    sound.unlockSound()
    await flush()
    expect(ctx().state).toBe('running')
  })
})

describe('switching sound off and hiding the page', () => {
  it('fades out sounds already playing, then rests; switching back on fades in again', async () => {
    const sound = await load()
    await gesture()
    sound.setVolume('high')
    sound.playFanfare()
    sound.setMuted(true)
    expect(ctx().volume.gain.targets.at(-1)).toBe(0)
    // It keeps running (silently) until the echo has died away: resting sooner
    // would freeze the end of the echo, to be heard when sound comes back on.
    vi.advanceTimersByTime(200)
    expect(ctx().suspends).toBe(0)
    vi.advanceTimersByTime(1000)
    expect(ctx().suspends).toBe(1)

    const resumesBefore = ctx().resumes
    sound.setMuted(false)
    expect(ctx().volume.gain.targets.at(-1)).toBe(1)
    expect(ctx().resumes).toBe(resumesBefore + 1)
  })

  it('keeps a sound asked for just after switching back on (the volume sample), while the engine restarts', async () => {
    const sound = await load()
    await gesture()
    sound.setMuted(true)
    vi.advanceTimersByTime(1200)
    expect(ctx().state).toBe('suspended')
    sound.setMuted(false)
    // Restarting takes the browser a moment...
    expect(ctx().state).toBe('suspended')
    const before = ctx().started.length
    sound.playPop(2)
    expect(ctx().started.length).toBeGreaterThan(before)
    await flush()
    expect(ctx().state).toBe('running')
  })

  it('starts sound from the tap that switches it on, on a page that loaded with sound off', async () => {
    const sound = await load()
    sound.setMuted(true)
    await gesture() // a tap while sound is off builds nothing
    expect(FakeContext.made).toHaveLength(0)
    sound.setMuted(false) // the "Sound on" tap itself (the browser still counts it)
    await flush()
    expect(ctx().state).toBe('running')
    expect(sound.isSoundLocked()).toBe(false)
  })

  it('makes no sound while the page is hidden, and starts again when it is back', async () => {
    const sound = await load()
    await gesture()
    doc.hidden = true
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(ctx().volume.gain.targets.at(-1)).toBe(0)
    const before = ctx().started.length
    sound.playPop(1)
    expect(ctx().started.length).toBe(before)
    vi.advanceTimersByTime(1200)
    expect(ctx().state).toBe('suspended')

    doc.hidden = false
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(ctx().volume.gain.targets.at(-1)).toBe(0.6)
    await flush()
    expect(ctx().state).toBe('running')
  })

  it('cuts nothing when the page is only hidden for a moment', async () => {
    const sound = await load()
    await gesture()
    sound.playFanfare()
    doc.hidden = true
    doc.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(50)
    doc.hidden = false
    doc.dispatchEvent(new Event('visibilitychange'))
    vi.advanceTimersByTime(3000)
    expect(ctx().suspends).toBe(0)
    expect(ctx().state).toBe('running')
    expect(sound.isSoundLocked()).toBe(false)
  })
})

describe('a browser with no Web Audio', () => {
  it('never says sound is waiting for a tap, since no tap would help', async () => {
    const sound = await load()
    ;(win as unknown as { AudioContext?: unknown }).AudioContext = undefined
    expect(sound.isSoundLocked()).toBe(true) // not known yet
    await gesture()
    expect(sound.isSoundLocked()).toBe(false)
    expect(() => sound.playClue()).not.toThrow()
  })
})

describe('timing and piling up', () => {
  it('starts each sound a moment ahead, plus any delay asked for', async () => {
    const sound = await load()
    await gesture()
    ctx().currentTime = 10
    sound.playPop(1, 0.5)
    expect(Math.min(...ctx().started.slice(1))).toBeCloseTo(10.515, 5)
  })

  it('merges a burst of the same sound into one', async () => {
    const sound = await load()
    await gesture()
    sound.playLockIn()
    const one = ctx().started.length
    for (let i = 0; i < 20; i++) sound.playLockIn()
    expect(ctx().started.length).toBe(one)
    // A moment later, the next one is heard again.
    sound.playLockIn(0.2)
    expect(ctx().started.length).toBeGreaterThan(one)
  })

  it('spaces out tally ticks asked for all at once', async () => {
    const sound = await load()
    await gesture()
    const starts: number[] = []
    for (let i = 0; i < 3; i++) {
      const before = ctx().started.length
      sound.playTally(i + 1, i)
      starts.push(Math.min(...ctx().started.slice(before)))
    }
    expect(starts[1]! - starts[0]!).toBeCloseTo(0.07, 5)
    expect(starts[2]! - starts[1]!).toBeCloseTo(0.07, 5)
  })

  it('every sound plays without errors, including the new ones', async () => {
    const sound = await load()
    await gesture()
    const calls: (() => void)[] = [
      () => sound.playPop(3, { at: 0.1, pan: 0.5 }),
      () => sound.playUndo(),
      () => sound.playBlocked(),
      () => sound.playJoin(23),
      () => sound.playLeave(),
      () => sound.playStart(),
      () => sound.playNewRound(),
      () => sound.playClue(),
      () => sound.playAllIn(),
      () => sound.playWhoosh(),
      () => sound.playTally(2, 0),
      () => sound.playScore('bullseye'),
      () => sound.playFanfare(),
      () => sound.playCoins(),
      () => sound.playDrumroll(2),
      () => sound.playDrumroll(Number.NaN),
      () => sound.playAward(),
      () => sound.playYourTurn(),
      () => sound.playJoined(),
      () => sound.playResult(0),
      () => sound.playResult(6),
      () => sound.playGameOver(true),
      () => sound.playGameOver(false),
    ]
    for (const call of calls) {
      ctx().currentTime += 3 // well apart, so none is merged with the one before
      const before = ctx().started.length
      expect(call).not.toThrow()
      expect(ctx().started.length).toBeGreaterThan(before)
    }
  })
})

describe('the pieces the sounds are built from', () => {
  it('reads "when" as seconds from now, or as a time and a left/right position', async () => {
    const { readWhen } = await load()
    expect(readWhen(undefined)).toEqual({ at: 0, pan: 0 })
    expect(readWhen(0.3)).toEqual({ at: 0.3, pan: 0 })
    expect(readWhen({ at: 1, pan: -0.5 })).toEqual({ at: 1, pan: -0.5 })
    expect(readWhen({ pan: 4 })).toEqual({ at: 0, pan: 1 })
    expect(readWhen(-2)).toEqual({ at: 0, pan: 0 })
    expect(readWhen(Number.NaN)).toEqual({ at: 0, pan: 0 })
  })

  it('keeps the join chime out of shrill territory however many seats there are', async () => {
    const { joinNotes } = await load()
    for (let seat = 0; seat < 30; seat++) {
      const [low, high] = joinNotes(seat)
      expect(low).toBeLessThan(high)
      expect(high).toBeLessThanOrEqual(881)
    }
    expect(joinNotes(Number.NaN)).toEqual(joinNotes(0))
  })

  it('pitches tally ticks higher for more points', async () => {
    const { tallyNote } = await load()
    expect(tallyNote(1)).toBeLessThan(tallyNote(2))
    expect(tallyNote(2)).toBeLessThan(tallyNote(3))
    expect(tallyNote(3)).toBeLessThan(tallyNote(4))
    expect(tallyNote(9)).toBe(tallyNote(4))
  })

  it('picks the reveal sound from how many got it right', async () => {
    const { moodFor } = await load()
    expect(moodFor(0, 5)).toBe('none')
    expect(moodFor(1, 5)).toBe('some')
    expect(moodFor(3, 5)).toBe('good')
    expect(moodFor(5, 5)).toBe('bullseye')
    // Nobody answered: the quiet sound, not the cheer.
    expect(moodFor(0, 0)).toBe('none')
  })

  it('takes back exactly the boost browsers add to the limiter', async () => {
    const { LIMITER_TRIM } = await load()
    // -1.5 dB threshold at 20:1: a full-scale sound would come out at -1.425 dB,
    // so browsers add 0.6 x 1.425 dB; the trim removes it again.
    expect(20 * Math.log10(LIMITER_TRIM)).toBeCloseTo(-0.855, 3)
  })
})

describe('buzzing the phone', () => {
  it('has a pattern for each moment', async () => {
    const { hapticPattern } = await load()
    expect(hapticPattern('turn')).toEqual([70, 60, 70])
    expect(hapticPattern('success')).toEqual([30])
    expect(hapticPattern('error')).toEqual([30, 40, 30, 40, 30])
    expect(hapticPattern('score', 0)).toEqual([])
    expect(hapticPattern('score', 2)).toEqual([25, 50, 25])
    expect(hapticPattern('score', 3)).toEqual([25, 50, 25, 50, 25, 50, 120])
    expect(hapticPattern('score', 12)).toEqual([25, 50, 25, 50, 25, 50, 25, 50, 120])
  })

  it('follows the sound switch, like buzz', async () => {
    const sound = await load()
    sound.haptic('turn')
    expect(vibrate).toHaveBeenLastCalledWith([70, 60, 70])
    sound.haptic('score', 0)
    expect(vibrate).toHaveBeenCalledTimes(1)
    sound.buzz(30)
    expect(vibrate).toHaveBeenLastCalledWith(30)
    sound.setMuted(true)
    sound.haptic('error')
    sound.buzz(30)
    expect(vibrate).toHaveBeenCalledTimes(2)
  })
})
