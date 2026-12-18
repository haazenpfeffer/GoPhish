import { describe, expect, it } from 'vitest'
import { cardAnswer } from './deck.ts'
import {
  createInitialState,
  currentCard,
  currentRound,
  gameReducer,
  type GameState,
  isFinalCatch,
  MAX_PLAYERS,
  rankedPlayers,
  roundPoints,
  scaledTimer,
  standings,
  timeLeft,
} from './gameReducer.ts'
import { CATEGORY_IDS, readSettings, type Tier } from './rules.ts'
import { ROOM_EXPIRY_MS, upgradeSavedGame } from './savedGame.ts'
import { deadWrongPenalty, fairWager, maxWager, onConsolation, partialPoints, pointsFor, questionValue, SCORING, streakBonus, wagerResult } from './scoring.ts'
import { AWARD_BOOK } from './awardBook.ts'
import { ceremonySteps } from './awards.ts'
import { toCard, toCards } from './deck.ts'
import { fixedRandom, newcomer, pickQuestion, rankQuestion, sampleDeal, sampleQuestion, startedGame, storyQuestion } from './testHelpers.ts'

const started = startedGame

describe('lobby settings', () => {
  it('starts with the spec’s defaults: 3 rounds of 6, 30 seconds, every category, Roast mode on', () => {
    const { settings } = createInitialState()
    expect(settings).toMatchObject({ mode: 'mix', rounds: 3, perRound: 6, timer: 30, roast: true })
    expect(settings.categories).toEqual([...CATEGORY_IDS])
  })

  it('switches between every question type and phishing-or-legit only', () => {
    let state = gameReducer(createInitialState(), { type: 'CONFIGURE', settings: { mode: 'phish-or-legit' } })
    expect(state.settings.mode).toBe('phish-or-legit')
    state = gameReducer(state, { type: 'CONFIGURE', settings: { mode: 'speed-round' as never } })
    expect(state.settings.mode).toBe('mix')
  })

  it('switches on a category added since the settings were saved, but not one the host switched off', () => {
    // Saved before the game knew which categories there were: the new ones come on, the host's choice stays.
    const old = readSettings({ categories: ['email', 'bec'] })
    expect(old.categories).toEqual(['email', 'bec', 'smishing', 'ransomware'])
    expect(old.mode).toBe('mix')
    // Saved since: a category the host switched off stays off.
    const off = gameReducer(createInitialState(), { type: 'CONFIGURE', settings: { categories: CATEGORY_IDS.filter((c) => c !== 'smishing') } }).settings
    expect(readSettings(JSON.parse(JSON.stringify(off))).categories).not.toContain('smishing')
    // A category the game doesn't know (yet, or any more) is dropped.
    expect(readSettings({ categories: ['email', 'fax'], known: [...CATEGORY_IDS, 'fax'] }).categories).toEqual(['email'])
  })

  it('changes settings, ignoring values that are not on offer', () => {
    let state = gameReducer(createInitialState(), { type: 'CONFIGURE', settings: { rounds: 2, timer: 45 } })
    expect(state.settings).toMatchObject({ rounds: 2, timer: 45 })
    state = gameReducer(state, { type: 'CONFIGURE', settings: { timer: 37 } })
    expect(state.settings.timer).toBe(30)
  })

  it('keeps at least one category on', () => {
    let state = gameReducer(createInitialState(), { type: 'CONFIGURE', settings: { categories: ['email'] } })
    expect(state.settings.categories).toEqual(['email'])
    const before = state
    state = gameReducer(state, { type: 'CONFIGURE', settings: { categories: [] } })
    expect(state).toBe(before)
  })

  it('locks the settings once the game starts', () => {
    const state = started()
    expect(gameReducer(state, { type: 'CONFIGURE', settings: { rounds: 1 } })).toBe(state)
  })

  it('scales each question’s own timer by the setting, never below 10 seconds', () => {
    expect(scaledTimer(30, 30)).toBe(30)
    expect(scaledTimer(20, 45)).toBe(30)
    expect(scaledTimer(10, 20)).toBe(10)
  })
})

