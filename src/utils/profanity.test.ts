import { describe, expect, it } from 'vitest'
import { isBlockedName } from './profanity.ts'

describe('the name filter', () => {
  it('lets ordinary names through, including ones that contain a blocked word', () => {
    for (const name of ['Dana', 'Cassidy', 'Scunthorpe', 'Essex', 'Hancock', 'Analyst Amy', 'Grape', 'Marcus R.', 'Priya 🐟', 'Tom Garza', 'Ignazio', 'Shiitake']) {
      expect(isBlockedName(name), name).toBe(false)
    }
  })

  it('blocks words on the lists, in any case', () => {
    for (const name of ['ass', 'ASS', 'Big Ass', 'Fuck', 'shithead', 'BigDick']) expect(isBlockedName(name), name).toBe(true)
  })

  it('sees through common disguises', () => {
    for (const name of ['5h1t', 'f.u.c.k', 'f u c k', '@ss', 'a s s', 'şhit']) expect(isBlockedName(name), name).toBe(true)
  })
})
