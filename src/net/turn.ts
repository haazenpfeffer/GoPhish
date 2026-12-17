/**
 * The optional faster relay: Cloudflare's TURN service.
 *
 * A phone on mobile data usually cannot be reached directly. A TURN server is
 * a relay built for exactly that: both devices connect out to it and it
 * passes the data along, so the link stays as quick as a direct one. It needs
 * an account with the provider, so it is switched on by adding two values in
 * Netlify's settings (Site configuration > Environment variables):
 *
 *   CLOUDFLARE_TURN_KEY_ID      the "Turn Token ID" of a TURN key
 *   CLOUDFLARE_TURN_API_TOKEN   that key's "API Token"
 *
 * With both present, the room function (netlify/functions/room.mts) asks
 * Cloudflare for a short-lived pass each time a device needs one and hands it
 * to that device. The two values themselves never leave the server. Without
 * them nothing here runs and phones fall back to the slower site relay.
 *
 * Cloudflare charges for relayed data beyond a large free allowance and has
 * no spending cap of its own, so two things here keep the exposure small:
 * passes are short-lived, and only a limited number are handed out per day
 * (an optional third value, CLOUDFLARE_TURN_DAILY_PASSES, changes the limit).
 */
import type { IceServer, KV, TurnResult } from './roomApi.ts'

/**
 * How long a pass lasts. A phone that is still connected when it runs out
 * simply reconnects and is given a new one.
 */
export const TURN_TTL_SECONDS = 2 * 60 * 60

/**
 * How many passes may be handed out in one day unless set otherwise. An
 * session with 24 phones uses about 25; once the day’s allowance is gone
 * phones use the site relay until midnight (UTC).
 */
export const DEFAULT_DAILY_PASSES = 150

const TURN_API = 'https://rtc.live.cloudflare.com/v1/turn/keys'
/** Cloudflare has offered the same service under two addresses; the second is tried if the first is not found. */
const TURN_PATHS = ['credentials/generate-ice-servers', 'credentials/generate']

const DAY_PREFIX = 'turn-passes/'

/** Read the optional daily-limit setting; anything that is not a sensible number means the default. */
export function readDailyLimit(value: string | undefined): number {
  const limit = Number(value)
  return value !== undefined && value.trim() !== '' && Number.isInteger(limit) && limit >= 0 ? limit : DEFAULT_DAILY_PASSES
}

/**
 * Count one pass against today's allowance. Returns false, without counting,
 * when the allowance is used up. The count lives in the same small storage as
 * the rooms, under a key named after the date.
 */
export async function takeDailyPass(kv: KV, now: number, limit: number): Promise<boolean> {
  const key = DAY_PREFIX + new Date(now).toISOString().slice(0, 10)
  // Counted in one step that can't be raced (see `KV.update`), so a burst of requests can't overshoot.
  const written = await kv.update(key, (current) => {
    const used = Number(current) || 0
    return used < limit ? String(used + 1) : null
  })
  if (written === null) return false
  // The first pass of a new day clears away earlier days' counts.
  if (written === '1') {
    for (const old of await kv.list(DAY_PREFIX)) if (old !== key) await kv.delete(old)
  }
  return true
}

/** Browsers refuse to connect to port 53, and trying it only slows the link down. */
const usesPort53 = (url: string) => /:53(\?|$)/.test(url)
const isRelayUrl = (url: string) => /^turns?:/i.test(url)

/**
 * Tidy the provider's reply into the list a browser expects. Cloudflare has
 * returned both a list of servers and a single server over time, so both are
 * accepted; anything that does not look like a server entry is left out.
 */
export function readIceServers(reply: unknown): IceServer[] {
  const raw = (reply as { iceServers?: unknown } | null)?.iceServers
  const list: unknown[] = Array.isArray(raw) ? raw : raw ? [raw] : []
  const servers: IceServer[] = []
  for (const entry of list) {
    if (typeof entry !== 'object' || entry === null) continue
    const e = entry as Record<string, unknown>
    const urls = (Array.isArray(e.urls) ? e.urls : [e.urls]).filter(
      (url): url is string => typeof url === 'string' && /^(stun|turns?):/i.test(url) && !usesPort53(url),
    )
    if (urls.length === 0) continue
    const server: IceServer = { urls }
    if (typeof e.username === 'string') server.username = e.username
    if (typeof e.credential === 'string') server.credential = e.credential
    // A relay address is no use without the pass that goes with it.
    if (urls.some(isRelayUrl) && !(server.username && server.credential)) continue
    servers.push(server)
  }
  return servers
}

/** True when the list includes an actual relay, not just address-finding helpers. */
export function hasRelay(servers: readonly IceServer[]): boolean {
  return servers.some((server) => server.urls.some(isRelayUrl))
}

/**
 * Ask Cloudflare for a short-lived pass. Never throws: the answer is either
 * the servers to use or the reason there are none.
 */
export async function mintTurnServers(options: {
  keyId: string | undefined
  apiToken: string | undefined
  /** Replaceable for tests. */
  fetch?: typeof fetch
}): Promise<TurnResult> {
  const { keyId, apiToken } = options
  if (!keyId || !apiToken) return { ice: null, why: 'not-set-up' }
  try {
    let response: Response | null = null
    for (const path of TURN_PATHS) {
      response = await (options.fetch ?? fetch)(`${TURN_API}/${encodeURIComponent(keyId)}/${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ttl: TURN_TTL_SECONDS }),
        // Joining must not hang on a slow provider.
        signal: AbortSignal.timeout(4000),
      })
      if (response.status !== 404) break
    }
    // 401, 403 and (at both addresses) 404 all mean the two values are wrong or have been revoked.
    if (!response?.ok) return { ice: null, why: response && response.status >= 500 ? 'unreachable' : 'refused' }
    const servers = readIceServers(await response.json())
    return hasRelay(servers) ? { ice: servers } : { ice: null, why: 'refused' }
  } catch {
    return { ice: null, why: 'unreachable' }
  }
}

/**
 * The whole hand-out as the room function uses it: nothing without the two
 * values, nothing beyond the day's allowance, otherwise a fresh pass.
 */
export async function handOutTurnPass(options: {
  keyId: string | undefined
  apiToken: string | undefined
  dailyLimit: number
  kv: KV
  now: number
  fetch?: typeof fetch
}): Promise<TurnResult> {
  if (!options.keyId || !options.apiToken) return { ice: null, why: 'not-set-up' }
  if (!(await takeDailyPass(options.kv, options.now, options.dailyLimit))) return { ice: null, why: 'limit' }
  return mintTurnServers(options)
}
