import { LogOut, Pencil, RefreshCw, Volume2, VolumeX, WifiOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { PhoneState } from '../../net/protocol.ts'
import type { GuestStatus } from '../../net/useRoomGuest.ts'
import { MAX_PLAYERS, ROUND_LOOKS } from '../../state/rules.ts'
import { fishById } from '../../utils/avatars.ts'
import { cleanText, hasVisibleText, MAX_NAME_LENGTH, sameName } from '../../utils/names.ts'
import { isBlockedName } from '../../utils/profanity.ts'
import { useSoundSwitch } from '../../utils/useSoundSwitch.ts'
import { Button } from '../ui/Button.tsx'
import { FishAvatar } from '../ui/FishAvatar.tsx'
import { Scene } from '../ui/OceanLife.tsx'
import { FishPicker } from './FishPicker.tsx'
import { PhoneEnding, PhoneWager } from './PhoneFinale.tsx'
import { PhoneQuestion, PhoneReveal, PhoneStanding, type SendAnswer } from './PhoneRound.tsx'

/**
 * The phone once it is in a room: whatever the player needs right now. The
 * lobby ("You're in", with a way to change name or fish), a round's title
 * card, the answer buttons, the reveal, the leaderboard, the Final Catch
 * wager and the awards.
 *
 * Everything here comes from the snapshot the host screen sent (`state`).
 */
export function PlayGame(props: {
  state: PhoneState
  status: GuestStatus
  problem: string | null
  onRename: (name: string, fish: string) => void
  onAnswer: SendAnswer
  onWager: (amount: number) => void
  onReconnect: () => void
  onLeave: () => void
}) {
  const { state } = props
  const [editing, setEditing] = useState(false)
  const [soundOn, toggleSound] = useSoundSwitch()
  const heading = useRef<HTMLHeadingElement>(null)

  // Each new screen moves the focus to its heading, so a screen reader reads it out.
  const screenKey = `${state.phase}:${state.round?.number ?? 0}:${state.question?.n ?? 0}:${editing}:${state.ending?.award?.title ?? ''}`
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [screenKey])

  // The game started (or moved on) while the editor was open: close it.
  useEffect(() => {
    if (state.phase !== 'lobby') setEditing(false)
  }, [state.phase])

  const shaky = props.status === 'reconnecting' || props.status === 'connecting'
  const lost = props.status === 'failed'

  let body
  if (state.phase === 'lobby' && editing) {
    body = (
      <EditYou
        state={state}
        headingRef={heading}
        onCancel={() => setEditing(false)}
        onSave={(name, fish) => {
          props.onRename(name, fish)
          setEditing(false)
        }}
      />
    )
  } else if (state.phase === 'lobby') {
    body = (
      <section className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
        <FishAvatar fish={state.you.fish} className="anim-swim h-36 w-36" title={fishById(state.you.fish).name} />
        <h1 ref={heading} tabIndex={-1} className="text-4xl font-extrabold tracking-tight outline-none">
          You’re in, {state.you.name}!
        </h1>
        <p className="max-w-xs text-lg text-dim">Find your fish on the big screen. The game starts when the instructor says go.</p>
        <p className="rounded-full bg-raised px-4 py-1.5 font-semibold">
          {/* The room's limit only matters once it's nearly reached. */}
          {state.players.length >= MAX_PLAYERS - 4
            ? `${state.players.length} of ${MAX_PLAYERS} players here`
            : `${state.players.length} ${state.players.length === 1 ? 'player' : 'players'} here`}
        </p>
        <Button size="lg" className="mt-2" onClick={() => setEditing(true)}>
          <Pencil className="h-5 w-5" aria-hidden="true" />
          Change name or fish
        </Button>
      </section>
    )
  } else if (state.phase === 'question' && state.question) {
    body = <PhoneQuestion state={state} headingRef={heading} onAnswer={props.onAnswer} />
  } else if (state.phase === 'reveal' && state.reveal) {
    body = <PhoneReveal state={state} headingRef={heading} />
  } else if (state.phase === 'leaderboard') {
    body = <PhoneStanding state={state} headingRef={heading} />
  } else if (state.phase === 'wager' && state.wager) {
    body = <PhoneWager key={state.gameId} state={state} headingRef={heading} onWager={props.onWager} />
  } else if (state.phase === 'wager' && state.late) {
    // Joined partway through: no score, so nothing to wager. They still answer the Final Catch.
    body = (
      <section className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
        <p className="eyebrow">Last question · Hard</p>
        <h1 ref={heading} tabIndex={-1} className="font-display text-5xl leading-none font-black tracking-tight outline-none">
          The Final Catch
        </h1>
        <p className="max-w-xs text-lg text-dim">You’re playing along this game, so there’s no wager for you. Get ready to answer: the question is coming up.</p>
      </section>
    )
  } else if (state.phase === 'awards' && state.ending) {
    body = <PhoneEnding state={state} headingRef={heading} />
  } else if (state.phase === 'intro' && state.round) {
    const look = ROUND_LOOKS[state.round.tier]
    body = (
      <section className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
        <p className="eyebrow">
          Round {state.round.number} of {state.round.total}
        </p>
        <h1 ref={heading} tabIndex={-1} className="font-display text-5xl leading-none font-black tracking-tight outline-none">
          {state.round.name}
        </h1>
        <p className="flex flex-wrap items-center justify-center gap-2 text-lg">
          <span className="rounded-full bg-strong px-3 py-0.5 font-bold text-on-strong">{look.label}</span>
          <span className="text-dim">{look.depth}</span>
        </p>
        <p className="mt-6 text-xl font-semibold">Eyes on the big screen.</p>
        {!state.playing && <p className="text-dim">You’ll be dealt in from the next question.</p>}
      </section>
    )
  } else {
    body = (
      <section className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
        <h1 ref={heading} tabIndex={-1} className="text-3xl font-extrabold outline-none">
          Eyes on the big screen
        </h1>
      </section>
    )
  }

  return (
    <div className="flex flex-1 flex-col">
      {/* Top bar: who you are, the room, and a way out. */}
      <header className="flex items-center gap-3 border-b border-line py-2">
        <FishAvatar fish={state.you.fish} className="h-10 w-10 shrink-0" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate font-bold">{state.you.name}</p>
          <p className="text-sm text-dim">
            Room <span className="font-mono font-bold tracking-wider">{state.room}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={toggleSound}
          aria-pressed={soundOn}
          aria-label="Sound"
          title={soundOn ? 'Sound is on' : 'Sound is off'}
          className="flex min-h-12 min-w-12 items-center justify-center rounded-xl text-dim hover:text-ink"
        >
          {soundOn ? <Volume2 className="h-6 w-6" aria-hidden="true" /> : <VolumeX className="h-6 w-6" aria-hidden="true" />}
        </button>
        <Button variant="ghost" className="min-h-12" onClick={props.onLeave}>
          <LogOut className="h-5 w-5" aria-hidden="true" />
          Leave
        </Button>
      </header>

      <main className="flex flex-1 flex-col">
        {(shaky || lost) && (
          <div role="status" className="mt-3 flex items-center gap-3 rounded-xl border border-warn/60 bg-panel px-4 py-3 text-warn">
            <WifiOff className="h-5 w-5 shrink-0" aria-hidden="true" />
            <p className="flex-1 text-sm">{lost ? (props.problem ?? 'Lost the connection to the big screen.') : 'Reconnecting to the big screen…'}</p>
            {lost && (
              <Button size="md" className="min-h-12" onClick={props.onReconnect}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Reconnect
              </Button>
            )}
          </div>
        )}

        {/* Grayed while the line is down: what's shown may be out of date. */}
        <div className={`flex flex-1 flex-col transition-opacity ${shaky || lost ? 'opacity-50' : ''}`}>
          {/* Each new screen surfaces into view (a question and its answer are two screens here). */}
          <Scene key={`${state.phase}:${state.gameId}:${state.round?.number ?? 0}:${state.question?.n ?? 0}:${editing}`} className="flex flex-1 flex-col">
            {body}
          </Scene>
        </div>
      </main>
    </div>
  )
}

