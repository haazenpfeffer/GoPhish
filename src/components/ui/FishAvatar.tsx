import { useId } from 'react'
import { type Fish, fishById } from '../../utils/avatars.ts'

/**
 * A player's fish, drawn from its description in data/avatars.json: a body
 * shape, a tail, a fin, a pattern and an extra (an angler's lure, a catfish's
 * whiskers). Original artwork, all drawn here as simple shapes, so every fish
 * stays crisp at any size and needs no image files.
 *
 * The fish faces right, in a 100 × 100 box.
 */

const OUTLINE = 'rgb(4 20 32 / 0.55)'
const DARK = '#0b1b26'

interface Body {
  cx: number
  cy: number
  rx: number
  ry: number
}

function bodyOf(fish: Fish): Body {
  const cy = 52
  switch (fish.body) {
    case 'oval':
      return { cx: 56, cy, rx: 28, ry: 18 }
    case 'round':
      return { cx: 56, cy, rx: 24, ry: 22 }
    case 'long':
      return { cx: fish.extra === 'sword' ? 46 : 54, cy, rx: 30, ry: 12 }
    case 'slim':
      return { cx: 56, cy, rx: 29, ry: 13 }
    case 'disc':
      return { cx: 56, cy, rx: 21, ry: 25 }
    case 'flat':
      return { cx: 56, cy, rx: 30, ry: 17 }
    case 'eel':
      return { cx: 52, cy, rx: 38, ry: 8 }
    case 'box':
      return { cx: 56, cy, rx: 24, ry: 19 }
  }
}

/** The body's outline, as a path (so the pattern can be clipped to it). */
function bodyPath(fish: Fish, b: Body): string {
  const { cx, cy, rx, ry } = b
  if (fish.body === 'box') {
    const r = 9
    const [x0, y0, x1, y1] = [cx - rx, cy - ry, cx + rx, cy + ry]
    return `M${x0 + r},${y0} H${x1 - r} Q${x1},${y0} ${x1},${y0 + r} V${y1 - r} Q${x1},${y1} ${x1 - r},${y1} H${x0 + r} Q${x0},${y1} ${x0},${y1 - r} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} Z`
  }
  if (fish.body === 'eel') {
    // A gentle S, thick at the head and thinning to the tail.
    return `M${cx - rx},${cy + 2} C${cx - rx * 0.6},${cy - 14} ${cx - rx * 0.2},${cy + 10} ${cx + rx * 0.2},${cy - 4} C${cx + rx * 0.5},${cy - 12} ${cx + rx * 0.85},${cy - 10} ${cx + rx},${cy - 2} C${cx + rx + 2},${cy + 6} ${cx + rx * 0.8},${cy + 9} ${cx + rx * 0.55},${cy + 6} C${cx + rx * 0.25},${cy + 2} ${cx - rx * 0.1},${cy + 20} ${cx - rx * 0.55},${cy + 6} C${cx - rx * 0.75},${cy} ${cx - rx * 0.9},${cy + 6} ${cx - rx},${cy + 2} Z`
  }
  // An ellipse with a slightly pointed nose.
  return `M${cx - rx},${cy} C${cx - rx},${cy - ry * 1.1} ${cx + rx * 0.55},${cy - ry * 1.15} ${cx + rx},${cy - ry * 0.05} C${cx + rx * 0.55},${cy + ry * 1.15} ${cx - rx},${cy + ry * 1.1} ${cx - rx},${cy} Z`
}

