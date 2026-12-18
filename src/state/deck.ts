/**
 * Dealing the questions for a game, and reading a dealt question ("card").
 *
 * When a game starts, the host screen picks every question it will ask, round
 * by round: the round's difficulty, the categories switched on in the lobby,
 * shuffled, and never the same question twice in one game. Each picked
 * question becomes a card, kept whole in the game state (so a new version of
 * the site arriving mid-game can't change a question under the players).
 *
 * A scenario told in stages (a "story") is dealt as one card per part, in a
 * row, each part taking a place in its round. A round has one story at most,
 * and the Final Catch is a hard story whenever one is to be had: its earlier
 * parts close the last round, and everyone wagers on its last part.
 *
 * Questions with options (five, or rank-it's four items) have them shuffled
 * when dealt, and are then lettered A–E by where they appear on screen. So the letter a phone sends
 * says nothing about how the question was written ("the answer is usually b").
 *
 * This file is given the bank; it doesn't import it. So the rules stay easy to
 * test, and nothing here puts question data in a phone's download.
 */
import { lettersFor, OPTION_LETTERS, type OptionLetter, type Question, type QuestionContent, QUESTION_TYPES, type QuestionType, refang, TYPE_INFO, verdictLabel, VERDICTS } from '../questions/schema.ts'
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
  /** A part of a story (a scenario told in stages): which part, and how many it has. Left out otherwise. */
  part?: { number: number; of: number }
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
  return (
    PLAYABLE_TYPES.includes(q.type) &&
    (settings.mode !== 'phish-or-legit' || q.type === 'phish-or-legit') &&
    settings.categories.includes(q.category) &&
    (q.reviewed !== false || settings.unreviewed)
  )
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

/** How many places a question takes in a round: one, or for a story, one per part. */
export function partsOf(q: Question): number {
  return 1 + (q.stages?.length ?? 0)
}

/** How many places these questions take in a round. */
function placesOf(list: readonly Question[]): number {
  return list.reduce((sum, q) => sum + partsOf(q), 0)
}

/**
 * Pick questions to fill up to `count` places, spreading them over the
 * categories: one from each category in turn (in a shuffled order), so a
 * round isn't five business-email questions in a row when other categories
 * are switched on. A story takes a place per part, only if they all fit, and
 * only if the round has no story yet (`story`).
 */
