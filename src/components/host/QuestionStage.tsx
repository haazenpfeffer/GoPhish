import { Check, ChevronRight, CircleCheck, Flag, MessagesSquare, Pause, Play, Search, ShieldCheck, SkipForward, WifiOff } from 'lucide-react'
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef } from 'react'
import type { Card } from '../../state/deck.ts'
import { cardAnswer, cardContent, cardOptions, cardPrompt, placedRight, writtenLetter } from '../../state/deck.ts'
import type { Answer, Player } from '../../state/gameReducer.ts'
import { TYPE_INFO } from '../../questions/schema.ts'
import { Callouts, calloutsFor } from '../mockups/Callouts.tsx'
import { OptionTiles, optionsInView, QuestionView } from '../mockups/QuestionView.tsx'
import { Button } from '../ui/Button.tsx'
import { FishAvatar } from '../ui/FishAvatar.tsx'
import { LetterBadge } from '../ui/LetterBadge.tsx'
import { VERDICT_LOOK } from '../ui/Verdict.tsx'

/**
 * The host screen while a question is played, and then revealed. What the
 * room looks at fills the left: an email, raw headers, a pop-up, a story, or
 * (for URLs, rankings and plain questions) the options as big tiles.
 * The right holds the timer and who has answered, plus the five options when
 * the left is busy with an email or a pop-up; after time is up it holds how
 * the room answered, the tells and the why. The left stays put between the
 * two, so the reveal's callouts land on exactly what the room was just
 * looking at. With discussion points on, Next on the reveal pauses there for
 * the room to talk it over: the points themselves are only on the host
 * remote, for whoever runs the game, so the big screen just says so.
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
  /** This is the Final Catch, the question everyone wagered on. */
  finalCatch?: boolean
  /** The room is talking it over (after the reveal; the points are on the host remote). */
  talk?: boolean
  /** The next Next stops to talk it over. */
  talkNext?: boolean
  /**
   * Big view (V): while the question is up, the left gets most of the screen
   * and is drawn larger, and the answers are a small list beside the timer.
   * The reveal is drawn as usual, so the lesson has room.
   */
  big?: boolean
}) {
  const { card, revealed } = props
  const q = card.question
  const marks = revealed ? calloutsFor(q.tells) : new Map<string, number[]>()
  const prompt = cardPrompt(card)
  const options = cardOptions(card)
  // Five options that aren't on the left already are listed beside the timer.
  const listedBeside = TYPE_INFO[q.type].options === 'pick' && !optionsInView(q.type, q.content)
  const big = (props.big ?? false) && !revealed
  // Big view starts the left larger; either way it never shrinks below what the usual view allows
  // (five pictures take more room than one mock-up, so they may be drawn a little smaller).
  const base = big ? BIG_TEXT : USUAL_TEXT
  const smallest = ((q.content.pictures ? 0.72 : 0.875) * USUAL_TEXT) / base

  return (
    <main className="flex h-full flex-col px-[1.4rem] pt-[0.8rem] pb-[0.5rem]">
      <header className="pr-[9rem]">
        <p className="eyebrow text-[0.75rem]">
          Round {props.round.number} of {props.round.total} · {props.round.name} ·{' '}
          {props.finalCatch ? <span className="text-strong">The Final Catch</span> : `Question ${props.number} of ${props.count}`}
          {card.part && ` · Part ${card.part.number} of ${card.part.of}`}
        </p>
        <h1 className={`${prompt.length > 70 ? 'text-[1.3rem]' : 'text-[1.6rem]'} leading-tight font-black tracking-tight`}>{prompt}</h1>
      </header>

      <div className="mt-[0.5rem] flex min-h-0 flex-1 gap-[1.2rem]">
        <section aria-label={TYPE_INFO[q.type].label} data-big-view={big ? '' : undefined} className={`flex min-h-0 flex-col ${big ? 'min-w-0 flex-1' : 'w-[36rem] shrink-0'}`}>
          {/* Room above and to the left for the callouts' number badges. */}
          <FitBox fitKey={`${q.id}:${revealed}:${big}`} min={smallest} className="pt-[0.9rem] pl-[1.2rem]" style={{ fontSize: `${base}rem` }}>
            <Callouts marks={marks}>
              <QuestionView
                type={q.type}
                content={cardContent(card)}
                prompt={prompt}
                options={options}
                written={(id) => writtenLetter(card, id)}
                right={revealed ? cardAnswer(card) : null}
                part={card.part}
              />
            </Callouts>
          </FitBox>
        </section>

        <aside className={`flex min-h-0 flex-col ${big ? 'w-[15rem] shrink-0' : 'min-w-0 flex-1'}`}>
          {revealed ? (
            <RevealPanel
              card={card}
              answers={props.answers}
              playerCount={props.players.length}
              lastInRound={props.lastInRound}
              talking={props.talk ?? false}
              talkNext={!props.talk && (props.talkNext ?? false)}
              onNext={props.onNext}
            />
          ) : (
            <TimerPanel {...props} compact={listedBeside || big} narrow={big} fitKey={`${q.id}:options:${big}`}>
              {listedBeside && (
                // In big view the answers are small: everyone has them on their phone.
                <div className={`w-full ${big ? 'text-[0.72em]' : 'text-[0.9em]'}`}>
                  <OptionTiles options={options} />
                </div>
              )}
            </TimerPanel>
          )}
        </aside>
      </div>
    </main>
  )
}

