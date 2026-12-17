import { ChevronRight, WifiOff } from 'lucide-react'
import type { Player } from '../../state/gameReducer.ts'
import { ROUND_LOOKS, type Tier } from '../../state/rules.ts'
import { Button } from '../ui/Button.tsx'
import { FishAvatar } from '../ui/FishAvatar.tsx'

/** Each round goes deeper: the water darkens from a sunlit teal to the deep. */
const WATER: Record<Tier, string> = {
  easy: 'linear-gradient(180deg, #0f5d6e 0%, #0a3c52 55%, #062536 100%)',
  medium: 'linear-gradient(180deg, #0a3a56 0%, #072a40 55%, #041a2a 100%)',
  hard: 'linear-gradient(180deg, #06172a 0%, #040e1c 60%, #020812 100%)',
}

/** A few bubbles drifting up behind the title (purely decoration; still when motion is reduced). */
const BUBBLES = [
  { left: '8%', size: 0.9, delay: 0 },
  { left: '17%', size: 0.5, delay: 1.6 },
  { left: '29%', size: 1.2, delay: 0.8 },
  { left: '64%', size: 0.7, delay: 2.4 },
  { left: '76%', size: 1.1, delay: 0.3 },
  { left: '88%', size: 0.6, delay: 1.2 },
]

/**
 * A round's title card: "Round 1 of 3 · Shallow Water · Easy", with a line on
 * what to expect, and the players going in. The instructor starts the first
 * question when the room is ready (Space, or the button).
 */
export function RoundIntro(props: {
  round: { number: number; total: number; tier: Tier; name: string; label: string }
  players: readonly Player[]
  offline: ReadonlySet<string>
  onStart: () => void
}) {
  const { round } = props
  const look = ROUND_LOOKS[round.tier]
  return (
    <main className="relative flex h-full flex-col items-center justify-center overflow-hidden text-center" style={{ background: WATER[round.tier] }}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        {BUBBLES.map((b, i) => (
          <span
            key={i}
            className="bubble absolute bottom-[-2rem] rounded-full border border-ink/30 bg-ink/5"
            style={{ left: b.left, width: `${b.size}rem`, height: `${b.size}rem`, animationDelay: `${b.delay}s` }}
          />
        ))}
      </div>

      <div className="anim-sink-in relative flex flex-col items-center gap-[0.6rem]">
        <p className="eyebrow text-[1rem]">
          Round {round.number} of {round.total}
        </p>
        <h1 className="font-display text-[4.6rem] leading-none font-black tracking-tight">{round.name}</h1>
        <p className="flex items-center gap-[0.6rem] text-[1.25rem] font-semibold">
          <span className="rounded-full bg-strong px-[0.8rem] py-[0.1rem] text-on-strong">{look.label}</span>
          <span className="text-dim">{look.depth}</span>
        </p>
      </div>

      <ul aria-label="Players" className="relative mt-[2.2rem] flex max-w-[52rem] flex-wrap justify-center gap-[0.45rem]">
        {props.players.map((p) => {
          const away = props.offline.has(p.id)
          return (
            <li key={p.id} className={`flex items-center gap-[0.3rem] rounded-full border py-[0.15rem] pr-[0.7rem] pl-[0.2rem] ${away ? 'border-dashed border-line text-dim' : 'border-line bg-panel/80'}`}>
              <FishAvatar fish={p.fish} dim={away} className="h-[1.5rem] w-[1.5rem]" />
              <span className="text-[0.75rem] font-bold">{p.name}</span>
              {away && <WifiOff className="h-[0.8rem] w-[0.8rem]" aria-label="offline" />}
            </li>
          )
        })}
      </ul>

      <Button variant="primary" size="xl" className="relative mt-[1.8rem]" onClick={props.onStart}>
        First question
        <ChevronRight className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
      </Button>
      <p className="relative mt-[0.5rem] text-[0.7rem] text-dim">or press Space</p>
    </main>
  )
}
