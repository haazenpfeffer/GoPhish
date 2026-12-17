/**
 * The browser check: a host screen and phones go through milestone 1 in a real
 * (headless) browser, through the local stand-in for the room mailbox.
 *
 *   npm run build && npm run test:browser      (checks the built site)
 *   npm run test:browser -- --dev              (checks the dev server, no build needed)
 *
 * It fills the room to 24 phones and turns a 25th away, refuses a name that's
 * taken (offering a free one) and a rude one, reloads a phone and the host
 * screen in the lobby and mid-game (everyone keeps their place), lets someone
 * join after the start, shows a dropped phone grayed out, and saves screenshots
 * in test-results/browser-check/. Any error in a page's console fails the check.
 */

import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { type Browser, type BrowserContext, chromium, expect as baseExpect, type Page } from '@playwright/test'
import { MAX_PLAYERS } from '../src/state/rules.ts'

const ROOT = join(import.meta.dirname, '..')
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
  return browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: pretty ? 2 : 1 })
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
async function gridNames(host: Page): Promise<string[]> {
  return host
    .getByRole('region', { name: 'Players' })
    .locator('li button[aria-label^="Remove "]')
    .evaluateAll((buttons) => buttons.map((b) => (b.getAttribute('aria-label') ?? '').replace(/^Remove /, '')))
}

// ---- the check -----------------------------------------------------------------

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

  step('Settings: rounds, questions per round, timer, Roast mode and categories respond')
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
  await shot(ana.page, 'phone-2-lobby')
  await expect(host.getByRole('button', { name: 'Start the game' })).toBeEnabled()
  await expect(host.getByRole('region', { name: 'Players' }).getByText('Ana', { exact: true })).toBeVisible()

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
  await host.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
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

  step('A phone that reloads goes straight back to its own place')
  const before = await gridNames(host)
  await ana.page.reload()
  await expect(ana.page.getByRole('heading', { name: 'You’re in, Ana!' })).toBeVisible()
  const after = await gridNames(host)
  if (after.join('|') !== before.join('|')) problems.push(`The lobby changed when Ana reloaded: ${after.join(', ')}`)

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
  await ana.page.getByRole('radiogroup', { name: 'Your fish' }).getByRole('radio', { name: 'Koi', exact: true }).click()
  await ana.page.getByRole('button', { name: 'Save' }).click()
  await expect(ana.page.getByRole('heading', { name: 'You’re in, Ana B!' })).toBeVisible()
  await expect(host.getByRole('region', { name: 'Players' }).getByText('Ana B', { exact: true })).toBeVisible()
  await shot(host, 'host-3-lobby')

  step('The host screen reloads in the lobby and keeps its room and players')
  await host.reload()
  await expect(host.getByRole('img', { name: `Room code ${code.split('').join(' ')}` })).toBeVisible()
  for (const name of ['Ana B', 'ana2', 'Bartholomew Jon']) await expect(host.getByRole('region', { name: 'Players' }).getByText(name, { exact: true })).toBeVisible()
  // The phones notice the host screen went away and connect again by themselves.
  await expect(host.getByRole('contentinfo').getByText('3 of 24 phones connected')).toBeVisible({ timeout: 45_000 })
  await expect(ana.page.getByRole('heading', { name: 'You’re in, Ana B!' })).toBeVisible()

  step('Space starts the game: Round 1, Shallow Water, on the host screen and every phone')
  await host.locator('body').click({ position: { x: 5, y: 5 } })
  await host.keyboard.press('Space')
  await expect(host.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()
  for (const phone of [ana, twin, bart]) await expect(phone.page.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()
  await fitsWindow(host, 'Round intro')
  await shot(host, 'host-4-round-intro')
  await shot(ana.page, 'phone-5-round-intro')

  step('Someone joins after the start, at 0 points')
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

  step('A phone and then the host screen reload mid-game; both pick up where they were')
  await twin.page.reload()
  await expect(twin.page.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()
  await host.reload()
  await expect(host.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()
  await expect(host.getByText(code, { exact: true }).first()).toBeVisible()
  await expect(ana.page.getByRole('heading', { name: 'Shallow Water' })).toBeVisible()

  step('End game goes back to the lobby, phones and all')
  await host.getByRole('button', { name: 'End game' }).click()
  await host.getByRole('dialog').getByRole('button', { name: 'End game' }).click()
  await expect(host.getByRole('button', { name: 'Start the game' })).toBeEnabled()
  await expect(ana.page.getByRole('heading', { name: 'You’re in, Ana B!' })).toBeVisible()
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
