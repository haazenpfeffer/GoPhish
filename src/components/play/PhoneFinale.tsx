import { Award, Check, Clock, Flame, Lock, Target, Trophy, Users } from 'lucide-react'
import { type CSSProperties, type Ref, useEffect, useState } from 'react'
import type { PhoneState } from '../../net/protocol.ts'
import { DRUMROLL_MS } from '../../state/rules.ts'
import { onConsolation, SCORING } from '../../state/scoring.ts'
import { haptic, playGameOver, playLockIn } from '../../utils/sound.ts'
import { formatPoints } from '../ui/points.ts'
import { SupportLink } from '../ui/SupportLink.tsx'
import { ordinal } from './PhoneRound.tsx'

/**
 * The end of the game on the phone: the Final Catch wager, and during the
 * awards ceremony, this player's award (once the big screen has shown it)
 * with a few of their numbers.
 */

// ---- the Final Catch wager ----------------------------------------------------------

/** The slider's stops: nothing, then ten even steps up to the most this player may wager. */
const STOPS = Math.round(1 / SCORING.wagerStep)

export function PhoneWager(props: { state: PhoneState; headingRef: Ref<HTMLHeadingElement>; onWager: (amount: number) => void }) {
  const wager = props.state.wager
  const [stop, setStop] = useState(0)
  /** The wager this phone sent, until the host screen confirms it. */
  const [sent, setSent] = useState<number | null>(null)

  // Until the host screen confirms the wager, send it again every few seconds (a message lost
  // while the connection blinked must not leave the player without one).
  const unconfirmed = sent !== null && wager?.mine === null
  const { onWager } = props
  useEffect(() => {
    if (!unconfirmed || sent === null) return
    const timer = window.setInterval(() => onWager(sent), 2000)
    return () => window.clearInterval(timer)
  }, [unconfirmed, sent, onWager])

  if (!wager) return null
  const amount = Math.min(wager.max, Math.floor((wager.max * stop) / STOPS))
  const locked = wager.mine ?? sent
  // A low score (or none): the limit is the consolation amount everyone gets, not half their points.
  const consolation = onConsolation(wager.score)
  const presets = consolation
    ? [
        { label: 'Nothing', to: 0 },
        { label: formatPoints(Math.floor(wager.max / 2)), to: Math.round(STOPS / 2) },
        { label: formatPoints(wager.max), to: STOPS },
      ]
    : [
        { label: 'Nothing', to: 0 },
        { label: 'A quarter', to: Math.round(STOPS / 2) },
        { label: 'Half', to: STOPS },
      ]
  const of = wager.of

  const lock = () => {
    setSent(amount)
    playLockIn()
    haptic('success')
    props.onWager(amount)
  }

  return (
    <section className="flex flex-1 flex-col gap-4 py-4">
      <p className="eyebrow">Last question · Hard</p>
      <h1 ref={props.headingRef} tabIndex={-1} className="font-display text-5xl leading-none font-black tracking-tight outline-none">
        The Final Catch
      </h1>
      <p className="text-lg leading-snug">
        {consolation ? (
          <>You’re low on points, so you can wager up to {formatPoints(wager.max)} before you see the question.</>
        ) : (
          <>Wager up to half your points before you see the question.</>
        )}{' '}
        <span className="font-semibold text-legit">Right: you win your wager.</span>{' '}
        <span className="font-semibold text-phish">Wrong, or no answer: you lose it.</span>
      </p>
      <p className="rounded-2xl bg-raised px-4 py-2 text-center text-lg">
        You have <span className="font-black tabular-nums">{formatPoints(wager.score)}</span> points
      </p>

      {locked !== null ? (
        <div role="status" className="anim-rise-in flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <div className="flex h-20 w-20 items-center justify-center rounded-full bg-strong text-on-strong">
            <Lock className="h-10 w-10" aria-hidden="true" />
          </div>
          <p className="text-3xl font-black">Wager locked in</p>
          <p className="text-4xl font-black text-strong tabular-nums">{formatPoints(locked)}</p>
          <p className="text-dim">
            {wager.locked} of {of} wagers in. The question is coming up on the big screen.
          </p>
        </div>
      ) : wager.max === 0 ? (
        <div role="status" className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <p className="text-xl font-bold">No points to wager this time.</p>
          <p className="text-dim">You’ll play the Final Catch for the question’s points alone.</p>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-4">
          <div className="flex flex-col items-center gap-1">
            <label htmlFor="wager" className="font-semibold text-dim">
              Your wager
            </label>
            <output htmlFor="wager" className="text-5xl font-black text-strong tabular-nums" aria-live="polite">
              {formatPoints(amount)}
            </output>
          </div>
          <input
            id="wager"
            type="range"
            min={0}
            max={STOPS}
            step={1}
            value={stop}
            onChange={(e) => setStop(Number(e.target.value))}
            aria-valuetext={consolation ? `${formatPoints(amount)} points` : `${formatPoints(amount)} points, ${Math.round((stop * SCORING.wagerMax * 100) / STOPS)}% of your points`}
            className="wager-range h-12 w-full"
            style={{ '--fill': `${(stop / STOPS) * 100}%` } as CSSProperties}
          />
          <div className="grid grid-cols-3 gap-2">
            {presets.map((b) => (
              <button
                key={b.label}
                type="button"
                aria-pressed={stop === b.to}
                onClick={() => setStop(b.to)}
                className={`min-h-12 rounded-xl border px-2 font-bold ${stop === b.to ? 'border-strong bg-raised' : 'border-line bg-panel'}`}
              >
                {b.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={lock}
            className="mt-auto flex min-h-16 items-center justify-center gap-2 rounded-2xl bg-strong px-4 text-xl font-black text-on-strong shadow-lg active:scale-[0.98]"
          >
            <Lock className="h-6 w-6" aria-hidden="true" />
            Lock in my wager
          </button>
          <p className="text-center text-sm text-dim">Your wager is final once it’s locked in.</p>
        </div>
      )}
    </section>
  )
}

// ---- the awards -------------------------------------------------------------------------

export function PhoneEnding({ state, headingRef }: { state: PhoneState; headingRef: Ref<HTMLHeadingElement> }) {
  const ending = state.ending
  const award = ending?.award ?? null
  // The big screen plays a drumroll before showing a winner: wait as long, so this phone doesn't give it away.
  const [ready, setReady] = useState(false)
  const title = award?.title
  useEffect(() => {
    if (!title) return
    const timer = window.setTimeout(() => {
      setReady(true)
      playGameOver(true)
      haptic('score', 3)
    }, DRUMROLL_MS)
    return () => window.clearTimeout(timer)
  }, [title])
  if (!ending) return null
  const shown = award !== null && ready

  return (
    <section className="flex flex-1 flex-col items-center gap-4 py-6 text-center">
      {shown ? (
        <div className="anim-award-pop flex w-full flex-col items-center gap-2 rounded-3xl border border-strong bg-panel px-5 py-6">
          <Award className="h-16 w-16 text-strong" aria-hidden="true" />
          <p className="eyebrow">Your award</p>
          <h1 ref={headingRef} tabIndex={-1} className="font-display text-4xl leading-tight font-black tracking-tight text-strong outline-none">
            {award.title}
          </h1>
          <p className="text-lg leading-snug">{award.description}</p>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 py-4">
          <Trophy className="h-16 w-16 text-strong" aria-hidden="true" />
          <h1 ref={headingRef} tabIndex={-1} className="font-display text-4xl font-black tracking-tight outline-none">
            The awards
          </h1>
          <p className="text-lg text-dim">Eyes on the big screen. Everyone gets one, and yours is coming up.</p>
        </div>
      )}

      <div className="w-full rounded-2xl border border-line bg-panel p-4 text-left">
        <p className="eyebrow mb-2">Your game</p>
        <dl className="grid grid-cols-2 gap-3">
          {ending.rank !== null && ending.score !== null ? (
            <>
              <Stat Icon={Trophy} label="Final place" value={`${ordinal(ending.rank)} of ${ending.of}`} />
              <Stat Icon={Target} label="Points" value={formatPoints(ending.score)} />
            </>
          ) : (
            <Stat Icon={Users} label="This game" value="Played along (joined partway through)" wide />
          )}
          <Stat Icon={Check} label="Right answers" value={`${ending.stats.correct} of ${ending.stats.asked}`} />
          <Stat Icon={Flame} label="Longest streak" value={String(ending.stats.longestStreak)} />
          {ending.stats.avgSeconds !== null && <Stat Icon={Clock} label="Average time on a right answer" value={`${ending.stats.avgSeconds} ${ending.stats.avgSeconds === 1 ? 'second' : 'seconds'}`} wide />}
        </dl>
      </div>
      {ending.done && (
        <div className="mt-auto flex flex-col items-center gap-2">
          <p className="text-dim">Thanks for playing! The instructor can start another game from the big screen.</p>
          <SupportLink className="min-h-11 text-sm" />
        </div>
      )}
    </section>
  )
}

function Stat(props: { Icon: typeof Trophy; label: string; value: string; wide?: boolean }) {
  // Only a label and its value inside each pair, as screen readers expect; the icon sits in the label, drawn to the left.
  return (
    <div className={`relative pl-7 leading-tight ${props.wide ? 'col-span-2' : ''}`}>
      <dt className="text-sm text-dim">
        <props.Icon className="absolute top-1/2 left-0 h-5 w-5 -translate-y-1/2 text-strong" aria-hidden="true" />
        {props.label}
      </dt>
      <dd className="font-bold tabular-nums">{props.value}</dd>
    </div>
  )
}
