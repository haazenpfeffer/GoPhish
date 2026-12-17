/**
 * Tests for the service worker (public/sw.js), the script that lets the site
 * work offline. It runs here in a pretend browser: a fake network that serves
 * one version of the site at a time, a fake store, and requests sent to it the
 * way a page would. (The same tests as Non-Standard Units', plus the ones
 * for storing each screen's files on its own device.)
 */
import { describe, expect, it } from 'vitest'
import SOURCE from '../../public/sw.js?raw'

const ORIGIN = 'https://gonephishin.netlify.app'
// The real wait for a slow page is 5 s; here it is shortened so the tests run quickly.
const SW = SOURCE.replace('PAGE_TIMEOUT_MS = 5000', 'PAGE_TIMEOUT_MS = 40')
const CACHE = /const CACHE = '([^']+)'/.exec(SOURCE)?.[1] ?? ''
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type Files = Record<string, [type: string, body: string]>

/** The files one version ("A", "B"...) of the built site would have. */
function build(version: string, extraHead = ''): Files {
  const html = `<!doctype html><html><head>${extraHead}
<script type="module" crossorigin src="/assets/index-${version}.js"></script>
<link rel="stylesheet" crossorigin href="/assets/index-${version}.css"></head><body><div id="root"></div></body></html>`
  // Laid out like the real build's list: the start files, each screen's own, and a piece both screens share.
  const manifest = {
    'index.html': {
      file: `assets/index-${version}.js`,
      isEntry: true,
      css: [`assets/index-${version}.css`],
      assets: [`assets/font-${version}.woff2`],
      dynamicImports: ['src/components/host/HostApp.tsx', 'src/components/play/PlayApp.tsx'],
    },
    _shared: { file: `assets/Verdict-${version}.js`, imports: ['index.html'] },
    'src/components/host/HostApp.tsx': { file: `assets/HostApp-${version}.js`, isDynamicEntry: true, imports: ['_shared', 'index.html'] },
    'src/components/play/PlayApp.tsx': {
      file: `assets/PlayApp-${version}.js`,
      isDynamicEntry: true,
      imports: ['index.html', '_shared'],
      css: [`assets/PlayApp-${version}.css`],
    },
  }
  const files: Files = {
    '/': ['text/html', html],
    '/index.html': ['text/html', html],
    '/asset-manifest.json': ['application/json', JSON.stringify(manifest)],
  }
  for (const name of [`index-${version}.js`, `HostApp-${version}.js`, `PlayApp-${version}.js`, `Verdict-${version}.js`]) files[`/assets/${name}`] = ['text/javascript', `/*${name}*/`]
  for (const name of [`index-${version}.css`, `PlayApp-${version}.css`]) files[`/assets/${name}`] = ['text/css', `/*${name}*/`]
  files[`/assets/font-${version}.woff2`] = ['font/woff2', `font${version}`]
  return files
}

type Screen = 'host' | 'play'
/** The files every page starts with. */
const startFiles = (version: string) => [`/assets/index-${version}.js`, `/assets/index-${version}.css`, `/assets/font-${version}.woff2`]
/** The files a screen needs: the start files, the shared piece and its own. */
const screenFiles = (version: string, screen: Screen) => [
  ...startFiles(version),
  `/assets/Verdict-${version}.js`,
  ...(screen === 'host' ? [`/assets/HostApp-${version}.js`] : [`/assets/PlayApp-${version}.js`, `/assets/PlayApp-${version}.css`]),
]

interface Entry {
  body: string
  status: number
  headers: [string, string][]
}

type Handler = (event: Record<string, unknown>) => void
type FakeRequest = { url: string; method: string; mode: string; headers: Headers }

const keyOf = (request: string | { url: string }) => new URL(typeof request === 'string' ? request : request.url, ORIGIN).href

