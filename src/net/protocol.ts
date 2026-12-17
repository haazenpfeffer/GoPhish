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
import type { GameState } from '../state/gameReducer.ts'
import { currentRound } from '../state/gameReducer.ts'
import type { Phase, Tier } from '../state/rules.ts'
import { isFishId } from '../utils/avatars.ts'
import { cleanText, MAX_NAME_LENGTH } from '../utils/names.ts'

export const PROTOCOL_VERSION = 1

// ---- phone -> host screen ---------------------------------------------------------

/** The phone messages, as the spec names them: join, answer, rankOrder, wager (and bye, for Leave). */
export type GuestMessage =
  /** First message on every connection: who this phone is. */
  | { v: typeof PROTOCOL_VERSION; t: 'join'; token: string; name: string; fish: string }
  /** This phone is leaving the room on purpose. */
  | { v: typeof PROTOCOL_VERSION; t: 'bye' }

// ---- host screen -> phone ---------------------------------------------------------

export type RefusalReason = 'full' | 'started' | 'removed' | 'name-taken' | 'name-blocked'

export type HostMessage =
  | { v: typeof PROTOCOL_VERSION; t: 'state'; state: PhoneState }
  /** `suggest`: a free name to offer instead, when the name was taken. */
  | { v: typeof PROTOCOL_VERSION; t: 'refused'; reason: RefusalReason; suggest?: string }

/**
 * A snapshot sent again `elapsed` ms after it was made (to a phone that
 * reconnected): its answer time is counted down by that much, so the phone
 * doesn't show more time than the host screen has left.
 */
export function agedMessage(message: HostMessage, elapsed: number): HostMessage {
  if (message.t !== 'state' || message.state.msLeft === null || message.state.paused) return message
  return { ...message, state: { ...message.state, msLeft: Math.max(0, message.state.msLeft - Math.max(0, elapsed)) } }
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
  /** In the lobby, everyone in the room; during a game, the players. */
  players: PhonePlayer[]
  round: { number: number; total: number; tier: Tier; name: string } | null
  /** Answer time left when this snapshot was sent (milliseconds), while a timer runs. */
  msLeft: number | null
  paused: boolean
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
    case 'bye':
      return { v: PROTOCOL_VERSION, t: 'bye' }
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
  return {
    room: input.room,
    gameId: game.gameId,
    phase: game.phase,
    you: { id: entry?.id ?? '', name: entry?.name ?? '', fish: entry?.fish ?? '' },
    playing: !inLobby && game.players.some((p) => p.id === entry?.id),
    players: inLobby
      ? roster.map((p) => ({ id: p.id, name: p.name, fish: p.fish, score: 0, online: p.online }))
      : game.players.map((p) => ({ id: p.id, name: p.name, fish: p.fish, score: p.score, online: online.has(p.id) })),
    round: round && { number: round.number, total: round.total, tier: round.tier, name: round.name },
    msLeft: null,
    paused: false,
  }
}
