/**
 * Each player's numbers for the whole game, worked out from its history
 * (every question played, every answer, every result). They decide the
 * awards at the end (awards.ts), and each phone shows a few of its own.
 *
 * Nothing here is stored: the history is the record, and these numbers are
 * worked out from it whenever they're needed, so they can never disagree.
 *
 * A question the instructor skipped doesn't count for anything. A player who
 * joined late is only counted for the questions they were there for, and
 * has no place in the standings (they play along: see `Player.late`).
 */
import type { QuestionType } from '../questions/schema.ts'
import { type GameState, rankedPlayers } from './gameReducer.ts'
import type { CategoryId } from './rules.ts'

/** How many questions were answered, and how many of those were right. */
export interface Tally {
  answered: number
  correct: number
}

export interface PlayerStats {
  id: string
  score: number
  /** Order of arrival in the room (0 = first). */
  arrival: number
  /** Joined after the start: plays along, without a place in the standings or a named award. */
  late: boolean
  /** Questions this player was in the game for (skipped ones aside). */
  asked: number
  answered: number
  correct: number
  /** Right answers out of those answered (0 with none answered). A rank-it order that's only partly right isn't right. */
  accuracy: number
  /** Average time taken on right answers, in milliseconds; null with none right. */
  avgCorrectMs: number | null
  longestStreak: number
  /** Their place at the end of each round (1 = first); null for a round they weren't there at the end of (or played along). */
  rankAfterRound: (number | null)[]
  /** Their place now; null for someone playing along. */
  rank: number | null
  /** Points from hard questions (the dead wrong answer's loss included, the wager not). */
  hardPoints: number
  byCategory: Partial<Record<CategoryId, Tally>>
  byType: Partial<Record<QuestionType, Tally>>
  /** Questions they were there for but didn't answer in time. */
  timeouts: number
  /** Phish-or-legit: legit messages they called phishing. */
  falseAlarms: number
  /** Phish-or-legit: phishing messages they called legit. */
  misses: number
  /** Phish-or-legit answers, and how many of them said Phishing. */
  verdicts: { answered: number; phishing: number }
  /** "Report it anyway" taps. */
  reports: number
  /** Their Final Catch wager and whether it was won; null when they didn't play one (or it was skipped). */
  wager: { amount: number; won: boolean } | null
}

/**
 * Where everyone stands: players from first to last, by score (ties share a
 * place, and keep their seating order on screen).
 */
export function standings(players: readonly { id: string; score: number }[]): { id: string; score: number; rank: number }[] {
  const sorted = [...players].sort((a, b) => b.score - a.score)
  return sorted.map((p) => ({ id: p.id, score: p.score, rank: sorted.findIndex((q) => q.score === p.score) + 1 }))
}

const tallyUp = (tally: Tally | undefined, correct: boolean): Tally => ({ answered: (tally?.answered ?? 0) + 1, correct: (tally?.correct ?? 0) + (correct ? 1 : 0) })

/** Every current player's numbers, in seating order. */
export function playerStats(state: GameState): PlayerStats[] {
  const cards = new Map(state.rounds.flat().map((c) => [c.question.id, c]))
  const ranks = roundRanks(state)
  const now = new Map(standings(rankedPlayers(state.players)).map((p) => [p.id, p.rank]))

  return state.players.map((player) => {
    const s: PlayerStats = {
      id: player.id,
      score: player.score,
      arrival: player.arrival,
      late: player.late,
      asked: 0,
      answered: 0,
      correct: 0,
      accuracy: 0,
      avgCorrectMs: null,
      longestStreak: 0,
      rankAfterRound: ranks.map((r) => r.get(player.id) ?? null),
      rank: now.get(player.id) ?? null,
      hardPoints: 0,
      byCategory: {},
      byType: {},
      timeouts: 0,
      falseAlarms: 0,
      misses: 0,
      verdicts: { answered: 0, phishing: 0 },
      reports: 0,
      wager: null,
    }
    let correctMs = 0
    for (const played of state.history) {
      const result = played.results[player.id]
      const card = cards.get(played.id)
      if (played.skipped || !result || !card) continue
      const q = card.question
      s.asked += 1
      s.longestStreak = Math.max(s.longestStreak, result.streak)
      if (q.difficulty === 'hard') s.hardPoints += result.points
      const amount = played.wagers[player.id]
      if (amount !== undefined) s.wager = { amount, won: result.correct === true }

      const answer = played.answers[player.id]
      if (!answer) {
        s.timeouts += 1
        continue
      }
      const right = result.correct === true
      s.answered += 1
      if (right) {
        s.correct += 1
        correctMs += Math.max(0, played.limit - answer.left)
      }
      if (answer.report) s.reports += 1
      s.byCategory[q.category] = tallyUp(s.byCategory[q.category], right)
      s.byType[q.type] = tallyUp(s.byType[q.type], right)
      if (q.type === 'phish-or-legit') {
        s.verdicts.answered += 1
        if (answer.choice === 'phishing') s.verdicts.phishing += 1
        if (q.answer === 'legit' && answer.choice === 'phishing') s.falseAlarms += 1
        if (q.answer === 'phishing' && answer.choice === 'legit') s.misses += 1
      }
    }
    s.accuracy = s.answered > 0 ? s.correct / s.answered : 0
    s.avgCorrectMs = s.correct > 0 ? correctMs / s.correct : null
    return s
  })
}

/**
 * Everyone's place at the end of each round played so far (for a round
 * still under way, as it stands). Only the players who were there at the
 * round's last question are placed, and only those there from the start.
 */
function roundRanks(state: GameState): Map<string, number>[] {
  const totals = new Map<string, number>()
  const out: Map<string, number>[] = []
  for (let round = 0; round < state.plan.length; round++) {
    const played = state.history.filter((p) => p.round === round)
    const last = played.at(-1)
    if (!last) break
    for (const p of played) for (const [id, r] of Object.entries(p.results)) totals.set(id, (totals.get(id) ?? 0) + r.points + r.wager)
    const there = rankedPlayers(state.players).filter((p) => p.id in last.results).map((p) => ({ id: p.id, score: totals.get(p.id) ?? 0 }))
    out.push(new Map(standings(there).map((p) => [p.id, p.rank])))
  }
  return out
}

/** Right answers out of those answered, over several question types together. */
export function typeTally(stats: PlayerStats, types: readonly QuestionType[]): Tally {
  return types.reduce<Tally>(
    (sum, type) => ({ answered: sum.answered + (stats.byType[type]?.answered ?? 0), correct: sum.correct + (stats.byType[type]?.correct ?? 0) }),
    { answered: 0, correct: 0 },
  )
}
