import { Coffee, X } from 'lucide-react'
import { useEffect } from 'react'
import { markReminderShown } from '../../utils/support.ts'

/** Where people can chip in for the game's hosting costs (the same page as GuessHue's and Non-Standard Units'). */
export const SUPPORT_URL = 'https://ko-fi.com/haazenpfeffer'

/** The address without "https://", short enough to type. */
export const SUPPORT_ADDRESS = SUPPORT_URL.replace(/^https?:\/\//, '')

/** What the reminder says, on the host screen and on phones. */
export const SUPPORT_WORDS = {
  title: 'Free to play, not free to host',
  body: 'Gone Phishin’ has no ads, no sign-up and nothing to buy, but keeping it online costs money every month. If your team got something out of it, a small donation on Ko-fi helps keep it running.',
}

/** A quiet link to the Ko-fi page. Opens in a new tab, so a game in progress is never interrupted. */
export function SupportLink({ className = '' }: { className?: string }) {
  return (
    <a
      href={SUPPORT_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-[0.4em] rounded text-dim underline decoration-faint underline-offset-4 transition-colors hover:text-ink ${className}`}
    >
      <Coffee className="h-[1.15em] w-[1.15em] shrink-0" aria-hidden="true" />
      Support Gone Phishin’ on Ko-fi
    </a>
  )
}

/**
 * The reminder on a phone: a small card that drops in at the top of the join
 * screen, for repeat visitors (see src/utils/support.ts). It sits clear of the
 * form and the Join button, so nobody has to deal with it to get into the game.
 */
export function SupportCard({ onClose }: { onClose: () => void }) {
  // It counts as seen once it has been on screen for a moment, or when it is closed.
  // If it goes away sooner (the phone joined at once), it stays due for next time.
  useEffect(() => {
    const timer = window.setTimeout(markReminderShown, 1000)
    return () => window.clearTimeout(timer)
  }, [])
  const close = () => {
    markReminderShown()
    onClose()
  }
  return (
    <div
      role="status"
      className="anim-rise-in fixed inset-x-3 z-40 mx-auto flex max-w-md items-start gap-3 rounded-2xl border border-line bg-panel px-4 py-3 shadow-2xl"
      style={{ top: 'max(0.75rem, env(safe-area-inset-top))' }}
    >
      <Coffee className="mt-0.5 h-5 w-5 shrink-0 text-strong" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm">
        <span className="font-semibold">{SUPPORT_WORDS.title}.</span> Keeping Gone Phishin’ online costs money. If you enjoy it,{' '}
        <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">
          a small donation
        </a>{' '}
        helps keep it running.
      </p>
      <button type="button" aria-label="Close" onClick={close} className="-mt-1 -mr-2 shrink-0 rounded-full p-2.5 text-dim active:bg-raised">
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  )
}
