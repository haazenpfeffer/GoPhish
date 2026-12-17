/**
 * Sound effects, made on the spot with the Web Audio API. There are no audio
 * files: each sound is built from a few simple ingredients. (The engine is the
 * sibling games'; the sounds for a dive, the wager and the awards are Gone
 * Phishin's own.)
 *
 *   droplet   a tone that bends quickly upward, like a drop of water (ticks)
 *   mallet    a soft wooden note with a quick overtone, like a marimba
 *   kalimba   a plucked metal tine: a bright, quick note (phones)
 *   bell      a glassy bell made by letting one tone wobble another (FM)
 *   brass     two slightly detuned buzzy tones through a filter that opens up
 *   noise     a burst of hiss through a moving filter (whooshes, clicks, knocks)
 *
 * The signal path, from each sound to the speakers:
 *
 *   sound -> (a little of it) room echo -+
 *   sound ------------------------------+-> limiter -> volume knob -> speakers
 *
 * The limiter only steps in when many sounds pile up, so nothing ever clips.
 * The volume knob comes after it, so Low, Medium and High change only how
 * loud things are, never how they sound.
 *
 * Browsers only allow sound after the user has tapped, clicked or pressed a
 * key, and only from inside that tap. So the engine listens to every tap and
 * key press until sound is actually running (see `listenForSoundUnlock`), and
 * `useSoundLocked` tells the screen when it is still waiting for one. Game
 * controllers don't count for the browser: a TV played only with a
 * controller needs one press of the remote (or a click) to get sound.
 *
 * Every public sound takes an optional `when`: seconds from now, or
 * `{ at, pan }` with a left (-1) to right (1) position as well. A run of sounds
 * is best scheduled this way, on the audio clock, rather than with timers.
 */
import { useSyncExternalStore } from 'react'
import type { Volume } from './storage.ts'

/** How the room did on a question: nobody right, some, most, or everyone. Sets the reveal's sound. */
export type Mood = 'none' | 'some' | 'good' | 'bullseye'

/** The mood for a question `right` players of `answered` got right (nobody answering counts as none). */
export function moodFor(right: number, answered: number): Mood {
  if (!(right > 0) || !(answered > 0)) return 'none'
  if (right >= answered) return 'bullseye'
  return right / answered >= 0.5 ? 'good' : 'some'
}

/** How loud each volume step is: High is full level, Medium a bit over half, Low half of Medium. */
const VOLUME_LEVELS: Record<Volume, number> = { low: 0.3, medium: 0.6, high: 1 }

/**
 * How loud each sound is, so they sit at three even loudness levels:
 * quiet ticks (lock-in, undo, tally), ordinary events (a tick, a join, a
 * new question) and celebrations (the start, the scores, the fanfare). Measured by
 * rendering each sound and comparing its loudest tenth of a second.
 */
const LEVEL = {
  pop: 1.18,
  undo: 1.41,
  blocked: 2.66,
  lockIn: 1.7,
  join: 1.92,
  leave: 1.72,
  start: 1.57,
  clue: 1.53,
  whoosh: 1.2,
  scoreNone: 1.68,
  score: 1.88,
  fanfare: 1.78,
  yourTurn: 1.4,
  newRound: 1.48,
  allIn: 1.82,
  tally: 2.57,
  joined: 1.4,
  result: 2.29,
  gameOver: 2.24,
  drumroll: 1.6,
  award: 1.7,
  coins: 2.2,
} as const

/**
 * The limiter: a compressor set so hard (20 to 1) that anything louder than
 * its threshold is held there. Browsers also raise everything going through a
 * compressor by a fixed "make-up" amount worked out from these settings
 * (0.6 x what it would take off a full-scale sound), so a matching trim after
 * it takes that back off. Below the threshold, sounds pass at their own level.
 */
const LIMIT_DB = -1.5
const LIMIT_RATIO = 20
export const LIMITER_TRIM = Math.pow(10, (0.6 * LIMIT_DB * (1 - 1 / LIMIT_RATIO)) / 20)

/**
 * Sounds start this long after they are asked for (15 ms, too short to
 * notice). Starting "right now" can land in the past when the page is busy,
 * which clips the start of the sound or makes it click.
 */
const LOOKAHEAD = 0.015

interface Engine {
  ctx: AudioContext
  /** Everything ends up here, just before the limiter. */
  mix: GainNode
  /** The room echo. */
  room: ConvolverNode
  /** The volume knob, last in line: 0 while sound is switched off. */
  volume: GainNode
  /**
   * Where sounds plug in right now: straight through (`dry`) and into the
   * echo (`wet`). Swapping these for fresh ones cuts off every sound at once
   * (see `hush`).
   */
  dry: GainNode
  wet: GainNode
}

let engineState: Engine | null = null
let noiseBuffer: AudioBuffer | null = null
let muted = false
let level = VOLUME_LEVELS.medium
/** While a tap is starting the sound (until this `performance.now()` time), new sounds wait for it. */
let unlockingUntil = 0
/** When each kind of sound last started, on the audio clock (see `play`). */
const lastStarted = new Map<string, number>()

export function setMuted(value: boolean): void {
  if (value === muted) return
  muted = value
  const e = engineState
  if (value) {
    if (e) rest(e)
  } else if (!document.hidden) {
    // Switched back on, normally by a tap or key press: start sound from inside
    // it (a page that loaded with sound off has no engine yet).
    wake(e)
  }
  changed()
}

export function setVolume(volume: Volume): void {
  level = VOLUME_LEVELS[volume]
  if (engineState && audible()) fadeTo(engineState, level)
}

/** Sound is wanted right now: switched on, and the page is on screen. */
function audible(): boolean {
  return !muted && typeof document !== 'undefined' && !document.hidden
}

