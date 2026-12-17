import { describe, expect, it } from 'vitest'
import { BANK } from '../questions/bank.ts'
import type { Question } from '../questions/schema.ts'
import { cardAnswer, cardAnswerLabel, cardOptions, dealGame, PLAYABLE_TYPES, questionsAvailable, toCard } from './deck.ts'
import { createInitialState, type GameSettings } from './gameReducer.ts'
import { sampleQuestion } from './testHelpers.ts'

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

  it('deals only the question types the game can play so far', () => {
    const bank = [sampleQuestion('X1', 'easy', 'phishing', { type: 'multiple-choice', options: ['w', 'x', 'y', 'z'], answer: 'b' })]
    expect(PLAYABLE_TYPES).not.toContain('multiple-choice')
    expect(questionsAvailable(bank, defaults).easy).toBe(0)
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
  })
})

describe('the real bank', () => {
  it('can deal a full game with the default settings', () => {
    const { plan, rounds } = dealGame(BANK, defaults)
    expect(plan.length).toBeGreaterThan(0)
    expect(rounds.flat().length).toBeGreaterThan(0)
  })
})
