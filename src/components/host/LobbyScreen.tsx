import { Building2, Clock, Flame, Layers, ListOrdered, WifiOff, X } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import type { ReactNode } from 'react'
import type { RosterEntry } from '../../net/protocol.ts'
import {
  CATEGORIES,
  type CategoryId,
  type GameSettings,
  MAX_PLAYERS,
  PER_ROUND_CHOICES,
  ROUND_CHOICES,
  ROUND_LOOKS,
  ROUND_PLANS,
  TIMER_CHOICES,
} from '../../state/rules.ts'
import { HOUSE, isOwnCompany } from '../../questions/rebrand.ts'
import { ORG_NAME } from '../../utils/branding.ts'
import type { JoinAddress } from '../../utils/joinAddress.ts'
import { Button } from '../ui/Button.tsx'
import { CodeTiles } from '../ui/CodeTiles.tsx'
import { FishAvatar } from '../ui/FishAvatar.tsx'
import { Logo } from '../ui/Logo.tsx'
import { Segmented } from '../ui/Segmented.tsx'
import { Toggle } from '../ui/Toggle.tsx'

/**
 * A text size (in rem) that keeps the address to type on one line of the join
 * card, however long the site's name is. A monospace letter is about 0.6 of the text size wide.
 */
function addressSize(address: string): number {
  return Math.min(1.05, 16.5 / (address.length * 0.62))
}

/**
 * The host screen before a game: how to join (QR code, address and room code),
 * who is here (24 places, filled as phones join), the settings, and Start.
 */
export function LobbyScreen(props: {
  code: string | null
  join: JoinAddress
  /** A sentence about trouble with the room service, if any. */
  problem: string | null
  roster: readonly RosterEntry[]
  settings: GameSettings
  canStart: boolean
  /** How many questions each round of this game would get (empty: none match the settings). */
  dealt: readonly number[]
  /** How many questions in the bank are new and not yet checked by a person (data/questions/generated). */
  unreviewed: number
  onSettings: (change: Partial<GameSettings>) => void
  /** Open the Company setting (the host's own domain for the questions). */
  onCompany: () => void
  /** The own company's logo, if the host gave one: shown on the Company button. */
  logo?: string | null
  onRemove: (id: string) => void
  onStart: () => void
}) {
  const { roster, settings } = props
  const noQuestions = props.dealt.length === 0
  // A note under the room code (joining is broken, or this is a localhost address) needs room, so the QR code shrinks to make it.
  const crowded = Boolean(props.problem) || props.join.isLoopback

  return (
    <main className="flex h-full gap-[1.1rem] px-[1.3rem] pt-[1rem] pb-[0.8rem]">
      {/* Left: the game's name and how to join */}
      <div className="flex w-[18.5rem] shrink-0 flex-col gap-[0.7rem]">
        <header>
          <h1>
            <Logo className="text-[1.7rem]" />
          </h1>
          <p className="mt-[0.45rem] text-[0.85rem] font-semibold text-dim">Spot the lure before it hooks you.</p>
          {ORG_NAME && <p className="mt-[0.15rem] text-[0.7rem] text-faint">Presented by {ORG_NAME}</p>}
        </header>
        <section
          aria-label="Join on your phone"
          className={`flex min-h-0 flex-1 flex-col items-center justify-center ${crowded ? 'gap-[0.4rem]' : 'gap-[0.65rem]'} rounded-[1.2rem] border border-line bg-panel/90 p-[1rem] text-center`}
        >
          <div>
            <p className="eyebrow text-[0.75rem]">Phones out</p>
            <h2 className="text-[1.45rem] leading-tight font-extrabold tracking-tight">Join on your phone</h2>
          </div>
          {props.join.url ? (
            <div className="rounded-[0.8rem] bg-white p-[0.5rem] shadow-lg">
              <QRCodeSVG
                value={props.join.url}
                title={`QR code: ${props.join.url}`}
                className={`block ${crowded ? 'h-[6.4rem] w-[6.4rem]' : 'h-[8.6rem] w-[8.6rem]'}`}
                marginSize={0}
              />
            </div>
          ) : (
            <div className={`flex ${crowded ? 'h-[7.4rem] w-[7.4rem]' : 'h-[9.6rem] w-[9.6rem]'} items-center justify-center rounded-[0.8rem] border border-dashed border-edge text-[0.8rem] text-dim`}>
              Opening a room…
            </div>
          )}
          {props.join.isLoopback ? (
            // A phone can't open this computer's "localhost": the QR code and the address would lead nowhere.
            <p className="text-[0.7rem] leading-snug text-warn">
              Phones can’t open “{props.join.typed}”. Open this page at your computer’s network address instead: it’s the “Network” line that{' '}
              <span className="font-mono">npm run dev</span> prints.
            </p>
          ) : (
            <p className="text-[0.8rem] leading-snug text-dim">
              or open
              <span className="my-[0.1rem] block font-mono font-bold whitespace-nowrap text-ink" style={{ fontSize: `${addressSize(props.join.typed)}rem` }}>
                {props.join.typed}
              </span>
              and enter
            </p>
          )}
          {props.code ? <CodeTiles code={props.code} className="text-[2.9rem]" /> : <div className="h-[2.9rem]" />}
          {props.problem && (
            <p role="alert" className="text-[0.7rem] leading-snug text-warn">
              {props.problem}
            </p>
          )}
        </section>
      </div>

      {/* Right: who is here, the settings, and Start */}
      <div className="flex min-w-0 flex-1 flex-col gap-[0.7rem]">
        <PlayerGrid roster={roster} onRemove={props.onRemove} />
        <SettingsPanel settings={settings} unreviewed={props.unreviewed} onSettings={props.onSettings} onCompany={props.onCompany} logo={props.logo ?? null} />
        <div className="flex items-center justify-end gap-[1rem]">
          <div className="text-right text-[0.7rem] leading-snug text-dim">
            <p>{questionNote(props.dealt, settings, props.unreviewed)}</p>
            {noQuestions ? null : (
              <p>{props.canStart ? 'Late arrivals can join after the start and play along, without a score.' : 'Start unlocks when the first phone joins.'}</p>
            )}
          </div>
          <Button variant="primary" size="xl" disabled={!props.canStart} onClick={props.onStart}>
            {noQuestions ? 'No questions' : props.canStart ? 'Start the game' : 'Waiting for players'}
          </Button>
        </div>
      </div>
    </main>
  )
}

