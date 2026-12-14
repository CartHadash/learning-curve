/** IPC channels for app data, dictation, search and language. Combined into IpcContract in ../ipc.ts. */
import type { Language } from '../i18n'
import type { DictationLocale, DictationPrefs } from '../../core/dictation/words'

import type { SearchResults } from '../ipc'

export interface AppChannels {
  /** The app's language (Russian version design 2026-12-03): his choice, or the Mac's. */
  'settings:language': { req: void; res: Language }
  'settings:set-language': { req: { language: Language }; res: Language }
  'search:all': { req: { query: string }; res: SearchResults }
  /** Dictation (run 4): where the dot lives and the language he speaks in. */
  'dictation:prefs': { req: void; res: DictationPrefs }
  'dictation:set-prefs': { req: Partial<DictationPrefs>; res: DictationPrefs }
  /** Starts listening; the words come back as DICTATION_EVENT. `mic`: macOS refused the microphone. */
  'dictation:start': {
    req: { locale: DictationLocale }
    res: { ok: true } | { ok: false; code: 'mic' }
  }
  /** A piece of sound from the window's microphone (16 kHz, one channel, 16-bit samples). */
  'dictation:sound': { req: ArrayBuffer; res: void }
  /** He is done speaking. `now` drops the last words instead of waiting for them. */
  'dictation:stop': { req: { now?: boolean }; res: void }
  /** Which build this is: the Trial shows a small mark on every page (first-run setup §8). */
  'app:identity': { req: void; res: { trial: boolean } }
  /** Where the app keeps his data, and how big it is. */
  'app:data-info': { req: void; res: { dir: string; bytes: number } }
  /** The folders the privacy page names, each written from ~. */
  'app:privacy-info': { req: void; res: { dataDir: string; claudeDir: string; codexDir: string } }
  /** Opens the app's data folder in Finder. */
  'app:show-data': { req: void; res: void }
  /** Moves the app's data to the Bin and restarts it empty (needs the typed phrase). */
  'app:start-fresh': { req: { confirm: string }; res: void }
}
