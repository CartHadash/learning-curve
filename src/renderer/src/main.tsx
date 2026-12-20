import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/400-italic.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource-variable/unbounded/wght.css'
import '@fontsource-variable/golos-text/wght.css'
// A serif the learner can pick for titles or text. Each font loads per script, on first use.
import '@fontsource-variable/literata/opsz.css'
import '@fontsource-variable/literata/opsz-italic.css'
import 'katex/dist/katex.min.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/lesson.css'
import './styles/dictation.css'

import { StrictMode } from 'react'
import { MotionConfig } from 'motion/react'
import { createRoot } from 'react-dom/client'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { isLanguage, makeI18n, type Language } from '../../shared/i18n'
import { markDocumentLanguage } from './app/language'
import { applyLook, applySolid, followLook } from './look/apply'
import { readLookChoice } from '../../shared/look'
import App from './App'
import { playOpening } from './app/opening'
import { loadDictationPrefs } from './dictation/prefs'
import { guardDrops } from './app/drop-guard'
import { startSounds } from './sound/useSound'

// A file dropped outside a drop zone does nothing (never opens in the window).
guardDrops(window)

/** The language is known before the first render, so a Russian app never flashes English. */
async function start(): Promise<void> {
  // Where the dictation dot lives: asked once here, so no box has to ask.
  loadDictationPrefs()
  // The language and the look are both known before the first render, so a Russian app never
  // flashes English and a chosen gradient never flashes the first-open one.
  const [asked, appearance] = await Promise.all([
    window.lc.invoke('settings:language', undefined).catch(() => 'en'),
    window.lc.invoke('appearance:get', undefined).catch(() => null)
  ])
  const lng: Language = isLanguage(asked) ? asked : 'en'
  const i18n = makeI18n(lng)
  i18n.use(initReactI18next)
  initReactI18next.init(i18n)
  markDocumentLanguage(lng)
  applyLook(readLookChoice(appearance?.look))
  applySolid(!!appearance?.solid)
  followLook()
  startSounds(appearance)
  playOpening()
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        {/* Motion follows macOS Reduce Motion (start screen design 2026-12-04, goal 11). */}
        <MotionConfig reducedMotion="user">
          <App />
        </MotionConfig>
      </I18nextProvider>
    </StrictMode>
  )
}

void start()
