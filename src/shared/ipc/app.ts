/** IPC channels for app data, dictation, search and language. Combined into IpcContract in ../ipc.ts. */
import type { Language } from '../i18n'
import type { DictationLocale, DictationPrefs } from '../../core/dictation/words'

import type { SearchResults } from '../ipc'

/** In-app updates (docs/plans/2026-12-17-updater.md): where the update to a newer release stands. */
export type UpdateState =
  | { step: 'none' }
  | { step: 'available'; version: string; page: string }
  | { step: 'downloading'; version: string; percent: number }
  | { step: 'installing'; version: string }
  /** network: the download failed; unsigned: not his signature, so refused; manual: the dmg
   * was opened for him to drag the app across; installed: the last start updated the app. */
  | { step: 'failed'; version: string; reason: 'network' | 'unsigned' | 'manual' }
  | { step: 'installed'; version: string }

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
  /** A tap on the Mac's trackpad as the start box's mode changes (v0.3.0): nothing without a Force Touch trackpad. */
  'haptic:tap': { req: void; res: void }
  /** The bytes of one button sound's file (v0.3.0 design §5): the window decodes and plays it. */
  'sound:sample': { req: { name: 'knob' | 'press' | 'soft' | 'on' | 'off' }; res: Uint8Array }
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
  /** In-app updates: where it stands now; changes come as UPDATE_EVENT. */
  'update:state': { req: void; res: UpdateState }
  /** Downloads, checks and installs the update on offer, then restarts the app. */
  'update:install': { req: void; res: void }
  /** Hides the notice until the next check. */
  'update:dismiss': { req: void; res: void }
  /** Whether the app looks for updates (Settings › General). */
  'update:checks': { req: void; res: boolean }
  'update:set-checks': { req: { on: boolean }; res: boolean }
}
