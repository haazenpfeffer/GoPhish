import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Spoken notices for screen readers: things that happen without anyone
 * pressing anything (a player joined, time is up). `say` puts a sentence in a
 * hidden "live region", which screen readers read out; render `<Announcer text={said} />`
 * once, always on the page: a live region that comes and goes is often missed.
 */
export function useAnnouncer() {
  const [said, setSaid] = useState('')
  const timer = useRef(0)
  const say = useCallback((text: string) => {
    // Cleared first and filled a moment later, so the same words twice in a row are still read out.
    setSaid('')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setSaid(text), 100)
  }, [])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return { said, say }
}

/** The hidden live region itself. */
export function Announcer({ text }: { text: string }) {
  return (
    <div aria-live="polite" role="status" className="sr-only">
      {text}
    </div>
  )
}
