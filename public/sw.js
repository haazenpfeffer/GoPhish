/*
 * Gone Phishin' service worker: makes the site load with no connection after
 * a first visit, and lets it be installed as an app. (The same worker as
 * GuessHue's and Non-Standard Units', with one change, rule 2.)
 *
 * A service worker is a small script the browser keeps for a site. It sits
 * between the pages and the network and can answer requests from a private
 * store (a "cache") instead. This one follows these rules:
 *
 *   1. The page itself (index.html) is always fetched fresh when there is a
 *      connection, so everyone runs the latest version. The stored copy is
 *      used only when the network can't be reached (or takes far too long).
 *   2. Everything a screen needs (scripts, styles, the font) is stored up
 *      front, so a device can open it offline after visiting once. Each
 *      device stores only the screen it uses: a phone stores the phone's
 *      files and never the host screen's, which hold the questions and
 *      answers. Those files have a fingerprint in their name and never
 *      change, so the stored copy is always safe to use.
 *   3. The stored page and the stored files always belong to the same version
 *      of the site. Only the check-up below (sync) replaces the stored page,
 *      and only once that version's files are stored too; files of older
 *      versions are dropped only once nothing stored needs them.
 *   4. The few files without a fingerprint (icons, the app manifest) keep
 *      their names when they change, so they come from the network first,
 *      with the stored copy only for when there is no connection.
 *   5. Storing is a bonus, never a condition: if the device is out of space,
 *      everything still works online, straight from the network.
 *   6. Requests to the room service (/.netlify/...) are never touched. Phones
 *      joining a game always need the real network: only the game's own
 *      files work offline.
 *
 * This file is plain JavaScript on purpose: the browser loads it directly.
 * If its caching rules ever change, raise the number in CACHE so every device
 * starts from a clean store.
 */

const CACHE = 'gone-phishin-v1'
/** The stored copy of the page. Every address on this site serves the same page, so one copy covers them all. */
const SHELL = '/'
/** Files outside the build that the app also needs offline. */
const EXTRAS = [
  '/favicon.svg',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
]
/** How long to wait for the page from the network before falling back to the stored copy. */
const PAGE_TIMEOUT_MS = 5000
/**
 * Look a file up by its address alone. Servers may add a "Vary" header that
 * makes a stored copy count only for requests sent in exactly the same way;
 * the page and this worker ask in slightly different ways, so that is ignored.
 */
const BY_ADDRESS = { ignoreVary: true }

/**
 * Each screen's own code, by its name in the build's file list. Keep in step
 * with src/App.tsx, which loads them, and scripts/check-phone-bundle.ts.
 */
const SCREENS = {
  host: 'src/components/host/HostApp.tsx',
  play: 'src/components/play/PlayApp.tsx',
  remote: 'src/components/remote/RemoteApp.tsx',
}

/**
 * The files of the current build, read from the list the build writes
 * (asset-manifest.json): `all` of them, and `wanted`, the ones this device
 * stores up front. That is the start files every page needs (the main script,
 * its styles and the font), plus the given screen's own (null: no screen yet).
 */
async function buildFiles(screen) {
  const response = await fetch('/asset-manifest.json', { cache: 'no-store' })
  if (!response.ok) throw new Error('no asset list')
  const manifest = await response.json()
  const all = new Set()
  for (const entry of Object.values(manifest)) {
    if (entry.file) all.add('/' + entry.file)
    for (const file of entry.css || []) all.add('/' + file)
    for (const file of entry.assets || []) all.add('/' + file)
  }
  // Follow the files each one needs before it can run.
  const wanted = new Set()
  const seen = new Set()
  const start = Object.keys(manifest).filter((key) => manifest[key].isEntry)
  const queue = SCREENS[screen] ? [...start, SCREENS[screen]] : start
  while (queue.length > 0) {
    const key = queue.pop()
    const entry = manifest[key]
    if (seen.has(key) || !entry) continue
    seen.add(key)
    if (entry.file) wanted.add('/' + entry.file)
    for (const file of entry.css || []) wanted.add('/' + file)
    for (const file of entry.assets || []) wanted.add('/' + file)
    queue.push(...(entry.imports || []))
  }
  return { all: [...all], wanted: [...wanted] }
}

/** Whether a response is a web page (the site answers unknown addresses with its page). */
function isHtml(response) {
  return (response.headers.get('content-type') || '').includes('text/html')
}

/**
 * Whether a response is a whole, ordinary file from this site that can be stored:
 * not an error, not part of a file (sound and video players ask for pieces), not
 * the page standing in for a missing file.
 */
function isWholeFile(response) {
  return response.status === 200 && response.type === 'basic' && !isHtml(response)
}

/** Whether a response is the site's page itself, fit to be stored and shown in place of any address. */
function isWholePage(response) {
  return response.status === 200 && response.type === 'basic' && !response.redirected && isHtml(response)
}

