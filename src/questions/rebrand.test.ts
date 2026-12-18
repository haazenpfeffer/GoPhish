import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sampleQuestion } from '../state/testHelpers.ts'
import { cleanName, misspell, nameFromDomain, normalizeDomain, readCompany } from './company.ts'
import { HOUSE, lookalikeSamples, rebrandBank, rebrandQuestion } from './rebrand.ts'
import { rebrandProblems } from './rebrandCheck.ts'
import type { Question } from './schema.ts'

describe('a company domain, as typed', () => {
  it('is tidied to the domain itself', () => {
    expect(normalizeDomain('Example.ORG')).toBe('example.org')
    expect(normalizeDomain('  https://www.example.org/about?x=1  ')).toBe('example.org')
    expect(normalizeDomain('you@example.org')).toBe('example.org')
    expect(normalizeDomain('mail.example.org')).toBe('example.org')
    expect(normalizeDomain('example[.]org')).toBe('example.org')
    expect(normalizeDomain('example.org.')).toBe('example.org')
    // A country ending with a second level keeps both.
    expect(normalizeDomain('corp.example.co.uk')).toBe('example.co.uk')
    expect(normalizeDomain('example.com.au')).toBe('example.com.au')
    expect(normalizeDomain('your-company.com')).toBe('your-company.com')
  })

  it('turns away what isn’t a domain the questions can use', () => {
    for (const bad of ['', 'example', 'exam ple.org', '-example.org', 'example-.org', '192.168.1.10', 'example.o', 'exámple.org', 'aa.com', 'x.com', 'example.123']) {
      expect(normalizeDomain(bad), bad).toBeNull()
    }
  })

  it('gives a name to start from, and tidies a typed one', () => {
    expect(nameFromDomain('example.org')).toBe('Example')
    expect(nameFromDomain('your-company.co.uk')).toBe('Your Company')
    expect(cleanName('  Example   "Org" <x> ')).toBe('Example Org x')
    expect(cleanName('   ')).toBeNull()
    expect(cleanName('A'.repeat(50))?.length).toBe(32)
  })

  it('misspells it by swapping the last two different letters side by side', () => {
    expect(misspell('bluegrassfreight')).toEqual({ typo: 'bluegrassfreigth', swapped: ['h', 't'] })
    expect(misspell('example')).toEqual({ typo: 'exampel', swapped: ['l', 'e'] })
    expect(misspell('acme-co')).toEqual({ typo: 'acme-oc', swapped: ['c', 'o'] })
    expect(misspell('3m')).toEqual({ typo: 'm3', swapped: ['3', 'm'] })
    expect(misspell('aaa')).toBeNull()
  })

  it('is read back from saved settings only as it was saved', () => {
    expect(readCompany({ domain: 'example.org', name: 'Example Org' })).toEqual({ domain: 'example.org', name: 'Example Org' })
    expect(readCompany({ domain: 'https://example.org', name: 'Example Org' })).toBeNull()
    expect(readCompany({ domain: 'example.org', name: '<b>' })).toBeNull()
    expect(readCompany({ domain: 'example.org' })).toBeNull()
    expect(readCompany(null)).toBeNull()
  })
})

