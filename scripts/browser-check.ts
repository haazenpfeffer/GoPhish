/**
 * The browser check: a host screen and phones play a game in a real
 * (headless) browser, through the local stand-in for the room mailbox.
 *
 *   npm run build && npm run test:browser      (checks the built site)
 *   npm run test:browser -- --dev              (checks the dev server, no build needed)
 *
 * It fills the room to 24 phones and turns a 25th away, refuses a name that's
 * taken (offering a free one) and a rude one, reloads a phone and the host
 * screen in the lobby and mid-game (everyone keeps their place), lets someone
 * join after the start, shows a dropped phone grayed out, then plays every
 * round with a fixed set of questions that covers all eight types (written
 * into the host screen's saved game just before a reload, so the game itself
 * needs no test switches): an answer locks in (and stays locked through a
 * reload) and can be changed while the clock runs, the last one counting
 * and the host screen's count staying put, "Look closer" shows the question on a phone, rank-it
 * takes an Undo and gives partial credit, Esc pauses, S skips, the reveal
 * draws its callouts, the leaderboard ranks everyone, and no phone ever shows
 * an answer before the reveal. Then the Final Catch (everyone wagers first,
 * and wins or loses it), the awards ceremony (one award each, the top score
 * last, each phone showing its own), Play again (same players, new
 * questions) and New game (an empty room). The game is played set at the
 * host's own company (Example Org, chosen in the lobby's Company setting):
 * no screen ever names Bluegrass Freight. After every reveal the room stops
 * to talk it over: the discussion points show on the host remote alone, never
 * on the host screen or a phone, and with no remote there's no stop. The host remote
 * pairs by its QR code (the key leaves the address, a spent code is refused,
 * a fresh one moves the remote to another phone), follows the host screen
 * through a reload, and runs the game: sound, pause, the answer and the
 * discussion points in hand, next, discussion points off and on (also with
 * D), skip, start, end and removing a player, then disconnects. It saves
 * screenshots in test-results/browser-check/. Any error in a page's console
 * fails the check.
 */

import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type Browser, type BrowserContext, chromium, expect as baseExpect, type Page } from '@playwright/test'
import { speaksForCompany } from '../src/questions/company.ts'
import { rebrandQuestion } from '../src/questions/rebrand.ts'
import { type OptionLetter, type Question, refang, TYPE_INFO } from '../src/questions/schema.ts'
import { type Card, cardAnswer, cardDeadWrong, cardDiscuss, cardOptions, cardPrompt, toCards } from '../src/state/deck.ts'
import { deadWrongPenalty, maxWager, SCORING } from '../src/state/scoring.ts'
import { formatChange, formatPoints } from '../src/components/ui/points.ts'
import { MAX_PLAYERS } from '../src/state/rules.ts'
import { SUPPORT_URL, SUPPORT_WORDS } from '../src/utils/support.ts'

const ROOT = join(import.meta.dirname, '..')
/** The host's own company, set in the lobby: the game is played with every question set there (a domain reserved for examples). */
const COMPANY = { domain: 'example.org', name: 'Example Org' }
/** The company's logo for the check: a small drawing (an SVG, so the check also sees it redrawn as a PNG). */
const LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40" viewBox="0 0 80 40"><rect width="80" height="40" rx="8" fill="#0a7d5a"/><circle cx="20" cy="20" r="10" fill="#fff"/></svg>'
const LOGO_KEY = 'gone-phishin:logo:v1'

/** How many senders on `card` are, or pass for, the company: each gets the logo on the host screen. */
function logosOn(card: Card): number {
  const { email, pictures = [], screen } = card.question.content
  const senders = [
    ...(email ? [{ name: email.fromName, address: email.fromAddress }] : []),
    // The pictures, and the example screen: those that draw a sender's picture or a page's logo.
    ...[...pictures, ...(screen ? [screen] : [])].flatMap((p) => {
      switch (p.look) {
        case 'inbox':
          return [{ name: p.from }]
        case 'chat':
          return [{ name: p.name, ...(p.org ? { org: p.org } : {}) }]
        case 'signin':
          return [{ name: p.title, address: p.address }]
        case 'call':
          return [{ name: p.name }]
        default:
          return []
      }
    }),
  ]
  return senders.filter((sender) => speaksForCompany(COMPANY, sender)).length
}
const SHOTS = join(ROOT, 'test-results', 'browser-check')
const PORT = 5198
const BASE = `http://localhost:${PORT}`
const dev = process.argv.includes('--dev')
const TIMEOUT = 20_000

const expect = baseExpect.configure({ timeout: TIMEOUT })

// ---- helpers -------------------------------------------------------------------

let stepNumber = 0
function step(text: string) {
  stepNumber++
  console.log(`${String(stepNumber).padStart(2)}. ${text}`)
}

const problems: string[] = []
/** Every console error and uncaught error on a page counts as a failure. */
function watch(page: Page, who: string) {
  page.on('pageerror', (error) => problems.push(`${who}: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`${who} console: ${message.text()}`)
  })
}

async function shot(page: Page, name: string) {
  // Animations are finished first, so the picture shows the screen as it settles.
  await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: 'disabled' })
}

/** No part of the page sticks out past the window (no scrolling on the host screen). */
async function fitsWindow(page: Page, what: string) {
  const size = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
  }))
  if (size.width > size.innerWidth + 1 || size.height > size.innerHeight + 1) {
    problems.push(`${what}: the page is ${size.width}×${size.height} in a ${size.innerWidth}×${size.innerHeight} window`)
  }
}

/** No card holds more than fits inside it (the page itself can fit while a card's contents spill out of it). */
async function cardsFit(page: Page, what: string) {
  const spilled = await page.evaluate(() =>
    [...document.querySelectorAll('main section')]
      .filter((card) => card.scrollHeight > card.clientHeight + 1 || card.scrollWidth > card.clientWidth + 1)
      .map((card) => card.getAttribute('aria-label') ?? 'a card'),
  )
  for (const card of spilled) problems.push(`${what}: the contents of “${card}” spill out of it`)
}

/** The dead wrong answer is never warned about or named on any screen: the only sign of it is the points lost. */
async function neverNamed(pages: Page[], what: string) {
  for (const page of pages) {
    const text = await page.evaluate(() => document.body.innerText)
    if (/dead wrong|costs points|lose points|skull/i.test(text)) problems.push(`${what}: a screen mentions the dead wrong answer`)
  }
}

/**
 * No text runs out of its box. A long word with nowhere to break (a web
 * address, say) pokes out past its box's edge even when the page and the card
 * still measure fine. Boxes that scroll or cut off on purpose are skipped.
 */
async function textFits(page: Page, what: string) {
  const spilled = await page.evaluate(() => {
    const out: string[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue
      // The box the text sits in: the nearest parent that isn't just an inline run of text.
      let box = node.parentElement
      while (box && getComputedStyle(box).display === 'inline') box = box.parentElement
      if (!box || getComputedStyle(box).overflowX !== 'visible') continue
      const range = document.createRange()
      range.selectNodeContents(node)
      const text = range.getBoundingClientRect()
      const edge = box.getBoundingClientRect()
      if (text.width > 0 && (text.right > edge.right + 1 || text.left < edge.left - 1)) out.push(node.textContent.trim().slice(0, 60))
    }
    return out
  })
  for (const text of spilled) problems.push(`${what}: text runs out of its box: “${text}”`)
}

/** The mock-up fits its space (shrinking a little is fine; running off the bottom isn't). Returns the size it's drawn at. */
async function mockupFits(page: Page, what: string): Promise<number> {
  const fit = await page.evaluate(() => {
    // The mock-up's box (the reveal's answer panel has one too, keyed ":answer").
    const box = document.querySelector('[data-fit-box]:not([data-fit-box$=":answer"])')
    const inner = box?.querySelector('[data-fit-inner]')
    if (!box || !inner) return null
    // Measured inside the box's padding: content in the padding at the bottom is cut off too.
    const style = getComputedStyle(box)
    return {
      spill: inner.scrollHeight - (box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)),
      scale: parseFloat(getComputedStyle(inner).fontSize) / parseFloat(getComputedStyle(box).fontSize),
    }
  })
  if (!fit) {
    problems.push(`${what}: no mock-up on screen`)
    return 0
  }
  if (fit.spill > 1) problems.push(`${what}: the mock-up runs ${fit.spill}px past the bottom of its space`)
  // The reveal's answer panel shrinks to fit the same way; it must not spill either.
  const panelSpill = await page.evaluate(() => {
    const box = document.querySelector('[data-fit-box$=":answer"]')
    const inner = box?.querySelector('[data-fit-inner]')
    if (!box || !inner) return 0
    const style = getComputedStyle(box)
    return inner.scrollHeight - (box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom))
  })
  if (panelSpill > 1) problems.push(`${what}: the answer panel runs ${panelSpill}px past the bottom of its space`)
  return fit.scale
}

const SAVED_GAME = 'gone-phishin:game:v1'

/** The question on the host screen (the whole dealt card), read from the host's saved game: only the check looks at it. */
async function onScreen(host: Page): Promise<{ phase: string; asked: number; card: Card }> {
  const found = await host.evaluate((key) => {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as { game: { phase: string; asked: number; round: number; index: number; rounds: unknown[][] } } | null
    const g = saved?.game
    return { phase: g?.phase ?? '', asked: g?.asked ?? 0, card: g?.rounds[g.round]?.[g.index] ?? null }
  }, SAVED_GAME)
  return { ...found, card: found.card as Card }
}

/** No phone shows the why or a tell before the reveal. */
async function noLeaks(phones: readonly Phone[], card: Card) {
  for (const phone of phones) {
    const text = await phone.page.locator('body').innerText()
    const tells = (card.question.tells ?? []).map((t) => t.text)
    if (text.includes(card.question.why) || tells.some((t) => text.includes(t))) problems.push(`${phone.name}'s phone showed the answer before ${card.question.id}'s reveal`)
  }
}

const VERDICT_BUTTON: Record<string, string> = { phishing: 'Phishing', legit: 'Legit' }

/** A phone's lettered answer button (its name starts "B. "). */
const letterButton = (page: Page, id: string) => page.getByRole('button', { name: new RegExp(`^${id.toUpperCase()}\\. `) })

/**
 * A phone answers the question on screen: the right answer, a wrong one, or
 * (`dead`, five-option questions only) the dead wrong one. For rank-it a wrong
 * order has its first two items swapped (two in place: partial credit), and
 * `undo` first taps a wrong item and takes it back.
 */
async function answer(phone: Phone, card: Card, right: boolean, undo = false, dead = false) {
  const { page } = phone
  const correct = cardAnswer(card)
  const kind = TYPE_INFO[card.question.type].options
  if (kind === 'phish-or-legit') {
    const yes = VERDICT_BUTTON[correct as string] ?? 'Phishing'
    await page.getByRole('button', { name: right ? yes : yes === 'Phishing' ? 'Legit' : 'Phishing', exact: true }).click()
  } else if (kind === 'pick') {
    const deadId = cardDeadWrong(card)
    const wrong = cardOptions(card).find((o) => o.id !== correct && o.id !== deadId)?.id ?? 'a'
    const id = right ? (correct as string) : dead ? (deadId ?? wrong) : wrong
    await letterButton(page, id).click()
  } else {
    const order = [...(correct as string[])]
    if (!right) [order[0], order[1]] = [order[1] as string, order[0] as string]
    if (undo) {
      await letterButton(page, order[3] as string).click()
      await expect(page.getByRole('button', { name: '1 of 4 placed' })).toBeDisabled()
      await page.getByRole('button', { name: 'Undo' }).click()
      await expect(page.getByRole('button', { name: '0 of 4 placed' })).toBeDisabled()
    }
    for (const id of order) await letterButton(page, id).click()
    await page.getByRole('button', { name: 'Lock in this order' }).click()
  }
  await expect(page.getByText('Locked in')).toBeVisible()
}

/** Waits for the reveal of `card` on the host screen and checks it: how the room answered, and one callout per tell. */
async function checkReveal(host: Page, card: Card) {
  const kind = TYPE_INFO[card.question.type].options
  if (kind === 'phish-or-legit') await expect(host.getByText(/^It’s (phishing|legit)$/)).toBeVisible()
  else if (kind === 'pick') await expect(host.getByRole('list', { name: 'How the room answered' }).getByText('Right answer')).toBeVisible()
  else await expect(host.getByRole('list', { name: 'How the room ranked them' })).toBeVisible()
  await settled(host)
  const badges = await host.locator('.callout-badge').count()
  const tells = card.question.tells?.length ?? 0
  if (badges !== tells) problems.push(`The reveal of ${card.question.id} drew ${badges} callouts for ${tells} tells`)
}

/**
 * The questions this check plays, all eight types, by round (easy, medium,
 * hard), read from the bank's files (generated ones included). Options are
 * shown in a few fixed shuffles, so the letters on screen differ from the
 * bank's. A story becomes one card per part, one after another. Every one is
 * set at COMPANY, the company chosen in the lobby.
 */
function fixedDeal(rounds: string[][]): Card[][] {
  const bank = new Map<string, Question>()
  for (const dir of [join(ROOT, 'data', 'questions'), join(ROOT, 'data', 'questions', 'generated')]) {
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      for (const q of JSON.parse(readFileSync(join(dir, file), 'utf8')) as Question[]) bank.set(q.id, q)
    }
  }
  // Five-letter shuffles; rank-it (four items) uses the same ones without the e.
  const shuffles: OptionLetter[][] = [
    ['c', 'a', 'e', 'd', 'b'],
    ['b', 'd', 'a', 'e', 'c'],
    ['e', 'd', 'c', 'b', 'a'],
    ['a', 'b', 'c', 'd', 'e'],
    ['d', 'e', 'b', 'a', 'c'],
  ]
  // For stories: a "random" that always says the same thing, so every run deals them the same way.
  const steady = () => 0.4
  return rounds.map((ids) =>
    ids.flatMap((id, i) => {
      const written = bank.get(id)
      if (!written) throw new Error(`The check plays ${id}, which isn't in the bank`)
      // Set at the company chosen in the lobby, as the host screen deals them.
      const found = rebrandQuestion(written, COMPANY)
      if (found.stages) return toCards(found, steady)
      // A dealt card never carries "reviewed" (see toCard).
      const { reviewed: _, ...question } = found
      const kind = TYPE_INFO[question.type].options
      const shuffle = shuffles[i % shuffles.length] as OptionLetter[]
      return [{ question, order: kind === 'phish-or-legit' ? null : kind === 'order' ? shuffle.filter((l) => l !== 'e') : shuffle }]
    }),
  )
}