/** Counts rests and wake-ups, so a rest still on its way is called off by a wake-up. */
let restTurn = 0

/**
 * Go quiet (sound switched off, or the page hidden): fade out, then drop
 * whatever was still to come (the end of a fanfare, say). The engine rests
 * only once the echo has died away, silently: resting sooner would freeze the
 * end of the echo, and it would be heard as a ghost of the old sound when
 * sound comes back.
 */
function rest(e: Engine): void {
  const turn = ++restTurn
  fadeTo(e, 0)
  window.setTimeout(() => {
    if (turn !== restTurn || audible() || engineState !== e) return
    hush(e)
    window.setTimeout(() => {
      if (turn === restTurn && !audible() && engineState === e) pause(e)
    }, 1000)
  }, 150)
}

/** Back from `rest`: fade in again and start the engine, keeping sounds asked for while it starts. */
function wake(e: Engine | null): void {
  restTurn++
  if (e) {
    // If the system paused the engine before the rest was done (an iPhone can
    // freeze a hidden page straight away), drop what was still to come rather than play it now.
    if (e.ctx.state !== 'running') hush(e)
    fadeTo(e, level)
  }
  unlockSound()
}

/** Move the volume knob smoothly (a jump would click), starting from wherever it is now. */
function fadeTo(e: Engine, value: number): void {
  const knob = e.volume.gain
  const now = e.ctx.currentTime
  knob.cancelScheduledValues(now)
  knob.setValueAtTime(knob.value, now)
  knob.setTargetAtTime(value, now, 0.015)
}

/**
 * A made-up echo: under a second of hiss that fades away, darker towards the
 * end, and slightly different in each ear. Played "through" this, any sound
 * seems to be in a small room. (Short, because a long echo costs a TV stick a
 * lot of work.)
 */
function roomTail(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const length = Math.ceil(ctx.sampleRate * seconds)
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel)
    let smooth = 0
    for (let i = 0; i < length; i++) {
      const t = i / length
      // Smoothing the hiss more as it fades makes the tail darker, like a real room.
      smooth += (Math.random() * 2 - 1 - smooth) * (0.9 - 0.75 * t)
      data[i] = smooth * Math.pow(1 - t, 3.2)
    }
  }
  return buffer
}

function build(): Engine | null {
  const Ctor: typeof AudioContext | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  let ctx: AudioContext
  try {
    ctx = new Ctor({ latencyHint: 'interactive' })
  } catch {
    ctx = new Ctor() // older Safari takes no options
  }

  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = LIMIT_DB
  limiter.knee.value = 0
  limiter.ratio.value = LIMIT_RATIO
  limiter.attack.value = 0.002
  limiter.release.value = 0.15
  const trim = ctx.createGain()
  trim.gain.value = LIMITER_TRIM
  const volume = ctx.createGain()
  volume.gain.value = muted ? 0 : level
  const mix = ctx.createGain()
  mix.connect(limiter).connect(trim).connect(volume).connect(ctx.destination)

  const room = ctx.createConvolver()
  room.buffer = roomTail(ctx, 0.9)
  const echoLevel = ctx.createGain()
  echoLevel.gain.value = 0.32
  room.connect(echoLevel).connect(mix)

  const e: Engine = { ctx, mix, room, volume, dry: mix, wet: mix }
  freshInputs(e)
  // Tell the screen whenever sound starts or stops being allowed.
  ctx.addEventListener?.('statechange', () => {
    if (ctx.state === 'running') unlockingUntil = 0
    changed()
  })
  listenForSoundUnlock()
  return e
}

function freshInputs(e: Engine): void {
  e.dry = e.ctx.createGain()
  e.dry.connect(e.mix)
  e.wet = e.ctx.createGain()
  e.wet.connect(e.room)
}

/** Cut off every sound that is playing or waiting to play. */
function hush(e: Engine): void {
  try {
    e.dry.disconnect()
    e.wet.disconnect()
  } catch {
    // already disconnected
  }
  freshInputs(e)
  lastStarted.clear()
}

/** True once it is known that this browser has no Web Audio, so it can never make these sounds. */
let noAudio = false

/** The engine, built on first use (null where the browser has no Web Audio). */
function ensureEngine(): Engine | null {
  if (typeof window === 'undefined' || noAudio) return null
  try {
    if (engineState?.ctx.state === 'closed') engineState = null
    if (!engineState) {
      engineState = build()
      if (!engineState) noAudio = true
      changed()
    }
    return engineState
  } catch {
    return null
  }
}

function resume(e: Engine): void {
  try {
    e.ctx.resume().catch(() => {})
  } catch {
    // some older browsers throw instead of refusing politely
  }
}

/** Let the audio engine rest (it uses no power while paused). */
function pause(e: Engine): void {
  try {
    e.ctx.suspend().catch(() => {})
  } catch {
    // older browsers may not support pausing; then it simply keeps running
  }
}

/**
 * The engine, ready to schedule a sound on, or null when nothing should play:
 * sound is off, the page is hidden, or the browser hasn't allowed sound yet.
 */
function engine(): Engine | null {
  if (muted || typeof window === 'undefined' || document.hidden) return null
  const e = ensureEngine()
  if (!e) return null
  if (e.ctx.state === 'running') return e
  // Not allowed yet, or paused by the system (an iPhone after a call uses
  // "interrupted"): ask again. Chrome says yes once the page has been used.
  resume(e)
  // Sounds asked for during a tap that is starting the sound are kept: they
  // play a moment later. Any other time they are dropped, or they would all
  // burst out together whenever sound does start.
  return performance.now() < unlockingUntil ? e : null
}

