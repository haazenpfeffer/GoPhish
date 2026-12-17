import { describe, expect, it } from 'vitest'
import book from '../../data/awards.json'
import type { Question } from '../questions/schema.ts'
import { AWARD_BOOK } from './awardBook.ts'
import { AWARD_IDS, awardShown, ceremonySteps, checkAwardBook, giveAwards, ranking } from './awards.ts'
import { type Card, type Deal, toCard } from './deck.ts'
import { createInitialState, gameReducer, type GameState } from './gameReducer.ts'
import { playerStats } from './stats.ts'
import { fixedRandom, pickQuestion, sampleQuestion } from './testHelpers.ts'

/** A tap on a phone: the answer, how many milliseconds after the question appeared, and "Report it anyway". */
type Tap = [choice: string, at: number, report?: boolean]

/**
 * Play a whole game: everyone's taps question by question (a player left
 * out of a row doesn't answer it), and the Final Catch wagers. Ends on the
 * final standings.
 */
function playGame(deal: Deal, names: string[], rows: Record<string, Tap>[], wagers: Record<string, number> = {}, roast = true): GameState {
  let state = createInitialState({ ...createInitialState().settings, roast })
  state = gameReducer(state, { type: 'START', players: names.map((name, i) => ({ id: `p${i}`, name, fish: 'guppy' })), gameId: 'g', deal })
  let now = 1_000_000
  for (const row of rows) {
    while (state.phase !== 'question') {
      if (state.phase === 'wager') for (const [playerId, amount] of Object.entries(wagers)) state = gameReducer(state, { type: 'WAGER', playerId, amount })
      state = gameReducer(state, { type: 'NEXT', now })
    }
    for (const [playerId, [choice, at, report = false]] of Object.entries(row)) {
      state = gameReducer(state, { type: 'ANSWER', playerId, n: state.asked, choice, report, now: now + at })
    }
    now += state.limit
    state = gameReducer(state, { type: 'REVEAL', now })
    now += 10_000
    state = gameReducer(state, { type: 'NEXT', now })
  }
  expect(state.phase).toBe('leaderboard')
  return state
}

const card = (q: Question): Card => toCard(q, fixedRandom)
/** A which-url question with its options shown as written (A–E), so the right one is C. */
const urlCard = (id: string, difficulty: 'medium' | 'hard'): Card => ({
  question: { ...pickQuestion(id, difficulty), type: 'which-url', category: 'headers-urls', timerSeconds: 30 },
  order: ['a', 'b', 'c', 'd', 'e'],
})

/**
 * Six players over two rounds (easy, then hard) and a Final Catch. Worked out by hand:
 *   Ace  right every time, fast                        10,415
 *   Bea  right every time, slowly                       8,415
 *   Fin  right until the Final Catch                    6,932
 *   Cal  calls everything phishing (and reports B)      5,251
 *   Eve  answers the first question only, wagers 500      967
 *   Dee  calls everything legit, wagers all she can       709
 */
function sixPlayerGame(roast = true): GameState {
  const deal: Deal = {
    plan: ['easy', 'hard'],
    rounds: [
      [card(sampleQuestion('A', 'easy')), card(sampleQuestion('B', 'easy', 'legit')), card(sampleQuestion('C', 'easy'))],
      [urlCard('D', 'hard'), card(sampleQuestion('E', 'hard'))],
    ],
    finalCatch: true,
  }
  return playGame(
    deal,
    ['Ace', 'Bea', 'Cal', 'Dee', 'Eve', 'Fin'],
    [
      { p0: ['phishing', 1000], p1: ['phishing', 25_000], p2: ['phishing', 5000], p3: ['legit', 5000], p4: ['phishing', 2000], p5: ['phishing', 10_000] },
      { p0: ['legit', 1000], p1: ['legit', 25_000], p2: ['phishing', 5000, true], p3: ['legit', 5000], p5: ['legit', 10_000] },
      { p0: ['phishing', 1000], p1: ['phishing', 25_000], p2: ['phishing', 5000], p3: ['legit', 5000], p5: ['phishing', 10_000] },
      { p0: ['c', 1000], p1: ['c', 25_000], p2: ['a', 5000], p3: ['b', 5000], p5: ['c', 10_000] },
      { p0: ['phishing', 1000], p1: ['phishing', 25_000], p2: ['phishing', 5000], p3: ['legit', 5000], p5: ['legit', 10_000] },
    ],
    { p3: 99_999, p4: 500 },
    roast,
  )
}

