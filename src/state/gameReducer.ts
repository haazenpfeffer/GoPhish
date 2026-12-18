/**
 * The game itself: what state a game is in, and every change that can happen
 * to it. The host screen holds the one true copy of this state and is the only
 * device that changes it. Phones send requests (HostApp.tsx turns each one
 * into an action below, and the reducer checks it is allowed right now).
 *
 * The reducer is "pure": given the same state and action it always returns the
 * same result, and it never looks at the clock or rolls dice by itself. Actions
 * that need the time or something random carry it (`now`, `gameId`, the dealt
 * questions), which keeps the rules easy to test and lets a saved game pick up
 * exactly where it was.
 *
 * Every round plays through: title card, questions (all eight types),
 * reveals and the leaderboard. Before the last question of the game (the
 * Final Catch) everyone wagers; after the final standings come the awards.
 */

import { type AwardBook, ceremonySteps, type GivenAward, giveAwards } from './awards.ts'
import { type Card, cardAnswer, cardDeadWrong, cardDiscuss, cardLimit, isCardChoice, placedRight } from './deck.ts'
import {
  CATEGORY_IDS,
  DEFAULT_GAME_SETTINGS,
  type GameSettings,
  MAX_PLAYERS,
  type Phase,
  readSettings,
  ROUND_LOOKS,
  type Tier,
} from './rules.ts'
import { deadWrongPenalty, fairWager, partialPoints, pointsFor, wagerResult } from './scoring.ts'
import { standings } from './stats.ts'

// The fixed numbers and names live in rules.ts (phones use them too); passed on from here for convenience.
export * from './rules.ts'
export { standings }

/** The version of the saved-game format. Raise it when GameState changes shape, and teach `upgradeSavedGame` the step. */
export const GAME_VERSION = 5

export interface Player {
  /** A public id, safe to show to every phone (the room's id for that phone). */
  id: string
  name: string
  fish: string
  score: number
  /** Order of arrival in the room (0 = first), for "Fashionably Late". */
  arrival: number
  /** Correct answers in a row, up to now. */
  streak: number
  /**
   * Joined after the game started. They play along (answer, and see the
   * answers on their phone), but aren't on the leaderboard or the final
   * standings, don't wager, and get a crew title rather than an award:
   * they weren't there from the beginning. They play in full from the next game.
   */
  late: boolean
}

/** The players who count on the leaderboard: everyone who was there from the start. */
export function rankedPlayers<P extends { late: boolean }>(players: readonly P[]): P[] {
  return players.filter((p) => !p.late)
}

/** One player's answer to the question on screen. */
export interface Answer {
  /** The button they tapped (see deck.ts, `cardOptions`). */
  choice: string
  /** Milliseconds still on the clock when it arrived (for the speed bonus and the stats). */
  left: number
  /** They also tapped "Report it anyway". */
  report: boolean
}

/**
 * How one player did on one question. `correct` is null when they didn't
 * answer. A rank-it order with only some items in place isn't correct (the
 * streak ends) but still earns partial points. The dead wrong option loses
 * points (`points` is below zero).
 */
export interface Result {
  correct: boolean | null
  points: number
  /** They picked the dead wrong option. */
  deadWrong: boolean
  /** Their streak after this question. */
  streak: number
  /** On the Final Catch: the points their wager won (above zero) or lost (below). 0 on every other question. */
  wager: number
}

/** A question that has been played: what everyone answered and how they did. Kept for the stats and the awards. */
export interface Played {
  /** Which round, counted from 0. */
  round: number
  id: string
  /** The instructor skipped it: nobody scored, nobody's streak changed. */
  skipped: boolean
  /** The full answer time (milliseconds). */
  limit: number
  answers: Record<string, Answer>
  results: Record<string, Result>
  /** On the Final Catch: what each player wagered. Empty on every other question, and when the Final Catch was skipped. */
  wagers: Record<string, number>
}

