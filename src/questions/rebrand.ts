/**
 * Setting the questions at the host's own company. They are written for a
 * made-up one, Bluegrass Freight (bluegrassfreight.com); with a domain set in
 * the lobby, each question is rewritten for that company as the game is
 * dealt, so the host screen, the phones and the reveal all show the same.
 *
 * The questions name Bluegrass Freight only in the forms below, and each one
 * has a counterpart for any company (data/SCHEMA.md, "Your own company"; `npm
 * run validate` turns away any other form):
 *
 * - the name, "Bluegrass Freight" (and "Bluegrass Freight Co."): the company's name
 * - the domain, bluegrassfreight.com (also defanged, bluegrassfreight[.]com): the company's domain
 * - other endings, bluegrassfreight.co and bluegrassfreight.net: lookalikes with another ending
 * - anything else around the name, as in bluegrassfreight-portal.com or
 *   bluegrassfreight.sharepoint.com: the same around the company's name
 * - the misspelling, bluegrassfreigth (and "freigth" on its own): the
 *   company's name with two letters swapped, and "the h and the t are
 *   swapped" names its two letters
 * - a password made from the name, Bluegrass2026: the company's first word
 * - in a question with a .co lookalike, "ends in .co, not .com": its two endings
 *
 * Only the host screen loads this file (it holds question text).
 */
import { type Company, domainEnding, domainLabel, misspell, netEnding, otherEnding } from './company.ts'
import type { Question } from './schema.ts'

/** The made-up company the questions are written for. */
export const HOUSE: Company = { domain: 'bluegrassfreight.com', name: 'Bluegrass Freight' }

/** Bluegrass Freight's domain with another ending: .co (a lookalike), in a question that may explain it. */
const CO_LOOKALIKE = /bluegrassfreight(?:\.|\[\.\])co(?![a-z0-9-])/

/** Whether the questions are set somewhere other than Bluegrass Freight. */
export function isOwnCompany(company: Company | null): company is Company {
  return company !== null && (company.domain !== HOUSE.domain || company.name !== HOUSE.name)
}

/** Rewrites one piece of question text for `company` (`co`: the question has a .co lookalike to explain). */
function rewriter(company: Company): (text: string, co: boolean) => string {
  const label = domainLabel(company.domain)
  const ending = domainEnding(company.domain)
  const typo = misspell(label) ?? { typo: `${label}${label.at(-1) ?? ''}`, swapped: ['', ''] }
  const [first, second] = typo.swapped
  const word = company.name.split(' ')[0]?.replace(/[^\p{L}\p{N}]/gu, '') || label
  // The ending written the way the text around it writes dots: "co.uk", or defanged "co[.]uk".
  const end = (e: string, dot: string) => e.split('.').join(dot)
  return (text, co) => {
    let out = text
      .replace(/bluegrassfreigth(\.|\[\.\])com(?![a-z0-9-])/g, (_, dot: string) => `${typo.typo}${dot}${end(ending, dot)}`)
      .replaceAll('bluegrassfreigth', typo.typo)
      .replaceAll('freigth', typo.typo)
      .replace(/bluegrassfreight(\.|\[\.\])com(?![a-z0-9-])/g, (_, dot: string) => `${label}${dot}${end(ending, dot)}`)
      .replace(/bluegrassfreight(\.|\[\.\])co(?![a-z0-9-])/g, (_, dot: string) => `${label}${dot}${end(otherEnding(ending), dot)}`)
      .replace(/bluegrassfreight(\.|\[\.\])net(?![a-z0-9-])/g, (_, dot: string) => `${label}${dot}${netEnding(ending)}`)
      .replaceAll('bluegrassfreight', label)
      .replaceAll('Bluegrass Freight Co.', company.name)
      .replaceAll('Bluegrass Freight', company.name)
      .replace(/Bluegrass(?=\d)/g, word)
      .replaceAll('the h and the t are swapped', `the ${first} and the ${second} are swapped`)
    if (co) out = out.replaceAll('ends in .co, not .com', `ends in .${otherEnding(ending)}, not .${ending}`)
    return out
  }
}

/** Every string in a question, passed through `f` (ids and letters included: they never name the company). */
function mapText(value: unknown, f: (s: string) => string): unknown {
  if (typeof value === 'string') return f(value)
  if (Array.isArray(value)) return value.map((v) => mapText(v, f))
  if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapText(v, f)]))
  return value
}

/** A question set at `company` (unchanged for Bluegrass Freight, or none). */
export function rebrandQuestion<T extends Question>(question: T, company: Company | null): T {
  if (!isOwnCompany(company)) return question
  const rewrite = rewriter(company)
  const co = CO_LOOKALIKE.test(JSON.stringify(question))
  return mapText(question, (s) => rewrite(s, co)) as T
}

let last: { key: string; from: readonly Question[]; to: readonly Question[] } | null = null

/** The whole bank set at `company` (the same list for Bluegrass Freight, or none). The last one is kept, so dealing again costs nothing. */
export function rebrandBank<T extends Question>(bank: readonly T[], company: Company | null): readonly T[] {
  if (!isOwnCompany(company)) return bank
  const key = `${company.domain}\n${company.name}`
  if (last?.key === key && last.from === bank) return last.to as readonly T[]
  const to = bank.map((q) => rebrandQuestion(q, company))
  last = { key, from: bank, to }
  return to
}

/** What a few of the lookalikes look like for `company`, defanged, to show before using it: the portal, the other ending and the misspelling. */
export function lookalikeSamples(company: Company): string[] {
  const label = domainLabel(company.domain)
  const ending = domainEnding(company.domain)
  const typo = misspell(label)?.typo ?? label
  const defang = (d: string) => d.replaceAll('.', '[.]')
  return [defang(`${label}-portal.com`), defang(`${label}.${otherEnding(ending)}`), defang(`${typo}.${ending}`)]
}
