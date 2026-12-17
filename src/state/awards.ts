/**
 * The awards at the end of a game: who gets which, decided from the stats
 * (stats.ts), and the order the ceremony shows them in.
 *
 * The awards' names, descriptions and Roast-mode flags are in
 * data/awards.json, so they can be renamed for a room without touching code.
 * Who wins each one is decided here, by the award's id. This file doesn't
 * read data/awards.json itself (awardBook.ts does), so the rules are easy to
 * test and `npm run validate` can check the file.
 *
 * The rules, from the spec:
 * - Every player gets exactly one award.
 * - Awards are decided in the order data/awards.json lists them (the serious
 *   ones first, so they go to the right people), and a player who already
 *   has one is skipped for the rest.
 * - Ties go to the higher total score (then to whoever joined first).
 * - The teasing ones are only handed out in Roast mode.
 * - Anyone left over gets a fallback title (in turn, starting again from the
 *   first if there are more players than titles).
 */
import { type PlayerStats, playerStats, typeTally } from './stats.ts'
import type { GameState } from './gameReducer.ts'

/** Every award the game knows how to decide, in the spec's order. */
export const AWARD_IDS = [
  'big-catch',
  'human-firewall',
  'deep-sea-diver',
  'header-hunter',
  'hot-streak',
  'comeback-kid',
  'quick-draw',
  'slow-and-steady',
  'most-paranoid',
  'hook-line-sinker',
  'coin-flip',
  'high-roller',
  'gone-fishin',
  'trust-issues',
  'fashionably-late',
] as const
export type AwardId = (typeof AWARD_IDS)[number]

/** One award as data/awards.json describes it. */
export interface AwardEntry {
  id: AwardId
  name: string
  description: string
  /** Only handed out in Roast mode. */
  roast: boolean
}

export interface FallbackEntry {
  id: string
  name: string
  description: string
}

/** The contents of data/awards.json. */
export interface AwardBook {
  awards: AwardEntry[]
  fallbacks: FallbackEntry[]
}

/** An award handed to a player. */
export interface GivenAward {
  id: string
  title: string
  description: string
  roast: boolean
  /** A fallback title, for a player none of the awards fit. */
  fallback: boolean
  playerId: string
  /** The winner's name and fish as the game ended (kept, in case they leave during the ceremony). */
  player: string
  fish: string
}

/** Lowest share of the questions a player must have answered for Human Firewall. */
const FIREWALL_ANSWERED = 0.8
/** Lowest accuracy for Quick Draw and Slow and Steady. */
const STEADY_ACCURACY = 0.7
/**
 * The awards about accuracy (Quick Draw, Slow and Steady, Coin Flip) need
 * this share of the questions answered, so one lucky answer and a lot of
 * silence doesn't count as "100% accurate".
 */
const ENOUGH_ANSWERED = 0.5
/** Coin Flip only goes to an accuracy this close to 50% (so never to someone who got nearly everything right). */
const COIN_FLIP_BAND = 0.25
/** The question types Header Hunter is about. */
const HEADER_TYPES = ['header-hunt', 'which-url'] as const

interface Context {
  /** How many rounds the game had. */
  rounds: number
  players: number
}

/**
 * Who can win an award (`eligible`), and how they compare (`value`: higher
 * wins; a list is compared item by item, so the second item breaks ties).
 */
interface Rule {
  eligible?: (s: PlayerStats, ctx: Context) => boolean
  value: (s: PlayerStats) => number[]
}

const climb = (s: PlayerStats) => (s.rank === null ? 0 : (s.rankAfterRound[0] ?? s.rank) - s.rank)
const enough = (s: PlayerStats) => s.answered >= 2 && s.answered >= ENOUGH_ANSWERED * s.asked
const steady = (s: PlayerStats) => enough(s) && s.accuracy >= STEADY_ACCURACY && s.avgCorrectMs !== null

