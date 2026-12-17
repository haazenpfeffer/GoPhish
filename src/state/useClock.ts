import { useEffect, useState } from 'react'

/**
 * The current time (Date.now()), refreshed every `everyMs` while `running`.
 * Used to draw a countdown; the screen redraws only while a clock is shown.
 */
export function useClock(running: boolean, everyMs = 250): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), everyMs)
    return () => window.clearInterval(timer)
  }, [running, everyMs])
  return now
}

/** Whole seconds left until `deadline` (rounded up, never below 0), or null without one. */
export function secondsLeft(deadline: number | null, now: number): number | null {
  return deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000))
}
