import { CircleStop, Maximize2, MessagesSquare, Minimize2, RefreshCw, Smartphone, Volume2, VolumeX, ZoomIn } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { randomId } from '../../net/peer.ts'
import { buildPhoneState, type GuestMessage, PROTOCOL_VERSION } from '../../net/protocol.ts'
import { buildRemoteState, remoteStep } from '../../net/remote.ts'
import { type PlayerMessage, type RoomHost, type RoomPace, useRoomHost } from '../../net/useRoomHost.ts'
import { BANK } from '../../questions/bank.ts'
import { HOUSE, rebrandBank } from '../../questions/rebrand.ts'
import { AWARD_BOOK } from '../../state/awardBook.ts'
import { ceremonySteps } from '../../state/awards.ts'
import { DRUMROLL_MS } from '../../state/rules.ts'
import { cardAnswerLabel, cardPrompt, dealGame } from '../../state/deck.ts'
import { loadPlayed, rememberPlayed } from '../../state/savedGame.ts'
import { loadLogo, saveLogo } from '../../utils/logo.ts'
import { CompanyLogoContext } from '../mockups/CompanyLogo.tsx'
import {
  currentCard,
  currentRound,
  type GameAction,
  isFinalCatch,
  isLastRound,
  MAX_PLAYERS,
  MIN_PLAYERS,
  rankedPlayers,
  ROUND_LOOKS,
  roundPoints,
  talkComesNext,
  timeLeft,
} from '../../state/gameReducer.ts'
import { Announcer, useAnnouncer } from '../../state/useAnnouncer.tsx'
import { useClock } from '../../state/useClock.ts'
import { useGame, useSettings } from '../../state/useGame.ts'
import { useStayAwake } from '../../state/useStayAwake.ts'
import { joinAddress, remoteAddress } from '../../utils/joinAddress.ts'
import { markPageInUse } from '../../utils/offline.ts'
import { isReminderDue } from '../../utils/support.ts'
import { isBlockedName } from '../../utils/profanity.ts'
import {
  moodFor,
  playAllIn,
  playAward,
  playClue,
  playCoins,
  playDrumroll,
  playFanfare,
  playJoin,
  playLeave,
  playLockIn,
  playNewRound,
  playPop,
  playScore,
  playStart,
  playTally,
  playUndo,
  playWhoosh,
  setMuted,
  setVolume,
  useSoundLocked,
} from '../../utils/sound.ts'

import { Button } from '../ui/Button.tsx'
import { Modal } from '../ui/Modal.tsx'
import { OceanLife, Scene } from '../ui/OceanLife.tsx'
import { AwardsScreen } from './AwardsScreen.tsx'
import { HostFooter } from './HostFooter.tsx'
import { LeaderboardScreen } from './LeaderboardScreen.tsx'
import { LobbyScreen } from './LobbyScreen.tsx'
import { QuestionStage } from './QuestionStage.tsx'
import { CompanyDialog } from './CompanyDialog.tsx'
import { RemoteDialog } from './RemoteDialog.tsx'
import { RoundIntro } from './RoundIntro.tsx'
import { SupportDialog } from './SupportDialog.tsx'
import { WagerScreen } from './WagerScreen.tsx'

/** A fresh random id for a game, from the browser's secure generator. */
function newGameId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** How many questions are new and not yet checked by a person; the lobby offers to include them. */
const UNREVIEWED = BANK.filter((q) => !q.reviewed).length
/** How long a notice (someone left) stays across the top of the screen. */
const NOTICE_MS = 5000
/** After this long with nothing happening, the room rests and the screen may sleep. */
const IDLE_MS = 30 * 60_000
/** Once every connected player has answered, the timer stops this long after the last answer. */
const GRACE_MS = 2000

/**
 * Whether a key press belongs to a text box or button that has the focus (so it isn't a game shortcut).
 * `clicked`: the focus got there from a click or tap (a lobby setting, or the button a dialog closed by a
 * click hands it back to). Such a button leaves Space and Enter to the game, so the instructor's next
 * Space starts the game rather than pressing that button again; one reached with the keyboard keeps them.
 */
function typingOrPressing(target: EventTarget | null, clicked = false): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return true
  return ['BUTTON', 'A'].includes(target.tagName) && !clicked
}

/**
 * The host screen: the computer plugged into the projector. It holds the one
 * true copy of the game, keeps the room open for phones, and shows each phase.
 * The instructor drives it with the mouse or the keyboard:
 *
 *   Space or Enter  next          F  fullscreen
 *   Esc             pause timer   S  skip question
 *   D               discussion points on or off
 *
 * Or from their own phone, paired as the host remote (the phone button at the
 * top right; src/net/remote.ts).
 */
