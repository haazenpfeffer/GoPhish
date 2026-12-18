import { ChevronRight, CircleStop, LogOut, MessageCircleQuestionMark, Pause, Play, SkipForward, Volume2, VolumeX, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { PROTOCOL_VERSION } from '../../net/protocol.ts'
import type { ControlAction, RemoteState } from '../../net/remote.ts'
import { isRoomCode } from '../../net/roomApi.ts'
import { useRoomGuest } from '../../net/useRoomGuest.ts'
import { Announcer, useAnnouncer } from '../../state/useAnnouncer.tsx'
import { useClock } from '../../state/useClock.ts'
import { useStayAwake } from '../../state/useStayAwake.ts'
import { MAX_PLAYERS } from '../../state/rules.ts'
import { codeInRemotePath } from '../../utils/joinAddress.ts'
import { loadRemoteIdentity } from '../../utils/storage.ts'
import { Button } from '../ui/Button.tsx'
import { FishAvatar } from '../ui/FishAvatar.tsx'
import { Modal } from '../ui/Modal.tsx'
import { OceanLife } from '../ui/OceanLife.tsx'
import { Toggle } from '../ui/Toggle.tsx'
import { formatPoints } from '../ui/points.ts'

/** The room code in the address (/remote/BCDF), if there is a good one. */
function codeFromAddress(): string | null {
  const code = codeInRemotePath(window.location.pathname)
  return isRoomCode(code) ? code : null
}

/**
 * The one-time pairing key, from the address's "#" part. It is read once and
 * wiped from the address bar straight away, so it isn't left in the browser's
 * history or shared by accident with the page's address.
 */
function takeKey(): string {
  const key = window.location.hash.slice(1)
  if (window.location.hash) window.history.replaceState(null, '', window.location.pathname)
  return /^[A-Za-z0-9_-]{16,64}$/.test(key) ? key : ''
}

/** How long a "tap again to confirm" button waits for the second tap. */
const CONFIRM_MS = 3000

/**
 * The host remote: the instructor's own phone, paired with the host screen by
 * the QR code in its Host remote window (src/net/remote.ts). It shows where
 * the game is, the answer once the room has seen it, and the discussion
 * points, and runs the game: next, pause, skip, discussion points, sound,
 * ending the game, and the choice after the awards.
 *
 * Like the phone screen, this page holds no questions: it only shows what the
 * host screen sends (scripts/check-phone-bundle.ts checks this after every build).
 */
export default function RemoteApp() {
  const [code] = useState(codeFromAddress)
  const [key] = useState(takeKey)
  const guest = useRoomGuest()
  const { joinAsRemote, send, retry, leave } = guest
  const [signedOut, setSignedOut] = useState(false)
  const { said, say } = useAnnouncer()
  useStayAwake()

  // Pair with the key from the QR code, or come back with the token saved when this phone paired before.
  // The empty list means "once, when the page opens".
  const pairedBefore = code !== null && loadRemoteIdentity().room === code
  useEffect(() => {
    if (code && (key || pairedBefore)) joinAsRemote(code, key)
  }, [])

  const view = guest.remote
  const connected = guest.status === 'online' && view !== null
  const control = (action: ControlAction, extra: { at?: string; id?: string } = {}) => send({ v: PROTOCOL_VERSION, t: 'control', action, ...extra })

  // "Connected" is said aloud once, when the host screen first answers.
  const greeted = useRef(false)
  useEffect(() => {
    if (!connected || greeted.current) return
    greeted.current = true
    say('Host remote connected.')
  }, [connected, say])

  let body
  if (signedOut) {
    body = (
      <Notice title="Remote disconnected">
        This phone is no longer the host remote. To use it again, open Host remote on the host screen (the phone button at the top right) and scan the new code.
      </Notice>
    )
  } else if (!code || (!key && !pairedBefore)) {
    body = (
      <Notice title="Scan the code on the host screen">
        On the host screen, click the phone button at the top right to open Host remote, then scan its QR code with this phone’s camera.
      </Notice>
    )
  } else if (view && guest.status !== 'refused' && guest.status !== 'idle') {
    body = (
      <Controls
        view={view}
        status={guest.status}
        problem={guest.problem}
        control={control}
        onRetry={retry}
        onSignOut={() => {
          leave()
          setSignedOut(true)
        }}
      />
    )
  } else if (guest.status === 'refused' || guest.status === 'failed') {
    body = (
      <Notice title={guest.status === 'refused' ? 'This remote can’t connect' : 'Couldn’t reach the host screen'}>
        {guest.problem}
        {guest.status === 'failed' && (
          <Button variant="primary" size="lg" className="mt-5" onClick={retry}>
            Try again
          </Button>
        )}
      </Notice>
    )
  } else {
    body = (
      <main className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-line border-t-strong" aria-hidden="true" />
        <h1 className="text-xl font-bold">Connecting to room {code}…</h1>
        <p className="text-dim">This takes a few seconds.</p>
      </main>
    )
  }

  return (
    <div className="ocean relative min-h-dvh text-ink">
      <OceanLife few />
      <div
        className="relative mx-auto flex min-h-dvh max-w-md flex-col px-4"
        style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))', paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
      >
        {body}
      </div>
      <Announcer text={said} />
    </div>
  )
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
      <p className="eyebrow">Host remote</p>
      <h1 className="text-2xl font-bold">{title}</h1>
      <div className="flex max-w-sm flex-col items-center text-dim">{children}</div>
    </main>
  )
}