function pickSpread(pool: readonly Dealable[], count: number, random: () => number, story = false): Dealable[] {
  const byCategory = new Map<string, Dealable[]>()
  for (const q of shuffle(pool, random)) byCategory.set(q.category, [...(byCategory.get(q.category) ?? []), q])
  const piles = shuffle([...byCategory.values()], random)
  const picked: Dealable[] = []
  let places = 0
  while (places < count && piles.some((p) => p.length > 0)) {
    for (const pile of piles) {
      if (places >= count) break
      // The next question in this pile that still fits.
      const i = pile.findIndex((q) => partsOf(q) === 1 || (!story && partsOf(q) <= count - places))
      if (i < 0) {
        pile.length = 0
        continue
      }
      const [q] = pile.splice(i, 1) as [Dealable]
      picked.push(q)
      places += partsOf(q)
      if (partsOf(q) > 1) story = true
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
 * A question made into its cards: one, or for a story, one card per part, in
 * order. Each later part becomes a scenario of its own (same difficulty,
 * category and timer), with its own id: the story's, then "-p2", "-p3".
 */
export function toCards(question: Question, random: () => number): Card[] {
  // A story's discussion points belong to the whole story, so they come after its last part.
  const { stages, discuss, ...first } = question
  if (!stages || stages.length === 0) return [toCard(question, random)]
  const of = stages.length + 1
  const later = stages.map(
    (stage, i): Question => ({
      id: `${question.id}-p${i + 2}`,
      type: question.type,
      difficulty: question.difficulty,
      category: question.category,
      timerSeconds: question.timerSeconds,
      ...(stage.prompt === undefined ? {} : { prompt: stage.prompt }),
      content: { scenario: stage.scenario },
      options: stage.options,
      answer: stage.answer,
      deadWrong: stage.deadWrong,
      why: stage.why,
      source: null,
      ...(discuss && i === stages.length - 1 ? { discuss } : {}),
    }),
  )
  return [first, ...later].map((q, i) => ({ ...toCard(q, random), part: { number: i + 1, of } }))
}

/** What this host screen has shown before (see `dealGame`'s `played`). */
interface Seen {
  /** How many times the question has been shown. */
  shown: (q: Question) => number
  /** For sorting: the least shown first, then the one shown longest ago. */
  staleFirst: (a: Question, b: Question) => number
}

function seenFrom(played: readonly string[]): Seen {
  const times = new Map<string, number>()
  const lastPlace = new Map<string, number>()
  played.forEach((id, place) => {
    times.set(id, (times.get(id) ?? 0) + 1)
    lastPlace.set(id, place)
  })
  const shown = (q: Question) => times.get(q.id) ?? 0
  return { shown, staleFirst: (a, b) => shown(a) - shown(b) || (lastPlace.get(a.id) ?? -1) - (lastPlace.get(b.id) ?? -1) }
}

/**
 * Pick questions for `count` places: those never shown first, as
 * `pickSpread` does; only when there aren't enough of them, the rest from
 * those shown before, the least shown first and then the longest ago.
 */
function pickFresh(pool: readonly Dealable[], count: number, random: () => number, seen: Seen, story = false): Dealable[] {
  const picked = pickSpread(
    pool.filter((q) => seen.shown(q) === 0),
    count,
    random,
    story,
  )
  let places = placesOf(picked)
  let hasStory = story || picked.some((q) => partsOf(q) > 1)
  for (const q of pool.filter((q) => seen.shown(q) > 0).sort(seen.staleFirst)) {
    if (places >= count) break
    // A story takes a place per part, only if they all fit, and only if the round has no story yet.
    const parts = partsOf(q)
    if (parts > 1 && (hasStory || parts > count - places)) continue
    picked.push(q)
    places += parts
    if (parts > 1) hasStory = true
  }
  return picked
}

/**
 * The Final Catch: a hard story when there is a new one to be had (its parts
 * build up to the wager), otherwise any new hard question, and once every
 * hard question has been shown, the least shown and then the longest ago.
 */
function pickFinalCatch(pool: readonly Dealable[], random: () => number, seen: Seen): Dealable | undefined {
  const fresh = pool.filter((q) => seen.shown(q) === 0)
  const stories = fresh.filter((q) => partsOf(q) > 1)
  if (stories.length > 0) return shuffle(stories, random)[0]
  if (fresh.length > 0) return shuffle(fresh, random)[0]
  return [...pool].sort(seen.staleFirst)[0]
}

/**
 * Whether a question can be the Final Catch: hard (as the spec asks), and with
 * one clear right answer, so the wager is simply won or lost (rank-it, with
 * its partial credit, is left out). For a story, the wager rides on its last part.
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
 * on a hard one), and a story's last part whenever a hard story is to be had.
 * It is picked first, so no round deals it twice. With no hard question to be
 * had, the game has no Final Catch.
 *
 * `played`: this host screen's history of the questions it has shown, the
 * longest ago first (a question shown twice is listed twice; see
 * `loadPlayed`). Questions never shown are dealt first; only when a round
 * runs out of them does it take ones shown before, the least shown and then
 * the longest ago first. So nobody sees a repeat until every question these
 * settings allow has come up.
 */
export function dealGame(bank: readonly Dealable[], settings: GameSettings, random: () => number = Math.random, played: readonly string[] = []): Deal {
  const tiers = ROUND_PLANS[settings.rounds]
  const seen = seenFrom(played)
  const finalCatch = pickFinalCatch(
    bank.filter((q) => usable(q, settings) && canBeFinalCatch(q)),
    random,
    seen,
  )
  const finalParts = finalCatch ? partsOf(finalCatch) : 0
  const plan: Tier[] = []
  const rounds: Card[][] = []
  tiers.forEach((tier, i) => {
    const pool = bank.filter((q) => q.difficulty === tier && usable(q, settings) && q.id !== finalCatch?.id)
    // The last round keeps its last places for the Final Catch (and, for a story, the parts before it).
    const last = i === tiers.length - 1
    const count = last ? Math.max(0, settings.perRound - finalParts) : settings.perRound
    const cards = pickFresh(pool, count, random, seen, last && finalParts > 1).flatMap((q) => toCards(q, random))
    if (cards.length === 0) return
    plan.push(tier)
    rounds.push(cards)
  })
  if (finalCatch) {
    const last = rounds.at(-1)
    if (last) last.push(...toCards(finalCatch, random))
    else {
      plan.push(tiers.at(-1) ?? 'hard')
      rounds.push(toCards(finalCatch, random))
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

/**
 * What the question shows. Picture answers (multiple-choice with `pictures`)
 * come in the order the players see them, so each lines up with its button.
 */
export function cardContent(card: Card): QuestionContent {
  const { content } = card.question
  const { pictures } = content
  if (!pictures || !card.order) return content
  return { ...content, pictures: card.order.map((letter) => pictures[OPTION_LETTERS.indexOf(letter)]).filter((p) => p !== undefined) }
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
  if (q.prompt) return q.prompt
  if (q.type === 'multiple-choice' && q.content.question) return q.content.question
  return q.impostor ? 'Which one is the impostor?' : TYPE_INFO[q.type].prompt
}

/** The discussion points to put to the room after this card's reveal (none for a story's earlier parts). */
export function cardDiscuss(card: Card): string[] {
  return card.question.discuss ?? []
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

