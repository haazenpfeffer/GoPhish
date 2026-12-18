import { CircleCheck, Lock, MessageSquare, Phone, PhoneOff, ShieldCheck, TriangleAlert } from 'lucide-react'
import { type Picture, refang, type ScreenPoint } from '../../questions/schema.ts'
import type { CardOption } from '../../state/deck.ts'
import { LetterBadge } from '../ui/LetterBadge.tsx'
import { UrlText } from '../ui/UrlText.tsx'
import { Mark } from './Callouts.tsx'
import { PageLogo, SenderPicture } from './CompanyLogo.tsx'

/**
 * Picture answers: five small mock-ups (text messages, inbox rows, sign-in
 * windows or chat requests) to pick from, lettered like the phones' buttons.
 * `pictures` come in the order the players see them, one per option. After
 * the reveal the right one is marked and the others fade a little.
 *
 * Like every mock-up, these are drawn in plain HTML: no screenshots, no real
 * logos (only the host's own, when they gave one: see CompanyLogo.tsx), and
 * an address is only ever text. Every size is in em, so the screen
 * around them decides how big they are drawn.
 */
export function PictureTiles(props: {
  pictures: readonly Picture[]
  options: readonly CardOption[]
  /** The bank's letter for an option as shown (callouts are written against the bank's letters). */
  written?: (id: string) => string | null
  right?: string | null
}) {
  return (
    <ol aria-label="The pictures" className="grid grid-cols-2 gap-[0.5em]">
      {props.options.map((option, i) => {
        const picture = props.pictures[i]
        if (!picture) return null
        const isRight = props.right === option.id
        const faded = typeof props.right === 'string' && !isRight
        return (
          <Mark
            key={option.id}
            anchor={`option:${props.written?.(option.id) ?? option.id}`}
            as="li"
            // The fifth picture sits centered under the other four rather than leaving a gap beside it.
            className={`flex flex-col gap-[0.35em] rounded-[0.6em] border p-[0.45em] transition-opacity ${isRight ? 'border-strong bg-raised' : 'border-line bg-panel/90'} ${faded ? 'opacity-60' : ''} ${i === 4 ? 'col-span-2 w-[calc(50%-0.25em)] justify-self-center' : ''}`}
          >
            <div className="flex items-center gap-[0.45em]">
              <LetterBadge id={option.id} />
              <span className="sr-only">{option.id.toUpperCase()}. </span>
              <span className="min-w-0 flex-1 truncate text-[0.8em] font-semibold text-dim">{option.label}</span>
              {isRight && (
                <span className="flex shrink-0 items-center gap-[0.25em] text-[0.8em] font-bold text-strong">
                  <CircleCheck className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
                  Right answer
                </span>
              )}
            </div>
            <PictureView picture={picture} />
          </Mark>
        )
      })}
    </ol>
  )
}

/**
 * One picture, drawn by its look. `point` rings one part of it (a question's
 * example screen: see QuestionView), so the room knows what the question
 * means by "the padlock" or "the External label". Each part is a callout's
 * anchor ("screen:link": see SCREEN_PARTS), for a phish-or-legit question's tells.
 */