export interface GameState {
  version: typeof GAME_VERSION
  /** A new id for every game, so a phone can tell a new game in the same room from the last one. Empty in the lobby. */
  gameId: string
  phase: Phase
  settings: GameSettings
  /** In seating order. Empty in the lobby: the people waiting there are the room's list, not players yet. */
  players: Player[]
  /** The tier of each round of this game, fixed at the start. */
  plan: Tier[]
  /** Every round's questions, dealt at the start (one list per entry of `plan`). */
  rounds: Card[][]
  /** Which round is being played, counted from 0. */
  round: number
  /** Which question of the round, counted from 0. */
  index: number
  /**
   * How many questions have been put on screen this game (the one showing is
   * number `asked`). Phones send it back with their answer, so an answer
   * meant for an earlier question is never counted for this one.
   */
  asked: number
  /** When the answer timer runs out (a Date.now() time), while it runs. */
  deadline: number | null
  /** Milliseconds that were left when the instructor paused, while paused. */
  pausedLeft: number | null
  /** The full answer time of the question on screen (milliseconds). */
  limit: number
  /** Answers to the question on screen, by player id. */
  answers: Record<string, Answer>
  /** Every question played so far, in order. */
  history: Played[]
  /** The last question of the last round is the Final Catch: everyone wagers before it is shown. */
  finalCatch: boolean
  /** Final Catch wagers, by player id: locked in during the wager phase, settled when the answer is shown. */
  wagers: Record<string, number>
  /** The awards, decided as the ceremony starts, in the order they were decided. */
  awards: GivenAward[]
  /** How far the ceremony has got: 0 is its title card, then one more for each award shown (see awards.ts, `ceremonySteps`). */
  shown: number
  /**
   * During a reveal: the discussion points are showing (the instructor pressed
   * Next once, with discussion points on). The next Next moves on.
   */
  talk: boolean
}

/** A player as the room knows them when the game starts (or when they arrive late). */
export interface Newcomer {
  id: string
  name: string
  fish: string
}

export type GameAction =
  /** Change lobby settings (only in the lobby). Anything left out stays as it is. */
  | { type: 'CONFIGURE'; settings: Partial<GameSettings> }
  /** Start a game with these players (in order of arrival) and these dealt questions (deck.ts, `dealGame`). */
  | { type: 'START'; players: readonly Newcomer[]; gameId: string; deal: { plan: Tier[]; rounds: Card[][]; finalCatch?: boolean } }
  /** Someone joined after the start: they play from here on, at 0 points. */
  | { type: 'ADD_PLAYER'; player: Newcomer }
  /** Take a player out of a game under way: they tapped Leave, or the instructor removed them. */
  | { type: 'REMOVE_PLAYER'; playerId: string }
  /** Back to the lobby, keeping the settings. */
  | { type: 'LOBBY' }
  /**
   * The instructor's "next" (Space): title card → question, question →
   * reveal, reveal → next question (or the wager before the Final Catch, or
   * the leaderboard), wager → the Final Catch, leaderboard → next round,
   * and in the ceremony, the next award.
   */
  | {
      type: 'NEXT'
      now: number
      /**
       * false: no discussion step after this reveal, even with discussion points on. The points are
       * only ever shown on the host remote, so with no remote connected there's nobody to read them.
       */
      talk?: boolean
    }
  /** A phone's Final Catch wager, in points (the first one counts; more than allowed is cut down to the most allowed). */
  | { type: 'WAGER'; playerId: string; amount: number }
  /** After the final standings: decide the awards (named as in data/awards.json) and start the ceremony. */
  | { type: 'AWARDS'; book: AwardBook }
  /** A phone's answer to question number `n`. */
  | { type: 'ANSWER'; playerId: string; n: number; choice: string; report: boolean; now: number }
  /** Stop the answer timer (Esc), and start it again. */
  | { type: 'PAUSE'; now: number }
  | { type: 'RESUME'; now: number }
  /** Time is up (or everyone has answered): score the question and show the answer. */
  | { type: 'REVEAL'; now: number }
  /** The instructor skips the question on screen (S): it counts for nobody, and the game moves on. */
  | { type: 'SKIP'; now: number }
  /** Switch discussion points on or off (D), at any point: in the lobby or mid-game. */
  | { type: 'DISCUSSION'; on: boolean }

