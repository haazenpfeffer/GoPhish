import { describe, expect, it } from 'vitest'
import { AWARD_BOOK } from '../state/awardBook.ts'
import { toCard } from '../state/deck.ts'
import { createInitialState, gameReducer, type GameState, type Tier } from '../state/gameReducer.ts'
import { fixedRandom, newcomer, sampleQuestion } from '../state/testHelpers.ts'
import { codeInRemotePath, isPlayPath, isRemotePath, remoteAddress } from '../utils/joinAddress.ts'
import { agedMessage, parseGuestMessage, PROTOCOL_VERSION, type HostMessage, type RosterEntry } from './protocol.ts'
import { buildRemoteState, nextLabel, remoteStep, sameSecret } from './remote.ts'

const token = 'remote-token-1234'
const T0 = 1_000_000
const roster: RosterEntry[] = [
  { token: 'token-p0-1234', id: 'p0', name: 'Ana', fish: 'koi', online: true, relayed: false },
  { token: 'token-p1-1234', id: 'p1', name: 'Ben', fish: 'eel', online: false, relayed: false },
]

/** A one-round game of two questions (the first with discussion points), on its title card. */
function game(): GameState {
  const cards = [toCard(sampleQuestion('R1', 'medium', 'phishing', { discuss: ['Seen one?'] }), fixedRandom), toCard(sampleQuestion('R2', 'medium'), fixedRandom)]
  const state = gameReducer(createInitialState(), { type: 'CONFIGURE', settings: { rounds: 1 } })
  return gameReducer(state, { type: 'START', players: [newcomer(0), newcomer(1)], gameId: 'g1', deal: { plan: ['medium'] as Tier[], rounds: [cards] } })
}

const view = (g: GameState, canStart = true) => buildRemoteState({ game: g, room: 'BCDF', roster, now: T0, muted: false, canStart, note: 'note' })

describe('messages from the host remote', () => {
  it('accepts a hello with a token and the QR code’s key (or none, to reconnect)', () => {
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'remote', token, key: 'k'.repeat(24) })).toEqual({ v: PROTOCOL_VERSION, t: 'remote', token, key: 'k'.repeat(24) })
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'remote', token, key: '' })).not.toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'remote', token: 'short', key: '' })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'remote', token, key: '<script>' })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'remote', token })).toBeNull()
  })

  it('accepts only the requests it knows, with a step or an id where they belong', () => {
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'control', action: 'next', at: 'g1:intro:0:0:0:0:' })).toEqual({
      v: PROTOCOL_VERSION,
      t: 'control',
      action: 'next',
      at: 'g1:intro:0:0:0:0:',
    })
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'control', action: 'remove', id: 'p0' })).toMatchObject({ action: 'remove', id: 'p0' })
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'control', action: 'give-points' })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'control', action: 'remove', id: 'not an id!' })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'control', action: 'next', at: 'x'.repeat(500) })).toBeNull()
  })
})

describe('what the host remote is sent', () => {
  it('in the lobby: everyone in the room, whether Start would work, and never a private token', () => {
    const v = view(createInitialState(), false)
    expect(v).toMatchObject({ phase: 'lobby', next: null, canStart: false, note: 'note', discussOn: true })
    expect(v.players.map((p) => [p.name, p.online, p.score])).toEqual([
      ['Ana', true, null],
      ['Ben', false, null],
    ])
    expect(JSON.stringify(v)).not.toContain('token-')
    expect(view(createInitialState()).next).toBe('Start the game')
  })

  it('keeps the answer back until the room sees it, then gives it with the discussion points', () => {
    let g = gameReducer(game(), { type: 'NEXT', now: T0 })
    let v = view(g)
    expect(v).toMatchObject({ phase: 'question', next: 'Show the answer now', reveal: null, msLeft: 30_000, answered: 0, of: 2 })
    expect(JSON.stringify(v)).not.toContain('The why of R1') // the lesson waits for the reveal
    g = gameReducer(g, { type: 'ANSWER', playerId: 'p0', n: g.asked, choice: 'phishing', report: false, now: T0 + 1000 })
    g = gameReducer(g, { type: 'REVEAL', now: T0 + 2000 })
    v = view(g)
    expect(v).toMatchObject({ phase: 'reveal', next: 'Talk it over', reveal: { answer: 'Phishing', right: 1, answered: 1 }, discuss: null })
    g = gameReducer(g, { type: 'NEXT', now: T0 + 3000 })
    expect(view(g)).toMatchObject({ discuss: ['Seen one?'], next: 'Next question' })
  })

  it('names each step differently, so a tap meant for one step does nothing on the next', () => {
    const steps = new Set<string>()
    let g = game()
    steps.add(remoteStep(g))
    g = gameReducer(g, { type: 'NEXT', now: T0 })
    steps.add(remoteStep(g))
    g = gameReducer(g, { type: 'REVEAL', now: T0 })
    steps.add(remoteStep(g))
    g = gameReducer(g, { type: 'NEXT', now: T0 })
    steps.add(remoteStep(g))
    g = gameReducer(g, { type: 'NEXT', now: T0 })
    steps.add(remoteStep(g))
    expect(steps.size).toBe(5)
  })

  it('labels the big button for each screen', () => {
    let g = game()
    expect(nextLabel(g, true)).toBe('Start the round')
    g = gameReducer(gameReducer(g, { type: 'NEXT', now: T0 }), { type: 'SKIP', now: T0 })
    g = gameReducer(g, { type: 'REVEAL', now: T0 })
    expect(nextLabel(g, true)).toBe('Leaderboard')
    g = gameReducer(g, { type: 'NEXT', now: T0 })
    expect(nextLabel(g, true)).toBe('The awards')
    g = gameReducer(g, { type: 'AWARDS', book: AWARD_BOOK })
    expect(nextLabel(g, true)).toBe('First award')
    expect(view(g).players.map((p) => p.score)).toEqual([0, 0])
  })

  it('counts the time down for a remote that reconnects', () => {
    const g = gameReducer(game(), { type: 'NEXT', now: T0 })
    const message: HostMessage = { v: PROTOCOL_VERSION, t: 'remote', state: view(g) }
    const aged = agedMessage(message, 5000)
    expect(aged.t === 'remote' && aged.state.msLeft).toBe(25_000)
  })
})

describe('the remote’s address and key', () => {
  it('opens /remote with the room code, and keeps the key after the #', () => {
    const url = remoteAddress({ origin: 'https://gonephishin.example' }, 'BCDF', 'key123')
    expect(url).toBe('https://gonephishin.example/remote/BCDF#key123')
    const path = new URL(url).pathname
    expect(isRemotePath(path)).toBe(true)
    expect(isPlayPath(path)).toBe(false)
    expect(codeInRemotePath(path)).toBe('BCDF')
    expect(codeInRemotePath('/remote/BCDFG')).toBeNull()
  })

  it('compares keys whole', () => {
    expect(sameSecret('abcdef', 'abcdef')).toBe(true)
    expect(sameSecret('abcdef', 'abcdeg')).toBe(false)
    expect(sameSecret('abc', 'abcdef')).toBe(false)
    expect(sameSecret('', '')).toBe(false)
  })
})
