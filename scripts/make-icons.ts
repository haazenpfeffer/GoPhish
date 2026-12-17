/**
 * Draws the app's PNG icons from public/favicon.svg, using the browser that
 * Playwright drives (the same script as Non-Standard Units'). Run it again
 * after changing the logo:
 *
 *   npm run icons
 *
 * - icon-192.png, icon-512.png: the logo as it is, with its rounded corners.
 * - icon-maskable-512.png: for Android, which cuts icons into its own shape (a
 *   circle, a squircle…). The background fills the square and the logo sits
 *   inside the middle 80%, which every shape keeps.
 * - apple-touch-icon.png (180): iPhones round the corners themselves and show
 *   transparent corners as black, so the background fills the square here too.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const PUBLIC = join(import.meta.dirname, '..', 'public')
const BACKGROUND = '#041722'

const logo = readFileSync(join(PUBLIC, 'favicon.svg'), 'utf8')
// The logo's shapes without its rounded background square.
const inner = logo
  .replace(/<svg[^>]*>/, '')
  .replace('</svg>', '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/<rect width="48" height="48"[^>]*\/>/, '')

/** The logo's shapes on a full square, at `scale` and centered. */
function fullBleed(scale: number): string {
  // The hook, line and barb span about x 3–31 and y 3–42, so their middle is near (17, 22.5).
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" fill="${BACKGROUND}"/><g transform="translate(24 24) scale(${scale}) translate(-17 -22.5)">${inner}</g></svg>`
}

const icons: { file: string; size: number; svg: string }[] = [
  { file: 'icon-192.png', size: 192, svg: logo },
  { file: 'icon-512.png', size: 512, svg: logo },
  { file: 'icon-maskable-512.png', size: 512, svg: fullBleed(0.88) },
  { file: 'apple-touch-icon.png', size: 180, svg: fullBleed(1) },
]

const browser = await chromium.launch()
try {
  for (const icon of icons) {
    const page = await browser.newPage({ viewport: { width: icon.size, height: icon.size }, deviceScaleFactor: 1 })
    const src = `data:image/svg+xml;base64,${Buffer.from(icon.svg).toString('base64')}`
    await page.setContent(`<html><body style="margin:0;background:transparent"><img src="${src}" width="${icon.size}" height="${icon.size}" style="display:block"></body></html>`)
    await page.locator('img').screenshot({ path: join(PUBLIC, 'icons', icon.file), omitBackground: true })
    await page.close()
    console.log(`public/icons/${icon.file} (${icon.size}×${icon.size})`)
  }
} finally {
  await browser.close()
}
