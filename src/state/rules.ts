/**
 * The fixed numbers and names of the game: how many players, the rounds, the
 * categories and the lobby settings. Holds no question data, so the phone
 * uses it too (its download must never contain questions or answers).
 */
import { type Company, readCompany } from '../questions/company.ts'

/** The most phones a room takes. The 25th is turned away with a friendly message. */
export const MAX_PLAYERS = 24
/** Start stays off until at least this many phones are connected. */
export const MIN_PLAYERS = 1
/**
 * In the awards ceremony, how long the drumroll runs before the winner is
 * shown (milliseconds). The winner's phone waits as long, so it doesn't give
 * the surprise away.
 */
export const DRUMROLL_MS = 2200

/**
 * The phases of a game, in order:
 *
 *   lobby        players join; the instructor picks the settings
 *   intro        a round's title card (Shallow Water, Open Ocean, Deep Sea)
 *   question     the host screen shows the lure; phones answer
 *   reveal       answer bars, the tells and the why; then, with discussion points on, a few questions to talk over
 *   leaderboard  after each round
 *   wager        before the last question (the Final Catch), everyone wagers on their phone
 *   awards       after the final standings: the ceremony, then Play again or New game
 */
export const PHASES = ['lobby', 'intro', 'question', 'reveal', 'leaderboard', 'wager', 'awards'] as const
export type Phase = (typeof PHASES)[number]

export function isPhase(value: unknown): value is Phase {
  return (PHASES as readonly unknown[]).includes(value)
}

// ---- Rounds -----------------------------------------------------------------

/** Difficulty is about the tell, not the topic (see SPEC.md). */
export type Tier = 'easy' | 'medium' | 'hard'
export const TIERS: readonly Tier[] = ['easy', 'medium', 'hard']

/** Each tier's round, as the host screen announces it. */
export const ROUND_LOOKS: Record<Tier, { name: string; label: string; depth: string }> = {
  easy: { name: 'Shallow Water', label: 'Easy', depth: 'Two or more tells on every lure.' },
  medium: { name: 'Open Ocean', label: 'Medium', depth: 'One tell, and it’s subtle.' },
  hard: { name: 'Deep Sea', label: 'Hard', depth: 'No visible tells. Only good habits save you.' },
}

/**
 * Which tiers a game plays for each "number of rounds" setting. Three rounds
 * climb from easy to hard; shorter games keep the climb (two rounds skip the
 * middle) or, for one round, stay in the middle.
 */
export const ROUND_PLANS: Record<RoundCount, readonly Tier[]> = {
  1: ['medium'],
  2: ['easy', 'hard'],
  3: ['easy', 'medium', 'hard'],
}

export const ROUND_CHOICES = [1, 2, 3] as const
export type RoundCount = (typeof ROUND_CHOICES)[number]
export const PER_ROUND_CHOICES = [4, 5, 6, 8] as const
/**
 * The answer timer setting, in seconds. Each question type has its own timer
 * (a URL pick is quicker than reading raw headers); this setting scales them
 * all: at 30 every question uses its own timer, at 45 every timer is half as
 * long again, and so on.
 */
export const TIMER_CHOICES = [20, 30, 45, 60] as const
export const BASE_TIMER = 30

// ---- Categories -------------------------------------------------------------

/** Every question has exactly one category; each has its own file in data/questions/<id>.json. */
export const CATEGORIES = [
  { id: 'email', label: 'Email phishing' },
  { id: 'headers-urls', label: 'Headers & URLs' },
  { id: 'clickfix', label: 'ClickFix & pop-ups' },
  { id: 'bec', label: 'Business email compromise' },
  { id: 'vishing', label: 'Teams, voice & vishing' },
  { id: 'mfa', label: 'MFA & passwords' },
  { id: 'physical', label: 'Physical & workplace' },
  { id: 'ai', label: 'AI-era scams' },
  { id: 'smishing', label: 'Texts & smishing' },
  { id: 'ransomware', label: 'Ransomware & malware' },
] as const
export type CategoryId = (typeof CATEGORIES)[number]['id']
export const CATEGORY_IDS: readonly CategoryId[] = CATEGORIES.map((c) => c.id)

