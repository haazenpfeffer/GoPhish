/**
 * Made-up questions and players for the tests (not part of the game).
 */
import type { Question } from '../questions/schema.ts'
import { type Card, toCard } from './deck.ts'
import { createInitialState, gameReducer, type GameSettings, type GameState, type Newcomer, ROUND_PLANS, type Tier } from './gameReducer.ts'

/** A sound phish-or-legit question. */
export function sampleQuestion(id: string, difficulty: Tier = 'easy', answer: 'phishing' | 'legit' = 'phishing', extra: Partial<Question> = {}): Question {
  return {
    id,
    type: 'phish-or-legit',
    difficulty,
    category: 'email',
    timerSeconds: 30,
    content: {
      email: {
        fromName: 'IT Service Desk',
        fromAddress: 'it-desk@example.com',
        subject: `Test message ${id}`,
        body: ['Please read this.'],
      },
    },
    answer,
    tells: [{ anchor: 'from', text: 'A test tell.' }],
    why: `The why of ${id}.`,
    source: null,
    ...extra,
  }
}

/** A sound rank-it question: written w, x, y, z; the right order is c, a, d, b (y, w, z, x). */
export function rankQuestion(id: string, difficulty: Tier = 'medium'): Question {
  const { tells: _, ...rest } = sampleQuestion(id, difficulty)
  return { ...rest, type: 'rank-it', category: 'mfa', timerSeconds: 45, content: { question: 'Rank these.' }, options: ['w', 'x', 'y', 'z'], answer: ['c', 'a', 'd', 'b'] }
}

/** A sound multiple-choice question: written v, w, x, y, z; the right answer is c (x) and the dead wrong one is e (z). */
export function pickQuestion(id: string, difficulty: Tier = 'medium'): Question {
  const { tells: _, ...rest } = sampleQuestion(id, difficulty)
  return { ...rest, type: 'multiple-choice', timerSeconds: 20, content: { question: 'Pick one.' }, options: ['v', 'w', 'x', 'y', 'z'], answer: 'c', deadWrong: 'e' }
}

/** A sound picture question: multiple-choice with five text-message pictures (from v–z) to pick from. */
export function pictureQuestion(id: string, difficulty: Tier = 'medium'): Question {
  const mc = pickQuestion(id, difficulty)
  const pictures = (mc.options ?? []).map((from) => ({ look: 'text' as const, from, text: `A text from ${from}.` }))
  return { ...mc, content: { question: 'Which text is the scam?', pictures } }
}

/** A sound story: a scenario in `parts` parts (two or three), each written v–z with the right answer c and dead wrong e. */
export function storyQuestion(id: string, difficulty: Tier = 'hard', parts = 3, extra: Partial<Question> = {}): Question {
  const { tells: _, ...rest } = sampleQuestion(id, difficulty)
  const stage = (n: number) => ({ scenario: `Part ${n} of ${id}.`, options: ['v', 'w', 'x', 'y', 'z'], answer: 'c', deadWrong: 'e', why: `The why of part ${n}.` })
  return {
    ...rest,
    type: 'scenario',
    category: 'physical',
    timerSeconds: 40,
    content: { scenario: `Part 1 of ${id}.` },
    options: ['v', 'w', 'x', 'y', 'z'],
    answer: 'c',
    deadWrong: 'e',
    stages: Array.from({ length: parts - 1 }, (_, i) => stage(i + 2)),
    ...extra,
  }
}

/** Dice that always roll the same, so a test's deal never changes. */
export const fixedRandom = () => 0.5

/** A deal with `perRound` cards in every round of the plan; answers alternate phishing, legit. */
export function sampleDeal(settings: GameSettings = createInitialState().settings, perRound = 2): { plan: Tier[]; rounds: Card[][] } {
  const plan = [...ROUND_PLANS[settings.rounds]]
  const rounds = plan.map((tier, r) =>
    Array.from({ length: perRound }, (_, i) => toCard(sampleQuestion(`Q${r}${i}`, tier, i % 2 === 0 ? 'phishing' : 'legit'), fixedRandom)),
  )
  return { plan, rounds }
}

export const newcomer = (i: number): Newcomer => ({ id: `p${i}`, name: `Player ${i}`, fish: 'guppy' })

/** A game just started (on round 1's title card), with `count` players. */
export function startedGame(count = 3, settings?: Partial<GameSettings>, perRound = 2): GameState {
  let state = createInitialState()
  if (settings) state = gameReducer(state, { type: 'CONFIGURE', settings })
  const players = Array.from({ length: count }, (_, i) => newcomer(i))
  return gameReducer(state, { type: 'START', players, gameId: 'g1', deal: sampleDeal(state.settings, perRound) })
}
