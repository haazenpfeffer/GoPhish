/**
 * The host remote: the instructor's own phone, paired with the host screen by
 * a QR code only the host screen shows (and only while the instructor has it
 * open), used to run the game from anywhere in the room.
 *
 * How pairing stays the instructor's alone:
 *   - The QR code carries a one-time key, made fresh each time the instructor
 *     opens the Host remote window, and accepted only while that window is
 *     open. The window closes by itself as soon as a phone pairs, so a photo
 *     of the code taken from the back of the room is no use afterwards.
 *   - The key travels in the address's "#" part, which browsers never send to
 *     a web server, and the remote page wipes it from the address bar at once.
 *   - The paired phone makes its own random token and keeps it. The host
 *     screen remembers that one token (with the room), so the remote
 *     reconnects by itself after a dropped line or a reload. One remote at a
 *     time: pairing another phone signs the first one out.
 *
 * The remote only asks: the host screen checks every request against the game
 * as it is right now, exactly as it does for the instructor's own keys.
 *
 * This file must not import the question bank: the remote's download includes it.
 */
import { cardAnswerLabel, cardPrompt } from '../state/deck.ts'
import { ceremonySteps } from '../state/awards.ts'
import type { GameState } from '../state/gameReducer.ts'
import { currentCard, currentRound, isFinalCatch, isLastRound, lastPlayed, onFinalCatch, rankedPlayers, talkComesNext, talkingPoints, timeLeft } from '../state/gameReducer.ts'
import type { Phase } from '../state/rules.ts'
import type { RosterEntry } from './protocol.ts'

/** What the remote can ask the host screen to do. */
export const CONTROL_ACTIONS = [
  /** The big button: whatever Space does on the host screen right now. Sent with the step it was meant for. */
  'next',
  'pause',
  'resume',
  /** Skip the question on screen. Sent with the step it was meant for. */
  'skip',
  'discuss-on',
  'discuss-off',
  'sound-on',
  'sound-off',
  /** End the game under way: everyone back to the lobby. */
  'end',
  /** After the awards. */
  'play-again',
  'new-game',
  /** Take someone out of the room (sent with their public id). */
  'remove',
] as const
export type ControlAction = (typeof CONTROL_ACTIONS)[number]

export function isControlAction(value: unknown): value is ControlAction {
  return (CONTROL_ACTIONS as readonly unknown[]).includes(value)
}

/** One player, as the remote lists them. */
export interface RemotePlayer {
  id: string
  name: string
  fish: string
  online: boolean
  /** Points so far; null in the lobby, and for someone playing along (joined late). */
  score: number | null
}

/** Everything the remote shows. The answer appears only once the host screen shows it too. */
export interface RemoteState {
  room: string
  /**
   * Changes at every step of the game. "Next" and "Skip" carry the step they
   * were tapped on, and the host screen ignores them on any other: a double
   * tap, or a tap on a screen that has already moved on, never skips ahead.
   */
  step: string
  phase: Phase
  /** What the big button does right now ("Start the game", "Show the answer now"…); null when there is nothing to do. */
  next: string | null
  round: { number: number; total: number; name: string } | null
  /** The question on screen, during the question and its reveal. */
  question: { number: number; count: number; prompt: string; finalCatch: boolean; part: { number: number; of: number } | null } | null
  /** Answer time left when this was sent (milliseconds), while the timer runs or is paused. */
  msLeft: number | null
  paused: boolean
  /** During a question: how many players have answered, out of how many are in the game (as the host screen counts them). */
  answered: number
  of: number
  /** Once time is up: the right answer in words, and how the room did. */
  reveal: { answer: string; right: number; answered: number; why: string } | null
  /** The discussion points, while the room talks it over. Only the host remote ever shows them. */
  discuss: string[] | null
  /** Whether discussion points are switched on. */
  discussOn: boolean
  /** Whether the host screen's sound is off. */
  muted: boolean
  /** In the lobby, everyone in the room; during a game, the players (best first). */
  players: RemotePlayer[]
  /** In the lobby: whether Start would start a game, and if not, why. */
  canStart: boolean
  note: string | null
  /** Before the Final Catch: how many have wagered, of how many wager. */
  wager: { locked: number; of: number } | null
  /** The ceremony is over: the remote offers Play again and New game. */
  awardsDone: boolean
}