describe('stats', () => {
  it('follow every answer, from question one', () => {
    const game = sixPlayerGame()
    expect(game.players.map((p) => p.score)).toEqual([10_415, 8415, 5251, 709, 967, 6932])
    const [ace, , cal, dee, eve, fin] = playerStats(game)
    expect(ace).toMatchObject({ asked: 5, answered: 5, correct: 5, accuracy: 1, avgCorrectMs: 1000, longestStreak: 5, rank: 1, hardPoints: 5666 })
    expect(cal).toMatchObject({
      answered: 5,
      correct: 3,
      accuracy: 0.6,
      avgCorrectMs: 5000,
      longestStreak: 1,
      falseAlarms: 1,
      misses: 0,
      reports: 1,
      verdicts: { answered: 4, phishing: 4 },
      hardPoints: 2417,
      rankAfterRound: [4, 4],
      wager: null,
    })
    expect(cal?.byType).toEqual({ 'phish-or-legit': { answered: 4, correct: 3 }, 'which-url': { answered: 1, correct: 0 } })
    expect(cal?.byCategory).toEqual({ email: { answered: 4, correct: 3 }, 'headers-urls': { answered: 1, correct: 0 } })
    // Dee could wager at most half of her 1,417 points.
    expect(dee).toMatchObject({ misses: 3, falseAlarms: 0, correct: 1, wager: { amount: 708, won: false }, rankAfterRound: [6, 6] })
    expect(eve).toMatchObject({ asked: 5, answered: 1, timeouts: 4, wager: { amount: 500, won: false } })
    expect(fin).toMatchObject({ longestStreak: 4, accuracy: 0.8, rankAfterRound: [2, 3], rank: 3 })
  })

  it('leave out skipped questions, and late arrivals’ questions from before they came', () => {
    let state = gameReducer(createInitialState(), {
      type: 'START',
      players: [{ id: 'p0', name: 'Ace', fish: 'guppy' }],
      gameId: 'g',
      deal: { plan: ['easy'], rounds: [[card(sampleQuestion('A', 'easy')), card(sampleQuestion('B', 'easy')), card(sampleQuestion('C', 'easy'))]] },
    })
    state = gameReducer(state, { type: 'NEXT', now: 0 })
    state = gameReducer(state, { type: 'SKIP', now: 0 })
    state = gameReducer(state, { type: 'REVEAL', now: 0 })
    state = gameReducer(state, { type: 'ADD_PLAYER', player: { id: 'p1', name: 'Bo', fish: 'koi' } })
    state = gameReducer(state, { type: 'NEXT', now: 0 })
    state = gameReducer(state, { type: 'REVEAL', now: 0 })
    const [ace, bo] = playerStats(state)
    expect(ace).toMatchObject({ asked: 2, timeouts: 2, late: false, rank: 1 })
    // Bo joined partway through: counted for what he was there for, but with no place in the standings.
    expect(bo).toMatchObject({ asked: 1, timeouts: 1, arrival: 1, late: true, rank: null, rankAfterRound: [null] })
  })
})

