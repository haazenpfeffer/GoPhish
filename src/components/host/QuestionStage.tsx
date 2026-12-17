import { Check, ChevronRight, CircleCheck, Flag, Pause, Play, ShieldCheck, SkipForward, WifiOff } from 'lucide-react'
import { type ReactNode, useLayoutEffect, useRef } from 'react'
import type { Card } from '../../state/deck.ts'
import { cardAnswer, cardOptions, cardPrompt } from '../../state/deck.ts'
import type { Answer, Player } from '../../state/gameReducer.ts'
import { TYPE_INFO } from '../../questions/schema.ts'
import { Callouts, calloutsFor, Mark } from '../mockups/Callouts.tsx'
import { EmailMockup } from '../mockups/EmailMockup.tsx'
import { Button } from '../ui/Button.tsx'
import { FishAvatar } from '../ui/FishAvatar.tsx'
import { VERDICT_LOOK } from '../ui/Verdict.tsx'

/**
 * The host screen while a question is played, and then revealed. The lure
 * fills the left (an email mock-up in this build step); the right holds the
 * timer and who has answered, and after time is up the answers, the tells and
 * the why. The mock-up stays put between the two, so the reveal's callouts
 * land on exactly what the room was just looking at.
 */
export function QuestionStage(props: {
  card: Card
  round: { number: number; total: number; name: string }
  /** Which question of the round (from 1), and how many it has. */
  number: number
  count: number
  players: readonly Player[]
  offline: ReadonlySet<string>
  answers: Readonly<Record<string, Answer>>
  /** Answer time left (ms) and the full time; null once revealed. */
  msLeft: number | null
  limit: number
  paused: boolean
  revealed: boolean
  /** The last question of the round: "next" goes to the leaderboard. */
  lastInRound: boolean
  onPause: () => void
  onResume: () => void
  onSkip: () => void
  onNext: () => void
}) {
  const { card, revealed } = props
  const q = card.question
  const marks = revealed ? calloutsFor(q.tells) : new Map<string, number[]>()

  return (
    <main className="flex h-full flex-col px-[1.4rem] pt-[0.8rem] pb-[0.5rem]">
      <header className="pr-[9rem]">
        <p className="eyebrow text-[0.75rem]">
          Round {props.round.number} of {props.round.total} · {props.round.name} · Question {props.number} of {props.count}
        </p>
        <h1 className="text-[1.6rem] leading-tight font-black tracking-tight">{cardPrompt(card)}</h1>
      </header>

      <div className="mt-[0.5rem] flex min-h-0 flex-1 gap-[1.2rem]">
        <section aria-label={TYPE_INFO[q.type].label} className="flex min-h-0 w-[36rem] shrink-0 flex-col">
          {/* Room above and to the left for the callouts' number badges. */}
          <FitBox fitKey={`${q.id}:${revealed}`} className="pt-[0.9rem] pl-[1.2rem] text-[0.95rem]">
            <Callouts marks={marks}>
              {q.content.setup && (
                <Mark anchor="setup" as="p" className="mb-[0.6em] rounded-[0.5em] border border-line bg-panel/80 px-[0.8em] py-[0.4em] text-[0.95em] text-dim">
                  {q.content.setup}
                </Mark>
              )}
              {q.content.email && <EmailMockup email={q.content.email} />}
            </Callouts>
          </FitBox>
        </section>

        <aside className="flex min-h-0 min-w-0 flex-1 flex-col">
          {revealed ? (
            <RevealPanel card={card} answers={props.answers} playerCount={props.players.length} lastInRound={props.lastInRound} onNext={props.onNext} />
          ) : (
            <TimerPanel {...props} />
          )}
        </aside>
      </div>
    </main>
  )
}

/**
 * A box that shrinks what's inside (a little, never below `min` of its size)
 * when it would otherwise run off the bottom: a long email still fits the
 * projector. Everything inside is sized in em, so one font size scales it all.
 */
function FitBox({ fitKey, min = 0.875, className = '', children }: { fitKey: string; min?: number; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const fit = () => {
      const outer = box.current
      const content = inner.current
      if (!outer || !content) return
      content.style.fontSize = '1em'
      const natural = content.scrollHeight
      const room = outer.clientHeight
      content.style.fontSize = natural > room ? `${Math.max(min, room / natural)}em` : '1em'
    }
    fit()
    const watcher = new ResizeObserver(fit)
    if (box.current) watcher.observe(box.current)
    return () => watcher.disconnect()
  }, [fitKey, min])
  return (
    <div ref={box} data-fit-box={fitKey} className={`min-h-0 flex-1 overflow-hidden ${className}`}>
      <div ref={inner} data-fit-inner="">
        {children}
      </div>
    </div>
  )
}

