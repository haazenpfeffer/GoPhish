/**
 * Saving the game, and reading a saved game back. The host screen saves the
 * game after every change, so a page refresh, a crash or a new version of the
 * site arriving mid-game never loses it.
 *
 * Whatever was saved is checked carefully before it is used: a damaged save
 * must never crash the game. Saves carry a version number; one from a version
 * this page doesn't know is not trusted.
 *
 * A room expires two hours after anything last happened: a save older than
 * that is thrown away and the host screen opens a fresh lobby (keeping the
 * instructor's settings).
 */

import { createInitialState, GAME_VERSION, type GameState, type Player } from './gameReducer.ts'
import { isPhase, MAX_PLAYERS, readSettings, TIERS, type Tier } from './rules.ts'
import { isFishId } from '../utils/avatars.ts'
import { readStored, writeStored } from '../utils/storage.ts'

const GAME_KEY = 'gone-phishin:game:v1'
/** After this long with nothing happening, a saved game is over. */
export const ROOM_EXPIRY_MS = 2 * 60 * 60 * 1000

/** The game this host screen was running, or null if there is none (or it can't be trusted). */
export function loadGame(now = Date.now()): GameState | null {
  return upgradeSavedGame(readStored(GAME_KEY), now)
}

export function saveGame(state: GameState, now = Date.now()): void {
  writeStored(GAME_KEY, { savedAt: now, game: state })
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0

function readPlayer(value: unknown): Player | null {
  if (!isRecord(value)) return null
  const { id, name, fish, score, arrival } = value
  if (!isText(id) || !isText(name) || !isFishId(fish) || typeof score !== 'number' || !Number.isFinite(score) || !isCount(arrival)) return null
  return { id, name, fish, score, arrival }
}

/**
 * Turn whatever was saved into a game this version can run, or null if it
 * can't be trusted. A game older than ROOM_EXPIRY_MS comes back as a fresh
 * lobby with the same settings.
 */
export function upgradeSavedGame(value: unknown, now: number): GameState | null {
  if (!isRecord(value) || !isRecord(value.game) || typeof value.savedAt !== 'number') return null
  const g = value.game
  if (g.version !== GAME_VERSION) return null
  const settings = readSettings(g.settings)
  if (now - value.savedAt > ROOM_EXPIRY_MS) return createInitialState(settings)

  if (!isPhase(g.phase) || !isText(g.gameId) || !isCount(g.round) || !Array.isArray(g.players) || !Array.isArray(g.plan)) return null
  if (g.phase === 'lobby') return createInitialState(settings)

  const players = g.players.map(readPlayer)
  if (players.some((p) => p === null) || players.length > MAX_PLAYERS) return null
  const plan = g.plan.filter((t): t is Tier => (TIERS as readonly unknown[]).includes(t))
  if (plan.length === 0 || plan.length !== g.plan.length || g.round >= plan.length) return null

  return { version: GAME_VERSION, gameId: g.gameId, phase: g.phase, settings, players: players as Player[], plan, round: g.round }
}