const RULES: Record<AwardId, Rule> = {
  // Highest total score.
  'big-catch': { value: (s) => [s.score] },
  // Highest accuracy, having answered at least 80% of the questions.
  'human-firewall': { eligible: (s) => s.correct > 0 && s.answered >= FIREWALL_ANSWERED * s.asked, value: (s) => [s.accuracy, s.correct] },
  // Most points from hard questions.
  'deep-sea-diver': { eligible: (s) => s.hardPoints > 0, value: (s) => [s.hardPoints] },
  // Highest accuracy on header-hunt and which-url questions together.
  'header-hunter': {
    eligible: (s) => typeTally(s, HEADER_TYPES).correct > 0,
    value: (s) => {
      const t = typeTally(s, HEADER_TYPES)
      return [t.correct / t.answered, t.correct]
    },
  },
  // Longest run of right answers (two at least).
  'hot-streak': { eligible: (s) => s.longestStreak >= 2, value: (s) => [s.longestStreak] },
  // Most places climbed from the end of round 1 to the end (needs a round 2, and someone who was there for round 1).
  'comeback-kid': { eligible: (s, ctx) => ctx.rounds >= 2 && s.rankAfterRound[0] != null && climb(s) > 0, value: (s) => [climb(s)] },
  // Fastest average right answer, among players with 70% accuracy or better.
  'quick-draw': { eligible: steady, value: (s) => [-(s.avgCorrectMs ?? 0)] },
  // Slowest average right answer, among the same players.
  'slow-and-steady': { eligible: steady, value: (s) => [s.avgCorrectMs ?? 0] },
  // Most legit messages called phishing; "Report it anyway" taps break ties.
  'most-paranoid': { eligible: (s) => s.falseAlarms + s.reports > 0, value: (s) => [s.falseAlarms, s.reports] },
  // Most phishing messages called legit.
  'hook-line-sinker': { eligible: (s) => s.misses > 0, value: (s) => [s.misses] },
  // Accuracy closest to 50%.
  'coin-flip': { eligible: (s) => enough(s) && Math.abs(s.accuracy - 0.5) <= COIN_FLIP_BAND, value: (s) => [-Math.abs(s.accuracy - 0.5)] },
  // Biggest Final Catch wager, won or lost.
  'high-roller': { eligible: (s) => (s.wager?.amount ?? 0) > 0, value: (s) => [s.wager?.amount ?? 0] },
  // Most questions left unanswered.
  'gone-fishin': { eligible: (s) => s.timeouts > 0, value: (s) => [s.timeouts] },
  // Called every phish-or-legit message phishing (two or more, and at least one was legit).
  'trust-issues': {
    eligible: (s) => s.verdicts.answered >= 2 && s.verdicts.phishing === s.verdicts.answered && s.falseAlarms > 0,
    value: (s) => [s.verdicts.answered],
  },
  // The last to join.
  'fashionably-late': { eligible: (_s, ctx) => ctx.players >= 2, value: (s) => [s.arrival] },
}

/** Which of two players an award goes to: the better value, then the higher score, then whoever joined first. */
function better(rule: Rule, a: PlayerStats, b: PlayerStats): number {
  const va = rule.value(a)
  const vb = rule.value(b)
  for (let i = 0; i < Math.max(va.length, vb.length); i++) {
    const diff = (vb[i] ?? 0) - (va[i] ?? 0)
    if (diff !== 0) return diff
  }
  return b.score - a.score || a.arrival - b.arrival
}

/** Who could win award `id`, best first (player ids), whoever already holds an award. For the tests, and for a curious instructor. */
export function ranking(id: AwardId, state: GameState): string[] {
  const rule = RULES[id]
  const stats = playerStats(state)
  const ctx: Context = { rounds: state.plan.length, players: stats.filter((s) => !s.late).length }
  return stats
    .filter((s) => !s.late && (rule.eligible?.(s, ctx) ?? true))
    .sort((a, b) => better(rule, a, b))
    .map((s) => s.id)
}

/** Hand out the awards for the game in `state`, as `book` names them. In the order they were decided, fallbacks last. */
export function giveAwards(state: GameState, book: AwardBook): GivenAward[] {
  const stats = playerStats(state)
  // Only players there from the start compete for the awards; anyone who joined late gets a crew title.
  const ctx: Context = { rounds: state.plan.length, players: stats.filter((s) => !s.late).length }
  const who = new Map(state.players.map((p) => [p.id, p]))
  const given: GivenAward[] = []
  const holders = new Set<string>()
  const hand = (s: PlayerStats, entry: { id: string; name: string; description: string }, roast: boolean, fallback: boolean) => {
    holders.add(s.id)
    const player = who.get(s.id)
    given.push({ id: entry.id, title: entry.name, description: entry.description, roast, fallback, playerId: s.id, player: player?.name ?? '', fish: player?.fish ?? '' })
  }

  for (const entry of book.awards) {
    const rule = RULES[entry.id]
    if (!rule || (entry.roast && !state.settings.roast)) continue
    const [winner] = stats.filter((s) => !s.late && !holders.has(s.id) && (rule.eligible?.(s, ctx) ?? true)).sort((a, b) => better(rule, a, b))
    if (winner) hand(winner, entry, entry.roast, false)
  }
  // Everyone else gets a fallback title: highest score first, then anyone who joined late, in the order they came.
  const rest = stats
    .filter((s) => !holders.has(s.id))
    .sort((a, b) => Number(a.late) - Number(b.late) || (a.late ? 0 : b.score - a.score) || a.arrival - b.arrival)
  rest.forEach((s, i) => {
    const title = book.fallbacks[i % Math.max(1, book.fallbacks.length)]
    if (title) hand(s, title, false, true)
  })
  return given
}

