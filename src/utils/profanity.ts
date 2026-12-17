/**
 * The name filter: a small word list (data/profanity.json, editable without
 * touching code) checked on the phone as the player types, and again on the
 * host screen, whose check is the one that counts.
 *
 * Two lists, because a plain "contains" check blocks innocent names (Cassidy,
 * Scunthorpe, Essex): `words` are blocked only as a whole word, `anywhere`
 * even inside a longer name. Common disguises are undone first: accents,
 * look-alike digits and symbols (5h1t, @ss), and dots or spaces between the
 * letters (f.u.c.k).
 */
import lists from '../../data/profanity.json'

const WORDS = new Set(lists.words.map((w) => w.toLowerCase()))
const ANYWHERE = lists.anywhere.map((w) => w.toLowerCase())

/** Digits and symbols people use in place of letters. "1" can stand for i or l, so both are tried. */
const LOOKALIKES: Record<string, string> = { '0': 'o', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', $: 's', '!': 'i', '+': 't' }

/** Lower case, accents taken off, look-alikes swapped for letters. Anything else stays as it is. */
function plainLetters(text: string, one: 'i' | 'l'): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[0-9@$!+]/g, (c) => (c === '1' ? one : (LOOKALIKES[c] ?? c)))
}

/** The words of a name: split at anything that isn't a letter, and where a capital starts a new word ("BigName"). */
function wordsOf(text: string): string[] {
  return text
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .split(/[^\p{L}0-9@$!+]+/u)
    .filter(Boolean)
}

/** True when a name should be refused. */
export function isBlockedName(name: string): boolean {
  for (const one of ['i', 'l'] as const) {
    // Whole words, each one with its look-alikes undone.
    if (wordsOf(name).some((word) => WORDS.has(plainLetters(word, one).replace(/[^a-z]/g, '')))) return true
    // Anywhere: all the letters run together, so dots and spaces between letters don't hide anything.
    const joined = plainLetters(name, one).replace(/[^a-z]/g, '')
    if (ANYWHERE.some((bad) => joined.includes(bad))) return true
    // The whole name as one word too ("a s s" squeezed together is a whole word).
    if (WORDS.has(joined)) return true
  }
  return false
}
