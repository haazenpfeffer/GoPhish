import { describe, expect, it } from 'vitest'
import { createInitialState, currentRound, gameReducer, type GameState, MAX_PLAYERS, scaledTimer } from './gameReducer.ts'
import { ROOM_EXPIRY_MS, upgradeSavedGame } from './savedGame.ts'

const newcomer = (i: number) => ({ id: `p${i}`, name: `Player ${i}`, fish: 'guppy' })

function started(count = 3): GameState {
  const players = Array.from({ length: count }, (_, i) => newcomer(i))
  return gameReducer(createInitialState(), { type: 'START', players, gameId: 'g1' })
}

describe('lobby settings', () => {
  it('starts with the spec’s defaults: 3 rounds of 6, 30 seconds, every category, Roast mode on', () => {
    const { settings } = createInitialState()
    expect(settings).toMatchObject({ rounds: 3, perRound: 6, timer: 30, roast: true })
    expect(settings.categories).toHaveLength(8)
  })

  it('changes settings, ignoring values that are not on offer', () => {
    let state = gameReducer(createInitialState(), { type: 'CONFIGURE', settings: { rounds: 2, timer: 45 } })
    expect(state.settings).toMatchObject({ rounds: 2, timer: 45 })
    state = gameReducer(state, { type: 'CONFIGURE', settings: { timer: 37 } })
    expect(state.settings.timer).toBe(30)
  })

  it('keeps at least one category on', () => {
    let state = gameReducer(createInitialState(), { type: 'CONFIGURE', settings: { categories: ['email'] } })
    expect(state.settings.categories).toEqual(['email'])
    const before = state
    state = gameReducer(state, { type: 'CONFIGURE', settings: { categories: [] } })
    expect(state).toBe(before)
  })

  it('locks the settings once the game starts', () => {
    const state = started()
    expect(gameReducer(state, { type: 'CONFIGURE', settings: { rounds: 1 } })).toBe(state)
  })

  it('scales each question’s own timer by the setting, never below 10 seconds', () => {
    expect(scaledTimer(30, 30)).toBe(30)
    expect(scaledTimer(20, 45)).toBe(30)
    expect(scaledTimer(10, 20)).toBe(10)
  })
})

describe('starting a game', () => {
  it('needs at least one player', () => {
    const lobby = createInitialState()
    expect(gameReducer(lobby, { type: 'START', players: [], gameId: 'g' })).toBe(lobby)
  })

  it('opens on round 1’s title card, the rounds climbing from Shallow Water to Deep Sea', () => {
    const state = started()
    expect(state.phase).toBe('intro')
    expect(state.plan).toEqual(['easy', 'medium', 'hard'])
    expect(currentRound(state)).toMatchObject({ number: 1, total: 3, name: 'Shallow Water', label: 'Easy' })
    expect(state.players.map((p) => p.score)).toEqual([0, 0, 0])
  })

  it('plans shorter games', () => {
    const two = gameReducer(gameReducer(createInitialState(), { type: 'CONFIGURE', settings: { rounds: 2 } }), { type: 'START', players: [newcomer(0)], gameId: 'g' })
    expect(two.plan).toEqual(['easy', 'hard'])
    const one = gameReducer(gameReducer(createInitialState(), { type: 'CONFIGURE', settings: { rounds: 1 } }), { type: 'START', players: [newcomer(0)], gameId: 'g' })
    expect(one.plan).toEqual(['medium'])
  })
})

describe('players during a game', () => {
  it('lets a late arrival in at 0 points, last in arrival order', () => {
    const state = gameReducer(started(2), { type: 'ADD_PLAYER', player: newcomer(9) })
    expect(state.players.at(-1)).toMatchObject({ id: 'p9', score: 0, arrival: 2 })
  })

  it('never seats more than 24, or the same player twice', () => {
    let state = started(MAX_PLAYERS)
    expect(gameReducer(state, { type: 'ADD_PLAYER', player: newcomer(99) })).toBe(state)
    state = started(2)
    expect(gameReducer(state, { type: 'ADD_PLAYER', player: newcomer(1) })).toBe(state)
  })

  it('takes a player out, and back to the lobby clears the game but keeps the settings', () => {
    let state = gameReducer(started(3), { type: 'REMOVE_PLAYER', playerId: 'p1' })
    expect(state.players.map((p) => p.id)).toEqual(['p0', 'p2'])
    state = gameReducer(gameReducer(state, { type: 'CONFIGURE', settings: { rounds: 1 } }), { type: 'LOBBY' })
    expect(state).toMatchObject({ phase: 'lobby', players: [], gameId: '' })
  })
})

describe('saved games', () => {
  const now = 1_000_000_000
  it('restores a game in progress after a reload', () => {
    const game = started()
    expect(upgradeSavedGame({ savedAt: now - 1000, game }, now)).toEqual(game)
  })

  it('opens a fresh lobby, keeping the settings, once the room has expired', () => {
    const game = { ...started(), settings: { ...started().settings, timer: 60 } }
    const restored = upgradeSavedGame({ savedAt: now - ROOM_EXPIRY_MS - 1, game }, now)
    expect(restored).toMatchObject({ phase: 'lobby', players: [] })
    expect(restored?.settings.timer).toBe(60)
  })

  it('does not trust a damaged save', () => {
    const game = started()
    expect(upgradeSavedGame({ savedAt: now, game: { ...game, players: [{ id: 'x' }] } }, now)).toBeNull()
    expect(upgradeSavedGame({ savedAt: now, game: { ...game, version: 99 } }, now)).toBeNull()
    expect(upgradeSavedGame('nonsense', now)).toBeNull()
  })
})
