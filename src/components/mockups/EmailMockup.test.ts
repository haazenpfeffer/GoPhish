import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BANK } from '../../questions/bank.ts'
import { Callouts, calloutsFor, Mark } from './Callouts.tsx'
import { EmailMockup } from './EmailMockup.tsx'

const withEmail = BANK.filter((q) => q.content.email)

/** A question's mock-up as the reveal draws it: the setup line, the email, and the callouts. */
function revealHtml(q: (typeof withEmail)[number]): string {
  const parts = [
    q.content.setup ? createElement(Mark, { key: 'setup', anchor: 'setup', as: 'p', children: q.content.setup }) : null,
    createElement(EmailMockup, { key: 'email', email: q.content.email! }),
  ]
  return renderToStaticMarkup(createElement(Callouts, { marks: calloutsFor(q.tells), children: createElement(Fragment, null, ...parts) }))
}

describe('the email mock-up', () => {
  it('has questions to draw', () => {
    expect(withEmail.length).toBeGreaterThan(0)
  })

  it.each(withEmail.map((q) => [q.id, q] as const))('%s: never draws a live link', (_, q) => {
    const html = revealHtml(q)
    expect(html).not.toMatch(/<a[\s>]/)
    expect(html).not.toContain('href=')
  })

  it.each(withEmail.map((q) => [q.id, q] as const))('%s: puts every callout on something drawn', (_, q) => {
    const html = revealHtml(q)
    for (const tell of q.tells ?? []) expect(html).toContain(`data-anchor="${tell.anchor}"`)
    expect(html.match(/class="callout-badge /g)?.length ?? 0).toBe(q.tells?.length ?? 0)
  })

  it('shows Reply-To only when it differs from From', () => {
    const email = { fromName: 'A', fromAddress: 'a@example.com', subject: 'S', body: ['B'] }
    expect(renderToStaticMarkup(createElement(EmailMockup, { email: { ...email, replyTo: 'A@example.com' } }))).not.toContain('Reply-To')
    expect(renderToStaticMarkup(createElement(EmailMockup, { email: { ...email, replyTo: 'b@example.com' } }))).toContain('Reply-To')
  })

  it('writes where a defanged link goes as plain text', () => {
    const email = { fromName: 'A', fromAddress: 'a@example.com', subject: 'S', body: ['B'], links: [{ text: 'Open', href: 'hxxps://login-portal[.]com/x' }] }
    expect(renderToStaticMarkup(createElement(EmailMockup, { email }))).toContain('https://login-portal.com/x')
  })
})