/** Change name or fish while waiting in the lobby. */
function EditYou(props: {
  state: PhoneState
  headingRef: React.RefObject<HTMLHeadingElement | null>
  onCancel: () => void
  onSave: (name: string, fish: string) => void
}) {
  const { state } = props
  const [name, setName] = useState(state.you.name)
  const [fish, setFish] = useState(state.you.fish)
  const others = state.players.filter((p) => p.id !== state.you.id)
  const taken = new Set(others.map((p) => p.fish))
  const cleanName = cleanText(name, MAX_NAME_LENGTH) ?? ''
  const problem =
    cleanName && isBlockedName(cleanName)
      ? 'That name isn’t allowed. Pick another one.'
      : others.some((p) => sameName(p.name, cleanName))
        ? 'Someone here already has that name. Pick another one.'
        : null
  const ready = hasVisibleText(cleanName) && !problem

  return (
    <form
      className="flex flex-1 flex-col gap-5 py-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) props.onSave(cleanName, fish)
      }}
    >
      <h1 ref={props.headingRef} tabIndex={-1} className="text-3xl font-extrabold tracking-tight outline-none">
        Change name or fish
      </h1>
      <div className="flex flex-col gap-2">
        <label htmlFor="edit-name" className="font-semibold">
          Your name
        </label>
        <input
          id="edit-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={MAX_NAME_LENGTH}
          autoComplete="nickname"
          aria-invalid={Boolean(problem)}
          aria-describedby={problem ? 'edit-name-problem' : undefined}
          className={`h-14 rounded-xl border bg-panel px-4 text-xl ${problem ? 'border-warn' : 'border-line'}`}
        />
        {problem && (
          <p id="edit-name-problem" role="alert" className="text-sm text-warn">
            {problem}
          </p>
        )}
      </div>
      <FishPicker value={fish} onChange={setFish} taken={taken} />
      <div className="sticky bottom-0 -mx-4 mt-auto flex gap-3 bg-gradient-to-t from-matte via-matte/95 to-transparent px-4 pt-4 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
        <Button size="lg" className="flex-1" onClick={props.onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="lg" className="flex-1" disabled={!ready}>
          Save
        </Button>
      </div>
    </form>
  )
}
