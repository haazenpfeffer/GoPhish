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
function relayNote(reach: RoomReach, turn: TurnStatus | null): string | null {
  if (reach !== 'far') return null
  switch (turn) {
    case 'not-set-up':
      return 'Fast relay not set up (see DEPLOY.md), so phones on strict Wi-Fi join more slowly.'
    case 'refused':
      return 'Fast relay keys refused, so phones on strict Wi-Fi join more slowly.'
    case 'unreachable':
      return 'Fast relay not answering, so phones on strict Wi-Fi join more slowly.'
    case 'limit':
      return 'Fast relay used up for today, so phones on strict Wi-Fi join more slowly.'
    default:
      return null
  }
}

/**
 * The strip along the bottom of every host screen: how to join (so someone
 * arriving late, or whose phone died, can get back in at any point), who is
 * presenting, how many phones are connected, and the keys.
 */
export function HostFooter(props: { code: string | null; join: JoinAddress; phase: Phase; turn: TurnStatus | null; reach: RoomReach; online: number }) {
  const note = relayNote(props.reach, props.turn)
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
        {props.online} of {MAX_PLAYERS} phones connected
      </span>
      {note && (
        <span className="flex min-w-0 items-center gap-[0.4em] text-warn">
          <WifiOff className="h-[1.1em] w-[1.1em] shrink-0" aria-hidden="true" />
          <span className="truncate">{note}</span>
        </span>
      )}
      <span className="ml-auto flex items-center gap-[1.2rem] whitespace-nowrap">
        {ORG_NAME && <span>Presented by {ORG_NAME}</span>}
        {/* Between games only: a click mid-game would pull the instructor away from the room. */}
        {(props.phase === 'lobby' || props.phase === 'awards') && <SupportLink />}
        <span className="text-faint" aria-hidden="true">
          {props.phase === 'lobby' ? 'Space: start · V: big view · F: fullscreen · M: sound' : 'Space: next · Esc: pause · S: skip · D: discussion · V: big view · F: fullscreen · M: sound'}
        </span>
      </span>
    </footer>
  )
}
