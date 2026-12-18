import { describe, expect, it } from 'vitest'
import { LOGO_SIZE, logoDrawSize, readLogo } from '../utils/logo.ts'
import { BANK } from './bank.ts'
import { type Company, looksLikePerson, speaksForCompany } from './company.ts'
import { rebrandBank } from './rebrand.ts'

const EXAMPLE: Company = { domain: 'example.com', name: 'Example' }

describe('who gets the company’s logo', () => {
  it('tells a person’s name from a team’s', () => {
    for (const name of ['Dana Whitlock', 'Priya Natarajan', 'Marcus Reed', 'Jake Morrow', 'Mary J. Blige', 'Seán O’Neill-Smith', 'Ana de Souza']) {
      expect(looksLikePerson(name), name).toBe(true)
    }
    for (const name of ['ServiceDesk', 'IT Support', 'HR Benefits', 'Payroll Team', 'Facilities', 'Microsoft 365 Team', 'DocuSign via Priya Natarajan']) {
      expect(looksLikePerson(name), name).toBe(false)
    }
  })

  it('goes to teams at the company’s domain and its lookalikes, not to people or other companies', () => {
    const yes = [
      { name: 'ServiceDesk', address: 'helpdesk@example.com' },
      { name: 'IT Support', address: 'it-support@example-password.com' },
      { name: 'HR', address: 'hr@example.co' },
      { name: 'Payroll', address: 'payroll@exampel.com' },
      { name: 'Example HR', address: 'hr@totally-unrelated.net' },
      { name: 'ServiceDesk', org: 'Example' },
      { name: 'Sign in to SharePoint', address: 'hxxps://example[.]sharepoint[.]com/sites/HR' },
    ]
    for (const sender of yes) expect(speaksForCompany(EXAMPLE, sender), JSON.stringify(sender)).toBe(true)
    const no = [
      { name: 'Dana Whitlock', address: 'dana.whitlock@example.com' },
      { name: 'Jake Morrow', org: 'Example' },
      { name: 'Microsoft 365 Team', address: 'no-reply@micros0ft-security.com' },
      { name: 'Billing', address: 'billing@examples.com' },
      { name: 'Billing', address: 'billing@counterexample.com' },
      { name: 'Help', address: 'example@gmail.com' },
      { name: 'IT Support', org: 'Security Ops Team' },
    ]
    for (const sender of no) expect(speaksForCompany(EXAMPLE, sender), JSON.stringify(sender)).toBe(false)
  })

  it('in the bank, set at a company: its teams’ emails, its own chat requests and its sign-in page', () => {
    const bank = rebrandBank(BANK, EXAMPLE)
    const byId = new Map(bank.map((q) => [q.id, q]))
    const email = (id: string) => byId.get(id)?.content.email
    const sends = (id: string) => {
      const e = email(id)
      return e ? speaksForCompany(EXAMPLE, { name: e.fromName, address: e.fromAddress }) : null
    }
    expect(['P02', 'S02', 'MFA-S01', 'EM-P01', 'EM-S01'].map(sends)).toEqual([true, true, true, true, true])
    expect(['P05', 'S03', 'BEC-S01', 'P01', 'P03', 'P07'].map(sends)).toEqual([false, false, false, false, false, false])
    const chats = byId.get('VI-I02')?.content.pictures ?? []
    expect(chats.map((p) => p.look === 'chat' && speaksForCompany(EXAMPLE, { name: p.name, org: p.org }))).toEqual([false, false, false, false, true])
    const signIns = byId.get('HU-I01')?.content.pictures ?? []
    expect(signIns.map((p) => p.look === 'signin' && speaksForCompany(EXAMPLE, { name: p.title, address: p.address }))).toEqual([false, false, false, false, true])
  })
})

describe('the kept logo', () => {
  it('is only ever a PNG picture of a sensible size', () => {
    expect(readLogo('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=')
    for (const bad of [null, 42, '', 'data:image/svg+xml;base64,PHN2Zz4=', 'javascript:alert(1)', 'data:image/png;base64,<script>', `data:image/png;base64,${'A'.repeat(500_000)}`]) {
      expect(readLogo(bad)).toBeNull()
    }
  })

  it('is drawn with its longest side at most LOGO_SIZE (a drawing exactly), keeping its shape', () => {
    expect(logoDrawSize(1600, 400, false)).toEqual({ width: LOGO_SIZE, height: 40 })
    expect(logoDrawSize(32, 32, false)).toEqual({ width: 32, height: 32 })
    expect(logoDrawSize(32, 16, true)).toEqual({ width: LOGO_SIZE, height: 80 })
    expect(logoDrawSize(0, 0, true)).toEqual({ width: LOGO_SIZE, height: LOGO_SIZE })
  })
})