async function startServer(): Promise<ChildProcess> {
  if (!dev && !existsSync(join(ROOT, 'dist', 'index.html'))) {
    console.error('No built site in dist/. Run `npm run build` first, or add -- --dev to check the dev server.')
    process.exit(1)
  }
  const args = dev ? ['--port', String(PORT), '--strictPort'] : ['preview', '--port', String(PORT), '--strictPort']
  // Vite itself, not through npx, so stopping it at the end really stops the server.
  const server = spawn(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), ...args], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] })
  server.stderr?.on('data', (chunk: Buffer) => process.stderr.write(chunk))
  let exited = false
  server.on('exit', () => (exited = true))
  // Wait until it answers.
  for (let i = 0; i < 100 && !exited; i++) {
    try {
      const reply = await fetch(BASE)
      if (reply.ok) return server
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  server.kill()
  throw new Error(`The ${dev ? 'dev' : 'preview'} server didn't start on port ${PORT}`)
}

interface Phone {
  name: string
  context: BrowserContext
  page: Page
}

/** A phone-sized window. `pretty` ones are drawn at twice the pixels, for screenshots people will look at. */
function phoneContext(browser: Browser, pretty = false): Promise<BrowserContext> {
  return browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: pretty ? 2 : 1,
    // The background's swimming fish never stop. Real phones each draw their own; here one computer with no
    // graphics card draws every phone, so only the phones in screenshots have them.
    reducedMotion: pretty ? 'no-preference' : 'reduce',
  })
}

/** Opens the join page from the QR code's address, fills in a name (and a fish), and joins. */
async function openPhone(browser: Browser, name: string, code: string, fish: string | null, pretty = false): Promise<Phone> {
  const context = await phoneContext(browser, pretty)
  const page = await context.newPage()
  watch(page, name)
  await page.goto(`${BASE}/play/${code}`)
  await expect(page.getByRole('img', { name: `Room code ${code.split('').join(' ')}` })).toBeVisible()
  await page.getByLabel('Your name').fill(name)
  if (fish) await page.getByRole('radiogroup', { name: 'Your fish' }).getByRole('radio', { name: fish, exact: true }).click()
  await page.getByRole('button', { name: 'Join the game' }).click()
  await expect(page.getByRole('heading', { name: `You’re in, ${name}!` })).toBeVisible()
  return { name, context, page }
}

/** The names on the host screen's player grid, in order. */
/** Waits until everything moving on the page has stopped, except what never stops (the fish swimming in the background). */
async function settled(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => {})),
    ),
  )
}

async function gridNames(host: Page): Promise<string[]> {
  return host
    .getByRole('region', { name: 'Players' })
    .locator('li button[aria-label^="Remove "]')
    .evaluateAll((buttons) => buttons.map((b) => (b.getAttribute('aria-label') ?? '').replace(/^Remove /, '')))
}

// ---- the check -----------------------------------------------------------------

// Start from an empty folder, so no screenshot from an earlier run is mistaken for this one's.
rmSync(SHOTS, { recursive: true, force: true })
mkdirSync(SHOTS, { recursive: true })
const server = await startServer()
// Chromium hides local addresses behind made-up names by default, which can stop
// two pages on one machine from connecting straight to each other.
const browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] })
let failed = false

