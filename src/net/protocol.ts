/**
 * The messages phones and the host screen send each other.
 *
 * The host screen is in charge: it holds the one true game state and runs the
 * reducer. A phone only *asks* ("here is my answer"); the host screen checks
 * each request and, if it is allowed right now, turns it into ordinary reducer
 * actions. After every change the host screen sends each phone a fresh
 * snapshot (`buildPhoneState`) of only what that phone may see. The answer key,
 * the tells and the why stay on the host screen until the reveal.
 *
 * Every message carries `v` (PROTOCOL_VERSION). A phone running an older or
 * newer copy of the site that speaks a different version is simply ignored,
 * as is anything malformed (`parseGuestMessage`).
 *
 * This file must not import the question bank: the phone's download includes it.
 */
import { OPTION_COUNT, OPTION_LETTERS, type QuestionContent, type QuestionType } from '../questions/schema.ts'
import { type CardOption, cardAnswer, cardContent, cardAnswerLabel, cardOptions, cardPrompt, placedRight } from '../state/deck.ts'
import { awardShown, ceremonySteps } from '../state/awards.ts'
import type { GameState } from '../state/gameReducer.ts'
import { currentCard, currentRound, isLastRound, lastPlayed, onFinalCatch, rankedPlayers, roundPoints, standings, timeLeft } from '../state/gameReducer.ts'
import type { Phase, Tier } from '../state/rules.ts'
import { maxWager } from '../state/scoring.ts'
import { playerStats } from '../state/stats.ts'
import { isFishId } from '../utils/avatars.ts'
import { cleanText, MAX_NAME_LENGTH } from '../utils/names.ts'
import { type ControlAction, isControlAction, type RemoteState } from './remote.ts'

export const PROTOCOL_VERSION = 1

// ---- phone -> host screen ---------------------------------------------------------

/**
 * The phone messages, as the spec names them: join, answer, rankOrder, wager
 * (and bye, for Leave). The host remote (remote.ts) says hello with "remote"
 * instead of "join", then sends "control" requests (and "bye" to sign out).
 */
export type GuestMessage =
  /** First message on every connection: who this phone is. */
  | { v: typeof PROTOCOL_VERSION; t: 'join'; token: string; name: string; fish: string }
  /** This phone's answer to question number `n` (the button's id), and whether "Report it anyway" was on. */
  | { v: typeof PROTOCOL_VERSION; t: 'answer'; n: number; choice: string; report: boolean }
  /** For rank-it: this phone's order for question number `n`, every button's id once, first to last. */
  | { v: typeof PROTOCOL_VERSION; t: 'rankOrder'; n: number; order: string[] }
  /** This phone's Final Catch wager, in points (the host screen keeps the first, and never more than allowed). */
  | { v: typeof PROTOCOL_VERSION; t: 'wager'; amount: number }
  /** This phone is leaving the room on purpose (or, from the host remote: stop being the remote). */
  | { v: typeof PROTOCOL_VERSION; t: 'bye' }
  /**
   * First message from the host remote: its own token, and the one-time key
   * from the QR code (empty when it is only reconnecting).
   */
  | { v: typeof PROTOCOL_VERSION; t: 'remote'; token: string; key: string }
  /** A request from the host remote. `at`: the step it was tapped on (for next and skip); `id`: who (for remove). */
  | { v: typeof PROTOCOL_VERSION; t: 'control'; action: ControlAction; at?: string; id?: string }

// ---- host screen -> phone ---------------------------------------------------------

/**
 * Why a phone was turned away. `cleared`: the game is over and the instructor
 * started a new one with an empty room. For the host remote: `remote-expired`
 * (its QR code's key is no longer accepted) and `replaced` (another phone
 * paired since).
 */
export type RefusalReason = 'full' | 'started' | 'removed' | 'name-taken' | 'name-blocked' | 'cleared' | 'remote-expired' | 'replaced'

export type HostMessage =
  | { v: typeof PROTOCOL_VERSION; t: 'state'; state: PhoneState }
  /** `suggest`: a free name to offer instead, when the name was taken. */
  | { v: typeof PROTOCOL_VERSION; t: 'refused'; reason: RefusalReason; suggest?: string }
  /** To the host remote only: what it shows (remote.ts). */
  | { v: typeof PROTOCOL_VERSION; t: 'remote'; state: RemoteState }

/**
 * A snapshot sent again `elapsed` ms after it was made (to a phone, or the
 * host remote, that reconnected): its answer time is counted down by that
 * much, so it doesn't show more time than the host screen has left.
 */
