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
