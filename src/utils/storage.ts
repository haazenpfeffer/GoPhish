/**
 * Saving to the browser's localStorage: this device's settings, the room a
 * host screen has open and what a phone remembers about itself. (The game
 * itself is saved by src/state/savedGame.ts, which uses `readStored` and
 * `writeStored`.) Every call is wrapped because storage can be full, blocked,
 * or unavailable in private windows; the game must keep working regardless.
 *
 * This file must not import the question bank: phones use it, and the phone's
 * download carries no questions or answers.
 */

import { isRoomReach, type RoomReach } from '../net/roomApi.ts'
import { isFishId } from './avatars.ts'

const SETTINGS_KEY = 'gone-phishin:settings:v1'

/** Read a saved value, or null if there is none or it can't be read. */
export function readStored(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

/** Save a value. Fails quietly: the game works without storage, it just forgets on refresh. */
export function writeStored(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Nothing useful to do: the game simply won't survive a refresh.
  }
}

export function removeStored(key: string): void {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // nothing to clean up
  }
}

// ---- This device's settings ----------------------------------------------------

/** How loud the sound effects are when sound is on. */
export type Volume = 'low' | 'medium' | 'high'

export function isVolume(value: unknown): value is Volume {
  return value === 'low' || value === 'medium' || value === 'high'
}

export interface Settings {
  /** The host screen's sound effects switched off on this device. */
  muted: boolean
  /**
   * The phone screen's sound switched off on this device. Phones start quiet,
   * so a room full of them doesn't talk over the big screen: only the host
   * screen plays sound unless a player switches theirs on.
   */
  phoneMuted: boolean
  volume: Volume
  /**
   * How phones may reach this host screen. `far` (the default) tries a direct
   * link, then Cloudflare's TURN relay, then the site relay, because classroom
   * networks often block direct links between devices. `near` is same-Wi-Fi
   * only; `relay` sends every phone through the site relay (for testing).
   */
  reach: RoomReach
  /**
   * The host screen's big view: while a question is up, what the room looks
   * at (the email, the pop-up, the story) gets most of the screen and is drawn
   * larger, and the answers are a small list beside the timer (everyone has
   * them on their phone). The reveal is drawn as usual.
   */
  bigView: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  muted: false,
  phoneMuted: true,
  volume: 'medium',
  reach: 'far',
  bigView: false,
}

export function loadSettings(): Settings {
  const saved = readStored(SETTINGS_KEY)
  if (typeof saved !== 'object' || saved === null) return DEFAULT_SETTINGS
  const s = saved as Partial<Record<keyof Settings, unknown>>
  return {
    muted: typeof s.muted === 'boolean' ? s.muted : DEFAULT_SETTINGS.muted,
    phoneMuted: typeof s.phoneMuted === 'boolean' ? s.phoneMuted : DEFAULT_SETTINGS.phoneMuted,
    volume: isVolume(s.volume) ? s.volume : DEFAULT_SETTINGS.volume,
    reach: isRoomReach(s.reach) ? s.reach : DEFAULT_SETTINGS.reach,
    bigView: typeof s.bigView === 'boolean' ? s.bigView : DEFAULT_SETTINGS.bigView,
  }
}

export function saveSettings(settings: Settings): void {
  writeStored(SETTINGS_KEY, settings)
}

// ---- Phone rooms ---------------------------------------------------------------

const ROOM_KEY = 'gone-phishin:room:v1'
const PHONE_KEY = 'gone-phishin:phone:v1'

/** The room this host screen has open, kept so a page refresh does not strand the phones. */
export interface SavedRoom {
  code: string
  /** Proves to the room service that this host screen owns the code. */
  hostKey: string
  /** Everyone who joined, in the order they joined. `id` is safe to show other phones; `token` is private. */
  roster: { token: string; id: string; name: string; fish: string }[]
  /** Phone tokens in seating order, fixed when the game starts (empty in the lobby). */
  seats: string[]
  /** The private token of the paired host remote (src/net/remote.ts), if one is paired. */
  remote?: string
}

export function loadRoom(): SavedRoom | null {
  const saved = readStored(ROOM_KEY)
  if (typeof saved !== 'object' || saved === null) return null
  const r = saved as Partial<SavedRoom>
  const ok =
    typeof r.code === 'string' &&
    typeof r.hostKey === 'string' &&
    Array.isArray(r.roster) &&
    r.roster.every((p) => p && typeof p.token === 'string' && typeof p.id === 'string' && typeof p.name === 'string' && isFishId(p.fish)) &&
    Array.isArray(r.seats) &&
    r.seats.every((t) => typeof t === 'string')
  if (!ok) return null
  const room: SavedRoom = { code: r.code!, hostKey: r.hostKey!, roster: r.roster!, seats: r.seats! }
  return typeof r.remote === 'string' && r.remote.length >= 8 ? { ...room, remote: r.remote } : room
}

export function saveRoom(room: SavedRoom | null): void {
  if (room) writeStored(ROOM_KEY, room)
  else removeStored(ROOM_KEY)
}

/** What a phone remembers about itself, so it is recognized when it reconnects. */
export interface PhoneIdentity {
  token: string
  name: string
  fish: string
  /** The room this phone last joined. */
  room: string
}

export function loadPhoneIdentity(): Partial<PhoneIdentity> {
  const saved = readStored(PHONE_KEY)
  if (typeof saved !== 'object' || saved === null) return {}
  const p = saved as Record<string, unknown>
  return {
    token: typeof p.token === 'string' ? p.token : undefined,
    name: typeof p.name === 'string' ? p.name : undefined,
    fish: isFishId(p.fish) ? p.fish : undefined,
    room: typeof p.room === 'string' ? p.room : undefined,
  }
}

export function savePhoneIdentity(identity: Partial<PhoneIdentity>): void {
  writeStored(PHONE_KEY, identity)
}

// ---- The host remote -------------------------------------------------------------

const REMOTE_KEY = 'gone-phishin:remote:v1'

/** What the instructor's phone remembers about being the host remote: its own token, and the room it runs. */
export interface RemoteIdentity {
  token: string
  room: string
}

export function loadRemoteIdentity(): Partial<RemoteIdentity> {
  const saved = readStored(REMOTE_KEY)
  if (typeof saved !== 'object' || saved === null) return {}
  const p = saved as Record<string, unknown>
  return {
    token: typeof p.token === 'string' ? p.token : undefined,
    room: typeof p.room === 'string' ? p.room : undefined,
  }
}

export function saveRemoteIdentity(identity: Partial<RemoteIdentity>): void {
  writeStored(REMOTE_KEY, identity)
}
