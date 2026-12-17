/**
 * Tidying text that phones send (player names): whole characters, no
 * invisible tricks. Used by the TV when a phone joins, and by the phone's
 * join screen. Imports nothing from the game's data, so phones can use it.
 */

/** The longest name a player can have. */
export const MAX_NAME_LENGTH = 16

// The browser's own word for "whole characters", made once and reused (null where it is missing).
let segmenter: Intl.Segmenter | null | undefined

/**
 * Split text into whole characters, the way a reader sees them. Plain string
 * indexing (`name[0]`) can take half of an emoji, which shows as a broken
 * glyph. Browsers without `Intl.Segmenter` split by code points, which still
 * never breaks an emoji in half.
 */
export function characters(text: string): string[] {
  if (segmenter === undefined) {
    segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null
  }
  return segmenter ? Array.from(segmenter.segment(text), (part) => part.segment) : Array.from(text)
}

// Anything a reader can actually see: not a space, a control or format character
// (such as a zero-width space or a right-to-left switch), a lone accent, or one of
// the "blank letters" (Hangul fillers, the braille blank) used to make a name look empty.
const VISIBLE = /[^\s\p{Cc}\p{Cf}\p{Z}\p{M}\p{Default_Ignorable_Code_Point}⠀]/u

/** Whether the text has at least one character that shows on screen. */
export function hasVisibleText(text: string): boolean {
  return VISIBLE.test(text)
}

/** Cut text to at most `max` code units (what a text field's maxLength counts) without breaking a character in two. */
export function fitLength(text: string, max: number): string {
  if (text.length <= max) return text
  let out = ''
  for (const part of characters(text)) {
    if (out.length + part.length > max) break
    out += part
  }
  if (out !== '') return out
  // One character longer than the whole limit (a very long emoji sequence): cut it by code points instead.
  for (const point of Array.from(text)) {
    if (out.length + point.length > max) break
    out += point
  }
  return out
}

// Format characters: invisible ones that steer how text is drawn. A right-to-left
// switch in a name would turn every sentence that shows the name backwards, on the TV
// and every phone, so they are taken out. Three kinds stay because writing needs them:
// the zero-width joiner (U+200D, which builds emoji such as a family), the non-joiner
// (U+200C, used in Persian) and the tag characters (U+E0020 to U+E007F, which make
// flags such as Scotland's).
const HIDDEN_FORMAT = /(?![‌‍\u{e0020}-\u{e007f}])\p{Cf}/gu

/**
 * Clean up text a phone sent: strip control and format characters, squeeze
 * spaces, cut to `max` in whole characters. Returns null for something that
 * isn't text at all, and '' for text with nothing to see.
 */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const text = value
    .replace(HIDDEN_FORMAT, '')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const cut = fitLength(text, max).trim()
  return hasVisibleText(cut) ? cut : ''
}

/** The first whole character of a name, in capitals ('?' for an empty name), for a player's badge. */
export function firstCharacter(name: string): string {
  const first = characters(name).filter(hasVisibleText)[0] ?? '?'
  return first.toUpperCase()
}

/** Whether two names count as the same (ignoring capitals and spaces at either end). */
export function sameName(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase()
}

/**
 * A free name to suggest when `name` is taken: the name with the first number
 * that makes it unique ("Dana" becomes "Dana2"), cut short where needed so it
 * still fits MAX_NAME_LENGTH.
 */
export function suggestName(name: string, taken: readonly string[]): string {
  for (let n = 2; n < 1000; n++) {
    const suffix = String(n)
    const candidate = `${fitLength(name.trim(), MAX_NAME_LENGTH - suffix.length).trim()}${suffix}`
    if (!taken.some((other) => sameName(other, candidate))) return candidate
  }
  return fitLength(name, MAX_NAME_LENGTH)
}