export function agedMessage(message: HostMessage, elapsed: number): HostMessage {
  if (message.t === 'refused' || message.state.msLeft === null || message.state.paused) return message
  const msLeft = Math.max(0, message.state.msLeft - Math.max(0, elapsed))
  // A phone's snapshot or the host remote's: both carry the time left the same way.
  if (message.t === 'state') return { ...message, state: { ...message.state, msLeft } }
  return { ...message, state: { ...message.state, msLeft } }
}

/** One player as every phone sees them. */
export interface PhonePlayer {
  id: string
  name: string
  fish: string
  score: number
  online: boolean
}

/** Everything one phone needs to draw its screen. Contains nothing secret. */
export interface PhoneState {
  room: string
  /** The game in progress ('' in the lobby). */
  gameId: string
  phase: Phase
  /** This phone, as the room knows it (its fish may differ from the one it asked for, if that one was taken). */
  you: { id: string; name: string; fish: string }
  /** Whether this phone plays in the current game (false in the lobby). */
  playing: boolean
  /**
   * This phone joined after the game started: it plays along (answers, and
   * sees the answers), but has no score, no place on the leaderboard and no
   * wager this game.
   */
  late: boolean
  /** In the lobby, everyone in the room; during a game, the players. */
  players: PhonePlayer[]
  round: { number: number; total: number; tier: Tier; name: string } | null
  /** Answer time left when this snapshot was sent (milliseconds), while a timer runs. */
  msLeft: number | null
  paused: boolean
  /** The question on screen, during the question and its reveal. Never says which answer is right. */
  question: PhoneQuestion | null
  /** How many players have answered the question on screen. */
  answered: number
  /** This phone's own answer to the question on screen, once it has one. */
  mine: { choice: string; report: boolean } | null
  /** Once time is up: the right answer, the why, and how this phone did. */
  reveal: PhoneReveal | null
  /** After a reveal, while the room talks it over. The points themselves are only for the host remote. */
  talking: boolean
  /** On the leaderboard: this phone's place. */
  standing: PhoneStanding | null
  /** Before and during the Final Catch: this phone's wager. */
  wager: PhoneWager | null
  /** During the awards: this phone's award (once the big screen has shown it), place and numbers. */
  ending: PhoneEnding | null
}

export interface PhoneWager {
  /** This phone's points. */
  score: number
  /** The most it may wager (half its points, or the consolation amount if that's more). */
  max: number
  /** Its wager once locked in, null until then. */
  mine: number | null
  /** How many players have wagered so far, out of how many wager (everyone but those playing along). */
  locked: number
  of: number
}

export interface PhoneEnding {
  /** This phone's award, once the big screen has shown it. */
  award: { title: string; description: string } | null
  /** The ceremony is over: every award has been shown. */
  done: boolean
  /** Final place and points: null for someone who played along (joined late). */
  rank: number | null
  of: number
  score: number | null
  /** A few of this player's numbers for the whole game. */
  stats: { asked: number; answered: number; correct: number; longestStreak: number; avgSeconds: number | null }
}

/**
 * The question on screen, as a phone needs it: the one-line question and the
 * buttons, plus what the host screen shows (the email, the pop-up, the
 * story…), for the phone's "Look closer" view. None of it says which answer
 * is right: the tells and the why stay on the host screen until the reveal.
 */
export interface PhoneQuestion {
  /** Counts every question of the game (from 1); sent back with the answer. */
  n: number
  /** Which question of this round (from 1), and how many the round has. */
  number: number
  count: number
  type: QuestionType
  prompt: string
  options: CardOption[]
  /** The full answer time, in seconds. */
  seconds: number
  /** What the host screen shows, to read up close on the phone. */
  content: QuestionContent
  /** This is the Final Catch, the question everyone wagered on. */
  finalCatch: boolean
  /** A part of a story (a scenario told in stages): which part, of how many. Null otherwise. */
  part: { number: number; of: number } | null
}

export interface PhoneReveal {
  /** The right button's id. */
  answer: string
  /** The right answer in words. */
  answerLabel: string
  /** Whether this phone was right; null when it didn't answer. */
  correct: boolean | null
  /** Below zero when this phone picked the dead wrong option: the phone shows only the loss. */
  points: number
  /** Correct answers in a row, now. */
  streak: number
  /** For rank-it: how many of this phone's items were in their right place (null for other types, or no answer). */
  placed: number | null
  /** What this phone answered (a button's id, or for rank-it its order), null when it didn't. */
  yours: string | null
  why: string
  /** On the Final Catch: what this phone's wager won (above zero) or lost (below); null on other questions, or with no wager. */
  wager: number | null
}