export function createInitialState(settings: GameSettings = DEFAULT_GAME_SETTINGS): GameState {
  return {
    version: GAME_VERSION,
    gameId: '',
    phase: 'lobby',
    settings,
    players: [],
    plan: [],
    rounds: [],
    round: 0,
    index: 0,
    asked: 0,
    deadline: null,
    pausedLeft: null,
    limit: 0,
    answers: {},
    history: [],
    finalCatch: false,
    wagers: {},
    awards: [],
    shown: 0,
    talk: false,
  }
}

/** The round being played, as the screens announce it. */
export function currentRound(state: GameState): { number: number; total: number; tier: Tier; name: string; label: string } | null {
  const tier = state.plan[state.round]
  if (state.phase === 'lobby' || !tier) return null
  return { number: state.round + 1, total: state.plan.length, tier, name: ROUND_LOOKS[tier].name, label: ROUND_LOOKS[tier].label }
}

/** Whether question `index` of round `round` is the Final Catch. */
export function isFinalCatch(state: GameState, round: number = state.round, index: number = state.index): boolean {
  return state.finalCatch && round === state.plan.length - 1 && index === (state.rounds[round]?.length ?? 0) - 1
}

/** Whether the screens are on the Final Catch: its wager, the question or its reveal. */
export function onFinalCatch(state: GameState): boolean {
  return (state.phase === 'wager' || state.phase === 'question' || state.phase === 'reveal') && isFinalCatch(state)
}

/** The question on screen (or just answered), during the question and reveal phases. */
export function currentCard(state: GameState): Card | null {
  if (state.phase !== 'question' && state.phase !== 'reveal') return null
  return state.rounds[state.round]?.[state.index] ?? null
}

/**
 * The discussion points on screen, while they are showing (after a reveal,
 * with discussion points on); null otherwise.
 */
export function talkingPoints(state: GameState): string[] | null {
  const card = currentCard(state)
  return state.phase === 'reveal' && state.talk && card ? cardDiscuss(card) : null
}

/** During a reveal: whether the instructor's next Next brings up discussion points (rather than moving on). */
export function talkComesNext(state: GameState): boolean {
  const card = currentCard(state)
  return state.phase === 'reveal' && !state.talk && state.settings.discuss && card !== null && cardDiscuss(card).length > 0
}

/** The question just played, while its reveal is showing. */
export function lastPlayed(state: GameState): Played | null {
  return state.phase === 'reveal' ? (state.history.at(-1) ?? null) : null
}

/** Whether this is the last round of the game. */
export function isLastRound(state: GameState): boolean {
  return state.round >= state.plan.length - 1
}

/**
 * Milliseconds left to answer at `now`: counting down while the timer runs,
 * standing still while paused, and null outside a question.
 */
export function timeLeft(state: GameState, now: number): number | null {
  if (state.phase !== 'question') return null
  if (state.pausedLeft !== null) return state.pausedLeft
  return state.deadline === null ? null : Math.max(0, state.deadline - now)
}

/** Put question `index` of round `round` on screen, with its timer running. */
function showQuestion(state: GameState, round: number, index: number, now: number): GameState {
  const card = state.rounds[round]?.[index]
  if (!card) return state
  const limit = cardLimit(card, state.settings.timer)
  return { ...state, phase: 'question', round, index, asked: state.asked + 1, limit, deadline: now + limit, pausedLeft: null, answers: {} }
}

/** Go to question `index` of round `round`: straight on screen, or for the Final Catch, the wager first. */
function goTo(state: GameState, round: number, index: number, now: number): GameState {
  if (!isFinalCatch(state, round, index)) return showQuestion(state, round, index, now)
  return { ...state, phase: 'wager', round, index, deadline: null, pausedLeft: null, answers: {}, wagers: {} }
}

/** After a question (revealed or skipped): the next one in the round, or the round's leaderboard. */
function afterQuestion(state: GameState, now: number): GameState {
  const nextIndex = state.index + 1
  if (nextIndex < (state.rounds[state.round]?.length ?? 0)) return goTo(state, state.round, nextIndex, now)
  return { ...state, phase: 'leaderboard', deadline: null, pausedLeft: null }
}

/** Whether `choice` is the right answer (for rank-it: the whole order). */
function isCorrect(card: Card, choice: string): boolean {
  const answer = cardAnswer(card)
  return Array.isArray(answer) ? answer.join('') === choice : answer === choice
}