// ---- Unlocking ----------------------------------------------------------

/** Taps, clicks and key presses: the events a browser accepts as "the user wants this". */
const GESTURES = ['pointerup', 'touchend', 'click', 'keydown'] as const
let listening = false

/**
 * Start sound from inside a tap or key press. The engine does this by itself
 * on every tap until sound is running; call it directly from a button's own
 * handler (a phone's Join button, say) to be doubly sure on iPhones.
 */
export function unlockSound(): void {
  if (muted || typeof window === 'undefined') return
  const e = ensureEngine()
  if (!e || e.ctx.state === 'running') return
  unlockingUntil = performance.now() + 1000
  resume(e)
  // Older iPhones also want a sound started during the tap: a silent one will do.
  try {
    const blip = e.ctx.createBufferSource()
    blip.buffer = e.ctx.createBuffer(1, 1, e.ctx.sampleRate)
    blip.connect(e.ctx.destination)
    blip.start()
  } catch {
    // not needed by most browsers
  }
  // If it still hasn't started a moment later, drop what was queued meanwhile.
  window.setTimeout(() => {
    if (e.ctx.state !== 'running') hush(e)
  }, 1100)
}

function onGesture(): void {
  if (muted || document.hidden || engineState?.ctx.state === 'running') return
  // Some keys (Esc, Shift on its own) don't count for the browser; where it says so, skip them.
  if (navigator.userActivation && !navigator.userActivation.isActive) return
  unlockSound()
}

/**
 * While the page is hidden (another app, the screen off), anything still
 * playing is faded out and dropped, and the audio engine rests. Back on
 * screen, it starts again; if the browser wants a tap first, the next tap does it.
 */
function onVisibility(): void {
  const e = engineState
  if (e) {
    if (document.hidden) rest(e)
    else if (!muted) wake(e)
  }
  changed()
}

/**
 * Listen to every tap, click and key press for as long as the page is open,
 * so sound starts with the first one the browser accepts, and starts again
 * after anything pauses it (an iPhone's screen lock, a phone call). Each
 * check is tiny, and does nothing once sound is running.
 */
export function listenForSoundUnlock(): void {
  if (listening || typeof window === 'undefined') return
  listening = true
  for (const type of GESTURES) window.addEventListener(type, onGesture, { capture: true, passive: true })
  document.addEventListener('visibilitychange', onVisibility)
}

/** The older name of `listenForSoundUnlock`. Despite the name, it keeps listening until sound runs. */
export const unlockSoundOnFirstTouch = listenForSoundUnlock

// ---- "Sound is waiting for a tap" --------------------------------------------

const watchers = new Set<() => void>()

function changed(): void {
  for (const watcher of watchers) watcher()
}

/**
 * True while sound is switched on but the browser hasn't let it start yet.
 * Never true where there is no Web Audio at all: no tap would help there.
 */
export function isSoundLocked(): boolean {
  if (muted || noAudio || typeof window === 'undefined') return false
  return engineState?.ctx.state !== 'running'
}

function watch(watcher: () => void): () => void {
  watchers.add(watcher)
  // Set the engine up straight away, so the answer is right from the start:
  // some browsers (and some TVs) allow sound without a tap.
  if (!muted && !document.hidden) {
    const e = ensureEngine()
    if (e && e.ctx.state !== 'running') resume(e)
  }
  return () => watchers.delete(watcher)
}

/**
 * True while sound is switched on but the browser is still waiting for a tap
 * or key press before it allows any (so the screen can say "press OK for
 * sound"). Turns false by itself once sound is running.
 */
export function useSoundLocked(): boolean {
  return useSyncExternalStore(watch, isSoundLocked, () => false)
}

// ---- Ingredients ------------------------------------------------------------

/** When a sound plays: seconds from now, or that plus where it sits from left (-1) to right (1). */
export type When = number | { at?: number; pan?: number }

/** One sound being made: where, when it starts on the audio clock, how loud overall, and where it sits. */
interface Voice {
  e: Engine
  t0: number
  gain: number
  pan: number
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** Reads a `When`, ignoring anything that isn't a sensible number. */
export function readWhen(when: When | undefined): { at: number; pan: number } {
  const raw: { at?: number; pan?: number } = typeof when === 'number' ? { at: when } : (when ?? {})
  const at = Number.isFinite(raw.at) ? Math.max(0, raw.at as number) : 0
  const pan = Number.isFinite(raw.pan) ? clamp(raw.pan as number, -1, 1) : 0
  return { at, pan }
}

/**
 * Make one sound: `make` builds it from the ingredients below. `key` and `gap`
 * keep the same sound from piling up: another one starting within `gap`
 * seconds of the last is skipped (in a big room many lock-ins or pops can
 * arrive together; one sounds the same as twenty, and twenty at once would be
 * a smear). A sound that fails for any reason is simply not heard: it must
 * never break the game.
 */
function play(key: string, when: When | undefined, gain: number, gap: number, make: (v: Voice) => void): void {
  try {
    const e = engine()
    if (!e) return
    const { at, pan } = readWhen(when)
    const t0 = e.ctx.currentTime + LOOKAHEAD + at
    const last = lastStarted.get(key)
    if (last !== undefined && Math.abs(t0 - last) < gap) return
    lastStarted.set(key, t0)
    make({ e, t0, gain, pan })
  } catch {
    // no sound this time
  }
}

/** A tiny random detune (in cents, a hundredth of a semitone), so repeats don't sound machine-made. */
const humanize = (frequency: number, cents = 15) => frequency * Math.pow(2, ((Math.random() * 2 - 1) * cents) / 1200)

interface Placement {
  /** Seconds after the sound's start. */
  at?: number
  /** Left (-1) to right (1), added to the sound's own position. */
  pan?: number
  /** How much of the sound goes into the room echo, 0 to 1. */
  wet?: number
}

/** Where a sound plugs in: a level control feeding the speakers and, a little, the room. */
function output(v: Voice, p: Placement): AudioNode {
  const { ctx } = v.e
  const input = ctx.createGain()
  let last: AudioNode = input
  const pan = clamp(v.pan + (p.pan ?? 0), -1, 1)
  if (pan !== 0 && ctx.createStereoPanner) {
    const panner = ctx.createStereoPanner()
    panner.pan.value = pan
    input.connect(panner)
    last = panner
  }
  last.connect(v.e.dry)
  const wet = p.wet ?? 0.15
  if (wet > 0) {
    const send = ctx.createGain()
    send.gain.value = wet
    last.connect(send).connect(v.e.wet)
  }
  return input
}

/** A volume shape: up quickly, then fading away. Returns the gain node to play through. */
function envelope(v: Voice, start: number, volume: number, attack: number, length: number, to: AudioNode): GainNode {
  const gain = v.e.ctx.createGain()
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume * v.gain), start + attack)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length)
  gain.connect(to)
  return gain
}