/** The left's font size in rem: as usual, and in big view (about half as large again). */
const USUAL_TEXT = 0.95
const BIG_TEXT = 1.45

/**
 * A box that shrinks what's inside (a little, never below `min` of its size)
 * when it would otherwise run off the bottom: a long email still fits the
 * projector. Everything inside is sized in em, so one font size scales it all.
 */
function FitBox({ fitKey, min = 0.875, className = '', style, children }: { fitKey: string; min?: number; className?: string; style?: CSSProperties; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const fit = () => {
      const outer = box.current
      const content = inner.current
      if (!outer || !content) return
      // The room inside the box's own padding.
      const style = getComputedStyle(outer)
      const room = outer.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
      content.style.fontSize = '1em'
      let size = 1
      // Text rewraps as it shrinks, so the first guess can still be a little too big: try again, a few times at most.
      for (let tries = 0; tries < 4 && content.scrollHeight > room + 0.5 && size > min; tries++) {
        size = Math.max(min, (size * room) / content.scrollHeight - 0.005)
        content.style.fontSize = `${size}em`
      }
    }
    fit()
    // Fit again when the box changes size, when what's inside does (a long answer wrapping), and once the fonts
    // have loaded (text drawn in a stand-in font first can take a different amount of room).
    const watcher = new ResizeObserver(fit)
    if (box.current) watcher.observe(box.current)
    if (inner.current) watcher.observe(inner.current)
    let live = true
    void document.fonts?.ready.then(() => live && fit())
    return () => {
      live = false
      watcher.disconnect()
    }
  }, [fitKey, min])
  return (
    <div ref={box} data-fit-box={fitKey} className={`min-h-0 flex-1 overflow-hidden ${className}`} style={style}>
      <div ref={inner} data-fit-inner="">
        {children}
      </div>
    </div>
  )
}

// ---- while the timer runs ---------------------------------------------------------

/**
 * The timer, who has answered, and the instructor's buttons. `compact` makes
 * room for the five options (passed as children) under it.
 */