function Tail({ fish, b }: { fish: Fish; b: Body }) {
  const { cx, cy, rx, ry } = b
  const x = cx - rx + 4
  const k = Math.min(1.2, Math.max(0.7, ry / 18))
  const fill = fish.accent
  switch (fish.tail) {
    case 'fork':
      return <path d={`M${x},${cy} L${x - 20 * k},${cy - 17 * k} L${x - 13 * k},${cy} L${x - 20 * k},${cy + 17 * k} Z`} fill={fill} stroke={OUTLINE} strokeWidth="2" strokeLinejoin="round" />
    case 'fan':
      return (
        <path
          d={`M${x},${cy} C${x - 10 * k},${cy - 8 * k} ${x - 16 * k},${cy - 22 * k} ${x - 22 * k},${cy - 16 * k} C${x - 17 * k},${cy - 6 * k} ${x - 17 * k},${cy + 6 * k} ${x - 22 * k},${cy + 16 * k} C${x - 16 * k},${cy + 22 * k} ${x - 10 * k},${cy + 8 * k} ${x},${cy} Z`}
          fill={fill}
          stroke={OUTLINE}
          strokeWidth="2"
          strokeLinejoin="round"
        />
      )
    case 'round':
      return <ellipse cx={x - 9 * k} cy={cy} rx={10 * k} ry={12 * k} fill={fill} stroke={OUTLINE} strokeWidth="2" />
    case 'veil':
      return (
        <path
          d={`M${x},${cy} C${x - 8},${cy - 30} ${x - 34},${cy - 26} ${x - 28},${cy - 6} C${x - 36},${cy + 2} ${x - 30},${cy + 30} ${x},${cy} Z`}
          fill={fill}
          stroke={OUTLINE}
          strokeWidth="2"
          strokeLinejoin="round"
          opacity="0.95"
        />
      )
    case 'none':
      return null
  }
}

function Fins({ fish, b }: { fish: Fish; b: Body }) {
  const { cx, cy, rx, ry } = b
  const top = cy - ry
  const fill = fish.accent
  const line = { stroke: OUTLINE, strokeWidth: 2, strokeLinejoin: 'round' as const }
  switch (fish.fin) {
    case 'soft':
      return <path d={`M${cx - rx * 0.45},${top + ry * 0.25} Q${cx - rx * 0.15},${top - 11} ${cx + rx * 0.3},${top + ry * 0.2} Z`} fill={fill} {...line} />
    case 'spiky': {
      const spikes = [-0.5, -0.25, 0, 0.25]
      return (
        <path
          d={`M${cx - rx * 0.6},${top + ry * 0.3} ${spikes.map((s) => `L${cx + rx * s},${top - 12} L${cx + rx * (s + 0.12)},${top + ry * 0.15}`).join(' ')} L${cx + rx * 0.4},${top + ry * 0.3} Z`}
          fill={fill}
          {...line}
        />
      )
    }
    case 'sail':
      return <path d={`M${cx - rx * 0.55},${top + ry * 0.3} C${cx - rx * 0.45},${top - 22} ${cx},${top - 18} ${cx + rx * 0.25},${top + ry * 0.15} Z`} fill={fill} {...line} />
    case 'veil':
      return (
        <>
          <path d={`M${cx - rx * 0.6},${top + ry * 0.3} C${cx - rx * 0.6},${top - 18} ${cx + rx * 0.1},${top - 12} ${cx + rx * 0.3},${top + ry * 0.2} Z`} fill={fill} {...line} />
          <path d={`M${cx - rx * 0.5},${cy + ry * 0.7} C${cx - rx * 0.6},${cy + ry + 16} ${cx + rx * 0.1},${cy + ry + 8} ${cx + rx * 0.2},${cy + ry * 0.75} Z`} fill={fill} {...line} />
        </>
      )
    case 'tall':
      return (
        <>
          <path d={`M${cx - rx * 0.7},${top + ry * 0.4} L${cx - rx * 0.55},${top - 20} L${cx - rx * 0.1},${top + ry * 0.2} Z`} fill={fill} {...line} />
          <path d={`M${cx - rx * 0.7},${cy + ry * 0.6} L${cx - rx * 0.55},${cy + ry + 20} L${cx - rx * 0.1},${cy + ry * 0.8} Z`} fill={fill} {...line} />
        </>
      )
    case 'fringe':
      // A frill all round the body, drawn behind it.
      return fish.body === 'eel' ? (
        <path d={bodyPath(fish, { ...b, ry: b.ry + 3 })} fill="none" stroke={fill} strokeWidth="7" strokeLinejoin="round" />
      ) : (
        <ellipse cx={cx - 2} cy={cy} rx={rx + 4} ry={ry + 5} fill={fill} stroke={OUTLINE} strokeWidth="2" />
      )
  }
}