function oscillator(v: Voice, type: OscillatorType, frequency: number, start: number, stop: number): OscillatorNode {
  const osc = v.e.ctx.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(frequency, start)
  osc.start(start)
  osc.stop(stop + 0.05)
  return osc
}

interface Tone extends Placement {
  type?: OscillatorType
  /** Starting pitch in hertz. */
  from: number
  /** Pitch to glide to; omit for a steady note. */
  to?: number
  /** Seconds the glide takes (the whole note if omitted). */
  glide?: number
  /** How long the note rings, in seconds. */
  length: number
  volume: number
  /** Seconds to reach full volume. */
  attack?: number
}

/** One plain note, optionally gliding in pitch. */
function tone(v: Voice, t: Tone): void {
  const start = v.t0 + (t.at ?? 0)
  const osc = oscillator(v, t.type ?? 'sine', t.from, start, start + t.length)
  if (t.to) osc.frequency.exponentialRampToValueAtTime(t.to, start + (t.glide ?? t.length))
  osc.connect(envelope(v, start, t.volume, t.attack ?? 0.006, t.length, output(v, t)))
}

/** A drop of water: the pitch springs upward as the sound fades. */
function droplet(v: Voice, base: number, volume: number, p: Placement = {}): void {
  tone(v, { ...p, from: base * 0.55, to: base * 1.45, glide: 0.06, length: 0.16, volume, attack: 0.004, wet: p.wet ?? 0.12 })
  tone(v, { ...p, type: 'triangle', from: base * 1.1, to: base * 2.6, glide: 0.05, length: 0.07, volume: volume * 0.18, wet: 0 })
}

/** A soft mallet on wood: a round note plus a short bright overtone. */
function mallet(v: Voice, frequency: number, volume: number, p: Placement & { length?: number } = {}): void {
  const length = p.length ?? 0.55
  tone(v, { ...p, from: frequency, length, volume, attack: 0.003, wet: p.wet ?? 0.25 })
  // Marimba bars ring at about four times the main note, briefly.
  tone(v, { ...p, from: frequency * 3.93, length: length * 0.22, volume: volume * 0.28, attack: 0.002, wet: 0.1 })
}

/** A plucked metal tine: starts a hair sharp and settles, with a quick bright partial and a tiny click. */
function kalimba(v: Voice, frequency: number, volume: number, p: Placement & { length?: number } = {}): void {
  const length = p.length ?? 0.65
  tone(v, { ...p, from: frequency * 1.006, to: frequency, glide: 0.025, length, volume, attack: 0.0015, wet: p.wet ?? 0.2 })
  tone(v, { ...p, from: frequency * 5.4, length: 0.09, volume: volume * 0.12, attack: 0.001, wet: 0.05 })
  noise(v, { ...p, filter: 'highpass', from: 2500, length: 0.012, volume: volume * 0.18, attack: 0.0008, wet: 0 })
}

/** A glassy bell: one tone makes another wobble very fast, which gives the metallic shimmer. */
function bell(v: Voice, frequency: number, volume: number, p: Placement & { length?: number; shine?: number } = {}): void {
  const start = v.t0 + (p.at ?? 0)
  const length = p.length ?? 1.4
  const out = output(v, { ...p, wet: p.wet ?? 0.4 })
  const carrier = oscillator(v, 'sine', frequency, start, start + length)
  const wobble = oscillator(v, 'sine', frequency * 3.5, start, start + length)
  const depth = v.e.ctx.createGain()
  const shine = p.shine ?? 1.6
  depth.gain.setValueAtTime(frequency * shine, start)
  depth.gain.exponentialRampToValueAtTime(frequency * 0.02, start + length * 0.6)
  wobble.connect(depth).connect(carrier.frequency)
  carrier.connect(envelope(v, start, volume, 0.004, length, out))
}

/** High twinkles scattered left and right: the glitter on a good moment. */
function sparkle(v: Voice, count: number, volume: number, at: number): void {
  for (let i = 0; i < count; i++) {
    bell(v, scaleNote(13 + ((i * 3) % 6)), volume, { at: at + i * 0.07, length: 0.6, shine: 2.4, pan: Math.sin(i * 1.7) * 0.7, wet: 0.6 })
  }
}

