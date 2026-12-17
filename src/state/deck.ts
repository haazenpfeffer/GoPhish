/**
 * Dealing the questions for a game, and reading a dealt question ("card").
 *
 * When a game starts, the host screen picks every question it will ask, round
 * by round: the round's difficulty, the categories switched on in the lobby,
 * shuffled, and never the same question twice in one game. Each picked
 * question becomes a card, kept whole in the game state (so a new version of
 * the site arriving mid-game can't change a question under the players).
 *
 * Questions with options (five, or rank-it's four items) have them shuffled
 * when dealt, and are then lettered A–E by where they appear on screen. So the letter a phone sends
 * says nothing about how the question was written ("the answer is usually b").
 *
 * This file is given the bank; it doesn't import it. So the rules stay easy to
 * test, and nothing here puts question data in a phone's download.
 */
import { lettersFor, OPTION_LETTERS, type OptionLetter, type Question, QUESTION_TYPES, type QuestionType, refang, TYPE_INFO, verdictLabel, VERDICTS } from '../questions/schema.ts'
import { type GameSettings, ROUND_PLANS, scaledTimer, type Tier } from './rules.ts'

/**
 * The question types the game deals. All eight have screens now (build step
 * 3); taking a type out of this list keeps its questions in the bank but out
 * of games.
 */
export const PLAYABLE_TYPES: readonly QuestionType[] = QUESTION_TYPES

/** A question dealt into a game. */
export interface Card {
  /** The question as written in the bank. */
  question: Question
  /**
   * For questions with options: the written letters in the order they are
   * shown (['c', 'a', 'e', 'd', 'b'] shows option c first, as A). Null for
   * phish-or-legit, whose two buttons never move.
   */
  order: OptionLetter[] | null
}

/** One answer button as the players see it. `id` is what a phone sends back. */
export interface CardOption {
  id: string
  label: string
}

/** A question as the bank stores it, with whether it has been reviewed (see bank.ts). */
type Dealable = Question & { reviewed?: boolean }

/** Whether a question may be dealt under these lobby settings. */
function usable(q: Dealable, settings: GameSettings): boolean {
  return PLAYABLE_TYPES.includes(q.type) && settings.categories.includes(q.category) && (q.reviewed !== false || settings.unreviewed)
}

/** How many questions of each difficulty these settings can draw from (the lobby shows this). */
export function questionsAvailable(bank: readonly Dealable[], settings: GameSettings): Record<Tier, number> {
  const counts: Record<Tier, number> = { easy: 0, medium: 0, hard: 0 }
  for (const q of bank) if (usable(q, settings)) counts[q.difficulty] += 1
  return counts
}

/** A fair shuffle (Fisher–Yates), using `random` for the dice. Returns a new list. */
export function shuffle<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j] as T, out[i] as T]
  }
  return out
}

/**
 * Pick up to `count` questions, spreading them over the categories: one from
 * each category in turn (in a shuffled order), so a round isn't five
 * business-email questions in a row when other categories are switched on.
 */
function pickSpread(pool: readonly Dealable[], count: number, random: () => number): Dealable[] {
  const byCategory = new Map<string, Dealable[]>()
  for (const q of shuffle(pool, random)) byCategory.set(q.category, [...(byCategory.get(q.category) ?? []), q])
  const piles = shuffle([...byCategory.values()], random)
  const picked: Dealable[] = []
  while (picked.length < count && piles.some((p) => p.length > 0)) {
    for (const pile of piles) {
      const q = pile.shift()
      if (q && picked.length < count) picked.push(q)
    }
  }
  return picked
}

/** A question made into a card: options shuffled where the type has them. */
export function toCard(question: Question, random: () => number): Card {
  const letters = lettersFor(question.type)
  const { reviewed: _, ...plain } = question as Dealable
  return { question: plain, order: letters.length > 0 ? shuffle(letters, random) : null }
}

/**
 * Pick up to `count` questions as `pickSpread` does, preferring ones not in
 * `avoid` (the last game's, for Play again): those already played are only
 * used when there aren't enough new ones.
 */
function pickFresh(pool: readonly Dealable[], count: number, random: () => number, avoid: ReadonlySet<string>): Dealable[] {
  const picked = pickSpread(pool.filter((q) => !avoid.has(q.id)), count, random)
  if (picked.length < count) picked.push(...pickSpread(pool.filter((q) => avoid.has(q.id)), count - picked.length, random))
  return picked
}

/**
 * Whether a question can be the Final Catch: hard (as the spec asks), and with
 * one clear right answer, so the wager is simply won or lost (rank-it, with
 * its partial credit, is left out).
 */
export function canBeFinalCatch(q: Question): boolean {
  return q.difficulty === 'hard' && TYPE_INFO[q.type].options !== 'order'
}

/** A whole game, dealt: the rounds' difficulties and their cards. */
export interface Deal {
  plan: Tier[]
  rounds: Card[][]
  /** The last card of the last round is the Final Catch (a hard question players wager on first). */
  finalCatch: boolean
}

