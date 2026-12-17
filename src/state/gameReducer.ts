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
 * reveals and the leaderboard. The Final Catch wager and the awards arrive in
 * step 4.
 */

import { type Card, cardAnswer, cardDeadWrong, cardLimit, isCardChoice, placedRight } from './deck.ts'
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
import { deadWrongPenalty, partialPoints, pointsFor } from './scoring.ts'

// The fixed numbers and names live in rules.ts (phones use them too); passed on from here for convenience.
export * from './rules.ts'

/** The version of the saved-game format. Raise it when GameState changes shape, and teach `upgradeSavedGame` the step. */
export const GAME_VERSION = 3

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
  | { type: 'START'; players: readonly Newcomer[]; gameId: string; deal: { plan: Tier[]; rounds: Card[][] } }
  /** Someone joined after the start: they play from here on, at 0 points. */
  | { type: 'ADD_PLAYER'; player: Newcomer }
  /** Take a player out of a game under way: they tapped Leave, or the instructor removed them. */
  | { type: 'REMOVE_PLAYER'; playerId: string }
  /** Back to the lobby, keeping the settings. */
  | { type: 'LOBBY' }
  /** The instructor's "next" (Space): title card → question, question → reveal, reveal → next question or the leaderboard, leaderboard → next round. */
  | { type: 'NEXT'; now: number }
  /** A phone's answer to question number `n`. */
  | { type: 'ANSWER'; playerId: string; n: number; choice: string; report: boolean; now: number }
  /** Stop the answer timer (Esc), and start it again. */
  | { type: 'PAUSE'; now: number }
  | { type: 'RESUME'; now: number }
  /** Time is up (or everyone has answered): score the question and show the answer. */
  | { type: 'REVEAL'; now: number }
  /** The instructor skips the question on screen (S): it counts for nobody, and the game moves on. */
  | { type: 'SKIP'; now: number }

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
  }
}

/** The round being played, as the screens announce it. */
export function currentRound(state: GameState): { number: number; total: number; tier: Tier; name: string; label: string } | null {
  const tier = state.plan[state.round]
  if (state.phase === 'lobby' || !tier) return null
  return { number: state.round + 1, total: state.plan.length, tier, name: ROUND_LOOKS[tier].name, label: ROUND_LOOKS[tier].label }
}

/** The question on screen (or just answered), during the question and reveal phases. */
export function currentCard(state: GameState): Card | null {
  if (state.phase !== 'question' && state.phase !== 'reveal') return null
  return state.rounds[state.round]?.[state.index] ?? null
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

/** After a question (revealed or skipped): the next one in the round, or the round's leaderboard. */
function afterQuestion(state: GameState, now: number): GameState {
  const nextIndex = state.index + 1
  if (nextIndex < (state.rounds[state.round]?.length ?? 0)) return showQuestion(state, state.round, nextIndex, now)
  return { ...state, phase: 'leaderboard', deadline: null, pausedLeft: null }
}

/** Whether `choice` is the right answer (for rank-it: the whole order). */
function isCorrect(card: Card, choice: string): boolean {
  const answer = cardAnswer(card)
  return Array.isArray(answer) ? answer.join('') === choice : answer === choice
}

/** Score the question on screen and show its reveal. */
function reveal(state: GameState): GameState {
  const card = currentCard(state)
  if (state.phase !== 'question' || !card) return state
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
    results[p.id] = { correct, points, streak, deadWrong }
    return { ...p, score: p.score + points, streak }
  })
  const played: Played = { round: state.round, id: card.question.id, skipped: false, limit: state.limit, answers: state.answers, results }
  return { ...state, phase: 'reveal', players, deadline: null, pausedLeft: null, history: [...state.history, played] }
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
      if (state.phase !== 'lobby' || action.players.length === 0) return state
      // Nothing to play (no questions match the settings), or a deal that doesn't line up with its plan.
      if (plan.length === 0 || plan.length !== rounds.length || rounds.some((r) => r.length === 0)) return state
      const players = action.players.slice(0, MAX_PLAYERS).map((p, i) => ({ id: p.id, name: p.name, fish: p.fish, score: 0, arrival: i, streak: 0 }))
      return { ...createInitialState(state.settings), gameId: action.gameId, phase: 'intro', players, plan: [...plan], rounds: rounds.map((r) => [...r]) }
    }

    case 'ADD_PLAYER': {
      if (state.phase === 'lobby' || state.players.length >= MAX_PLAYERS) return state
      if (state.players.some((p) => p.id === action.player.id)) return state
      const arrival = Math.max(-1, ...state.players.map((p) => p.arrival)) + 1
      const { id, name, fish } = action.player
      return { ...state, players: [...state.players, { id, name, fish, score: 0, arrival, streak: 0 }] }
    }

    case 'REMOVE_PLAYER': {
      if (state.phase === 'lobby' || !state.players.some((p) => p.id === action.playerId)) return state
      const { [action.playerId]: _gone, ...answers } = state.answers
      return { ...state, players: state.players.filter((p) => p.id !== action.playerId), answers }
    }

    case 'LOBBY':
      return state.phase === 'lobby' ? state : createInitialState(state.settings)

    case 'NEXT': {
      switch (state.phase) {
        case 'intro':
          return showQuestion(state, state.round, 0, action.now)
        case 'question':
          // "Next" while the timer runs means: stop here and show the answer.
          return reveal(state)
        case 'reveal':
          return afterQuestion(state, action.now)
        case 'leaderboard':
          // The last leaderboard is the end of the game (the wager and awards arrive in step 4).
          if (isLastRound(state)) return state
          return { ...state, phase: 'intro', round: state.round + 1, index: 0 }
        default:
          return state
      }
    }

    case 'ANSWER': {
      const card = currentCard(state)
      if (state.phase !== 'question' || !card || action.n !== state.asked) return state
      // No answers while paused or after time is up; the first answer is final.
      if (state.deadline === null || action.now >= state.deadline) return state
      if (!state.players.some((p) => p.id === action.playerId) || state.answers[action.playerId]) return state
      if (!isCardChoice(card, action.choice)) return state
      const left = Math.min(state.limit, state.deadline - action.now)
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

    case 'SKIP': {
      const card = currentCard(state)
      if (state.phase !== 'question' || !card) return state
      const results: Record<string, Result> = Object.fromEntries(state.players.map((p) => [p.id, { correct: null, points: 0, streak: p.streak, deadWrong: false }]))
      const played: Played = { round: state.round, id: card.question.id, skipped: true, limit: state.limit, answers: {}, results }
      return afterQuestion({ ...state, history: [...state.history, played] }, action.now)
    }
  }
}

/**
 * Where everyone stands: players from first to last, by score (ties share a
 * place, and keep their seating order on screen).
 */
export function standings(players: readonly { id: string; score: number }[]): { id: string; score: number; rank: number }[] {
  const sorted = [...players].sort((a, b) => b.score - a.score)
  return sorted.map((p) => ({ id: p.id, score: p.score, rank: sorted.findIndex((q) => q.score === p.score) + 1 }))
}

/** Points each player earned in round `round` (counted from 0). */
export function roundPoints(state: GameState, round: number): Record<string, number> {
  const out: Record<string, number> = {}
  for (const played of state.history) {
    if (played.round !== round) continue
    for (const [id, result] of Object.entries(played.results)) out[id] = (out[id] ?? 0) + result.points
  }
  return out
}