/** The build files a page starts with (its script and style), read from its HTML. */
function pageFiles(html) {
  return [...html.matchAll(/\b(?:src|href)=["']?(\/assets\/[^"'\s>]+)/g)].map((match) => match[1])
}

/** The page's main script. Its name changes with every version, so it says which version a page is. */
function mainScript(html) {
  const match = /<script\b[^>]*\bsrc=["']?(\/assets\/[^"'\s>]+)/.exec(html)
  return match ? match[1] : null
}

/** Whether a page belongs to the build whose files are `files`. */
function belongsTo(html, files) {
  const own = pageFiles(html)
  return own.length > 0 && own.every((file) => files.includes(file))
}

/** The store, or null if the browser won't open it (some private windows, a broken profile). */
async function openStore() {
  try {
    return await caches.open(CACHE)
  } catch {
    return null
  }
}

/** The stored copy of a file, if there is one. */
async function lookUp(cache, key) {
  if (!cache) return undefined
  try {
    return await cache.match(key, BY_ADDRESS)
  } catch {
    return undefined
  }
}

/** Store a copy. Fails quietly (a full device, say): the answer from the network is used either way. */
async function keep(cache, key, response) {
  if (!cache) return false
  try {
    await cache.put(key, response)
    return true
  } catch {
    return false
  }
}

/** Fetch one file and store it. Says whether that worked. */
async function store(cache, url) {
  try {
    const response = await fetch(url, { cache: 'no-cache' })
    return isWholeFile(response) && (await keep(cache, url, response))
  } catch {
    return false // offline or a hiccup: it will be picked up on a later visit
  }
}

/**
 * Bring the store in line with the current build. Runs when the worker is
 * first installed and again each time a page opens (the page asks for it,
 * naming its screen: "host", "play" or "remote"). Returns the main script of the stored
 * page once that page is the current version (so an open page can tell
 * whether it is out of date), or null.
 */
async function sync(screen) {
  const cache = await openStore()
  if (!cache) return null
  const { all, wanted } = await buildFiles(screen)

  // 1. The build's files. They never change, so only the missing ones are fetched.
  const missing = []
  for (const url of wanted) if (!(await lookUp(cache, url))) missing.push(url)
  const complete = (await Promise.all(missing.map((url) => store(cache, url)))).every(Boolean)

  // 2. The files without a fingerprint: checked for a newer copy every time.
  await Promise.all(EXTRAS.map((url) => store(cache, url)))

  // 3. The page. A fresh copy replaces the stored one only if it belongs to this
  //    same build, and only once all of this build's files are stored, so an
  //    offline visit never gets a page whose files are missing.
  const stored = await lookUp(cache, SHELL)
  let storedHtml = stored ? await stored.text() : ''
  try {
    const response = await fetch(SHELL, { cache: 'no-cache' })
    if (isWholePage(response)) {
      const html = await response.clone().text()
      const replace = complete || !stored || belongsTo(storedHtml, wanted)
      if (belongsTo(html, wanted) && replace && (await keep(cache, SHELL, response))) storedHtml = html
    }
  } catch {
    // Offline: the stored page stays as it is.
  }

  // 4. Drop files of older versions, but only once the stored page is this
  //    version's: until then it still needs its own files. (Files of this
  //    version stay, even another screen's: one device can be both.)
  if (!belongsTo(storedHtml, wanted)) return null
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname
    if (path.startsWith('/assets/') && !all.includes(path)) await cache.delete(request)
  }
  return mainScript(storedHtml)
}

/** One check-up at a time: two open tabs asking at once would otherwise trip over each other. */
let syncing = Promise.resolve()
function queueSync(screen) {
  const run = syncing.then(() => sync(screen))
  syncing = run.catch(() => {})
  return run
}

self.addEventListener('install', (event) => {
  event.waitUntil(queueSync().catch(() => {}))
  // Take over straight away instead of waiting for every open tab to close.
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('gone-phishin-') && name !== CACHE) await caches.delete(name)
      }
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  // The page's check-up request: { type: 'sync', screen: 'host', 'play' or 'remote' }.
  const data = event.data
  if (!data || data.type !== 'sync') return
  event.waitUntil(
    queueSync(data.screen)
      .then((version) => {
        // Tell the page which version is now stored; it reloads itself if it is older (src/utils/offline.ts).
        if (version && event.source) event.source.postMessage({ type: 'synced', version })
      })
      .catch(() => {}),
  )
})

/** The page: fresh from the network when possible, the stored copy otherwise. */
async function page(request) {
  const fromNetwork = fetch(request)
  let timer
  const first = await Promise.race([
    fromNetwork.then(
      (response) => ({ response }),
      () => ({ failed: true }),
    ),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve({ slow: true }), PAGE_TIMEOUT_MS)
    }),
  ])
  clearTimeout(timer)
  if (first.response) return first.response

  // No connection, or the network is taking far too long: the stored copy.
  const stored = await lookUp(await openStore(), SHELL)
  if (stored) return stored
  // Nothing stored yet, so the network is the only hope: keep waiting for it.
  return fromNetwork
}

/**
 * A script, style or image. Fingerprinted build files (under /assets/): the
 * stored copy if there is one, otherwise the network. Anything else: the
 * network first, the stored copy when offline. Either way a good answer from
 * the network is kept for next time.
 */
async function file(event) {
  const request = event.request
  const fingerprinted = new URL(request.url).pathname.startsWith('/assets/')
  const cache = await openStore()
  if (fingerprinted) {
    const stored = await lookUp(cache, request)
    if (stored) return stored
  }
  try {
    const response = await fetch(request)
    if (isWholeFile(response)) event.waitUntil(keep(cache, request, response.clone()))
    return response
  } catch (error) {
    const stored = fingerprinted ? undefined : await lookUp(cache, request)
    if (stored) return stored
    throw error
  }
}

/** Whether an address names a file (an icon, the manifest) rather than the game's page. */
function isFileAddress(pathname) {
  const name = pathname.slice(pathname.lastIndexOf('/') + 1)
  return name.includes('.') && !name.endsWith('.html')
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)

  // Only plain page and file requests to this site. Everything else goes straight to the network.
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/.netlify/') || url.pathname === '/sw.js' || url.pathname === '/asset-manifest.json') return
  // A request for part of a file (sound and video players make these) can't be stored or answered from the store.
  if (request.headers.has('range')) return

  // Opening an icon or the manifest in a tab is a file request, not the game's page.
  const isPage = request.mode === 'navigate' && !isFileAddress(url.pathname)
  event.respondWith(isPage ? page(request) : file(event))
})
