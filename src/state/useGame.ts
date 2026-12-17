import { useCallback, useEffect, useRef, useState } from 'react'
import { loadSettings, saveSettings, type Settings } from '../utils/storage.ts'
import { createInitialState, type GameAction, gameReducer, type GameState } from './gameReducer.ts'
import { loadGame, saveGame } from './savedGame.ts'

/**
 * The game state on the host screen, restored from the last save and saved
 * again after every change. (The same hook as the sibling games.)
 *
 * `latest()` always returns the newest state, even between screen updates.
 * Phones' messages can arrive several at a time, before the screen has
 * redrawn; each one must be checked against the game as it is after the ones
 * before it, not as it was at the last redraw.
 */
export function useGame() {
  const [state, setState] = useState<GameState>(() => loadGame() ?? createInitialState())
  const ref = useRef(state)
  // Once another tab has taken the room over (`stop`), this one no longer changes or saves the game.
  const stopped = useRef(false)

  const dispatch = useCallback((action: GameAction) => {
    if (stopped.current) return
    const next = gameReducer(ref.current, action)
    if (next === ref.current) return
    ref.current = next
    setState(next)
  }, [])
  const latest = useCallback(() => ref.current, [])

  useEffect(() => {
    if (!stopped.current) saveGame(state)
  }, [state])

  const stop = useCallback(() => {
    stopped.current = true
  }, [])

  return { state, dispatch, latest, stop }
}

/** This device's preferences, which outlive any single game. */
export function useSettings() {
  const [settings, setSettings] = useState<Settings>(loadSettings)

  useEffect(() => {
    saveSettings(settings)
  }, [settings])

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((current) => ({ ...current, ...patch }))
  }, [])

  return [settings, update] as const
}
