import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
// The display font for headings and big numbers, bundled with the site so it works offline too.
import '@fontsource-variable/bricolage-grotesque'
import './index.css'
import { isPlayPath } from './utils/joinAddress.ts'
import { listenForSoundUnlock, setMuted, setVolume } from './utils/sound.ts'
import { loadSettings } from './utils/storage.ts'
import { countVisit } from './utils/support.ts'

// This device's sound setting applies before anything plays. Sound starts with the first tap or key press.
// A phone keeps its own, off to start with: only the host screen plays sound unless a player switches theirs on.
const settings = loadSettings()
setMuted(isPlayPath(window.location.pathname) ? settings.phoneMuted : settings.muted)
setVolume(settings.volume)
listenForSoundUnlock()
// One more visit in this browser, for the donation reminder (src/utils/support.ts). Counted here only.
countVisit()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