describe('setting the questions at your own company', () => {
  const root = join(import.meta.dirname, '..', '..', 'data', 'questions')
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      return statSync(path).isDirectory() ? walk(path) : name.endsWith('.json') ? [path] : []
    })
  const files = walk(root).map((path) => ({ path, data: JSON.parse(readFileSync(path, 'utf8')) as unknown }))
  const bank = files.flatMap((f) => f.data as Question[])
  const find = (id: string) => bank.find((q) => q.id === id) as Question
  const company = { domain: 'example.org', name: 'Example Org' }
  const text = (q: Question) => JSON.stringify(q)

  it('leaves the questions alone at Bluegrass Freight, or with no company set', () => {
    expect(rebrandBank(bank, null)).toBe(bank)
    expect(rebrandBank(bank, HOUSE)).toBe(bank)
    expect(rebrandQuestion(find('BEC-S01'), null)).toBe(find('BEC-S01'))
  })

  it('works for every question in the bank (what npm run validate checks)', () => {
    expect(rebrandProblems(files)).toEqual([])
  })

  it('swaps the name, the domain and every lookalike, defanged or not', () => {
    const moved = rebrandBank(bank, company)
    expect(rebrandBank(bank, company)).toBe(moved)
    expect(text(moved as unknown as Question)).not.toMatch(/bluegrass|freigth/i)
    expect(text(rebrandQuestion(find('P03'), company))).toContain('Updated Employee Handbook 2026 — Example Org"')
    expect(text(rebrandQuestion(find('R02'), company))).toContain('"Example2026!"')
    const u02 = text(rebrandQuestion(find('U02'), company))
    expect(u02).toContain('example-sharepoint[.]com/sites/HR')
    expect(u02).toContain('One hyphen, and it’s a different site: example-sharepoint.com.')
  })

  it('sets the example screens there too', () => {
    expect(rebrandQuestion(find('VI-M02'), company).content.screen).toMatchObject({ look: 'call', name: 'Example Org IT' })
    expect(rebrandQuestion(find('MFA-R01'), company).content.screen).toMatchObject({ look: 'approval', account: 'you@example.org' })
  })

  it('explains the misspelling with the letters that are swapped', () => {
    const q = text(rebrandQuestion(find('BEC-S01'), company))
    expect(q).toContain('marcus.reed@exampel.org')
    expect(q).toContain('The domain is spelled “exampel”')
    expect(q).toContain('exampel.org: the l and the e are swapped. Ours is example.org.')
  })

  it('gives the other-ending lookalike an ending that isn’t the company’s own, and says so', () => {
    const atOrg = text(rebrandQuestion(find('HU-U01'), company))
    expect(atOrg).toContain('benefits[.]example[.]com"')
    expect(atOrg).toContain('It ends in .com, not .org: someone else’s.')
    const atCom = text(rebrandQuestion(find('HU-U01'), { domain: 'example.com', name: 'Example' }))
    expect(atCom).toContain('benefits[.]example[.]co"')
    expect(atCom).toContain('It ends in .co, not .com: someone else’s.')
    // A .net lookalike stays .net, unless the company is on .net.
    expect(text(rebrandQuestion(find('HU-U03'), company))).toContain('sharepoint[.]com[.]example[.]net/sites/HR')
    expect(text(rebrandQuestion(find('HU-U03'), { domain: 'example.net', name: 'Example' }))).toContain('sharepoint[.]com[.]example[.]org/sites/HR')
    // Another question's ".co, not .com" (nothing to do with the company) is left alone.
    expect(text(rebrandQuestion(find('U01'), company))).toContain('It ends in .co, not .com: a different site.')
  })

  it('writes a two-part ending the way the text writes its dots', () => {
    const q = text(rebrandQuestion(find('HU-U01'), { domain: 'example.co.uk', name: 'Example' }))
    expect(q).toContain('benefits[.]example[.]co[.]uk"')
    expect(q).toContain('Ours: example.co.uk, with “benefits” in front.')
    expect(q).toContain('It ends in .com, not .co.uk: someone else’s.')
  })

  it('shows a few of the lookalikes, defanged', () => {
    expect(lookalikeSamples(company)).toEqual(['example-portal[.]com', 'example[.]com', 'exampel[.]org'])
  })

  it('turns away a question that names Bluegrass Freight some other way', () => {
    const odd = { ...sampleQuestion('P99'), why: 'BluegrassFreight never asks for this.' }
    const problems = rebrandProblems([{ path: 'data/questions/email.json', data: [odd] }])
    expect(problems.length).toBeGreaterThan(0)
    expect(problems[0]).toMatch(/^data\/questions\/email\.json P99: why names Bluegrass Freight in a way that can't be swapped/)
  })
})
