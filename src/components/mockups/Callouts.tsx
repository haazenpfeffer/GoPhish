import { createContext, type ReactNode, useContext } from 'react'
import type { Tell } from '../../questions/schema.ts'

/**
 * Numbered callouts on a mock-up, for the reveal: each tell in a question
 * names a part of the mock-up (its "anchor": from, subject, link:1 …), and
 * that part gets a ring and a numbered badge. The same numbers label the
 * tells in the list beside it, so the room can match them up.
 *
 * A mock-up wraps each part that can be pointed at in <Mark anchor="…">.
 * Outside the reveal there are no callouts and a Mark is just its contents.
 */

/**
 * Which callout numbers belong to each anchor (a part can have more than one),
 * and whether they say why the answer is legit (drawn green, not orange).
 */
const CalloutContext = createContext<{ marks: ReadonlyMap<string, number[]>; ok: boolean }>({ marks: new Map(), ok: false })

/** The callout numbers by anchor, for a question's tells (numbered from 1, in the order given). */
export function calloutsFor(tells: readonly Tell[] | undefined): ReadonlyMap<string, number[]> {
  const map = new Map<string, number[]>()
  tells?.forEach((tell, i) => map.set(tell.anchor, [...(map.get(tell.anchor) ?? []), i + 1]))
  return map
}

export function Callouts({ marks, ok = false, children }: { marks: ReadonlyMap<string, number[]>; ok?: boolean; children: ReactNode }) {
  return <CalloutContext value={{ marks, ok }}>{children}</CalloutContext>
}

/** A part of a mock-up that a callout can point at. */
export function Mark(props: { anchor: string; as?: 'div' | 'span' | 'li' | 'p'; className?: string; children: ReactNode }) {
  const { marks, ok } = useContext(CalloutContext)
  const numbers = marks.get(props.anchor) ?? []
  const Tag = props.as ?? 'div'
  const marked = numbers.length > 0
  return (
    <Tag data-anchor={props.anchor} className={`relative ${marked ? `callout-ring ${ok ? 'callout-ok' : ''}` : ''} ${props.className ?? ''}`}>
      {props.children}
      {marked && (
        // The list beside the mock-up says the same in words, so screen readers skip the badges.
        <span aria-hidden="true" className="callout-badges">
          {numbers.map((n) => (
            <span key={n} className="callout-badge anim-bob-up" style={{ animationDelay: `${0.25 + n * 0.3}s` }}>
              {n}
            </span>
          ))}
        </span>
      )}
    </Tag>
  )
}