/** A pretend browser with the service worker installed in it. */
function makeWorld() {
  const world = {
    deployed: 'A',
    extraHead: '',
    extras: 'e1',
    offline: false,
    delay: {} as Record<string, number>,
    failPaths: new Set<string>(),
    /** How many more things fit in the store before it reports "full". */
    putLimit: Infinity,
    puts: 0,
    stores: new Map<string, FakeCache>(),
    messages: [] as unknown[],
    handlers: {} as Record<string, Handler>,
  }

  const respond = (body: string, type: string, status = 200) => {
    const response = new Response(body, { status, headers: { 'content-type': type } })
    Object.defineProperty(response, 'type', { value: 'basic' })
    return response
  }

  const fetch = async (input: string | FakeRequest, init: { headers?: HeadersInit } = {}) => {
    const path = new URL(keyOf(input)).pathname
    if (world.delay[path]) await sleep(world.delay[path])
    if (world.offline || world.failPaths.has(path)) throw new TypeError('Failed to fetch')
    const headers = typeof input === 'string' ? new Headers(init.headers) : input.headers
    if (headers.has('range')) return respond('xx', 'audio/wav', 206)
    const files: Files = {
      ...build(world.deployed, world.extraHead),
      '/favicon.svg': ['image/svg+xml', `<svg>${world.extras}</svg>`],
      '/manifest.webmanifest': ['application/manifest+json', JSON.stringify({ name: world.extras })],
      '/icons/icon-192.png': ['image/png', `png192${world.extras}`],
      '/icons/icon-512.png': ['image/png', `png512${world.extras}`],
      '/icons/icon-maskable-512.png': ['image/png', `mask${world.extras}`],
      '/icons/apple-touch-icon.png': ['image/png', `apple${world.extras}`],
      '/sounds/ding.wav': ['audio/wav', 'wav'],
    }
    const hit = files[path]
    if (hit) return respond(hit[1], hit[0])
    // The host's single-page fallback: an unknown address gets the page.
    return respond(files['/']![1], 'text/html')
  }

  class FakeCache {
    map = new Map<string, Entry>()
    async match(request: string | { url: string }) {
      const entry = this.map.get(keyOf(request))
      return entry ? new Response(entry.body, { status: entry.status, headers: entry.headers }) : undefined
    }
    async put(request: string | { url: string }, response: Response) {
      if (response.status === 206) throw new TypeError('Partial response unsupported')
      const body = await response.text()
      if (world.puts >= world.putLimit) throw new Error('QuotaExceededError')
      world.puts++
      this.map.set(keyOf(request), { body, status: response.status, headers: [...response.headers] })
    }
    async keys() {
      return [...this.map.keys()].map((url) => ({ url }))
    }
    async delete(request: string | { url: string }) {
      return this.map.delete(keyOf(request))
    }
  }

  const caches = {
    async open(name: string) {
      if (!world.stores.has(name)) world.stores.set(name, new FakeCache())
      return world.stores.get(name)!
    },
    async keys() {
      return [...world.stores.keys()]
    },
    async delete(name: string) {
      return world.stores.delete(name)
    },
  }

  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, handler: Handler) => {
      world.handlers[type] = handler
    },
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  }
  // Run the service worker's code with the pretend browser's objects in place of the real ones.
  new Function('self', 'caches', 'fetch', SW)(self, caches, fetch)

  const stored = async (path: string) => {
    const response = await world.stores.get(CACHE)?.match(path)
    return response ? response.text() : undefined
  }
  return { world, caches, stored }
}

type World = ReturnType<typeof makeWorld>

async function lifecycle({ world }: World, type: 'install' | 'activate') {
  const waits: Promise<unknown>[] = []
  world.handlers[type]!({ waitUntil: (p: Promise<unknown>) => waits.push(p) })
  await Promise.all(waits)
}