/**
 * "This game: 6 + 6 + 6 questions", or why there are fewer (or none). When the
 * bank runs short and beta questions would help, it says so.
 */
export function questionNote(dealt: readonly number[], settings: GameSettings, unreviewed: number): string {
  const beta = unreviewed > 0 && !settings.unreviewed ? ' Include beta questions for more.' : ''
  if (dealt.length === 0) return `No questions match these settings yet. Switch on more categories.${beta}`
  const total = dealt.reduce((sum, n) => sum + n, 0)
  const short = dealt.some((n) => n < settings.perRound)
  const kind = settings.mode === 'phish-or-legit' ? 'phishing-or-legit questions' : 'questions'
  return `This game: ${dealt.join(' + ')} = ${total} ${kind}${short ? ` (the bank is still small for some rounds).${beta}` : '.'}`
}

/**
 * Who is here, in 24 places (4 across, 6 down): a filled place for each phone,
 * an empty outline for each place still free, so "how full is the room" reads at a glance.
 */
function PlayerGrid({ roster, onRemove }: { roster: readonly RosterEntry[]; onRemove: (id: string) => void }) {
  const free = Math.max(0, MAX_PLAYERS - roster.length)
  return (
    <section aria-label="Players" className="flex min-h-0 flex-1 flex-col gap-[0.5rem] rounded-[1.2rem] border border-line bg-panel/90 p-[0.85rem]">
      {/* Room on the right for the fullscreen button, which sits over this corner. */}
      {/* Room on the right for the screen's buttons, which sit in this row. */}
      <h2 className="flex min-h-[1.9rem] items-baseline gap-[0.6rem] pr-[10.5rem] text-[1.2rem] leading-tight font-extrabold tracking-tight">
        Players
        <span className="font-display text-[1.2rem] font-bold text-strong" aria-label={`${roster.length} of ${MAX_PLAYERS}`}>
          {roster.length}
          <span className="text-dim">/{MAX_PLAYERS}</span>
        </span>
        {roster.length === 0 && <span className="font-sans text-[0.75rem] font-normal tracking-normal text-dim">Nobody yet. Scan the code with a phone camera to join.</span>}
      </h2>
      <ul className="grid min-h-0 flex-1 grid-cols-4 grid-rows-6 gap-[0.3rem]">
        {roster.map((p) => (
          <li
            key={p.id}
            className={`anim-rise-in group relative flex min-w-0 items-center gap-[0.3rem] rounded-[0.55rem] border py-[0.1rem] pr-[0.95rem] pl-[0.25rem] ${
              p.online ? 'border-line bg-raised' : 'border-dashed border-edge bg-matte/60'
            }`}
          >
            <FishAvatar fish={p.fish} dim={!p.online} className="h-[1.45rem] w-[1.45rem] shrink-0" />
            <span className={`min-w-0 truncate text-[0.64rem] font-bold ${p.online ? '' : 'text-dim'}`} title={p.name}>
              {p.name}
            </span>
            {/* Offline shows three ways, never by color alone: a dashed outline, a faded fish and this icon. */}
            {!p.online && <WifiOff className="h-[0.7rem] w-[0.7rem] shrink-0 text-dim" role="img" aria-label="offline" />}
            <button
              type="button"
              onClick={() => onRemove(p.id)}
              className="absolute top-1/2 right-[0.15rem] -translate-y-1/2 rounded-full p-[0.15rem] text-faint opacity-70 group-hover:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100"
              aria-label={`Remove ${p.name}`}
              title={`Remove ${p.name}`}
            >
              <X className="h-[0.6rem] w-[0.6rem]" aria-hidden="true" />
            </button>
          </li>
        ))}
        {Array.from({ length: free }, (_, i) => (
          <li key={`free-${i}`} aria-hidden="true" className="rounded-[0.6rem] border border-dashed border-line/60" />
        ))}
      </ul>
    </section>
  )
}

