import { describe, expect, it } from 'vitest'
import { AWARD_BOOK } from '../state/awardBook.ts'
import { toCard } from '../state/deck.ts'
import { createInitialState, gameReducer, type GameState } from '../state/gameReducer.ts'
import { fixedRandom, rankQuestion, sampleDeal, sampleQuestion } from '../state/testHelpers.ts'
import { codeInPath, isPlayPath, joinAddress } from '../utils/joinAddress.ts'
import { buildPhoneState, parseGuestMessage, PROTOCOL_VERSION, type RosterEntry } from './protocol.ts'

const token = 'abcdefghijkl'

describe('messages from phones', () => {
  it('accepts a wager in whole points, nothing else', () => {
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'wager', amount: 1250 })).toEqual({ v: PROTOCOL_VERSION, t: 'wager', amount: 1250 })
    for (const amount of [-1, 2.5, '100', null, 1e12]) expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'wager', amount })).toBeNull()
  })

  it('accepts a well-formed join, trimming the name to 16 characters', () => {
    const message = parseGuestMessage(JSON.stringify({ v: PROTOCOL_VERSION, t: 'join', token, name: '  A very long name indeed  ', fish: 'koi' }))
    expect(message).toEqual({ v: PROTOCOL_VERSION, t: 'join', token, name: 'A very long name', fish: 'koi' })
  })

  it('drops anything malformed or from another protocol version', () => {
    expect(parseGuestMessage('{not json')).toBeNull()
    expect(parseGuestMessage({ t: 'join', token, name: 'Ana', fish: 'koi' })).toBeNull() // no version
    expect(parseGuestMessage({ v: 2, t: 'join', token, name: 'Ana', fish: 'koi' })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'join', token: 'short', name: 'Ana', fish: 'koi' })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'join', token, name: '   ', fish: 'koi' })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'join', token, name: 'Ana', fish: 'shark' })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'start' })).toBeNull() // phones can't run the game
    expect(parseGuestMessage('x'.repeat(5000))).toBeNull()
  })

  it('accepts an answer: the question number, a button id and the report toggle', () => {
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'answer', n: 3, choice: 'phishing', report: true })).toEqual({
      v: PROTOCOL_VERSION,
      t: 'answer',
      n: 3,
      choice: 'phishing',
      report: true,
    })
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'answer', n: 3, choice: 'b' })).toMatchObject({ report: false })
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'answer', n: 0, choice: 'b' })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'answer', n: 1.5, choice: 'b' })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'answer', n: 1, choice: '<script>' })).toBeNull()
  })

  it('accepts a rank-it order only when it has every letter once', () => {
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'rankOrder', n: 2, order: ['b', 'd', 'a', 'c'] })).toEqual({
      v: PROTOCOL_VERSION,
      t: 'rankOrder',
      n: 2,
      order: ['b', 'd', 'a', 'c'],
    })
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'rankOrder', n: 2, order: ['b', 'd', 'a'] })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'rankOrder', n: 2, order: ['b', 'b', 'a', 'c'] })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'rankOrder', n: 2, order: ['b', 'e', 'a', 'c'] })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'rankOrder', n: 2, order: 'bdac' })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'rankOrder', n: 0, order: ['b', 'd', 'a', 'c'] })).toBeNull()
  })
})

describe('what each phone is sent', () => {
  const roster: RosterEntry[] = [
    { token: 'token-ana-123', id: 'a', name: 'Ana', fish: 'koi', online: true, relayed: false },
    { token: 'token-ben-123', id: 'b', name: 'Ben', fish: 'eel', online: false, relayed: false },
  ]

  it('in the lobby: who they are and everyone listed, and never anyone’s private token', () => {
    const state = buildPhoneState({ game: createInitialState(), room: 'BCDF', roster, token: 'token-ana-123', now: 0 })
    expect(state.you).toEqual({ id: 'a', name: 'Ana', fish: 'koi' })
    expect(state.playing).toBe(false)
    expect(state.players.map((p) => [p.name, p.online])).toEqual([
      ['Ana', true],
      ['Ben', false],
    ])
    expect(JSON.stringify(state)).not.toContain('token-')
  })

  it('during a game: the round, and whether this phone is playing', () => {
    const game = gameReducer(createInitialState(), { type: 'START', players: [{ id: 'a', name: 'Ana', fish: 'koi' }], gameId: 'g', deal: sampleDeal() })
    const ana = buildPhoneState({ game, room: 'BCDF', roster, token: 'token-ana-123', now: 0 })
    expect(ana).toMatchObject({ phase: 'intro', playing: true, round: { number: 1, total: 3, name: 'Shallow Water' } })
    const ben = buildPhoneState({ game, room: 'BCDF', roster, token: 'token-ben-123', now: 0 })
    expect(ben.playing).toBe(false)
  })
})

