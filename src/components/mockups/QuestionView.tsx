import { CircleCheck, MessagesSquare } from 'lucide-react'
import type { QuestionContent, QuestionType, Screen } from '../../questions/schema.ts'
import type { CardOption } from '../../state/deck.ts'
import { LetterBadge } from '../ui/LetterBadge.tsx'
import { UrlText } from '../ui/UrlText.tsx'
import { Mark } from './Callouts.tsx'
import { EmailMockup } from './EmailMockup.tsx'
import { HeaderMockup } from './HeaderMockup.tsx'
import { PictureTiles, PictureView } from './PictureTiles.tsx'
import { PopupMockup } from './PopupMockup.tsx'

/**
 * Whether a question's options are what the room looks at (five web
 * addresses, four items to rank, the five answers to a question), so they're
 * drawn as big tiles with the content. Other questions show their content (an
 * email, a pop-up, a story, a multiple-choice question's example screen) and
 * list the options beside it.
 */
export function optionsInView(type: QuestionType, content: QuestionContent): boolean {
  return type === 'which-url' || type === 'rank-it' || (type === 'multiple-choice' && !content.screen)
}

/**
 * What a question shows, whatever its type: the line of context, then the
 * email, the headers, the pop-up or the story, and for the types whose
 * options are the thing to look at, the options as tiles. The host screen
 * draws it big (with callouts at the reveal); a phone draws the same thing in
 * its "Look closer" view.
 *
 * Every size is in em, so the screen around it decides how big it is drawn.
 */
export function QuestionView(props: {
  type: QuestionType
  content: QuestionContent
  /** The one-line question already shown above: a question that is the prompt isn't written twice. */
  prompt: string
  options: readonly CardOption[]
  /** The bank's letter for an option as shown (callouts are written against the bank's letters). */
  written?: (id: string) => string | null
  /** After the reveal: the right answer (a button's id, or for rank-it every id from first to last). */
  right?: string | readonly string[] | null
  /** A part of a story (a scenario told in stages): which part, of how many. */
  part?: { number: number; of: number } | null
}) {
  const { content, type } = props
  return (
    <div className="flex flex-col gap-[0.6em]">
      {content.setup && (
        <Mark anchor="setup" as="p" className="rounded-r-[0.5em] border-l-[0.25em] border-sea bg-panel/80 px-[0.8em] py-[0.4em] text-[0.95em] leading-snug">
          {content.setup}
        </Mark>
      )}
      {content.email && <EmailMockup email={content.email} />}
      {content.headers && <HeaderMockup headers={content.headers} />}
      {content.popup && <PopupMockup popup={content.popup} />}
      {content.scenario && <ScenarioCard text={content.scenario} part={props.part ?? null} />}
      {content.question && content.question !== props.prompt && (
        <Mark anchor="question" as="p" className="text-[1.15em] leading-snug font-semibold">
          {content.question}
        </Mark>
      )}
      {content.screen && <ScreenCard screen={content.screen} judged={type === 'phish-or-legit'} />}
      {content.pictures ? (
        <PictureTiles pictures={content.pictures} options={props.options} written={props.written} right={typeof props.right === 'string' ? props.right : null} />
      ) : optionsInView(type, content) && (
        <OptionTiles options={props.options} mono={type === 'which-url'} written={props.written} right={props.right ?? null} />
      )}
    </div>
  )
}

/**
 * A question's example screen: the browser window, call or prompt the
 * question is about, drawn big enough to read across the room, with the
 * part the question means ringed. Callout: `screen` (and its parts:
 * `screen:link` and so on). `judged`: the screen is the whole question (a
 * phish-or-legit text or sign-in page), so it's drawn bigger still.
 */
function ScreenCard({ screen, judged }: { screen: Screen; judged: boolean }) {
  return (
    <Mark anchor="screen" className={`mx-auto w-full ${judged ? 'max-w-[26em] text-[1.25em] sm:text-[1.75em]' : 'max-w-[24em] text-[1.2em] sm:text-[1.45em]'}`}>
      <PictureView picture={screen} point={screen.point} />
    </Mark>
  )
}

/** A scenario's story, on a card of its own. A story in parts says which part this is. */
function ScenarioCard({ text, part }: { text: string; part: { number: number; of: number } | null }) {
  const label = !part ? 'The situation' : `${part.number === 1 ? 'The situation' : 'What happens next'} · Part ${part.number} of ${part.of}`
  return (
    <Mark anchor="scenario" className="story rounded-[0.8em] px-[1.3em] pt-[0.9em] pb-[1.1em] shadow-xl">
      <p className="story-label flex items-center gap-[0.4em] text-[0.92em] font-bold tracking-wide uppercase">
        <MessagesSquare className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
        {label}
      </p>
      <p className="mt-[0.4em] text-[1.35em] leading-snug font-semibold">{text}</p>
    </Mark>
  )
}

/**
 * The options as lettered tiles. After the reveal the right one is marked
 * (the others fade a little); for rank-it the tiles line up in the right
 * order, numbered from first to last.
 */
export function OptionTiles(props: {
  options: readonly CardOption[]
  /** Web addresses: a typewriter font, and long ones may break anywhere. */
  mono?: boolean
  written?: (id: string) => string | null
  right?: string | readonly string[] | null
}) {
  const { right } = props
  const ranked = Array.isArray(right)
  const shown = ranked ? right.map((id) => props.options.find((o) => o.id === id)).filter((o) => o !== undefined) : props.options
  return (
    <ol aria-label={ranked ? 'The right order' : 'The options'} className="flex flex-col gap-[0.45em]">
      {shown.map((option, i) => {
        const isRight = !ranked && right === option.id
        const faded = !ranked && typeof right === 'string' && !isRight
        return (
          <Mark
            key={option.id}
            anchor={`option:${props.written?.(option.id) ?? option.id}`}
            as="li"
            className={`flex items-center gap-[0.6em] rounded-[0.6em] border px-[0.7em] py-[0.45em] transition-opacity ${
              isRight ? 'border-strong bg-raised' : 'border-line bg-panel/90'
            } ${faded ? 'opacity-60' : ''}`}
          >
            {ranked && <span className="w-[1.1em] shrink-0 text-center font-display text-[1.4em] font-black text-strong">{i + 1}</span>}
            <LetterBadge id={option.id} />
            <span className="sr-only">{option.id.toUpperCase()}. </span>
            <span className={`min-w-0 flex-1 leading-snug ${props.mono ? 'font-mono font-semibold [overflow-wrap:anywhere]' : ''}`}>
              {props.mono ? <UrlText text={option.label} /> : option.label}
            </span>
            {isRight && (
              <span className="flex shrink-0 items-center gap-[0.25em] text-[0.875em] font-bold text-strong">
                <CircleCheck className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
                Right answer
              </span>
            )}
          </Mark>
        )
      })}
    </ol>
  )
}