describe('starting a game', () => {
  it('needs at least one player', () => {
    const lobby = createInitialState()
    expect(gameReducer(lobby, { type: 'START', players: [], gameId: 'g', deal: sampleDeal() })).toBe(lobby)
  })

  it('needs questions to play', () => {
    const lobby = createInitialState()
    expect(gameReducer(lobby, { type: 'START', players: [newcomer(0)], gameId: 'g', deal: { plan: [], rounds: [] } })).toBe(lobby)
  })

  it('opens on round 1’s title card, the rounds climbing from Shallow Water to Deep Sea', () => {
    const state = started()
    expect(state.phase).toBe('intro')
    expect(state.plan).toEqual(['easy', 'medium', 'hard'])
    expect(currentRound(state)).toMatchObject({ number: 1, total: 3, name: 'Shallow Water', label: 'Easy' })
    expect(state.players.map((p) => p.score)).toEqual([0, 0, 0])
  })

  it('plans shorter games', () => {
    expect(started(1, { rounds: 2 }).plan).toEqual(['easy', 'hard'])
    expect(started(1, { rounds: 1 }).plan).toEqual(['medium'])
  })
})

describe('players during a game', () => {
  it('lets a late arrival in at 0 points, last in arrival order, to play along', () => {
    const state = gameReducer(started(2), { type: 'ADD_PLAYER', player: newcomer(9) })
    expect(state.players.at(-1)).toMatchObject({ id: 'p9', score: 0, arrival: 2, late: true })
    expect(state.players.map((p) => p.late)).toEqual([false, false, true])
    // Only those there from the start are on the leaderboard.
    expect(rankedPlayers(state.players).map((p) => p.id)).toEqual(['p0', 'p1'])
  })

  it('never seats more than 24, or the same player twice', () => {
    let state = started(MAX_PLAYERS)
    expect(gameReducer(state, { type: 'ADD_PLAYER', player: newcomer(99) })).toBe(state)
    state = started(2)
    expect(gameReducer(state, { type: 'ADD_PLAYER', player: newcomer(1) })).toBe(state)
  })

  it('takes a player out, and back to the lobby clears the game but keeps the settings', () => {
    let state = gameReducer(started(3), { type: 'REMOVE_PLAYER', playerId: 'p1' })
    expect(state.players.map((p) => p.id)).toEqual(['p0', 'p2'])
    state = gameReducer(gameReducer(state, { type: 'CONFIGURE', settings: { rounds: 1 } }), { type: 'LOBBY' })
    expect(state).toMatchObject({ phase: 'lobby', players: [], gameId: '' })
  })
})

describe('saved games', () => {
  const now = 1_000_000_000
  it('restores a game in progress after a reload', () => {
    const game = started()
    expect(upgradeSavedGame({ savedAt: now - 1000, game }, now)).toEqual(game)
  })

  it('opens a fresh lobby, keeping the settings, once the room has expired', () => {
    const game = { ...started(), settings: { ...started().settings, timer: 60 } }
    const restored = upgradeSavedGame({ savedAt: now - ROOM_EXPIRY_MS - 1, game }, now)
    expect(restored).toMatchObject({ phase: 'lobby', players: [] })
    expect(restored?.settings.timer).toBe(60)
  })

  it('keeps a story’s parts through a save, and drops a save with a broken one', () => {
    const story = toCards(storyQuestion('ST1'), fixedRandom)
    const deal = { plan: ['easy', 'medium', 'hard'] as Tier[], rounds: [sampleDeal().rounds[0]!, sampleDeal().rounds[1]!, [...sampleDeal().rounds[2]!, ...story]], finalCatch: true }
    const game = gameReducer(createInitialState(), { type: 'START', players: [newcomer(1)], gameId: 'g1', deal })
    expect(game.finalCatch).toBe(true)
    expect(upgradeSavedGame({ savedAt: now, game }, now)).toEqual(game)
    const broken = { ...game, rounds: [game.rounds[0], game.rounds[1], [...game.rounds[2]!.slice(0, -1), { ...story[2], part: { number: 4, of: 3 } }]] }
    expect(upgradeSavedGame({ savedAt: now, game: broken }, now)).toBeNull()
  })

  it('does not trust a damaged save', () => {
    const game = started()
    expect(upgradeSavedGame({ savedAt: now, game: { ...game, players: [{ id: 'x' }] } }, now)).toBeNull()
    expect(upgradeSavedGame({ savedAt: now, game: { ...game, version: 99 } }, now)).toBeNull()
    expect(upgradeSavedGame('nonsense', now)).toBeNull()
  })
})