/** A brassy note: two buzzy tones, a hair apart, through a filter that opens as the note swells. */
function brass(v: Voice, frequency: number, volume: number, p: Placement & { length: number }): void {
  const start = v.t0 + (p.at ?? 0)
  const out = output(v, { ...p, wet: p.wet ?? 0.3 })
  const filter = v.e.ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.Q.value = 1.2
  filter.frequency.setValueAtTime(frequency * 1.2, start)
  filter.frequency.exponentialRampToValueAtTime(frequency * 7, start + 0.08)
  filter.frequency.exponentialRampToValueAtTime(frequency * 3, start + p.length)
  const amp = v.e.ctx.createGain()
  const peak = volume * v.gain
  amp.gain.setValueAtTime(0.0001, start)
  amp.gain.exponentialRampToValueAtTime(peak, start + 0.05)
  amp.gain.setValueAtTime(peak, start + Math.max(0.06, p.length - 0.12))
  amp.gain.exponentialRampToValueAtTime(0.0001, start + p.length)
  filter.connect(amp).connect(out)
  for (const cents of [-7, 7]) {
    const osc = oscillator(v, 'sawtooth', frequency, start, start + p.length)
    osc.detune.value = cents
    osc.connect(filter)
  }
}

interface Noise extends Placement {
  length: number
  volume: number
  filter: BiquadFilterType
  /** Filter frequency at the start and end. */
  from: number
  to?: number
  q?: number
  attack?: number
  /** Pan at the end, for a sound that travels across. */
  panTo?: number
}

function noise(v: Voice, n: Noise): void {
  const { ctx } = v.e
  const start = v.t0 + (n.at ?? 0)
  if (!noiseBuffer || noiseBuffer.sampleRate !== ctx.sampleRate) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const data = noiseBuffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }
  const source = ctx.createBufferSource()
  source.buffer = noiseBuffer
  const filter = ctx.createBiquadFilter()
  filter.type = n.filter
  filter.Q.value = n.q ?? 0.8
  filter.frequency.setValueAtTime(n.from, start)
  if (n.to) filter.frequency.exponentialRampToValueAtTime(n.to, start + n.length)

  const travels = n.panTo !== undefined && Boolean(ctx.createStereoPanner)
  // A sound that travels gets its own moving panner, so it plugs in unpanned.
  let out = travels ? output({ ...v, pan: 0 }, { ...n, pan: 0 }) : output(v, n)
  if (travels && n.panTo !== undefined) {
    // A sound that travels: its own panner, moving from `pan` to `panTo`.
    const panner = ctx.createStereoPanner()
    panner.pan.setValueAtTime(clamp(v.pan + (n.pan ?? 0), -1, 1), start)
    panner.pan.linearRampToValueAtTime(clamp(v.pan + n.panTo, -1, 1), start + n.length)
    panner.connect(out)
    out = panner
  }
  source.connect(filter).connect(envelope(v, start, n.volume, n.attack ?? 0.005, n.length, out))
  source.start(start, Math.random() * 1.5)
  source.stop(start + n.length + 0.05)
}

/** Notes of a cheerful (pentatonic) scale, by step: any of them sound good together. */
function scaleNote(step: number): number {
  const steps = [0, 2, 4, 7, 9]
  const octave = Math.floor(step / steps.length)
  const semitones = steps[((step % steps.length) + steps.length) % steps.length]! + 12 * octave
  return 392 * Math.pow(2, semitones / 12) // counted up from G4
}

/**
 * The two notes of the join chime for a seat: a step up the scale for each
 * new seat, starting again every five seats so it never climbs into shrill
 * territory (top note A5, 880 Hz).
 */
export function joinNotes(seat: number): [number, number] {
  const whole = Number.isFinite(seat) ? Math.floor(seat) : 0
  const step = ((whole % 5) + 5) % 5
  return [scaleNote(step), scaleNote(step + 2)]
}

/** The pitch of a "+N" tally tick: higher for more points (1 to 4 and up). */
export function tallyNote(points: number): number {
  const steps = [5, 7, 8, 10] // G5, B5, D6, G6
  return scaleNote(steps[clamp(Math.round(points), 1, 4) - 1]!)
}

// ---- The sounds -----------------------------------------------------------

/** A small water-drop pop (the last seconds of the clock). Each later slot sits a little higher. */
export function playPop(slot: 1 | 2 | 3 = 1, when?: When): void {
  play('pop', when, LEVEL.pop, 0.025, (v) => {
    droplet(v, humanize(slot === 1 ? 520 : slot === 2 ? 640 : 780), 0.75)
  })
}

/** Something taken back: the pop in reverse, falling away. */
export function playUndo(when?: When): void {
  play('undo', when, LEVEL.undo, 0.06, (v) => {
    tone(v, { from: 760, to: 300, glide: 0.09, length: 0.13, volume: 0.4, wet: 0.08 })
    noise(v, { filter: 'highpass', from: 3500, length: 0.03, volume: 0.05, wet: 0 })
  })
}

/** A square that can't be used: a muffled double knock (pitched high enough for a TV's small speakers). */
export function playBlocked(when?: When): void {
  play('blocked', when, LEVEL.blocked, 0.2, (v) => {
    for (const [at, pitch] of [
      [0, 294],
      [0.11, 262],
    ] as const) {
      tone(v, { at, type: 'triangle', from: pitch * 1.06, to: pitch, glide: 0.025, length: 0.1, volume: 0.32, attack: 0.002, wet: 0.05 })
      tone(v, { at, from: pitch * 2.12, to: pitch * 2, glide: 0.025, length: 0.05, volume: 0.08, attack: 0.002, wet: 0 })
      noise(v, { at, filter: 'lowpass', from: 1100, length: 0.04, volume: 0.12, wet: 0 })
    }
  })
}

/**
 * A secret answer locked in: a short wooden tock that gives
 * nothing away. In a big room many arrive at once, so tocks closer together
 * than a fifteenth of a second are merged into one rather than piling up.
 */
