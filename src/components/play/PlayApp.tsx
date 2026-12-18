import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PROTOCOL_VERSION } from '../../net/protocol.ts'
import { isRoomCode } from '../../net/roomApi.ts'
import { useRoomGuest } from '../../net/useRoomGuest.ts'
import { Announcer, useAnnouncer } from '../../state/useAnnouncer.tsx'
import { useStayAwake } from '../../state/useStayAwake.ts'
import { isFishId } from '../../utils/avatars.ts'
import { codeInPath } from '../../utils/joinAddress.ts'
import { hasVisibleText } from '../../utils/names.ts'
import { haptic, playJoined, unlockSound } from '../../utils/sound.ts'
import { loadPhoneIdentity } from '../../utils/storage.ts'
import { isReminderDue } from '../../utils/support.ts'
import { Button } from '../ui/Button.tsx'
import { OceanLife } from '../ui/OceanLife.tsx'
import { CodeTiles } from '../ui/CodeTiles.tsx'
import { SupportCard } from '../ui/SupportLink.tsx'
import { JoinForm } from './JoinForm.tsx'
import { PlayGame } from './PlayGame.tsx'

/** The room code in the address the QR code opens (/play/BCDF), if there is a good one. */
function codeFromAddress(): string | null {
  const code = codeInPath(window.location.pathname)
  return isRoomCode(code) ? code : null
}

/** Show a room's address (or the plain join page) in the address bar, without reloading. */
function showAddress(code: string | null) {
  window.history.replaceState(null, '', code ? `/play/${code}` : '/play')
}

/**
 * A phone used as an answer pad. Opened from the QR code or by typing the
 * address the host screen shows: the player picks a name and a fish, and from
 * then on this screen shows whatever they need to do next.
 *
 * This file and everything it imports stay free of the question bank: a phone
 * only ever learns what the host screen sends it, so nobody can peek at the
 * answers (scripts/check-phone-bundle.ts checks this after every build).
 */
