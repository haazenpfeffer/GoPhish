import { Skull } from 'lucide-react'

/** The words "Dead wrong" with a skull: marks the option that costs points, at the reveal. */
export function DeadWrongTag({ className = '' }: { className?: string }) {
  return (
    <span className={`flex shrink-0 items-center gap-[0.25em] font-bold text-phish ${className}`}>
      <Skull className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
      Dead wrong
    </span>
  )
}

/** The warning shown while a five-option question is open: one of the answers loses points. */
export function DeadWrongWarning({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-[0.3em] font-bold text-warn ${className}`}>
      <Skull className="h-[1.1em] w-[1.1em] shrink-0" aria-hidden="true" />
      One answer costs points
    </span>
  )
}
