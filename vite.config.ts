import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'
import { handleRoomRequest, memoryStore } from './src/net/roomApi.ts'

/** The few parts of Node's request and response objects the stand-in below uses. */
interface IncomingRequest {
  on(event: 'data', listener: (chunk: Uint8Array) => void): void
  on(event: 'end', listener: () => void): void
}
interface OutgoingResponse {
  statusCode: number
  setHeader(name: string, value: string): void
  end(body: string): void
}

/**
 * On Netlify, phones find the host screen through a small function at
 * /.netlify/functions/room. This stands in for it on your own computer
 * (`npm run dev` and `npm run preview`), keeping everything in memory, so
 * phone play can be tried without deploying. (Same as GuessHue's.)
 */
function localRoomApi(): Plugin {
  const store = memoryStore()
  const handle = (req: IncomingRequest, res: OutgoingResponse) => {
    const decoder = new TextDecoder()
    let text = ''
    req.on('data', (chunk) => {
      text += decoder.decode(chunk, { stream: true })
    })
    req.on('end', () => {
      void (async () => {
        let reply = { status: 400, body: { error: 'bad-json' } as Record<string, unknown> }
        try {
          reply = await handleRoomRequest(JSON.parse(text + decoder.decode()), store, Date.now())
        } catch {
          // keep the bad-json reply
        }
        res.statusCode = reply.status
        res.setHeader('content-type', 'application/json')
        res.setHeader('cache-control', 'no-store')
        res.end(JSON.stringify(reply.body))
      })()
    })
  }
  // Vite's own type for a request handler needs Node's type definitions;
  // `handle` uses only the few members declared above.
  const middleware = handle as never
  return {
    name: 'gone-phishin-local-room-api',
    configureServer: (server) => void server.middlewares.use('/.netlify/functions/room', middleware),
    configurePreviewServer: (server) => void server.middlewares.use('/.netlify/functions/room', middleware),
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localRoomApi()],
  server: {
    // Listen on the local network too, so a phone on the same Wi-Fi can join while you test.
    host: true,
  },
  preview: {
    host: true,
  },
  build: {
    // Write a list of every built file. The phone check (scripts/check-phone-bundle.ts)
    // follows it to find every file a phone downloads.
    manifest: 'asset-manifest.json',
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
})