try {
  console.log(`Checking the ${dev ? 'dev server' : 'built site'} at ${BASE}\n`)

  step('The host screen opens on the lobby: room code, QR code, Start switched off')
  // 1280×720 drawn at twice the pixels: the same picture as a 1920×1080 projector, just as sharp.
  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })
  const host = await hostContext.newPage()
  watch(host, 'Host')
  await host.goto(BASE)
  const codeImage = host.getByRole('img', { name: /^Room code [A-Z] [A-Z] [A-Z] [A-Z]$/ })
  await expect(codeImage).toBeVisible()
  const code = ((await codeImage.getAttribute('aria-label')) ?? '').replace('Room code ', '').replaceAll(' ', '')
  console.log(`    room ${code}`)
  await expect(host.getByRole('button', { name: 'Waiting for players' })).toBeDisabled()
  // The footer always says where to join. This page is at localhost, which a phone can't open, so the join card says that instead.
  await expect(host.getByRole('contentinfo').getByText(`localhost:${PORT}/play`)).toBeVisible()
  await expect(host.getByText(`Phones can’t open “localhost:${PORT}/play”`, { exact: false })).toBeVisible()
  await fitsWindow(host, 'Empty lobby')
  await cardsFit(host, 'Empty lobby')
  await shot(host, 'host-1-lobby-empty')

  step('Settings: rounds, questions per round, timer, Roast mode, discussion points and categories respond')
  const settings = host.getByRole('region', { name: 'Game settings' })
  await settings.getByRole('group', { name: 'Rounds' }).getByRole('button', { name: '2' }).click()
  await expect(settings.getByRole('group', { name: 'Rounds' }).getByRole('button', { name: '2' })).toHaveAttribute('aria-pressed', 'true')
  await expect(settings.getByText('Easy → Hard')).toBeVisible()
  await settings.getByRole('group', { name: 'Rounds' }).getByRole('button', { name: '3' }).click()
  await settings.getByRole('group', { name: 'Answer timer' }).getByRole('button', { name: '45s' }).click()
  await expect(settings.getByRole('group', { name: 'Answer timer' }).getByRole('button', { name: '45s' })).toHaveAttribute('aria-pressed', 'true')
  await settings.getByRole('group', { name: 'Answer timer' }).getByRole('button', { name: '30s' }).click()
  await settings.getByRole('button', { name: 'AI-era scams' }).click()
  await expect(settings.getByRole('button', { name: 'AI-era scams' })).toHaveAttribute('aria-pressed', 'false')
  await settings.getByRole('button', { name: 'AI-era scams' }).click()
  await expect(settings.getByRole('group', { name: 'Roast mode' }).getByRole('button', { name: 'On' })).toHaveAttribute('aria-pressed', 'true')
  {
    const discussion = settings.getByRole('button', { name: 'Discussion points' })
    await expect(discussion).toHaveAttribute('aria-pressed', 'true')
    await discussion.click()
    await expect(discussion).toHaveAttribute('aria-pressed', 'false')
    await discussion.click()
    await expect(discussion).toHaveAttribute('aria-pressed', 'true')
  }

  step('Game: all question types, or phishing or legit only (the note under the settings says which)')
  {
    const game = settings.getByRole('group', { name: 'Game' })
    const count = host.getByText(/^This game: /)
    await expect(game.getByRole('button', { name: 'All types' })).toHaveAttribute('aria-pressed', 'true')
    await expect(count).not.toContainText('phishing-or-legit')
    await game.getByRole('button', { name: 'Phishing or legit only' }).click()
    await expect(game.getByRole('button', { name: 'Phishing or legit only' })).toHaveAttribute('aria-pressed', 'true')
    await expect(count).toContainText('phishing-or-legit questions')
    console.log(`    ${await count.innerText()}`)
    await fitsWindow(host, 'Lobby, phishing or legit only')
    await shot(host, 'host-1c-lobby-phish-or-legit')
    await game.getByRole('button', { name: 'All types' }).click()
    await expect(count).not.toContainText('phishing-or-legit')
  }

  step('Generated questions stay out until “Include beta questions” is switched on')
  {
    const unreviewed = settings.getByRole('button', { name: 'Include beta questions' })
    await expect(unreviewed).toHaveAttribute('aria-pressed', 'false')
    // Down to one category (the first, email), where the reviewed questions alone run short.
    const categories = settings.getByRole('group', { name: 'Categories' }).getByRole('button')
    const all = await categories.count()
    for (let i = 1; i < all; i++) await categories.nth(i).click()
    await expect(categories.first()).toBeDisabled()
    const count = host.getByText(/^This game: /)
    const before = await count.innerText()
    // A short game says where more questions are.
    if (before.includes('still small')) await expect(count).toContainText('Include beta questions for more.')
    await unreviewed.click()
    await expect(unreviewed).toHaveAttribute('aria-pressed', 'true')
    console.log(`    ${before}`)
    await expect(count).not.toHaveText(before)
    console.log(`    ${await count.innerText()} (with beta questions)`)
    await fitsWindow(host, 'Lobby with beta questions')
    await cardsFit(host, 'Lobby with beta questions')
    await shot(host, 'host-1b-lobby-beta')
    await unreviewed.click()
    await expect(count).toHaveText(before)
    for (let i = 1; i < all; i++) await categories.nth(i).click()
    for (let i = 0; i < all; i++) await expect(categories.nth(i)).toHaveAttribute('aria-pressed', 'true')
  }

  step('Company: the host’s own email domain (a web address is tidied to it) replaces Bluegrass Freight in the questions')
  {
    await settings.getByRole('button', { name: 'Company: Bluegrass Freight' }).click()
    const dialog = host.getByRole('dialog', { name: 'Your company' })
    const domain = dialog.getByLabel('Email domain')
    const use = dialog.getByRole('button', { name: /^Use / })
    await expect(domain).toBeFocused()
    await expect(use).toBeDisabled()
    await domain.fill('not a domain')
    await expect(dialog.getByText(/^That doesn’t look like a domain/)).toBeVisible()
    await expect(use).toBeDisabled()
    await domain.fill(`https://www.${COMPANY.domain.toUpperCase()}/about`)
    await expect(dialog.getByText(`Using ${COMPANY.domain}.`)).toBeVisible()
    await expect(dialog.getByText(`you@${COMPANY.domain}`)).toBeVisible()
    await expect(dialog.getByText(/exampel\[\.\]org/)).toBeVisible()
    // The name starts from the domain, and can be changed.
    await expect(use).toHaveText('Use Example')
    await dialog.getByLabel('Company name').fill(COMPANY.name)
    await expect(use).toHaveText(`Use ${COMPANY.name}`)
    // A logo: a file that isn't a picture is turned down; a drawing is redrawn as a small PNG.
    const logoFile = dialog.getByLabel('Logo picture')
    await expect(dialog.getByRole('button', { name: 'Add a logo' })).toBeVisible()
    await logoFile.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a picture') })
    await expect(dialog.getByRole('alert')).toHaveText('That isn’t a picture. Use a PNG, JPG or SVG.')
    await logoFile.setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(LOGO_SVG) })
    const preview = dialog.getByRole('img', { name: 'Your logo' })
    await expect(preview).toHaveAttribute('src', /^data:image\/png;base64,/)
    await expect(dialog.getByRole('alert')).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: 'Remove logo' })).toBeVisible()
    await expect(dialog.getByText(/The logo shows beside senders that are, or pretend to be, your company/)).toBeVisible()
    // On a projector's 1280×720, all of it shows without scrolling, the preview included.
    await expect(dialog.getByText(/^They only ever show as text/)).toBeInViewport({ ratio: 1 })
    await fitsWindow(host, 'Company dialog')
    await shot(host, 'host-1c-company')
    await use.click()
    await expect(dialog).toHaveCount(0)
    await expect(settings.getByRole('button', { name: `Company: ${COMPANY.name}` })).toBeVisible()
    await expect(settings.getByRole('button', { name: `Company: ${COMPANY.name}` }).locator('img[data-company-logo]')).toHaveCount(1)
    await fitsWindow(host, 'Lobby with a company')
    await cardsFit(host, 'Lobby with a company')
  }

  step('Sound: the speaker button and the M key switch the host screen’s sound off and on')
  const hostSound = host.getByRole('button', { name: 'Sound (M)' })
  await expect(hostSound).toHaveAttribute('aria-pressed', 'true')
  await hostSound.click()
  await expect(hostSound).toHaveAttribute('aria-pressed', 'false')
  await host.keyboard.press('m')
  await expect(hostSound).toHaveAttribute('aria-pressed', 'true')

  step('A phone opens the QR code’s address, picks a name and a fish, and joins')
  {
    const context = await phoneContext(browser, true)
    const page = await context.newPage()
    watch(page, 'Ana (join form)')
    await page.goto(`${BASE}/play/${code}`)
    await page.getByLabel('Your name').fill('Ana')
    await page.getByRole('radiogroup', { name: 'Your fish' }).getByRole('radio', { name: 'Puffer', exact: true }).click()
    await shot(page, 'phone-1-join')
    await context.close()
  }
  const ana = await openPhone(browser, 'Ana', code, 'Puffer', true)
  // A first visit gets no donation reminder, only the quiet link under the form.
  await expect(ana.page.getByText(SUPPORT_WORDS.title)).toHaveCount(0)
  await shot(ana.page, 'phone-2-lobby')
  await expect(host.getByRole('button', { name: 'Start the game' })).toBeEnabled()
  await expect(host.getByRole('region', { name: 'Players' }).getByText('Ana', { exact: true })).toBeVisible()

  step('A repeat visitor’s phone shows the Ko-fi reminder on the join screen, once; the link is always there')
  {
    const context = await phoneContext(browser, true)
    // This browser has been here once before (set only on the first load, so a reload counts as one more visit).
    await context.addInitScript(() => {
      if (localStorage.getItem('gone-phishin:visits:v1') === null) localStorage.setItem('gone-phishin:visits:v1', JSON.stringify({ loads: 1, due: false }))
    })
    const page = await context.newPage()
    watch(page, 'Repeat visitor')
    await page.goto(`${BASE}/play/${code}`)
    const reminder = page.getByRole('status').filter({ hasText: SUPPORT_WORDS.title })
    await expect(reminder).toBeVisible()
    await expect(reminder.getByRole('link', { name: 'a small donation' })).toHaveAttribute('href', SUPPORT_URL)
    await expect(page.getByRole('link', { name: 'Support Gone Phishin’ on Ko-fi' })).toHaveAttribute('href', SUPPORT_URL)
    // The card pushes the form down rather than covering it, so on a small phone this one screen may scroll:
    // nothing may spill sideways, and the Join button stays pinned in view.
    const join = page.getByRole('button', { name: 'Join the game' })
    await expect(join).toBeVisible()
    await expect(join).toBeInViewport()
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    if (wide) problems.push('Join screen with the reminder: the page is wider than the window')
    await textFits(page, 'Join screen with the reminder')
    await shot(page, 'phone-1b-support-reminder')
    await reminder.getByRole('button', { name: 'Close' }).click()
    await expect(reminder).toHaveCount(0)
    // Shown once: the next visit is a plain join screen again.
    await page.reload()
    await expect(page.getByRole('button', { name: 'Join the game' })).toBeVisible()
    await page.waitForTimeout(500)
    await expect(page.getByText(SUPPORT_WORDS.title)).toHaveCount(0)
    await context.close()
  }
  await expect(host.getByRole('contentinfo').getByRole('link', { name: 'Support Gone Phishin’ on Ko-fi' })).toHaveAttribute('href', SUPPORT_URL)

  step('A rude name is refused on the phone before it is even sent')
  {
    const context = await phoneContext(browser)
    const page = await context.newPage()
    watch(page, 'Rude phone')
    await page.goto(`${BASE}/play/${code}`)
    await page.getByLabel('Your name').fill('B1tch')
    await expect(page.getByText('That name isn’t allowed. Pick another one.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Join the game' })).toBeDisabled()
    await context.close()
  }

  step('A name that is taken is refused, with a free one offered')
  const twin = await (async () => {
    const context = await phoneContext(browser, true)
    const page = await context.newPage()
    watch(page, 'Second Ana')
    await page.goto(`${BASE}/play/${code}`)
    await page.getByLabel('Your name').fill('ana')
    await page.getByRole('radiogroup', { name: 'Your fish' }).getByRole('radio', { name: 'Puffer', exact: true }).click()
    await page.getByRole('button', { name: 'Join the game' }).click()
    await expect(page.getByText('Someone in this room already has that name. Pick another one.')).toBeVisible()
    await shot(page, 'phone-3-name-taken')
    await page.getByRole('button', { name: 'Use “ana2”' }).click()
    await page.getByRole('button', { name: 'Join the game' }).click()
    await expect(page.getByRole('heading', { name: 'You’re in, ana2!' })).toBeVisible()
    return { name: 'ana2', context, page }
  })()
  // Ana has the puffer, so the second phone is given another fish.
  const twinFish = await twin.page.locator('header svg[data-fish]').first().getAttribute('data-fish')
  if (twinFish === 'puffer') problems.push('Two phones were given the same fish')

  step(`The room fills up to ${MAX_PLAYERS}; the ${MAX_PLAYERS + 1}th phone is turned away`)
  const extras: Phone[] = []
  const names = ['Bartholomew Jon', 'Cy', 'Dana', 'Esmeralda Moon', 'Fitz', 'Gwendolyn Rose', 'Hal', 'Ignatius', 'Jo', 'Kwame', 'Lin', 'Marisol', 'Nadia', 'Oskar', 'Priya', 'Quinn', 'Rafael', 'Sofia', 'Tomasz', 'Uma', 'Vikram', 'Wren']
  for (const name of names) extras.push(await openPhone(browser, name, code, null))
  await expect(host.getByRole('region', { name: 'Players' }).getByLabel(`${MAX_PLAYERS} of ${MAX_PLAYERS}`)).toBeVisible()
  await settled(host)
  const fish = await host
    .getByRole('region', { name: 'Players' })
    .locator('li svg[data-fish]')
    .evaluateAll((svgs) => svgs.map((svg) => svg.getAttribute('data-fish')))
  if (new Set(fish).size !== fish.length) problems.push(`Two players share a fish: ${fish.join(', ')}`)
  await fitsWindow(host, 'Full lobby')
  await cardsFit(host, 'Full lobby')
  await shot(host, 'host-2-lobby-full')
  {
    const context = await phoneContext(browser, true)
    const page = await context.newPage()
    watch(page, '25th phone')
    await page.goto(`${BASE}/play/${code}`)
    await page.getByLabel('Your name').fill('Number25')
    await page.getByRole('button', { name: 'Join the game' }).click()
    await expect(page.getByRole('heading', { name: 'You can’t join right now' })).toBeVisible()
    await expect(page.getByText('24 players is the most a game can take')).toBeVisible()
    await shot(page, 'phone-4-room-full')
    await context.close()
  }

  step('A phone that reloads goes straight back to its own place, with its own sound setting kept (phones start quiet)')
  const phoneSound = ana.page.getByRole('button', { name: 'Sound', exact: true })
  await expect(phoneSound).toHaveAttribute('aria-pressed', 'false')
  await phoneSound.click()
  await expect(phoneSound).toHaveAttribute('aria-pressed', 'true')
  const before = await gridNames(host)
  await ana.page.reload()
  await expect(ana.page.getByRole('heading', { name: 'You’re in, Ana!' })).toBeVisible()
  await expect(phoneSound).toHaveAttribute('aria-pressed', 'true')
  await phoneSound.click()
  await expect(phoneSound).toHaveAttribute('aria-pressed', 'false')
  const after = await gridNames(host)
  if (after.join('|') !== before.join('|')) problems.push(`The lobby changed when Ana reloaded: ${after.join(', ')}`)

  step('Each screen stores its own files for next time; a phone never stores the host screen’s')
  if (!dev) {
    // Every file the page's service worker has stored (public/sw.js), by its address.
    const storedFiles = (page: Page) =>
      page.evaluate(async () => {
        const files: string[] = []
        for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) files.push(new URL(request.url).pathname)
        return files
      })
    await expect.poll(async () => (await storedFiles(ana.page)).some((file) => file.startsWith('/assets/PlayApp-'))).toBe(true)
    if ((await storedFiles(ana.page)).some((file) => file.startsWith('/assets/HostApp-'))) problems.push('A phone stored the host screen’s files')
    await expect.poll(async () => (await storedFiles(host)).some((file) => file.startsWith('/assets/HostApp-'))).toBe(true)
  }

  step('Most of the room leaves; one phone drops out and shows grayed on the host screen')
  for (const phone of extras.slice(2)) {
    await phone.page.getByRole('button', { name: 'Leave' }).click()
    await expect(phone.page.getByLabel('Your name')).toBeVisible()
    await phone.context.close()
  }
  const [bart, cy] = extras as [Phone, Phone]
  await expect(host.getByRole('region', { name: 'Players' }).getByLabel(`4 of ${MAX_PLAYERS}`)).toBeVisible()
  // Cy's phone goes away without saying goodbye (a dead battery, a closed tab).
  await cy.context.close()
  await expect(host.getByRole('region', { name: 'Players' }).getByRole('img', { name: 'offline' })).toBeVisible()

  step('Ana renames herself in the lobby; the host screen follows')
  await ana.page.getByRole('button', { name: 'Change name or fish' }).click()
  await ana.page.getByLabel('Your name').fill('Ana B')
  // Any free fish other than her own (the others' fish are picked at random, so it can't be a fixed one).
  const freeFish = ana.page.getByRole('radiogroup', { name: 'Your fish' }).locator('[role="radio"]:not([disabled]):not([aria-checked="true"])').first()
  const newFish = await freeFish.getAttribute('aria-label')
  await freeFish.click()
  await expect(ana.page.getByRole('radio', { name: newFish ?? '', exact: true })).toHaveAttribute('aria-checked', 'true')
  await ana.page.getByRole('button', { name: 'Save' }).click()
  await expect(ana.page.getByRole('heading', { name: 'You’re in, Ana B!' })).toBeVisible()
  await expect(host.getByRole('region', { name: 'Players' }).getByText('Ana B', { exact: true })).toBeVisible()
  await shot(host, 'host-3-lobby')

  step('The host screen reloads in the lobby and keeps its room, its players and its company')
  await host.reload()
  await expect(host.getByRole('img', { name: `Room code ${code.split('').join(' ')}` })).toBeVisible()
  for (const name of ['Ana B', 'ana2', 'Bartholomew Jon']) await expect(host.getByRole('region', { name: 'Players' }).getByText(name, { exact: true })).toBeVisible()
  await expect(settings.getByRole('button', { name: `Company: ${COMPANY.name}` })).toBeVisible()
  await expect(settings.getByRole('button', { name: `Company: ${COMPANY.name}` }).locator('img[data-company-logo]')).toHaveCount(1)
  // The phones notice the host screen went away and connect again by themselves.
  await expect(host.getByRole('contentinfo').getByText('3 of 24 phones connected')).toBeVisible({ timeout: 45_000 })
  await expect(ana.page.getByRole('heading', { name: 'You’re in, Ana B!' })).toBeVisible()

  step('The phone button opens Host remote: a QR code for the instructor’s own phone')
  const remoteDialog = host.getByRole('dialog', { name: 'Host remote' })
  /** Opens Host remote on the host screen and reads the address its QR code holds. */
  async function remoteCode(): Promise<string> {
    await host.getByRole('button', { name: /^Host remote/ }).click()
    await expect(remoteDialog.locator('[data-address] svg')).toBeVisible()
    return (await remoteDialog.locator('[data-address]').getAttribute('data-address')) ?? ''
  }
  /** A phone opens an address from the Host remote QR code. */
  async function openRemote(url: string, who: string, pretty = false): Promise<Phone> {
    const context = await phoneContext(browser, pretty)
    const page = await context.newPage()
    watch(page, who)
    await page.goto(url)
    return { name: who, context, page }
  }
  const lobbyRemote = `4 of ${MAX_PLAYERS} players`
  const firstCode = await remoteCode()
  if (!firstCode.startsWith(`${BASE}/remote/${code}#`)) problems.push(`The Host remote QR code opens ${firstCode}`)
  await settled(host)
  await fitsWindow(host, 'Host remote window')
  await textFits(host, 'Host remote window')
  await shot(host, 'host-3b-remote-code')

  step('A phone scans it and becomes the remote: the window closes, the key leaves the address bar, the lobby shows')
  const firstRemote = await openRemote(firstCode, 'First remote')
  await expect(firstRemote.page.getByRole('heading', { name: lobbyRemote })).toBeVisible()
  await expect(remoteDialog).toHaveCount(0)
  await expect(host.getByRole('button', { name: 'Host remote (connected)' })).toBeVisible()
  if (new URL(firstRemote.page.url()).hash !== '') problems.push('The remote kept its key in the address bar')
  for (const name of ['Ana B', 'ana2', 'Bartholomew Jon']) await expect(firstRemote.page.getByRole('list', { name: 'Players' }).getByText(name, { exact: true })).toBeVisible()
  // The remote is not a player.
  await expect(host.getByRole('region', { name: 'Players' }).getByLabel(`4 of ${MAX_PLAYERS}`)).toBeVisible()

  step('The spent code is refused; a fresh code moves the remote to another phone, and the first one is told')
  {
    const stranger = await openRemote(firstCode, 'Spent code')
    await expect(stranger.page.getByRole('heading', { name: 'This remote can’t connect' })).toBeVisible()
    await expect(stranger.page.getByText(/This remote code has expired/)).toBeVisible()
    await shot(stranger.page, 'remote-0-code-spent')
    await stranger.context.close()
  }
  const freshCode = await remoteCode()
  await expect(remoteDialog.getByText('A remote is connected. Scanning again moves it to another phone.')).toBeVisible()
  if (freshCode === firstCode) problems.push('Opening Host remote again showed the same code')
  const remote = await openRemote(freshCode, 'Remote', true)
  await expect(remote.page.getByRole('heading', { name: lobbyRemote })).toBeVisible()
  await expect(remoteDialog).toHaveCount(0)
  await expect(firstRemote.page.getByText(/Another phone is now the host remote/)).toBeVisible()
  await firstRemote.context.close()
  await fitsWindow(remote.page, 'Remote in the lobby')
  await textFits(remote.page, 'Remote in the lobby')
  await shot(remote.page, 'remote-1-lobby')
  /** The remote's big button, by what it says. */
  const remoteNext = (name: string) => remote.page.getByRole('button', { name, exact: true })

  step('The remote switches the host screen’s sound off and on')
  {
    const remoteSound = remote.page.getByRole('button', { name: 'Sound on the host screen' })
    await expect(remoteSound).toHaveAttribute('aria-pressed', 'true')
    await remoteSound.click()
    await expect(hostSound).toHaveAttribute('aria-pressed', 'false')
    await expect(remoteSound).toHaveAttribute('aria-pressed', 'false')
    await remoteSound.click()
    await expect(hostSound).toHaveAttribute('aria-pressed', 'true')
    await expect(remoteSound).toHaveAttribute('aria-pressed', 'true')
  }
  await expect(remoteNext('Start the game')).toBeEnabled()

  step('Space starts the game: Round 1, Shallow Water, on the host screen and every phone')
  await host.locator('body').click({ position: { x: 5, y: 5 } })
  await host.keyboard.press('Space')
  await expect(host.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()
  for (const phone of [ana, twin, bart, remote]) await expect(phone.page.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()
  await expect(remoteNext('Start the round')).toBeEnabled()
  await fitsWindow(host, 'Round intro')
  await shot(host, 'host-4-round-intro')
  await shot(ana.page, 'phone-5-round-intro')

  step('Someone joins after the start, to play along without a score')
  {
    const context = await phoneContext(browser)
    const page = await context.newPage()
    watch(page, 'Latecomer')
    await page.goto(`${BASE}/play/${code}`)
    await page.getByLabel('Your name').fill('Latecomer')
    await page.getByRole('button', { name: 'Join the game' }).click()
    await expect(page.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()
    await expect(host.getByRole('list', { name: 'Players' }).getByText('Latecomer', { exact: true })).toBeVisible()
    await context.close()
  }

  step('A phone and then the host screen reload mid-game; both, and the remote, pick up where they were')
  await twin.page.reload()
  await expect(twin.page.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()
  // The questions the host screen dealt are set at the company chosen in the lobby.
  {
    const dealt = await host.evaluate((key) => JSON.stringify((JSON.parse(localStorage.getItem(key) ?? 'null') as { game: { rounds: unknown } }).game.rounds), SAVED_GAME)
    if (/bluegrass|freigth/i.test(dealt)) problems.push('The dealt questions still name Bluegrass Freight, with the company set to Example Org')
    console.log(`    the dealt game names ${COMPANY.name} or ${COMPANY.domain} ${dealt.split(COMPANY.name).length + dealt.split(COMPANY.domain).length - 2} times, Bluegrass Freight never`)
  }
  // Just before the host screen reloads, the check swaps the dealt questions for a fixed set
  // covering every type (the reload then reads them back from the saved game, checks and all).
  // Round 2 has a picture question (pick the impostor) and ends on a text message to judge, phishing or
  // legit (SM-P12, a screen in place of an email); the padlock question (M01) and the phone call (VI-M02)
  // come with example screens; the Final Catch is the last part of a two-part story.
  const deal = fixedDeal([
    ['P02', 'S01', 'C01', 'R02', 'M01'],
    ['H02', 'C02', 'VI-I02', 'R01', 'N04', 'U02', 'SM-P12'],
    ['U03', 'C04', 'H03', 'N06', 'P08', 'S03', 'VI-M02', 'PH-ST1'],
  ])
  await host.evaluate(
    ({ key, rounds }) => {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as { game: { rounds: unknown; finalCatch: boolean } }
      saved.game.rounds = rounds
      // The last card (part 2 of the PH-ST1 story, hard) is the Final Catch.
      saved.game.finalCatch = true
      localStorage.setItem(key, JSON.stringify(saved))
      // Straight away, before the page could save its own copy over it.
      location.reload()
    },
    { key: SAVED_GAME, rounds: deal },
  )
  await host.waitForEvent('load')
  await expect(host.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()
  await expect(host.getByText(code, { exact: true }).first()).toBeVisible()
  await expect(ana.page.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()
  // The remote connects again by itself, without a new code.
  await expect(host.getByRole('button', { name: 'Host remote (connected)' })).toBeVisible({ timeout: 45_000 })
  await expect(remoteNext('Start the round')).toBeEnabled()

  // ---- Playing the rounds ------------------------------------------------------------
  const inGame = [ana, twin, bart]
  // Four players: Ana B, ana2 and Bartholomew Jon on their phones, and Latecomer, now offline.
  // (Cy was offline when the game started, so Cy wasn't dealt in.)
  const answeredText = (n: number) => host.getByText(`${n} of 4 answered`)
  /** Phones of each type already photographed. */
  const phoneShots = new Set<string>()

  /** The question on screen, once it's there on the host screen and every phone. */
  async function nextQuestion(): Promise<Card> {
    await expect.poll(async () => (await onScreen(host)).phase).toBe('question')
    const { card } = await onScreen(host)
    const prompt = cardPrompt(card)
    await expect(host.getByRole('heading', { name: prompt, exact: true })).toBeVisible()
    for (const phone of inGame) await expect(phone.page.getByRole('heading', { name: prompt, exact: true })).toBeVisible()
    await expect(remote.page.getByText(prompt, { exact: true })).toBeVisible()
    await noLeaks([...inGame, remote], card)
    return card
  }

  /**
   * Talking `card` over after its reveal: the discussion points are on the
   * host remote alone. The host screen and the phones only say it's time to talk.
   */
  async function checkTalk(card: Card) {
    const { id } = card.question
    const points = cardDiscuss(card)
    await expect(host.getByText('Time to talk', { exact: true })).toBeVisible()
    for (const point of points) await expect(remote.page.getByRole('region', { name: 'Discussion points' }).getByText(point, { exact: true })).toBeVisible()
    for (const phone of inGame) await expect(phone.page.getByText('Talk it over with the room.')).toBeVisible()
    for (const page of [host, ...inGame.map((p) => p.page)]) {
      const text = await page.locator('body').innerText()
      if (points.some((point) => text.includes(point))) problems.push(`A discussion point for ${id} showed on a screen the room can see`)
    }
    await settled(host)
    await fitsWindow(host, `Discussion ${id}`)
    await cardsFit(host, `Discussion ${id}`)
    await textFits(host, `Discussion ${id}`)
    await textFits(ana.page, `Ana's phone on the ${id} discussion`)
    await textFits(remote.page, `The remote on the ${id} discussion`)
    await shot(host, `host-talk-${id}`)
  }

  /** Space on a reveal stops to talk it over (a question without discussion points goes straight on). */
  async function talkItOver(card: Card) {
    if (cardDiscuss(card).length === 0) return
    await expect(host.getByRole('button', { name: /^Talk it over/ })).toBeVisible()
    await host.keyboard.press('Space')
    await checkTalk(card)
  }

  /**
   * Every phone answers (Ana and Bart right, ana2 wrong), the reveal comes
   * early, and it's checked. On every other five-option question ana2 picks
   * the dead wrong answer, and sees only the points it cost: nothing on any
   * screen warns about it or names it.
   */
  let picks = 0
  /** Company logos the host screen has shown beside senders, over the whole game. */
  let logosShown = 0
  /** Questions played with an example screen (the padlock's browser window, a phone call). */
  let screens = 0
  /**
   * A question with an example screen: the thing it's about, drawn with it, and the part it means
   * ringed (the padlock, a caller's name and number). A multiple-choice question lists its options
   * beside the timer. The phone's Look closer shows it too, ring and all.
   */
  async function seeScreen(card: Card) {
    const { id } = card.question
    const { screen } = card.question.content
    if (!screen) return
    const drawn = host.locator('main [data-anchor="screen"]')
    await expect(drawn).toBeVisible()
    await expect(drawn.locator('.screen-point')).toHaveCount(screen.point ? 1 : 0)
    // Phishing or legit has its two buttons on the phones only; a multiple-choice question lists its options beside the timer.
    if (card.question.type !== 'phish-or-legit') await expect(host.getByRole('list', { name: 'The options' }).getByRole('listitem')).toHaveCount(cardOptions(card).length)
    if (screen.look === 'text' && screen.link) await expect(drawn.locator('[data-anchor="screen:link"]')).toHaveText(refang(screen.link))
    if (screen.look === 'signin') await expect(drawn.getByRole('img', { name: 'Padlock' })).toBeVisible()
    await ana.page.getByRole('button', { name: 'Look closer' }).click()
    const sheet = ana.page.getByRole('dialog', { name: 'Look closer' })
    await expect(sheet.locator('[data-anchor="screen"]')).toBeVisible()
    await expect(sheet.locator('[data-anchor="screen"] .screen-point')).toHaveCount(screen.point ? 1 : 0)
    await textFits(ana.page, `Look closer on ${id}`)
    if (!phoneShots.has(`screen-${screen.look}`)) await shot(ana.page, `phone-look-closer-${screen.look}`)
    phoneShots.add(`screen-${screen.look}`)
    await sheet.getByRole('button', { name: 'Back' }).click()
    await expect(sheet).toHaveCount(0)
    screens++
  }
  async function playQuestion(card: Card, bartRight = true) {
    const { id, type } = card.question
    const pick = TYPE_INFO[type].options === 'pick'
    // Impostor questions have no dead wrong answer.
    const dead = pick && cardDeadWrong(card) !== null && picks++ % 2 === 0
    await neverNamed([host, ana.page], `Question ${id}`)
    for (const page of [host, ana.page]) await expect(page.locator('body')).not.toContainText(/bluegrass|freigth/i)
    if (JSON.stringify(card.question.content).includes(COMPANY.name)) await expect(host.locator('main')).toContainText(COMPANY.name)
    // The logo beside each sender that is, or passes for, the company, and nowhere else; never on a phone.
    const logos = logosOn(card)
    await expect(host.locator('main [data-company-logo]')).toHaveCount(logos)
    logosShown += logos
    for (const phone of inGame) await expect(phone.page.locator('[data-company-logo]')).toHaveCount(0)
    const scale = await mockupFits(host, `Question ${id}`)
    await fitsWindow(host, `Question ${id}`)
    await cardsFit(host, `Question ${id}`)
    await fitsWindow(ana.page, `Ana's phone on ${id}`)
    await textFits(host, `Question ${id}`)
    await textFits(ana.page, `Ana's phone on ${id}`)
    await shot(host, `host-q-${id}`)
    if (!phoneShots.has(type)) await shot(ana.page, `phone-q-${type}`)
    if (card.part) {
      const label = `Part ${card.part.number} of ${card.part.of}`
      await expect(host.getByText(`${card.part.number === 1 ? 'The situation' : 'What happens next'} · ${label}`)).toBeVisible()
      for (const phone of inGame) await expect(phone.page.getByText(new RegExp(` · ${label}$`))).toBeVisible()
      if (!phoneShots.has(`part-${card.part.number}`)) await shot(ana.page, `phone-q-story-part-${card.part.number}`)
      phoneShots.add(`part-${card.part.number}`)
    }
    await seeScreen(card)
    if (card.question.content.pictures) {
      // Five small pictures on the host screen; the phones get the short names as buttons.
      await expect(host.getByRole('list', { name: 'The pictures' }).getByRole('listitem')).toHaveCount(5)
      for (const option of cardOptions(card)) await expect(letterButton(ana.page, option.id)).toBeVisible()
      phoneShots.add('pictures')
    }
    await answer(ana, card, true, type === 'rank-it')
    await answer(twin, card, false, false, dead)
    await answer(bart, card, bartRight)
    await checkReveal(host, card)
    await fitsWindow(host, `Reveal ${id}`)
    await cardsFit(host, `Reveal ${id}`)
    await mockupFits(host, `Reveal ${id}`)
    await textFits(host, `Reveal ${id}`)
    await expect(ana.page.getByRole('heading', { name: 'Correct!' })).toBeVisible()
    if (type === 'rank-it') {
      await expect(twin.page.getByRole('heading', { name: 'Partly right' })).toBeVisible()
      await expect(twin.page.getByText('2 of 4 in the right place')).toBeVisible()
    } else if (dead) {
      await expect(twin.page.getByRole('heading', { name: 'Not this time' })).toBeVisible()
      await expect(twin.page.getByText(formatChange(deadWrongPenalty(card.question.difficulty)), { exact: true })).toBeVisible()
    } else {
      await expect(twin.page.getByRole('heading', { name: 'Not this time' })).toBeVisible()
    }
    await expect(twin.page.getByText(card.question.why)).toBeVisible()
    await textFits(twin.page, `ana2's phone on the ${id} reveal`)
    await neverNamed([host, ana.page, twin.page], `Reveal ${id}`)
    await shot(host, `host-reveal-${id}`)
    if (!phoneShots.has(type)) await shot(twin.page, `phone-reveal-${type}`)
    if (dead && !phoneShots.has('dead-wrong')) {
      await shot(twin.page, 'phone-reveal-dead-wrong')
      phoneShots.add('dead-wrong')
    }
    phoneShots.add(type)
    console.log(`    ${id} (${type}): drawn at ${Math.round(scale * 100)}%`)
  }

  step('Space shows question 1: the email on the host screen, the buttons and the question on the phones')
  await host.keyboard.press('Space')
  const q1 = await nextQuestion()
  console.log(`    question ${q1.question.id}`)
  await expect(host.getByRole('article', { name: /^Email from / })).toBeVisible()
  // From the company's ServiceDesk: the logo is the sender's picture on the big screen, and on no phone.
  await expect(host.locator('main [data-company-logo]')).toHaveCount(logosOn(q1))
  logosShown += logosOn(q1)
  if (logosOn(q1) === 0) problems.push(`Question 1 (${q1.question.id}) should come from the company, with its logo`)
  for (const phone of inGame) await expect(phone.page.locator('[data-company-logo]')).toHaveCount(0)
  for (const phone of inGame) {
    await expect(phone.page.getByRole('button', { name: 'Phishing', exact: true })).toBeVisible()
    // The email itself stays on the big screen until someone asks to look closer.
    await expect(phone.page.getByRole('article')).toHaveCount(0)
  }
  await fitsWindow(host, 'Question')
  await cardsFit(host, 'Question')
  await mockupFits(host, `Question ${q1.question.id}`)
  await shot(host, `host-5-question-${q1.question.id}`)
  await shot(ana.page, 'phone-6-question')

  step('Ana taps the wrong answer and is locked in; she changes it (Keep my answer backs out), and the host screen still counts one answer')
  const right = VERDICT_BUTTON[cardAnswer(q1) as string] ?? 'Phishing'
  const wrong = right === 'Phishing' ? 'Legit' : 'Phishing'
  const changeAnswer = ana.page.getByRole('button', { name: 'Change answer' })
  await expect(ana.page.getByText('You can change it until time’s up.')).toBeVisible()
  await ana.page.getByRole('button', { name: wrong, exact: true }).click()
  await expect(ana.page.getByText('Locked in')).toBeVisible()
  await expect(answeredText(1)).toBeVisible()
  await changeAnswer.click()
  await expect(ana.page.getByText('Locked in')).toHaveCount(0)
  await ana.page.getByRole('button', { name: 'Keep my answer' }).click()
  await expect(ana.page.getByText('Locked in')).toBeVisible()
  await expect(ana.page.getByRole('status').getByText(wrong, { exact: true })).toBeVisible()
  await changeAnswer.click()
  await shot(ana.page, 'phone-7a-changing')
  await ana.page.getByRole('button', { name: /Report it anyway/ }).click()
  await expect(ana.page.getByRole('button', { name: /Report it anyway/ })).toHaveAttribute('aria-pressed', 'true')
  await ana.page.getByRole('button', { name: right, exact: true }).click()
  await expect(ana.page.getByText('Locked in')).toBeVisible()
  await expect(ana.page.getByRole('status').getByText(right, { exact: true })).toBeVisible()
  await expect(changeAnswer).toBeEnabled()
  await expect(answeredText(1)).toBeVisible()
  await shot(ana.page, 'phone-7-locked-in')

  step('Ana’s phone reloads mid-question and is still locked in, on her new answer')
  await ana.page.reload()
  await expect(ana.page.getByText('Locked in')).toBeVisible()
  await expect(ana.page.getByRole('status').getByText(right, { exact: true })).toBeVisible()
  await expect(ana.page.getByText('You’d report it')).toBeVisible()

  step('Esc pauses the timer on the host screen, every phone and the remote; the remote’s Resume and Pause work too; Esc starts it again')
  await host.keyboard.press('Escape')
  await expect(host.getByRole('timer', { name: /^Paused/ })).toBeVisible()
  await expect(twin.page.getByText('Paused. Listen to the instructor.')).toBeVisible()
  await expect(twin.page.getByRole('button', { name: 'Phishing', exact: true })).toBeDisabled()
  await expect(ana.page.getByRole('button', { name: 'Change answer' })).toBeDisabled()
  await shot(host, 'host-6-paused')
  await expect(remote.page.getByText('seconds left, paused')).toBeVisible()
  await expect(remote.page.getByText('1 of 4 answered')).toBeVisible()
  await fitsWindow(remote.page, 'Remote on a paused question')
  await textFits(remote.page, 'Remote on a paused question')
  await shot(remote.page, 'remote-2-question-paused')
  await remote.page.getByRole('button', { name: 'Resume', exact: true }).click()
  await expect(host.getByRole('timer', { name: /seconds left$/ })).toBeVisible()
  await expect(twin.page.getByRole('button', { name: 'Phishing', exact: true })).toBeEnabled()
  await remote.page.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(host.getByRole('timer', { name: /^Paused/ })).toBeVisible()
  await expect(twin.page.getByRole('button', { name: 'Phishing', exact: true })).toBeDisabled()
  await host.keyboard.press('Escape')
  await expect(host.getByRole('timer', { name: /seconds left$/ })).toBeVisible()
  await expect(twin.page.getByRole('button', { name: 'Phishing', exact: true })).toBeEnabled()
  await expect(ana.page.getByRole('button', { name: 'Change answer' })).toBeEnabled()

  step('The others answer (Ana’s change counted: she is right); with everyone connected in, the reveal comes early, with its callouts')
  await answer(twin, q1, false)
  await answer(bart, q1, true)
  await checkReveal(host, q1)
  await expect(host.getByRole('list', { name: 'How the room answered' }).getByText('Right answer')).toBeVisible()
  await expect(ana.page.getByRole('heading', { name: 'Correct!' })).toBeVisible()
  await expect(ana.page.getByText(/^\+[\d,]+$/)).toBeVisible()
  await expect(twin.page.getByRole('heading', { name: 'Not this time' })).toBeVisible()
  await expect(twin.page.getByText(q1.question.why)).toBeVisible()
  await fitsWindow(host, 'Reveal')
  await cardsFit(host, 'Reveal')
  await mockupFits(host, `Reveal ${q1.question.id}`)
  await shot(host, `host-7-reveal-${q1.question.id}`)
  await shot(ana.page, 'phone-8-reveal-right')
  await shot(twin.page, 'phone-9-reveal-wrong')

  step('The remote has the answer in hand; its “Talk it over” shows the discussion points on the remote alone')
  {
    const answerCard = remote.page.getByRole('region', { name: 'The answer' })
    await expect(answerCard.getByText(q1.question.why)).toBeVisible()
    await expect(answerCard.getByText('2 of 3 got it right')).toBeVisible()
    await textFits(remote.page, 'The remote on a reveal')
    await shot(remote.page, 'remote-3-reveal')
    await expect(host.getByRole('button', { name: /^Talk it over/ })).toBeVisible()
    await remoteNext('Talk it over').click()
    await checkTalk(q1)
    await shot(host, 'host-7b-discussion')
    await shot(ana.page, 'phone-9b-discussion')
    await shot(remote.page, 'remote-4-discussion')
  }

  step('D switches discussion points off (back to the answer, on the remote too); the remote’s switch turns them on again')
  {
    const hostSwitch = host.getByRole('button', { name: 'Discussion points (D)' })
    const remoteSwitch = remote.page.getByRole('button', { name: 'Discussion points', exact: true })
    await expect(hostSwitch).toHaveAttribute('aria-pressed', 'true')
    await host.keyboard.press('d')
    await expect(hostSwitch).toHaveAttribute('aria-pressed', 'false')
    await expect(host.getByText('Time to talk', { exact: true })).toHaveCount(0)
    await expect(host.getByRole('button', { name: /^Next question/ })).toBeVisible()
    await expect(ana.page.getByText('Talk it over with the room.')).toHaveCount(0)
    await expect(remote.page.getByRole('region', { name: 'Discussion points' })).toHaveCount(0)
    await expect(remoteSwitch).toHaveAttribute('aria-pressed', 'false')
    await expect(remoteNext('Next question')).toBeEnabled()
    await remoteSwitch.click()
    await expect(hostSwitch).toHaveAttribute('aria-pressed', 'true')
    await expect(remoteSwitch).toHaveAttribute('aria-pressed', 'true')
    await expect(host.getByRole('button', { name: /^Talk it over/ })).toBeVisible()
    // Its next button follows: talk first, then the next question.
    await remoteNext('Talk it over').click()
    await expect(host.getByText('Time to talk', { exact: true })).toBeVisible()
    await remoteNext('Next question').click()
  }

  step('Question 2 (from the remote’s Next) has four lettered answers; “Look closer” shows its email on the phone, bigger on request')
  const q2 = await nextQuestion()
  await expect(ana.page.getByRole('button', { name: /^A\. / })).toBeVisible()
  await ana.page.getByRole('button', { name: 'Look closer' }).click()
  const sheet = ana.page.getByRole('dialog', { name: 'Look closer' })
  await expect(sheet.getByRole('article', { name: /^Email from / })).toBeVisible()
  await expect(sheet.getByRole('timer')).toBeVisible()
  // It opens at the normal size, so there's room to go smaller as well as larger.
  await expect(sheet.getByRole('button', { name: 'Smaller text' })).toBeEnabled()
  await textFits(ana.page, 'Look closer')
  await shot(ana.page, 'phone-12-look-closer')
  await sheet.getByRole('button', { name: 'Larger text' }).click()
  await sheet.getByRole('button', { name: 'Larger text' }).click()
  await textFits(ana.page, 'Look closer, larger text')
  await shot(ana.page, 'phone-13-look-closer-larger')
  await noLeaks([ana], q2)
  await sheet.getByRole('button', { name: 'Back' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(ana.page.getByRole('button', { name: 'Look closer' })).toBeFocused()
  await playQuestion(q2)
  await talkItOver(q2)

  step('The rest of round 1: a pop-up, and a rank-it with an Undo and partial credit')
  for (;;) {
    await host.keyboard.press('Space')
    const card = await nextQuestion()
    if (card.question.id === 'M01') break
    await playQuestion(card)
    await talkItOver(card)
  }

  step('S skips the last question of the round (the padlock, with its browser window), and the round ends on the leaderboard')
  await expect(answeredText(0)).toBeVisible()
  {
    const padlock = deal[0]?.at(-1)
    if (padlock?.question.id !== 'M01') throw new Error('Round 1 of the check should end on M01, the padlock question')
    await seeScreen(padlock)
    await fitsWindow(host, 'Question M01')
    await shot(host, 'host-q-M01')
  }
  await host.keyboard.press('s')
  await expect(host.getByRole('heading', { name: 'Leaderboard' })).toBeVisible()
  await expect(ana.page.getByRole('heading', { name: '1st' })).toBeVisible()
  await expect(twin.page.getByText(/behind Bartholomew Jon$/)).toBeVisible()
  // Latecomer joined after the start: playing along, so named under the leaderboard but not on it.
  await expect(host.getByRole('list', { name: 'Top players' }).getByText('Latecomer')).toHaveCount(0)
  await expect(host.getByText('Joined late, so not ranked: Latecomer')).toBeVisible()
  await settled(host)
  await host.waitForTimeout(1800)
  await fitsWindow(host, 'Leaderboard')
  await shot(host, 'host-8-leaderboard')
  await shot(twin.page, 'phone-10-standing')
  await expect(remote.page.getByRole('heading', { name: 'Leaderboard' })).toBeVisible()
  await expect(remoteNext('Next round')).toBeEnabled()
  await textFits(remote.page, 'The remote on the leaderboard')
  await shot(remote.page, 'remote-5-leaderboard')

  /** The host's saved game, as the check needs it: scores, wagers and the dealt questions. */
  async function savedGame() {
    return host.evaluate((key) => {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as {
        game: { players: { id: string; name: string; score: number }[]; wagers: Record<string, number>; rounds: Card[][]; history: { id: string }[] }
      }
      return saved.game
    }, SAVED_GAME)
  }

  /**
   * Before the Final Catch: everyone wagers (Ana half, Bart a quarter; ana2,
   * who picked the dead wrong answer on purpose and is below zero, wagers the
   * consolation amount everyone gets), and nobody sees the question yet.
   */
  async function wagerRound() {
    const { card } = await onScreen(host)
    await expect(host.getByRole('heading', { name: 'The Final Catch' })).toBeVisible()
    for (const phone of inGame) {
      await expect(phone.page.getByRole('heading', { name: 'The Final Catch' })).toBeVisible()
      const text = await phone.page.locator('body').innerText()
      if (text.includes(cardPrompt(card)) || text.includes(card.question.why)) problems.push(`${phone.name}'s phone showed the Final Catch before the wagers closed`)
    }
    if (card.part) await expect(host.getByText(`The story’s last part (part ${card.part.number} of ${card.part.of}).`, { exact: false })).toBeVisible()
    await fitsWindow(host, 'Wager')
    await textFits(host, 'Wager')
    await shot(host, 'host-10-wager')
    await ana.page.getByRole('button', { name: 'Half', exact: true }).click()
    await expect(ana.page.getByRole('button', { name: 'Half', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await fitsWindow(ana.page, 'Ana’s wager')
    await textFits(ana.page, 'Ana’s wager')
    await shot(ana.page, 'phone-14-wager')
    await ana.page.getByRole('button', { name: 'Lock in my wager' }).click()
    await bart.page.getByRole('button', { name: 'A quarter' }).click()
    await bart.page.getByRole('button', { name: 'Lock in my wager' }).click()
    for (const phone of [ana, bart]) await expect(phone.page.getByText('Wager locked in')).toBeVisible()
    const before = await savedGame()
    const score = (name: string) => before.players.find((p) => p.name === name)?.score ?? 0
    // Below zero: the limit is the consolation amount, not half her points.
    const consolation = maxWager(score('ana2'))
    if (score('ana2') > 0 || consolation !== SCORING.wagerConsolation) problems.push(`ana2 should be below zero with a ${SCORING.wagerConsolation} wager limit, not ${score('ana2')} and ${consolation}`)
    await expect(twin.page.getByText(`You’re low on points, so you can wager up to ${formatPoints(consolation)}`)).toBeVisible()
    await twin.page.getByRole('button', { name: formatPoints(consolation), exact: true }).click()
    await expect(twin.page.locator('output')).toHaveText(formatPoints(consolation))
    await textFits(twin.page, 'ana2’s consolation wager')
    await shot(twin.page, 'phone-15-wager-consolation')
    await twin.page.getByRole('button', { name: 'Lock in my wager' }).click()
    await expect(twin.page.getByText('Wager locked in')).toBeVisible()
    // Latecomer is playing along (joined after the start), so has no wager to make.
    await expect(host.getByRole('list', { name: 'Wagers' }).getByText('Latecomer')).toHaveCount(0)
    await expect(host.getByText('3 of 3 wagers in')).toBeVisible()
    await shot(ana.page, 'phone-16-wager-locked')
    const game = await savedGame()
    const expected: Record<string, number> = {
      'Ana B': maxWager(score('Ana B')),
      'Bartholomew Jon': Math.floor(maxWager(score('Bartholomew Jon')) / 2),
      ana2: consolation,
    }
    for (const [name, amount] of Object.entries(expected)) {
      const id = game.players.find((p) => p.name === name)?.id ?? ''
      if (game.wagers[id] !== amount) problems.push(`${name} wagered ${game.wagers[id]}, not ${amount}`)
    }
    return expected
  }

  /**
   * V switches the host screen's big view: while a question is up, the mock-up gets most of the
   * screen, drawn larger, and the answers are a small list beside the timer. This computer remembers it.
   */
  async function bigView(on: boolean, card: Card) {
    await host.keyboard.press('v')
    await expect(host.getByRole('button', { name: 'Big view (V)' })).toHaveAttribute('aria-pressed', String(on))
    await expect(host.locator('main [data-big-view]')).toHaveCount(on ? 1 : 0)
    const saved = await host.evaluate(() => (JSON.parse(localStorage.getItem('gone-phishin:settings:v1') ?? '{}') as { bigView?: boolean }).bigView)
    if (saved !== on) problems.push(`Big view ${on ? 'on' : 'off'}, but this computer saved it as ${String(saved)}`)
    if (on) {
      // The answers are still there, small, beside the timer.
      await expect(host.getByRole('complementary').getByRole('list', { name: 'The options' })).toBeVisible()
      await settled(host)
      await shot(host, `host-big-view-${card.question.id}`)
    }
    console.log(`    big view ${on ? 'on' : 'off'} (V)`)
  }

  step('The next rounds: every type, every question answered on every phone, every reveal checked')
  let wagers: Record<string, number> | null = null
  for (const name of ['Open Ocean', 'Deep Sea']) {
    await host.keyboard.press('Space')
    await expect(host.getByRole('heading', { name })).toBeVisible()
    for (const phone of inGame) await expect(phone.page.getByRole('heading', { name })).toBeVisible()
    await host.keyboard.press('Space')
    for (;;) {
      if ((await onScreen(host)).phase === 'wager') {
        step('Before the last question, the Final Catch: everyone wagers up to half their points (or the consolation amount), without seeing it')
        wagers = await wagerRound()
        await host.keyboard.press('Space')
        const card = await nextQuestion()
        await expect(host.getByText('The Final Catch', { exact: true })).toBeVisible()
        await expect(ana.page.getByText(/^The Final Catch · wager /)).toBeVisible()
        // This time Bart answers wrong.
        await playQuestion(card, false)
        step('The Final Catch’s reveal: Ana (right) wins her wager, Bart (wrong) loses his')
        await expect(ana.page.getByText(`Wager won ${formatChange(wagers['Ana B'] ?? 0)}`)).toBeVisible()
        await expect(bart.page.getByText(`Wager lost ${formatChange(-(wagers['Bartholomew Jon'] ?? 0))}`)).toBeVisible()
        await textFits(ana.page, 'Ana’s Final Catch reveal')
        await textFits(bart.page, 'Bart’s Final Catch reveal')
        await shot(ana.page, 'phone-17-wager-won')
        await shot(bart.page, 'phone-18-wager-lost')
        await talkItOver(card)
      } else {
        const card = await nextQuestion()
        // Big view (V) for part of round 2: a pop-up, the picture question, a rank-it and a story.
        if (card.question.id === 'C02') await bigView(true, card)
        if (card.question.id === 'U02') await bigView(false, card)
        await playQuestion(card)
        await talkItOver(card)
      }
      await host.keyboard.press('Space')
      await expect.poll(async () => (await onScreen(host)).phase).not.toBe('reveal')
      if ((await onScreen(host)).phase === 'leaderboard') break
    }
  }
  for (const type of Object.keys(TYPE_INFO)) if (!phoneShots.has(type)) problems.push(`The check never played a ${type} question`)
  for (const kind of ['pictures', 'part-1', 'part-2']) if (!phoneShots.has(kind)) problems.push(`The check never played a question with ${kind}`)
  if (screens < 2) problems.push(`The check played ${screens} ${screens === 1 ? 'question' : 'questions'} with an example screen, not the padlock's and the phone call's`)
  console.log(`    ${screens} ${screens === 1 ? 'question' : 'questions'} showed an example screen, with the part they meant ringed`)
  if (logosShown === 0) problems.push('The check never saw the company logo beside a sender')
  console.log(`    the host screen showed the company logo beside ${logosShown} ${logosShown === 1 ? 'sender' : 'senders'}`)
  if (!wagers) problems.push('The check never reached the Final Catch')

  step('The last leaderboard is the final standings, then on to the awards')
  await expect(host.getByRole('heading', { name: 'Final standings' })).toBeVisible()
  await expect(ana.page.getByText('Final standings')).toBeVisible()
  await expect(host.getByRole('list', { name: 'Top players' }).getByRole('listitem')).toHaveCount(3)
  await host.waitForTimeout(1800)
  await shot(host, 'host-9-final')
  await shot(ana.page, 'phone-11-final')
  const firstGame = new Set((await savedGame()).history.map((h) => h.id))
  {
    // The host screen noted each question as it came up (a story once, by its own id), skipped ones too,
    // so later games deal the rest of the bank before any of these come back.
    const played = await host.evaluate(() => JSON.parse(localStorage.getItem('gone-phishin:played:v1') ?? '[]') as string[])
    const shown = [...new Set(deal.flat().map((c) => c.question.id.replace(/-p\d+$/, '')))]
    if (played.join('|') !== shown.join('|')) problems.push(`The host screen's history should list ${shown.join(', ')}, not ${played.join(', ')}`)
  }
  await host.getByRole('button', { name: 'On to the awards' }).click()
  await expect(host.getByRole('heading', { name: 'The awards' })).toBeVisible()
  for (const phone of inGame) await expect(phone.page.getByRole('heading', { name: 'The awards' })).toBeVisible()
  await fitsWindow(host, 'Awards title')
  await shot(host, 'host-11-awards')
  await shot(bart.page, 'phone-19-awards-waiting')

  step('The ceremony: one award at a time, a drumroll before each winner, the top score last; each phone shows its own')
  const awardNames = (await host.evaluate((key) => {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as { game: { awards: { player: string; title: string; fallback: boolean }[] } }
    return saved.game.awards
  }, SAVED_GAME)) as { player: string; title: string; fallback: boolean }[]
  if (awardNames.length !== 4 || new Set(awardNames.map((a) => a.player)).size !== 4) problems.push(`Four players should get one award each: ${JSON.stringify(awardNames)}`)
  const named = awardNames.filter((a) => !a.fallback)
  // First the crew titles together (here, Latecomer's: playing along wins no named award).
  if (awardNames.some((a) => a.fallback)) {
    await host.keyboard.press('Space')
    await expect(host.getByRole('heading', { name: 'The rest of the crew' })).toBeVisible()
    for (const a of awardNames.filter((x) => x.fallback)) await expect(host.getByRole('list', { name: 'Titles' }).getByText(a.player, { exact: true })).toBeVisible()
    await fitsWindow(host, 'Crew titles')
    await textFits(host, 'Crew titles')
    await shot(host, 'host-12-crew')
  }
  for (let i = named.length - 1; i >= 0; i--) {
    const award = named[i]!
    await host.keyboard.press('Space')
    await expect(host.getByRole('heading', { name: award.title })).toBeVisible()
    await expect(host.getByText('And it goes to…')).toBeVisible()
    await expect(host.getByText(award.player, { exact: true })).toBeVisible({ timeout: 5000 })
    await fitsWindow(host, `Award ${award.title}`)
    await textFits(host, `Award ${award.title}`)
    await neverNamed([host], `Award ${award.title}`)
    if (i === named.length - 1) await shot(host, 'host-12-award')
    if (i === 0) await shot(host, 'host-13-big-catch')
  }
  if (named[0]?.title !== 'The Big Catch') problems.push(`The Big Catch should be decided first and shown last: ${JSON.stringify(named)}`)
  // Playing along: a crew title, never a named award.
  if (!awardNames.some((a) => a.player === 'Latecomer' && a.fallback)) problems.push(`Latecomer (joined late) should get a crew title: ${JSON.stringify(awardNames)}`)
  // Every phone now shows its player's award.
  for (const phone of inGame) {
    const mine = awardNames.find((a) => a.player === phone.name)
    if (!mine) continue
    await expect(phone.page.getByRole('heading', { name: mine.title })).toBeVisible()
    await expect(phone.page.getByText('Your award')).toBeVisible()
    await textFits(phone.page, `${phone.name}’s award`)
    await fitsWindow(phone.page, `${phone.name}’s award`)
  }
  await shot(ana.page, 'phone-20-award')
  await shot(twin.page, 'phone-21-award-other')
  await host.keyboard.press('Space')
  await expect(host.getByRole('heading', { name: 'Thanks for playing!' })).toBeVisible()
  await expect(ana.page.getByText(/^Thanks for playing!/)).toBeVisible()
  await fitsWindow(host, 'Awards summary')
  await textFits(host, 'Awards summary')
  await shot(host, 'host-14-awards-summary')

  step('The host screen was opened before (it reloaded), so once the awards are done the Ko-fi reminder comes up, once')
  {
    const dialog = host.getByRole('dialog', { name: SUPPORT_WORDS.title })
    await expect(dialog).toBeVisible({ timeout: 6000 })
    await expect(dialog.getByRole('link', { name: 'Donate on Ko-fi' })).toHaveAttribute('href', SUPPORT_URL)
    await expect(dialog.getByRole('img', { name: /Ko-fi page/ })).toBeVisible()
    await settled(host)
    await fitsWindow(host, 'Ko-fi reminder')
    await textFits(host, 'Ko-fi reminder')
    await shot(host, 'host-15-support-reminder')
    await dialog.getByRole('button', { name: 'Maybe later' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(host.getByRole('contentinfo').getByRole('link', { name: 'Support Gone Phishin’ on Ko-fi' })).toBeVisible()
  }

  step('Play again: the same players, straight into a new game with questions this screen hasn’t shown')
  await host.getByRole('button', { name: 'Play again' }).click()
  await expect(host.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()
  for (const phone of inGame) await expect(phone.page.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()
  {
    const game = await savedGame()
    if (game.players.length !== 3) problems.push(`Play again should keep the 3 connected players, not ${game.players.length}`)
    const repeats = (game.rounds[0] ?? []).filter((c) => firstGame.has(c.question.id)).map((c) => c.question.id)
    if (repeats.length > 0) problems.push(`Play again repeated easy questions the bank had others for: ${repeats.join(', ')}`)
  }

  step('The remote starts the round and skips its first question (two taps)')
  await remoteNext('Start the round').click()
  await expect.poll(async () => (await onScreen(host)).phase).toBe('question')
  await remote.page.getByRole('button', { name: 'Skip', exact: true }).click()
  await expect(remote.page.getByRole('button', { name: 'Sure? Tap again' })).toBeVisible()
  await shot(remote.page, 'remote-6-skip')
  await remote.page.getByRole('button', { name: 'Sure? Tap again' }).click()
  await expect.poll(async () => (await savedGame()).history.length).toBe(1)

  step('S skips through the whole second game to its awards; New game then empties the room')
  for (let i = 0; i < 60 && (await onScreen(host)).phase !== 'awards'; i++) {
    const { phase } = await onScreen(host)
    await host.keyboard.press(phase === 'question' ? 's' : 'Space')
    await expect.poll(async () => (await onScreen(host)).phase !== phase || phase === 'question').toBe(true)
  }
  for (let i = 0; i < 10 && !(await host.getByRole('button', { name: 'New game' }).isVisible()); i++) await host.keyboard.press('Space')
  await expect(remote.page.getByRole('heading', { name: 'Final scores' })).toBeVisible()
  await expect(remote.page.getByRole('button', { name: 'Play again' })).toBeVisible()
  await shot(remote.page, 'remote-7-awards-done')
  await host.getByRole('button', { name: 'New game' }).click()
  await expect(host.getByRole('button', { name: 'Waiting for players' })).toBeDisabled()
  await expect(ana.page.getByText(/room has been cleared for a new one/)).toBeVisible()
  await expect(ana.page.getByRole('button', { name: 'Join the game' })).toBeEnabled()
  await shot(ana.page, 'phone-22-room-cleared')
  await expect(host.getByText(/^This game: /)).toBeVisible()

  step('Back to Bluegrass Freight from the Company setting (the logo is forgotten too)')
  await settings.getByRole('button', { name: `Company: ${COMPANY.name}` }).click()
  await host.getByRole('dialog', { name: 'Your company' }).getByRole('button', { name: 'Back to Bluegrass Freight' }).click()
  await expect(settings.getByRole('button', { name: 'Company: Bluegrass Freight' })).toBeVisible()
  // The logo belonged to that company: it's forgotten too.
  await expect(settings.getByRole('button', { name: 'Company: Bluegrass Freight' }).locator('img')).toHaveCount(0)
  if (await host.evaluate((key) => localStorage.getItem(key), LOGO_KEY)) problems.push('Back to Bluegrass Freight kept the company logo')

  step('Ana joins again with one tap; End game from the top corner also goes back to the lobby')
  await ana.page.getByRole('button', { name: 'Join the game' }).click()
  await expect(ana.page.getByRole('heading', { name: 'You’re in, Ana B!' })).toBeVisible()
  await expect(host.getByRole('button', { name: 'Start the game' })).toBeEnabled()
  await host.keyboard.press('Space')
  await expect(host.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()
  await host.getByRole('button', { name: 'End game' }).click()
  await host.getByRole('dialog').getByRole('button', { name: 'End game' }).click()
  await expect(host.getByRole('button', { name: 'Start the game' })).toBeEnabled()
  await expect(ana.page.getByRole('heading', { name: 'You’re in, Ana B!' })).toBeVisible()

  step('From the remote: start the game, end it (after a confirmation), and remove a player (two taps)')
  await remoteNext('Start the game').click()
  await expect(host.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()
  await remote.page.getByRole('button', { name: 'End game' }).click()
  await remote.page.getByRole('dialog', { name: 'End this game?' }).getByRole('button', { name: 'End game' }).click()
  await expect(host.getByRole('button', { name: 'Start the game' })).toBeEnabled()
  await expect(remote.page.getByRole('heading', { name: `1 of ${MAX_PLAYERS} players` })).toBeVisible()
  await remote.page.getByRole('button', { name: 'Remove Ana B' }).click()
  await remote.page.getByRole('button', { name: 'Remove?' }).click()
  await expect(host.getByRole('button', { name: 'Waiting for players' })).toBeDisabled()
  await expect(remote.page.getByText('Nobody has joined yet.')).toBeVisible()

  step('Disconnect signs the remote out; the host screen shows no remote, and the phone needs a new code')
  await remote.page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await remote.page.getByRole('dialog', { name: 'Stop using this phone as the remote?' }).getByRole('button', { name: 'Disconnect' }).click()
  await expect(remote.page.getByRole('heading', { name: 'Remote disconnected' })).toBeVisible()
  await expect(host.getByRole('button', { name: 'Host remote', exact: true })).toBeVisible()
  await remote.page.reload()
  await expect(remote.page.getByRole('heading', { name: 'Scan the code on the host screen' })).toBeVisible()

  step('With no remote, nobody would see the discussion points: Next on a reveal goes straight on')
  {
    await bart.page.getByRole('button', { name: 'Join the game' }).click()
    await expect(host.getByRole('button', { name: 'Start the game' })).toBeEnabled()
    await host.keyboard.press('Space')
    await expect(host.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()
    await host.keyboard.press('Space')
    await expect.poll(async () => (await onScreen(host)).phase).toBe('question')
    const { card } = await onScreen(host)
    if (cardDiscuss(card).length === 0) problems.push(`${card.question.id} has no discussion points to skip`)
    await answer(bart, card, true)
    await expect.poll(async () => (await onScreen(host)).phase).toBe('reveal')
    await expect(host.getByRole('button', { name: /^(Next question|Leaderboard)/ })).toBeVisible()
    await expect(host.getByRole('button', { name: /^Talk it over/ })).toHaveCount(0)
    await host.keyboard.press('Space')
    await expect.poll(async () => (await onScreen(host)).phase).not.toBe('reveal')
    await expect(host.getByText('Time to talk', { exact: true })).toHaveCount(0)
    await expect(bart.page.getByText('Talk it over with the room.')).toHaveCount(0)
  }
} catch (error) {
  failed = true
  console.error(error)
} finally {
  await browser.close()
  server.kill()
}

if (problems.length > 0) {
  console.error('\nProblems:')
  for (const problem of problems) console.error(`  - ${problem}`)
}
if (failed || problems.length > 0) {
  console.error('\nThe browser check failed.')
  process.exit(1)
}
console.log(`\nThe browser check passed. Screenshots are in ${SHOTS}.`)
