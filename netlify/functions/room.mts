/**
 * Netlify Function: the mailbox phones and the TV use to find each other.
 *
 * It runs only when called (there is no server kept running) and is used for
 * a few seconds while a phone joins. It also hands out short-lived Cloudflare
 * TURN passes, and as a last resort passes game messages along for phones
 * that cannot link to the host screen any other way. All the logic lives in src/net/roomApi.ts;
 * this file only connects it to Netlify Blobs, the small key/value storage
 * that comes with every Netlify site, and to the optional Cloudflare relay
 * (src/net/turn.ts).
 *
 * Address: /.netlify/functions/room   (POST with a JSON body)
 */
import { getStore } from '@netlify/blobs'
import { blobsKV } from '../../src/net/blobsKV.ts'
import { handleRoomRequest } from '../../src/net/roomApi.ts'
import { handOutTurnPass, readDailyLimit } from '../../src/net/turn.ts'

const MAX_BODY_BYTES = 600_000

/**
 * Netlify makes the site's environment variables available through this
 * global. It is missing when the function is run outside Netlify (tests).
 */
declare const Netlify: { env: { get(name: string): string | undefined } } | undefined
const setting = (name: string) => (typeof Netlify !== 'undefined' ? Netlify.env.get(name) : undefined)

export default async (request: Request): Promise<Response> => {
  const headers = { 'cache-control': 'no-store' }
  if (request.method !== 'POST') return Response.json({ error: 'post-only' }, { status: 405, headers })

  let input: unknown
  try {
    const text = await request.text()
    if (text.length > MAX_BODY_BYTES) return Response.json({ error: 'too-big' }, { status: 413, headers })
    input = JSON.parse(text)
  } catch {
    return Response.json({ error: 'bad-json' }, { status: 400, headers })
  }

  // "strong" consistency: a value can be read back the instant after it is
  // written, which the join handshake relies on.
  const store = getStore({ name: 'gone-phishin-rooms', consistency: 'strong' })
  const kv = blobsKV(store)

  const reply = await handleRoomRequest(input, kv, Date.now(), {
    // Inert until both values are added in Netlify's settings, and never more than a set number of passes a day.
    turn: () =>
      handOutTurnPass({
        keyId: setting('CLOUDFLARE_TURN_KEY_ID'),
        apiToken: setting('CLOUDFLARE_TURN_API_TOKEN'),
        dailyLimit: readDailyLimit(setting('CLOUDFLARE_TURN_DAILY_PASSES')),
        kv,
        now: Date.now(),
      }),
  })
  return Response.json(reply.body, { status: reply.status, headers })
}