/**
 * The categories there were before settings remembered which ones they knew
 * (`GameSettings.known`): settings saved then get any category added since
 * switched on.
 */
const FIRST_CATEGORIES: readonly CategoryId[] = ['email', 'headers-urls', 'clickfix', 'bec', 'vishing', 'mfa', 'physical', 'ai']

export function isCategoryId(value: unknown): value is CategoryId {
  return (CATEGORY_IDS as readonly unknown[]).includes(value)
}

export function categoryLabel(id: CategoryId): string {
  return CATEGORIES.find((c) => c.id === id)?.label ?? id
}

// ---- Lobby settings ---------------------------------------------------------

/** Which questions a game plays: every type, or only "phishing or legit?" ones (Final Catch included). */
export const GAME_MODES = ['mix', 'phish-or-legit'] as const
export type GameMode = (typeof GAME_MODES)[number]

export interface GameSettings {
  /** Every type of question, or phishing-or-legit only. */
  mode: GameMode
  rounds: RoundCount
  perRound: number
  /** See TIMER_CHOICES. */
  timer: number
  /** The categories questions are drawn from (at least one). */
  categories: CategoryId[]
  /**
   * Every category there was when these settings were saved, so a category
   * added to the game later starts switched on (it isn't one the host chose
   * to leave out).
   */
  known: CategoryId[]
  /** Hand out the teasing awards (Hook, Line & Sinker; Coin Flip ...) at the end. */
  roast: boolean
  /** Also use generated questions nobody has reviewed yet (data/questions/generated/). */
  unreviewed: boolean
  /**
   * Discussion points: after each reveal, the host screen (and the phones)
   * show a few questions to talk over before the game moves on. Can be
   * switched on and off at any point, mid-game too.
   */
  discuss: boolean
  /**
   * The host's own company, to set the questions at instead of the made-up
   * Bluegrass Freight (its name, its domain and lookalikes of it). Null:
   * Bluegrass Freight. Applied as a game is dealt (questions/rebrand.ts).
   */
  company: Company | null
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  mode: 'mix',
  rounds: 3,
  perRound: 6,
  timer: BASE_TIMER,
  categories: [...CATEGORY_IDS],
  known: [...CATEGORY_IDS],
  roast: true,
  unreviewed: false,
  discuss: true,
  company: null,
}

const isIn = <T>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value)

/** Settings from a save or a request: anything missing or odd becomes the default. */
export function readSettings(value: unknown): GameSettings {
  const s = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  // A category these settings didn't know about yet starts on.
  const known: readonly unknown[] = Array.isArray(s.known) ? s.known : FIRST_CATEGORIES
  const chosen: readonly unknown[] = Array.isArray(s.categories) ? s.categories : []
  const categories = CATEGORY_IDS.filter((c) => chosen.includes(c) || (chosen.length > 0 && !known.includes(c)))
  return {
    mode: isIn(GAME_MODES, s.mode) ? s.mode : DEFAULT_GAME_SETTINGS.mode,
    rounds: isIn(ROUND_CHOICES, s.rounds) ? s.rounds : DEFAULT_GAME_SETTINGS.rounds,
    perRound: isIn(PER_ROUND_CHOICES, s.perRound) ? s.perRound : DEFAULT_GAME_SETTINGS.perRound,
    timer: isIn(TIMER_CHOICES, s.timer) ? s.timer : DEFAULT_GAME_SETTINGS.timer,
    categories: categories.length > 0 ? categories : [...DEFAULT_GAME_SETTINGS.categories],
    known: [...CATEGORY_IDS],
    roast: typeof s.roast === 'boolean' ? s.roast : DEFAULT_GAME_SETTINGS.roast,
    unreviewed: typeof s.unreviewed === 'boolean' ? s.unreviewed : DEFAULT_GAME_SETTINGS.unreviewed,
    discuss: typeof s.discuss === 'boolean' ? s.discuss : DEFAULT_GAME_SETTINGS.discuss,
    company: readCompany(s.company),
  }
}

/** A question's timer in seconds under the lobby's timer setting (never under 10). */
export function scaledTimer(questionSeconds: number, setting: number): number {
  return Math.max(10, Math.round((questionSeconds * setting) / BASE_TIMER))
}