export function playLockIn(when?: When): void {
  play('lockIn', when, LEVEL.lockIn, 0.065, (v) => {
    const pitch = humanize(880, 20)
    // The body of the block, then its bright edge: both where TV speakers are at their best.
    tone(v, { from: pitch * 1.4, to: pitch, glide: 0.02, length: 0.11, volume: 0.4, attack: 0.0015, wet: 0.15 })
    tone(v, { type: 'triangle', from: pitch * 2.72, length: 0.045, volume: 0.1, attack: 0.001, wet: 0 })
    noise(v, { filter: 'bandpass', from: pitch * 2.6, q: 3, length: 0.03, volume: 0.22, attack: 0.001, wet: 0 })
  })
}

/** Someone joined the room: two quick notes, a step higher for each new seat (marimba, then kalimba for the next five). */
export function playJoin(seat: number, when?: When): void {
  play('join', when, LEVEL.join, 0.12, (v) => {
    const [low, high] = joinNotes(seat)
    const whole = Number.isFinite(seat) ? Math.floor(seat) : 0
    const pan = ((((whole % 7) + 7) % 7) - 3) / 8
    const instrument = Math.floor(whole / 5) % 2 === 0 ? mallet : kalimba
    instrument(v, low, 0.3, { length: 0.4, pan })
    instrument(v, high, 0.3, { at: 0.085, length: 0.6, pan })
  })
}

/** Someone left: the same two notes, falling and quieter. */
export function playLeave(when?: When): void {
  play('leave', when, LEVEL.leave, 0.12, (v) => {
    mallet(v, scaleNote(4), 0.18, { length: 0.35 })
    mallet(v, scaleNote(1), 0.18, { at: 0.1, length: 0.5 })
  })
}

/** The game begins: a run up the scale, landing on a bell. */
export function playStart(when?: When): void {
  play('start', when, LEVEL.start, 1, (v) => {
    ;[0, 1, 2, 3, 4, 5].forEach((step, i) => mallet(v, scaleNote(step + 2), 0.24, { at: i * 0.065, length: 0.35, pan: -0.5 + i * 0.2 }))
    bell(v, scaleNote(10), 0.2, { at: 0.42, length: 1.6 })
    bell(v, scaleNote(7), 0.12, { at: 0.42, length: 1.4 })
  })
}

/**
 * A new round: diving deeper. A sonar ping that echoes from one side to the
 * other, with a few bubbles rising past.
 */
export function playNewRound(when?: When): void {
  play('newRound', when, LEVEL.newRound, 0.5, (v) => {
    for (const [at, pan, volume] of [
      [0, -0.4, 0.2],
      [0.38, 0.4, 0.09],
      [0.76, -0.2, 0.04],
    ] as const) {
      bell(v, 1046.5, volume, { at, pan, length: 0.9, shine: 0.25, wet: 0.5 })
    }
    for (let i = 0; i < 5; i++) droplet(v, humanize(700 + i * 120, 40), 0.18, { at: 0.12 + i * 0.09, pan: Math.sin(i * 2.1) * 0.6 })
  })
}

/** A new question is up: a two-note doorbell, so heads turn to the TV. */
export function playClue(when?: When): void {
  play('clue', when, LEVEL.clue, 0.4, (v) => {
    bell(v, 880, 0.2, { length: 1.1, shine: 1.2 })
    bell(v, 659.25, 0.2, { at: 0.18, length: 1.4, shine: 1.2 })
  })
}

/**
 * Everyone's secret answer is in, just before they are shown:
 * a quick rising run that lands on a bright note. Short, so the answers'
 * pops can follow straight after.
 */
export function playAllIn(when?: When): void {
  play('allIn', when, LEVEL.allIn, 0.5, (v) => {
    noise(v, { filter: 'bandpass', from: 700, to: 3200, q: 1.2, length: 0.2, volume: 0.1, attack: 0.16, wet: 0.2 })
    ;[2, 3, 5].forEach((step, i) => kalimba(v, scaleNote(step), 0.22, { at: i * 0.055, length: 0.4, pan: -0.3 + i * 0.3 }))
    bell(v, scaleNote(8), 0.14, { at: 0.165, length: 1, shine: 1 })
  })
}

/**
 * The reveal: rushing air sweeping across the
 * room, then two landings and a glint as the real answer settles. The thuds carry a higher echo of themselves, so small TV
 * speakers, which can't play the deep part, still let you hear them.
 */
export function playWhoosh(when?: When): void {
  play('whoosh', when, LEVEL.whoosh, 0.5, (v) => {
    noise(v, { filter: 'bandpass', from: 2800, to: 300, q: 0.9, length: 0.5, volume: 0.32, attack: 0.16, pan: -0.6, panTo: 0.4, wet: 0.3 })
    tone(v, { at: 0.34, from: 165, to: 60, length: 0.32, volume: 0.45, attack: 0.004, wet: 0.08 })
    tone(v, { at: 0.34, from: 330, to: 125, length: 0.14, volume: 0.2, attack: 0.004, wet: 0.05 })
    noise(v, { at: 0.34, filter: 'lowpass', from: 600, length: 0.1, volume: 0.14, wet: 0.05 })
    tone(v, { at: 0.4, from: 230, to: 150, length: 0.2, volume: 0.22, attack: 0.004, wet: 0.08 })
    bell(v, scaleNote(10), 0.05, { at: 0.46, length: 1, shine: 1.2 })
  })
}

/**
 * One "+N" badge appearing at the scores: a little coin. Higher for more
 * points. Call it once per badge, as each one rises (with `when`, or at that
 * moment); `index` is the badge's place in the order (0 first). Ticks are
 * kept at least 70 ms apart, so even badges asked for all at once come out as
 * a quick run instead of one smeared clank, and they step left and right.
 */