describe('awards', () => {
  it('go only to players there from the start: someone who joined late gets a crew title, after everyone else', () => {
    let state = gameReducer(createInitialState(), {
      type: 'START',
      players: [
        { id: 'p0', name: 'Ace', fish: 'guppy' },
        { id: 'p1', name: 'Bea', fish: 'koi' },
      ],
      gameId: 'g',
      deal: { plan: ['easy'], rounds: [[card(sampleQuestion('A', 'easy')), card(sampleQuestion('B', 'easy'))]] },
    })
    // Ace gets the first one right; Bea answers nothing. Then Cal joins and gets the second right, fast:
    // the best score in the room, but he wasn't there from the start.
    state = gameReducer(state, { type: 'NEXT', now: 0 })
    state = gameReducer(state, { type: 'ANSWER', playerId: 'p0', n: 1, choice: 'phishing', report: false, now: 20_000 })
    state = gameReducer(state, { type: 'REVEAL', now: 20_000 })
    state = gameReducer(state, { type: 'ADD_PLAYER', player: { id: 'p2', name: 'Cal', fish: 'eel' } })
    state = gameReducer(state, { type: 'NEXT', now: 30_000 })
    state = gameReducer(state, { type: 'ANSWER', playerId: 'p2', n: 2, choice: 'phishing', report: false, now: 30_000 })
    state = gameReducer(state, { type: 'REVEAL', now: 30_000 })
    expect(state.players.find((p) => p.id === 'p2')!.score).toBeGreaterThan(state.players.find((p) => p.id === 'p0')!.score)
    expect(ranking('big-catch', state)).toEqual(['p0', 'p1'])
    const awards = giveAwards({ ...state, settings: { ...state.settings, roast: true } }, AWARD_BOOK)
    expect(awards.map((a) => [a.player, a.id])).toEqual([
      ['Ace', 'big-catch'],
      ['Bea', 'gone-fishin'],
      ['Cal', 'solid-citizen'],
    ])
  })

  it('give everyone exactly one, the serious ones first, as the spec orders them', () => {
    const awards = giveAwards(sixPlayerGame(), AWARD_BOOK)
    expect(awards.map((a) => [a.player, a.id])).toEqual([
      ['Ace', 'big-catch'],
      ['Bea', 'human-firewall'],
      ['Fin', 'deep-sea-diver'],
      ['Cal', 'most-paranoid'],
      ['Dee', 'hook-line-sinker'],
      ['Eve', 'high-roller'],
    ])
    expect(awards[0]).toMatchObject({ title: 'The Big Catch', fish: 'guppy', roast: false, fallback: false })
  })

  it('without Roast mode, the teasing ones go to nobody and fallback titles fill in, highest score first', () => {
    const awards = giveAwards(sixPlayerGame(false), AWARD_BOOK)
    expect(awards.some((a) => a.roast)).toBe(false)
    expect(awards.slice(4).map((a) => [a.player, a.title, a.fallback])).toEqual([
      ['Eve', 'Solid Citizen', true],
      ['Dee', 'Reads the Fine Print', true],
    ])
  })

  it('start the fallback titles again when there are more players than titles', () => {
    const names = Array.from({ length: 12 }, (_, i) => `P${i}`)
    const game = playGame({ plan: ['easy'], rounds: [[card(sampleQuestion('A', 'easy'))]], finalCatch: false }, names, [{}], {}, false)
    const awards = giveAwards(game, AWARD_BOOK)
    expect(awards).toHaveLength(12)
    expect(new Set(awards.map((a) => a.playerId)).size).toBe(12)
    const fallbacks = awards.filter((a) => a.fallback).map((a) => a.title)
    expect(fallbacks.slice(0, 7)).toEqual(['Solid Citizen', 'Reads the Fine Print', 'Asks IT First', 'Chum Bucket Survivor', 'Net Positive', 'Keeps It Reel', 'Solid Citizen'])
  })

  it('show the fallback titles together first, then the awards, the top score last', () => {
    const awards = giveAwards(sixPlayerGame(false), AWARD_BOOK)
    const steps = ceremonySteps(awards)
    expect(steps[0]).toMatchObject({ kind: 'crew', awards: [{ player: 'Eve' }, { player: 'Dee' }] })
    expect(steps.slice(1).map((s) => (s.kind === 'award' ? s.award.id : ''))).toEqual(['most-paranoid', 'deep-sea-diver', 'human-firewall', 'big-catch'])
    expect(awardShown(awards, 1, 'p3')).toBe(true)
    expect(awardShown(awards, 4, 'p0')).toBe(false)
    expect(awardShown(awards, 5, 'p0')).toBe(true)
  })

  it('decide each one by its own rule, ties going to the higher score', () => {
    // Quin starts badly and climbs; Rae calls everything phishing; Sol never answers; Tam is right
    // every time, fast; Uma is right two times in five; Vic is right every time, slowly, and came last.
    const deal: Deal = {
      plan: ['easy', 'medium'],
      rounds: [
        [card(sampleQuestion('A', 'easy')), card(sampleQuestion('B', 'easy', 'legit'))],
        [urlCard('W', 'medium'), card(sampleQuestion('X', 'medium')), card(sampleQuestion('Y', 'medium', 'legit'))],
      ],
      finalCatch: false,
    }
    const game = playGame(
      deal,
      ['Quin', 'Rae', 'Sol', 'Tam', 'Uma', 'Vic'],
      [
        { p0: ['legit', 5000], p1: ['phishing', 5000], p3: ['phishing', 3000], p4: ['phishing', 5000], p5: ['phishing', 20_000] },
        { p0: ['phishing', 5000], p1: ['phishing', 5000], p3: ['legit', 3000], p4: ['phishing', 5000], p5: ['legit', 20_000] },
        { p0: ['c', 2000], p1: ['a', 5000], p3: ['c', 3000], p4: ['b', 5000], p5: ['c', 20_000] },
        { p0: ['phishing', 2000], p1: ['phishing', 5000], p3: ['phishing', 3000], p4: ['legit', 5000], p5: ['phishing', 20_000] },
        { p0: ['legit', 2000], p1: ['phishing', 5000], p3: ['legit', 3000], p4: ['legit', 5000], p5: ['legit', 20_000] },
      ],
    )
    expect(ranking('trust-issues', game)).toEqual(['p1'])
    expect(ranking('gone-fishin', game)).toEqual(['p2'])
    expect(ranking('hot-streak', game).slice(0, 2)).toEqual(['p3', 'p5'])
    expect(ranking('quick-draw', game)[0]).toBe('p3')
    expect(ranking('slow-and-steady', game)[0]).toBe('p5')
    expect(ranking('comeback-kid', game)).toEqual(['p0'])
    // Quin, Rae and Uma are all 10 points from 50%: the higher score goes first, then whoever joined first.
    expect(ranking('coin-flip', game)).toEqual(['p0', 'p1', 'p4'])
    expect(ranking('header-hunter', game)).toEqual(['p3', 'p5', 'p0'])
    expect(ranking('most-paranoid', game)).toEqual(['p1', 'p0', 'p4'])
    expect(ranking('hook-line-sinker', game)).toEqual(['p0', 'p4'])
    expect(ranking('fashionably-late', game)[0]).toBe('p5')
    expect(ranking('high-roller', game)).toEqual([])
    const awards = giveAwards(game, AWARD_BOOK)
    expect(new Set(awards.map((a) => a.playerId)).size).toBe(6)
  })
})