// ---- Build step 2: questions, answers, reveals and the leaderboard ------------------

const T0 = 1_000_000

/** Started, and on the first question (its timer started at T0). */
function onQuestion(count = 3, settings?: Parameters<typeof started>[1]): GameState {
  return gameReducer(started(count, settings), { type: 'NEXT', now: T0 })
}

const answer = (state: GameState, playerId: string, choice: string, now: number, report = false) =>
  gameReducer(state, { type: 'ANSWER', playerId, n: state.asked, choice, report, now })

describe('a question', () => {
  it('goes from the title card to question 1, with its timer running', () => {
    const state = onQuestion()
    expect(state).toMatchObject({ phase: 'question', round: 0, index: 0, asked: 1, limit: 30_000, deadline: T0 + 30_000 })
    expect(currentCard(state)?.question.id).toBe('Q00')
    expect(timeLeft(state, T0 + 10_000)).toBe(20_000)
  })

  it('scales the timer by the lobby setting', () => {
    expect(onQuestion(1, { timer: 60 }).limit).toBe(60_000)
  })

  it('takes each player’s answer, only for this question', () => {
    let state = onQuestion()
    state = answer(state, 'p0', 'phishing', T0 + 5000, true)
    expect(state.answers.p0).toEqual({ choice: 'phishing', left: 25_000, report: true })
    // An answer meant for an earlier question, a button that doesn't exist, or someone not playing: ignored.
    expect(gameReducer(state, { type: 'ANSWER', playerId: 'p1', n: 0, choice: 'legit', report: false, now: T0 })).toBe(state)
    expect(answer(state, 'p1', 'maybe', T0)).toBe(state)
    expect(answer(state, 'stranger', 'legit', T0)).toBe(state)
    // Too late.
    expect(answer(state, 'p1', 'legit', T0 + 30_000)).toBe(state)
  })

  it('lets a player change their answer until time is up; the last one counts, and scores for speed from when it was given', () => {
    let state = onQuestion()
    // Q00's answer is phishing. p0 guesses legit straight away, then changes to phishing halfway through.
    state = answer(state, 'p0', 'legit', T0 + 1000)
    state = answer(state, 'p0', 'phishing', T0 + 15_000)
    expect(state.answers.p0).toEqual({ choice: 'phishing', left: 15_000, report: false })
    expect(Object.keys(state.answers)).toEqual(['p0'])
    // The same answer sent again (a phone re-sending it) changes nothing, not even its time.
    expect(answer(state, 'p0', 'phishing', T0 + 20_000)).toBe(state)
    // Switching only "Report it anyway" keeps the time it was answered.
    state = answer(state, 'p0', 'phishing', T0 + 20_000, true)
    expect(state.answers.p0).toEqual({ choice: 'phishing', left: 15_000, report: true })
    // No change once time is up, or while paused.
    expect(answer(state, 'p0', 'legit', T0 + 30_000)).toBe(state)
    const paused = gameReducer(state, { type: 'PAUSE', now: T0 + 25_000 })
    expect(answer(paused, 'p0', 'legit', T0 + 26_000)).toBe(paused)
    // Scored on the last answer: right, with half the time left.
    state = gameReducer(state, { type: 'REVEAL', now: T0 + 30_000 })
    expect(state.history.at(-1)?.results.p0).toEqual({ correct: true, points: 1000 + 250, streak: 1, deadWrong: false, wager: 0 })
  })

  it('pauses and resumes the timer, taking no answers while paused', () => {
    let state = gameReducer(onQuestion(), { type: 'PAUSE', now: T0 + 10_000 })
    expect(state).toMatchObject({ deadline: null, pausedLeft: 20_000 })
    expect(timeLeft(state, T0 + 50_000)).toBe(20_000)
    expect(answer(state, 'p0', 'phishing', T0 + 11_000)).toBe(state)
    state = gameReducer(state, { type: 'RESUME', now: T0 + 60_000 })
    expect(state).toMatchObject({ deadline: T0 + 80_000, pausedLeft: null })
  })
})

