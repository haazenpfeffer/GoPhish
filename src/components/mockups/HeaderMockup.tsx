import { FileCode } from 'lucide-react'
import { Mark } from './Callouts.tsx'

/**
 * Raw email headers, for header-hunt: drawn like a mail client's "view
 * message source" window, in a typewriter font, one header per line. A long
 * line wraps with its continuation indented, so each header still reads as
 * one item. Each line can carry a callout (header:1, header:2 …).
 *
 * Every size is in em, so the screen around it decides how big it is drawn.
 */
export function HeaderMockup({ headers }: { headers: readonly string[] }) {
  return (
    <figure aria-label="The email’s headers" className="mail overflow-hidden rounded-[0.6em] shadow-xl">
      <figcaption className="mail-titlebar flex items-center gap-[0.5em] px-[1em] py-[0.4em] font-semibold">
        <FileCode className="h-[1.1em] w-[1.1em] shrink-0" aria-hidden="true" />
        Message headers
      </figcaption>
      <ol className="flex flex-col gap-[0.55em] px-[1em] pt-[0.7em] pb-[0.9em] font-mono text-[0.92em] leading-snug">
        {headers.map((line, i) => {
          // "Return-Path: <x@y>" → the name in bold, then the rest as written.
          const colon = line.indexOf(':')
          const name = colon > 0 ? line.slice(0, colon + 1) : ''
          const rest = colon > 0 ? line.slice(colon + 1) : line
          return (
            <Mark key={i} anchor={`header:${i + 1}`} as="li" className="-indent-[2em] pl-[2em] [overflow-wrap:anywhere]">
              <span className="mail-field font-bold">{name}</span>
              {rest}
            </Mark>
          )
        })}
      </ol>
    </figure>
  )
}