/** One setting of the panel: its name above, the choice below, and a short note under that. */
function Setting({ icon, label, note, children }: { icon: ReactNode; label: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-[0.25rem]">
      <span className="flex items-center gap-[0.3rem] text-[0.68rem] font-semibold text-dim">
        {icon}
        {label}
      </span>
      {children}
      {note && <span className="truncate text-[0.56rem] text-faint">{note}</span>}
    </div>
  )
}

const ICON = 'h-[1.05em] w-[1.05em] shrink-0'

/**
 * The instructor's settings: all question types or phishing-or-legit only,
 * rounds, questions per round, answer time, Roast mode, discussion points, categories, whether to use beta (unreviewed)
 * questions, and the company the questions are set at.
 */
function SettingsPanel({
  settings,
  unreviewed,
  onSettings,
  onCompany,
  logo,
}: {
  settings: GameSettings
  unreviewed: number
  onSettings: (change: Partial<GameSettings>) => void
  onCompany: () => void
  logo: string | null
}) {
  const own = isOwnCompany(settings.company)
  const company = settings.company ?? HOUSE
  const plan = ROUND_PLANS[settings.rounds].map((tier) => ROUND_LOOKS[tier].label).join(' → ')
  const toggleCategory = (id: CategoryId, on: boolean) => {
    const next = on ? [...settings.categories, id] : settings.categories.filter((c) => c !== id)
    if (next.length > 0) onSettings({ categories: next })
  }
  const lastOne = settings.categories.length === 1

  return (
    <section aria-label="Game settings" className="flex flex-col gap-[0.45rem] rounded-[1.2rem] border border-line bg-panel/90 p-[0.85rem]">
      <div className="flex items-center justify-between gap-[0.8rem]">
        {/* Every type of question, or only "phishing or legit?" ones (the Final Catch too). */}
        <Segmented
          compact
          label="Game"
          value={settings.mode}
          onChange={(mode) => onSettings({ mode })}
          options={[
            ['mix', 'All types'],
            ['phish-or-legit', 'Phishing or legit only'],
          ]}
        />
        <div className="flex min-w-0 items-center gap-[0.4rem]">
          {/* The company the questions are set at: Bluegrass Freight, or the host's own (CompanyDialog). */}
          <button
            type="button"
            onClick={onCompany}
            aria-label={`Company: ${company.name}`}
            title={own ? `Questions set at ${company.name} (${company.domain})` : 'Set the questions at your own company'}
            className={`inline-flex max-w-[10rem] min-w-0 items-center gap-[0.35em] rounded-full border px-[0.8em] py-[0.35em] text-[0.6rem] font-semibold transition-colors ${
              own ? 'border-strong bg-raised text-ink' : 'border-line bg-raised text-dim hover:border-edge hover:text-ink'
            }`}
          >
            {logo ? (
              <img src={logo} alt="" data-company-logo="" className="h-[1.3em] w-[1.3em] shrink-0 rounded-full bg-white object-contain p-[0.1em]" />
            ) : (
              <Building2 className="h-[1em] w-[1em] shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">{company.name}</span>
          </button>
          {/* Talk it over after each answer. Can also be switched mid-game: the D key, the button at the top right, or the host remote. */}
          <Toggle
            on={settings.discuss}
            label="Discussion points"
            title={settings.discuss ? 'On: talk it over after each answer, with the points on the host remote' : 'Off: straight on to the next question'}
            onChange={(on) => onSettings({ discuss: on })}
            className="text-[0.6rem]"
          />
          {/* Beta questions: new ones nobody has reviewed yet. Only shown while some are waiting; they stay out of games unless this is on. */}
          {unreviewed > 0 && (
            <Toggle
              on={settings.unreviewed}
              label="Include beta questions"
              title={`${unreviewed} generated questions not reviewed yet`}
              onChange={(on) => onSettings({ unreviewed: on })}
              className="text-[0.6rem]"
            />
          )}
        </div>
      </div>
      <div className="grid grid-cols-[auto_auto_auto_auto] justify-between gap-x-[0.8rem]">
        <Setting icon={<Layers className={ICON} aria-hidden="true" />} label="Rounds" note={plan}>
          <Segmented compact label="Rounds" value={settings.rounds} onChange={(rounds) => onSettings({ rounds })} options={ROUND_CHOICES.map((n) => [n, String(n)] as const)} />
        </Setting>
        <Setting icon={<ListOrdered className={ICON} aria-hidden="true" />} label="Questions per round">
          <Segmented
            compact
            label="Questions per round"
            value={settings.perRound}
            onChange={(perRound) => onSettings({ perRound })}
            options={PER_ROUND_CHOICES.map((n) => [n, String(n)] as const)}
          />
        </Setting>
        <Setting icon={<Clock className={ICON} aria-hidden="true" />} label="Answer timer">
          <Segmented compact label="Answer timer" value={settings.timer} onChange={(timer) => onSettings({ timer })} options={TIMER_CHOICES.map((n) => [n, `${n}s`] as const)} />
        </Setting>
        <Setting icon={<Flame className={ICON} aria-hidden="true" />} label="Roast mode" note={settings.roast ? 'Teasing awards included' : 'Only the kind awards'}>
          <Segmented
            compact
            label="Roast mode"
            value={settings.roast ? 'on' : 'off'}
            onChange={(v) => onSettings({ roast: v === 'on' })}
            options={[
              ['on', 'On'],
              ['off', 'Off'],
            ]}
          />
        </Setting>
      </div>
      <div role="group" aria-label="Categories" className="flex flex-wrap gap-[0.3rem] pt-[0.15rem]">
        {CATEGORIES.map((c) => {
          const on = settings.categories.includes(c.id)
          return (
            <Toggle
              key={c.id}
              on={on}
              label={c.label}
              // At least one category stays on.
              disabled={on && lastOne}
              title={on && lastOne ? 'At least one category stays on' : undefined}
              onChange={(next) => toggleCategory(c.id, next)}
              className="text-[0.66rem]"
            />
          )
        })}
      </div>
    </section>
  )
}