describe('the reveal and scoring', () => {
  it('scores right answers by difficulty, speed and streak, and nothing for wrong or missing ones', () => {
    let state = onQuestion()
    // Q00's answer is phishing. p0 is right with 3/4 of the time left, p1 is wrong, p2 never answers.
    state = answer(state, 'p0', 'phishing', T0 + 7500)
    state = answer(state, 'p1', 'legit', T0 + 1000)
    state = gameReducer(state, { type: 'REVEAL', now: T0 + 30_000 })
    expect(state.phase).toBe('reveal')
    const result = state.history.at(-1)?.results
    expect(result?.p0).toEqual({ correct: true, points: 1000 + 375, streak: 1, deadWrong: false, wager: 0 })
    expect(result?.p1).toEqual({ correct: false, points: 0, streak: 0, deadWrong: false, wager: 0 })
    expect(result?.p2).toEqual({ correct: null, points: 0, streak: 0, deadWrong: false, wager: 0 })
    expect(state.players.map((p) => p.score)).toEqual([1375, 0, 0])
  })

  it('adds the streak bonus from the second right answer in a row', () => {
    let state = onQuestion(1)
    state = answer(state, 'p0', 'phishing', T0 + 30_000 - 1)
    state = gameReducer(state, { type: 'REVEAL', now: T0 + 30_000 })
    state = gameReducer(state, { type: 'NEXT', now: T0 + 40_000 })
    // Q01's answer is legit; answered at the buzzer (no speed bonus).
    expect(cardAnswer(currentCard(state)!)).toBe('legit')
    state = answer(state, 'p0', 'legit', T0 + 70_000 - 1)
    state = gameReducer(state, { type: 'REVEAL', now: T0 + 70_000 })
    expect(state.history.at(-1)?.results.p0).toEqual({ correct: true, points: 1000 + 0 + 100, streak: 2, deadWrong: false, wager: 0 })
  })

  it('skipping counts for nobody and leaves streaks alone', () => {
    let state = onQuestion(2)
    state = { ...state, players: state.players.map((p) => ({ ...p, streak: 3 })) }
    state = answer(state, 'p0', 'phishing', T0 + 1000)
    state = gameReducer(state, { type: 'SKIP', now: T0 + 2000 })
    expect(state).toMatchObject({ phase: 'question', index: 1, asked: 2 })
    expect(state.history.at(-1)).toMatchObject({ id: 'Q00', skipped: true })
    expect(state.players.map((p) => [p.score, p.streak])).toEqual([
      [0, 3],
      [0, 3],
    ])
  })

  it('“Next” during a question reveals it at once', () => {
    const state = gameReducer(onQuestion(), { type: 'NEXT', now: T0 + 3000 })
    expect(state.phase).toBe('reveal')
  })
})

describe('rank-it', () => {
  it('scores a whole right order like any right answer, and a partial one at a quarter of the value per item in place', () => {
    const card = { question: rankQuestion('R1', 'medium'), order: ['a', 'b', 'c', 'd'] as ('a' | 'b' | 'c' | 'd')[] }
    const players = [0, 1, 2, 3].map(newcomer)
    let state = gameReducer(createInitialState(), { type: 'START', players, gameId: 'g', deal: { plan: ['medium'], rounds: [[card]] } })
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    expect(state.limit).toBe(45_000)
    state = answer(state, 'p3', 'cada', T0) // not an order: refused
    expect(state.answers.p3).toBeUndefined()
    state = answer(state, 'p0', 'cadb', T0) // all four, with the full time left
    state = answer(state, 'p1', 'cabd', T0) // two in place
    state = answer(state, 'p2', 'dbca', T0) // none in place
    state = answer(state, 'p3', 'cbad', T0) // one in place
    state = gameReducer(state, { type: 'REVEAL', now: T0 + 1000 })
    const results = state.history.at(-1)?.results
    expect(results?.p0).toEqual({ correct: true, points: 1500 + 500, streak: 1, deadWrong: false, wager: 0 })
    expect(results?.p1).toEqual({ correct: false, points: 750, streak: 0, deadWrong: false, wager: 0 })
    expect(results?.p2).toEqual({ correct: false, points: 0, streak: 0, deadWrong: false, wager: 0 })
    expect(results?.p3).toEqual({ correct: false, points: 375, streak: 0, deadWrong: false, wager: 0 })
    expect(partialPoints('hard', 2)).toBe(1000)
  })
})

