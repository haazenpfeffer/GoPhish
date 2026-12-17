import { Fragment } from 'react'

/**
 * A web address that may wrap onto a second line. An address has no spaces,
 * so on a narrow screen the browser would either run it off the edge or
 * break it mid-word. This lets it break before a dot or after a slash
 * instead, which is where a reader expects a long address to break.
 * (Pair it with [overflow-wrap:anywhere] for a single piece that's still too long.)
 */
export function UrlText({ text }: { text: string }) {
  const pieces = text.split(/(?=\.)|(?<=\/)(?!\/)/)
  return (
    <>
      {pieces.map((piece, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {piece}
        </Fragment>
      ))}
    </>
  )
}
