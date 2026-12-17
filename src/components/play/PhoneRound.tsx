import { Check, CircleCheck, CircleX, Clock, Crown, Flag, Flame, Pause } from 'lucide-react'
import { type Ref, useEffect, useMemo, useState } from 'react'
import type { PhoneState } from '../../net/protocol.ts'
import { useClock } from '../../state/useClock.ts'
import { VERDICT_LOOK } from '../ui/Verdict.tsx'

/**
 * The phone during a round: the answer buttons while a question runs (with
 * "Locked in" after the first tap), then whether you were right, and after
 * the round your place on the leaderboard.
 *
 * Everything comes from the host screen's snapshot. The phone never knows
 * the answer before the reveal: it only learns it when the host screen sends it.
 */

/** "1st", "2nd", "3rd", "4th" … "11th", "21st". */
export function ordinal(n: number): string {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}

const points = (n: number) => n.toLocaleString('en-US')

// ---- the question ---------------------------------------------------------------------

export function PhoneQuestion(props: {
  state: PhoneState
  headingRef: Ref<HTMLHeadingElement>
  onAnswer: (n: number, choice: string, report: boolean) => void
}) {
  const { state } = props
  const question = state.question
  const [report, setReport] = useState(false)
  /** The answer this phone sent, until the host screen confirms it (or the question moves on). */
  const [sent, setSent] = useState<{ n: number; choice: string; report: boolean } | null>(null)

  // A new question: the report toggle starts off again.
  const n = question?.n ?? 0
  useEffect(() => setReport(false), [n])

  // The countdown, from the time left when the snapshot arrived.
  const deadline = useMemo(() => (state.msLeft !== null && !state.paused ? Date.now() + state.msLeft : null), [state])
  const now = useClock(deadline !== null, 250)
  const msLeft = state.paused ? (state.msLeft ?? 0) : deadline === null ? 0 : Math.max(0, deadline - now)

  const pending = sent && sent.n === n ? sent : null
  const mine = state.mine ?? (pending ? { choice: pending.choice, report: pending.report } : null)

  // Until the host screen confirms the answer, send it again every few seconds: a message
  // lost while the connection blinked must not cost the player their answer.
  const unconfirmed = Boolean(pending && !state.mine && !state.paused && msLeft > 0)
  const { onAnswer } = props
  useEffect(() => {
    if (!unconfirmed || !pending) return
    const timer = window.setInterval(() => onAnswer(pending.n, pending.choice, pending.report), 2000)
    return () => window.clearInterval(timer)
  }, [unconfirmed, pending, onAnswer])

  if (!question) return null
  const timeUp = msLeft <= 0 && !state.paused
  const answer = (choice: string) => {
    if (mine || state.paused || timeUp) return
    setSent({ n, choice, report })
    navigator.vibrate?.(20)
    onAnswer(n, choice, report)
  }

  return (
    <section className="flex flex-1 flex-col gap-4 py-4">
      <div className="flex items-center justify-between gap-3">
        <p className="eyebrow">
          Question {question.number} of {question.count}
        </p>
        <Countdown msLeft={msLeft} total={question.seconds * 1000} paused={state.paused} />
      </div>
      <h1 ref={props.headingRef} tabIndex={-1} className="font-display text-4xl leading-tight font-black tracking-tight outline-none">
        {question.prompt}
      </h1>

      {state.paused && (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-warn/60 bg-panel px-4 py-3 font-semibold text-warn">
          <Pause className="h-5 w-5" aria-hidden="true" />
          Paused. Listen to the instructor.
        </p>
      )}

      {mine ? (
        <LockedIn choice={mine.choice} report={mine.report} label={question.options.find((o) => o.id === mine.choice)?.label ?? mine.choice} answered={state.answered} of={state.players.length} />
      ) : timeUp ? (
        <div role="status" className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <Clock className="h-16 w-16 text-dim" aria-hidden="true" />
          <p className="text-2xl font-bold">Time’s up</p>
          <p className="text-dim">The answer is coming up on the big screen.</p>
        </div>
      ) : !state.playing ? (
        <p className="text-lg text-dim">Watch this one on the big screen. You’re in from the next question.</p>
      ) : (
        <>
          <p className="text-dim">Look at the big screen, then tap your answer. Your first tap is final.</p>
          <div className="flex flex-1 flex-col gap-4">
            {question.options.map((option) => {
              const look = VERDICT_LOOK[option.id]
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={state.paused}
                  onClick={() => answer(option.id)}
                  className={`flex min-h-28 flex-1 items-center justify-center gap-4 rounded-3xl text-4xl font-black shadow-lg transition-transform active:scale-[0.98] disabled:opacity-50 ${look?.fill ?? 'bg-raised text-ink'}`}
                >
                  {look && <look.Icon className="h-12 w-12" aria-hidden="true" />}
                  {option.label}
                </button>
              )
            })}
          </div>
          <button
            type="button"
            aria-pressed={report}
            disabled={state.paused}
            onClick={() => setReport(!report)}
            className={`flex min-h-14 items-center gap-3 rounded-2xl border px-4 py-2 text-left transition-colors disabled:opacity-50 ${
              report ? 'border-strong bg-raised' : 'border-line bg-panel'
            }`}
          >
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-2 ${report ? 'border-strong bg-strong text-on-strong' : 'border-edge'}`}>
              {report && <Check className="h-5 w-5" strokeWidth={3} aria-hidden="true" />}
            </span>
            <span className="leading-tight">
              <span className="flex items-center gap-1.5 font-bold">
                <Flag className="h-4 w-4" aria-hidden="true" />
                Report it anyway
              </span>
              <span className="text-sm text-dim">Would you send this one to IT? It doesn’t change your score.</span>
            </span>
          </button>
        </>
      )}
    </section>
  )
}

/** Seconds left, as a number and a shrinking bar. */
function Countdown({ msLeft, total, paused }: { msLeft: number; total: number; paused: boolean }) {
  const seconds = Math.ceil(msLeft / 1000)
  const share = total > 0 ? Math.min(1, msLeft / total) : 0
  const low = seconds <= 5 && !paused
  return (
    <div className="flex items-center gap-2" role="timer" aria-label={paused ? `Paused, ${seconds} seconds left` : `${seconds} seconds left`}>
      <div className="h-2.5 w-24 overflow-hidden rounded-full bg-matte" aria-hidden="true">
        <div className={`h-full rounded-full transition-[width] duration-300 ease-linear ${low ? 'bg-phish' : 'bg-strong'}`} style={{ width: `${share * 100}%` }} />
      </div>
      <span className={`w-9 text-right font-display text-2xl font-black tabular-nums ${low ? 'text-phish' : ''}`} aria-hidden="true">
        {seconds}
      </span>
    </div>
  )
}

function LockedIn(props: { choice: string; label: string; report: boolean; answered: number; of: number }) {
  const look = VERDICT_LOOK[props.choice]
  return (
    <div role="status" className="anim-rise-in flex flex-1 flex-col items-center justify-center gap-4 text-center">
      <div className="flex h-20 w-20 items-center justify-center rounded-full bg-strong text-on-strong">
        <Check className="h-12 w-12" strokeWidth={3} aria-hidden="true" />
      </div>
      <p className="text-3xl font-black">Locked in</p>
      <p className={`flex items-center gap-2 rounded-full px-5 py-1.5 text-xl font-bold ${look?.fill ?? 'bg-raised'}`}>
        {look && <look.Icon className="h-6 w-6" aria-hidden="true" />}
        {props.label}
      </p>
      {props.report && (
        <p className="flex items-center gap-1.5 text-dim">
          <Flag className="h-4 w-4" aria-hidden="true" />
          You’d report it
        </p>
      )}
      <p className="text-dim">
        {props.answered} of {props.of} answered. Waiting for the rest…
      </p>
    </div>
  )
}

// ---- the reveal -----------------------------------------------------------------------

export function PhoneReveal({ state, headingRef }: { state: PhoneState; headingRef: Ref<HTMLHeadingElement> }) {
  const reveal = state.reveal
  // A small buzz when the answer arrives: one for right, two for wrong.
  const correct = reveal?.correct
  const n = state.question?.n
  useEffect(() => {
    if (correct === true) navigator.vibrate?.(60)
    else if (correct === false) navigator.vibrate?.([40, 60, 40])
  }, [correct, n])
  if (!reveal) return null

  const look = VERDICT_LOOK[reveal.answer]
  const result =
    reveal.correct === true
      ? { Icon: CircleCheck, title: 'Correct!', className: 'text-legit' }
      : reveal.correct === false
        ? { Icon: CircleX, title: 'Not this time', className: 'text-phish' }
        : { Icon: Clock, title: 'No answer', className: 'text-dim' }

  return (
    <section className="anim-rise-in flex flex-1 flex-col items-center gap-4 py-6 text-center">
      <result.Icon className={`h-20 w-20 ${result.className}`} aria-hidden="true" />
      <h1 ref={headingRef} tabIndex={-1} className="font-display text-4xl font-black tracking-tight outline-none">
        {result.title}
      </h1>
      {reveal.correct ? (
        <p className="text-3xl font-black text-strong tabular-nums">+{points(reveal.points)}</p>
      ) : (
        <p className="text-lg text-dim">{reveal.correct === false ? 'No points this time.' : 'Your answer didn’t arrive in time.'}</p>
      )}
      {reveal.correct && reveal.streak >= 2 && (
        <p className="flex items-center gap-1.5 font-bold text-warn">
          <Flame className="h-5 w-5" aria-hidden="true" />
          {reveal.streak} in a row
        </p>
      )}

      <div className="mt-2 flex w-full flex-col items-center gap-2 rounded-2xl border border-line bg-panel p-4">
        <p className="text-sm font-bold tracking-wide text-dim uppercase">The answer</p>
        <p className={`flex items-center gap-2 rounded-full px-4 py-1 text-xl font-bold ${look?.fill ?? 'bg-raised'}`}>
          {look && <look.Icon className="h-6 w-6" aria-hidden="true" />}
          {reveal.answerLabel}
        </p>
        <p className="text-lg leading-snug">{reveal.why}</p>
      </div>
      <p className="mt-auto text-dim">{reveal.answer === 'legit' ? 'The big screen shows why it checks out.' : 'The big screen shows the red flags.'}</p>
    </section>
  )
}

// ---- the leaderboard ------------------------------------------------------------------

export function PhoneStanding({ state, headingRef }: { state: PhoneState; headingRef: Ref<HTMLHeadingElement> }) {
  const standing = state.standing
  if (!standing) {
    return (
      <section className="flex flex-1 flex-col items-center justify-center text-center">
        <h1 ref={headingRef} tabIndex={-1} className="text-3xl font-extrabold outline-none">
          Leaderboard on the big screen
        </h1>
      </section>
    )
  }
  return (
    <section className="anim-rise-in flex flex-1 flex-col items-center justify-center gap-3 text-center">
      <p className="eyebrow">{standing.final ? 'Final standings' : `After round ${state.round?.number ?? ''}`}</p>
      <h1 ref={headingRef} tabIndex={-1} className="font-display text-7xl leading-none font-black tracking-tight outline-none">
        {ordinal(standing.rank)}
      </h1>
      <p className="text-xl text-dim">of {standing.of}</p>
      <p className="mt-2 text-4xl font-black tabular-nums">{points(standing.score)}</p>
      {standing.gained > 0 && <p className="font-bold text-legit">+{points(standing.gained)} this round</p>}
      <p className="mt-4 flex items-center gap-2 rounded-full bg-raised px-5 py-2 text-lg font-semibold">
        {standing.above ? (
          <>
            {points(standing.above.gap)} behind {standing.above.name}
          </>
        ) : (
          <>
            <Crown className="h-5 w-5 text-strong" aria-hidden="true" />
            {standing.rank === 1 && state.players.filter((p) => p.score === standing.score).length > 1 ? 'Tied for the lead!' : 'You’re in the lead!'}
          </>
        )}
      </p>
    </section>
  )
}
