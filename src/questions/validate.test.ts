import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sampleQuestion } from '../state/testHelpers.ts'
import { validateBank, validateQuestion } from './validate.ts'

const problems = (q: unknown) => validateQuestion(q, 'email.json', 'email')

describe('the question checker', () => {
  it('passes a sound question', () => {
    expect(problems(sampleQuestion('P99'))).toEqual([])
  })

  it('names what is wrong, in plain words', () => {
    expect(problems({ ...sampleQuestion('P99'), anwser: 'phishing' }).join(' ')).toContain('unknown field "anwser"')
    expect(problems({ ...sampleQuestion('P99'), answer: 'maybe' }).join(' ')).toMatch(/answer/)
    expect(problems({ ...sampleQuestion('P99'), why: '' }).join(' ')).toContain('"why"')
    expect(problems({ ...sampleQuestion('P99'), difficulty: 'impossible' }).join(' ')).toContain('difficulty')
    expect(problems({ ...sampleQuestion('P99'), category: 'bec' }).join(' ')).toContain('Move it to data/questions/bec.json')
    expect(problems({ ...sampleQuestion('P99'), tells: [{ anchor: 'link:3', text: 'x' }] }).join(' ')).toContain('link:3')
  })

  it('refuses live links to real sites in a mock-up, and suggests the defanged form', () => {
    const q = sampleQuestion('P99', 'easy', 'phishing', {
      content: { email: { fromName: 'A', fromAddress: 'a@example.com', subject: 'S', body: ['B'], links: [{ text: 'Go', href: 'https://evil-login.com/x' }] } },
    })
    const text = problems(q).join(' ')
    expect(text).toContain('hxxps://evil-login[.]com/x')
    const defanged = sampleQuestion('P99', 'easy', 'phishing', {
      content: { email: { fromName: 'A', fromAddress: 'a@example.com', subject: 'S', body: ['B'], links: [{ text: 'Go', href: 'hxxps://evil-login[.]com/x' }] } },
    })
    expect(problems(defanged)).toEqual([])
  })

  it('catches an id used twice', () => {
    const files = [
      { path: 'data/questions/email.json', data: [sampleQuestion('P99')] },
      { path: 'data/questions/bec.json', data: [{ ...sampleQuestion('P99'), category: 'bec' }] },
    ]
    expect(validateBank(files).join(' ')).toContain('already used')
  })
})

describe('the real question bank', () => {
  it('passes every check', () => {
    const root = join(import.meta.dirname, '..', '..', 'data', 'questions')
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        return statSync(path).isDirectory() ? walk(path) : name.endsWith('.json') ? [path] : []
      })
    const files = walk(root).map((path) => ({ path, data: JSON.parse(readFileSync(path, 'utf8')) as unknown }))
    expect(validateBank(files)).toEqual([])
  })
})
