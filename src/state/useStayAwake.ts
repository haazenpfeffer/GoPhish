import { useEffect } from 'react'

/**
 * Keep the screen on while a card, a controller or a game is open.
 *
 * Browsers hand out a "wake lock" for this, but take it back whenever the
 * page is hidden (switching apps, locking the phone) and sometimes at other
 * moments. So this asks again every time the page comes back, on every tap or
 * key press (a TV remote sends key presses, not taps), and on a slow timer.
 * Where the browser refuses (very old phones, or a phone in battery-saver
 * mode) the screen follows the device's normal sleep setting.
 *
 * `active` false lets the screen sleep as usual (the TV does that on its start
 * screen when nobody is joining by phone).
 */
export function useStayAwake(active = true): void {
  useEffect(() => {
    if (!active) return
    let lock: WakeLockSentinel | null = null
    let stopped = false
    // True while a request is on its way, so a tap and the timer together don't ask twice.
    let asking = false

    const request = async () => {
      if (stopped || asking || document.visibilityState !== 'visible' || (lock && !lock.released)) return
      asking = true
      try {
        const fresh = (await navigator.wakeLock?.request('screen')) ?? null
        if (stopped) void fresh?.release().catch(() => {})
        else lock = fresh
      } catch {
        lock = null
      } finally {
        asking = false
      }
    }
    const ask = () => void request()

    ask()
    document.addEventListener('visibilitychange', ask)
    window.addEventListener('pointerdown', ask)
    window.addEventListener('keydown', ask)
    const timer = window.setInterval(ask, 20_000)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', ask)
      window.removeEventListener('pointerdown', ask)
      window.removeEventListener('keydown', ask)
      window.clearInterval(timer)
      void lock?.release().catch(() => {})
    }
  }, [active])
}
