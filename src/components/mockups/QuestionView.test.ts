import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BANK } from '../../questions/bank.ts'
import { QUESTION_TYPES } from '../../questions/schema.ts'
import { type Card, cardAnswer, cardOptions, cardPrompt, toCard, writtenLetter } from '../../state/deck.ts'
import { Callouts, calloutsFor } from './Callouts.tsx'
import { UrlText } from '../ui/UrlText.tsx'
import { QuestionView } from './QuestionView.tsx'

/** Every bank question as a card, its options shuffled (so callouts must follow the bank's letters, not the screen's). */
const cards: Card[] = BANK.map((q) => toCard(q, Math.random))

/** What the host screen draws on the left for a card: before the reveal, or after it with the callouts. */
function draw(card: Card, revealed: boolean): string {
  const view = createElement(QuestionView, {
    type: card.question.type,
    content: card.question.content,
    prompt: cardPrompt(card),
    options: cardOptions(card),
    written: (id: string) => writtenLetter(card, id),
    right: revealed ? cardAnswer(card) : null,
  })
  return renderToStaticMarkup(createElement(Callouts, { marks: revealed ? calloutsFor(card.question.tells) : new Map(), children: view }))
}

const each = cards.map((card) => [`${card.question.id} (${card.question.type})`, card] as const)

describe('what a question shows', () => {
  it('covers every type in the bank', () => {
    expect(new Set(cards.map((c) => c.question.type))).toEqual(new Set(QUESTION_TYPES))
  })

  it.each(each)('%s: never draws a live link, and shows every address normally', (_, card) => {
    for (const html of [draw(card, false), draw(card, true)]) {
      expect(html).not.toMatch(/<a[\s>]/)
      expect(html).not.toContain('href=')
      // Defanged addresses ("hxxps://x[.]com") are turned back into plain text on screen.
      expect(html).not.toContain('[.]')
      expect(html).not.toMatch(/hxxp/i)
    }
  })

  it.each(each)('%s: puts every callout on something drawn, at the reveal only', (_, card) => {
    const tells = card.question.tells ?? []
    const html = draw(card, true)
    for (const tell of tells) expect(html).toContain(`data-anchor="${tell.anchor}"`)
    expect(html.match(/class="callout-badge /g)?.length ?? 0).toBe(tells.length)
    expect(draw(card, false)).not.toContain('callout-badge')
  })

  it('keeps a which-url callout on its option wherever the shuffle put it', () => {
    const card = cards.find((c) => c.question.type === 'which-url' && c.question.tells?.some((t) => t.anchor === 'option:a'))!
    const shownA = cardOptions(card).find((o) => writtenLetter(card, o.id) === 'a')!
    // (Leave out the <wbr/> marks that let a long address wrap.)
    const html = draw(card, true).replaceAll('<wbr/>', '')
    // The tile anchored to the bank's option a holds that option's address.
    const tile = new RegExp(`data-anchor="option:a"[^>]*>(?:(?!</li>).)*${shownA.label.replaceAll('.', '\\.').replaceAll('/', '\\/')}`)
    expect(html).toMatch(tile)
  })

  it('writes a multiple-choice question once: it is the prompt', () => {
    const card = cards.find((c) => c.question.type === 'multiple-choice' && !c.question.prompt)!
    expect(draw(card, false)).not.toContain(card.question.content.question!)
  })

  it('lines rank-it up in the right order at the reveal', () => {
    const card = cards.find((c) => c.question.type === 'rank-it')!
    const html = draw(card, true)
    const right = cardAnswer(card) as string[]
    const labels = right.map((id) => cardOptions(card).find((o) => o.id === id)!.label)
    const at = labels.map((label) => html.indexOf(label))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })
})

describe('a long web address', () => {
  it('may break before a dot or after a slash (never inside the domain’s last part), and reads the same', () => {
    const html = renderToStaticMarkup(createElement(UrlText, { text: 'https://login.example.com/sites/HR' }))
    expect(html).toBe('https://<wbr/>login<wbr/>.example.com/<wbr/>sites/<wbr/>HR')
  })
})
