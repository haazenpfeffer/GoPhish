import { CircleCheck, Lock, MessageSquare, TriangleAlert } from 'lucide-react'
import { type Picture, refang } from '../../questions/schema.ts'
import type { CardOption } from '../../state/deck.ts'
import { LetterBadge } from '../ui/LetterBadge.tsx'
import { UrlText } from '../ui/UrlText.tsx'
import { Mark } from './Callouts.tsx'

/**
 * Picture answers: five small mock-ups (text messages, inbox rows, sign-in
 * windows or chat requests) to pick from, lettered like the phones' buttons.
 * `pictures` come in the order the players see them, one per option. After
 * the reveal the right one is marked and the others fade a little.
 *
 * Like every mock-up, these are drawn in plain HTML: no screenshots, no real
 * logos, and an address is only ever text. Every size is in em, so the screen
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

/** One picture, drawn by its look. */
export function PictureView({ picture }: { picture: Picture }) {
  switch (picture.look) {
    case 'text':
      return (
        <div className="mail rounded-[0.5em] px-[0.7em] py-[0.55em] text-[0.85em] shadow-md">
          <p className="mail-muted flex items-center gap-[0.35em] text-[0.82em] font-semibold">
            <MessageSquare className="h-[1em] w-[1em] shrink-0" aria-hidden="true" />
            Text from {picture.from}
          </p>
          <p className="sms-bubble mt-[0.35em] rounded-[0.9em] rounded-bl-[0.2em] px-[0.7em] py-[0.45em] leading-snug [overflow-wrap:anywhere]">{picture.text}</p>
        </div>
      )
    case 'inbox': {
      const initial = picture.from.trim().charAt(0).toUpperCase() || '?'
      return (
        <div className="mail flex items-start gap-[0.55em] rounded-[0.5em] px-[0.7em] py-[0.55em] text-[0.85em] shadow-md">
          <div aria-hidden="true" className="mail-avatar flex h-[2em] w-[2em] shrink-0 items-center justify-center rounded-full font-bold">
            {initial}
          </div>
          <div className="min-w-0 flex-1 leading-snug">
            <p className="flex items-baseline justify-between gap-[0.5em]">
              <span className="truncate font-bold">{picture.from}</span>
              {picture.time && <span className="mail-muted shrink-0 text-[0.85em]">{picture.time}</span>}
            </p>
            <p className="truncate font-semibold">{picture.subject}</p>
            {picture.preview && <p className="mail-muted line-clamp-2 text-[0.92em]">{picture.preview}</p>}
          </div>
        </div>
      )
    }
    case 'signin': {
      const address = refang(picture.address)
      return (
        <div className="browser overflow-hidden rounded-[0.5em] text-[0.85em] shadow-md">
          <div className="browser-bar flex items-center gap-[0.35em] px-[0.5em] py-[0.35em]">
            <span className="browser-dot" aria-hidden="true" />
            <span className="browser-address flex min-w-0 flex-1 items-center gap-[0.3em] rounded-full px-[0.6em] py-[0.15em] font-mono text-[0.85em] leading-tight [overflow-wrap:anywhere]">
              <Lock className="h-[0.9em] w-[0.9em] shrink-0" aria-hidden="true" />
              <span className="min-w-0">
                <UrlText text={address} />
              </span>
            </span>
          </div>
          <div className="popup-page px-[0.8em] py-[0.55em]">
            <p className="font-bold leading-tight">{picture.title}</p>
            {picture.note && <p className="mail-muted mt-[0.15em] text-[0.88em] leading-snug">{picture.note}</p>}
            <span aria-hidden="true" className="popup-field mt-[0.4em] block h-[1.4em] rounded-[0.3em] border" />
            <span aria-hidden="true" className="popup-button mt-[0.35em] block h-[1.4em] w-[45%] rounded-[0.3em]" />
          </div>
        </div>
      )
    }
    case 'chat': {
      const initial = picture.name.trim().charAt(0).toUpperCase() || '?'
      return (
        <div className="mail rounded-[0.5em] px-[0.7em] py-[0.55em] text-[0.85em] shadow-md">
          <div className="flex items-center gap-[0.5em]">
            <div aria-hidden="true" className="mail-avatar flex h-[2em] w-[2em] shrink-0 items-center justify-center rounded-full font-bold">
              {initial}
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="flex flex-wrap items-center gap-x-[0.4em] font-bold">
                {picture.name}
                {picture.external && (
                  <span className="mail-banner inline-flex items-center gap-[0.2em] rounded-[0.3em] px-[0.35em] text-[0.75em] font-bold">
                    <TriangleAlert className="h-[1em] w-[1em]" aria-hidden="true" />
                    External
                  </span>
                )}
              </p>
              {picture.org && <p className="mail-muted truncate text-[0.88em]">{picture.org}</p>}
            </div>
          </div>
          <p className="mail-muted mt-[0.3em] text-[0.8em] font-semibold">Wants to chat with you</p>
          <p className="sms-bubble mt-[0.2em] rounded-[0.6em] px-[0.6em] py-[0.35em] leading-snug [overflow-wrap:anywhere]">{picture.text}</p>
        </div>
      )
    }
  }
}
