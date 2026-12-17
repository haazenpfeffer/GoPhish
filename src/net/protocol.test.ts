import { describe, expect, it } from 'vitest'
import { createInitialState, gameReducer } from '../state/gameReducer.ts'
import { codeInPath, isPlayPath, joinAddress } from '../utils/joinAddress.ts'
import { buildPhoneState, parseGuestMessage, PROTOCOL_VERSION, type RosterEntry } from './protocol.ts'

const token = 'abcdefghijkl'

describe('messages from phones', () => {
  it('accepts a well-formed join, trimming the name to 16 characters', () => {
    const message = parseGuestMessage(JSON.stringify({ v: PROTOCOL_VERSION, t: 'join', token, name: '  A very long name indeed  ', fish: 'koi' }))
    expect(message).toEqual({ v: PROTOCOL_VERSION, t: 'join', token, name: 'A very long name', fish: 'koi' })
  })

  it('drops anything malformed or from another protocol version', () => {
    expect(parseGuestMessage('{not json')).toBeNull()
    expect(parseGuestMessage({ t: 'join', token, name: 'Ana', fish: 'koi' })).toBeNull() // no version
    expect(parseGuestMessage({ v: 2, t: 'join', token, name: 'Ana', fish: 'koi' })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'join', token: 'short', name: 'Ana', fish: 'koi' })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'join', token, name: '   ', fish: 'koi' })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'join', token, name: 'Ana', fish: 'shark' })).toBeNull()
    expect(parseGuestMessage({ v: PROTOCOL_VERSION, t: 'start' })).toBeNull() // phones can't run the game
    expect(parseGuestMessage('x'.repeat(5000))).toBeNull()
  })
})

describe('what each phone is sent', () => {
  const roster: RosterEntry[] = [
    { token: 'token-ana-123', id: 'a', name: 'Ana', fish: 'koi', online: true, relayed: false },
    { token: 'token-ben-123', id: 'b', name: 'Ben', fish: 'eel', online: false, relayed: false },
  ]

  it('in the lobby: who they are and everyone listed, and never anyone’s private token', () => {
    const state = buildPhoneState({ game: createInitialState(), room: 'BCDF', roster, token: 'token-ana-123', now: 0 })
    expect(state.you).toEqual({ id: 'a', name: 'Ana', fish: 'koi' })
    expect(state.playing).toBe(false)
    expect(state.players.map((p) => [p.name, p.online])).toEqual([
      ['Ana', true],
      ['Ben', false],
    ])
    expect(JSON.stringify(state)).not.toContain('token-')
  })

  it('during a game: the round, and whether this phone is playing', () => {
    const game = gameReducer(createInitialState(), { type: 'START', players: [{ id: 'a', name: 'Ana', fish: 'koi' }], gameId: 'g' })
    const ana = buildPhoneState({ game, room: 'BCDF', roster, token: 'token-ana-123', now: 0 })
    expect(ana).toMatchObject({ phase: 'intro', playing: true, round: { number: 1, total: 3, name: 'Shallow Water' } })
    const ben = buildPhoneState({ game, room: 'BCDF', roster, token: 'token-ben-123', now: 0 })
    expect(ben.playing).toBe(false)
  })
})

describe('addresses', () => {
  it('sends phones to /play, the room code in the QR code’s link', () => {
    const site = { origin: 'https://gonephishin.netlify.app', host: 'gonephishin.netlify.app', hostname: 'gonephishin.netlify.app' }
    expect(joinAddress(site, 'BCDF')).toEqual({ url: 'https://gonephishin.netlify.app/play/BCDF', typed: 'gonephishin.netlify.app/play', isLoopback: false })
    expect(joinAddress({ origin: 'http://localhost:5173', host: 'localhost:5173', hostname: 'localhost' }, null).isLoopback).toBe(true)
  })

  it('tells the phone pages from the host screen', () => {
    expect(isPlayPath('/play')).toBe(true)
    expect(isPlayPath('/play/BCDF')).toBe(true)
    expect(isPlayPath('/')).toBe(false)
    expect(isPlayPath('/host')).toBe(false)
    expect(isPlayPath('/playground')).toBe(false)
    expect(codeInPath('/play/bcdf')).toBe('BCDF')
    expect(codeInPath('/play')).toBeNull()
  })
})