/** One step of the ceremony on the host screen: the fallback titles all together, or one award. */
export type CeremonyStep = { kind: 'crew'; awards: GivenAward[] } | { kind: 'award'; award: GivenAward }

/**
 * The ceremony's order: the fallback titles first, all on one screen ("the
 * rest of the crew"), then the awards from the last decided to the first, so
 * the top score comes last.
 */
export function ceremonySteps(awards: readonly GivenAward[]): CeremonyStep[] {
  const crew = awards.filter((a) => a.fallback)
  const named = awards.filter((a) => !a.fallback).reverse()
  return [...(crew.length > 0 ? [{ kind: 'crew' as const, awards: crew }] : []), ...named.map((award) => ({ kind: 'award' as const, award }))]
}

/** Whether `playerId`'s award has been shown, `shown` steps into the ceremony. */
export function awardShown(awards: readonly GivenAward[], shown: number, playerId: string): boolean {
  return ceremonySteps(awards)
    .slice(0, shown)
    .some((step) => (step.kind === 'crew' ? step.awards.some((a) => a.playerId === playerId) : step.award.playerId === playerId))
}

// ---- checking data/awards.json ------------------------------------------------------

const MAX_NAME = 32
const MAX_DESCRIPTION = 140

/** Problems with data/awards.json, in plain words (an empty list when it's fine). `npm run validate` runs this. */
export function checkAwardBook(data: unknown, file = 'data/awards.json'): string[] {
  const problems: string[] = []
  const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
  if (!record(data) || !Array.isArray(data.awards) || !Array.isArray(data.fallbacks)) {
    return [`${file}: needs an "awards" list and a "fallbacks" list.`]
  }
  const text = (where: string, field: string, value: unknown, max: number) => {
    if (typeof value !== 'string' || value.trim() === '') problems.push(`${where}: needs a "${field}".`)
    else if (value.length > max) problems.push(`${where}: "${field}" is ${value.length} characters; keep it to ${max} so it fits the screens.`)
  }
  const seen = new Set<string>()
  data.awards.forEach((entry: unknown, i) => {
    const where = `${file}, award ${i + 1}`
    if (!record(entry)) return problems.push(`${where}: isn't an award ({ "id", "name", "description", "roast" }).`)
    if (!(AWARD_IDS as readonly unknown[]).includes(entry.id)) {
      problems.push(`${where}: "${String(entry.id)}" isn't an award the game knows. The ids are: ${AWARD_IDS.join(', ')}.`)
    } else if (seen.has(entry.id as string)) problems.push(`${where}: "${String(entry.id)}" is listed twice.`)
    seen.add(String(entry.id))
    text(where, 'name', entry.name, MAX_NAME)
    text(where, 'description', entry.description, MAX_DESCRIPTION)
    if (typeof entry.roast !== 'boolean') problems.push(`${where}: "roast" must be true (Roast mode only) or false.`)
  })
  const missing = AWARD_IDS.filter((id) => !seen.has(id))
  if (missing.length > 0) problems.push(`${file}: these awards are missing: ${missing.join(', ')}. (Every award must be listed: rename one rather than removing it.)`)
  if (data.fallbacks.length === 0) problems.push(`${file}: needs at least one fallback title.`)
  data.fallbacks.forEach((entry: unknown, i) => {
    const where = `${file}, fallback ${i + 1}`
    if (!record(entry) || typeof entry.id !== 'string' || entry.id === '') return problems.push(`${where}: needs an "id", a "name" and a "description".`)
    text(where, 'name', entry.name, MAX_NAME)
    text(where, 'description', entry.description, MAX_DESCRIPTION)
  })
  return problems
}
