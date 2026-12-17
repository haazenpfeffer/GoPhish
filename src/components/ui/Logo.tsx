/**
 * The game's name with its mark: a fishing hook whose barb is a cursor's
 * arrowhead (the lure is always something you click). Original artwork.
 */
export function HookMark({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      {/* The line coming down from the surface. */}
      <path d="M26 2 V20" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" fill="none" opacity="0.7" />
      {/* The hook: down, round the bend and back up to the barb. */}
      <path d="M26 18 V32 a9 9 0 0 1 -18 0 V27" stroke="var(--color-strong)" strokeWidth="4.2" strokeLinecap="round" fill="none" />
      {/* The barb, shaped like a pointer's arrowhead. */}
      <path d="M8 21 L2.5 29.5 L8 27.6 L13.5 29.5 Z" fill="var(--color-strong)" />
      <circle cx="26" cy="18" r="3.4" fill="var(--color-sea)" />
    </svg>
  )
}

export function Logo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-[0.25em] font-display leading-none font-black tracking-tight ${className}`}>
      <HookMark className="h-[1.25em] w-[1.25em] shrink-0 text-ink" />
      <span>
        Gone <span className="text-strong">Phishin’</span>
      </span>
    </span>
  )
}
