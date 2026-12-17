/** Each tile its own color, like floats bobbing on the water. */
const TILES = [
  { color: 'bg-strong text-on-strong', tilt: -3 },
  { color: 'bg-sea text-on-sea', tilt: 2 },
  { color: 'bg-ink text-matte', tilt: -2 },
  { color: 'bg-phish text-on-phish', tilt: 3 },
] as const

/** The room code as big letter tiles, easy to read from the back of the room. */
export function CodeTiles({ code, className = '' }: { code: string; className?: string }) {
  return (
    <div className={`flex gap-[0.2em] ${className}`} role="img" aria-label={`Room code ${code.split('').join(' ')}`}>
      {code.split('').map((letter, i) => {
        const tile = TILES[i % TILES.length]!
        return (
          // The tilt sits on an outer box, so the landing animation can't undo it.
          <span key={`${letter}${i}`} className="block" style={{ transform: `rotate(${tile.tilt}deg)` }}>
            <span
              className={`code-tile anim-bob-up flex aspect-square w-[1em] items-center justify-center rounded-[0.2em] font-display font-black ${tile.color}`}
              style={{ animationDelay: `${i * 80}ms`, boxShadow: '0 0.08em 0 rgb(0 0 0 / 0.35), 0 0.16em 0.3em rgb(0 0 0 / 0.3)' }}
            >
              <span className="code-tile-letter leading-none">{letter}</span>
            </span>
          </span>
        )
      })}
    </div>
  )
}