function Pattern({ fish, b }: { fish: Fish; b: Body }) {
  const { cx, cy, rx, ry } = b
  const fill = fish.accent
  switch (fish.pattern) {
    case 'plain':
      return null
    case 'spots':
      return (
        <g fill={fill} opacity="0.85">
          {[
            [-0.5, -0.35, 0.2],
            [-0.15, 0.2, 0.17],
            [0.15, -0.45, 0.15],
            [-0.6, 0.35, 0.14],
            [0.3, 0.3, 0.12],
          ].map(([x, y, r], i) => (
            <circle key={i} cx={cx + rx * x!} cy={cy + ry * y!} r={Math.max(2.5, ry * r!)} />
          ))}
        </g>
      )
    case 'dots':
      return (
        <g fill={fill} opacity="0.8">
          {[-0.6, -0.35, -0.1, 0.15, 0.4].flatMap((x, i) =>
            [-0.35, 0.15].map((y, j) => <circle key={`${i}-${j}`} cx={cx + rx * x + j * 4} cy={cy + ry * y} r={2.2} />),
          )}
        </g>
      )
    case 'stripe':
      return <rect x={cx - rx} y={cy - ry * 0.3} width={rx * 2} height={ry * 0.45} fill={fill} />
    case 'bands':
      return (
        <g fill={fill} opacity="0.9">
          {[-0.45, -0.05, 0.35].map((x, i) => (
            <rect key={i} x={cx + rx * x - 3.5} y={cy - ry * 1.2} width={7} height={ry * 2.4} rx={3} />
          ))}
        </g>
      )
    case 'belly':
      return <ellipse cx={cx + 2} cy={cy + ry * 0.95} rx={rx * 0.95} ry={ry * 0.62} fill={fill} />
    case 'patches':
      return (
        <g fill={fill}>
          <ellipse cx={cx - rx * 0.35} cy={cy - ry * 0.45} rx={rx * 0.32} ry={ry * 0.5} />
          <ellipse cx={cx + rx * 0.3} cy={cy + ry * 0.35} rx={rx * 0.25} ry={ry * 0.4} />
        </g>
      )
    case 'waves':
      return (
        <g fill="none" stroke={fill} strokeWidth="3" strokeLinecap="round">
          {[-0.55, -0.15].map((y, i) => (
            <path key={i} d={`M${cx - rx * 0.8},${cy + ry * y} q5,-5 10,0 t10,0 t10,0 t10,0 t10,0`} />
          ))}
        </g>
      )
  }
}