describe('the dead wrong option', () => {
  it('costs half the question’s value and ends the streak; the other wrong options cost nothing', () => {
    // Shown in the order e, d, c, b, a: the right answer (written c) is shown as C, the dead wrong one (written e) as A.
    const card = { question: pickQuestion('M1', 'medium'), order: ['e', 'd', 'c', 'b', 'a'] as ('a' | 'b' | 'c' | 'd' | 'e')[] }
    const players = [0, 1, 2, 3].map(newcomer)
    let state = gameReducer(createInitialState(), { type: 'START', players, gameId: 'g', deal: { plan: ['medium'], rounds: [[card]] } })
    state = { ...state, players: state.players.map((p) => (p.id === 'p1' ? { ...p, score: 300, streak: 2 } : p)) }
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    expect(state.limit).toBe(20_000)
    state = answer(state, 'p0', 'c', T0) // right, with the full time left
    state = answer(state, 'p1', 'a', T0) // dead wrong
    state = answer(state, 'p2', 'b', T0) // wrong, but not dead wrong
    state = answer(state, 'p3', 'e', T0) // the last button: written a, also just wrong
    state = gameReducer(state, { type: 'REVEAL', now: T0 + 1000 })
    const results = state.history.at(-1)?.results
    expect(results?.p0).toEqual({ correct: true, points: 1500 + 500, streak: 1, deadWrong: false, wager: 0 })
    expect(results?.p1).toEqual({ correct: false, points: -750, streak: 0, deadWrong: true, wager: 0 })
    expect(results?.p2).toEqual({ correct: false, points: 0, streak: 0, deadWrong: false, wager: 0 })
    expect(results?.p3).toEqual({ correct: false, points: 0, streak: 0, deadWrong: false, wager: 0 })
    // A score can go below zero.
    expect(state.players.find((p) => p.id === 'p1')?.score).toBe(300 - 750)
    expect([deadWrongPenalty('easy'), deadWrongPenalty('medium'), deadWrongPenalty('hard')]).toEqual([-500, -750, -1000])
  })
})

describe('moving through the game', () => {
  it('plays every question of a round, then the leaderboard, then the next round', () => {
    let state = onQuestion(1)
    state = gameReducer(state, { type: 'REVEAL', now: T0 })
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    expect(state).toMatchObject({ phase: 'question', index: 1 })
    state = gameReducer(gameReducer(state, { type: 'REVEAL', now: T0 }), { type: 'NEXT', now: T0 })
    expect(state.phase).toBe('leaderboard')
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    expect(state).toMatchObject({ phase: 'intro', round: 1, index: 0 })
    expect(currentRound(state)?.name).toBe('Open Ocean')
  })

  it('waits on the last round’s leaderboard for the awards (they need their names)', () => {
    let state = started(1, { rounds: 1 }, 1)
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    state = gameReducer(state, { type: 'REVEAL', now: T0 })
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    expect(state.phase).toBe('leaderboard')
    expect(gameReducer(state, { type: 'NEXT', now: T0 })).toBe(state)
  })

  it('ranks players, ties sharing a place, and totals each round’s points', () => {
    expect(
      standings([
        { id: 'a', score: 10 },
        { id: 'b', score: 30 },
        { id: 'c', score: 10 },
      ]),
    ).toEqual([
      { id: 'b', score: 30, rank: 1 },
      { id: 'a', score: 10, rank: 2 },
      { id: 'c', score: 10, rank: 2 },
    ])
    let state = onQuestion(1)
    state = answer(state, 'p0', 'phishing', T0)
    state = gameReducer(state, { type: 'REVEAL', now: T0 + 1 })
    expect(roundPoints(state, 0)).toEqual({ p0: 1500 })
  })
})

