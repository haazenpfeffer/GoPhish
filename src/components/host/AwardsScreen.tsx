import { ChevronRight, DoorOpen, RotateCcw, Trophy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { type CeremonyStep, ceremonySteps, type GivenAward } from '../../state/awards.ts'
import { DRUMROLL_MS } from '../../state/rules.ts'
import { Button } from '../ui/Button.tsx'
import { FishAvatar } from '../ui/FishAvatar.tsx'

/**
 * The awards ceremony on the big screen. Every player gets one award. The
 * instructor shows them one at a time (Space): first the fallback titles all
 * together ("the rest of the crew"), then each award with a drumroll before
 * its winner, the top score last. Then everyone's awards on one screen, with
 * Play again (same players, new questions) and New game (an empty room).
 */
export function AwardsScreen(props: {
  awards: readonly GivenAward[]
  /** How far the ceremony has got (see the game's `shown`). */
  shown: number
  onNext: () => void
  onPlayAgain: () => void
  onNewGame: () => void
}) {
  const steps = ceremonySteps(props.awards)
  if (props.shown === 0) {
    return (
      <main className="spotlight flex h-full flex-col items-center justify-center gap-[0.6rem] text-center">
        <Trophy className="anim-award-pop h-[4rem] w-[4rem] text-strong" aria-hidden="true" />
        <p className="eyebrow text-[0.9rem]">Game over</p>
        <h1 className="anim-sink-in font-display text-[4.2rem] leading-none font-black tracking-tight">The awards</h1>
        <p className="text-[1.15rem] text-dim">Everyone gets one. The top score comes last.</p>
        <Next label="First award" onNext={props.onNext} />
      </main>
    )
  }
  const step = steps[props.shown - 1]
  if (step) {
    const last = props.shown === steps.length
    return <Step key={props.shown} step={step} number={props.shown} total={steps.length} last={last} onNext={props.onNext} />
  }
  return <Summary awards={props.awards} onPlayAgain={props.onPlayAgain} onNewGame={props.onNewGame} />
}

function Next({ label, onNext }: { label: string; onNext: () => void }) {
  return (
    <div className="mt-[1.2rem] flex flex-col items-center gap-[0.35rem]">
      <Button variant="primary" size="xl" onClick={onNext}>
        {label}
        <ChevronRight className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
      </Button>
      <p className="text-[0.7rem] text-dim">or press Space</p>
    </div>
  )
}

/** One step of the ceremony: an award with its drumroll, or the rest of the crew's titles together. */
function Step(props: { step: CeremonyStep; number: number; total: number; last: boolean; onNext: () => void }) {
  const [revealed, setRevealed] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setRevealed(true), DRUMROLL_MS)
    return () => window.clearTimeout(timer)
  }, [])
  const nextLabel = props.last ? 'Everyone’s awards' : 'Next award'

  if (props.step.kind === 'crew') {
    const crew = props.step.awards
    return (
      <main className="flex h-full flex-col items-center px-[2rem] pt-[1.2rem] pb-[0.6rem] text-center">
        <p className="eyebrow text-[0.8rem]">Everyone gets an award</p>
        <h1 className="font-display text-[2.6rem] leading-none font-black tracking-tight">The rest of the crew</h1>
        {/* Centred, rows filling from the middle, however many there are. */}
        <div className="flex min-h-0 w-full flex-1 items-center justify-center py-[0.8rem]">
        <ul aria-label="Titles" className="flex w-full max-w-[56rem] flex-wrap content-center justify-center gap-[0.45rem]">
          {crew.map((a, i) => (
            <li
              key={a.playerId}
              className={`anim-rise-in flex items-center gap-[0.55rem] rounded-[0.7rem] border border-line bg-panel/90 px-[0.6rem] py-[0.35rem] text-left ${crew.length > 8 ? 'w-[18rem]' : 'w-[27rem]'}`}
              style={{ animationDelay: `${0.15 + i * 0.12}s` }}
            >
              <FishAvatar fish={a.fish} className="h-[1.9rem] w-[1.9rem] shrink-0" />
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-[0.85rem] font-bold">{a.player}</span>
                <span className="block truncate text-[0.8rem] font-black text-strong">{a.title}</span>
                {crew.length <= 8 && <span className="block text-[0.65rem] text-dim">{a.description}</span>}
              </span>
            </li>
          ))}
        </ul>
        </div>
        <Next label={nextLabel} onNext={props.onNext} />
      </main>
    )
  }

  const award = props.step.award
  return (
    <main className="spotlight flex h-full flex-col items-center justify-center px-[2rem] text-center">
      <p className="eyebrow text-[0.85rem]">{props.last ? 'And finally, the top score' : `Award ${props.number} of ${props.total}`}</p>
      <h1 className="anim-sink-in mt-[0.2rem] font-display text-[3.6rem] leading-none font-black tracking-tight text-strong">{award.title}</h1>
      <p className="mt-[0.6rem] max-w-[40rem] text-[1.15rem] leading-snug">{award.description}</p>

      <div className="mt-[1.4rem] flex h-[7.5rem] flex-col items-center justify-center" aria-live="polite">
        {revealed ? (
          <div className="anim-award-pop flex flex-col items-center gap-[0.3rem]">
            <FishAvatar fish={award.fish} className="anim-swim h-[4.6rem] w-[4.6rem]" />
            <p className="font-display text-[2rem] leading-none font-black">{award.player}</p>
          </div>
        ) : (
          <>
            <p className="text-[1.1rem] font-semibold text-dim">And it goes to…</p>
            <p className="mt-[0.5rem] flex gap-[0.5rem]" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <span key={i} className="drum-dot h-[1rem] w-[1rem] rounded-full bg-strong" style={{ animationDelay: `${i * 0.2}s` }} />
              ))}
            </p>
          </>
        )}
      </div>
      <Next label={nextLabel} onNext={props.onNext} />
    </main>
  )
}

