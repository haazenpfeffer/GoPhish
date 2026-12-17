import { lazy, Suspense, type ComponentType } from 'react'
import { Button } from './components/ui/Button.tsx'
import { isPlayPath, isRemotePath } from './utils/joinAddress.ts'
import { registerOfflineSupport } from './utils/offline.ts'

type Screen = 'host' | 'play' | 'remote'

/**
 * /play and /play/ABCD -> a phone joining a game. /remote/ABCD -> the
 * instructor's phone as the host remote. Anything else (/, /host) -> the host screen.
 */
const SCREEN: Screen = isPlayPath(window.location.pathname) ? 'play' : isRemotePath(window.location.pathname) ? 'remote' : 'host'

// The host screen is laid out like a slide that grows with the window (see "html.host" in index.css).
if (SCREEN === 'host') document.documentElement.classList.add('host')
document.title = SCREEN === 'play' ? 'Gone Phishin’ · Join' : SCREEN === 'remote' ? 'Gone Phishin’ · Host remote' : 'Gone Phishin’'
// After a first visit, this screen's files are stored so it opens without a connection (public/sw.js).
registerOfflineSupport(SCREEN)

/** Remembers (for this tab only) when a failed download last made the page reload, so it never reloads in a loop. */
const RETRIED_AT_KEY = 'gone-phishin:reloaded-after-failed-download'

/**
 * A failed download gets one automatic second try: reloading the page. Says
 * whether the page is reloading. Not when there is no connection at all, and
 * not again within a minute of the last try.
 */
function retryByReloading(): boolean {
  if (!navigator.onLine) return false
  try {
    if (Date.now() - Number(sessionStorage.getItem(RETRIED_AT_KEY) || 0) < 60_000) return false
    sessionStorage.setItem(RETRIED_AT_KEY, String(Date.now()))
  } catch {
    return false // without a way to remember, a reload could repeat
  }
  window.location.reload()
  return true
}

/** Shown instead of an empty page when part of the game could not be downloaded. */
function LoadFailed() {
  return (
    <main className="flex h-full items-center justify-center bg-matte p-6 text-ink">
      <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-line bg-panel p-6 text-center">
        <h1 className="text-2xl font-black">Couldn’t load Gone Phishin’</h1>
        <p className="text-dim">Part of the game didn’t download. Check this device’s internet connection, then try again.</p>
        <Button variant="primary" size="lg" className="mt-3" autoFocus onClick={() => window.location.reload()}>
          Try again
        </Button>
      </div>
    </main>
  )
}

/**
 * Load one screen's code. If the download fails, reload once to try again,
 * and otherwise show LoadFailed instead of leaving the page blank.
 */
function screen(load: () => Promise<{ default: ComponentType }>) {
  return lazy(() => load().catch(() => (retryByReloading() ? new Promise<never>(() => {}) : { default: LoadFailed })))
}

// The host screen, the phone screen and the host remote are separate downloads.
// The phone's and the remote's have no questions or answers in them at all: they only
// ever show what the host screen sends (scripts/check-phone-bundle.ts checks this after every build).
const HostApp = screen(() => import('./components/host/HostApp.tsx'))
const PlayApp = screen(() => import('./components/play/PlayApp.tsx'))
const RemoteApp = screen(() => import('./components/remote/RemoteApp.tsx'))

export default function App() {
  return (
    <Suspense fallback={<div className="ocean h-full" />}>
      {SCREEN === 'play' ? <PlayApp /> : SCREEN === 'remote' ? <RemoteApp /> : <HostApp />}
    </Suspense>
  )
}