function Extra({ fish, b }: { fish: Fish; b: Body }) {
  const { cx, cy, rx, ry } = b
  switch (fish.extra) {
    case 'none':
      return null
    case 'lure': {
      const tip = { x: cx + rx + 6, y: cy - ry - 14 }
      return (
        <g>
          <path d={`M${cx + rx * 0.3},${cy - ry * 0.9} Q${cx + rx * 0.4},${tip.y - 8} ${tip.x},${tip.y}`} fill="none" stroke={DARK} strokeWidth="2.5" strokeLinecap="round" />
          <circle cx={tip.x} cy={tip.y} r="9" fill={fish.accent} opacity="0.3" />
          <circle cx={tip.x} cy={tip.y} r="5" fill={fish.accent} stroke={OUTLINE} strokeWidth="1.5" />
        </g>
      )
    }
    case 'whiskers':
      return (
        <g fill="none" stroke={DARK} strokeWidth="2" strokeLinecap="round">
          <path d={`M${cx + rx * 0.9},${cy + ry * 0.2} q6,8 2,18`} />
          <path d={`M${cx + rx * 0.82},${cy + ry * 0.25} q-2,10 -8,15`} />
        </g>
      )
    case 'sword':
      return <path d={`M${cx + rx - 4},${cy - 3} L${cx + rx + 30},${cy} L${cx + rx - 4},${cy + 2.5} Z`} fill={fish.accent} stroke={OUTLINE} strokeWidth="1.5" strokeLinejoin="round" />
    case 'spikes': {
      const angles = [200, 235, 270, 305, 340, 120, 155, 60]
      return (
        <g fill={fish.accent} stroke={OUTLINE} strokeWidth="1.2" strokeLinejoin="round">
          {angles.map((deg) => {
            const a = (deg * Math.PI) / 180
            const base = (r: number, off: number) => `${cx + Math.cos(a + off) * r},${cy + Math.sin(a + off) * r}`
            return <path key={deg} d={`M${base(rx - 1, -0.12)} L${base(rx + 8, 0)} L${base(rx - 1, 0.12)} Z`} />
          })}
        </g>
      )
    }
  }
}

/** One player's fish. `title` gives it a name for screen readers; leave it out when the name is written beside it. */
export function FishAvatar({ fish: id, className = '', title, dim = false }: { fish: string; className?: string; title?: string; dim?: boolean }) {
  const fish = fishById(id)
  const clip = useId()
  const b = bodyOf(fish)
  const path = bodyPath(fish, b)
  const eye = { x: b.cx + b.rx * (fish.body === 'eel' ? 0.82 : 0.55), y: b.cy - b.ry * (fish.body === 'eel' ? 0.55 : 0.28), r: Math.max(4.2, Math.min(7, b.ry * 0.24)) }
  return (
    <svg
      viewBox="0 0 100 100"
      className={`${dim ? 'opacity-45 grayscale' : ''} ${className}`}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      // Which fish this is, for the browser check (it checks that no two players share one).
      data-fish={fish.id}
    >
      <defs>
        <clipPath id={clip}>
          <path d={path} />
        </clipPath>
      </defs>
      {fish.fin === 'fringe' && <Fins fish={fish} b={b} />}
      <Tail fish={fish} b={b} />
      {fish.fin !== 'fringe' && <Fins fish={fish} b={b} />}
      {fish.extra === 'spikes' && <Extra fish={fish} b={b} />}
      <path d={path} fill={fish.color} />
      <g clipPath={`url(#${clip})`}>
        <Pattern fish={fish} b={b} />
      </g>
      <path d={path} fill="none" stroke={OUTLINE} strokeWidth="2.2" strokeLinejoin="round" />
      {/* The side fin. */}
      {fish.body !== 'eel' && (
        <ellipse cx={b.cx - b.rx * 0.05} cy={b.cy + b.ry * 0.25} rx={Math.max(4, b.rx * 0.2)} ry={Math.max(2.5, b.ry * 0.17)} fill={fish.accent} stroke={OUTLINE} strokeWidth="1.5" transform={`rotate(-20 ${b.cx - b.rx * 0.05} ${b.cy + b.ry * 0.25})`} />
      )}
      {fish.extra !== 'spikes' && <Extra fish={fish} b={b} />}
      <circle cx={eye.x} cy={eye.y} r={eye.r} fill="#ffffff" stroke={OUTLINE} strokeWidth="1.2" />
      <circle cx={eye.x + eye.r * 0.2} cy={eye.y} r={eye.r * 0.55} fill={DARK} />
      <circle cx={eye.x + eye.r * 0.35} cy={eye.y - eye.r * 0.25} r={eye.r * 0.18} fill="#ffffff" />
      {fish.body !== 'eel' && (
        <path d={`M${b.cx + b.rx * 0.93},${b.cy + b.ry * 0.12} q-4,3 -8,1`} fill="none" stroke={DARK} strokeWidth="2" strokeLinecap="round" />
      )}
    </svg>
  )
}
