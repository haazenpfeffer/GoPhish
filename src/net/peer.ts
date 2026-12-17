/**
 * The direct phone-to-host screen link, built on WebRTC data channels (the browser
 * feature that lets two browsers send each other messages without a server
 * in between).
 *
 * Setting a link up takes one exchange through the mailbox (roomApi.ts): the
 * phone sends an "offer", the host screen sends back an "answer". Each is a block of
 * text describing how that device can be reached. After that the mailbox is
 * out of the picture.
 */

import type { IceServer } from './roomApi.ts'

const ROOM_API = '/.netlify/functions/room'

/**
 * A STUN server tells a device what its address looks like from the internet,
 * which helps when the phone and host screen are not on the same Wi-Fi. No game data
 * goes through it. This is Google's free public one; on a shared Wi-Fi the
 * link normally works without it.
 *
 * `extra` adds the relay servers handed out by the room function when the
 * optional Cloudflare relay is set up (see turn.ts).
 */
function linkSettings(extra: readonly IceServer[] = []): RTCConfiguration {
  return { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, ...extra] }
}

/** False in the rare browser that cannot make direct links at all. */
export function canLinkDirectly(): boolean {
  return typeof RTCPeerConnection !== 'undefined'
}

/**
 * Read a list of helper servers out of a reply from the room function. The
 * reply comes from this site's own function, but a browser throws on a
 * malformed entry, so anything that is not plainly a server is left out.
 */
export function readIceList(value: unknown): IceServer[] {
  if (!Array.isArray(value)) return []
  const servers: IceServer[] = []
  for (const entry of value as Record<string, unknown>[]) {
    if (typeof entry !== 'object' || entry === null || !Array.isArray(entry.urls)) continue
    const urls = entry.urls.filter((url): url is string => typeof url === 'string')
    if (urls.length === 0) continue
    servers.push({
      urls,
      ...(typeof entry.username === 'string' ? { username: entry.username } : {}),
      ...(typeof entry.credential === 'string' ? { credential: entry.credential } : {}),
    })
  }
  return servers
}

/** How long to spend collecting ways to reach this device before sending them. */
const GATHER_MS = 2500

export interface RoomError extends Error {
  /** A short machine-readable reason, e.g. "no-room" or "code-taken". */
  reason: string
}

/** Call the mailbox. Throws a RoomError carrying the reason when it says no. */
export async function callRoomApi(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await fetch(ROOM_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw Object.assign(new Error('The room service could not be reached.'), { reason: 'offline' }) as RoomError
  }
  let data: Record<string, unknown> = {}
  try {
    data = (await response.json()) as Record<string, unknown>
  } catch {
    // A reply that is not JSON means the function is missing or broken.
  }
  if (!response.ok || data.ok !== true) {
    const reason = typeof data.error === 'string' ? data.error : `http-${response.status}`
    throw Object.assign(new Error(`Room service: ${reason}`), { reason }) as RoomError
  }
  return data
}

/** Wait until the browser has finished listing the ways this device can be reached. */
function gathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener('icegatheringstatechange', check)
      window.clearTimeout(timer)
      resolve()
    }
    const check = () => {
      if (pc.iceGatheringState === 'complete') done()
    }
    const timer = window.setTimeout(done, GATHER_MS)
    pc.addEventListener('icegatheringstatechange', check)
  })
}

/** An open two-way message line to the other device. */
export interface Link {
  send(message: unknown): void
  close(): void
  readonly open: boolean
  /** True when messages travel through the site's relay (relay.ts) instead of straight to the other device. */
  readonly relayed: boolean
}

/** Which way a direct link ended up going: device to device, or through a relay server. */
export type DirectRoute = 'direct' | 'turn'

/**
 * Ask the browser which path the open link is using. "turn" means the data is
 * passing through the Cloudflare relay; shown on the phone so the relay can
 * be seen to work.
 */
