import { Check, CircleCheck, CircleDot, CircleX, Clock, Crown, Flag, Flame, Lock, MessagesSquare, Pause, PencilLine, Undo2, Users, ZoomIn } from 'lucide-react'
import { type ReactNode, type Ref, useEffect, useMemo, useState } from 'react'
import type { PhoneQuestion as Question, PhoneState } from '../../net/protocol.ts'
import { TYPE_INFO } from '../../questions/schema.ts'
import type { CardOption } from '../../state/deck.ts'
import { useClock } from '../../state/useClock.ts'
import { haptic, playLockIn, playResult } from '../../utils/sound.ts'
import { LetterBadge } from '../ui/LetterBadge.tsx'
import { UrlText } from '../ui/UrlText.tsx'
import { VERDICT_LOOK } from '../ui/Verdict.tsx'
import { LookCloser } from './LookCloser.tsx'
import { formatChange, formatPoints } from '../ui/points.ts'

/**
 * The phone during a round: the answer buttons while a question runs (with
 * "Locked in" once answered, and "Change answer" while the clock runs and
 * someone is still to answer), then whether you were right, and after the
 * round your place on the leaderboard.
 *
 * The buttons depend on the question: Phishing and Legit (with "Report it
 * anyway"), five lettered answers, or for rank-it four items tapped in order.
 * "Look closer" opens what the big screen shows, to read on the phone.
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


// ---- the question ---------------------------------------------------------------------

/**
 * Send an answer to question `n`: a button's id (with the report toggle), or
 * for rank-it (`rank`) every id from first to last, written together ("bdac").
 */
export type SendAnswer = (n: number, choice: string, report: boolean, rank: boolean) => void

