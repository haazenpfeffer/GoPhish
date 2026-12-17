import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
// The display font for headings and big numbers, bundled with the site so it works offline too.
import '@fontsource-variable/bricolage-grotesque'
import './index.css'
import { listenForSoundUnlock, setMuted, setVolume } from './utils/sound.ts'
import { loadSettings } from './utils/storage.ts'

// This device's sound setting applies before anything plays. Sound starts with the first tap or key press.
const settings = loadSettings()
setMuted(settings.muted)
setVolume(settings.volume)
listenForSoundUnlock()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