describe('scoring numbers', () => {
  it('match the spec', () => {
    expect([questionValue('easy'), questionValue('medium'), questionValue('hard')]).toEqual([1000, 1500, 2000])
    expect([1, 2, 3, 6, 10].map(streakBonus)).toEqual([0, 100, 200, 500, 500])
    expect(pointsFor({ tier: 'hard', left: 15_000, limit: 30_000, streak: 1 })).toBe(2000 + SCORING.speedBonus / 2)
  })
})

describe('saved games mid-question', () => {
  it('come back exactly, answers and timer included', () => {
    let state = onQuestion()
    state = answer(state, 'p1', 'legit', T0 + 2000, true)
    expect(upgradeSavedGame({ savedAt: T0, game: state }, T0)).toEqual(state)
    state = gameReducer(state, { type: 'REVEAL', now: T0 + 30_000 })
    expect(upgradeSavedGame({ savedAt: T0, game: state }, T0)).toEqual(state)
  })

  it('are not trusted if a dealt question is damaged', () => {
    const state = onQuestion()
    const damaged = structuredClone(state)
    ;(damaged.rounds[0]![0]!.question as unknown as Record<string, unknown>).answer = 'perhaps'
    expect(upgradeSavedGame({ savedAt: T0, game: damaged }, T0)).toBeNull()
  })

  it('from build step 1 keep their settings and start in the lobby', () => {
    const old = { version: 1, gameId: 'x', phase: 'intro', settings: { rounds: 2, timer: 45 }, players: [], plan: ['easy'], round: 0 }
    expect(upgradeSavedGame({ savedAt: T0, game: old }, T0)).toMatchObject({ phase: 'lobby', settings: { rounds: 2, timer: 45 } })
  })
})

// ---- Build step 4: the Final Catch, the awards, and saves from step 3 -----------------

/** A one-round hard game of three phish-or-legit questions (phishing, legit, phishing), the last one the Final Catch. */
function catchGame(count = 3): GameState {
  const cards = [sampleQuestion('H0', 'hard'), sampleQuestion('H1', 'hard', 'legit'), sampleQuestion('H2', 'hard')].map((q) => toCard(q, fixedRandom))
  const players = Array.from({ length: count }, (_, i) => newcomer(i))
  return gameReducer(createInitialState(), { type: 'START', players, gameId: 'g', deal: { plan: ['hard'], rounds: [cards], finalCatch: true } })
}

/** Play the question on screen: these answers (all at its start), then the reveal. */
function playOut(state: GameState, answers: Record<string, string>, at = T0): GameState {
  for (const [id, choice] of Object.entries(answers)) state = answer(state, id, choice, at)
  return gameReducer(state, { type: 'REVEAL', now: at + 1000 })
}

