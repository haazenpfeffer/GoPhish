import { Users, WifiOff } from 'lucide-react'
import type { RoomReach } from '../../net/roomApi.ts'
import type { TurnStatus } from '../../net/useRoomHost.ts'
import { MAX_PLAYERS, type Phase } from '../../state/rules.ts'
import { ORG_NAME } from '../../utils/branding.ts'
import type { JoinAddress } from '../../utils/joinAddress.ts'
import { SupportLink } from '../ui/SupportLink.tsx'

/**
 * A word about the Cloudflare relay when it isn't working, so the instructor
 * knows why phones on locked-down Wi-Fi might be slow to join (DEPLOY.md
 * explains how to set it up). Nothing when it's fine or not in use.
 */
function relayNote(reach: RoomReach, turn: TurnStatus | null): { short: string; full: string } | null {
  if (reach !== 'far') return null
  const slower = 'so phones on strict Wi-Fi join more slowly.'
  switch (turn) {
    case 'not-set-up':
      return { short: 'Relay not set up', full: `Fast relay not set up (see DEPLOY.md), ${slower}` }
    case 'refused':
      return { short: 'Relay keys refused', full: `Fast relay keys refused, ${slower}` }
    case 'unreachable':
      return { short: 'Relay not answering', full: `Fast relay not answering, ${slower}` }
    case 'limit':
      return { short: 'Relay used up today', full: `Fast relay used up for today, ${slower}` }
    default:
      return null
  }
}

/** The keys that do something on this screen. */
function keyHints(phase: Phase): string {
  const always = 'F: fullscreen · M: sound'
  switch (phase) {
    case 'lobby':
      return `Space: start · ${always}`
    case 'question':
      return `Space: next · Esc: pause · S: skip · D: discussion · V: big view · ${always}`
    case 'awards':
      return `Space: next · ${always}`
    default:
      return `Space: next · D: discussion · V: big view · ${always}`
  }
}

/**
 * The strip along the bottom of every host screen: how to join (so someone
 * arriving late, or whose phone died, can get back in at any point), who is
 * presenting, how many phones are connected, and the keys.
 */
export function HostFooter(props: {
  code: string | null
  join: JoinAddress
  phase: Phase
  turn: TurnStatus | null
  reach: RoomReach
  /** Phones connected: in the lobby, out of the room's limit; once a game starts, the players in it. */
  online: number
  players: number
}) {
  const note = relayNote(props.reach, props.turn)
  const lobby = props.phase === 'lobby'
  const hints = keyHints(props.phase)
  return (
    <footer className="flex h-[1.9rem] shrink-0 items-center gap-[1.2rem] border-t border-line/70 bg-matte/80 px-[1.2rem] text-[0.62rem] text-dim">
      <span className="flex items-center gap-[0.5em] whitespace-nowrap">
        Join at <span className="font-mono font-bold text-ink">{props.join.typed}</span>
        {props.code && (
          <>
            with code <span className="rounded-[0.3em] bg-raised px-[0.45em] py-[0.1em] font-mono font-bold tracking-[0.15em] text-ink">{props.code}</span>
          </>
        )}
      </span>
      <span className="flex items-center gap-[0.4em] whitespace-nowrap">
        <Users className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
        {lobby ? `${props.online} of ${MAX_PLAYERS} phones connected` : `${props.online} of ${props.players} ${props.players === 1 ? 'player' : 'players'} connected`}
      </span>
      {note && (
        // Short, to fit beside the rest; pointing at it says why it matters.
        <span className="flex min-w-0 shrink-0 items-center gap-[0.4em] whitespace-nowrap text-warn" title={note.full}>
          <WifiOff className="h-[1.1em] w-[1.1em] shrink-0" aria-hidden="true" />
          {note.short}
          <span className="sr-only">: {note.full}</span>
        </span>
      )}
      <span className="ml-auto flex min-w-0 items-center gap-[1.2rem] whitespace-nowrap">
        {ORG_NAME && <span>Presented by {ORG_NAME}</span>}
        {/* Between games only: a click mid-game would pull the instructor away from the room. */}
        {(lobby || props.phase === 'awards') && <SupportLink />}
        {/* On a narrow screen the keys are cut short before anything else is; pointing at them shows them all. */}
        <span className="min-w-0 truncate text-faint" aria-hidden="true" title={hints}>
          {hints}
        </span>
      </span>
    </footer>
  )
}
