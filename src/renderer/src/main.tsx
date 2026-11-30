import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { startLanguage } from './i18n/store'
import { startAppearance } from './theme'
import './styles.css'

// "native" inside the Electron window (its sidebar shows the window's vibrancy material), "web" in a browser tab (the local web
// access of Settings), where the sidebar is opaque. Set before the first render so the first paint is already right.
document.documentElement.dataset.chrome = window.ppd ? 'native' : 'web'
// The theme, animated background and interface language the owner chose, applied before the first render; see theme.ts and i18n/store.ts.
startAppearance()
startLanguage()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