describe('data/awards.json', () => {
  it('passes its checks, and has every award the game decides', () => {
    expect(checkAwardBook(book)).toEqual([])
    expect(AWARD_BOOK.awards.map((a) => a.id)).toEqual([...AWARD_IDS])
    expect(AWARD_BOOK.fallbacks.map((f) => f.name)).toEqual(['Solid Citizen', 'Reads the Fine Print', 'Asks IT First', 'Chum Bucket Survivor', 'Net Positive', 'Keeps It Reel'])
  })

  it('explains what is wrong with a broken one', () => {
    expect(checkAwardBook({})).toEqual(['data/awards.json: needs an "awards" list and a "fallbacks" list.'])
    const broken = {
      awards: [{ id: 'big-catch', name: '', description: 'x', roast: 'no' }, { id: 'best-dressed', name: 'Best Dressed', description: 'x', roast: false }],
      fallbacks: [],
    }
    const problems = checkAwardBook(broken).join('\n')
    expect(problems).toMatch(/award 1: needs a "name"/)
    expect(problems).toMatch(/award 1: "roast" must be true/)
    expect(problems).toMatch(/"best-dressed" isn't an award the game knows/)
    expect(problems).toMatch(/these awards are missing: human-firewall/)
    expect(problems).toMatch(/needs at least one fallback title/)
  })

  it('has no shaming words: Roast-mode names tease, their descriptions stay kind (spec rule 8)', () => {
    const words = /\b(fired|stupid|dumb|idiot|loser|fail(ed|s|ure)?|clueless|gullible|lazy|worst|pathetic|embarrass\w*)\b/i
    for (const entry of [...book.awards, ...book.fallbacks]) {
      expect(`${entry.name} ${entry.description}`).not.toMatch(words)
    }
  })
})