async function routeOf(pc: RTCPeerConnection): Promise<DirectRoute> {
  try {
    const stats = await pc.getStats()
    const all: Record<string, unknown>[] = []
    stats.forEach((report: Record<string, unknown>) => all.push(report))
    const byId = new Map(all.map((report) => [report.id as string, report]))
    const transport = all.find((r) => r.type === 'transport' && typeof r.selectedCandidatePairId === 'string')
    // Browsers mark the path in use in slightly different ways.
    const pair =
      (transport && byId.get(transport.selectedCandidatePairId as string)) ??
      all.find((r) => r.type === 'candidate-pair' && (r.selected === true || (r.nominated === true && r.state === 'succeeded')))
    if (!pair) return 'direct'
    const ends = [byId.get(pair.localCandidateId as string), byId.get(pair.remoteCandidateId as string)]
    return ends.some((end) => end?.candidateType === 'relay') ? 'turn' : 'direct'
  } catch {
    return 'direct'
  }
}

export interface LinkEvents {
  /** The line is ready to carry messages. */
  onOpen: (link: Link) => void
  onMessage: (text: string, link: Link) => void
  /** The line is gone for good (closed, or the connection failed). */
  onClose: (link: Link) => void
}

function wire(pc: RTCPeerConnection, channel: RTCDataChannel, events: LinkEvents): Link {
  let closed = false
  const link: Link = {
    send(message) {
      if (channel.readyState === 'open') channel.send(JSON.stringify(message))
    },
    close() {
      if (closed) return
      closed = true
      try {
        channel.close()
        pc.close()
      } catch {
        // already gone
      }
      events.onClose(link)
    },
    get open() {
      return !closed && channel.readyState === 'open'
    },
    relayed: false,
  }

  if (channel.readyState === 'open') events.onOpen(link)
  else channel.addEventListener('open', () => events.onOpen(link))
  channel.addEventListener('message', (e) => {
    if (typeof e.data === 'string') events.onMessage(e.data, link)
  })
  channel.addEventListener('close', () => link.close())
  pc.addEventListener('connectionstatechange', () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') link.close()
  })
  return link
}

/** Phone side: prepare a link, and the offer to post to the mailbox. */
export async function startGuestLink(
  events: LinkEvents,
  relayServers: readonly IceServer[] = [],
): Promise<{ link: Link; offer: string; accept: (answer: string) => Promise<void>; route: () => Promise<DirectRoute> }> {
  const pc = new RTCPeerConnection(linkSettings(relayServers))
  const link = wire(pc, pc.createDataChannel('gone-phishin'), events)
  try {
    await pc.setLocalDescription(await pc.createOffer())
    await gathered(pc)
  } catch (error) {
    link.close() // don't leave a half-made connection behind
    throw error
  }
  return {
    link,
    offer: pc.localDescription?.sdp ?? '',
    accept: (answer) => pc.setRemoteDescription({ type: 'answer', sdp: answer }),
    route: () => routeOf(pc),
  }
}

/**
 * host screen side: take a phone's offer and produce the answer to leave in the
 * mailbox. The link itself turns up later through `events.onOpen`.
 *
 * `abandon` gives up on a phone that never completes the connection: the
 * caller must call it once it has waited long enough. It does nothing to a
 * line that has opened. A browser only allows a few hundred connections per
 * page, so every one that is not going anywhere has to be closed, including
 * the one made for an offer that turns out to be garbled.
 */
export async function acceptGuestOffer(
  offer: string,
  events: LinkEvents,
  relayServers: readonly IceServer[] = [],
): Promise<{ answer: string; abandon: () => void }> {
  const pc = new RTCPeerConnection(linkSettings(relayServers))
  let link: Link | null = null
  let opened = false
  pc.addEventListener('datachannel', (e) => {
    link = wire(pc, e.channel, {
      ...events,
      onOpen: (open) => {
        opened = true
        events.onOpen(open)
      },
    })
  })
  try {
    await pc.setRemoteDescription({ type: 'offer', sdp: offer })
    await pc.setLocalDescription(await pc.createAnswer())
    await gathered(pc)
  } catch (error) {
    pc.close()
    throw error
  }
  return {
    answer: pc.localDescription?.sdp ?? '',
    abandon: () => {
      if (opened) return
      // Closing the half-made line also closes the connection under it.
      if (link) link.close()
      else pc.close()
    },
  }
}

/** A random id made of letters and digits, from the browser's secure generator. */
export function randomId(length = 20): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
}