export function playTally(points: number, index: number, when?: When): void {
  if (!(points > 0) || !(index >= 0) || index >= 16) return // a long run of ticks stops being fun
  const e = engine()
  if (!e) return
  try {
    tick(e, points, index, when)
  } catch {
    // no sound this time
  }
}

/** The coin itself: a low blip, then the note. It starts no sooner than 70 ms after the tick before it. */
function tick(e: Engine, points: number, index: number, when: When | undefined): void {
  const { at, pan } = readWhen(when)
  const asked = e.ctx.currentTime + LOOKAHEAD + at
  const last = index === 0 ? undefined : lastStarted.get('tally')
  const t0 = last === undefined ? asked : Math.max(asked, last + 0.07)
  lastStarted.set('tally', t0)
  const v: Voice = { e, t0, gain: LEVEL.tally, pan: clamp(pan + (index % 2 === 0 ? -0.2 : 0.2), -1, 1) }
  const pitch = tallyNote(points)
  tone(v, { from: pitch * 0.75, length: 0.06, volume: 0.16, attack: 0.002, wet: 0.05 })
  tone(v, { at: 0.035, from: pitch, length: 0.18, volume: 0.22, attack: 0.002, wet: 0.2 })
  tone(v, { at: 0.035, type: 'square', from: pitch, length: 0.12, volume: 0.015, attack: 0.002, wet: 0 })
}

/** The round's points are in. How it sounds depends on how well the room did (see `roundMood`). */
export function playScore(mood: Mood, when?: When): void {
  play('score', when, mood === 'none' ? LEVEL.scoreNone : LEVEL.score, 0.5, (v) => {
    if (mood === 'none') {
      // Nobody close: a gentle "aww" of two falling bells.
      bell(v, 523.25, 0.16, { length: 0.9, shine: 0.8 })
      bell(v, 392, 0.16, { at: 0.22, length: 1.3, shine: 0.8 })
      return
    }
    // Somebody scored: a rising bell figure, longer the better it went.
    const notes = mood === 'bullseye' ? [0, 2, 4, 5, 7] : mood === 'good' ? [0, 2, 4, 7] : [0, 4, 7]
    notes.forEach((step, i) => bell(v, scaleNote(step + 3), 0.17, { at: i * 0.09, length: 1.3, pan: -0.4 + i * 0.2 }))
    // A bullseye: a sprinkle of high sparkles on top.
    if (mood === 'bullseye') sparkle(v, 7, 0.06, 0.42)
  })
}

/** The end of the game: a short brass fanfare over a bell, with sparkles. */
export function playFanfare(when?: When): void {
  play('fanfare', when, LEVEL.fanfare, 2, (v) => {
    const G4 = 392
    const C5 = 523.25
    const E5 = 659.25
    const G5 = 783.99
    const phrase: [number, number, number][] = [
      // note, start, length
      [G4, 0, 0.14],
      [C5, 0.16, 0.14],
      [E5, 0.32, 0.14],
      [G5, 0.48, 0.42],
      [E5, 0.94, 0.14],
      [G5, 1.1, 1.1],
    ]
    for (const [freq, at, length] of phrase) brass(v, freq, 0.11, { at, length })
    // The final chord, held under the last note.
    for (const freq of [C5, E5]) brass(v, freq, 0.06, { at: 1.1, length: 1.1, pan: freq === C5 ? -0.4 : 0.4 })
    bell(v, C5 * 2, 0.15, { at: 1.1, length: 2 })
    for (let i = 0; i < 8; i++) {
      bell(v, scaleNote(12 + ((i * 2) % 7)), 0.05, { at: 1.2 + i * 0.08, length: 0.7, shine: 2.4, pan: Math.sin(i * 1.3) * 0.8, wet: 0.6 })
    }
  })
}

/** The Final Catch's wager: a little pile of coins, then a shimmer. */
export function playCoins(when?: When): void {
  play('coins', when, LEVEL.coins, 1, (v) => {
    ;[5, 7, 6, 8, 10].forEach((step, i) => {
      const pitch = humanize(scaleNote(step), 10)
      tone(v, { at: i * 0.075, from: pitch * 0.75, length: 0.06, volume: 0.14, attack: 0.002, wet: 0.05, pan: (i % 2 ? 0.25 : -0.25) })
      tone(v, { at: i * 0.075 + 0.035, from: pitch, length: 0.2, volume: 0.2, attack: 0.002, wet: 0.25, pan: (i % 2 ? 0.25 : -0.25) })
    })
    sparkle(v, 4, 0.045, 0.4)
  })
}

/**
 * The drumroll before an award's winner: a snare roll that swells for
 * `seconds` (the screen's own drumroll), ending on a cymbal and a bright chord.
 */
export function playDrumroll(seconds: number, when?: When): void {
  const length = Number.isFinite(seconds) ? Math.min(4, Math.max(0.5, seconds)) : 2
  play('drumroll', when, LEVEL.drumroll, length, (v) => {
    const hits = Math.round(length / 0.045)
    for (let i = 0; i < hits; i++) {
      const at = i * 0.045
      const swell = 0.03 + 0.11 * Math.pow(i / hits, 1.6)
      noise(v, { at, filter: 'bandpass', from: humanize(1900, 60), q: 0.7, length: 0.05, volume: swell, attack: 0.002, pan: i % 2 ? 0.15 : -0.15, wet: 0.1 })
      if (i % 2 === 0) tone(v, { at, type: 'triangle', from: 210, to: 180, length: 0.05, volume: swell * 0.5, attack: 0.002, wet: 0 })
    }
    // The hit: a cymbal, a low thump and a bright chord, landing as the winner appears.
    noise(v, { at: length, filter: 'highpass', from: 5000, to: 3000, q: 0.5, length: 1.3, volume: 0.13, attack: 0.003, wet: 0.45 })
    tone(v, { at: length, from: 140, to: 70, length: 0.3, volume: 0.4, attack: 0.003, wet: 0.1 })
    tone(v, { at: length, from: 280, to: 140, length: 0.15, volume: 0.18, attack: 0.003, wet: 0.05 })
  })
}

