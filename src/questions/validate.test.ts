import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pickQuestion, pictureQuestion, sampleQuestion, storyQuestion } from '../state/testHelpers.ts'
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

  it('wants which-url addresses defanged too', () => {
    const q = (options: string[]) =>
      validateQuestion(
        { ...sampleQuestion('U99'), type: 'which-url', category: 'headers-urls', tells: undefined, content: {}, options, answer: 'a', deadWrong: 'b' },
        'headers-urls.json',
        'headers-urls',
      )
    expect(q(['login[.]microsoftonline[.]com', 'login-microsoftonline[.]com/x', 'hxxps://a[.]b[.]net', 'portal.example', 'e[.]com']).join(' ')).toBe('')
    expect(q(['login.microsoftonline.com', 'b[.]com', 'c[.]com', 'd[.]com', 'e[.]com']).join(' ')).toContain('"login[.]microsoftonline[.]com"')
    expect(q(['https://paypal.com/signin', 'b[.]com', 'c[.]com', 'd[.]com', 'e[.]com']).join(' ')).toContain('"hxxps://paypal[.]com/signin"')
  })

  it('knows the pop-up anchors: a line of the pop-up and its address bar', () => {
    const popup = (tells: { anchor: string; text: string }[], address?: string) =>
      validateQuestion(
        {
          ...sampleQuestion('C99'),
          type: 'pop-up',
          category: 'clickfix',
          content: { popup: { style: 'locker', title: 'T', lines: ['One', 'Two'], ...(address ? { address } : {}) } },
          options: ['a', 'b', 'c', 'd', 'e'],
          answer: 'b',
          deadWrong: 'd',
          tells,
        },
        'clickfix.json',
        'clickfix',
      )
    expect(popup([{ anchor: 'line:2', text: 'x' }, { anchor: 'address', text: 'y' }], 'hxxps://x[.]com')).toEqual([])
    expect(popup([{ anchor: 'line:3', text: 'x' }]).join(' ')).toContain('line:3')
    expect(popup([{ anchor: 'address', text: 'x' }]).join(' ')).toContain('"address"')
  })

  it('wants five options, with a dead wrong one that isn’t the answer, for the types that have them', () => {
    const mc = (extra: Record<string, unknown>) =>
      validateQuestion(
        { ...sampleQuestion('M99'), type: 'multiple-choice', category: 'email', tells: undefined, content: { question: 'Q?' }, options: ['v', 'w', 'x', 'y', 'z'], answer: 'c', deadWrong: 'e', ...extra },
        'email.json',
        'email',
      ).join(' ')
    expect(mc({})).toBe('')
    expect(mc({ options: ['v', 'w', 'x', 'y'] })).toContain('exactly five "options"')
    expect(mc({ deadWrong: undefined })).toContain('needs "deadWrong"')
    expect(mc({ deadWrong: 'f' })).toContain('needs "deadWrong"')
    expect(mc({ deadWrong: 'c' })).toContain("can't be the right answer")
    expect(mc({ answer: 'e', deadWrong: 'a' })).toBe('')
    // Phish-or-legit (a yes/no call) and rank-it (an order) never have one.
    expect(problems(sampleQuestion('P99', 'easy', 'phishing', { deadWrong: 'a' })).join(' ')).toContain('Remove the field')
  })

  it('checks a scenario told in stages: one or two later parts, each a full set of options', () => {
    const story = (extra: Record<string, unknown> = {}, stage: Record<string, unknown> = {}) =>
      validateQuestion({ ...storyQuestion('ST9'), ...extra, stages: [{ ...storyQuestion('ST9').stages![0], ...stage }] }, 'physical.json', 'physical').join(' ')
    expect(story()).toBe('')
    expect(validateQuestion(storyQuestion('ST9'), 'physical.json', 'physical')).toEqual([])
    expect(story({}, { options: ['v', 'w'] })).toContain('stage 2: needs exactly five "options"')
    expect(story({}, { deadWrong: 'c' })).toContain("stage 2: \"deadWrong\" can't be the right answer")
    expect(story({}, { why: '' })).toContain('stage 2: needs a "why"')
    expect(story({}, { tells: [] })).toContain('unknown field "tells"')
    expect(story({ id: 'A-very-long-story-id-1' })).toContain('21 characters at most')
    expect(validateQuestion({ ...storyQuestion('ST9'), stages: [] }, 'physical.json', 'physical').join(' ')).toContain('one or two later parts')
    // Only a scenario can go on in stages.
    expect(problems(sampleQuestion('P99', 'easy', 'phishing', { stages: storyQuestion('ST9').stages })).join(' ')).toContain('only a scenario can have "stages"')
    // In the bank, an id can't look like a story's later part.
    expect(validateBank([{ path: 'data/questions/email.json', data: [sampleQuestion('P9-p2')] }]).join(' ')).toContain('can\'t end in "-p"')
  })

  it('checks picture answers: five known pictures, multiple-choice only, addresses defanged', () => {
    const base = pictureQuestion('PIC9')
    const pics = (pictures: unknown[], type = 'multiple-choice') =>
      validateQuestion({ ...base, type, category: 'email', content: { ...base.content, pictures } }, 'email.json', 'email').join(' ')
    const four = base.content.pictures!.slice(0, 4)
    expect(pics(base.content.pictures!)).toBe('')
    expect(pics(four)).toContain('five pictures')
    expect(pics([...four, { look: 'poster', text: 'x' }])).toContain('needs a "look"')
    expect(pics([...four, { look: 'inbox', from: 'HR' }])).toContain('needs "subject"')
    expect(pics([...four, { look: 'chat', name: 'IT', text: 'hi', external: 'yes' }])).toContain('"external" should be true or false')
    expect(pics([...four, { look: 'signin', title: 'Sign in', address: 'https://login.lookalike.com' }])).toContain('defanged')
    expect(pics([...four, { look: 'signin', title: 'Sign in', address: 'hxxps://login[.]lookalike[.]com' }])).toBe('')
    expect(pics(base.content.pictures!, 'scenario')).toContain('only a multiple-choice question can have "pictures"')
  })

  it('checks an example screen: one known picture, multiple-choice or rank-it, and a ring it can draw', () => {
    const base = pickQuestion('M97')
    const check = (screen: unknown, extra: Record<string, unknown> = {}) =>
      validateQuestion({ ...base, category: 'email', content: { question: 'Pick one.', screen }, ...extra }, 'email.json', 'email').join(' ')
    const padlock = { look: 'signin', address: 'https://account.example.com/', title: 'Sign in', point: 'padlock' }
    expect(check(padlock)).toBe('')
    expect(check({ look: 'call', name: 'IT', number: '(859) 555-0100', point: 'caller' })).toBe('')
    expect(check({ look: 'approval', title: 'Are you trying to sign in?', account: 'you@example.com' })).toBe('')
    expect(check({ look: 'prompt', title: 'Add it?', lines: ['Read your mail'], buttons: ['Cancel', 'Add'], point: 'lines' })).toBe('')
    // Fields its look doesn't have, or of the wrong kind.
    expect(check({ look: 'call', name: 'IT' })).toContain('needs "number"')
    expect(check({ look: 'call', name: 'IT', number: '(859) 555-2368' })).toContain('could be someone\'s real number')
    expect(check({ look: 'prompt', title: 'Add it?', lines: [] })).toContain('one to four lines')
    expect(check({ look: 'prompt', title: 'Add it?', lines: 'Read your mail' })).toContain('one to four lines')
    expect(check({ look: 'approval', title: 'x', account: 'y', buttons: ['Deny'] })).toContain('unknown field "buttons"')
    // A real-looking address is written defanged, as everywhere else.
    expect(check({ ...padlock, address: 'https://login.lookalike.com/' })).toContain('defanged')
    expect(check({ look: 'prompt', address: 'hxxps://login[.]lookalike[.]com/', title: 'x', lines: ['y'] })).toBe('')
    // The ring has to fit the look, and the thing it rings has to be drawn.
    expect(check({ ...padlock, point: 'external' })).toContain('should be "padlock"')
    expect(check({ look: 'approval', title: 'x', account: 'y', point: 'lines' })).toContain('nothing in it to ring')
    expect(check({ ...padlock, address: 'hxxp://account[.]lookalike[.]com/' })).toContain('only drawn for an https address')
    expect(check({ look: 'chat', name: 'Help Desk', text: 'Hi', point: 'external' })).toContain('needs "external": true')
    // Only where the options can be listed beside it, and never with picture answers too.
    expect(check(padlock, { type: 'which-url' })).toContain('only a multiple-choice, rank-it or phish-or-legit question can have a "screen"')
    const pictures = pictureQuestion('PIC8').content.pictures
    expect(validateQuestion({ ...base, category: 'email', content: { question: 'Pick one.', pictures, screen: padlock } }, 'email.json', 'email').join(' ')).toContain('has no "screen" too')
    // A tell can point at the screen.
    expect(check(padlock, { tells: [{ anchor: 'screen', text: 'The padlock.' }] })).toBe('')
    expect(validateQuestion({ ...base, category: 'email', tells: [{ anchor: 'screen', text: 'x' }] }, 'email.json', 'email').join(' ')).toContain('doesn\'t point at anything')
  })

  it('lets a phish-or-legit question show a text, chat, sign-in page or prompt instead of an email', () => {
    const { content: _, ...base } = sampleQuestion('P97')
    const text = { look: 'text', from: '(859) 555-0142', text: 'Your package is on hold. Pay the fee:', link: 'hxxps://parcel-help[.]co/pay' }
    const check = (content: Record<string, unknown>, tells: unknown[] = [{ anchor: 'screen:link', text: 'Not the courier’s site.' }]) => problems({ ...base, content, tells }).join(' ')
    expect(check({ screen: text })).toBe('')
    expect(check({ setup: 'On your phone at lunch.', screen: { look: 'signin', address: 'hxxps://bluegrassfreight-login[.]com/', title: 'Sign in' } }, [{ anchor: 'screen:address', text: 'x' }])).toBe('')
    // Each part a tell can point at, if the screen draws it.
    expect(check({ screen: text }, [{ anchor: 'screen:from', text: 'x' }, { anchor: 'screen:text', text: 'y' }])).toBe('')
    expect(check({ screen: { ...text, link: undefined } })).toContain('doesn\'t point at anything')
    expect(check({ screen: { look: 'chat', name: 'IT', text: 'hi' } }, [{ anchor: 'screen:external', text: 'x' }])).toContain('doesn\'t point at anything')
    expect(check({ screen: { look: 'chat', name: 'IT', text: 'hi', external: true } }, [{ anchor: 'screen:external', text: 'x' }])).toBe('')
    expect(check({ screen: text }, [{ anchor: 'screen:subject', text: 'x' }])).toContain('doesn\'t point at anything')
    // One of an email or a screen; no call; nothing ringed before the answer.
    expect(check({})).toContain('needs "content.email"')
    expect(check({ screen: text, email: sampleQuestion('P96').content.email })).toContain('not both')
    expect(check({ screen: { look: 'call', name: 'IT', number: '(859) 555-0100' } }, [{ anchor: 'screen:caller', text: 'x' }])).toContain('can\'t show whether it\'s phishing')
    expect(check({ screen: { look: 'chat', name: 'IT', text: 'hi', external: true, point: 'external' } }, [{ anchor: 'screen:name', text: 'x' }])).toContain('rings nothing')
    // A link is never live, with or without https:// in front; a number in it is a made-up one.
    expect(check({ screen: { ...text, link: 'https://parcel-help.co/pay' } })).toContain('defanged')
    expect(check({ screen: { ...text, link: 'parcel-help.co/pay' } })).toContain('defanged')
    expect(check({ screen: { ...text, link: 'parcel.example.com/pay' } })).toBe('')
    expect(check({ screen: { ...text, text: 'Call us at 1-859-252-2368 today.' } })).toContain('could be someone\'s real number')
    expect(check({ screen: { ...text, from: '859.555.0199' } })).toBe('')
  })

  it('lets a question that asks for the impostor go without a dead wrong pick, and only then', () => {
    const { deadWrong: _, ...noDead } = pickQuestion('M98')
    const check = (q: Record<string, unknown>) => validateQuestion({ ...q, category: 'email' }, 'email.json', 'email').join(' ')
    expect(check({ ...noDead, impostor: true })).toBe('')
    expect(check({ ...pickQuestion('M98'), impostor: true })).toContain('has no "deadWrong"')
    expect(check(noDead)).toContain('needs "deadWrong"')
    expect(check({ ...noDead, impostor: 'yes' })).toContain('"impostor" is only for')
    expect(check({ ...storyQuestion('ST8'), impostor: true })).toContain('"impostor" is only for')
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
  const root = join(import.meta.dirname, '..', '..', 'data', 'questions')
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      return statSync(path).isDirectory() ? walk(path) : name.endsWith('.json') ? [path] : []
    })
  const files = walk(root).map((path) => ({ path, data: JSON.parse(readFileSync(path, 'utf8')) as unknown }))

  it('passes every check', () => {
    expect(validateBank(files)).toEqual([])
  })

  // Players in a test group couldn't answer "The padlock in the address bar means:" with nothing to look
  // at. A question that talks about something on a screen shows it: an email, a pop-up, the pictures, or
  // an example screen.
  it('shows the thing a question points at', () => {
    type Written = { id: string; prompt?: string; content: Record<string, unknown> }
    const POINTS_AT = /\b(padlock|address bar|label|banner|button|shown here|pictured|below|this (link|page|window|pop-up|message))\b/i
    const shows = (q: Written) => ['email', 'headers', 'popup', 'pictures', 'screen'].some((field) => q.content[field] !== undefined)
    const blind = files.flatMap(({ data }) =>
      (data as Written[]).filter((q) => !shows(q) && POINTS_AT.test(`${q.prompt ?? ''} ${String(q.content.question ?? '')}`)).map((q) => q.id),
    )
    expect(blind).toEqual([])
  })

  it('gives every question something for the room to talk over', () => {
    const missing = files.flatMap(({ data }) =>
      (data as { id: string; discuss?: string[] }[]).filter((q) => !q.discuss?.length).map((q) => q.id),
    )
    expect(missing).toEqual([])
  })
})