describe('questions on the phone', () => {
  const roster: RosterEntry[] = [
    { token: 'token-ana-123', id: 'a', name: 'Ana', fish: 'koi', online: true, relayed: false },
    { token: 'token-ben-123', id: 'b', name: 'Ben', fish: 'eel', online: true, relayed: false },
  ]
  const players = [
    { id: 'a', name: 'Ana', fish: 'koi' },
    { id: 'b', name: 'Ben', fish: 'eel' },
  ]
  const T0 = 5_000_000
  const phone = (game: GameState, token = 'token-ana-123', now = T0) => buildPhoneState({ game, room: 'BCDF', roster, token, now })

  function onQuestion(): GameState {
    const game = gameReducer(createInitialState(), { type: 'START', players, gameId: 'g', deal: sampleDeal() })
    return gameReducer(game, { type: 'NEXT', now: T0 })
  }

  it('shows the question, its buttons and what the host screen shows, but never the answer, the tells or the why before the reveal', () => {
    let game = onQuestion()
    game = gameReducer(game, { type: 'ANSWER', playerId: 'a', n: 1, choice: 'legit', report: false, now: T0 + 1000 })
    const ana = phone(game, 'token-ana-123', T0 + 4000)
    expect(ana.question).toMatchObject({ n: 1, number: 1, count: 2, prompt: 'Phishing or legit?', seconds: 30 })
    expect(ana.question?.options.map((o) => o.id)).toEqual(['phishing', 'legit'])
    // The email itself, for "Look closer".
    expect(ana.question?.content.email?.fromAddress).toBe('it-desk@example.com')
    expect(ana).toMatchObject({ msLeft: 26_000, paused: false, answered: 1, mine: { choice: 'legit', report: false }, reveal: null })
    const text = JSON.stringify(ana)
    expect(text).not.toContain('The why of')
    expect(text).not.toContain('test tell')
    expect(text).not.toContain('"answer"')
    expect(text).not.toContain('"tells"')
    // Ben hasn't answered: he doesn't see Ana's answer.
    expect(phone(game, 'token-ben-123').mine).toBeNull()
  })

  it('after the reveal: the right answer, the why, and how this phone did', () => {
    let game = onQuestion()
    game = gameReducer(game, { type: 'ANSWER', playerId: 'a', n: 1, choice: 'phishing', report: false, now: T0 })
    game = gameReducer(game, { type: 'REVEAL', now: T0 + 30_000 })
    expect(phone(game).reveal).toEqual({ answer: 'phishing', answerLabel: 'Phishing', correct: true, points: 1500, streak: 1, placed: null, why: 'The why of Q00.', wager: null, yours: 'phishing' })
    expect(phone(game, 'token-ben-123').reveal).toMatchObject({ correct: null, points: 0, yours: null })
    expect(phone(game).msLeft).toBeNull()
  })

  it('on the leaderboard: each phone’s place and the gap to the player above', () => {
    let game = onQuestion()
    game = gameReducer(game, { type: 'ANSWER', playerId: 'a', n: 1, choice: 'phishing', report: false, now: T0 })
    game = gameReducer(game, { type: 'REVEAL', now: T0 })
    game = gameReducer(game, { type: 'NEXT', now: T0 })
    game = gameReducer(game, { type: 'REVEAL', now: T0 })
    game = gameReducer(game, { type: 'NEXT', now: T0 })
    expect(game.phase).toBe('leaderboard')
    expect(phone(game).standing).toEqual({ rank: 1, of: 2, score: 1500, gained: 1500, above: null, final: false })
    expect(phone(game, 'token-ben-123').standing).toEqual({ rank: 2, of: 2, score: 0, gained: 0, above: { name: 'Ana', gap: 1500 }, final: false })
  })

  it('rank-it: the right order in words, and how many of this phone’s items were in place', () => {
    const card = { question: rankQuestion('R1', 'easy'), order: ['a', 'b', 'c', 'd'] as ('a' | 'b' | 'c' | 'd')[] }
    let game = gameReducer(createInitialState(), { type: 'START', players, gameId: 'g', deal: { plan: ['easy'], rounds: [[card]] } })
    game = gameReducer(game, { type: 'NEXT', now: T0 })
    const before = phone(game)
    expect(before.question).toMatchObject({ type: 'rank-it', prompt: 'Rank from most to least secure', content: { question: 'Rank these.' } })
    expect(JSON.stringify(before)).not.toContain('"answer"')
    game = gameReducer(game, { type: 'ANSWER', playerId: 'a', n: 1, choice: 'cabd', report: false, now: T0 })
    game = gameReducer(game, { type: 'REVEAL', now: T0 })
    expect(phone(game).reveal).toMatchObject({ answer: 'cadb', answerLabel: 'C. y → A. w → D. z → B. x', correct: false, points: 500, placed: 2 })
    expect(phone(game, 'token-ben-123').reveal).toMatchObject({ correct: null, placed: null })
  })

  it('the Final Catch: the wager first (with nothing of the question), then the question, then what the wager did', () => {
    const cards = [sampleQuestion('H0', 'hard'), sampleQuestion('H1', 'hard')].map((q) => toCard(q, fixedRandom))
    let game = gameReducer(createInitialState(), { type: 'START', players, gameId: 'g', deal: { plan: ['hard'], rounds: [cards], finalCatch: true } })
    game = gameReducer(game, { type: 'NEXT', now: T0 })
    expect(phone(game).question?.finalCatch).toBe(false)
    expect(phone(game).wager).toBeNull()
    game = gameReducer(game, { type: 'ANSWER', playerId: 'a', n: 1, choice: 'phishing', report: false, now: T0 })
    game = gameReducer(game, { type: 'REVEAL', now: T0 })
    game = gameReducer(game, { type: 'NEXT', now: T0 })
    expect(phone(game)).toMatchObject({ phase: 'wager', question: null, wager: { score: 2500, max: 1250, mine: null, locked: 0 } })
    expect(JSON.stringify(phone(game))).not.toContain('H1')
    game = gameReducer(game, { type: 'WAGER', playerId: 'a', amount: 1000 })
    expect(phone(game).wager).toMatchObject({ mine: 1000, locked: 1 })
    expect(phone(game, 'token-ben-123').wager).toMatchObject({ score: 0, max: 500, mine: null, locked: 1 })
    game = gameReducer(game, { type: 'NEXT', now: T0 })
    expect(phone(game)).toMatchObject({ question: { finalCatch: true }, wager: { mine: 1000 } })
    game = gameReducer(game, { type: 'ANSWER', playerId: 'a', n: 2, choice: 'legit', report: false, now: T0 })
    game = gameReducer(game, { type: 'REVEAL', now: T0 })
    expect(phone(game).reveal).toMatchObject({ correct: false, points: 0, wager: -1000 })
    expect(phone(game).wager).toMatchObject({ mine: 1000, score: 1500 })
    // Ben never wagered: no wager to show.
    expect(phone(game, 'token-ben-123').reveal?.wager).toBeNull()
  })

  it('the awards: each phone’s own, once the big screen has shown it, with its place and numbers', () => {
    let game = gameReducer(createInitialState(), { type: 'START', players, gameId: 'g', deal: sampleDeal(createInitialState().settings, 1) })
    // Three rounds of one question (all phishing): Ana answers each one right at once; Ben never answers.
    while (!(game.phase === 'leaderboard' && game.round === 2)) {
      if (game.phase !== 'question') game = gameReducer(game, { type: 'NEXT', now: T0 })
      else {
        game = gameReducer(game, { type: 'ANSWER', playerId: 'a', n: game.asked, choice: 'phishing', report: false, now: T0 })
        game = gameReducer(game, { type: 'REVEAL', now: T0 })
      }
    }
    game = gameReducer(game, { type: 'AWARDS', book: AWARD_BOOK })
    expect(phone(game).ending).toMatchObject({ award: null, done: false, rank: 1, of: 2, stats: { asked: 3, answered: 3, correct: 3, longestStreak: 3, avgSeconds: 0 } })
    // Ben's award is shown first, Ana's (The Big Catch) last.
    game = gameReducer(game, { type: 'NEXT', now: T0 })
    expect(phone(game, 'token-ben-123').ending?.award).not.toBeNull()
    expect(phone(game).ending?.award).toBeNull()
    game = gameReducer(game, { type: 'NEXT', now: T0 })
    expect(phone(game).ending?.award).toEqual({ title: 'The Big Catch', description: AWARD_BOOK.awards[0]?.description })
    game = gameReducer(game, { type: 'NEXT', now: T0 })
    expect(phone(game).ending?.done).toBe(true)
  })

  it('someone who joins late plays along: answers, but no wager, no place on the leaderboard, no final score', () => {
    const cards = [sampleQuestion('H0', 'hard'), sampleQuestion('H1', 'hard')].map((q) => toCard(q, fixedRandom))
    let game = gameReducer(createInitialState(), { type: 'START', players: [players[0]!], gameId: 'g', deal: { plan: ['hard'], rounds: [cards], finalCatch: true } })
    game = gameReducer(game, { type: 'NEXT', now: T0 })
    game = gameReducer(game, { type: 'ADD_PLAYER', player: players[1]! })
    expect(phone(game, 'token-ben-123')).toMatchObject({ playing: true, late: true })
    expect(phone(game)).toMatchObject({ playing: true, late: false })
    game = gameReducer(game, { type: 'ANSWER', playerId: 'b', n: 1, choice: 'phishing', report: false, now: T0 })
    game = gameReducer(game, { type: 'REVEAL', now: T0 })
    expect(phone(game, 'token-ben-123').reveal).toMatchObject({ correct: true })
    game = gameReducer(game, { type: 'NEXT', now: T0 })
    // The wager: Ana's counts alone.
    expect(phone(game)).toMatchObject({ phase: 'wager', wager: { max: 500, of: 1 } })
    expect(phone(game, 'token-ben-123')).toMatchObject({ phase: 'wager', wager: null, late: true })
    game = gameReducer(game, { type: 'NEXT', now: T0 })
    game = gameReducer(game, { type: 'REVEAL', now: T0 })
    game = gameReducer(game, { type: 'NEXT', now: T0 })
    expect(game.phase).toBe('leaderboard')
    expect(phone(game).standing).toMatchObject({ rank: 1, of: 1 })
    expect(phone(game, 'token-ben-123').standing).toBeNull()
    game = gameReducer(game, { type: 'AWARDS', book: AWARD_BOOK })
    expect(phone(game, 'token-ben-123').ending).toMatchObject({ rank: null, score: null, of: 1, stats: { asked: 2, answered: 1, correct: 1 } })
  })

  it('a paused timer stands still', () => {
    const game = gameReducer(onQuestion(), { type: 'PAUSE', now: T0 + 10_000 })
    expect(phone(game, 'token-ana-123', T0 + 99_000)).toMatchObject({ paused: true, msLeft: 20_000 })
  })
})

describe('addresses', () => {
  it('sends phones to /play, the room code in the QR code’s link', () => {
    const site = { origin: 'https://gonephishin.netlify.app', host: 'gonephishin.netlify.app', hostname: 'gonephishin.netlify.app' }
    expect(joinAddress(site, 'BCDF')).toEqual({ url: 'https://gonephishin.netlify.app/play/BCDF', typed: 'gonephishin.netlify.app/play', isLoopback: false })
    expect(joinAddress({ origin: 'http://localhost:5173', host: 'localhost:5173', hostname: 'localhost' }, null).isLoopback).toBe(true)
  })

  it('tells the phone pages from the host screen', () => {
    expect(isPlayPath('/play')).toBe(true)
    expect(isPlayPath('/play/BCDF')).toBe(true)
    expect(isPlayPath('/')).toBe(false)
    expect(isPlayPath('/host')).toBe(false)
    expect(isPlayPath('/playground')).toBe(false)
    expect(codeInPath('/play/bcdf')).toBe('BCDF')
    expect(codeInPath('/play')).toBeNull()
  })
})
