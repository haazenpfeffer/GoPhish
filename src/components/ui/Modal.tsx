import { X } from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef } from 'react'

/** The dialog on top, if any (dialogs opened later sit later in the page). */
function topDialog(): HTMLElement | null {
  const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"]')
  return dialogs[dialogs.length - 1] ?? null
}

/** The controls inside `root` that the Tab key stops on, in page order. */
function tabStops(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]')).filter(
    (el) => el.tabIndex >= 0 && !el.hasAttribute('disabled') && !el.closest('[inert]') && el.getClientRects().length > 0,
  )
}

interface ModalProps {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  /** Tailwind max-width class for the panel. */
  width?: string
}

export function Modal({ title, onClose, children, footer, width = 'max-w-2xl' }: ModalProps) {
  const panel = useRef<HTMLDivElement>(null)
  // Screen readers announce the dialog by its title.
  const titleId = useId()

  // On opening, take the focus (its main button, if it marks one); on closing, give it back to whatever had it.
  useEffect(() => {
    const opener = document.activeElement
    const main = panel.current?.querySelector<HTMLElement>('[data-autofocus]:not([disabled])')
    if (main) main.focus()
    else panel.current?.focus()
    return () => {
      if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected) opener.focus()
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Only the dialog on top answers, so a pop-up over another dialog closes by itself.
      // A key the host screen has already acted on (it marks those as handled) is left alone.
      if (e.key === 'Escape' && !e.defaultPrevented && topDialog() === panel.current) {
        e.stopPropagation()
        onClose()
      }
      // Tab and Shift+Tab go round the dialog's own controls instead of wandering
      // off to the page behind it.
      const dialog = panel.current
      if (e.key === 'Tab' && !e.defaultPrevented && dialog && topDialog() === dialog) {
        const stops = tabStops(dialog)
        const first = stops[0]
        const last = stops[stops.length - 1]
        const active = document.activeElement
        const inside = active instanceof HTMLElement && dialog.contains(active) && active !== dialog
        if (!first || !last) {
          e.preventDefault()
          dialog.focus()
        } else if (e.shiftKey && (!inside || active === first)) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && (!inside || active === last)) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-3 sm:p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`anim-modal-in flex max-h-full w-full ${width} flex-col rounded-3xl border border-line bg-panel shadow-2xl outline-none`}
      >
        <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
          <h2 id={titleId} className="text-xl font-bold sm:text-2xl">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-full p-2 text-dim transition-colors hover:bg-raised hover:text-ink"
          >
            <X size={22} />
          </button>
        </div>
        {/* Focusable so long text can be scrolled with the arrow keys. */}
        <div data-scrollable="" tabIndex={0} className="min-h-0 flex-1 overflow-y-auto px-5 py-5 outline-none sm:px-6">
          {children}
        </div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line px-5 py-4 sm:px-6">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
