import { Fragment, type ReactNode } from 'react'

/**
 * Where a web address may break onto a new line, as the pieces between those
 * places. An address has no spaces, so on a narrow screen the browser would
 * either run it off the edge or break it anywhere. A reader expects a long
 * address to break before a dot or after a slash, so it may break there, but
 * never inside the site's own name and ending ("sharepoint.com" stays whole,
 * so a break can't make "example.sharepoint" look like the end of it).
 */
export function urlPieces(text: string): string[] {
  const afterScheme = text.indexOf('//') + 2 // 1 when there's no scheme: still the start
  const hostStart = afterScheme > 1 ? afterScheme : 0
  const slash = text.indexOf('/', hostStart)
  const hostEnd = slash < 0 ? text.length : slash
  // The dot before the address's last name ("." in ".com"): no break there.
  const lastDot = text.lastIndexOf('.', hostEnd - 1)
  const pieces: string[] = []
  let at = 0
  for (const piece of text.split(/(?=\.)|(?<=\/)(?!\/)/)) {
    if (pieces.length > 0 && at === lastDot && lastDot > hostStart) pieces[pieces.length - 1] += piece
    else pieces.push(piece)
    at += piece.length
  }
  return pieces
}

/**
 * A piece of an address with no break after its hyphens: a browser would
 * break "hr-docs.io" as "hr-" and "docs.io", which reads like a word broken
 * by a hyphen, not like an address. Each hyphen is kept with the letters
 * either side of it; the rest can still break if it must.
 */
function keepHyphens(piece: string): ReactNode {
  if (!piece.includes('-')) return piece
  return piece.split(/([^-]?-+[^-]?)/).map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  )
}

/**
 * A web address that may wrap onto a second line, breaking only where a
 * reader expects (see `urlPieces`). Pair it with [overflow-wrap:anywhere] for
 * a single piece that's still too long for the line.
 */
export function UrlText({ text }: { text: string }) {
  return (
    <>
      {urlPieces(text).map((piece, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {keepHyphens(piece)}
        </Fragment>
      ))}
    </>
  )
}
