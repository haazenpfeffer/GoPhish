/**
 * The host's company logo: a small picture the host screen shows as the
 * sender's picture on emails and pages from the company (see
 * `speaksForCompany`). It stays on this computer: kept in localStorage apart
 * from the settings and the saved game, never sent to a phone or anywhere
 * else.
 *
 * Whatever file is chosen, it is redrawn here as a small PNG, so what is kept
 * and shown is only pixels: an SVG's scripts and links, a photo's location
 * data and anything else in the file are left behind.
 */

import { readStored, removeStored, writeStored } from './storage.ts'

const LOGO_KEY = 'gone-phishin:logo:v1'

/** The longest side of the kept picture, in pixels: sharp on a projector at the sizes the logo is drawn. */
export const LOGO_SIZE = 160

/** The largest file accepted before redrawing (a logo is far smaller; a photo straight off a phone may not be). */
export const LOGO_FILE_LIMIT = 10_000_000

/** The longest kept picture, as text (a 160-pixel PNG is well under this). */
const KEPT_LIMIT = 400_000

const PNG_PREFIX = 'data:image/png;base64,'

/** A kept logo, checked again: a PNG data address of a sensible size, or null. */
export function readLogo(value: unknown): string | null {
  return typeof value === 'string' && value.startsWith(PNG_PREFIX) && value.length <= KEPT_LIMIT && /^[A-Za-z0-9+/]+={0,2}$/.test(value.slice(PNG_PREFIX.length))
    ? value
    : null
}

export function loadLogo(): string | null {
  return readLogo(readStored(LOGO_KEY))
}

/** Keep the logo on this computer, or forget it (null). */
export function saveLogo(logo: string | null): void {
  if (logo) writeStored(LOGO_KEY, logo)
  else removeStored(LOGO_KEY)
}

/** Why a chosen file can't be the logo, in words for the host. */
export class LogoError extends Error {}

const PICTURE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml', 'image/bmp', 'image/x-icon', 'image/vnd.microsoft.icon'])

/** The width and height to draw a picture at: its longest side LOGO_SIZE at most (and, for a drawing, exactly). */
export function logoDrawSize(width: number, height: number, vector: boolean): { width: number; height: number } {
  // A drawing with no size of its own is drawn square.
  const w = width > 0 ? width : LOGO_SIZE
  const h = height > 0 ? height : LOGO_SIZE
  const scale = vector ? LOGO_SIZE / Math.max(w, h) : Math.min(1, LOGO_SIZE / Math.max(w, h))
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) }
}

/** A chosen file, redrawn as the kept logo. Throws a LogoError, in words for the host, when it can't be. */
export async function logoFromFile(file: File): Promise<string> {
  if (!PICTURE_TYPES.has(file.type)) throw new LogoError('That isn’t a picture. Use a PNG, JPG or SVG.')
  if (file.size > LOGO_FILE_LIMIT) throw new LogoError('That picture is too big. Use one under 10 MB.')
  const address = URL.createObjectURL(file)
  try {
    const picture = new Image()
    picture.src = address
    try {
      await picture.decode()
    } catch {
      throw new LogoError('Couldn’t open that picture. Try a PNG or JPG.')
    }
    const size = logoDrawSize(picture.naturalWidth, picture.naturalHeight, file.type === 'image/svg+xml')
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const context = canvas.getContext('2d')
    if (!context) throw new LogoError('This browser can’t resize pictures. Try Chrome or Edge.')
    context.imageSmoothingQuality = 'high'
    context.drawImage(picture, 0, 0, size.width, size.height)
    let logo: string | null
    try {
      logo = readLogo(canvas.toDataURL('image/png'))
    } catch {
      // Some drawings can't be read back once drawn (a browser rule for SVGs with web content inside).
      throw new LogoError('Couldn’t use that picture. Try a PNG or JPG.')
    }
    if (!logo) throw new LogoError('Couldn’t use that picture. Try a PNG or JPG.')
    return logo
  } finally {
    URL.revokeObjectURL(address)
  }
}
