/**
 * The life in the water behind every screen: faint fish swimming slowly
 * across, a few bubbles rising, and beams of light from the surface. Purely
 * decoration (hidden from screen readers, never in the way of a click), kept
 * faint so nothing competes with the question. Only moves things around
 * (no blur or redrawing), so it costs very little. When the device asks for
 * less motion, the fish and bubbles stay away.
 *
 * `few` is the phone's lighter version: two fish and three bubbles.
 */

/** A fish's outline, facing left: body, tail and a small fin. Original artwork. */
const FISH_PATH = 'M2 16 C10 5, 30 3, 44 14 L58 5 L55 16 L58 27 L44 18 C30 29, 10 27, 2 16 Z M22 6 L30 1 L33 7 Z'

interface Swimmer {
  /** How far down the screen it swims, as a percentage of the height. */
  top: number
  /** Its size, in rem (on the host screen, which scales with the window). */
  size: number
  /** Seconds to cross the screen once. */
  seconds: number
  /** Seconds into its crossing when the page opens, so they don't all start at the edge. */
  head: number
  /** Swimming left to right (its picture turned round), or right to left. */
  right: boolean
  /** How faint: 0 (invisible) to 1. */
  opacity: number
  /** Where it rests, as a percentage of the width, whenever its swim is stopped (a screenshot, say). */
  rest: number
}

const SWIMMERS: Swimmer[] = [
  { top: 22, size: 3.2, seconds: 70, head: 12, right: true, opacity: 0.08, rest: 30 },
  { top: 58, size: 4.6, seconds: 95, head: 55, right: false, opacity: 0.06, rest: 62 },
  { top: 74, size: 2.2, seconds: 55, head: 30, right: true, opacity: 0.09, rest: 12 },
  { top: 38, size: 1.6, seconds: 48, head: 5, right: false, opacity: 0.1, rest: 84 },
]

const BUBBLES = [
  { left: 6, size: 0.45, rise: 16, delay: 2 },
  { left: 31, size: 0.3, rise: 19, delay: 9 },
  { left: 52, size: 0.55, rise: 22, delay: 4 },
  { left: 81, size: 0.35, rise: 17, delay: 12 },
  { left: 94, size: 0.5, rise: 20, delay: 7 },
]

const RAYS = [
  { left: 14, width: 7 },
  { left: 38, width: 11 },
  { left: 63, width: 6 },
  { left: 82, width: 9 },
]

export function OceanLife({ few = false }: { few?: boolean }) {
  const swimmers = few ? [SWIMMERS[0]!, SWIMMERS[2]!] : SWIMMERS
  const bubbles = few ? BUBBLES.filter((_, i) => i % 2 === 0) : BUBBLES
  return (
    <div aria-hidden="true" className="ocean-life pointer-events-none absolute inset-0 overflow-hidden">
      {RAYS.map((ray, i) => (
        <span key={`ray${i}`} className="light-ray" style={{ left: `${ray.left}%`, width: `${ray.width}%` }} />
      ))}
      {swimmers.map((fish, i) => (
        <span
          key={`fish${i}`}
          className={`swimmer ${fish.right ? 'swimmer-right' : ''}`}
          style={{
            top: `${fish.top}%`,
            transform: `translateX(${fish.rest}vw)${fish.right ? ' scaleX(-1)' : ''}`,
            animationDuration: `${fish.seconds}s`,
            animationDelay: `${-fish.head}s`,
          }}
        >
          <svg viewBox="0 0 60 30" className="swimmer-wobble block" style={{ width: `${fish.size}rem`, opacity: fish.opacity }}>
            <path d={FISH_PATH} fill="currentColor" fillRule="evenodd" />
          </svg>
        </span>
      ))}
      {bubbles.map((b, i) => (
        <span
          key={`bubble${i}`}
          className="bubble drift-bubble"
          style={{ left: `${b.left}%`, width: `${b.size}rem`, height: `${b.size}rem`, ['--rise' as string]: `${b.rise}s`, ['--delay' as string]: `${b.delay}s` }}
        />
      ))}
    </div>
  )
}

/**
 * A screen arriving: it rises into view as a band of light sweeps up across
 * it, like surfacing. Give it a `key` that changes with each new screen.
 */
export function Scene({ className = '', children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={`anim-scene-in ${className}`}>
      {children}
      <span aria-hidden="true" className="scene-sweep-frame">
        <span className="scene-sweep" />
      </span>
    </div>
  )
}