/** The page's check-up message, which refreshes the stored copy of the page and of its screen's files. */
async function sync({ world }: World, screen: Screen = 'host') {
  const waits: Promise<unknown>[] = []
  world.handlers.message!({
    data: { type: 'sync', screen },
    source: { postMessage: (m: unknown) => world.messages.push(JSON.parse(JSON.stringify(m))) },
    waitUntil: (p: Promise<unknown>) => waits.push(p),
  })
  await Promise.all(waits)
}

async function request({ world }: World, path: string, { mode = 'no-cors', headers = {} as Record<string, string> } = {}) {
  const waits: Promise<unknown>[] = []
  let answer: Promise<Response> | null = null
  const req: FakeRequest = { url: ORIGIN + path, method: 'GET', mode, headers: new Headers(headers) }
  world.handlers.fetch!({ request: req, respondWith: (p: Promise<Response>) => (answer = p), waitUntil: (p: Promise<unknown>) => waits.push(p) })
  if (!answer) return { intercepted: false as const }
  let response: Response
  try {
    response = await answer
  } catch (error) {
    return { intercepted: true as const, error }
  }
  await Promise.all(waits)
  return { intercepted: true as const, response, text: await response.text(), type: response.headers.get('content-type') }
}

/** Which version a stored or served page is, by the main script it loads. */
const versionOf = (html: string | undefined) => (html ? /src="(\/assets\/[^"]+)"/.exec(html)?.[1] : undefined)

/** A device that has opened one screen once: the worker installed, then the page's check-up. */
async function installed(screen: Screen = 'host') {
  const w = makeWorld()
  await lifecycle(w, 'install')
  await lifecycle(w, 'activate')
  await sync(w, screen)
  w.world.messages = []
  return w
}

describe('each device stores only the screen it uses', () => {
  it('stores only the start files until the page names its screen', async () => {
    const w = makeWorld()
    await lifecycle(w, 'install')
    for (const file of startFiles('A')) expect(await w.stored(file), file).toBeTruthy()
    expect(await w.stored('/assets/HostApp-A.js')).toBeUndefined()
    expect(await w.stored('/assets/PlayApp-A.js')).toBeUndefined()
    expect(versionOf(await w.stored('/'))).toBe('/assets/index-A.js')
  })

  it('a phone stores the phone’s files and never the host screen’s, which hold the questions', async () => {
    const w = await installed('play')
    for (const file of screenFiles('A', 'play')) expect(await w.stored(file), file).toBeTruthy()
    expect(await w.stored('/assets/HostApp-A.js')).toBeUndefined()
    // And it opens offline.
    w.world.offline = true
    expect(versionOf((await request(w, '/play/BCDF', { mode: 'navigate' })).text)).toBe('/assets/index-A.js')
    expect((await request(w, '/assets/PlayApp-A.js')).text).toBe('/*PlayApp-A.js*/')
  })

  it('a device used as both keeps both screens’ files: one screen’s check-up never drops the other’s', async () => {
    const w = await installed('host')
    await sync(w, 'play')
    for (const file of [...screenFiles('A', 'host'), ...screenFiles('A', 'play')]) expect(await w.stored(file), file).toBeTruthy()
    await sync(w, 'host')
    expect(await w.stored('/assets/PlayApp-A.js')).toBeTruthy()
  })

  it('after a new version, a phone drops the old files, the old host files included', async () => {
    const w = await installed('host')
    await sync(w, 'play')
    w.world.deployed = 'B'
    await sync(w, 'play')
    for (const file of screenFiles('B', 'play')) expect(await w.stored(file), file).toBeTruthy()
    expect(await w.stored('/assets/HostApp-B.js')).toBeUndefined()
    for (const file of Object.keys(build('A')).filter((path) => path.startsWith('/assets/'))) expect(await w.stored(file), file).toBeUndefined()
  })

  it('ignores messages that are not a check-up', async () => {
    const w = makeWorld()
    const waits: Promise<unknown>[] = []
    for (const data of ['sync', null, { type: 'other' }]) w.world.handlers.message!({ data, source: null, waitUntil: (p: Promise<unknown>) => waits.push(p) })
    expect(waits).toHaveLength(0)
  })
})

