import { useCallback, useState } from 'react'
import { setMuted } from './sound.ts'
import { loadSettings, saveSettings } from './storage.ts'

/**
 * The phone's sound switch: whether sound is on, and a way to flip it. Off
 * to start with (see `phoneMuted`). The choice is saved on this device (the
 * host screen keeps its own, through `useSettings`), and applies at once,
 * from inside the tap that flips it.
 */
export function useSoundSwitch(): [on: boolean, toggle: () => void] {
  const [muted, setMutedHere] = useState(() => loadSettings().phoneMuted)
  const toggle = useCallback(() => {
    const next = !muted
    setMuted(next)
    saveSettings({ ...loadSettings(), phoneMuted: next })
    setMutedHere(next)
  }, [muted])
  return [!muted, toggle]
}
