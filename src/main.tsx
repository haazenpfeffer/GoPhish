import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
// The display font for headings and big numbers, bundled with the site so it works offline too.
import '@fontsource-variable/bricolage-grotesque'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