// ---- while the timer runs ---------------------------------------------------------

function TimerPanel(props: {
  players: readonly Player[]
  offline: ReadonlySet<string>
  answers: Readonly<Record<string, Answer>>
  msLeft: number | null
  limit: number
  paused: boolean
  onPause: () => void
  onResume: () => void
  onSkip: () => void
  onNext: () => void
}) {
  const answered = props.players.filter((p) => props.answers[p.id]).length
  return (
    <section aria-label="Timer" className="flex min-h-0 flex-1 flex-col items-center gap-[0.7rem] overflow-hidden pt-[0.6rem]">
      <TimerRing msLeft={props.msLeft ?? 0} limit={props.limit} paused={props.paused} />
      <p aria-live="polite" className="text-[1.1rem] font-bold">
        {answered} of {props.players.length} answered
      </p>

      <ul aria-label="Players" className="grid grid-cols-6 gap-[0.35rem]">
        {props.players.map((p) => {
          const done = Boolean(props.answers[p.id])
          const away = props.offline.has(p.id)
          return (
            <li key={p.id} title={`${p.name}${done ? ': answered' : away ? ': offline' : ''}`} className="relative">
              <FishAvatar fish={p.fish} dim={!done} className={`h-[2.2rem] w-[2.2rem] transition-opacity ${done ? '' : 'opacity-45'}`} />
              <span className="sr-only">
                {p.name}
                {done ? ', answered' : away ? ', offline' : ', thinking'}
              </span>
              {done && (
                <span aria-hidden="true" className="anim-bob-up absolute -right-[0.15rem] -bottom-[0.1rem] flex h-[0.85rem] w-[0.85rem] items-center justify-center rounded-full bg-legit text-on-legit">
                  <Check className="h-[0.6rem] w-[0.6rem]" strokeWidth={3.5} />
                </span>
              )}
              {away && !done && (
                <WifiOff aria-hidden="true" className="absolute -right-[0.1rem] -bottom-[0.1rem] h-[0.7rem] w-[0.7rem] text-dim" />
              )}
            </li>
          )
        })}
      </ul>

      <div className="mt-auto flex flex-wrap justify-center gap-[0.4rem]">
        {props.paused ? (
          <Button size="slide" variant="primary" onClick={props.onResume}>
            <Play className="h-[1em] w-[1em]" aria-hidden="true" />
            Resume (Esc)
          </Button>
        ) : (
          <Button size="slide" onClick={props.onPause}>
            <Pause className="h-[1em] w-[1em]" aria-hidden="true" />
            Pause (Esc)
          </Button>
        )}
        <Button size="slide" onClick={props.onSkip}>
          <SkipForward className="h-[1em] w-[1em]" aria-hidden="true" />
          Skip (S)
        </Button>
        <Button size="slide" onClick={props.onNext}>
          <ChevronRight className="h-[1em] w-[1em]" aria-hidden="true" />
          Reveal now (Space)
        </Button>
      </div>
    </section>
  )
}

/** The countdown: a ring that empties, with the seconds in the middle. */
function TimerRing({ msLeft, limit, paused }: { msLeft: number; limit: number; paused: boolean }) {
  const seconds = Math.ceil(msLeft / 1000)
  const share = limit > 0 ? Math.min(1, msLeft / limit) : 0
  const r = 44
  const around = 2 * Math.PI * r
  const low = seconds <= 5 && !paused
  return (
    <div className="relative h-[7.2rem] w-[7.2rem]" role="timer" aria-label={paused ? `Paused with ${seconds} seconds left` : `${seconds} seconds left`}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="rgb(10 36 51 / 0.85)" stroke="var(--color-line)" strokeWidth="8" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={low ? 'var(--color-phish)' : 'var(--color-strong)'}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={around}
          strokeDashoffset={around * (1 - share)}
          className="timer-ring"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={`font-display text-[2.6rem] leading-none font-black tabular-nums ${low ? 'text-phish' : ''}`}>{seconds}</span>
        {paused && <span className="text-[0.7rem] font-bold tracking-widest text-warn uppercase">Paused</span>}
      </div>
    </div>
  )
}

// ---- after time is up --------------------------------------------------------------

