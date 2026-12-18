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

import { lettersFor, MAX_STORY_PARTS, type OptionLetter, type Question } from '../questions/schema.ts'
import { validateQuestion } from '../questions/validate.ts'
import { isFishId } from '../utils/avatars.ts'
import { readStored, writeStored } from '../utils/storage.ts'
import type { GivenAward } from './awards.ts'
import { type Card, canBeFinalCatch } from './deck.ts'
import { type Answer, createInitialState, GAME_VERSION, type GameState, type Played, type Player, type Result } from './gameReducer.ts'
import { isPhase, MAX_PLAYERS, readSettings, TIERS, type Tier } from './rules.ts'

const GAME_KEY = 'gone-phishin:game:v1'
const PLAYED_KEY = 'gone-phishin:played:v1'
/** The most of the history kept: far more than the bank, so it never forgets a question it has shown. */
const PLAYED_LIMIT = 5000
/** After this long with nothing happening, a saved game is over. */
export const ROOM_EXPIRY_MS = 2 * 60 * 60 * 1000

/** The game this host screen was running, or null if there is none (or it can't be trusted). */
export function loadGame(now = Date.now()): GameState | null {
  return upgradeSavedGame(readStored(GAME_KEY), now)
}

/**
 * This host screen's history: one entry for every question it has shown, the
 * longest ago first (a question shown twice is listed twice; a story is
 * listed once, by its own id). New games deal questions never shown first,
 * then the least shown and longest ago (`dealGame`), so nobody sees a repeat
 * until every question the settings allow has come up.
 */
export function loadPlayed(): string[] {
  const saved = readStored(PLAYED_KEY)
  return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string').slice(-PLAYED_LIMIT) : []
}

/** Note questions as shown, the moment they are on the host screen. */
export function rememberPlayed(ids: readonly string[]): void {
  writeStored(PLAYED_KEY, [...loadPlayed(), ...ids].slice(-PLAYED_LIMIT))
}

