/**
 * The game itself: what state a game is in, and every change that can happen
 * to it. The host screen holds the one true copy of this state and is the only
 * device that changes it. Phones send requests, which `actionsForGuestMessage`
 * (src/net/protocol.ts) checks and turns into the actions below.
 *
 * The reducer is "pure": given the same state and action it always returns the
 * same result, and it never looks at the clock or rolls dice by itself. Actions
 * that need the time or something random carry it (`now`, `gameId`), which
 * keeps the rules easy to test and lets a saved game pick up exactly where it was.
 *
 * Milestone 1 covers the lobby and the first round's title card; the question,
 * reveal, leaderboard, wager and awards phases arrive in the next milestones.
 */

import {
  CATEGORY_IDS,
  DEFAULT_GAME_SETTINGS,
  type GameSettings,
  MAX_PLAYERS,
  type Phase,
  readSettings,
  ROUND_LOOKS,
  ROUND_PLANS,
  type Tier,
} from './rules.ts'

// The fixed numbers and names live in rules.ts (phones use them too); passed on from here for convenience.
export * from './rules.ts'

/** The version of the saved-game format. Raise it when GameState changes shape, and teach `upgradeSavedGame` the step. */
export const GAME_VERSION = 1

export interface Player {
  /** A public id, safe to show to every phone (the room's id for that phone). */
  id: string
  name: string
  fish: string
  score: number
  /** Order of arrival in the room (0 = first), for "Fashionably Late". */
  arrival: number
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
  /** Which round is being played, counted from 0. */
  round: number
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
  /** Start a game with these players (in order of arrival). */
  | { type: 'START'; players: readonly Newcomer[]; gameId: string }
  /** Someone joined after the start: they play from here on, at 0 points. */
  | { type: 'ADD_PLAYER'; player: Newcomer }
  /** Take a player out of a game under way: they tapped Leave, or the instructor removed them. */
  | { type: 'REMOVE_PLAYER'; playerId: string }
  /** Back to the lobby, keeping the settings. */
  | { type: 'LOBBY' }

export function createInitialState(settings: GameSettings = DEFAULT_GAME_SETTINGS): GameState {
  return { version: GAME_VERSION, gameId: '', phase: 'lobby', settings, players: [], plan: [], round: 0 }
}

/** The round being played, as the screens announce it. */
export function currentRound(state: GameState): { number: number; total: number; tier: Tier; name: string; label: string } | null {
  const tier = state.plan[state.round]
  if (state.phase === 'lobby' || !tier) return null
  return { number: state.round + 1, total: state.plan.length, tier, name: ROUND_LOOKS[tier].name, label: ROUND_LOOKS[tier].label }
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
      if (state.phase !== 'lobby' || action.players.length === 0) return state
      const players = action.players.slice(0, MAX_PLAYERS).map((p, i) => ({ id: p.id, name: p.name, fish: p.fish, score: 0, arrival: i }))
      return { ...state, gameId: action.gameId, phase: 'intro', players, plan: [...ROUND_PLANS[state.settings.rounds]], round: 0 }
    }

    case 'ADD_PLAYER': {
      if (state.phase === 'lobby' || state.players.length >= MAX_PLAYERS) return state
      if (state.players.some((p) => p.id === action.player.id)) return state
      const arrival = Math.max(-1, ...state.players.map((p) => p.arrival)) + 1
      const { id, name, fish } = action.player
      return { ...state, players: [...state.players, { id, name, fish, score: 0, arrival }] }
    }

    case 'REMOVE_PLAYER': {
      if (state.phase === 'lobby' || !state.players.some((p) => p.id === action.playerId)) return state
      return { ...state, players: state.players.filter((p) => p.id !== action.playerId) }
    }

    case 'LOBBY':
      return state.phase === 'lobby' ? state : createInitialState(state.settings)
  }
}
