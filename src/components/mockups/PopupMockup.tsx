import { Download, RefreshCw, ShieldAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { type PopupContent, refang } from '../../questions/schema.ts'
import { Mark } from './Callouts.tsx'

/**
 * A pop-up in a browser window, for pop-up questions: a full-screen browser
 * locker, a fake "verify you are human" check, an update banner over a news
 * page, or a plain dialog. Drawn from the question's words only: generic
 * shapes and colors, no real product's logo or artwork.
 *
 * The address bar shows where the page really is, as plain text (never a
 * link). A line with no spaces in it, like a code or a file name, is drawn
 * in a box of its own; a file name gets a download icon.
 *
 * Callouts: `popup` (the whole pop-up), `line:1`, `line:2` … and `address`.
 * Every size is in em, so the screen around it decides how big it is drawn.
 */
export function PopupMockup({ popup }: { popup: PopupContent }) {
  return (
    <figure aria-label={`A browser window: ${popup.title}`} className="browser overflow-hidden rounded-[0.6em] shadow-xl">
      <div className="browser-bar flex items-center gap-[0.6em] px-[0.8em] py-[0.45em]">
        <span aria-hidden="true" className="flex shrink-0 gap-[0.3em]">
          <span className="browser-dot" />
          <span className="browser-dot" />
          <span className="browser-dot" />
        </span>
        {popup.address ? (
          <Mark anchor="address" className="browser-address min-w-0 flex-1 rounded-full px-[0.8em] py-[0.1em] font-mono text-[0.92em] [overflow-wrap:anywhere]">
            <span className="sr-only">Address: </span>
            {refang(popup.address)}
          </Mark>
        ) : (
          <span aria-hidden="true" className="browser-address h-[1.5em] flex-1 rounded-full" />
        )}
      </div>
      <Mark anchor="popup">
        <PopupBody popup={popup} />
      </Mark>
    </figure>
  )
}

function PopupBody({ popup }: { popup: PopupContent }) {
  const lines = popup.lines.map((line, i) => <PopupLine key={i} n={i + 1} text={line} />)
  const buttons = popup.buttons ?? []

  switch (popup.style) {
    case 'locker':
      return (
        <div className="popup-locker flex flex-col items-center gap-[0.55em] px-[1.2em] py-[1.3em] text-center">
          <ShieldAlert className="h-[2.6em] w-[2.6em]" aria-hidden="true" />
          <p className="text-[1.3em] leading-tight font-black tracking-wide uppercase">{popup.title}</p>
          <div className="flex flex-col items-center gap-[0.35em] font-semibold">{lines}</div>
          <Buttons labels={buttons} className="popup-locker-button" />
        </div>
      )
    case 'captcha':
      return (
        <div className="popup-page px-[1.2em] py-[1.2em]">
          <div className="popup-card popup-card-captcha mx-auto flex max-w-[26em] flex-col gap-[0.7em] rounded-[0.5em] px-[1.2em] py-[1em]">
            <p className="text-[1.25em] font-bold">{popup.title}</p>
            {buttons[0] && (
              <p className="popup-check flex items-center gap-[0.6em] rounded-[0.35em] border px-[0.8em] py-[0.5em]">
                <span aria-hidden="true" className="popup-checkbox h-[1.2em] w-[1.2em] shrink-0 rounded-[0.15em] border-[0.12em]" />
                {buttons[0]}
              </p>
            )}
            <div className="popup-steps flex flex-col gap-[0.35em] rounded-[0.35em] px-[0.9em] py-[0.6em] font-semibold">{lines}</div>
            <Buttons labels={buttons.slice(1)} className="popup-button" />
          </div>
        </div>
      )
    case 'update':
      return (
        <div className="popup-page">
          <div className="popup-banner flex flex-col gap-[0.5em] px-[1.1em] py-[0.9em]">
            <p className="flex items-center gap-[0.5em] text-[1.2em] font-bold">
              <RefreshCw className="h-[1.1em] w-[1.1em] shrink-0" aria-hidden="true" />
              {popup.title}
            </p>
            <div className="flex flex-col items-start gap-[0.4em]">{lines}</div>
            <Buttons labels={buttons} className="popup-button" />
          </div>
          {/* The news page underneath, as gray shapes: a headline and some text. */}
          <div aria-hidden="true" className="flex flex-col gap-[0.5em] px-[1.1em] py-[1em]">
            <span className="popup-skeleton h-[1.1em] w-[70%] rounded" />
            <span className="popup-skeleton h-[0.6em] w-full rounded" />
            <span className="popup-skeleton h-[0.6em] w-[92%] rounded" />
            <span className="popup-skeleton h-[0.6em] w-[85%] rounded" />
          </div>
        </div>
      )
    case 'dialog':
      return (
        <div className="popup-page px-[1.2em] py-[1.2em]">
          <div className="popup-card mx-auto flex max-w-[26em] flex-col gap-[0.6em] rounded-[0.5em] px-[1.2em] py-[1em]">
            <p className="text-[1.3em] font-bold">{popup.title}</p>
            {lines}
            <Buttons labels={buttons} className="popup-button" end />
          </div>
        </div>
      )
  }
}

/** A file a page would download (shown with a download icon). */
const FILE_NAME = /\.(exe|msi|zip|iso|img|dmg|js|hta|bat|cmd|scr|ps1|html?)$/i

/** One line of the pop-up. A line with no spaces (a code, a file name) gets a box of its own. */
function PopupLine({ n, text }: { n: number; text: string }) {
  if (/^\S+$/.test(text)) {
    const file = FILE_NAME.test(text)
    return (
      <Mark anchor={`line:${n}`} className="popup-field inline-flex items-center gap-[0.4em] self-start rounded-[0.35em] border px-[0.7em] py-[0.25em] font-mono font-bold [overflow-wrap:anywhere]">
        {file && <Download className="h-[1em] w-[1em] shrink-0" aria-hidden="true" />}
        {text}
      </Mark>
    )
  }
  return (
    <Mark anchor={`line:${n}`} as="p">
      {text}
    </Mark>
  )
}

/** The pop-up's buttons: drawn, never clickable. */
function Buttons({ labels, className, end = false }: { labels: readonly string[]; className: string; end?: boolean }): ReactNode {
  if (labels.length === 0) return null
  return (
    <div className={`flex flex-wrap gap-[0.5em] ${end ? 'justify-end' : ''}`}>
      {labels.map((label) => (
        <span key={label} className={`${className} rounded-[0.35em] px-[1em] py-[0.3em] font-semibold`}>
          {label}
        </span>
      ))}
    </div>
  )
}