/**
 * Deal a whole game: the rounds' difficulties from the lobby's "rounds"
 * setting, and up to "questions per round" cards for each. A round with too
 * few questions in the bank is shorter; one with none is left out. An empty
 * plan means nothing can be dealt with these settings.
 *
 * The last question of the last round is the Final Catch: always a hard
 * question, whatever the round (so a one-round game in Open Ocean still ends
 * on a hard one). It is picked first, so no round deals it twice. With no
 * hard question to be had, the game has no Final Catch.
 *
 * `avoid`: questions to deal only if there aren't enough others (Play again
 * passes the last game's, so the next one is new where the bank allows).
 */
export function dealGame(bank: readonly Dealable[], settings: GameSettings, random: () => number = Math.random, avoid: ReadonlySet<string> = new Set()): Deal {
  const tiers = ROUND_PLANS[settings.rounds]
  const [finalCatch] = pickFresh(bank.filter((q) => usable(q, settings) && canBeFinalCatch(q)), 1, random, avoid)
  const plan: Tier[] = []
  const rounds: Card[][] = []
  tiers.forEach((tier, i) => {
    const pool = bank.filter((q) => q.difficulty === tier && usable(q, settings) && q.id !== finalCatch?.id)
    // The last round keeps its last place for the Final Catch.
    const count = i === tiers.length - 1 && finalCatch ? settings.perRound - 1 : settings.perRound
    const cards = pickFresh(pool, count, random, avoid).map((q) => toCard(q, random))
    if (cards.length === 0) return
    plan.push(tier)
    rounds.push(cards)
  })
  if (finalCatch) {
    const last = rounds.at(-1)
    if (last) last.push(toCard(finalCatch, random))
    else {
      plan.push(tiers.at(-1) ?? 'hard')
      rounds.push([toCard(finalCatch, random)])
    }
  }
  return { plan, rounds, finalCatch: Boolean(finalCatch) }
}

// ---- reading a card -------------------------------------------------------------

/**
 * The answer buttons, in the order the players see them. Which-url options
 * are addresses written defanged in the bank; they're shown normally (as
 * plain text, never as links).
 */
export function cardOptions(card: Card): CardOption[] {
  if (!card.order) return VERDICTS.map((v) => ({ id: v, label: verdictLabel(v) }))
  const written = card.question.options ?? []
  const show = card.question.type === 'which-url' ? refang : (text: string) => text
  return card.order.map((letter, i) => ({ id: OPTION_LETTERS[i] as string, label: show(written[OPTION_LETTERS.indexOf(letter)] ?? '') }))
}

/** The written letter (as in the bank) of the option shown as `id`: for callouts, which are written against the bank's letters. */
export function writtenLetter(card: Card, id: string): string | null {
  const i = OPTION_LETTERS.indexOf(id as OptionLetter)
  return card.order && i >= 0 ? (card.order[i] ?? null) : null
}

/** The right answer, as the players see it: a button's id (or, for rank-it, every id from first to last). */
export function cardAnswer(card: Card): string | string[] {
  const { answer } = card.question
  const order = card.order
  if (!order) return answer
  const shown = (letter: string) => OPTION_LETTERS[order.indexOf(letter as OptionLetter)] ?? letter
  return Array.isArray(answer) ? answer.map(shown) : shown(answer)
}

/** The dead wrong option's button id, as the players see it; null for types without one. */
export function cardDeadWrong(card: Card): string | null {
  const dead = card.question.deadWrong
  const i = card.order && dead ? card.order.indexOf(dead as OptionLetter) : -1
  return i >= 0 ? (OPTION_LETTERS[i] ?? null) : null
}

/** The right answer in words ("Phishing", or "B. Call the help desk…"). */
export function cardAnswerLabel(card: Card): string {
  const answer = cardAnswer(card)
  const options = cardOptions(card)
  const label = (id: string) => {
    const option = options.find((o) => o.id === id)
    if (!option) return id
    return card.order ? `${id.toUpperCase()}. ${option.label}` : option.label
  }
  return Array.isArray(answer) ? answer.map(label).join(' → ') : label(answer)
}

/**
 * The one-line question, on the phone and at the top of the host screen. A
 * multiple-choice question without a `prompt` uses the question itself.
 */
export function cardPrompt(card: Card): string {
  const q = card.question
  return q.prompt ?? (q.type === 'multiple-choice' ? q.content.question : undefined) ?? TYPE_INFO[q.type].prompt
}

/** How long the players get to answer (milliseconds), under the lobby's timer setting. */
export function cardLimit(card: Card, timerSetting: number): number {
  return scaledTimer(card.question.timerSeconds, timerSetting) * 1000
}

/**
 * Whether a phone's answer fits this card: one of its buttons, or for rank-it
 * every button once, first to last, written together ("bdac").
 */
export function isCardChoice(card: Card, choice: string): boolean {
  const ids = cardOptions(card).map((o) => o.id)
  if (TYPE_INFO[card.question.type].options === 'order') {
    const picked = [...choice]
    return picked.length === ids.length && new Set(picked).size === ids.length && picked.every((id) => ids.includes(id))
  }
  return ids.includes(choice)
}

/** For rank-it: how many items of `choice` ("bdac") are in their right place. Null for other types. */
export function placedRight(card: Card, choice: string): number | null {
  const answer = cardAnswer(card)
  if (!Array.isArray(answer)) return null
  return answer.filter((id, i) => choice[i] === id).length
}