function TimerPanel(props: {
  players: readonly Player[]
  offline: ReadonlySet<string>
  answers: Readonly<Record<string, Answer>>
  msLeft: number | null
  limit: number
  paused: boolean
  compact?: boolean
  /** Big view's narrow column: fewer fish to a row. */
  narrow?: boolean
  /** Changes with each question, so the listed options are fitted again. */
  fitKey: string
  children?: ReactNode
  onPause: () => void
  onResume: () => void
  onSkip: () => void
  onNext: () => void
}) {
  const answered = props.players.filter((p) => props.answers[p.id]).length
  const compact = props.compact ?? false
  const narrow = props.narrow ?? false
  const count = (
    <p aria-live="polite" className="text-[1.1rem] font-bold">
      {answered} of {props.players.length} answered
    </p>
  )
  return (
    <section aria-label="Timer" className={`flex min-h-0 flex-1 flex-col items-center overflow-hidden ${compact ? 'gap-[0.5rem] pt-[0.3rem]' : 'gap-[0.7rem] pt-[0.6rem]'}`}>
      {compact ? (
        <div className="flex items-center gap-[0.9rem]">
          <TimerRing msLeft={props.msLeft ?? 0} limit={props.limit} paused={props.paused} small />
          {count}
        </div>
      ) : (
        <>
          <TimerRing msLeft={props.msLeft ?? 0} limit={props.limit} paused={props.paused} />
          {count}
        </>
      )}

      <ul aria-label="Players" className={`grid ${narrow ? 'grid-cols-8 gap-[0.2rem]' : compact ? 'grid-cols-12 gap-[0.2rem]' : 'grid-cols-6 gap-[0.35rem]'}`}>
        {props.players.map((p) => {
          const done = Boolean(props.answers[p.id])
          const away = props.offline.has(p.id)
          return (
            <li key={p.id} title={`${p.name}${done ? ': answered' : away ? ': offline' : ''}`} className="relative">
              <FishAvatar fish={p.fish} dim={!done} className={`${compact ? 'h-[1.4rem] w-[1.4rem]' : 'h-[2.2rem] w-[2.2rem]'} transition-opacity ${done ? '' : 'opacity-45'}`} />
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

      {/* Options listed here shrink a little, rather than spill, when long ones wrap onto a second line. */}
      {props.children && (
        <FitBox fitKey={props.fitKey} min={0.75} className="w-full text-[1rem]">
          {props.children}
        </FitBox>
      )}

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
function TimerRing({ msLeft, limit, paused, small = false }: { msLeft: number; limit: number; paused: boolean; small?: boolean }) {
  const seconds = Math.ceil(msLeft / 1000)
  const share = limit > 0 ? Math.min(1, msLeft / limit) : 0
  const r = 44
  const around = 2 * Math.PI * r
  const low = seconds <= 5 && !paused
  return (
    <div className={`relative ${small ? 'h-[4.6rem] w-[4.6rem]' : 'h-[7.2rem] w-[7.2rem]'}`} role="timer" aria-label={paused ? `Paused with ${seconds} seconds left` : `${seconds} seconds left`}>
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
        <span className={`font-display ${small ? 'text-[1.8rem]' : 'text-[2.6rem]'} leading-none font-black tabular-nums ${low ? 'text-phish' : ''}`}>{seconds}</span>
        {paused && <span className={`${small ? 'text-[0.55rem]' : 'text-[0.7rem]'} font-bold tracking-widest text-warn uppercase`}>Paused</span>}
      </div>
    </div>
  )
}

// ---- after time is up --------------------------------------------------------------

function RevealPanel(props: {
  card: Card
  answers: Readonly<Record<string, Answer>>
  playerCount: number
  lastInRound: boolean
  /** The room is talking it over: the points are on the host remote. */
  talking: boolean
  /** Next stops to talk it over. */
  talkNext: boolean
  onNext: () => void
}) {
  const { card } = props
  const q = card.question
  const answer = cardAnswer(card)
  const verdict = typeof answer === 'string' ? VERDICT_LOOK[answer] : undefined
  const legit = answer === 'legit'
  const tells = q.tells ?? []
  const heading = tellsHeading(q.type, legit, tells.length)

  return (
    <section aria-label="The answer" className="flex min-h-0 flex-1 flex-col gap-[0.5rem] overflow-hidden pt-[0.3rem]">
      {/* Everything here is sized in em, so a long "why" shrinks it a little instead of pushing Next off the screen. */}
      <FitBox fitKey={`${q.id}:answer`} min={0.75} className="text-[1rem]">
        <div className="flex flex-col gap-[0.55em]">
          {props.talking && (
            <p role="status" className="anim-rise-in flex items-center gap-[0.4em] self-start rounded-full border border-strong bg-panel px-[0.75em] py-[0.15em] text-[1.1em] font-black text-strong">
              <MessagesSquare className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
              Talk it over
            </p>
          )}
          {verdict && (
            <p className={`anim-rise-in flex items-center gap-[0.4em] self-start rounded-full px-[0.75em] py-[0.15em] text-[1.25em] font-black ${verdict.fill}`}>
              <verdict.Icon className="h-[1.2em] w-[1.2em]" aria-hidden="true" />
              It’s {verdict.label.toLowerCase()}
            </p>
          )}

          {Array.isArray(answer) ? (
            <RankResults card={card} answers={props.answers} playerCount={props.playerCount} />
          ) : (
            <AnswerBars card={card} answers={props.answers} playerCount={props.playerCount} />
          )}

          {tells.length > 0 && (
            <section aria-label={heading.text}>
              <h2 className="flex items-center gap-[0.35em] text-[0.8em] font-bold tracking-wide text-dim uppercase">
                <heading.Icon className="h-[1em] w-[1em]" aria-hidden="true" />
                {heading.text}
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
        {props.talkNext ? (
          <>
            <MessagesSquare className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
            Talk it over
          </>
        ) : (
          <>
            {props.lastInRound ? 'Leaderboard' : 'Next question'}
            <ChevronRight className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
          </>
        )}
      </Button>
    </section>
  )
}

/** The heading over the tells: what they are, for this kind of question. */
function tellsHeading(type: Card['question']['type'], legit: boolean, count: number) {
  if (legit) return { text: 'Why it checks out', Icon: ShieldCheck }
  if (type === 'which-url') return { text: 'How to read them', Icon: Search }
  if (type === 'header-hunt') return { text: 'What the headers show', Icon: Search }
  return { text: count === 1 ? 'The red flag' : 'Red flags', Icon: Flag }
}

/**
 * How the room answered: one bar per button, the right one marked with a
 * check and the words "Right answer". When the options are on the left
 * already, each bar names its option on one line; otherwise in full. (The
 * dead wrong option looks like any other wrong one: on purpose, the only sign
 * of it is the points a player loses.)
 */
function AnswerBars({ card, answers, playerCount }: { card: Card; answers: Readonly<Record<string, Answer>>; playerCount: number }) {
  const options = cardOptions(card)
  const answer = cardAnswer(card)
  const chosen = Object.values(answers)
  const short = optionsInView(card.question.type, card.question.content)
  return (
    <ul aria-label="How the room answered" className="flex flex-col gap-[0.3em]">
      {options.map((option, i) => {
        const count = chosen.filter((a) => a.choice === option.id).length
        const right = answer === option.id
        const look = VERDICT_LOOK[option.id]
        const icon = look ? <look.Icon className={`h-[1.1em] w-[1.1em] ${look.text}`} aria-hidden="true" /> : <LetterBadge id={option.id} className="text-[0.85em]" />
        return (
          <Bar
            key={option.id}
            index={i}
            count={count}
            of={playerCount}
            highlight={right}
            icon={icon}
            label={option.label}
            short={short || Boolean(look)}
          >
            {right && (
              <span className="flex items-center gap-[0.2em] text-[0.8em] text-strong">
                <CircleCheck className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
                Right answer
              </span>
            )}
          </Bar>
        )
      })}
      <NoAnswer count={Math.max(0, playerCount - chosen.length)} />
    </ul>
  )
}

/**
 * Rank-it: how close the room got. Players are counted by how many items
 * they put in the right place (three can't happen: with three in place, the
 * fourth is too). The right order itself is on the left.
 */
function RankResults({ card, answers, playerCount }: { card: Card; answers: Readonly<Record<string, Answer>>; playerCount: number }) {
  const placed = Object.values(answers).map((a) => placedRight(card, a.choice) ?? 0)
  const groups = [
    { n: 4, label: 'All four in place' },
    { n: 2, label: 'Two in place' },
    { n: 1, label: 'One in place' },
    { n: 0, label: 'None in place' },
  ]
  return (
    <div className="flex flex-col gap-[0.35em]">
      <ul aria-label="How the room ranked them" className="flex flex-col gap-[0.35em]">
        {groups.map((group, i) => (
          <Bar
            key={group.n}
            index={i}
            count={placed.filter((p) => p === group.n).length}
            of={playerCount}
            highlight={group.n === 4}
            icon={<span className="w-[1.1em] text-center font-display text-[1.1em] font-black">{group.n}</span>}
            label={group.label}
            short
          />
        ))}
        <NoAnswer count={Math.max(0, playerCount - placed.length)} />
      </ul>
      <p className="text-[0.75em] text-dim">Each item in its right place earns a quarter of the points.</p>
    </div>
  )
}

/** One bar of the room's answers: an icon, what it is, how many chose it, and the bar itself. */
function Bar(props: {
  index: number
  count: number
  of: number
  highlight: boolean
  icon: ReactNode
  label: string
  short: boolean
  children?: ReactNode
}) {
  const share = props.of > 0 ? props.count / props.of : 0
  return (
    <li className={`rounded-[0.5em] border px-[0.6em] py-[0.2em] ${props.highlight ? 'border-strong bg-raised' : 'border-line bg-panel/70'}`}>
      <div className="flex items-center gap-[0.4em] text-[0.85em] font-bold">
        {props.icon}
        <span className={`min-w-0 flex-1 leading-snug ${props.short ? 'truncate' : ''}`}>{props.label}</span>
        {props.children}
        <span className="shrink-0 tabular-nums">
          {props.count} <span className="font-normal text-dim">· {Math.round(share * 100)}%</span>
        </span>
      </div>
      <div className="mt-[0.15em] h-[0.4em] overflow-hidden rounded-full bg-matte" aria-hidden="true">
        <div
          className={`anim-bar-grow h-full rounded-full ${props.highlight ? 'bg-strong' : 'bg-edge'}`}
          style={{ width: `${share * 100}%`, animationDelay: `${props.index * 0.12}s` }}
        />
      </div>
    </li>
  )
}

function NoAnswer({ count }: { count: number }) {
  if (count === 0) return null
  return (
    <li className="text-[0.7em] text-dim">
      No answer: {count} {count === 1 ? 'player' : 'players'}
    </li>
  )
}
