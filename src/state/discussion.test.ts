import { describe, expect, it } from 'vitest'
import { validateQuestion } from '../questions/validate.ts'
import { buildPhoneState, type RosterEntry } from '../net/protocol.ts'
import { cardDiscuss, toCard, toCards } from './deck.ts'
import { createInitialState, gameReducer, type GameState, talkComesNext, talkingPoints, type Tier } from './gameReducer.ts'
import { upgradeSavedGame } from './savedGame.ts'
import { fixedRandom, newcomer, sampleQuestion, storyQuestion } from './testHelpers.ts'

const T0 = 1_000_000
const POINTS = ['Who has had one like this?', 'What would make you stop and check?']

/** A one-round game of two questions with discussion points, on the first question's reveal. */
function onReveal(settings: { discuss?: boolean } = {}): GameState {
  let state = createInitialState()
  if (settings.discuss !== undefined) state = gameReducer(state, { type: 'CONFIGURE', settings: { discuss: settings.discuss } })
  const cards = [toCard(sampleQuestion('D1', 'medium', 'phishing', { discuss: POINTS }), fixedRandom), toCard(sampleQuestion('D2', 'medium'), fixedRandom)]
  state = gameReducer(state, { type: 'CONFIGURE', settings: { rounds: 1 } })
  state = gameReducer(state, { type: 'START', players: [newcomer(0)], gameId: 'g1', deal: { plan: ['medium'] as Tier[], rounds: [cards] } })
  state = gameReducer(state, { type: 'NEXT', now: T0 })
  return gameReducer(state, { type: 'REVEAL', now: T0 + 1000 })
}

describe('discussion points', () => {
  it('are on by default, and can be switched in the lobby', () => {
    expect(createInitialState().settings.discuss).toBe(true)
    expect(gameReducer(createInitialState(), { type: 'CONFIGURE', settings: { discuss: false } }).settings.discuss).toBe(false)
  })

  it('come after the reveal: Next shows them, the next Next moves on', () => {
    let state = onReveal()
    expect(state.phase).toBe('reveal')
    expect(talkComesNext(state)).toBe(true)
    expect(talkingPoints(state)).toBeNull()
    state = gameReducer(state, { type: 'NEXT', now: T0 + 2000 })
    expect(state).toMatchObject({ phase: 'reveal', talk: true, index: 0 })
    expect(talkingPoints(state)).toEqual(POINTS)
    expect(talkComesNext(state)).toBe(false)
    state = gameReducer(state, { type: 'NEXT', now: T0 + 3000 })
    expect(state).toMatchObject({ phase: 'question', talk: false, index: 1 })
  })

  it('are skipped when switched off, and for a question without any', () => {
    let state = onReveal({ discuss: false })
    expect(talkComesNext(state)).toBe(false)
    state = gameReducer(state, { type: 'NEXT', now: T0 + 2000 })
    expect(state).toMatchObject({ phase: 'question', index: 1 })
    // The second question has none: its Next goes straight to the leaderboard.
    state = gameReducer(state, { type: 'DISCUSSION', on: true })
    state = gameReducer(state, { type: 'REVEAL', now: T0 + 3000 })
    expect(talkComesNext(state)).toBe(false)
    expect(gameReducer(state, { type: 'NEXT', now: T0 + 4000 }).phase).toBe('leaderboard')
  })

  it('can be switched on and off mid-game; switching off while they show hides them', () => {
    let state = gameReducer(onReveal(), { type: 'NEXT', now: T0 + 2000 })
    expect(state.talk).toBe(true)
    state = gameReducer(state, { type: 'DISCUSSION', on: false })
    expect(state).toMatchObject({ phase: 'reveal', talk: false })
    expect(state.settings.discuss).toBe(false)
    expect(gameReducer(state, { type: 'DISCUSSION', on: false })).toBe(state)
    state = gameReducer(state, { type: 'DISCUSSION', on: true })
    expect(talkComesNext(state)).toBe(true)
  })

  it('are skipped when the host says there is no remote to show them on', () => {
    const state = gameReducer(onReveal(), { type: 'NEXT', now: T0 + 2000, talk: false })
    expect(state).toMatchObject({ phase: 'question', talk: false, index: 1 })
  })

  it('never reach the phones: they only hear it is time to talk', () => {
    const roster: RosterEntry[] = [{ token: 'token-p0-1234', id: 'p0', name: 'Ana', fish: 'koi', online: true, relayed: false }]
    const reveal = onReveal()
    expect(buildPhoneState({ game: reveal, room: 'BCDF', roster, token: 'token-p0-1234', now: T0 }).talking).toBe(false)
    const talking = gameReducer(reveal, { type: 'NEXT', now: T0 })
    const phone = buildPhoneState({ game: talking, room: 'BCDF', roster, token: 'token-p0-1234', now: T0 })
    expect(phone.talking).toBe(true)
    for (const point of POINTS) expect(JSON.stringify(phone)).not.toContain(point)
  })

  it('come after a story’s last part only', () => {
    const cards = toCards(storyQuestion('ST9', 'hard', 3, { discuss: POINTS }), fixedRandom)
    expect(cards.map(cardDiscuss)).toEqual([[], [], POINTS])
    // Every part still passes the checker (a saved game checks them again).
    for (const card of cards) expect(validateQuestion(card.question, 'test', null)).toEqual([])
  })

  it('survive a save, and a save from before them carries on without', () => {
    const talking = gameReducer(onReveal(), { type: 'NEXT', now: T0 })
    expect(upgradeSavedGame({ savedAt: T0, game: talking }, T0)).toEqual(talking)
    const { talk: _t, ...older } = onReveal()
    const restored = upgradeSavedGame({ savedAt: T0, game: { ...older, version: 4, settings: { ...older.settings, discuss: undefined } } }, T0)
    expect(restored).toMatchObject({ phase: 'reveal', talk: false })
    expect(restored?.settings.discuss).toBe(true)
  })
})

describe('the checker and discussion points', () => {
  const check = (discuss: unknown) => validateQuestion({ ...sampleQuestion('C1'), discuss }, 'test', null)
  it('takes one to three short lines', () => {
    expect(check(POINTS)).toEqual([])
    expect(check(['One.'])).toEqual([])
  })
  it('turns down an empty list, too many, blanks and long ones', () => {
    for (const bad of [[], ['a', 'b', 'c', 'd'], [''], ['x'.repeat(161)], 'Talk about it.']) expect(check(bad).join(' ')).toMatch(/"discuss"/)
  })
})