describe('the Final Catch', () => {
  it('is always a hard question', () => {
    const easy = [toCard(sampleQuestion('E0', 'easy'), fixedRandom)]
    const lobby = createInitialState()
    expect(gameReducer(lobby, { type: 'START', players: [newcomer(0)], gameId: 'g', deal: { plan: ['easy'], rounds: [easy], finalCatch: true } })).toBe(lobby)
  })

  it('takes everyone’s wager before the last question, and settles it at the reveal', () => {
    let state = gameReducer(catchGame(), { type: 'NEXT', now: T0 })
    state = playOut(state, { p0: 'phishing', p1: 'phishing' }) // p0 and p1: 2,500 each
    state = gameReducer(state, { type: 'NEXT', now: T0 + 10_000 })
    state = playOut(state, { p0: 'legit' }, T0 + 10_000) // p0 only: 2,600 with the streak
    expect(state.players.map((p) => p.score)).toEqual([5100, 2500, 0])

    // Before the Final Catch: the wager, with nothing of the question shown yet.
    const asked = state.asked
    state = gameReducer(state, { type: 'NEXT', now: T0 + 20_000 })
    expect(state).toMatchObject({ phase: 'wager', asked, deadline: null })
    expect(isFinalCatch(state)).toBe(true)
    expect(currentCard(state)).toBeNull()

    // Wagers: more than half your points is cut down to half; the first one counts; someone with
    // no points can still wager the consolation amount (500), and no more.
    state = gameReducer(state, { type: 'WAGER', playerId: 'p0', amount: 999_999 })
    state = gameReducer(state, { type: 'WAGER', playerId: 'p0', amount: 10 })
    state = gameReducer(state, { type: 'WAGER', playerId: 'p1', amount: 1000 })
    state = gameReducer(state, { type: 'WAGER', playerId: 'p2', amount: 900 })
    expect(state.wagers).toEqual({ p0: 2550, p1: 1000, p2: 500 })
    expect(gameReducer(state, { type: 'WAGER', playerId: 'stranger', amount: 5 })).toBe(state)

    // The Final Catch itself: p0 wrong, p1 right, p2 no answer.
    state = gameReducer(state, { type: 'NEXT', now: T0 + 30_000 })
    expect(state).toMatchObject({ phase: 'question', asked: asked + 1 })
    expect(gameReducer(state, { type: 'WAGER', playerId: 'p2', amount: 0 })).toBe(state)
    state = playOut(state, { p0: 'legit', p1: 'phishing' }, T0 + 30_000)
    const results = state.history.at(-1)!
    expect(results.wagers).toEqual({ p0: 2550, p1: 1000, p2: 500 })
    expect([results.results.p0?.wager, results.results.p1?.wager, results.results.p2?.wager]).toEqual([-2550, 1000, -500])
    // The question still scores as usual: p1 gets its points plus the wager; p2's lost consolation wager goes below zero.
    expect(state.players.map((p) => p.score)).toEqual([5100 - 2550, 2500 + 2500 + 1000, -500])
    expect(roundPoints(state, 0)).toEqual({ p0: 2550, p1: 6000, p2: -500 })
    expect(state.wagers).toEqual({})
    expect(gameReducer(state, { type: 'NEXT', now: T0 + 40_000 }).phase).toBe('leaderboard')
  })

  it('someone playing along (joined late) answers the Final Catch but has nothing to wager', () => {
    let state = gameReducer(catchGame(), { type: 'NEXT', now: T0 })
    state = playOut(state, { p0: 'phishing' })
    state = gameReducer(state, { type: 'ADD_PLAYER', player: newcomer(7) })
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    state = playOut(state, { p7: 'legit' })
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    expect(state.phase).toBe('wager')
    expect(gameReducer(state, { type: 'WAGER', playerId: 'p7', amount: 500 })).toBe(state)
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    state = playOut(state, { p7: 'phishing' })
    expect(state.history.at(-1)?.results.p7).toMatchObject({ correct: true, wager: 0 })
  })

  it('a skipped Final Catch settles no wagers, and someone who leaves takes their wager with them', () => {
    let state = gameReducer(catchGame(), { type: 'NEXT', now: T0 })
    state = playOut(state, { p0: 'phishing' })
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    state = playOut(state, {})
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    state = gameReducer(state, { type: 'WAGER', playerId: 'p0', amount: 1000 })
    state = gameReducer(state, { type: 'WAGER', playerId: 'p1', amount: 0 })
    state = gameReducer(state, { type: 'REMOVE_PLAYER', playerId: 'p1' })
    expect(state.wagers).toEqual({ p0: 1000 })
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    state = gameReducer(state, { type: 'SKIP', now: T0 })
    expect(state.phase).toBe('leaderboard')
    expect(state.history.at(-1)).toMatchObject({ skipped: true, wagers: {} })
    expect(state.players[0]?.score).toBe(2500)
  })

  it('wagers follow the spec’s numbers', () => {
    expect(SCORING.wagerMax).toBe(0.5)
    expect(SCORING.wagerConsolation).toBe(500)
    // Half your points, but never less than the consolation amount (so a low score isn't worse off than none).
    expect([maxWager(5101), maxWager(1000), maxWager(999), maxWager(200), maxWager(0), maxWager(-750), maxWager(Number.NaN)]).toEqual([2550, 500, 500, 500, 500, 500, 500])
    expect([onConsolation(5101), onConsolation(1000), onConsolation(999), onConsolation(0), onConsolation(-750)]).toEqual([false, false, true, true, true])
    expect([fairWager(-5, 1000), fairWager(300.7, 1000), fairWager(Number.NaN, 1000), fairWager(800, 0)]).toEqual([0, 300, 0, 500])
    expect([wagerResult(400, true), wagerResult(400, false), wagerResult(400, null)]).toEqual([400, -400, -400])
  })
})