export function PictureView({ picture, point }: { picture: Picture; point?: ScreenPoint | undefined }) {
  const ring = (part: ScreenPoint) => (point === part ? 'screen-point' : '')
  switch (picture.look) {
    case 'text':
      return (
        <div className="mail rounded-[0.5em] px-[0.7em] py-[0.55em] text-[0.85em] shadow-md">
          <Mark anchor="screen:from" as="p" className="mail-muted flex items-center gap-[0.35em] text-[0.82em] font-semibold">
            <MessageSquare className="h-[1em] w-[1em] shrink-0" aria-hidden="true" />
            Text from {picture.from}
          </Mark>
          <div className="sms-bubble mt-[0.35em] rounded-[0.9em] rounded-bl-[0.2em] px-[0.7em] py-[0.45em] leading-snug [overflow-wrap:anywhere]">
            <Mark anchor="screen:text" as="p">
              {picture.text}
            </Mark>
            {picture.link && <LinkText address={picture.link} />}
          </div>
        </div>
      )
    case 'inbox': {
      return (
        <div className="mail flex items-start gap-[0.55em] rounded-[0.5em] px-[0.7em] py-[0.55em] text-[0.85em] shadow-md">
          <SenderPicture sender={{ name: picture.from }} className="h-[2em] w-[2em]" />
          <div className="min-w-0 flex-1 leading-snug">
            <p className="flex items-baseline justify-between gap-[0.5em]">
              <Mark anchor="screen:from" as="span" className="truncate font-bold">
                {picture.from}
              </Mark>
              {picture.time && <span className="mail-muted shrink-0 text-[0.85em]">{picture.time}</span>}
            </p>
            <Mark anchor="screen:subject" as="p" className="truncate font-semibold">
              {picture.subject}
            </Mark>
            {picture.preview && (
              <Mark anchor="screen:preview" as="p" className="mail-muted line-clamp-2 text-[0.92em]">
                {picture.preview}
              </Mark>
            )}
          </div>
        </div>
      )
    }
    case 'signin': {
      return (
        <div className="browser overflow-hidden rounded-[0.5em] text-[0.85em] shadow-md">
          <BrowserBar address={picture.address} padlock={ring('padlock')} />
          <div className="popup-page px-[0.8em] py-[0.55em]">
            <PageLogo title={picture.title} address={picture.address} />
            <Mark anchor="screen:title" as="p" className="font-bold leading-tight">
              {picture.title}
            </Mark>
            {picture.note && (
              <Mark anchor="screen:note" as="p" className="mail-muted mt-[0.15em] text-[0.88em] leading-snug">
                {picture.note}
              </Mark>
            )}
            {/* A field and a button with their words in, so it reads as a sign-in form rather than grey bars. */}
            <span aria-hidden="true" className="popup-field mt-[0.4em] flex h-[1.5em] items-center rounded-[0.3em] border px-[0.45em] text-[0.8em]">
              <span className="mail-muted truncate">Email address</span>
            </span>
            <span aria-hidden="true" className="popup-button mt-[0.35em] flex h-[1.5em] w-[45%] items-center justify-center rounded-[0.3em] text-[0.8em] font-semibold">
              Next
            </span>
          </div>
        </div>
      )
    }
    case 'chat': {
      return (
        <div className="mail rounded-[0.5em] px-[0.7em] py-[0.55em] text-[0.85em] shadow-md">
          <div className="flex items-center gap-[0.5em]">
            <SenderPicture sender={{ name: picture.name, ...(picture.org ? { org: picture.org } : {}) }} className="h-[2em] w-[2em]" />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="flex flex-wrap items-center gap-x-[0.4em] font-bold">
                <Mark anchor="screen:name" as="span">
                  {picture.name}
                </Mark>
                {picture.external && (
                  <Mark
                    anchor="screen:external"
                    as="span"
                    className={`mail-banner inline-flex items-center gap-[0.2em] rounded-[0.3em] px-[0.35em] text-[0.75em] font-bold ${ring('external')}`}
                  >
                    <TriangleAlert className="h-[1em] w-[1em]" aria-hidden="true" />
                    External
                  </Mark>
                )}
              </p>
              {picture.org && (
                <Mark anchor="screen:org" as="p" className="mail-muted truncate text-[0.88em]">
                  {picture.org}
                </Mark>
              )}
            </div>
          </div>
          <p className="mail-muted mt-[0.3em] text-[0.8em] font-semibold">Wants to chat with you</p>
          <div className="sms-bubble mt-[0.2em] rounded-[0.6em] px-[0.6em] py-[0.35em] leading-snug [overflow-wrap:anywhere]">
            <Mark anchor="screen:text" as="p">
              {picture.text}
            </Mark>
            {picture.link && <LinkText address={picture.link} />}
          </div>
        </div>
      )
    }
    case 'call': {
      return (
        <div className="phone-screen flex flex-col items-center rounded-[0.9em] px-[0.9em] pt-[0.8em] pb-[0.9em] text-center text-[0.85em] shadow-md">
          <Mark anchor="screen:label" as="p" className="phone-muted text-[0.85em] font-semibold">
            {picture.label ?? 'Incoming call'}
          </Mark>
          <SenderPicture sender={{ name: picture.name }} className="mt-[0.5em] h-[3em] w-[3em] text-[1.1em]" />
          <Mark anchor="screen:caller" className={`mt-[0.45em] px-[0.4em] leading-tight ${ring('caller')}`}>
            <p className="text-[1.2em] font-bold [overflow-wrap:anywhere]">{picture.name}</p>
            <p className="phone-muted mt-[0.1em] font-mono">{picture.number}</p>
          </Mark>
          <div aria-hidden="true" className="mt-[0.9em] flex gap-[3em] text-[0.8em] font-semibold">
            <span className="flex flex-col items-center gap-[0.25em]">
              <span className="phone-decline flex h-[2.6em] w-[2.6em] items-center justify-center rounded-full">
                <PhoneOff className="h-[1.2em] w-[1.2em]" />
              </span>
              Decline
            </span>
            <span className="flex flex-col items-center gap-[0.25em]">
              <span className="phone-accept flex h-[2.6em] w-[2.6em] items-center justify-center rounded-full">
                <Phone className="h-[1.2em] w-[1.2em]" />
              </span>
              Accept
            </span>
          </div>
        </div>
      )
    }
    case 'approval': {
      return (
        <div className="phone-screen rounded-[0.9em] px-[0.9em] py-[0.8em] text-[0.85em] shadow-md">
          <p className="phone-muted flex items-center gap-[0.35em] text-[0.85em] font-semibold">
            <ShieldCheck className="h-[1.1em] w-[1.1em] shrink-0" aria-hidden="true" />
            Sign-in request
          </p>
          <Mark anchor="screen:title" as="p" className="mt-[0.45em] text-[1.2em] leading-tight font-bold">
            {picture.title}
          </Mark>
          <Mark anchor="screen:account" as="p" className="mt-[0.2em] font-mono text-[0.92em] [overflow-wrap:anywhere]">
            {picture.account}
          </Mark>
          {picture.note && (
            <Mark anchor="screen:note" as="p" className="phone-muted mt-[0.15em] text-[0.92em] leading-snug">
              {picture.note}
            </Mark>
          )}
          <div className="mt-[0.75em] grid grid-cols-2 gap-[0.5em] text-center font-bold">
            <span className="phone-button rounded-[0.45em] py-[0.35em]">Deny</span>
            <span className="phone-button rounded-[0.45em] py-[0.35em]">Approve</span>
          </div>
        </div>
      )
    }
    case 'prompt': {
      const buttons = picture.buttons ?? []
      return (
        <div className="browser overflow-hidden rounded-[0.5em] text-[0.85em] shadow-md">
          <BrowserBar address={picture.address} />
          <div className="popup-page px-[0.8em] py-[0.7em]">
            <div className="popup-card rounded-[0.45em] px-[0.9em] py-[0.7em]">
              <Mark anchor="screen:title" as="p" className="leading-tight font-bold [overflow-wrap:anywhere]">
                {picture.title}
              </Mark>
              {picture.note && (
                <Mark anchor="screen:note" as="p" className="mail-muted mt-[0.2em] text-[0.92em] leading-snug">
                  {picture.note}
                </Mark>
              )}
              <Mark anchor="screen:lines" className={`mt-[0.4em] px-[0.2em] ${ring('lines')}`}>
                <ul className="flex flex-col gap-[0.15em] leading-snug">
                  {picture.lines.map((line, i) => (
                    <li key={i} className="flex gap-[0.45em]">
                      <span aria-hidden="true">•</span>
                      <span className="min-w-0 [overflow-wrap:anywhere]">{line}</span>
                    </li>
                  ))}
                </ul>
              </Mark>
              {buttons.length > 0 && (
                <Mark anchor="screen:buttons" className="mt-[0.65em] flex flex-wrap justify-end gap-[0.4em] text-[0.92em] font-bold">
                  {buttons.map((label, i) => (
                    <span key={i} className={`rounded-[0.3em] px-[0.8em] py-[0.25em] ${i === buttons.length - 1 ? 'popup-button' : 'popup-ghost border'}`}>
                      {label}
                    </span>
                  ))}
                </Mark>
              )}
            </div>
          </div>
        </div>
      )
    }
  }
}

