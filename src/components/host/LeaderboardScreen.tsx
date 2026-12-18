import { ArrowDown, ArrowUp, ChevronRight, Crown, Minus, Trophy } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Player } from '../../state/gameReducer.ts'
import { standings } from '../../state/gameReducer.ts'
import { Button } from '../ui/Button.tsx'
import { FishAvatar } from '../ui/FishAvatar.tsx'
import { formatChange, formatPoints } from '../ui/points.ts'

/** How many players the host screen lists; everyone else sees their place on their phone. */
const SHOWN = 8
/** The height of one row, in rem (rows slide by this much per place). */
const ROW = 2.55

/**
 * The leaderboard after a round: the top 8, sliding from where they stood
 * before the round to where they stand now, each with the points they just
 * earned and how many places they moved (as an arrow and in words).
 */
export function LeaderboardScreen(props: {
  /** The players on the leaderboard: everyone there from the start. */
  players: readonly Player[]
  /** Anyone playing along (joined after the start): named, but not ranked. */
  along: readonly Player[]
  /** Points each player earned this round. */
  gained: Readonly<Record<string, number>>
  round: { number: number; total: number; name: string }
  final: boolean
  nextRound: string | null
  offline: ReadonlySet<string>
  /** On to the next round, or after the last one, the awards. */
  onNext: () => void
}) {
  const now = standings(props.players)
  const before = standings(props.players.map((p) => ({ id: p.id, score: p.score - (props.gained[p.id] ?? 0) })))
  const placeBefore = new Map(before.map((p, i) => [p.id, i]))
  const rankBefore = new Map(before.map((p) => [p.id, p.rank]))
  // After the first round everyone was level before it, so there are no places moved to show.
  const showMoves = before.some((p) => p.score !== 0)

  // First draw everyone where they were, then let them slide to their new places.
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), 700)
    return () => window.clearTimeout(timer)
  }, [])

  // Everyone who is in the top 8 now or was before, so a player dropping out of it slides away.
  const ids = new Set([...now.slice(0, SHOWN), ...before.slice(0, SHOWN)].map((p) => p.id))
  const byId = new Map(props.players.map((p) => [p.id, p]))
  const rest = Math.max(0, props.players.length - SHOWN)

  return (
    <main className="flex h-full flex-col items-center px-[2rem] pt-[1rem] pb-[0.6rem]">
      <p className="eyebrow text-[0.8rem]">{props.final ? 'Game over' : `After round ${props.round.number} of ${props.round.total} · ${props.round.name}`}</p>
      <h1 className="font-display text-[2.4rem] leading-none font-black tracking-tight">{props.final ? 'Final standings' : 'Leaderboard'}</h1>

      {/* The list sits in the middle of the space between the title and the button. */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center py-[0.6rem]">
      <ol aria-label="Top players" className="relative w-[40rem]" style={{ height: `${Math.min(SHOWN, now.length) * ROW}rem` }}>
        {[...ids].map((id) => {
          const player = byId.get(id)
          const place = now.findIndex((p) => p.id === id)
          const entry = now[place]
          if (!player || !entry) return null
          const from = placeBefore.get(id) ?? place
          const shownPlace = settled ? place : from
          const visible = shownPlace < SHOWN
          const moved = (rankBefore.get(id) ?? entry.rank) - entry.rank
          const gained = props.gained[id] ?? 0
          const away = props.offline.has(id)
          return (
            <li
              key={id}
              aria-hidden={place >= SHOWN}
              className="board-row absolute inset-x-0 flex items-center gap-[0.7rem] rounded-[0.7rem] border border-line bg-panel/90 px-[0.8rem]"
              style={{ height: `${ROW - 0.35}rem`, transform: `translateY(${shownPlace * ROW}rem)`, opacity: visible ? 1 : 0 }}
            >
              <span className="w-[2rem] text-center font-display text-[1.3rem] font-black tabular-nums">{entry.rank}</span>
              {/* A slot on every row, so the fish and names line up whether or not there's a crown. */}
              <span className="flex w-[1rem] shrink-0 justify-center">{entry.rank === 1 && <Crown className="h-[1rem] w-[1rem] text-strong" aria-label="In the lead" />}</span>
              <FishAvatar fish={player.fish} dim={away} className="h-[1.8rem] w-[1.8rem]" />
              <span className={`min-w-0 flex-1 truncate text-[1.05rem] font-bold ${away ? 'text-dim' : ''}`}>{player.name}</span>
              {showMoves ? <Movement moved={moved} /> : <span className="w-[4.2rem]" />}
              {/* A round can end in a loss: a dead wrong answer, or a lost wager, costs points. */}
              <span className={`w-[5rem] text-right text-[0.8rem] font-semibold tabular-nums ${gained < 0 ? 'text-phish' : 'text-legit'}`}>
                {gained !== 0 ? formatChange(gained) : ''}
              </span>
              <span className="w-[5.5rem] text-right text-[1.15rem] font-black tabular-nums">{formatPoints(entry.score)}</span>
            </li>
          )
        })}
      </ol>

      {rest > 0 && (
        <p className="mt-[0.5rem] text-[0.8rem] text-dim">
          …and {rest} more. Everyone can see their own place on their phone.
        </p>
      )}
      {props.along.length > 0 && (
        <p className="mt-[0.4rem] max-w-[40rem] text-center text-[0.8rem] text-dim">
          Joined late, so not ranked: {props.along.map((p) => p.name).join(', ')}
        </p>
      )}
      </div>

      <div className="flex shrink-0 flex-col items-center gap-[0.4rem]">
        {props.final ? (
          <Button variant="primary" size="xl" onClick={props.onNext}>
            <Trophy className="h-[1em] w-[1em]" aria-hidden="true" />
            On to the awards
          </Button>
        ) : (
          <Button variant="primary" size="xl" onClick={props.onNext}>
            {props.nextRound ? `Round ${props.round.number + 1}: ${props.nextRound}` : 'Next round'}
            <ChevronRight className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
          </Button>
        )}
      </div>
    </main>
  )
}

/** Places moved this round: an arrow and the words, never the color alone. */
function Movement({ moved }: { moved: number }) {
  if (moved === 0) {
    return (
      <span className="flex w-[4.2rem] items-center gap-[0.2rem] text-[0.7rem] text-dim">
        <Minus className="h-[1em] w-[1em]" aria-hidden="true" />
        same
      </span>
    )
  }
  const up = moved > 0
  const Icon = up ? ArrowUp : ArrowDown
  return (
    <span className={`flex w-[4.2rem] items-center gap-[0.2rem] text-[0.7rem] font-bold ${up ? 'text-legit' : 'text-phish'}`}>
      <Icon className="h-[1em] w-[1em]" aria-hidden="true" />
      {up ? 'up' : 'down'} {Math.abs(moved)}
    </span>
  )
}