describe('the awards ceremony', () => {
  /** A finished game, on its final standings. */
  function finished(roast = true): GameState {
    let state = catchGame(3)
    state = { ...state, settings: { ...state.settings, roast } }
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    const rows: Record<string, string>[] = [{ p0: 'phishing', p1: 'legit' }, { p0: 'legit', p1: 'phishing' }, { p0: 'phishing' }]
    for (const answers of rows) {
      state = playOut(state, answers)
      state = gameReducer(state, { type: 'NEXT', now: T0 })
      if (state.phase === 'wager') state = gameReducer(state, { type: 'NEXT', now: T0 })
    }
    return state
  }

  it('starts from the final standings, gives everyone exactly one award, and shows them one at a time', () => {
    let state = finished()
    expect(state.phase).toBe('leaderboard')
    state = gameReducer(state, { type: 'AWARDS', book: AWARD_BOOK })
    expect(state).toMatchObject({ phase: 'awards', shown: 0 })
    expect(state.awards.map((a) => a.playerId).sort()).toEqual(['p0', 'p1', 'p2'])
    expect(state.awards[0]).toMatchObject({ id: 'big-catch', title: 'The Big Catch', playerId: 'p0', player: 'Player 0' })
    const steps = ceremonySteps(state.awards).length
    for (let i = 1; i <= steps + 1; i++) {
      state = gameReducer(state, { type: 'NEXT', now: T0 })
      expect(state.shown).toBe(i)
    }
    // After the summary, Next does nothing more.
    expect(gameReducer(state, { type: 'NEXT', now: T0 })).toBe(state)
    // A newcomer now waits for the next game.
    expect(gameReducer(state, { type: 'ADD_PLAYER', player: newcomer(7) })).toBe(state)
  })

  it('only after the last round', () => {
    const state = gameReducer(started(), { type: 'AWARDS', book: AWARD_BOOK })
    expect(state.phase).toBe('intro')
  })
})

describe('saved games from build step 4', () => {
  it('come back exactly during the wager and the ceremony', () => {
    let state = gameReducer(catchGame(), { type: 'NEXT', now: T0 })
    state = playOut(state, { p0: 'phishing' })
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    state = playOut(state, {})
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    state = gameReducer(state, { type: 'WAGER', playerId: 'p0', amount: 300 })
    expect(state.phase).toBe('wager')
    expect(upgradeSavedGame({ savedAt: T0, game: state }, T0)).toEqual(state)
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    state = playOut(state, { p0: 'phishing' })
    state = gameReducer(gameReducer(state, { type: 'NEXT', now: T0 }), { type: 'AWARDS', book: AWARD_BOOK })
    state = gameReducer(state, { type: 'NEXT', now: T0 })
    expect(upgradeSavedGame({ savedAt: T0, game: state }, T0)).toEqual(state)
  })

  it('from build step 3 carry on, as a game without a Final Catch', () => {
    let state = onQuestion()
    state = playOut(state, { p0: 'phishing' })
    // The same game as step 3 saved it: no wagers, no awards, version 3.
    const { finalCatch: _f, wagers: _w, awards: _a, shown: _s, ...rest } = state
    const old = {
      ...rest,
      version: 3,
      history: state.history.map(({ wagers: _x, ...played }) => ({ ...played, results: Object.fromEntries(Object.entries(played.results).map(([id, { wager: _y, ...r }]) => [id, r])) })),
    }
    expect(upgradeSavedGame({ savedAt: T0, game: old }, T0)).toEqual(state)
  })

  it('are not trusted with a wager phase anywhere but the Final Catch', () => {
    const state = { ...onQuestion(), phase: 'wager' as const }
    expect(upgradeSavedGame({ savedAt: T0, game: state }, T0)).toBeNull()
  })
})
