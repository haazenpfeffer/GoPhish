/**
 * Every scoring number in one place, so they can be tuned without touching
 * the game's logic (SPEC.md, "Scoring"). Change a number here and the whole
 * game follows: the reveal, the leaderboard and the phones.
 */
import type { Tier } from './rules.ts'

export const SCORING = {
  /** Points for a correct answer, before the difficulty multiplier. */
  base: 1000,
  /** Harder questions are worth more. */
  multiplier: { easy: 1, medium: 1.5, hard: 2 } satisfies Record<Tier, number>,
  /** The most a correct answer earns for speed: all of it with the full timer left, none at the buzzer (straight line in between). */
  speedBonus: 500,
  /**
   * Streak bonus: +100 for each correct answer in a row before this one (the
   * second in a row earns +100, the third +200…), up to +500. A wrong or
   * missing answer resets the streak; a skipped question doesn't count either way.
   */
  streakStep: 100,
  streakCap: 500,
  /**
   * The dead wrong option costs this share of the question's value: −500 on
   * an easy question, −750 on a medium one, −1000 on a hard one. A score can
   * go below zero.
   */
  deadWrongShare: 0.5,
  /** rank-it: this share of the question's value for each item in the right place, when the order isn't all right. */
  rankItPerPosition: 0.25,
  /** Final Catch: the most a player can wager, as a share of their points (milestone 4). */
  wagerMax: 0.5,
} as const

/** What a correct answer to a question of this tier is worth, before speed and streak. */
export function questionValue(tier: Tier): number {
  return Math.round(SCORING.base * SCORING.multiplier[tier])
}

/** The streak bonus for a correct answer that makes a streak of `streak` (this answer included). */
export function streakBonus(streak: number): number {
  return Math.min(SCORING.streakCap, SCORING.streakStep * Math.max(0, streak - 1))
}

/**
 * Points for one correct answer: the question's value, plus up to 500 for
 * speed (`left` of `limit` milliseconds were still on the clock), plus the
 * streak bonus. Wrong or missing answers score 0 (the dead wrong option
 * loses points: `deadWrongPenalty`) and never call this.
 */
export function pointsFor(input: { tier: Tier; left: number; limit: number; streak: number }): number {
  const share = input.limit > 0 ? Math.min(1, Math.max(0, input.left / input.limit)) : 0
  return questionValue(input.tier) + Math.round(SCORING.speedBonus * share) + streakBonus(input.streak)
}

/**
 * rank-it partial credit: a share of the question's value for each item in
 * its right place (no speed or streak bonus). An order that's all right scores
 * like any correct answer instead (`pointsFor`).
 */
export function partialPoints(tier: Tier, placed: number): number {
  return Math.round(questionValue(tier) * SCORING.rankItPerPosition * Math.max(0, placed))
}

/** What picking the dead wrong option scores: a loss of part of the question's value (a negative number). */
export function deadWrongPenalty(tier: Tier): number {
  return -Math.round(questionValue(tier) * SCORING.deadWrongShare)
}