export interface PhoneStanding {
  rank: number
  /** How many players there are. */
  of: number
  score: number
  /** Points earned this round. */
  gained: number
  /** The player just above, and how many points behind them this phone is (null in first place). */
  above: { name: string; gap: number } | null
  /** This is the end of the game. */
  final: boolean
}

/** One person who joined by phone, as the host screen remembers them. */
export interface RosterEntry {
  /** A private id the phone keeps, so it is recognized when it reconnects. Never sent to other phones. */
  token: string
  /** A public id, safe to show to other phones. */
  id: string
  name: string
  fish: string
  online: boolean
  /** Connected through the site relay instead of directly. */
  relayed: boolean
}

/**
 * Read a message that arrived from a phone. Anything malformed (or from a
 * different version of the protocol) comes back as null and is ignored, so a
 * broken or mischievous phone cannot upset the game.
 */
export function parseGuestMessage(raw: unknown): GuestMessage | null {
  let data: unknown = raw
  if (typeof raw === 'string') {
    if (raw.length > 2000) return null
    try {
      data = JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (typeof data !== 'object' || data === null) return null
  const m = data as Record<string, unknown>
  if (m.v !== PROTOCOL_VERSION) return null

  switch (m.t) {
    case 'join': {
      const name = cleanText(m.name, MAX_NAME_LENGTH)
      if (typeof m.token !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(m.token)) return null
      if (!name || !isFishId(m.fish)) return null
      return { v: PROTOCOL_VERSION, t: 'join', token: m.token, name, fish: m.fish }
    }
    case 'answer': {
      if (!Number.isInteger(m.n) || (m.n as number) < 1) return null
      if (typeof m.choice !== 'string' || !/^[a-z-]{1,16}$/.test(m.choice)) return null
      return { v: PROTOCOL_VERSION, t: 'answer', n: m.n as number, choice: m.choice, report: m.report === true }
    }
    case 'rankOrder': {
      if (!Number.isInteger(m.n) || (m.n as number) < 1) return null
      const order = m.order
      // Rank-it's four items, each once.
      const letters = OPTION_LETTERS.slice(0, OPTION_COUNT.order) as readonly unknown[]
      if (!Array.isArray(order) || order.length !== letters.length || new Set(order).size !== order.length || !order.every((id) => letters.includes(id))) return null
      return { v: PROTOCOL_VERSION, t: 'rankOrder', n: m.n as number, order: order as string[] }
    }
    case 'wager': {
      if (!Number.isInteger(m.amount) || (m.amount as number) < 0 || (m.amount as number) > 100_000_000) return null
      return { v: PROTOCOL_VERSION, t: 'wager', amount: m.amount as number }
    }
    case 'bye':
      return { v: PROTOCOL_VERSION, t: 'bye' }
    case 'remote': {
      if (typeof m.token !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(m.token)) return null
      if (typeof m.key !== 'string' || !/^[A-Za-z0-9_-]{0,64}$/.test(m.key)) return null
      return { v: PROTOCOL_VERSION, t: 'remote', token: m.token, key: m.key }
    }
    case 'control': {
      if (!isControlAction(m.action)) return null
      if (m.at !== undefined && (typeof m.at !== 'string' || m.at.length > 120)) return null
      if (m.id !== undefined && (typeof m.id !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(m.id))) return null
      return {
        v: PROTOCOL_VERSION,
        t: 'control',
        action: m.action,
        ...(typeof m.at === 'string' ? { at: m.at } : {}),
        ...(typeof m.id === 'string' ? { id: m.id } : {}),
      }
    }
    default:
      return null
  }
}

/** Build the snapshot for one phone. */
export function buildPhoneState(input: { game: GameState; room: string; roster: readonly RosterEntry[]; token: string; now: number }): PhoneState {
  const { game, roster, token } = input
  const entry = roster.find((p) => p.token === token)
  const online = new Set(roster.filter((p) => p.online).map((p) => p.id))
  const inLobby = game.phase === 'lobby'
  const round = currentRound(game)
  const you = entry?.id ?? ''
  const card = currentCard(game)
  const played = lastPlayed(game)
  const mine = game.answers[you]
  const me = game.players.find((p) => p.id === you)
  const catching = onFinalCatch(game)
  return {
    room: input.room,
    gameId: game.gameId,
    phase: game.phase,
    you: { id: entry?.id ?? '', name: entry?.name ?? '', fish: entry?.fish ?? '' },
    playing: !inLobby && game.players.some((p) => p.id === entry?.id),
    late: !inLobby && me?.late === true,
    players: inLobby
      ? roster.map((p) => ({ id: p.id, name: p.name, fish: p.fish, score: 0, online: p.online }))
      : game.players.map((p) => ({ id: p.id, name: p.name, fish: p.fish, score: p.score, online: online.has(p.id) })),
    round: round && { number: round.number, total: round.total, tier: round.tier, name: round.name },
    msLeft: timeLeft(game, input.now),
    paused: game.phase === 'question' && game.pausedLeft !== null,
    question: card && {
      n: game.asked,
      number: game.index + 1,
      count: game.rounds[game.round]?.length ?? 0,
      type: card.question.type,
      prompt: cardPrompt(card),
      options: cardOptions(card),
      seconds: Math.round(game.limit / 1000),
      // Picture answers in the order of the buttons (it says nothing about which is right).
      content: cardContent(card),
      finalCatch: catching,
      part: card.part ?? null,
    },
    answered: game.phase === 'question' ? Object.keys(game.answers).length : 0,
    mine: card && mine ? { choice: mine.choice, report: mine.report } : null,
    // The answer and the why leave the host screen only once time is up.
    reveal:
      card && played
        ? (() => {
            const result = played.results[you]
            const answer = cardAnswer(card)
            const choice = played.answers[you]?.choice
            return {
              answer: Array.isArray(answer) ? answer.join('') : answer,
              answerLabel: cardAnswerLabel(card),
              correct: result?.correct ?? null,
              points: result?.points ?? 0,
              streak: result?.streak ?? 0,
              placed: choice === undefined ? null : placedRight(card, choice),
              yours: choice ?? null,
              why: card.question.why,
              wager: played.wagers[you] === undefined ? null : (result?.wager ?? 0),
            }
          })()
        : null,
    talking: game.phase === 'reveal' && game.talk,
    standing: game.phase === 'leaderboard' ? standingOf(game, you) : null,
    wager:
      catching && me && !me.late
        ? {
            score: me.score,
            max: maxWager(me.score),
            mine: (game.phase === 'reveal' ? played?.wagers[you] : game.wagers[you]) ?? null,
            locked: Object.keys(game.phase === 'reveal' ? (played?.wagers ?? {}) : game.wagers).length,
            of: rankedPlayers(game.players).length,
          }
        : null,
    ending: game.phase === 'awards' ? endingOf(game, you) : null,
  }
}

/** One player's end of the game: their award once it has been shown, their place and a few numbers. */
function endingOf(game: GameState, id: string): PhoneEnding | null {
  const stats = playerStats(game).find((s) => s.id === id)
  const award = game.awards.find((a) => a.playerId === id)
  if (!stats) return null
  return {
    award: award && awardShown(game.awards, game.shown, id) ? { title: award.title, description: award.description } : null,
    done: game.shown > ceremonySteps(game.awards).length,
    rank: stats.rank,
    of: rankedPlayers(game.players).length,
    score: stats.late ? null : stats.score,
    stats: {
      asked: stats.asked,
      answered: stats.answered,
      correct: stats.correct,
      longestStreak: stats.longestStreak,
      avgSeconds: stats.avgCorrectMs === null ? null : Math.round(stats.avgCorrectMs / 100) / 10,
    },
  }
}

/** Where one player stands, for their phone's leaderboard card. */
function standingOf(game: GameState, id: string): PhoneStanding | null {
  // Only the players there from the start are on the leaderboard; anyone playing along has no place.
  const table = standings(rankedPlayers(game.players))
  const place = table.findIndex((p) => p.id === id)
  const me = table[place]
  if (!me) return null
  // The nearest player with more points (ties share a place, so they aren't "above").
  const ahead = table.slice(0, place).filter((p) => p.score > me.score).at(-1)
  const aheadName = ahead && game.players.find((p) => p.id === ahead.id)?.name
  return {
    rank: me.rank,
    of: table.length,
    score: me.score,
    gained: roundPoints(game, game.round)[id] ?? 0,
    above: ahead && aheadName ? { name: aheadName, gap: ahead.score - me.score } : null,
    final: isLastRound(game),
  }
}
