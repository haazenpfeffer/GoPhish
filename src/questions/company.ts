/**
 * The host's own company, for setting the questions there instead of at the
 * made-up Bluegrass Freight: what a domain typed into the lobby means, and
 * the misspelling and other endings its lookalikes are made from.
 *
 * This file holds no question text, so the lobby settings (which phones may
 * load too) can use it. The rewriting itself is in rebrand.ts, which only the
 * host screen loads.
 */

/** A company the questions can be set at. */
export interface Company {
  /** The domain its email and sites use, lower case and without any subdomain: "yourcompany.com", "yourcompany.co.uk". */
  domain: string
  /** Its name as people say it: "Your Company". */
  name: string
}

/** The longest company name, so it fits the From line of an email and the lobby button. */
export const NAME_LIMIT = 32

/** Second levels under a country's ending, as in co.uk or com.au: the company's own name is the part before them. */
const SECOND_LEVELS = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu', 'ltd', 'plc', 'or', 'ne', 'nhs', 'sch', 'gob', 'gouv'])

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

/**
 * The domain someone typed or pasted, as the questions use it: lower case,
 * with no web address around it (https://, a path, www.), no mailbox (you@),
 * and no subdomain (mail.yourcompany.com is yourcompany.com). Null when it
 * isn't a domain the questions can use.
 */
export function normalizeDomain(input: string): string | null {
  let s = input.trim().toLowerCase().replaceAll('[.]', '.')
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '')
  if (s.includes('@')) s = s.slice(s.lastIndexOf('@') + 1)
  s = s.replace(/:\d+$/, '').replace(/\.$/, '')
  if (s.length === 0 || s.length > 253) return null
  const parts = s.split('.')
  if (parts.length < 2 || !parts.every((p) => LABEL.test(p))) return null
  const ending = parts.at(-1) ?? ''
  // A real ending is letters (which also turns away an IP address).
  if (!/^[a-z]{2,24}$/.test(ending)) return null
  const take = parts.length >= 3 && ending.length === 2 && SECOND_LEVELS.has(parts.at(-2) ?? '') ? 3 : 2
  const domain = parts.slice(-take).join('.')
  // The misspelled lookalike needs two different letters or digits side by side.
  return misspell(domainLabel(domain)) ? domain : null
}

/** The company's own part of a domain: "yourcompany" in yourcompany.co.uk. */
export function domainLabel(domain: string): string {
  return domain.split('.')[0] ?? ''
}

/** The ending after it: "co.uk" in yourcompany.co.uk. */
export function domainEnding(domain: string): string {
  return domain.split('.').slice(1).join('.')
}

/** A name to start from, made from the domain: your-company.com → "Your Company". */
export function nameFromDomain(domain: string): string {
  return domainLabel(domain)
    .split('-')
    .filter(Boolean)
    .map((w) => w[0]?.toUpperCase() + w.slice(1))
    .join(' ')
    .slice(0, NAME_LIMIT)
}

/** A company name as typed, tidied: single spaces, no quote marks or angle brackets (it goes inside email headers). Null when empty. */
export function cleanName(input: string): string | null {
  const name = input
    .replace(/["<>\\\p{Cc}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_LIMIT)
    .trim()
  return name.length > 0 ? name : null
}

/**
 * The company's part of the domain with two letters side by side swapped
 * (the last such pair): bluegrassfreight → bluegrassfreigth, swapping h and t.
 * Null when it has no two different letters or digits next to each other.
 */
export function misspell(label: string): { typo: string; swapped: [string, string] } | null {
  for (let i = label.length - 2; i >= 0; i--) {
    const a = label[i] as string
    const b = label[i + 1] as string
    if (a !== b && /[a-z0-9]/.test(a) && /[a-z0-9]/.test(b)) return { typo: label.slice(0, i) + b + a + label.slice(i + 2), swapped: [a, b] }
  }
  return null
}

/** The ending a lookalike swaps in where the company's own goes: .co for .com, and .com for anything else. */
export function otherEnding(ending: string): string {
  return ending === 'com' ? 'co' : 'com'
}

/** The ending a lookalike uses where the questions use .net: .net, or .org when the company's own is .net. */
export function netEnding(ending: string): string {
  return ending === 'net' ? 'org' : 'net'
}

/** A company from saved settings, checked again (null when it isn't one, or holds anything a typed one couldn't). */
export function readCompany(value: unknown): Company | null {
  if (typeof value !== 'object' || value === null) return null
  const c = value as Record<string, unknown>
  if (typeof c.domain !== 'string' || typeof c.name !== 'string') return null
  const domain = normalizeDomain(c.domain)
  const name = cleanName(c.name)
  return domain && name && domain === c.domain && name === c.name ? { domain, name } : null
}

// ---- the company's logo -----------------------------------------------------------

/** Words in a team's name, never a person's: "Payroll Team", "IT Support". */
const TEAM_WORDS = /\b(?:team|support|desk|helpdesk|help|services?|payroll|benefits|billing|security|admin|office|facilities|notifications?|accounts?|alerts?|hr|it|ops|operations|department|portal|system|reply|info)\b/i

/** One word of a person's name: a capital, then letters with at least one lower case ("Dana", "O’Neill-Smith", not "IT"). */
const NAME_WORD = /^\p{Lu}[\p{L}'’-]*\p{Ll}[\p{L}'’-]*$/u

/** Whether a name reads as one person's ("Dana Whitlock", "Mary J. Blige"), whose own picture would show rather than the company's logo. */
export function looksLikePerson(name: string): boolean {
  const words = name.trim().split(/\s+/)
  if (TEAM_WORDS.test(name) || words.length < 2 || words.length > 3) return false
  const middle = words.length === 3 ? (words[1] as string) : null
  // In the middle: another name, an initial ("J."), or a small word like the "de" in Ana de Souza.
  if (middle !== null && !/^\p{Lu}\.$/u.test(middle) && !NAME_WORD.test(middle) && !/^(?:de|da|do|dos|van|von|der|den|del|della|la|le|di|du|bin|al|el)$/.test(middle)) return false
  return NAME_WORD.test(words[0] as string) && NAME_WORD.test(words.at(-1) as string)
}

/** The site part of an address or web address: dana@mail.example.com and hxxps://example[.]com/x are mail.example.com and example.com. */
function siteOf(address: string): string {
  let s = address.trim().toLowerCase().replaceAll('[.]', '.')
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '')
  if (s.includes('@')) s = s.slice(s.lastIndexOf('@') + 1)
  return s.replace(/:\d+$/, '')
}

/**
 * Whether a sender is the company, or passes for it, so that a mail client
 * would show the company's logo beside it: its name includes the company's
 * name, or it is a team (not a person) at the company's own domain, a
 * lookalike of it (example-hr.com, example.co) or its misspelling. A logo
 * proves nothing: phishing copies it too, so the lookalikes get it as well.
 * `org`: the organization a chat request names.
 */
export function speaksForCompany(company: Company, sender: { name: string; address?: string; org?: string }): boolean {
  const name = sender.name.trim().toLowerCase()
  if (name.includes(company.name.toLowerCase())) return true
  if (looksLikePerson(sender.name)) return false
  if (sender.org?.trim().toLowerCase() === company.name.toLowerCase()) return true
  if (!sender.address) return false
  const site = siteOf(sender.address)
  const label = domainLabel(company.domain)
  const typo = misspell(label)?.typo
  return [label, typo].some((word) => word !== undefined && new RegExp(`(^|[.-])${word.replace(/[.-]/g, '\\$&')}($|[.-])`).test(site))
}
