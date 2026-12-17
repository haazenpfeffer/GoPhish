import { Check } from 'lucide-react'

/** A chip that is either on or off (a category, say). A real button, so a TV remote can reach and press it. */
export function Toggle({
  on,
  onChange,
  label,
  disabled = false,
  className = '',
  title,
}: {
  on: boolean
  onChange: (on: boolean) => void
  label: string
  disabled?: boolean
  className?: string
  /** What on and off mean, shown on hover. */
  title?: string
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={title}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`inline-flex items-center gap-[0.35em] rounded-full border px-[0.8em] py-[0.35em] font-semibold transition-colors disabled:opacity-45 ${
        on ? 'border-strong bg-strong text-on-strong' : 'border-line bg-raised text-dim hover:border-edge hover:text-ink'
      } ${className}`}
    >
      {on && <Check className="h-[1em] w-[1em]" aria-hidden="true" />}
      {label}
    </button>
  )
}