/**
 * A browser's address bar: where the page is, as plain text (never a link),
 * with a padlock for an https address and "Not secure" for plain http. No
 * address draws an empty bar. `padlock` is a class for the padlock (its ring).
 */
function BrowserBar({ address, padlock = '' }: { address?: string | undefined; padlock?: string }) {
  const shown = address ? refang(address) : null
  const secure = shown !== null && /^https:/i.test(shown)
  return (
    <div className="browser-bar flex items-center gap-[0.35em] px-[0.5em] py-[0.35em]">
      <span className="browser-dot" aria-hidden="true" />
      {shown === null ? (
        <span aria-hidden="true" className="browser-address h-[1.4em] flex-1 rounded-full" />
      ) : (
        <Mark
          anchor="screen:address"
          as="span"
          className="browser-address flex min-w-0 flex-1 items-center gap-[0.3em] rounded-full px-[0.6em] py-[0.15em] font-mono text-[0.85em] leading-tight [overflow-wrap:anywhere]"
        >
          {secure ? (
            <span className={`flex shrink-0 rounded-[0.25em] ${padlock ? `${padlock} p-[0.15em]` : ''}`}>
              <Lock className={padlock ? 'h-[1.15em] w-[1.15em]' : 'h-[0.9em] w-[0.9em]'} aria-label="Padlock" role="img" />
            </span>
          ) : (
            <span className="shrink-0 font-sans text-[0.9em] font-semibold">Not secure</span>
          )}
          <span className="min-w-0">
            <UrlText text={shown} />
          </span>
        </Mark>
      )}
    </div>
  )
}

/**
 * A link in a text message or chat, underlined like one but only ever text
 * (never something to click). Written defanged in the bank; shown normally.
 */
function LinkText({ address }: { address: string }) {
  return (
    <Mark anchor="screen:link" as="p" className="mail-link mt-[0.2em] font-medium underline [overflow-wrap:anywhere]">
      <UrlText text={refang(address)} />
    </Mark>
  )
}