/** An award lands (after the drumroll): a bright bell chord with sparkles. The top score gets the fanfare instead. */
export function playAward(when?: When): void {
  play('award', when, LEVEL.award, 1, (v) => {
    ;[0, 2, 4].forEach((step, i) => bell(v, scaleNote(step + 5), 0.14, { at: i * 0.05, length: 1.5, pan: -0.3 + i * 0.3 }))
    sparkle(v, 6, 0.05, 0.2)
  })
}

// ---- Phones -------------------------------------------------------------

/** On a phone: a new question to answer. */
export function playYourTurn(when?: When): void {
  play('yourTurn', when, LEVEL.yourTurn, 0.3, (v) => {
    mallet(v, scaleNote(4), 0.26, { length: 0.35 })
    mallet(v, scaleNote(7), 0.3, { at: 0.11, length: 0.6 })
  })
}

/** On a phone: you're in the room. Best played from the Join tap itself, which also starts sound on iPhones. */
export function playJoined(when?: When): void {
  play('joined', when, LEVEL.joined, 0.5, (v) => {
    kalimba(v, scaleNote(0), 0.26, { length: 0.45 })
    kalimba(v, scaleNote(3), 0.28, { at: 0.09, length: 0.7 })
  })
}

/**
 * On a phone: your points for the round. A coin for each point (up to four),
 * climbing; three points or more (a bullseye's worth) adds a bell and
 * sparkles. Nothing scored: a soft, kind "aww".
 */
export function playResult(points: number, when?: When): void {
  play('result', when, LEVEL.result, 0.5, (v) => {
    if (!(points > 0)) {
      mallet(v, scaleNote(3), 0.16, { length: 0.35 })
      mallet(v, scaleNote(1), 0.14, { at: 0.16, length: 0.6, wet: 0.3 })
      return
    }
    const coins = Math.min(4, Math.round(points))
    for (let i = 0; i < coins; i++) {
      const pitch = scaleNote(5 + i)
      tone(v, { at: i * 0.09, from: pitch * 0.75, length: 0.06, volume: 0.16, attack: 0.002, wet: 0.05 })
      tone(v, { at: i * 0.09 + 0.035, from: pitch, length: 0.2, volume: 0.22, attack: 0.002, wet: 0.2 })
    }
    if (points >= 3) {
      const after = coins * 0.09 + 0.05
      bell(v, scaleNote(10), 0.14, { at: after, length: 1.2 })
      sparkle(v, 5, 0.05, after + 0.05)
    }
  })
}

/** On a phone: the game is over. A little winner's run for the winner; a gentle "that's the game" for everyone else. */
export function playGameOver(won: boolean, when?: When): void {
  play('gameOver', when, LEVEL.gameOver, 2, (v) => {
    if (!won) {
      kalimba(v, scaleNote(3), 0.14, { length: 0.5 })
      kalimba(v, scaleNote(5), 0.14, { at: 0.13, length: 0.9 })
      return
    }
    ;[0, 2, 3, 5].forEach((step, i) => kalimba(v, scaleNote(step), 0.24, { at: i * 0.06, length: 0.5, pan: -0.3 + i * 0.2 }))
    bell(v, scaleNote(10), 0.15, { at: 0.24, length: 1.6 })
    sparkle(v, 6, 0.05, 0.32)
  })
}

// ---- Buzzes -------------------------------------------------------------

/**
 * A short buzz on phones that can (most Android phones; iPhones can't). The
 * pattern is milliseconds of buzz and pause, in turn. Follows the sound
 * setting, so a muted phone stays still too.
 */
export function buzz(pattern: number | number[]): void {
  if (muted || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
  try {
    navigator.vibrate(pattern)
  } catch {
    // Some browsers refuse without a recent tap; a missing buzz doesn't matter.
  }
}

export type HapticKind = 'turn' | 'success' | 'error' | 'score'

/**
 * The buzz pattern for each moment (milliseconds of buzz and pause, in turn):
 *   turn     your turn: two firm pulses
 *   success  done (joined, locked in): one short tap
 *   error    not accepted: three quick taps
 *   score    a short pulse per point (`amount`, up to four), with a long one
 *            on top for three points or more; nothing for no points
 */
export function hapticPattern(kind: HapticKind, amount = 1): number[] {
  switch (kind) {
    case 'turn':
      return [70, 60, 70]
    case 'success':
      return [30]
    case 'error':
      return [30, 40, 30, 40, 30]
    case 'score': {
      const pulses = Number.isFinite(amount) ? Math.min(4, Math.max(0, Math.round(amount))) : 0
      const pattern: number[] = []
      for (let i = 0; i < pulses; i++) pattern.push(25, 50)
      if (pulses > 0 && amount >= 3) pattern.push(120)
      else pattern.pop() // no pause needed after the last pulse
      return pattern
    }
  }
}

/** Buzz the phone for a moment of the game (see `hapticPattern`). Follows the sound setting, like `buzz`. */
export function haptic(kind: HapticKind, amount?: number): void {
  const pattern = hapticPattern(kind, amount)
  if (pattern.length > 0) buzz(pattern)
}