export default function PlayApp() {
  const saved = useMemo(loadPhoneIdentity, [])
  const [code, setCode] = useState<string | null>(codeFromAddress)
  const guest = useRoomGuest()
  const { join, retry, send } = guest
  // An answer to question `n` (the host screen checks it is in time, and keeps only the first).
  // A rank-it order goes as its own message, the ids from first to last.
  const sendAnswer = useCallback(
    (n: number, choice: string, report: boolean, rank: boolean) =>
      send(rank ? { v: PROTOCOL_VERSION, t: 'rankOrder', n, order: [...choice] } : { v: PROTOCOL_VERSION, t: 'answer', n, choice, report }),
    [send],
  )
  const sendWager = useCallback((amount: number) => send({ v: PROTOCOL_VERSION, t: 'wager', amount }), [send])
  useStayAwake()
  // For repeat visitors, a small donation reminder drops in on the join screen (never during a game).
  const [reminder, setReminder] = useState(isReminderDue)
  const { said, say } = useAnnouncer()
  const page = useRef<HTMLDivElement>(null)

  // A phone that already joined this room (a reload, a reopened tab) goes straight back in, to the same place.
  // The empty list means "once, when the page opens": re-running would re-join on every redraw.
  useEffect(() => {
    if (code && saved.room === code && saved.name && hasVisibleText(saved.name) && isFishId(saved.fish)) join(code, saved.name, saved.fish)
  }, [])

  const inGame = !!guest.state && guest.status !== 'refused'

  // A phone that stopped trying to reconnect tries again as soon as its internet connection is back.
  const gaveUp = inGame && guest.status === 'failed'
  useEffect(() => {
    if (!gaveUp) return
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [gaveUp, retry])

  // "You're in" is said aloud once, when the host screen first lets this phone in.
  const greeted = useRef(false)
  useEffect(() => {
    if (!inGame || greeted.current) return
    greeted.current = true
    say(`You’re in, ${guest.state?.you.name ?? ''}.`)
  }, [inGame, guest.state?.you.name, say])

  // A name the host screen turned down goes back to the form, with the reason (and a free name to use instead).
  const nameRefused = guest.status === 'refused' && (guest.refusal?.reason === 'name-taken' || guest.refusal?.reason === 'name-blocked')
  // The instructor cleared the room for a new game: back to the form, filled in, to join again with one tap.
  const cleared = guest.status === 'refused' && guest.refusal?.reason === 'cleared'

  const screen = inGame
    ? 'game'
    : nameRefused || cleared
      ? 'join'
      : guest.status === 'connecting' || guest.status === 'reconnecting'
        ? 'joining'
        : guest.status === 'failed' || guest.status === 'refused'
          ? 'stopped'
          : 'join'

  // When the screen changes and the button that was pressed has gone, the focus moves to the
  // new heading, so a screen reader reads it out (the game screens do the same for each phase).
  useEffect(() => {
    if (screen === 'game') return
    const active = document.activeElement
    if (!active || active === document.body) page.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true })
  }, [screen])

  const leave = () => {
    guest.leave()
    greeted.current = false
    setCode(null)
    showAddress(null)
  }

  let body
  if (inGame && guest.state) {
    body = (
      <PlayGame
        state={guest.state}
        status={guest.status}
        problem={guest.problem}
        onRename={guest.rename}
        onAnswer={sendAnswer}
        onWager={sendWager}
        onReconnect={retry}
        onLeave={leave}
      />
    )
  } else if (screen === 'joining') {
    body = (
      <main className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-line border-t-strong" aria-hidden="true" />
        {code && <CodeTiles code={code} className="text-4xl" />}
        <h1 tabIndex={-1} className="text-xl font-bold outline-none">
          Joining room {code}…
        </h1>
        <p className="text-dim">
          {guest.route === 'relay' ? 'Can’t reach the big screen directly, so connecting through the Gone Phishin’ site instead…' : 'This takes a few seconds.'}
        </p>
      </main>
    )
  } else if (screen === 'stopped') {
    const elsewhere = guest.status === 'failed' && /another tab/.test(guest.problem ?? '')
    body = (
      <main className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
        <h1 tabIndex={-1} className="text-2xl font-bold outline-none">
          {guest.status === 'refused' ? 'You can’t join right now' : elsewhere ? 'Playing in another tab' : 'You’re not in yet'}
        </h1>
        <p className="max-w-sm text-dim">{guest.problem}</p>
        {guest.status === 'failed' && (
          <Button variant="primary" size="lg" className="mt-4" onClick={retry}>
            Try again
          </Button>
        )}
        <Button size="lg" className={guest.status === 'failed' ? '' : 'mt-4'} onClick={leave}>
          Enter a different code
        </Button>
      </main>
    )
  } else {
    body = (
      <main className="flex flex-1 flex-col">
        <JoinForm
          // A fresh form for each refusal, so it picks up the name that was turned down.
          key={guest.refusal ? `${guest.refusal.reason}:${guest.refusal.suggest}` : 'form'}
          code={code}
          saved={loadPhoneIdentity()}
          problem={nameRefused ? guest.problem : null}
          notice={cleared ? guest.problem : null}
          suggest={nameRefused ? guest.refusal?.suggest : null}
          onJoin={(room, name, fish) => {
            // From inside the tap: starts sound on phones that want a tap first (iPhones).
            unlockSound()
            playJoined()
            haptic('success')
            setCode(room)
            showAddress(room)
            join(room, name, fish)
          }}
        />
      </main>
    )
  }

  return (
    <div className="ocean relative min-h-dvh text-ink">
      <OceanLife few />
      <div
        ref={page}
        className="relative mx-auto flex min-h-dvh max-w-md flex-col px-4"
        style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))', paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
      >
        {/* Above the join form, never over it; not alongside a notice (the room was cleared), which matters more. */}
        {reminder && screen === 'join' && !cleared && <SupportCard onClose={() => setReminder(false)} />}
        {body}
      </div>
      <Announcer text={said} />
    </div>
  )
}
