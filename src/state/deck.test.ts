import { describe, expect, it } from 'vitest'
import { BANK } from '../questions/bank.ts'
import type { Question } from '../questions/schema.ts'
import { QUESTION_TYPES } from '../questions/schema.ts'
import {
  canBeFinalCatch,
  cardAnswer,
  cardAnswerLabel,
  cardDeadWrong,
  cardOptions,
  cardPrompt,
  dealGame,
  isCardChoice,
  PLAYABLE_TYPES,
  placedRight,
  questionsAvailable,
  toCard,
  writtenLetter,
} from './deck.ts'
import { createInitialState, type GameSettings } from './gameReducer.ts'
import { rankQuestion, sampleQuestion } from './testHelpers.ts'

const defaults = createInitialState().settings
const settings = (change: Partial<GameSettings>): GameSettings => ({ ...defaults, ...change })

/** A tiny bank: `n` questions of each difficulty, in two categories. */
function tinyBank(n: number): Question[] {
  return (['easy', 'medium', 'hard'] as const).flatMap((tier) =>
    Array.from({ length: n }, (_, i) => sampleQuestion(`${tier}${i}`, tier, 'phishing', { category: i % 2 === 0 ? 'email' : 'bec' })),
  )
}

describe('dealing a game', () => {
  it('deals each round from its own difficulty, never the same question twice', () => {
    const { plan, rounds } = dealGame(tinyBank(10), defaults)
    expect(plan).toEqual(['easy', 'medium', 'hard'])
    rounds.forEach((cards, r) => {
      expect(cards).toHaveLength(6)
      expect(cards.every((c) => c.question.difficulty === plan[r])).toBe(true)
    })
    const ids = rounds.flat().map((c) => c.question.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('spreads a round over the categories switched on', () => {
    const { rounds } = dealGame(tinyBank(10), settings({ perRound: 4 }))
    const categories = rounds[0]!.map((c) => c.question.category)
    expect(categories.filter((c) => c === 'email')).toHaveLength(2)
    expect(dealGame(tinyBank(10), settings({ categories: ['bec'] })).rounds.flat().every((c) => c.question.category === 'bec')).toBe(true)
  })

  it('makes short rounds when the bank is short, and leaves out a round it can’t fill at all', () => {
    const bank = tinyBank(3).filter((q) => q.difficulty !== 'medium')
    const { plan, rounds } = dealGame(bank, defaults)
    expect(plan).toEqual(['easy', 'hard'])
    expect(rounds.map((r) => r.length)).toEqual([3, 3])
    expect(dealGame([], defaults).plan).toEqual([])
  })

  it('leaves out unreviewed questions unless the lobby allows them', () => {
    const bank = [{ ...sampleQuestion('G1', 'easy'), reviewed: false }]
    expect(questionsAvailable(bank, defaults).easy).toBe(0)
    expect(questionsAvailable(bank, settings({ unreviewed: true })).easy).toBe(1)
  })

  it('ends on the Final Catch: a hard question, even when the last round isn’t hard', () => {
    const three = dealGame(tinyBank(10), defaults)
    expect(three.finalCatch).toBe(true)
    expect(three.rounds[2]).toHaveLength(6)
    const one = dealGame(tinyBank(10), settings({ rounds: 1 }))
    expect(one.plan).toEqual(['medium'])
    expect(one.rounds[0]!.map((c) => c.question.difficulty)).toEqual(['medium', 'medium', 'medium', 'medium', 'medium', 'hard'])
    const ids = one.rounds.flat().map((c) => c.question.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('never makes rank-it the Final Catch, and with no hard question to be had there is none', () => {
    expect(canBeFinalCatch(rankQuestion('R9', 'hard'))).toBe(false)
    const bank = [...tinyBank(3).filter((q) => q.difficulty === 'easy'), rankQuestion('R9', 'hard')]
    const deal = dealGame(bank, settings({ rounds: 2 }))
    expect(deal.finalCatch).toBe(false)
    expect(deal.rounds.at(-1)!.at(-1)!.question.id).toBe('R9')
  })

  it('Play again deals new questions where the bank has enough', () => {
    const bank = tinyBank(12)
    const first = dealGame(bank, defaults, Math.random)
    const played = new Set(first.rounds.flat().map((c) => c.question.id))
    const again = dealGame(bank, defaults, Math.random, played)
    expect(again.rounds.flat().filter((c) => played.has(c.question.id))).toEqual([])
    // With only 9 of each, the second game has to repeat some.
    const small = tinyBank(9)
    const before = new Set(dealGame(small, defaults).rounds.flat().map((c) => c.question.id))
    const next = dealGame(small, defaults, Math.random, before).rounds.flat()
    expect(next).toHaveLength(18)
    expect(next.filter((c) => !before.has(c.question.id)).length).toBe(9)
  })

  it('deals every question type', () => {
    const bank = [sampleQuestion('X1', 'easy', 'phishing', { type: 'multiple-choice', options: ['w', 'x', 'y', 'z'], answer: 'b' })]
    expect(PLAYABLE_TYPES).toEqual(QUESTION_TYPES)
    expect(questionsAvailable(bank, defaults).easy).toBe(1)
  })
})

describe('cards', () => {
  it('phish-or-legit keeps its two buttons in place', () => {
    const card = toCard(sampleQuestion('P', 'easy', 'legit'), Math.random)
    expect(cardOptions(card)).toEqual([
      { id: 'phishing', label: 'Phishing' },
      { id: 'legit', label: 'Legit' },
    ])
    expect(cardAnswer(card)).toBe('legit')
    expect(cardAnswerLabel(card)).toBe('Legit')
  })

  it('shuffles four options and letters them by where they appear', () => {
    const q = sampleQuestion('M', 'easy', 'phishing', { type: 'multiple-choice', options: ['Wrong 1', 'Right', 'Wrong 2', 'Wrong 3'], answer: 'b' })
    const card = { ...toCard(q, Math.random), order: ['c', 'a', 'd', 'b'] as ('a' | 'b' | 'c' | 'd')[] }
    expect(cardOptions(card).map((o) => `${o.id}:${o.label}`)).toEqual(['a:Wrong 2', 'b:Wrong 1', 'c:Wrong 3', 'd:Right'])
    expect(cardAnswer(card)).toBe('d')
    expect(cardAnswerLabel(card)).toBe('D. Right')
    // Callouts are written against the bank's letters: shown A is written c.
    expect(writtenLetter(card, 'a')).toBe('c')
    expect(isCardChoice(card, 'd')).toBe(true)
    expect(isCardChoice(card, 'e')).toBe(false)
  })

  it('a multiple-choice question is its own prompt, unless it has one', () => {
    const q = sampleQuestion('M', 'easy', 'phishing', { type: 'multiple-choice', content: { question: 'What now?' }, options: ['w', 'x', 'y', 'z'], answer: 'b' })
    expect(cardPrompt(toCard(q, Math.random))).toBe('What now?')
    expect(cardPrompt(toCard({ ...q, prompt: 'Pick one' }, Math.random))).toBe('Pick one')
  })

  it('shows which-url addresses normally, though the bank writes them defanged', () => {
    const q = sampleQuestion('U', 'easy', 'phishing', {
      type: 'which-url',
      content: {},
      options: ['login[.]microsoftonline[.]com', 'hxxps://login-microsoftonline[.]com', 'a[.]example', 'b[.]example'],
      answer: 'a',
    })
    const labels = cardOptions({ question: q, order: ['a', 'b', 'c', 'd'] }).map((o) => o.label)
    expect(labels).toEqual(['login.microsoftonline.com', 'https://login-microsoftonline.com', 'a.example', 'b.example'])
  })

  it('rank-it: an answer is every button once, and partial credit counts items in their right place', () => {
    const card = { question: rankQuestion('R'), order: ['a', 'b', 'c', 'd'] as ('a' | 'b' | 'c' | 'd')[] }
    expect(cardAnswer(card)).toEqual(['c', 'a', 'd', 'b'])
    expect(cardAnswerLabel(card)).toBe('C. y → A. w → D. z → B. x')
    expect(isCardChoice(card, 'cadb')).toBe(true)
    expect(isCardChoice(card, 'cada')).toBe(false)
    expect(isCardChoice(card, 'cad')).toBe(false)
    expect(isCardChoice(card, 'c')).toBe(false)
    expect(placedRight(card, 'cadb')).toBe(4)
    expect(placedRight(card, 'cabd')).toBe(2)
    expect(placedRight(card, 'dbca')).toBe(0)
    // Shuffled: shown A is written d, and so on; the right order follows the letters on screen.
    const shuffled = { ...card, order: ['d', 'c', 'b', 'a'] as ('a' | 'b' | 'c' | 'd')[] }
    expect(cardAnswer(shuffled)).toEqual(['b', 'd', 'a', 'c'])
    expect(placedRight(card, 'x')).toBe(0)
    expect(placedRight(toCard(sampleQuestion('P'), Math.random), 'phishing')).toBeNull()
  })
})

describe('the real bank', () => {
  it('can deal a full game with the default settings', () => {
    const { plan, rounds, finalCatch } = dealGame(BANK, defaults)
    expect(plan).toEqual(['easy', 'medium', 'hard'])
    expect(rounds.map((r) => r.length)).toEqual([6, 6, 6])
    expect(finalCatch).toBe(true)
    expect(canBeFinalCatch(rounds[2]!.at(-1)!.question)).toBe(true)
  })

  it('has every type in it, and each card reads sensibly', () => {
    expect(new Set(BANK.map((q) => q.type))).toEqual(new Set(QUESTION_TYPES))
    for (const q of BANK) {
      const card = toCard(q, Math.random)
      const answer = cardAnswer(card)
      expect(cardOptions(card).length, q.id).toBe(q.type === 'phish-or-legit' ? 2 : q.type === 'rank-it' ? 4 : 5)
      // A dead wrong option on every five-option card, never the right answer; none on the others.
      const dead = cardDeadWrong(card)
      if (q.type === 'phish-or-legit' || q.type === 'rank-it') expect(dead, q.id).toBeNull()
      else {
        expect(dead, q.id).not.toBeNull()
        expect(dead, q.id).not.toBe(answer)
        expect(writtenLetter(card, dead ?? ''), q.id).toBe(q.deadWrong)
      }
      expect(isCardChoice(card, Array.isArray(answer) ? answer.join('') : answer), q.id).toBe(true)
      expect(cardPrompt(card).length, q.id).toBeGreaterThan(0)
    }
  })
})