function RevealPanel(props: { card: Card; answers: Readonly<Record<string, Answer>>; playerCount: number; lastInRound: boolean; onNext: () => void }) {
  const { card } = props
  const q = card.question
  const answer = cardAnswer(card)
  const right = Array.isArray(answer) ? answer.join('') : answer
  const verdict = VERDICT_LOOK[right]
  const legit = right === 'legit'
  const tells = q.tells ?? []

  return (
    <section aria-label="The answer" className="flex min-h-0 flex-1 flex-col gap-[0.5rem] overflow-hidden pt-[0.3rem]">
      {/* Everything here is sized in em, so a long "why" shrinks it a little instead of pushing Next off the screen. */}
      <FitBox fitKey={`${q.id}:answer`} min={0.8} className="text-[1rem]">
        <div className="flex flex-col gap-[0.55em]">
          {verdict && (
            <p className={`anim-rise-in flex items-center gap-[0.4em] self-start rounded-full px-[0.75em] py-[0.15em] text-[1.25em] font-black ${verdict.fill}`}>
              <verdict.Icon className="h-[1.2em] w-[1.2em]" aria-hidden="true" />
              It’s {verdict.label.toLowerCase()}
            </p>
          )}

          <AnswerBars card={card} answers={props.answers} playerCount={props.playerCount} />

          {tells.length > 0 && (
            <section aria-label={legit ? 'Why it checks out' : 'Red flags'}>
              <h2 className="flex items-center gap-[0.35em] text-[0.8em] font-bold tracking-wide text-dim uppercase">
                {legit ? <ShieldCheck className="h-[1em] w-[1em]" aria-hidden="true" /> : <Flag className="h-[1em] w-[1em]" aria-hidden="true" />}
                {legit ? 'Why it checks out' : tells.length === 1 ? 'The red flag' : 'Red flags'}
              </h2>
              <ol className="mt-[0.3em] flex flex-col gap-[0.35em]">
                {tells.map((tell, i) => (
                  <li key={i} className="anim-rise-in flex gap-[0.45em] text-[0.8em] leading-snug" style={{ animationDelay: `${0.25 + (i + 1) * 0.3}s` }}>
                    <span className="tell-number mt-[0.05em]">{i + 1}</span>
                    <span>{tell.text}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <p className="rounded-[0.6em] border border-strong/50 bg-panel/90 px-[0.8em] py-[0.5em] text-[0.85em] leading-snug">
            <span className="font-bold text-strong">The lesson: </span>
            {q.why}
          </p>
        </div>
      </FitBox>

      <Button variant="primary" size="xl" className="h-[2.1rem]! shrink-0 self-end text-[0.95rem]!" onClick={props.onNext}>
        {props.lastInRound ? 'Leaderboard' : 'Next question'}
        <ChevronRight className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
      </Button>
    </section>
  )
}

/** How the room answered: one bar per button, the right one marked with a check and the words "Right answer". */
function AnswerBars({ card, answers, playerCount }: { card: Card; answers: Readonly<Record<string, Answer>>; playerCount: number }) {
  const options = cardOptions(card)
  const answer = cardAnswer(card)
  const chosen = Object.values(answers)
  const none = Math.max(0, playerCount - chosen.length)
  return (
    <ul aria-label="How the room answered" className="flex flex-col gap-[0.35em]">
      {options.map((option, i) => {
        const count = chosen.filter((a) => a.choice === option.id).length
        const share = playerCount > 0 ? count / playerCount : 0
        const right = Array.isArray(answer) ? false : answer === option.id
        const look = VERDICT_LOOK[option.id]
        return (
          <li key={option.id} className={`rounded-[0.5em] border px-[0.6em] py-[0.25em] ${right ? 'border-strong bg-raised' : 'border-line bg-panel/70'}`}>
            <div className="flex items-center gap-[0.4em] text-[0.85em] font-bold">
              {look ? <look.Icon className={`h-[1.1em] w-[1.1em] ${look.text}`} aria-hidden="true" /> : <span>{option.id.toUpperCase()}.</span>}
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              {right && (
                <span className="flex items-center gap-[0.2em] text-[0.8em] text-strong">
                  <CircleCheck className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
                  Right answer
                </span>
              )}
              <span className="tabular-nums">
                {count} <span className="font-normal text-dim">· {Math.round(share * 100)}%</span>
              </span>
            </div>
            <div className="mt-[0.2em] h-[0.45em] overflow-hidden rounded-full bg-matte" aria-hidden="true">
              <div
                className={`anim-bar-grow h-full rounded-full ${right ? 'bg-strong' : 'bg-edge'}`}
                style={{ width: `${share * 100}%`, animationDelay: `${i * 0.12}s` }}
              />
            </div>
          </li>
        )
      })}
      {none > 0 && (
        <li className="text-[0.7em] text-dim">
          No answer: {none} {none === 1 ? 'player' : 'players'}
        </li>
      )}
    </ul>
  )
}
