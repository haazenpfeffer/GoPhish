import { Check, ChevronRight, Hourglass, WifiOff } from 'lucide-react'
import type { Player } from '../../state/gameReducer.ts'
import { maxWager, SCORING } from '../../state/scoring.ts'
import { Button } from '../ui/Button.tsx'
import { FishAvatar } from '../ui/FishAvatar.tsx'
import { formatPoints } from '../ui/points.ts'

/**
 * Before the last question (the Final Catch): everyone wagers on their phone.
 * The big screen shows the rules, who has wagered (never how much: that stays
 * a surprise until the answer), and a way on to the question. Anyone who
 * hasn't wagered by then plays it for the question's points alone. Even a
 * player with no points can wager a small consolation amount (see scoring.ts).
 */
export function WagerScreen(props: {
  players: readonly Player[]
  wagers: Readonly<Record<string, number>>
  round: { number: number; total: number; name: string }
  offline: ReadonlySet<string>
  /** When the Final Catch is the last part of a story: which part it is. */
  part?: { number: number; of: number }
  onNext: () => void
}) {
  // Someone with no points has nothing to wager: they count as ready.
  const ready = (p: Player) => props.wagers[p.id] !== undefined || maxWager(p.score) === 0
  const done = props.players.filter(ready).length
  const ranked = [...props.players].sort((a, b) => b.score - a.score)
  return (
    <main className="spotlight flex h-full flex-col items-center px-[2rem] pt-[1.2rem] pb-[0.6rem] text-center">
      <p className="eyebrow text-[0.8rem]">
        Round {props.round.number} of {props.round.total} · {props.round.name} · Last question
      </p>
      <h1 className="anim-sink-in font-display text-[3.6rem] leading-none font-black tracking-tight">The Final Catch</h1>
      <p className="mt-[0.6rem] max-w-[48rem] text-[1.05rem] leading-snug text-balance">
        {props.part ? `The story’s last part (part ${props.part.number} of ${props.part.of}).` : 'One hard question.'} Before you see it, wager{' '}
        <strong>up to half your points</strong> on your phone. Everyone can wager at least{' '}
        {formatPoints(SCORING.wagerConsolation)}.
      </p>
      <p className="mt-[0.3rem] flex items-center gap-[1.2rem] text-[0.95rem] font-semibold">
        <span className="text-legit">Right answer: you win your wager.</span>
        <span className="text-phish">Wrong, or no answer: you lose it.</span>
      </p>

      {/* The chips sit in the middle of the free space, however many players there are. */}
      <div className="flex min-h-0 w-full flex-1 items-center justify-center py-[0.8rem]">
        <ul aria-label="Wagers" className="flex w-full max-w-[52rem] flex-wrap justify-center gap-[0.4rem]">
          {ranked.map((p) => {
            const away = props.offline.has(p.id)
            const isIn = ready(p)
            return (
              <li
                key={p.id}
                className={`flex w-[12.6rem] items-center gap-[0.4rem] rounded-[0.6rem] border px-[0.45rem] py-[0.25rem] text-left ${isIn ? 'border-strong bg-raised' : 'border-line bg-panel/80'}`}
              >
                <FishAvatar fish={p.fish} dim={away} className="h-[1.4rem] w-[1.4rem] shrink-0" />
                <span className="min-w-0 flex-1 leading-tight">
                  <span className={`block truncate text-[0.72rem] font-bold ${away ? 'text-dim' : ''}`}>{p.name}</span>
                  <span className="block text-[0.6rem] text-dim tabular-nums">{formatPoints(p.score)}</span>
                </span>
                {away ? (
                  <WifiOff className="h-[0.8rem] w-[0.8rem] text-dim" aria-label="offline" />
                ) : isIn ? (
                  <Check className="h-[0.9rem] w-[0.9rem] text-strong" strokeWidth={3} aria-label="wager in" />
                ) : (
                  <Hourglass className="h-[0.8rem] w-[0.8rem] text-dim" aria-label="deciding" />
                )}
              </li>
            )
          })}
        </ul>
      </div>

      <div className="flex flex-col items-center gap-[0.35rem]">
        <p className="text-[0.85rem] font-semibold" role="status">
          {done} of {props.players.length} wagers in
        </p>
        <Button variant="primary" size="xl" onClick={props.onNext}>
          Show the Final Catch
          <ChevronRight className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
        </Button>
        <p className="text-[0.7rem] text-dim">or press Space</p>
      </div>
    </main>
  )
}