/** Everyone's award on one screen, then Play again or New game. */
function Summary(props: { awards: readonly GivenAward[]; onPlayAgain: () => void; onNewGame: () => void }) {
  // The ceremony's order, top score first this time.
  const shown = ceremonySteps(props.awards)
    .flatMap((s) => (s.kind === 'crew' ? s.awards : [s.award]))
    .reverse()
  const columns = shown.length > 16 ? 'grid-cols-4' : shown.length > 8 ? 'grid-cols-3' : 'grid-cols-2'
  return (
    <main className="flex h-full flex-col items-center px-[2rem] pt-[1rem] pb-[0.6rem] text-center">
      <p className="eyebrow text-[0.8rem]">Game over</p>
      <h1 className="font-display text-[2.6rem] leading-none font-black tracking-tight">Thanks for playing!</h1>
      <div className="flex min-h-0 w-full flex-1 items-center justify-center py-[0.8rem]">
        <ul aria-label="Everyone’s awards" className={`grid w-full max-w-[56rem] gap-[0.35rem] ${columns}`}>
          {shown.map((a) => (
            <li key={a.playerId} className="flex items-center gap-[0.45rem] rounded-[0.6rem] border border-line bg-panel/90 px-[0.5rem] py-[0.25rem] text-left">
              <FishAvatar fish={a.fish} className="h-[1.5rem] w-[1.5rem] shrink-0" />
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-[0.72rem] font-bold">{a.player}</span>
                <span className="block truncate text-[0.7rem] font-black text-strong">{a.title}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex items-start justify-center gap-[1.2rem]">
        <div className="flex flex-col items-center gap-[0.25rem]">
          <Button variant="primary" size="xl" onClick={props.onPlayAgain}>
            <RotateCcw className="h-[1em] w-[1em]" aria-hidden="true" />
            Play again
          </Button>
          <p className="text-[0.7rem] text-dim">Same players, new questions</p>
        </div>
        <div className="flex flex-col items-center gap-[0.25rem]">
          <Button size="xl" onClick={props.onNewGame}>
            <DoorOpen className="h-[1em] w-[1em]" aria-hidden="true" />
            New game
          </Button>
          <p className="text-[0.7rem] text-dim">An empty room, for a new group</p>
        </div>
      </div>
    </main>
  )
}