/**
 * Score the question on screen and show its reveal. On the Final Catch each
 * wager is settled too: won with the right answer, lost with a wrong one or
 * none. (The question itself scores as usual, the dead wrong answer included.)
 */
function reveal(state: GameState): GameState {
  const card = currentCard(state)
  if (state.phase !== 'question' || !card) return state
  const wagers = isFinalCatch(state) ? state.wagers : {}
  const results: Record<string, Result> = {}
  const players = state.players.map((p) => {
    const answer = state.answers[p.id]
    const correct = answer ? isCorrect(card, answer.choice) : null
    // A wrong answer, or none, ends the streak.
    const streak = correct ? p.streak + 1 : 0
    const tier = card.question.difficulty
    const placed = answer ? placedRight(card, answer.choice) : null
    const deadWrong = answer !== undefined && answer.choice === cardDeadWrong(card)
    const points = !answer
      ? 0
      : correct
        ? pointsFor({ tier, left: answer.left, limit: state.limit, streak })
        : deadWrong
          ? deadWrongPenalty(tier)
          : placed
            ? partialPoints(tier, placed)
            : 0
    const amount = wagers[p.id]
    const wager = amount === undefined ? 0 : wagerResult(amount, correct)
    results[p.id] = { correct, points, streak, deadWrong, wager }
    return { ...p, score: p.score + points + wager, streak }
  })
  const played: Played = { round: state.round, id: card.question.id, skipped: false, limit: state.limit, answers: state.answers, results, wagers }
  return { ...state, phase: 'reveal', players, deadline: null, pausedLeft: null, wagers: {}, history: [...state.history, played] }
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'CONFIGURE': {
      if (state.phase !== 'lobby') return state
      const settings = readSettings({ ...state.settings, ...action.settings })
      // At least one category stays on: switching the last one off is ignored.
      if (action.settings.categories && action.settings.categories.filter((c) => CATEGORY_IDS.includes(c)).length === 0) return state
      return { ...state, settings }
    }

    case 'START': {
      const { plan, rounds } = action.deal
      const finalCatch = action.deal.finalCatch === true
      if (state.phase !== 'lobby' || action.players.length === 0) return state
      // Nothing to play (no questions match the settings), or a deal that doesn't line up with its plan.
      if (plan.length === 0 || plan.length !== rounds.length || rounds.some((r) => r.length === 0)) return state
      // The Final Catch is always a hard question.
      if (finalCatch && rounds.at(-1)?.at(-1)?.question.difficulty !== 'hard') return state
      const players = action.players.slice(0, MAX_PLAYERS).map((p, i) => ({ id: p.id, name: p.name, fish: p.fish, score: 0, arrival: i, streak: 0, late: false }))
      return {
        ...createInitialState(state.settings),
        gameId: action.gameId,
        phase: 'intro',
        players,
        plan: [...plan],
        rounds: rounds.map((r) => [...r]),
        finalCatch,
      }
    }

    case 'ADD_PLAYER': {
      // Once the awards are decided, a newcomer waits for the next game.
      if (state.phase === 'lobby' || state.phase === 'awards' || state.players.length >= MAX_PLAYERS) return state
      if (state.players.some((p) => p.id === action.player.id)) return state
      const arrival = Math.max(-1, ...state.players.map((p) => p.arrival)) + 1
      const { id, name, fish } = action.player
      // Joining partway through: they play along, without a place on the leaderboard (see `Player.late`).
      return { ...state, players: [...state.players, { id, name, fish, score: 0, arrival, streak: 0, late: true }] }
    }

    case 'REMOVE_PLAYER': {
      if (state.phase === 'lobby' || !state.players.some((p) => p.id === action.playerId)) return state
      const { [action.playerId]: _gone, ...answers } = state.answers
      const { [action.playerId]: _wager, ...wagers } = state.wagers
      return { ...state, players: state.players.filter((p) => p.id !== action.playerId), answers, wagers }
    }

    case 'LOBBY':
      return state.phase === 'lobby' ? state : createInitialState(state.settings)

    case 'NEXT': {
      switch (state.phase) {
        case 'intro':
          return goTo(state, state.round, 0, action.now)
        case 'question':
          // "Next" while the timer runs means: stop here and show the answer.
          return reveal(state)
        case 'reveal':
          // With discussion points on (and the host remote there to show them), the room talks the question over first.
          if (action.talk !== false && talkComesNext(state)) return { ...state, talk: true }
          return afterQuestion({ ...state, talk: false }, action.now)
        case 'wager':
          // Wagers close; anyone who hasn't wagered plays the Final Catch for its points alone.
          return showQuestion(state, state.round, state.index, action.now)
        case 'leaderboard':
          // After the last round the awards come next, and they need their names (the AWARDS action).
          if (isLastRound(state)) return state
          return { ...state, phase: 'intro', round: state.round + 1, index: 0 }
        case 'awards':
          // One more award; after the last one, the summary (Play again or New game). Then nothing.
          return state.shown > ceremonySteps(state.awards).length ? state : { ...state, shown: state.shown + 1 }
        default:
          return state
      }
    }

    case 'WAGER': {
      if (state.phase !== 'wager' || state.wagers[action.playerId] !== undefined) return state
      const player = state.players.find((p) => p.id === action.playerId)
      // Someone playing along (joined late) has no score to wager with.
      if (!player || player.late) return state
      return { ...state, wagers: { ...state.wagers, [player.id]: fairWager(action.amount, player.score) } }
    }

    case 'AWARDS': {
      if (state.phase !== 'leaderboard' || !isLastRound(state)) return state
      return { ...state, phase: 'awards', awards: giveAwards(state, action.book), shown: 0 }
    }

    case 'ANSWER': {
      const card = currentCard(state)
      if (state.phase !== 'question' || !card || action.n !== state.asked) return state
      // No answers while paused or after time is up.
      if (state.deadline === null || action.now >= state.deadline) return state
      if (!state.players.some((p) => p.id === action.playerId)) return state
      if (!isCardChoice(card, action.choice)) return state
      // Until then a player may change their answer, and the last one counts. A new
      // choice scores for speed from when it was given (so a quick guess, changed
      // later, earns no speed points), but a phone sending the same answer again
      // changes nothing, and switching only "Report it anyway" keeps the time.
      const before = state.answers[action.playerId]
      if (before && before.choice === action.choice && before.report === action.report) return state
      const left = before && before.choice === action.choice ? before.left : Math.min(state.limit, state.deadline - action.now)
      const answer: Answer = { choice: action.choice, left, report: action.report }
      return { ...state, answers: { ...state.answers, [action.playerId]: answer } }
    }

    case 'PAUSE': {
      if (state.phase !== 'question' || state.deadline === null) return state
      return { ...state, deadline: null, pausedLeft: Math.max(0, state.deadline - action.now) }
    }

    case 'RESUME': {
      if (state.phase !== 'question' || state.pausedLeft === null) return state
      return { ...state, deadline: action.now + state.pausedLeft, pausedLeft: null }
    }

    case 'REVEAL':
      return reveal(state)

    case 'DISCUSSION': {
      if (state.settings.discuss === action.on) return state
      // Switched off while they show: the reveal stays, without them.
      return { ...state, settings: { ...state.settings, discuss: action.on }, talk: action.on && state.talk }
    }

    case 'SKIP': {
      const card = currentCard(state)
      if (state.phase !== 'question' || !card) return state
      // A skipped Final Catch settles no wagers: nobody wins or loses theirs.
      const results: Record<string, Result> = Object.fromEntries(state.players.map((p) => [p.id, { correct: null, points: 0, streak: p.streak, deadWrong: false, wager: 0 }]))
      const played: Played = { round: state.round, id: card.question.id, skipped: true, limit: state.limit, answers: {}, results, wagers: {} }
      return afterQuestion({ ...state, wagers: {}, history: [...state.history, played] }, action.now)
    }
  }
}

/** Points each player earned in round `round` (counted from 0), the Final Catch wager included. */
export function roundPoints(state: GameState, round: number): Record<string, number> {
  const out: Record<string, number> = {}
  for (const played of state.history) {
    if (played.round !== round) continue
    for (const [id, result] of Object.entries(played.results)) out[id] = (out[id] ?? 0) + result.points + result.wager
  }
  return out
}