/** The step the game is at (see `RemoteState.step`). */
export function remoteStep(game: GameState): string {
  if (game.phase === 'lobby') return 'lobby'
  return [game.gameId, game.phase, game.round, game.index, game.asked, game.shown, game.talk ? 'talk' : ''].join(':')
}

/** What the instructor's "next" does right now, in words, or null when it does nothing. */
export function nextLabel(game: GameState, canStart: boolean): string | null {
  switch (game.phase) {
    case 'lobby':
      return canStart ? 'Start the game' : null
    case 'intro':
      return 'Start the round'
    case 'question':
      return 'Show the answer now'
    case 'reveal': {
      if (talkComesNext(game)) return 'Talk it over'
      const nextIndex = game.index + 1
      if (nextIndex >= (game.rounds[game.round]?.length ?? 0)) return 'Leaderboard'
      return isFinalCatch(game, game.round, nextIndex) ? 'On to the Final Catch' : 'Next question'
    }
    case 'leaderboard':
      return isLastRound(game) ? 'The awards' : 'Next round'
    case 'wager':
      return 'Close the wagers'
    case 'awards': {
      const steps = ceremonySteps(game.awards).length
      if (game.shown === 0) return 'First award'
      if (game.shown > steps) return null
      return game.shown === steps ? 'Everyone’s awards' : 'Next award'
    }
  }
}

/** Build the remote's view of the game. */
export function buildRemoteState(input: {
  game: GameState
  room: string
  roster: readonly RosterEntry[]
  now: number
  muted: boolean
  canStart: boolean
  /** In the lobby, a line under Start (why it is off, or how many questions the game has). */
  note: string | null
}): RemoteState {
  const { game, roster } = input
  const online = new Set(roster.filter((p) => p.online).map((p) => p.id))
  const card = currentCard(game)
  const round = currentRound(game)
  const played = lastPlayed(game)
  const inLobby = game.phase === 'lobby'
  const ranked = rankedPlayers(game.players)
  return {
    room: input.room,
    step: remoteStep(game),
    phase: game.phase,
    next: nextLabel(game, input.canStart),
    round: round && { number: round.number, total: round.total, name: round.name },
    question: card && {
      number: game.index + 1,
      count: game.rounds[game.round]?.length ?? 0,
      prompt: cardPrompt(card),
      finalCatch: onFinalCatch(game),
      part: card.part ?? null,
    },
    msLeft: timeLeft(game, input.now),
    paused: game.phase === 'question' && game.pausedLeft !== null,
    answered: game.phase === 'question' ? Object.keys(game.answers).length : 0,
    of: game.players.length,
    // The answer leaves the host screen only once the room can see it too.
    reveal:
      card && played
        ? {
            answer: cardAnswerLabel(card),
            right: Object.values(played.results).filter((r) => r.correct === true).length,
            answered: Object.keys(played.answers).length,
            why: card.question.why,
          }
        : null,
    discuss: talkingPoints(game),
    discussOn: game.settings.discuss,
    muted: input.muted,
    players: inLobby
      ? roster.map((p) => ({ id: p.id, name: p.name, fish: p.fish, online: p.online, score: null }))
      : [...ranked]
          .sort((a, b) => b.score - a.score)
          .concat(game.players.filter((p) => p.late))
          .map((p) => ({ id: p.id, name: p.name, fish: p.fish, online: online.has(p.id), score: p.late ? null : p.score })),
    canStart: input.canStart,
    note: inLobby ? input.note : null,
    wager: game.phase === 'wager' ? { locked: Object.keys(game.wagers).length, of: ranked.length } : null,
    awardsDone: game.phase === 'awards' && game.shown > ceremonySteps(game.awards).length,
  }
}

/**
 * Whether two secrets match, taking the same time whatever they hold (so how
 * long a wrong guess takes says nothing about how close it was).
 */
export function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
