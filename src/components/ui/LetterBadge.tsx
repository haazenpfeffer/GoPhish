/**
 * The letter of an answer option (A–D) in its own color, the same on the
 * big screen and on every phone, so "the purple one, C" means the same thing
 * everywhere. The letter is always written too: the color only helps.
 *
 * Sized in em, so it follows the text around it.
 */
export function LetterBadge({ id, className = '' }: { id: string; className?: string }) {
  return (
    <span aria-hidden="true" className={`letter-badge letter-${id} ${className}`}>
      {id.toUpperCase()}
    </span>
  )
}
