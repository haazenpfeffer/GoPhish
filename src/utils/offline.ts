/**
 * Offline support and "install as an app".
 *
 * The heavy lifting is done by the service worker in public/sw.js (the same
 * one GuessHue and Non-Standard Units use). This file switches it on and asks
 * it, on every visit, to store this screen's files for next time. Only the
 * game's own files work offline: players joining still need the network.
 */

/** Remembers (for this tab only) which version this tab last reloaded to, so it never reloads in a loop. */
const RELOADED_FOR_KEY = 'gone-phishin:reloaded-for-version'
/** A page older than this (in milliseconds) is never reloaded by itself: a game may well be under way. */
const RELOAD_WINDOW_MS = 60_000

/** Whether anyone has pressed a key, clicked or touched the screen since the page opened. */
let used = false

/**
 * Tell the page it is in use when nobody touched it directly, for example a
 * host screen that phones have joined. Stops the quiet reload of an
 * out-of-date page.
 */
export function markPageInUse(): void {
  used = true
}

/**
 * Switch the service worker on for `screen` ("host", "play" or "remote"). Only in the
 * built site: while developing, stored copies of files would get in the way
 * of seeing changes.
 */
export function registerOfflineSupport(screen: 'host' | 'play' | 'remote'): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const markUsed = () => {
    used = true
  }
  window.addEventListener('keydown', markUsed, { capture: true, once: true })
  window.addEventListener('pointerdown', markUsed, { capture: true, once: true })
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as { type?: unknown; version?: unknown } | null
    if (data?.type === 'synced' && typeof data.version === 'string') reloadIfOutdated(data.version)
  })
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then(() => navigator.serviceWorker.ready)
      // Ask it to check its store against the current version on every visit, for this screen.
      .then((registration) => registration.active?.postMessage({ type: 'sync', screen }))
      .catch(() => {
        // Private windows and some browsers refuse service workers; the site still works online.
      })
  })
}

/**
 * The service worker has just stored the newest version of the site. If this
 * page is an older one (it was opened from the stored copy because the
 * network was too slow, or the site changed while it loaded), switch to the
 * new one, so the host screen and the phones all run the same version. Only
 * while that is harmless: the page opened under a minute ago, nobody has used
 * it yet, and it has not already reloaded for this version.
 */
function reloadIfOutdated(latest: string): void {
  // The page's main script: its name changes with every version (public/sw.js reads it the same way).
  const mine = document.querySelector('script[src^="/assets/"]')?.getAttribute('src')
  if (!mine || mine === latest || used || performance.now() > RELOAD_WINDOW_MS) return
  try {
    if (sessionStorage.getItem(RELOADED_FOR_KEY) === latest) return
    sessionStorage.setItem(RELOADED_FOR_KEY, latest)
  } catch {
    return // without a way to remember, a reload could repeat; stay on this version for this visit
  }
  window.location.reload()
}