describe('the service worker', () => {
  it('has a store name to raise when its rules change', () => {
    expect(CACHE).toMatch(/^gone-phishin-v\d+$/)
  })

  it('stores the page, the host screen’s files and the icons, and the check-up reports the version', async () => {
    const w = await installed()
    for (const file of screenFiles('A', 'host')) expect(await w.stored(file), file).toBeTruthy()
    expect(versionOf(await w.stored('/'))).toBe('/assets/index-A.js')
    expect(await w.stored('/manifest.webmanifest')).toBeTruthy()
    await sync(w)
    expect(w.world.messages).toEqual([{ type: 'synced', version: '/assets/index-A.js' }])
  })

  it('still works online when the device has no space at all', async () => {
    const w = makeWorld()
    w.world.putLimit = 0
    await lifecycle(w, 'install')
    await lifecycle(w, 'activate')
    const page = await request(w, '/?join=ABCD', { mode: 'navigate' })
    expect(page.response?.status).toBe(200)
    expect(versionOf(page.text)).toBe('/assets/index-A.js')
    const script = await request(w, '/assets/PlayApp-A.js')
    expect(script.text).toBe('/*PlayApp-A.js*/')
    await sync(w)
    expect(w.world.messages).toEqual([]) // nothing stored, so no version to report
  })

  it('does not store the page without its files when space runs out halfway', async () => {
    const w = makeWorld()
    w.world.putLimit = 2
    await lifecycle(w, 'install')
    expect(await w.stored('/')).toBeUndefined()
    expect((await request(w, '/', { mode: 'navigate' })).response?.status).toBe(200)
  })

  it('keeps the stored page and its files one version after a slow visit following a deploy', async () => {
    const w = await installed()
    w.world.deployed = 'B'
    w.world.delay['/'] = 120 // slower than the (shortened) wait
    const slow = await request(w, '/', { mode: 'navigate' })
    expect(versionOf(slow.text)).toBe('/assets/index-A.js') // the stored copy, as the network took too long
    w.world.delay = {}
    await sync(w)
    expect(versionOf(await w.stored('/'))).toBe('/assets/index-B.js')
    for (const file of screenFiles('B', 'host')) expect(await w.stored(file), file).toBeTruthy()
    expect(await w.stored('/assets/index-A.js')).toBeUndefined() // the old version's files are gone
    expect(w.world.messages.at(-1)).toEqual({ type: 'synced', version: '/assets/index-B.js' })

    // Offline now: the page and every file it needs come from the store.
    w.world.offline = true
    expect(versionOf((await request(w, '/?join=BCDF', { mode: 'navigate' })).text)).toBe('/assets/index-B.js')
    expect((await request(w, '/assets/HostApp-B.js')).text).toBe('/*HostApp-B.js*/')
  })

  it('keeps the old page and its files when the check-up cannot fetch the new page', async () => {
    const w = await installed()
    w.world.deployed = 'B'
    w.world.failPaths.add('/')
    await sync(w)
    expect(versionOf(await w.stored('/'))).toBe('/assets/index-A.js')
    expect(await w.stored('/assets/HostApp-A.js')).toBeTruthy()
    expect(w.world.messages).toEqual([])
  })

  it('keeps the old complete version when the new one cannot be stored completely', async () => {
    const w = await installed()
    w.world.deployed = 'B'
    w.world.putLimit = w.world.puts + 2
    await sync(w)
    expect(versionOf(await w.stored('/'))).toBe('/assets/index-A.js')
    expect(await w.stored('/assets/HostApp-A.js')).toBeTruthy()
  })

  it('refreshes the stored page when only the page changed', async () => {
    const w = await installed()
    w.world.extraHead = '<meta property="og:title" content="Gone Phishin’">'
    await sync(w)
    expect(await w.stored('/')).toContain('og:title')
  })

  it('never replaces the stored page with an icon or the manifest opened in a tab', async () => {
    const w = await installed()
    expect((await request(w, '/icons/icon-512.png', { mode: 'navigate' })).type).toBe('image/png')
    expect((await request(w, '/manifest.webmanifest', { mode: 'navigate' })).type).toBe('application/manifest+json')
    await sync(w)
    w.world.offline = true
    const page = await request(w, '/?join=ABCD', { mode: 'navigate' })
    expect(page.type).toBe('text/html')
    expect(versionOf(page.text)).toBe('/assets/index-A.js')
    expect((await request(w, '/icons/icon-512.png', { mode: 'navigate' })).type).toBe('image/png')
  })

  it('leaves partial (range) requests for sound or video to the browser', async () => {
    const w = await installed()
    expect((await request(w, '/sounds/ding.wav', { headers: { range: 'bytes=0-' } })).intercepted).toBe(false)
    expect((await request(w, '/sounds/ding.wav')).response?.status).toBe(200)
    expect(await w.stored('/sounds/ding.wav')).toBe('wav') // a whole file fetched once is kept for offline
  })

  it('gets the manifest and icons from the network first, and refreshes their stored copies', async () => {
    const w = await installed()
    w.world.extras = 'e2'
    expect(JSON.parse((await request(w, '/manifest.webmanifest')).text ?? '{}').name).toBe('e2')
    w.world.extras = 'e3'
    await sync(w)
    expect(JSON.parse((await w.stored('/manifest.webmanifest')) ?? '{}').name).toBe('e3')
    w.world.offline = true
    expect(JSON.parse((await request(w, '/manifest.webmanifest')).text ?? '{}').name).toBe('e3')
    expect((await request(w, '/favicon.svg')).text).toBe('<svg>e3</svg>')
  })

  it('waits for a slow network when nothing is stored, rather than failing', async () => {
    const w = makeWorld()
    w.world.putLimit = 0
    await lifecycle(w, 'install')
    w.world.delay['/'] = 120
    expect((await request(w, '/', { mode: 'navigate' })).response?.status).toBe(200)
  })

  it('fails like any offline page when offline with nothing stored', async () => {
    const w = makeWorld()
    w.world.offline = true
    await lifecycle(w, 'install')
    expect((await request(w, '/', { mode: 'navigate' })).error).toBeTruthy()
  })

  it('never touches the room service, itself, the file list or other sites', async () => {
    const w = await installed()
    w.world.offline = true
    expect((await request(w, '/index.html', { mode: 'navigate' })).type).toBe('text/html')
    for (const path of ['/.netlify/functions/room', '/sw.js', '/asset-manifest.json']) {
      expect((await request(w, path)).intercepted, path).toBe(false)
    }
    let answered = false
    w.world.handlers.fetch!({
      request: { url: 'https://example.com/x.js', method: 'GET', mode: 'cors', headers: new Headers() },
      respondWith: () => (answered = true),
      waitUntil: () => {},
    })
    expect(answered).toBe(false)
  })

  it('never stores the page under the name of a missing build file', async () => {
    const w = await installed()
    expect((await request(w, '/assets/gone-Z.js')).type).toBe('text/html')
    expect(await w.stored('/assets/gone-Z.js')).toBeUndefined()
  })

  it('runs two check-ups one after the other', async () => {
    const w = await installed()
    w.world.deployed = 'B'
    w.world.delay['/asset-manifest.json'] = 30
    await Promise.all([sync(w), sync(w)])
    expect(versionOf(await w.stored('/'))).toBe('/assets/index-B.js')
    expect(w.world.messages).toHaveLength(2)
  })

  it('clears out older Gone Phishin’ stores, and only those, when it takes over', async () => {
    const w = makeWorld()
    await w.caches.open('gone-phishin-v0')
    await w.caches.open('other-site')
    await lifecycle(w, 'install')
    await lifecycle(w, 'activate')
    expect(await w.caches.keys()).toEqual(['other-site', CACHE])
  })
})