/** The remote once it is connected: where the game is, and the buttons that run it. */
function Controls(props: {
  view: RemoteState
  status: string
  problem: string | null
  control: (action: ControlAction, extra?: { at?: string; id?: string }) => void
  onRetry: () => void
  onSignOut: () => void
}) {
  const { view, control } = props
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  // A button tapped on this view waits for the host screen's next one, so a double tap never sends twice.
  // (Any new view frees it: switching discussion points off can bring back an earlier step. The host
  // screen ignores a tap meant for a step it has left, so a late one can't move the game on twice.)
  const [sentOn, setSentOn] = useState<RemoteState | null>(null)
  const busy = sentOn === view
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [view.phase])

  // The countdown runs here between views, from the time left when the view arrived.
  const [arrived, setArrived] = useState(() => Date.now())
  useEffect(() => setArrived(Date.now()), [view])
  const ticking = view.phase === 'question' && view.msLeft !== null && !view.paused
  const now = useClock(ticking, 250)
  const msLeft = view.msLeft === null ? null : view.paused ? view.msLeft : Math.max(0, view.msLeft - (now - arrived))

  const shaky = props.status === 'reconnecting' || props.status === 'connecting'
  const lost = props.status === 'failed'
  const inGame = view.phase !== 'lobby'

  const next = () => {
    setSentOn(view)
    control('next', { at: view.step })
  }

  return (
    <div className="flex flex-1 flex-col gap-4 pb-2">
      {/* Top bar: what this is, the room, the host screen's sound, and a way out. */}
      <header className="flex items-center gap-3 border-b border-line py-2">
        <div className="min-w-0 flex-1 leading-tight">
          <p className="font-bold">Host remote</p>
          <p className="text-sm text-dim">
            Room <span className="font-mono font-bold tracking-wider">{view.room}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => control(view.muted ? 'sound-on' : 'sound-off')}
          aria-pressed={!view.muted}
          aria-label="Sound on the host screen"
          title={view.muted ? 'Host screen sound is off' : 'Host screen sound is on'}
          className="flex min-h-12 min-w-12 items-center justify-center rounded-xl text-dim hover:text-ink"
        >
          {view.muted ? <VolumeX className="h-6 w-6" aria-hidden="true" /> : <Volume2 className="h-6 w-6" aria-hidden="true" />}
        </button>
        <Button variant="ghost" className="min-h-12" onClick={() => setConfirmSignOut(true)}>
          <LogOut className="h-5 w-5" aria-hidden="true" />
          Disconnect
        </Button>
      </header>

      {(shaky || lost) && (
        <div role="status" className="flex items-center gap-3 rounded-xl border border-warn/60 bg-panel px-4 py-3 text-warn">
          <p className="flex-1 text-sm">{lost ? (props.problem ?? 'Lost the connection to the host screen.') : 'Reconnecting to the host screen…'}</p>
          {lost && (
            <Button size="md" className="min-h-12" onClick={props.onRetry}>
              Reconnect
            </Button>
          )}
        </div>
      )}

      <main className={`flex flex-1 flex-col gap-4 transition-opacity ${shaky || lost ? 'opacity-50' : ''}`}>
        <section className="flex flex-col gap-2">
          <p className="eyebrow">{where(view)}</p>
          <h1 ref={heading} tabIndex={-1} className="text-3xl leading-tight font-black tracking-tight outline-none">
            {title(view)}
          </h1>
          {view.question && view.phase === 'question' && (
            <>
              <p className="text-lg leading-snug [overflow-wrap:anywhere]">{view.question.prompt}</p>
              <p className="flex items-center gap-3 text-lg">
                <span className={`font-display text-4xl font-black tabular-nums ${msLeft !== null && msLeft <= 5000 && !view.paused ? 'text-phish' : ''}`}>
                  {msLeft === null ? '' : Math.ceil(msLeft / 1000)}
                </span>
                <span className="text-dim">{view.paused ? 'seconds left, paused' : 'seconds left'}</span>
              </p>
              <p className="font-semibold">
                {view.answered} of {view.of} answered
              </p>
              {view.paused && (
                <p role="status" className="flex items-center gap-2 rounded-xl border border-warn/60 bg-panel px-4 py-3 font-semibold text-warn">
                  <Pause className="h-5 w-5 shrink-0" aria-hidden="true" />
                  Paused on every screen. Resume when the room is ready.
                </p>
              )}
            </>
          )}
          {view.phase === 'lobby' && view.note && <p className="text-dim">{view.note}</p>}
          {view.wager && (
            <p className="text-lg">
              {view.wager.locked} of {view.wager.of} have wagered.
            </p>
          )}
        </section>

        {view.reveal && (
          <section aria-label="The answer" className="flex flex-col gap-2 rounded-2xl border border-line bg-panel p-4">
            <p className="eyebrow">The answer</p>
            <p className="text-xl leading-snug font-bold [overflow-wrap:anywhere] text-strong">{view.reveal.answer}</p>
            <p className="font-semibold">
              {view.reveal.right} of {view.reveal.answered} got it right
            </p>
            {!view.discuss && <p className="leading-snug [overflow-wrap:anywhere] text-dim">{view.reveal.why}</p>}
          </section>
        )}

        {view.discuss && (
          // Read them out from here while walking the room.
          <section aria-label="Discussion points" className="flex flex-col gap-3 rounded-2xl border border-strong/60 bg-raised p-4">
            <h2 className="text-xl font-black">Talk it over</h2>
            <ul className="flex flex-col gap-3">
              {view.discuss.map((point, i) => (
                <li key={i} className="flex gap-2.5 text-xl leading-snug font-semibold">
                  <MessageCircleQuestionMark className="mt-1 h-6 w-6 shrink-0 text-strong" aria-hidden="true" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {(view.phase === 'lobby' || view.phase === 'leaderboard' || view.phase === 'awards') && <PlayerList view={view} control={control} />}

        <div className="mt-auto flex flex-col gap-3">
          {view.phase === 'question' && (
            <div className="grid grid-cols-2 gap-3">
              {view.paused ? (
                <Button variant="primary" size="lg" onClick={() => control('resume')}>
                  <Play className="h-5 w-5" aria-hidden="true" />
                  Resume
                </Button>
              ) : (
                <Button size="lg" onClick={() => control('pause')}>
                  <Pause className="h-5 w-5" aria-hidden="true" />
                  Pause
                </Button>
              )}
              <ConfirmButton
                label="Skip"
                confirm="Sure? Tap again"
                icon={<SkipForward className="h-5 w-5" aria-hidden="true" />}
                onConfirm={() => {
                  setSentOn(view)
                  control('skip', { at: view.step })
                }}
                disabled={busy}
              />
            </div>
          )}

          {view.awardsDone ? (
            <div className="grid grid-cols-2 gap-3">
              <Button variant="primary" size="lg" onClick={() => control('play-again')}>
                Play again
              </Button>
              <Button size="lg" onClick={() => control('new-game')}>
                New game
              </Button>
            </div>
          ) : (
            view.next && (
              <Button variant="primary" size="xl" className="w-full" onClick={next} disabled={busy}>
                {view.next}
                <ChevronRight className="h-6 w-6" aria-hidden="true" />
              </Button>
            )
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Toggle quiet on={view.discussOn} label="Discussion points" onChange={(on) => control(on ? 'discuss-on' : 'discuss-off')} className="min-h-12 text-base" />
            {/* Once the awards are done, Play again and New game above are the ways on. */}
            {inGame && !view.awardsDone && (
              <Button size="md" className="min-h-12" onClick={() => setConfirmEnd(true)}>
                <CircleStop className="h-4 w-4" aria-hidden="true" />
                End game
              </Button>
            )}
          </div>
        </div>
      </main>

      {confirmEnd && (
        <Modal
          title="End this game?"
          onClose={() => setConfirmEnd(false)}
          footer={
            <>
              <Button onClick={() => setConfirmEnd(false)} data-autofocus="">
                Keep playing
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setConfirmEnd(false)
                  control('end')
                }}
              >
                End game
              </Button>
            </>
          }
        >
          <p>Everyone goes back to the lobby and the scores are cleared. Phones stay connected for the next game.</p>
        </Modal>
      )}
      {confirmSignOut && (
        <Modal
          title="Stop using this phone as the remote?"
          onClose={() => setConfirmSignOut(false)}
          footer={
            <>
              <Button onClick={() => setConfirmSignOut(false)} data-autofocus="">
                Keep it
              </Button>
              <Button variant="primary" onClick={props.onSignOut}>
                Disconnect
              </Button>
            </>
          }
        >
          <p>The game carries on from the host screen. To use a remote again, open Host remote on the host screen and scan the new code.</p>
        </Modal>
      )}
    </div>
  )
}

/** The line above the heading: where in the game this is. */
function where(view: RemoteState): string {
  if (view.phase === 'lobby') return 'Lobby'
  if (view.phase === 'awards' || !view.round) return 'Game over'
  return `Round ${view.round.number} of ${view.round.total} · ${view.round.name}`
}

/** The heading: what the host screen shows right now. */
function title(view: RemoteState): string {
  const q = view.question
  switch (view.phase) {
    case 'lobby':
      return `${view.players.length} of ${MAX_PLAYERS} players`
    case 'intro':
      return view.round?.name ?? 'Next round'
    case 'question':
    case 'reveal': {
      if (!q) return 'Question'
      const name = q.finalCatch ? 'The Final Catch' : `Question ${q.number} of ${q.count}`
      return q.part ? `${name} · Part ${q.part.number} of ${q.part.of}` : name
    }
    case 'leaderboard':
      return 'Leaderboard'
    case 'wager':
      return 'The Final Catch: wagers'
    case 'awards':
      return view.awardsDone ? 'Final scores' : 'The awards'
  }
}

/** Who is here: in the lobby, with a way to remove someone (two taps); later, best first with their points. */
function PlayerList({ view, control }: { view: RemoteState; control: (action: ControlAction, extra?: { id?: string }) => void }) {
  const lobby = view.phase === 'lobby'
  if (view.players.length === 0) return <p className="text-dim">Nobody has joined yet.</p>
  return (
    <ul aria-label="Players" className="flex flex-col gap-1.5">
      {view.players.map((p) => (
        <li key={p.id} className="flex items-center gap-3 rounded-xl border border-line bg-panel/80 px-3 py-1.5">
          <FishAvatar fish={p.fish} dim={!p.online} className="h-8 w-8 shrink-0" />
          <span className={`min-w-0 flex-1 truncate font-semibold ${p.online ? '' : 'text-dim'}`}>
            {p.name}
            {!p.online && <span className="text-sm font-normal"> (offline)</span>}
          </span>
          {!lobby && <span className="font-bold tabular-nums">{p.score === null ? 'playing along' : formatPoints(p.score)}</span>}
          {lobby && (
            <ConfirmButton
              label={<X className="h-4 w-4" aria-hidden="true" />}
              ariaLabel={`Remove ${p.name}`}
              confirm="Remove?"
              compact
              onConfirm={() => control('remove', { id: p.id })}
            />
          )}
        </li>
      ))}
    </ul>
  )
}

/** A button that needs a second tap within a few seconds, for things a stray tap shouldn't do. */
function ConfirmButton(props: {
  label: React.ReactNode
  confirm: string
  icon?: React.ReactNode
  ariaLabel?: string
  compact?: boolean
  disabled?: boolean
  onConfirm: () => void
}) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const timer = window.setTimeout(() => setArmed(false), CONFIRM_MS)
    return () => window.clearTimeout(timer)
  }, [armed])
  return (
    <Button
      size={props.compact ? 'md' : 'lg'}
      variant={armed ? 'primary' : 'secondary'}
      className={props.compact ? 'min-h-11 min-w-11 px-3!' : ''}
      aria-label={armed ? props.confirm : props.ariaLabel}
      disabled={props.disabled}
      onClick={() => {
        if (!armed) return setArmed(true)
        setArmed(false)
        props.onConfirm()
      }}
    >
      {!armed && props.icon}
      {armed ? props.confirm : props.label}
    </Button>
  )
}