export function PhoneQuestion(props: { state: PhoneState; headingRef: Ref<HTMLHeadingElement>; onAnswer: SendAnswer }) {
  const { state } = props
  const question = state.question
  const [report, setReport] = useState(false)
  const [closer, setCloser] = useState(false)
  /** The answer this phone sent last (the first, or a change), until the question moves on. */
  const [sent, setSent] = useState<{ n: number; choice: string; report: boolean; rank: boolean } | null>(null)
  /** "Change answer" was tapped: the buttons are back, and the answer given stays in until another is picked. */
  const [changing, setChanging] = useState(false)

  // A new question: the report toggle starts off again, and "Look closer" is shut.
  const n = question?.n ?? 0
  useEffect(() => {
    setReport(false)
    setCloser(false)
    setChanging(false)
  }, [n])

  // The countdown, from the time left when the snapshot arrived.
  const deadline = useMemo(() => (state.msLeft !== null && !state.paused ? Date.now() + state.msLeft : null), [state])
  const now = useClock(deadline !== null, 250)
  const msLeft = state.paused ? (state.msLeft ?? 0) : deadline === null ? 0 : Math.max(0, deadline - now)

  const pending = sent && sent.n === n ? sent : null
  // The answer this phone sent last, or (after a reload) the one the host screen has.
  const mine = pending ? { choice: pending.choice, report: pending.report } : state.mine
  const confirmed = !pending || (state.mine?.choice === pending.choice && state.mine.report === pending.report)

  // Until the host screen confirms the answer, send it again every few seconds: a message
  // lost while the connection blinked must not cost the player their answer.
  const unconfirmed = !confirmed && !state.paused && msLeft > 0
  const { onAnswer } = props
  useEffect(() => {
    if (!unconfirmed || !pending) return
    const timer = window.setInterval(() => onAnswer(pending.n, pending.choice, pending.report, pending.rank), 2000)
    return () => window.clearInterval(timer)
  }, [unconfirmed, pending, onAnswer])

  if (!question) return null
  const kind = TYPE_INFO[question.type].options
  const timeUp = msLeft <= 0 && !state.paused
  // An answer can be changed while the clock runs and someone is still to answer (once everyone
  // has, the answer comes up). It waits for the host screen to confirm the last one, so an
  // old answer sent again can't arrive after the new one.
  const canChange = Boolean(mine && state.playing && !timeUp && state.answered < state.players.length)
  const choosing = !mine || (changing && !timeUp)
  const answer = (choice: string) => {
    if (!choosing || state.paused || timeUp) return
    const choiceReport = kind === 'phish-or-legit' && report
    const rank = kind === 'order'
    setChanging(false)
    if (mine && mine.choice === choice && mine.report === choiceReport) return
    setSent({ n, choice, report: choiceReport, rank })
    playLockIn()
    haptic('success')
    onAnswer(n, choice, choiceReport, rank)
  }
  const startChange = () => {
    setReport(mine?.report ?? false)
    setChanging(true)
  }
  const keep = (
    <button
      type="button"
      onClick={() => setChanging(false)}
      className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 font-semibold transition-colors hover:bg-raised"
    >
      <Undo2 className="h-5 w-5" aria-hidden="true" />
      Keep my answer
    </button>
  )
  const hint = mine ? keep : <p className="text-dim">You can change it until time’s up.</p>
  const total = question.seconds * 1000
  const lookCloser = (
    <button
      type="button"
      onClick={() => setCloser(true)}
      className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 font-semibold transition-colors hover:bg-raised"
    >
      <ZoomIn className="h-5 w-5" aria-hidden="true" />
      Look closer
    </button>
  )

  return (
    <section className="flex flex-1 flex-col gap-4 py-4">
      <div className="flex items-start justify-between gap-3">
        {question.finalCatch ? (
          <p className="eyebrow pt-1 text-strong">
            The Final Catch
            {state.wager?.mine ? (
              <>
                {' '}
                <span className="whitespace-nowrap">· wager {formatPoints(state.wager.mine)}</span>
              </>
            ) : null}
            {question.part && <PartLabel part={question.part} />}
          </p>
        ) : (
          <p className="eyebrow pt-1">
            Question {question.number} of {question.count}
            {question.part && <PartLabel part={question.part} />}
          </p>
        )}
        <Countdown msLeft={msLeft} total={total} paused={state.paused} />
      </div>
      {/* Rank-it's heading is a size smaller: four items and the Undo row make it the tallest screen. */}
      <h1
        ref={props.headingRef}
        tabIndex={-1}
        className={`font-display ${question.prompt.length > 60 ? 'text-2xl' : question.prompt.length > 40 || kind === 'order' ? 'text-3xl' : 'text-4xl'} leading-tight font-black tracking-tight outline-none`}
      >
        {question.prompt}
      </h1>

      {state.paused && (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-warn/60 bg-panel px-4 py-3 font-semibold text-warn">
          <Pause className="h-5 w-5" aria-hidden="true" />
          Paused. Listen to the instructor.
        </p>
      )}

      {mine && !choosing ? (
        <>
          <LockedIn question={question} choice={mine.choice} report={mine.report} answered={state.answered} of={state.players.length} />
          <div className="flex flex-wrap justify-center gap-3">
            {canChange && (
              <button
                type="button"
                disabled={state.paused || !confirmed}
                onClick={startChange}
                className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 font-semibold transition-colors hover:bg-raised disabled:opacity-50"
              >
                <PencilLine className="h-5 w-5" aria-hidden="true" />
                Change answer
              </button>
            )}
            {lookCloser}
          </div>
          {canChange && <p className="text-center text-sm text-dim">Speed points count from your latest answer.</p>}
        </>
      ) : timeUp ? (
        <div role="status" className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <Clock className="h-16 w-16 text-dim" aria-hidden="true" />
          <p className="text-2xl font-bold">Time’s up</p>
          <p className="text-dim">The answer is coming up on the big screen.</p>
        </div>
      ) : !state.playing ? (
        <>
          <p className="text-lg text-dim">Watch this one on the big screen. You’re in from the next question.</p>
          <div className="flex">{lookCloser}</div>
        </>
      ) : kind === 'pick' ? (
        <>
          <div className="flex items-center justify-between gap-3">
            {hint}
            {lookCloser}
          </div>
          <OptionButtons options={question.options} mono={question.type === 'which-url'} disabled={state.paused} current={mine?.choice ?? null} onPick={answer} />
        </>
      ) : kind === 'order' ? (
        <RankPicker key={n} options={question.options} disabled={state.paused} lookCloser={lookCloser} keep={mine ? keep : null} onLock={answer} />
      ) : (
        <>
          <div className="flex items-center justify-between gap-3">
            {hint}
            {lookCloser}
          </div>
          <div className="flex flex-1 flex-col gap-4">
            {question.options.map((option) => {
              const look = VERDICT_LOOK[option.id]
              const current = mine?.choice === option.id
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={state.paused}
                  onClick={() => answer(option.id)}
                  className={`relative flex min-h-28 flex-1 items-center justify-center gap-4 rounded-3xl text-4xl font-black shadow-lg transition-transform active:scale-[0.98] disabled:opacity-50 ${look?.fill ?? 'bg-raised text-ink'} ${current ? CURRENT_RING : ''}`}
                >
                  {look && <look.Icon className="h-12 w-12" aria-hidden="true" />}
                  {option.label}
                  {current && <YourAnswerTag />}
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

      {closer && (
        <LookCloser question={question} countdown={<Countdown msLeft={msLeft} total={total} paused={state.paused} compact />} onClose={() => setCloser(false)} />
      )}
    </section>
  )
}

/** The ring around the answer already given, while the player is choosing another. */
const CURRENT_RING = 'ring-4 ring-strong ring-offset-2 ring-offset-matte'

/** A small tag on the answer already given, while the player is choosing another. */
function YourAnswerTag() {
  return <span className="absolute -top-2.5 right-3 rounded-full bg-strong px-2 py-0.5 text-xs font-black tracking-wide text-on-strong uppercase">Your answer</span>
}

/**
 * Five lettered answers, one tap each. Long answers get a smaller size, the same for all five.
 * `current`: the answer already given, marked while the player picks another.
 */
function OptionButtons(props: { options: readonly CardOption[]; mono: boolean; disabled: boolean; current: string | null; onPick: (id: string) => void }) {
  // Five buttons must fit one screen: longer answers (and web addresses, in a wider typewriter font) get a smaller size.
  const longest = Math.max(...props.options.map((o) => o.label.length))
  const size = props.mono ? (longest > 30 ? 'text-base' : 'text-lg') : longest > 50 ? 'text-base' : longest > 28 ? 'text-lg' : 'text-xl'
  return (
    <div className="flex flex-1 flex-col gap-2.5">
      {props.options.map((option) => (
        <button
          key={option.id}
          type="button"
          disabled={props.disabled}
          onClick={() => props.onPick(option.id)}
          className={`relative flex min-h-14 flex-1 items-center gap-3 rounded-2xl border border-line bg-raised px-4 py-2.5 text-left ${size} leading-snug font-bold shadow-lg transition-transform active:scale-[0.98] disabled:opacity-50 ${props.current === option.id ? CURRENT_RING : ''}`}
        >
          <LetterBadge id={option.id} className="text-2xl" />
          <span className="sr-only">{option.id.toUpperCase()}. </span>
          <span className={`min-w-0 ${props.mono ? 'font-mono [overflow-wrap:anywhere]' : ''}`}>{props.mono ? <UrlText text={option.label} /> : option.label}</span>
          {props.current === option.id && <YourAnswerTag />}
        </button>
      ))}
    </div>
  )
}

/**
 * Rank-it: tap the four items in order, first to last. Each tap numbers an
 * item; Undo takes back the last one; once all four are numbered, "Lock in"
 * sends the order. (Tapping, not dragging: dragging is unreliable on phones.)
 * `keep`, while changing an order already sent: a button to keep that one.
 */
function RankPicker(props: { options: readonly CardOption[]; disabled: boolean; lookCloser: ReactNode; keep: ReactNode; onLock: (order: string) => void }) {
  const [order, setOrder] = useState<string[]>([])
  const full = order.length === props.options.length
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        {props.keep ?? <p className="text-dim">Tap them in order, first to last.</p>}
        {props.lookCloser}
      </div>
      <div className="flex flex-1 flex-col gap-2">
        {props.options.map((option) => {
          const place = order.indexOf(option.id)
          const placed = place >= 0
          return (
            <button
              key={option.id}
              type="button"
              disabled={props.disabled || placed}
              onClick={() => setOrder([...order, option.id])}
              className={`flex min-h-16 flex-1 items-center gap-3 rounded-2xl border px-4 py-2.5 text-left text-lg leading-snug font-bold transition-transform active:scale-[0.98] ${
                placed ? 'border-strong bg-panel' : 'border-line bg-raised shadow-lg disabled:opacity-50'
              }`}
            >
              <span
                aria-hidden="true"
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-display text-2xl font-black ${
                  placed ? 'bg-strong text-on-strong' : 'border-2 border-dashed border-edge'
                }`}
              >
                {placed ? place + 1 : ''}
              </span>
              <LetterBadge id={option.id} className="text-xl" />
              {/* Read out as "C. The item, placed 1st": the number and letter here are only drawn. */}
              <span className="sr-only">{option.id.toUpperCase()}. </span>
              <span className="min-w-0">{option.label}</span>
              {placed && <span className="sr-only">, placed {ordinal(place + 1)}</span>}
            </button>
          )
        })}
      </div>
      <div className="flex gap-3">
        <button
          type="button"
          disabled={order.length === 0 || props.disabled}
          onClick={() => setOrder(order.slice(0, -1))}
          className="flex min-h-14 items-center gap-2 rounded-2xl border border-line bg-panel px-4 font-bold disabled:opacity-40"
        >
          <Undo2 className="h-5 w-5" aria-hidden="true" />
          Undo
        </button>
        <button
          type="button"
          disabled={!full || props.disabled}
          onClick={() => props.onLock(order.join(''))}
          className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-strong px-4 text-lg font-black text-on-strong shadow-lg disabled:border disabled:border-line disabled:bg-raised disabled:text-dim disabled:shadow-none"
        >
          <Lock className="h-5 w-5" aria-hidden="true" />
          {full ? 'Lock in this order' : `${order.length} of ${props.options.length} placed`}
        </button>
      </div>
    </>
  )
}

/** Seconds left, as a number and a shrinking bar (`compact`: a shorter bar). */
function Countdown({ msLeft, total, paused, compact = false }: { msLeft: number; total: number; paused: boolean; compact?: boolean }) {
  const seconds = Math.ceil(msLeft / 1000)
  const share = total > 0 ? Math.min(1, msLeft / total) : 0
  const low = seconds <= 5 && !paused
  return (
    <div className="flex items-center gap-2" role="timer" aria-label={paused ? `Paused, ${seconds} seconds left` : `${seconds} seconds left`}>
      <div className={`h-2.5 ${compact ? 'w-14' : 'w-24'} overflow-hidden rounded-full bg-matte`} aria-hidden="true">
        <div className={`h-full rounded-full transition-[width] duration-300 ease-linear ${low ? 'bg-phish' : 'bg-strong'}`} style={{ width: `${share * 100}%` }} />
      </div>
      <span className={`w-9 text-right font-display text-2xl font-black tabular-nums ${low ? 'text-phish' : ''}`} aria-hidden="true">
        {seconds}
      </span>
    </div>
  )
}

function LockedIn(props: { question: Question; choice: string; report: boolean; answered: number; of: number }) {
  return (
    <div role="status" className="anim-rise-in flex flex-1 flex-col items-center justify-center gap-4 text-center">
      <div className="flex h-20 w-20 items-center justify-center rounded-full bg-strong text-on-strong">
        <Check className="h-12 w-12" strokeWidth={3} aria-hidden="true" />
      </div>
      <p className="text-3xl font-black">Locked in</p>
      <ChoiceLabel
        options={props.question.options}
        choice={props.choice}
        rank={TYPE_INFO[props.question.type].options === 'order'}
        mono={props.question.type === 'which-url'}
      />
      {props.report && (
        <p className="flex items-center gap-1.5 text-dim">
          <Flag className="h-4 w-4" aria-hidden="true" />
          You’d report it
        </p>
      )}
      <p className="text-dim">
        {props.answered < props.of ? `${props.answered} of ${props.of} answered. Waiting for the rest…` : 'Everyone’s in. The answer is coming up.'}
      </p>
    </div>
  )
}

/**
 * An answer in words: a Phishing or Legit chip, a lettered answer, or (for
 * rank-it, `rank`) the items numbered from first to last. `yours`, for the
 * right order at the reveal: the player's own order, so each place shows
 * whether they had it.
 */
function ChoiceLabel({ options, choice, rank, mono, yours = null }: { options: readonly CardOption[]; choice: string; rank: boolean; mono: boolean; yours?: string | null }) {
  const label = (id: string) => options.find((o) => o.id === id)?.label ?? id
  if (rank) {
    return (
      <ol className="flex w-full flex-col gap-1.5 text-left">
        {[...choice].map((id, i) => {
          const had = yours ? yours[i] === id : null
          return (
            <li key={id} className="flex items-center gap-2 rounded-xl bg-raised px-3 py-2 font-semibold leading-snug">
              <span className="w-5 shrink-0 text-center font-display text-xl font-black text-strong">{i + 1}</span>
              <LetterBadge id={id} />
              <span className="sr-only">{id.toUpperCase()}. </span>
              <span className="min-w-0 flex-1">{label(id)}</span>
              {had === true && <CircleCheck className="h-5 w-5 shrink-0 text-legit" aria-label="You had this one" role="img" />}
              {had === false && <CircleX className="h-5 w-5 shrink-0 text-phish" aria-label="You had this one elsewhere" role="img" />}
            </li>
          )
        })}
      </ol>
    )
  }
  const look = VERDICT_LOOK[choice]
  return (
    <p className={`flex items-center gap-2 rounded-2xl px-5 py-1.5 text-left text-xl leading-snug font-bold ${look?.fill ?? 'bg-raised'}`}>
      {look ? <look.Icon className="h-6 w-6 shrink-0" aria-hidden="true" /> : <LetterBadge id={choice} />}
      {!look && <span className="sr-only">{choice.toUpperCase()}. </span>}
      {mono ? (
        <span className="min-w-0 font-mono [overflow-wrap:anywhere]">
          <UrlText text={label(choice)} />
        </span>
      ) : (
        <span className="min-w-0">{label(choice)}</span>
      )}
    </p>
  )
}

// ---- the reveal -----------------------------------------------------------------------

export function PhoneReveal({ state, headingRef }: { state: PhoneState; headingRef: Ref<HTMLHeadingElement> }) {
  const reveal = state.reveal
  // A sound and a buzz when the answer arrives: coins for right (more for a streak), a soft "aww" otherwise.
  // No sound for a question this phone didn't answer.
  const correct = reveal?.correct
  const partlyRight = correct === false && (reveal?.points ?? 0) > 0
  const streak = reveal?.streak ?? 0
  const revealed = reveal ? (state.question?.n ?? 0) : null
  useEffect(() => {
    if (revealed === null || correct === null || correct === undefined) return
    const coins = correct ? (streak >= 3 ? 3 : 2) : partlyRight ? 1 : 0
    playResult(coins)
    haptic(coins > 0 ? 'score' : 'error', coins)
    // Once per reveal: `revealed` is the question's number once its answer is in.
  }, [revealed])
  if (!reveal) return null

  const options = state.question?.options ?? []
  const type = state.question?.type ?? 'phish-or-legit'
  const rank = TYPE_INFO[type].options === 'order'
  // Rank-it with some items in place: not right, but worth some points.
  const partly = reveal.correct === false && reveal.points > 0
  const result =
    reveal.correct === true
      ? { Icon: CircleCheck, title: 'Correct!', className: 'text-legit' }
      : partly
        ? { Icon: CircleDot, title: 'Partly right', className: 'text-warn' }
        : reveal.correct === false
          ? { Icon: CircleX, title: 'Not this time', className: 'text-phish' }
          : { Icon: Clock, title: 'No answer', className: 'text-dim' }
  const hint =
    type !== 'phish-or-legit' ? 'The big screen has the details.' : reveal.answer === 'legit' ? 'The big screen shows why it checks out.' : 'The big screen shows the red flags.'

  return (
    <section className="anim-rise-in flex flex-1 flex-col items-center gap-4 py-6 text-center">
      <result.Icon className={`h-20 w-20 ${result.className}`} aria-hidden="true" />
      <h1 ref={headingRef} tabIndex={-1} className="font-display text-4xl font-black tracking-tight outline-none">
        {result.title}
      </h1>
      {state.late ? (
        // Joined partway through: playing along, so no points to show.
        <p className="text-lg text-dim">You’re playing along this game, without points.</p>
      ) : reveal.correct || partly ? (
        <p className="text-3xl font-black text-strong tabular-nums">
          {formatChange(reveal.points)}
          {reveal.wager !== null && reveal.wager !== 0 && <span className="block text-base font-semibold text-dim">for the answer</span>}
        </p>
      ) : reveal.points < 0 ? (
        // The dead wrong answer: nothing names it, the player just sees the points it cost.
        <p className="text-3xl font-black text-phish tabular-nums">{formatChange(reveal.points)}</p>
      ) : reveal.correct === false ? (
        // Wrong: no points. On the Final Catch the wager line below says what it cost instead.
        reveal.wager === null || reveal.wager === 0 ? <p className="text-3xl font-black text-dim tabular-nums">{formatPoints(0)} points</p> : null
      ) : (
        <p className="text-lg text-dim">Your answer didn’t arrive in time.</p>
      )}
      {reveal.wager !== null && reveal.wager !== 0 && (
        // The Final Catch: what the wager did, on top of the question's points.
        <p className={`anim-award-pop rounded-full px-5 py-1.5 text-xl font-black tabular-nums ${reveal.wager > 0 ? 'bg-legit text-on-legit' : 'bg-phish text-on-phish'}`}>
          {reveal.wager > 0 ? 'Wager won' : 'Wager lost'} {formatChange(reveal.wager)}
        </p>
      )}
      {rank && reveal.placed !== null && reveal.correct === false && (
        <p className="text-lg font-semibold">
          {reveal.placed === 0 ? 'None' : `${reveal.placed} of ${options.length}`} in the right place
        </p>
      )}
      {reveal.correct && reveal.streak >= 2 && (
        <p className="flex items-center gap-1.5 font-bold text-warn">
          <Flame className="h-5 w-5" aria-hidden="true" />
          {reveal.streak} in a row
        </p>
      )}

      <div className="mt-2 flex w-full flex-col items-center gap-2 rounded-2xl border border-line bg-panel p-4">
        <p className="eyebrow">{rank ? 'The right order' : 'The answer'}</p>
        <ChoiceLabel options={options} choice={reveal.answer} rank={rank} mono={type === 'which-url'} yours={rank ? reveal.yours : null} />
        <p className="text-left text-lg leading-snug">{reveal.why}</p>
      </div>
      {state.talking ? (
        // The discussion points are only on the host remote: the phone just says it's time to talk.
        <p role="status" className="anim-rise-in mt-auto flex items-center gap-2 font-semibold text-strong">
          <MessagesSquare className="h-5 w-5 shrink-0" aria-hidden="true" />
          Talk it over with the room.
        </p>
      ) : (
        <p className="mt-auto text-dim">{hint}</p>
      )}
    </section>
  )
}

// ---- the leaderboard ------------------------------------------------------------------

export function PhoneStanding({ state, headingRef }: { state: PhoneState; headingRef: Ref<HTMLHeadingElement> }) {
  const standing = state.standing
  if (state.late) {
    // Joined partway through: no place on the leaderboard this game.
    return (
      <section className="anim-rise-in flex flex-1 flex-col items-center justify-center gap-3 text-center">
        <Users className="h-16 w-16 text-strong" aria-hidden="true" />
        <h1 ref={headingRef} tabIndex={-1} className="font-display text-4xl font-black tracking-tight outline-none">
          Playing along
        </h1>
        <p className="max-w-xs text-lg text-dim">
          You joined partway through, so you’re not on the leaderboard this game. Keep answering: next game, you’re in from the start.
        </p>
      </section>
    )
  }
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
      <p className="mt-2 text-4xl font-black tabular-nums">
        {formatPoints(standing.score)} <span className="text-xl font-semibold text-dim">points</span>
      </p>
      {standing.gained !== 0 && (
        <p className={`font-bold ${standing.gained < 0 ? 'text-phish' : 'text-legit'}`}>{formatChange(standing.gained)} this round</p>
      )}
      <p className="mt-4 flex items-center gap-2 rounded-full bg-raised px-5 py-2 text-lg font-semibold">
        {standing.above ? (
          <>
            {formatPoints(standing.above.gap)} behind {standing.above.name}
          </>
        ) : (
          <>
            <Crown className="h-5 w-5 text-strong" aria-hidden="true" />
            {standing.rank === 1 && state.players.filter((p) => p.score === standing.score).length > 1
              ? standing.final
                ? 'Tied for first!'
                : 'Tied for the lead!'
              : standing.final
                ? 'You won!'
                : 'You’re in the lead!'}
          </>
        )}
      </p>
    </section>
  )
}

/** " · Part 2 of 3" for a story's cards, kept on one line (dot included) so it never breaks as "Part 2" and "of 3". */
function PartLabel({ part }: { part: { number: number; of: number } }) {
  return (
    <>
      {' '}
      <span className="whitespace-nowrap">
        · Part {part.number} of {part.of}
      </span>
    </>
  )
}