export default function HostApp() {
  const { state, dispatch, latest, stop: stopGame } = useGame()
  const [settings, updateSettings] = useSettings()
  // Sound on or off for this computer (M, or the speaker button in the top corner).
  useEffect(() => {
    setMuted(settings.muted)
    setVolume(settings.volume)
  }, [settings.muted, settings.volume])
  const toggleSound = useCallback(() => {
    const muted = !settings.muted
    // Straight away, inside the click or key press: browsers only start sound from one.
    setMuted(muted)
    updateSettings({ muted })
  }, [settings.muted, updateSettings])
  // Big view on or off for this computer (V, or the button in the top corner).
  const toggleBigView = useCallback(() => updateSettings({ bigView: !settings.bigView }), [settings.bigView, updateSettings])
  const soundLocked = useSoundLocked()
  const { said, say } = useAnnouncer()
  const lastActivity = useRef(Date.now())
  const roomView = useRef<RoomHost | null>(null)
  const [confirmEnd, setConfirmEnd] = useState(false)
  /**
   * The Host remote window's one-time key, while the window is open (null
   * while it is closed). A fresh one each time it opens; a phone can pair only
   * with the key on screen right now.
   */
  const [pairKey, setPairKey] = useState<string | null>(null)
  /** The lobby's Company setting is open. */
  const [companyOpen, setCompanyOpen] = useState(false)
  /** The company's logo, kept on this computer only (src/utils/logo.ts). */
  const [logo, setLogo] = useState(loadLogo)
  /** The focused button got the focus from a click or tap, not the keyboard (see `typingOrPressing`). */
  const clickedFocus = useRef(false)

  /** A short message across the top of the screen (someone left), cleared after a few seconds. */
  const [notice, setNotice] = useState<string | null>(null)
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [notice])

  /**
   * Phones the instructor removed during this game, by their private token.
   * They can't come back as late arrivals until the next game. (Removing
   * someone in the lobby only takes them off the list: they can join again.)
   */
  const removed = useRef(new Set<string>())

  // ---- starting, removing, and the phones' requests ---------------------------------

  /**
   * Start a game with everyone connected. Questions this host screen has
   * shown before only come back once the bank has no new ones (see
   * `loadPlayed`); `alsoPlayed` adds any of the last game's that the
   * history lacks (say, if the browser couldn't save it), so Play again
   * never deals them straight back.
   */
  const startGame = (alsoPlayed: readonly string[] = []) => {
    const room = roomView.current
    if (!room || latest().phase !== 'lobby') return
    const ready = room.roster.filter((p) => p.online)
    if (ready.length < MIN_PLAYERS) {
      say('A game needs at least one player with their phone connected.')
      return
    }
    // The players are built from the seats actually taken, so the two always line up.
    // (A phone that is listed but not connected right now can join again as a late arrival.)
    const seats = room.takeSeats(ready.slice(0, MAX_PLAYERS).map((p) => p.token))
    const players = seats.flatMap((token) => {
      const phone = ready.find((p) => p.token === token)
      return phone ? [{ id: phone.id, name: phone.name, fish: phone.fish }] : []
    })
    // Deal every question of the game now: shuffled, from the settings' categories, no repeats,
    // and set at the host's own company when one is chosen (the phones get them as dealt).
    const settings = latest().settings
    const history = loadPlayed()
    const played = [...history, ...alsoPlayed.filter((id) => !history.includes(id))]
    const deal = dealGame(rebrandBank(BANK, settings.company), settings, Math.random, played)
    if (deal.plan.length === 0) {
      say('No questions match these settings. Switch on more categories.')
      return
    }
    removed.current.clear()
    act({ type: 'START', players, gameId: newGameId(), deal })
  }

  /** After the awards: the same players (everyone still connected) straight into a new game, with new questions where the bank has them. */
  const playAgain = () => {
    const played = latest().history.map((h) => h.id)
    act({ type: 'LOBBY' })
    startGame(played)
  }

  /** After the awards: an empty room for a new group. Every phone is told the game is over, and can join again. */
  const newGame = () => {
    roomView.current?.clearRoom()
    act({ type: 'LOBBY' })
  }

  /**
   * Take someone out: they tapped Leave, or the instructor removed them. Off the
   * room's list (their phone is told) and out of a game under way.
   */
  const removePlayer = (id: string, byInstructor: boolean) => {
    const room = roomView.current
    const entry = room?.roster.find((p) => p.id === id)
    if (byInstructor && entry && latest().phase !== 'lobby') removed.current.add(entry.token)
    room?.remove(id)
    act({ type: 'REMOVE_PLAYER', playerId: id })
  }

  /** Run an action from the host screen's own controls. */
  const act = (action: GameAction) => {
    lastActivity.current = Date.now()
    if (action.type === 'LOBBY') {
      roomView.current?.clearSeats()
      removed.current.clear()
    }
    dispatch(action)
  }

  /** Discussion points on or off: from the lobby, the D key, the corner button or the host remote. */
  const setDiscussion = (on: boolean) => {
    if (latest().settings.discuss === on) return
    act({ type: 'DISCUSSION', on })
    say(on ? 'Discussion points on.' : 'Discussion points off.')
  }

  /**
   * A request from the host remote. Each is checked against the game as it is
   * now, like the instructor's own keys; "next" and "skip" only count on the
   * step they were tapped on, so a double tap never skips ahead.
   */
  const handleControl = (message: Extract<GuestMessage, { t: 'control' }>) => {
    lastActivity.current = Date.now()
    const game = latest()
    const here = remoteStep(game)
    const ceremonyOver = game.phase === 'awards' && game.shown > ceremonySteps(game.awards).length
    switch (message.action) {
      case 'next':
        if (message.at === here) keys.current.next()
        break
      case 'skip':
        if (message.at === here) keys.current.skip()
        break
      case 'pause':
        if (game.phase === 'question' && game.pausedLeft === null) keys.current.togglePause()
        break
      case 'resume':
        if (game.phase === 'question' && game.pausedLeft !== null) keys.current.togglePause()
        break
      case 'discuss-on':
      case 'discuss-off':
        setDiscussion(message.action === 'discuss-on')
        break
      case 'sound-on':
      case 'sound-off':
        if (keys.current.muted !== (message.action === 'sound-off')) keys.current.toggleSound()
        break
      case 'end':
        if (game.phase !== 'lobby') {
          setConfirmEnd(false)
          act({ type: 'LOBBY' })
        }
        break
      case 'play-again':
        if (ceremonyOver) playAgain()
        break
      case 'new-game':
        if (ceremonyOver) newGame()
        break
      case 'remove':
        if (message.id) removePlayer(message.id, true)
        break
    }
  }

  const handlePhoneMessage = (token: string, message: PlayerMessage) => {
    lastActivity.current = Date.now()
    const entry = roomView.current?.roster.find((p) => p.token === token)
    // Someone who taps Leave comes off the list, at any point. (A phone that only loses
    // its connection keeps its place, shown grayed out, and can come back.)
    if (message.t === 'bye' && entry) removePlayer(entry.id, false)
    // An answer: the reducer checks it's for the question on screen, in time, and the player's first.
    if (message.t === 'answer' && entry) {
      dispatch({ type: 'ANSWER', playerId: entry.id, n: message.n, choice: message.choice, report: message.report, now: Date.now() })
    }
    // A rank-it order is kept as the ids written together ("bdac").
    if (message.t === 'rankOrder' && entry) {
      dispatch({ type: 'ANSWER', playerId: entry.id, n: message.n, choice: message.order.join(''), report: false, now: Date.now() })
    }
    // A Final Catch wager: the reducer keeps the first, during the wager only, and never more than half the player's points.
    if (message.t === 'wager' && entry) dispatch({ type: 'WAGER', playerId: entry.id, amount: message.amount })
  }

  const room = useRoomHost({
    enabled: true,
    pace: (): RoomPace => {
      const idle = Date.now() - lastActivity.current
      if (idle > IDLE_MS) return 'paused'
      // Look often while people are arriving, someone has dropped out or the host remote is pairing; otherwise now and then.
      const waiting = latest().phase === 'lobby' || pairKey !== null || (roomView.current?.roster.some((p) => !p.online) ?? false)
      return waiting && idle < 5 * 60_000 ? 'fast' : 'slow'
    },
    reach: settings.reach,
    idle: () => Date.now() - lastActivity.current,
    admit: ({ token, name, known, headcount }) => {
      const inLobby = latest().phase === 'lobby'
      // A new name is checked against the word list (in the lobby a known phone may be renaming itself).
      if ((inLobby || !known) && isBlockedName(name)) return 'name-blocked'
      if (removed.current.has(token)) return 'removed'
      if (known) return null
      // Anyone may join until 24 are listed, mid-game too: late arrivals play along, without a score, until the next game.
      return headcount < MAX_PLAYERS ? null : 'full'
    },
    onMessage: handlePhoneMessage,
    pairKey,
    onPaired: () => {
      // The QR code leaves the screen as soon as it has done its job.
      setPairKey(null)
      say('Host remote connected.')
      setNotice('Host remote connected')
    },
    onControl: handleControl,
  })
  roomView.current = room

  // Someone who joined after the start has been given a seat at the end: they play from here, at 0 points.
  const { roster, seats } = room
  useEffect(() => {
    if (state.phase === 'lobby') return
    for (const phone of roster) {
      if (seats.includes(phone.token) && !state.players.some((p) => p.id === phone.id)) {
        dispatch({ type: 'ADD_PLAYER', player: { id: phone.id, name: phone.name, fish: phone.fish } })
        playJoin(state.players.length)
        say(`${phone.name} joined the game.`)
      }
    }
  }, [roster, seats, state.phase, state.players, dispatch, say])

  // ---- sending each phone its view -------------------------------------------------

  const { code: roomCode, send: sendToPhone } = room
  const rosterKey = JSON.stringify(room.roster)
  useEffect(() => {
    lastActivity.current = Date.now()
    if (!roomCode) return
    const now = Date.now()
    for (const phone of room.roster) {
      if (!phone.online) continue
      sendToPhone(phone.token, { v: PROTOCOL_VERSION, t: 'state', state: buildPhoneState({ game: state, room: roomCode, roster: room.roster, token: phone.token, now }) })
    }
    // `rosterKey` stands in for the roster list, which is rebuilt on every render.
  }, [state, roomCode, rosterKey, sendToPhone])

  // ---- the answer timer -----------------------------------------------------------------

  // Time is up: score the question and show the answer.
  const { phase, deadline, asked } = state
  useEffect(() => {
    if (phase !== 'question' || deadline === null) return
    const timer = window.setTimeout(
      () => {
        const game = latest()
        if (game.phase === 'question' && game.asked === asked && game.deadline !== null && Date.now() >= game.deadline) dispatch({ type: 'REVEAL', now: Date.now() })
      },
      Math.max(0, deadline - Date.now()) + 50,
    )
    return () => window.clearTimeout(timer)
  }, [phase, deadline, asked, latest, dispatch])

  // Everyone connected has answered: stop the timer early, after a short grace.
  const onlineIds = new Set(room.roster.filter((p) => p.online).map((p) => p.id))
  const connectedPlayers = state.players.filter((p) => onlineIds.has(p.id))
  const allIn = phase === 'question' && deadline !== null && connectedPlayers.length > 0 && connectedPlayers.every((p) => state.answers[p.id])
  useEffect(() => {
    if (!allIn) return
    playAllIn()
    const timer = window.setTimeout(() => {
      const game = latest()
      if (game.phase === 'question' && game.asked === asked && game.deadline !== null) dispatch({ type: 'REVEAL', now: Date.now() })
    }, GRACE_MS)
    return () => window.clearTimeout(timer)
  }, [allIn, asked, latest, dispatch])

  // Keep the projector's screen on: nobody touches the host computer for long stretches.
  useStayAwake(!room.elsewhere)

  // Once the room has moved to another tab, this tab's copy of the game stands still: no saves.
  // (A layout effect, so it runs before any save of this same update.)
  const elsewhere = room.elsewhere
  useLayoutEffect(() => {
    if (elsewhere) stopGame()
  }, [elsewhere, stopGame])

  // ---- sounds and spoken notices as the game moves ------------------------------------------

  const previous = useRef(state)
  useEffect(() => {
    const before = previous.current
    previous.current = state
    if (before === state) return
    if (before.gameId === state.gameId && before.phase !== 'lobby' && state.players.length < before.players.length) {
      const gone = before.players.filter((p) => !state.players.some((q) => q.id === p.id)).map((p) => p.name)
      const words = `${gone.join(' and ')} left the game.`
      playLeave()
      say(words)
      setNotice(words)
    }
    const round = currentRound(state)
    if (state.phase === 'intro' && round && (before.phase !== 'intro' || before.round !== state.round || before.gameId !== state.gameId)) {
      // The game begins with a flourish; each round after it is a dive deeper.
      if (round.number === 1) playStart()
      else playNewRound()
      say(`Round ${round.number} of ${round.total}: ${round.name}. ${round.label}.`)
    }
    const card = currentCard(state)
    if (state.phase === 'question' && card && before.asked !== state.asked) {
      // This host screen has now shown this question (a story, from its first part): it won't be dealt
      // again until every other question has been.
      if ((card.part?.number ?? 1) === 1) rememberPlayed([card.question.id])
      playClue()
      say(`Question ${state.index + 1} of ${state.rounds[state.round]?.length ?? 0}. ${cardPrompt(card)}`)
    }
    // Each answer as it arrives: a wooden tock that gives nothing away.
    if (state.phase === 'question' && before.phase === 'question' && before.asked === state.asked) {
      if (Object.keys(state.answers).length > Object.keys(before.answers).length) playLockIn()
    }
    if (state.phase === 'reveal' && card && before.phase === 'question') {
      const played = state.history.at(-1)
      const answered = Object.keys(played?.answers ?? {}).length
      const right = Object.values(played?.results ?? {}).filter((r) => r.correct === true).length
      playWhoosh()
      playScore(moodFor(right, answered), 0.6)
      say(`Time’s up. The answer: ${cardAnswerLabel(card)}.`)
    }
    if (state.phase === 'reveal' && state.talk && !before.talk) {
      // The points themselves are only on the host remote: the room just hears it's time to talk.
      playWhoosh()
      say('Talk it over.')
    }
    // Skipped: a quick sweep away.
    if (before.phase === 'question' && state.history.length > before.history.length && state.history.at(-1)?.skipped) playUndo()
    if (state.phase === 'question' && before.phase === 'question' && before.asked === state.asked) {
      if (state.pausedLeft !== null && before.pausedLeft === null) say('Timer paused.')
      if (state.pausedLeft === null && before.pausedLeft !== null) say('Timer running again.')
    }
    if (state.phase === 'leaderboard' && before.phase !== 'leaderboard') {
      // A coin for each row as it settles into place, brighter towards the top; the final standings ring out.
      const shown = Math.min(8, rankedPlayers(state.players).length)
      if (isLastRound(state)) playScore('bullseye', 0.7)
      else for (let i = 0; i < shown; i++) playTally(4 - Math.min(3, Math.floor(i / 2)), i, 0.75 + i * 0.1)
      say(isLastRound(state) ? 'Final standings.' : 'Leaderboard.')
    }
    if (state.phase === 'wager' && before.phase !== 'wager') {
      playCoins()
      say('The Final Catch. Everyone wagers on their phone before the last question.')
    }
    if (state.phase === 'wager' && before.phase === 'wager' && Object.keys(state.wagers).length > Object.keys(before.wagers).length) playLockIn()
    if (state.phase === 'awards' && (before.phase !== 'awards' || before.shown !== state.shown)) {
      const steps = ceremonySteps(state.awards)
      const step = steps[state.shown - 1]
      // Each award: a drumroll as long as the screen's, then the winner (the top score gets the fanfare).
      const drum = DRUMROLL_MS / 1000
      if (state.shown === 0) playScore('good')
      else if (step?.kind === 'crew') playAward()
      else if (step && state.shown === steps.length) {
        playDrumroll(drum)
        playFanfare(drum)
      } else if (step) {
        playDrumroll(drum)
        playAward(drum)
      }
      if (state.shown === 0) say('The awards.')
      else if (step?.kind === 'crew') say(`The rest of the crew: ${step.awards.map((a) => `${a.player}, ${a.title}`).join('; ')}.`)
      else if (step) say(`${step.award.title}. ${step.award.description}`)
      else say('Everyone’s awards. Play again, or start a new game.')
    }
  }, [state, say])

  // The donation reminder, for repeat visitors (src/utils/support.ts): it waits until the awards
  // are done, so it never interrupts a game or covers the lobby's join QR code.
  const [support, setSupport] = useState(false)
  const ceremonyDone = state.phase === 'awards' && state.shown > 0 && state.shown > ceremonySteps(state.awards).length
  useEffect(() => {
    if (!ceremonyDone || !isReminderDue()) return
    // A short pause first, so everyone sees the summary of awards.
    const timer = window.setTimeout(() => setSupport(true), 2500)
    return () => window.clearTimeout(timer)
  }, [ceremonyDone])

  // Someone joined or left the lobby.
  const lobbyCount = state.phase === 'lobby' ? room.roster.length : -1
  const lastCount = useRef(lobbyCount)
  useEffect(() => {
    const before = lastCount.current
    lastCount.current = lobbyCount
    if (before < 0) return
    if (lobbyCount < before) playLeave()
    if (lobbyCount <= before) return
    playJoin(lobbyCount - 1)
    say(`${room.roster[room.roster.length - 1]?.name ?? 'Someone'} joined. ${lobbyCount} of ${MAX_PLAYERS}.`)
    // Only the count matters here; the names are read when it changes.
  }, [lobbyCount])

  // ---- keyboard ------------------------------------------------------------------------

  const [fullscreen, setFullscreen] = useState(() => Boolean(document.fullscreenElement))
  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void document.documentElement.requestFullscreen?.().catch(() => {})
  }, [])

  const online = room.roster.filter((p) => p.online).length
  // A phone joining counts as using this screen, so it never reloads itself for a new version (src/utils/offline.ts).
  useEffect(() => {
    if (online > 0) markPageInUse()
  }, [online])
  const dealt = dealGame(BANK, state.settings, () => 0).rounds.map((r) => r.length)
  const canStart = online >= MIN_PLAYERS && room.code !== null && dealt.length > 0

  // ---- the host remote's view --------------------------------------------------------

  const { sendRemote } = room
  const remoteOnline = room.remote.online
  const muted = settings.muted
  const questionCount = dealt.reduce((sum, n) => sum + n, 0)
  const lobbyNote =
    dealt.length === 0
      ? 'No questions match these settings. Switch on more categories on the host screen.'
      : online < MIN_PLAYERS
        ? 'Start unlocks when the first phone joins.'
        : `${questionCount} ${state.settings.mode === 'phish-or-legit' ? 'phishing-or-legit questions' : 'questions'} in ${dealt.length} ${dealt.length === 1 ? 'round' : 'rounds'}.`
  useEffect(() => {
    if (!roomCode || !remoteOnline) return
    const view = buildRemoteState({ game: state, room: roomCode, roster: room.roster, now: Date.now(), muted, canStart, note: lobbyNote })
    sendRemote({ v: PROTOCOL_VERSION, t: 'remote', state: view })
    // `rosterKey` stands in for the roster list, which is rebuilt on every render.
  }, [state, roomCode, rosterKey, remoteOnline, muted, canStart, lobbyNote, sendRemote])

  const next = () => {
    if (state.phase === 'lobby') {
      if (canStart) startGame()
      return
    }
    // After the final standings, the awards (named as in data/awards.json).
    if (state.phase === 'leaderboard' && isLastRound(state)) {
      act({ type: 'AWARDS', book: AWARD_BOOK })
      return
    }
    // The discussion points are only on the host remote, so without one connected there's no stop to talk.
    act({ type: 'NEXT', now: Date.now(), talk: remoteOnline })
  }
  const togglePause = () => {
    if (state.phase !== 'question') return
    act(state.pausedLeft !== null ? { type: 'RESUME', now: Date.now() } : { type: 'PAUSE', now: Date.now() })
  }
  const skip = () => {
    if (state.phase === 'question') act({ type: 'SKIP', now: Date.now() })
  }

  const toggleDiscussion = () => setDiscussion(!state.settings.discuss)

  // Read through a ref, so the key listener below (and the host remote) is set up once and still sees the newest screen.
  const keys = useRef({ next, togglePause, skip, toggleSound, toggleDiscussion, toggleBigView, muted })
  keys.current = { next, togglePause, skip, toggleSound, toggleDiscussion, toggleBigView, muted }
  useEffect(() => {
    // How the focus got where it is: from a click or tap, or from the keyboard (Tab, or a dialog
    // closed with a key). The browser can't say by the time a key is pressed, so it's noted as it moves.
    let pointer = false
    const onPointer = () => {
      pointer = true
    }
    const onAnyKey = () => {
      pointer = false
    }
    const onFocus = () => {
      clickedFocus.current = pointer
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onAnyKey, true)
    window.addEventListener('focusin', onFocus, true)
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      // An open dialog keeps its keys to itself.
      if (document.querySelector('[role="dialog"]')) return
      lastActivity.current = Date.now()
      if (e.key === 'f' || e.key === 'F') {
        if (typingOrPressing(e.target) && (e.target as HTMLElement).tagName !== 'BUTTON') return
        e.preventDefault()
        toggleFullscreen()
        return
      }
      // Space and Enter on a button reached with the keyboard press that button; otherwise they are "next".
      if ((e.key === ' ' || e.key === 'Enter') && !typingOrPressing(e.target, clickedFocus.current)) {
        e.preventDefault()
        // A clicked button still has the focus: let it go, so it isn't pressed as the key comes up.
        if (e.target instanceof HTMLElement && e.target !== document.body) e.target.blur()
        keys.current.next()
        return
      }
      if (e.key === 'Escape') {
        keys.current.togglePause()
        return
      }
      if ((e.key === 's' || e.key === 'S') && !(typingOrPressing(e.target) && (e.target as HTMLElement).tagName !== 'BUTTON')) {
        e.preventDefault()
        keys.current.skip()
        return
      }
      if ((e.key === 'm' || e.key === 'M') && !(typingOrPressing(e.target) && (e.target as HTMLElement).tagName !== 'BUTTON')) {
        e.preventDefault()
        keys.current.toggleSound()
        return
      }
      if ((e.key === 'd' || e.key === 'D') && !(typingOrPressing(e.target) && (e.target as HTMLElement).tagName !== 'BUTTON')) {
        e.preventDefault()
        keys.current.toggleDiscussion()
        return
      }
      if ((e.key === 'v' || e.key === 'V') && !(typingOrPressing(e.target) && (e.target as HTMLElement).tagName !== 'BUTTON')) {
        e.preventDefault()
        keys.current.toggleBigView()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('keydown', onAnyKey, true)
      window.removeEventListener('focusin', onFocus, true)
    }
  }, [toggleFullscreen])

  // ---- what's on screen ------------------------------------------------------------------

  const join = joinAddress(window.location, room.code)
  const round = currentRound(state)
  const offline = new Set(state.players.filter((p) => !onlineIds.has(p.id)).map((p) => p.id))
  const card = currentCard(state)
  // The countdown redraws a few times a second, only while a timer runs.
  const now = useClock(state.phase === 'question' && state.deadline !== null, 250)
  // The last five seconds: a water-drop pop each second, rising (not once everyone is in).
  const left = state.phase === 'question' && state.pausedLeft === null ? timeLeft(state, now) : null
  const secondsLeft = left === null ? 0 : Math.ceil(left / 1000)
  useEffect(() => {
    if (!allIn && secondsLeft > 0 && secondsLeft <= 5) playPop(secondsLeft <= 2 ? 3 : secondsLeft <= 4 ? 2 : 1)
  }, [secondsLeft, allIn])

  // The logo goes with the host's own company: the mock-ups show it beside senders that are, or pass for, that company.
  const company = state.settings.company
  const brand = useMemo(() => (company && logo ? { company, logo } : null), [company, logo])

  let screen
  if (state.phase === 'lobby') {
    screen = (
      <LobbyScreen
        code={room.code}
        join={join}
        problem={room.problem}
        roster={room.roster}
        settings={state.settings}
        canStart={canStart}
        dealt={dealt}
        unreviewed={UNREVIEWED}
        onSettings={(change) => act({ type: 'CONFIGURE', settings: change })}
        logo={company ? logo : null}
        onCompany={() => setCompanyOpen(true)}
        onRemove={(id) => removePlayer(id, true)}
        onStart={() => startGame()}
      />
    )
  } else if ((state.phase === 'question' || state.phase === 'reveal') && card && round) {
    const count = state.rounds[state.round]?.length ?? 0
    screen = (
      <QuestionStage
        key={state.asked}
        card={card}
        round={round}
        number={state.index + 1}
        count={count}
        players={state.players}
        offline={offline}
        answers={state.phase === 'reveal' ? (state.history.at(-1)?.answers ?? {}) : state.answers}
        msLeft={timeLeft(state, now)}
        limit={state.limit}
        paused={state.pausedLeft !== null}
        revealed={state.phase === 'reveal'}
        lastInRound={state.index + 1 >= count}
        finalCatch={isFinalCatch(state)}
        talk={state.phase === 'reveal' && state.talk}
        talkNext={talkComesNext(state) && remoteOnline}
        big={settings.bigView}
        onPause={togglePause}
        onResume={togglePause}
        onSkip={skip}
        onNext={next}
      />
    )
  } else if (state.phase === 'leaderboard' && round) {
    const upcoming = state.plan[state.round + 1]
    screen = (
      <LeaderboardScreen
        key={state.round}
        players={rankedPlayers(state.players)}
        along={state.players.filter((p) => p.late)}
        gained={roundPoints(state, state.round)}
        round={round}
        final={isLastRound(state)}
        nextRound={upcoming ? ROUND_LOOKS[upcoming].name : null}
        offline={offline}
        onNext={next}
      />
    )
  } else if (state.phase === 'wager' && round) {
    screen = <WagerScreen players={rankedPlayers(state.players)} wagers={state.wagers} round={round} offline={offline} part={state.rounds[state.round]?.[state.index]?.part} onNext={next} />
  } else if (state.phase === 'awards') {
    screen = <AwardsScreen awards={state.awards} shown={state.shown} onNext={next} onPlayAgain={playAgain} onNewGame={newGame} />
  } else {
    screen = round && <RoundIntro round={round} players={state.players} offline={offline} onStart={next} />
  }

  // Each new screen surfaces into view. A question and its reveal count as one screen, so the reveal doesn't flash.
  const sceneKey =
    state.phase === 'question' || state.phase === 'reveal'
      ? `stage:${state.asked}`
      : state.phase === 'leaderboard' || state.phase === 'intro'
        ? `${state.phase}:${state.gameId}:${state.round}`
        : `${state.phase}:${state.gameId}`

  const closeEnd = () => setConfirmEnd(false)
  const remoteUrl = pairKey && room.code ? remoteAddress(window.location, room.code, pairKey) : null

  return (
    <div className="ocean relative flex h-dvh flex-col overflow-hidden text-ink">
      <OceanLife />
      <Scene key={sceneKey} className="min-h-0 flex-1">
        <CompanyLogoContext value={brand}>{screen}</CompanyLogoContext>
      </Scene>
      <HostFooter code={room.code} join={join} phase={state.phase} turn={room.turn} reach={settings.reach}
        online={state.phase === 'lobby' ? online : connectedPlayers.length}
        players={state.players.length}
      />

      {/* Top right: sound, fullscreen, and ending a game under way. The awards need fewer: no questions are left. */}
      {/* In the lobby they sit in the Players panel's heading row, rather than on its border. */}
      <div className={`absolute flex items-center gap-[0.5rem] ${state.phase === 'lobby' ? 'top-[1.75rem] right-[2.15rem]' : 'top-[0.8rem] right-[1rem]'}`}>
        {soundLocked && !settings.muted && (
          // Browsers start sound only after a click or key press on the page.
          <span className="text-[0.62rem] text-dim">Click or press a key for sound</span>
        )}
        <button
          type="button"
          onClick={toggleSound}
          aria-pressed={!settings.muted}
          aria-label="Sound (M)"
          title={settings.muted ? 'Sound is off (M)' : 'Sound is on (M)'}
          className="rounded-[0.5rem] border border-line bg-panel p-[0.4rem] text-dim hover:text-ink"
        >
          {settings.muted ? <VolumeX className="h-[1rem] w-[1rem]" aria-hidden="true" /> : <Volume2 className="h-[1rem] w-[1rem]" aria-hidden="true" />}
        </button>
        {state.phase !== 'lobby' && state.phase !== 'awards' && (
          // Discussion points on or off mid-game (in the lobby, it's one of the settings).
          <button
            type="button"
            onClick={toggleDiscussion}
            aria-pressed={state.settings.discuss}
            aria-label="Discussion points (D)"
            title={state.settings.discuss ? 'Discussion points are on, on the host remote (D)' : 'Discussion points are off (D)'}
            className={`rounded-[0.5rem] border p-[0.4rem] ${state.settings.discuss ? 'border-strong bg-panel text-strong' : 'border-line bg-panel text-dim hover:text-ink'}`}
          >
            <MessagesSquare className="h-[1rem] w-[1rem]" aria-hidden="true" />
          </button>
        )}
        {state.phase !== 'awards' && (
        <button
          type="button"
          onClick={toggleBigView}
          aria-pressed={settings.bigView}
          aria-label="Big view (V)"
          title={settings.bigView ? 'Big view is on: the question large, the answers small (they’re on the phones) (V)' : 'Big view: draw the question large and the answers small (V)'}
          className={`rounded-[0.5rem] border p-[0.4rem] ${settings.bigView ? 'border-strong bg-panel text-strong' : 'border-line bg-panel text-dim hover:text-ink'}`}
        >
          <ZoomIn className="h-[1rem] w-[1rem]" aria-hidden="true" />
        </button>
        )}
        <button
          type="button"
          onClick={() => setPairKey(randomId(24))}
          aria-label={room.remote.online ? 'Host remote (connected)' : 'Host remote'}
          title={room.remote.online ? 'Host remote: connected' : 'Host remote: run the game from your phone'}
          className="relative rounded-[0.5rem] border border-line bg-panel p-[0.4rem] text-dim hover:text-ink"
        >
          <Smartphone className="h-[1rem] w-[1rem]" aria-hidden="true" />
          {room.remote.online && <span aria-hidden="true" className="absolute top-[0.2rem] right-[0.2rem] h-[0.4rem] w-[0.4rem] rounded-full bg-legit" />}
        </button>
        {state.phase !== 'lobby' && !ceremonyDone && (
          // Once the awards are all out, the game is over: the screen offers what's next.
          <Button size="sm" onClick={() => setConfirmEnd(true)} className="text-[0.7rem]!">
            <CircleStop className="h-[1em] w-[1em]" aria-hidden="true" />
            End game
          </Button>
        )}
        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label={fullscreen ? 'Leave fullscreen (F)' : 'Fullscreen (F)'}
          title={fullscreen ? 'Leave fullscreen (F)' : 'Fullscreen (F)'}
          className="rounded-[0.5rem] border border-line bg-panel p-[0.4rem] text-dim hover:text-ink"
        >
          {fullscreen ? <Minimize2 className="h-[1rem] w-[1rem]" aria-hidden="true" /> : <Maximize2 className="h-[1rem] w-[1rem]" aria-hidden="true" />}
        </button>
      </div>

      {notice && (
        // Hidden from screen readers: the same words were already said aloud.
        <p
          aria-hidden="true"
          className="anim-rise-in absolute top-[0.8rem] left-1/2 z-40 -translate-x-1/2 rounded-full border border-line bg-raised px-[1.1rem] py-[0.4rem] text-[0.8rem] font-semibold shadow-lg"
        >
          {notice}
        </p>
      )}
      {room.status === 'trouble' && state.phase !== 'lobby' && !room.elsewhere && room.problem && (
        <p role="alert" className="absolute bottom-[2.2rem] left-1/2 -translate-x-1/2 rounded-xl bg-panel px-[1rem] py-[0.4rem] text-[0.7rem] text-warn shadow-lg">
          {room.problem}
        </p>
      )}

      {confirmEnd && (
        <Modal
          title="End this game?"
          onClose={closeEnd}
          footer={
            <>
              <Button onClick={closeEnd} data-autofocus="">
                Keep playing
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  closeEnd()
                  act({ type: 'LOBBY' })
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

      {support && state.phase === 'awards' && <SupportDialog onClose={() => setSupport(false)} />}

      {companyOpen && state.phase === 'lobby' && (
        <CompanyDialog
          company={state.settings.company}
          logo={logo}
          onSave={(company, logo) => {
            act({ type: 'CONFIGURE', settings: { company } })
            // Back to Bluegrass Freight forgets the logo too: it belongs to the host's own company.
            const kept = company ? logo : null
            saveLogo(kept)
            setLogo(kept)
            say(company ? `Questions set at ${company.name}${kept ? ', with your logo' : ''}.` : `Questions set at ${HOUSE.name} again.`)
          }}
          onClose={() => setCompanyOpen(false)}
        />
      )}

      {pairKey !== null && (
        <RemoteDialog
          url={remoteUrl}
          isLoopback={join.isLoopback}
          paired={room.remote.paired}
          connected={room.remote.online}
          onUnpair={() => {
            room.unpairRemote()
            say('Host remote disconnected.')
          }}
          onClose={() => setPairKey(null)}
        />
      )}

      {room.elsewhere && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-[1rem] bg-matte p-[2rem] text-center">
          <p className="max-w-[36rem] text-[1.1rem]">{room.problem}</p>
          <Button variant="primary" size="xl" onClick={() => window.location.reload()}>
            <RefreshCw className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
            Bring the game back here
          </Button>
        </div>
      )}
      <Announcer text={said} />
    </div>
  )
}