export function saveGame(state: GameState, now = Date.now()): void {
  writeStored(GAME_KEY, { savedAt: now, game: state })
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isTimeOrNull = (value: unknown): value is number | null => value === null || isNumber(value)

function readPlayer(value: unknown): Player | null {
  if (!isRecord(value)) return null
  const { id, name, fish, score, arrival, streak } = value
  // Saves from before latecomers played along have no "late": everyone in them counts.
  const late = value.late ?? false
  if (!isText(id) || !isText(name) || !isFishId(fish) || !isNumber(score) || !isCount(arrival) || !isCount(streak) || typeof late !== 'boolean') return null
  return { id, name, fish, score, arrival, streak, late }
}

/** A dealt question: the question must still pass every check of `npm run validate`. */
function readCard(value: unknown): Card | null {
  if (!isRecord(value) || validateQuestion(value.question, 'saved game', null).length > 0) return null
  const { order } = value
  // The shuffle must use exactly the question's letters (a–e, or a–d for rank-it), or none for phish-or-legit.
  const letters = lettersFor((value.question as Question).type)
  if (letters.length === 0 ? order !== null : !Array.isArray(order) || order.length !== letters.length || !letters.every((letter) => order.includes(letter))) {
    return null
  }
  const card: Card = { question: value.question as Question, order: order as OptionLetter[] | null }
  // A part of a story: which part, of how many (two or three). Saves from before stories have none.
  const { part } = value
  if (part === undefined) return card
  if (!isRecord(part) || !Number.isInteger(part.of) || !Number.isInteger(part.number)) return null
  const of = part.of as number
  const number = part.number as number
  if (of < 2 || of > MAX_STORY_PARTS || number < 1 || number > of) return null
  return { ...card, part: { number, of } }
}

/** A table of entries by player id, each read by `read`; null if any entry is damaged. */
function readTable<T>(value: unknown, read: (entry: unknown) => T | null): Record<string, T> | null {
  if (!isRecord(value)) return null
  const out: Record<string, T> = {}
  for (const [id, entry] of Object.entries(value)) {
    const ok = read(entry)
    if (ok === null) return null
    out[id] = ok
  }
  return out
}

function readAnswer(value: unknown): Answer | null {
  if (!isRecord(value) || !isText(value.choice) || !isNumber(value.left) || typeof value.report !== 'boolean') return null
  return { choice: value.choice, left: value.left, report: value.report }
}

/** A result. A save from build step 3 (version 3) had no wagers yet: its results won and lost nothing on one. */
function readResult(value: unknown, legacy: boolean): Result | null {
  if (!isRecord(value) || !isNumber(value.points) || !isCount(value.streak)) return null
  if (value.correct !== null && typeof value.correct !== 'boolean') return null
  if (typeof value.deadWrong !== 'boolean') return null
  const wager = legacy && value.wager === undefined ? 0 : value.wager
  if (!isNumber(wager)) return null
  return { correct: value.correct, points: value.points, streak: value.streak, deadWrong: value.deadWrong, wager }
}

function readPlayed(value: unknown, legacy: boolean): Played | null {
  if (!isRecord(value) || !isCount(value.round) || !isText(value.id) || typeof value.skipped !== 'boolean' || !isNumber(value.limit)) return null
  const answers = readTable(value.answers, readAnswer)
  const results = readTable(value.results, (entry) => readResult(entry, legacy))
  const wagers = readTable(legacy && value.wagers === undefined ? {} : value.wagers, (entry) => (isCount(entry) ? entry : null))
  if (!answers || !results || !wagers) return null
  return { round: value.round, id: value.id, skipped: value.skipped, limit: value.limit, answers, results, wagers }
}

function readAward(value: unknown): GivenAward | null {
  if (!isRecord(value)) return null
  const { id, title, description, roast, fallback, playerId, player, fish } = value
  if (![id, title, description, playerId, player, fish].every(isText) || typeof roast !== 'boolean' || typeof fallback !== 'boolean') return null
  return { id, title, description, roast, fallback, playerId, player, fish } as GivenAward
}

/**
 * Turn whatever was saved into a game this version can run, or null if it
 * can't be trusted. A game older than ROOM_EXPIRY_MS comes back as a fresh
 * lobby with the same settings.
 */
export function upgradeSavedGame(value: unknown, now: number): GameState | null {
  if (!isRecord(value) || !isRecord(value.game) || typeof value.savedAt !== 'number') return null
  const g = value.game
  // A save from build step 1 (version 1) had no questions yet, and one from step 2 (version 2) had
  // four-option questions with no dead wrong answer: keep its settings, start in the lobby.
  if (g.version === 1 || g.version === 2) return createInitialState(readSettings(g.settings))
  // A save from step 3 (version 3) is a game without a Final Catch or awards yet: it carries on as one.
  const legacy = g.version === 3
  // One from before discussion points (version 4) carries on with none showing.
  if (g.version !== GAME_VERSION && g.version !== 4 && !legacy) return null
  const settings = readSettings(g.settings)
  if (now - value.savedAt > ROOM_EXPIRY_MS) return createInitialState(settings)

  if (!isPhase(g.phase) || !isText(g.gameId) || !isCount(g.round) || !Array.isArray(g.players) || !Array.isArray(g.plan)) return null
  if (g.phase === 'lobby') return createInitialState(settings)

  const players = g.players.map(readPlayer)
  if (players.some((p) => p === null) || players.length > MAX_PLAYERS) return null
  const plan = g.plan.filter((t): t is Tier => (TIERS as readonly unknown[]).includes(t))
  if (plan.length === 0 || plan.length !== g.plan.length || g.round >= plan.length) return null

  // The dealt questions: one non-empty list per round, every question still sound.
  if (!Array.isArray(g.rounds) || g.rounds.length !== plan.length) return null
  const rounds: Card[][] = []
  for (const list of g.rounds) {
    if (!Array.isArray(list) || list.length === 0) return null
    const cards = list.map(readCard)
    if (cards.some((c) => c === null)) return null
    rounds.push(cards as Card[])
  }

  // Where the game is, and the timer.
  if (!isCount(g.index) || g.index >= (rounds[g.round]?.length ?? 0) || !isCount(g.asked) || !isNumber(g.limit)) return null
  if (!isTimeOrNull(g.deadline) || !isTimeOrNull(g.pausedLeft)) return null
  const answers = readTable(g.answers, readAnswer)
  if (!answers || !Array.isArray(g.history)) return null
  const history = g.history.map((h) => readPlayed(h, legacy))
  if (history.some((h) => h === null)) return null

  // The Final Catch (always a hard question, never rank-it), the wagers, and the awards.
  const finalCatch = legacy ? false : g.finalCatch
  if (typeof finalCatch !== 'boolean') return null
  const last = rounds.at(-1)?.at(-1)
  if (finalCatch && (!last || !canBeFinalCatch(last.question))) return null
  const wagers = readTable(legacy ? {} : g.wagers, (entry) => (isCount(entry) ? entry : null))
  if (!wagers) return null
  const awardList = legacy ? [] : g.awards
  if (!Array.isArray(awardList) || (!legacy && !isCount(g.shown))) return null
  const awards = awardList.map(readAward)
  if (awards.some((a) => a === null)) return null
  const shown = legacy ? 0 : (g.shown as number)
  // Discussion points only ever show during a reveal.
  const talk = g.version === GAME_VERSION ? g.talk : false
  if (typeof talk !== 'boolean') return null
  // The wager phase is only ever on the Final Catch.
  if (g.phase === 'wager' && (!finalCatch || g.round !== plan.length - 1 || g.index !== rounds[g.round]!.length - 1)) return null

  return {
    version: GAME_VERSION,
    gameId: g.gameId,
    phase: g.phase,
    settings,
    players: players as Player[],
    plan,
    rounds,
    round: g.round,
    index: g.index,
    asked: g.asked,
    deadline: g.deadline,
    pausedLeft: g.pausedLeft,
    limit: g.limit,
    answers,
    history: history as Played[],
    finalCatch,
    wagers,
    awards: awards as GivenAward[],
    shown,
    talk: talk && g.phase === 'reveal',
  }
}
