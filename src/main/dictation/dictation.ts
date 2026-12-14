/**
 * Dictation (run 4): runs the speech helper (native/dictate, built to resources/bin/lc-dictate).
 * The window records the microphone and hands the sound here; the helper turns it into words
 * with macOS's on-device recogniser and the words go back to the window that asked. Nothing is
 * saved and nothing leaves the Mac.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { ipcMain, systemPreferences, type WebContents } from 'electron'
import {
  DEFAULT_PREFS,
  MAX_PIECE_BYTES,
  isDictationLanguage,
  isDotPlace,
  isLocale,
  parseLine,
  type DictationEvent,
  type DictationPrefs
} from '../../core/dictation/words'
import { DICTATION_EVENT } from '../../shared/ipc'

type Settings = { get(key: string): string | null; set(key: string, value: string | null): void }

export function readPrefs(settings: Settings): DictationPrefs {
  const language = settings.get('dictation_language')
  return {
    // The dot stays in the box (his call, 2026-12-13): an older stored "orbit" is not followed.
    place: DEFAULT_PREFS.place,
    language: isDictationLanguage(language) ? language : DEFAULT_PREFS.language
  }
}

/** One listening at a time: starting another ends the one before. */
export class Dictation {
  private child: ChildProcessWithoutNullStreams | null = null
  private hush: (() => void) | null = null

  constructor(private readonly bin: string) {}

  start(locale: string, send: (e: DictationEvent) => void): void {
    this.cancel()
    const child = spawn(this.bin, ['listen', locale], { stdio: ['pipe', 'pipe', 'pipe'] })
    this.child = child
    let said = false // an "end" or an "error" has gone out: nothing more follows
    const tell = (e: DictationEvent): void => {
      if (said) return
      said = e.type === 'end' || e.type === 'error'
      send(e)
    }
    this.hush = () => {
      said = true
    }
    createInterface({ input: child.stdout }).on('line', (line) => {
      const e = parseLine(line)
      if (e) tell(e)
    })
    child.stderr.resume()
    // A window that stopped while sound was still on its way: the pipe is closed, and that is fine.
    child.stdin.on('error', () => undefined)
    child.on('error', () => tell({ type: 'error', code: 'failed' }))
    child.on('close', () => {
      if (this.child === child) this.child = null
      tell({ type: 'error', code: 'failed' })
    })
  }

  /** A piece of sound: 16 kHz, one channel, 16-bit samples. */
  sound(piece: Uint8Array): void {
    const stdin = this.child?.stdin
    if (stdin?.writable) stdin.write(piece)
  }

  /** He is done speaking: the helper settles its last words, says "end" and leaves. */
  stop(): void {
    this.child?.stdin.end()
  }

  /** Drop it now, with no last words. */
  cancel(): void {
    this.hush?.()
    this.child?.kill()
    this.child = null
  }
}

const bytes = (p: unknown): Uint8Array | null =>
  p instanceof Uint8Array ? p : p instanceof ArrayBuffer ? new Uint8Array(p) : null

export function registerDictationHandlers(deps: { bin: string; settings: Settings }): Dictation {
  const dictation = new Dictation(deps.bin)
  let listener: WebContents | null = null

  ipcMain.handle('dictation:prefs', () => readPrefs(deps.settings))
  ipcMain.handle('dictation:set-prefs', (_e, p: unknown) => {
    const o = (typeof p === 'object' && p !== null ? p : {}) as Record<string, unknown>
    if (isDotPlace(o.place)) deps.settings.set('dictation_dot', o.place)
    if (isDictationLanguage(o.language)) deps.settings.set('dictation_language', o.language)
    return readPrefs(deps.settings)
  })

  ipcMain.handle('dictation:start', (e, p: unknown) => {
    const locale = (p as { locale?: unknown } | null)?.locale
    if (!isLocale(locale)) throw new Error('dictation: not a language the helper knows')
    // macOS asks him the first time the window opens the microphone; a "no" from before shows here.
    if (
      process.platform === 'darwin' &&
      systemPreferences.getMediaAccessStatus('microphone') === 'denied'
    )
      return { ok: false as const, code: 'mic' as const }
    const page = e.sender
    listener = page
    dictation.start(locale, (event) => {
      if (!page.isDestroyed()) page.send(DICTATION_EVENT, event)
    })
    return { ok: true as const }
  })
  ipcMain.handle('dictation:sound', (e, p: unknown) => {
    const piece = bytes(p)
    if (e.sender !== listener || !piece || piece.byteLength > MAX_PIECE_BYTES) return
    dictation.sound(piece)
  })
  ipcMain.handle('dictation:stop', (e, p: unknown) => {
    if (e.sender !== listener) return
    if ((p as { now?: unknown } | null)?.now === true) dictation.cancel()
    else dictation.stop()
  })
  return dictation
}
