/** The button sounds' files (v0.3.0 design §5): the window asks for one by name and plays it. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ipcMain } from 'electron'

/** The five sounds the app has; anything else a window asks for is refused. */
const NAMES = new Set(['knob', 'press', 'soft', 'on', 'off'])

/** The bytes of one sound's file, or an error for a name that isn't one of the five. */
export async function readSound(dir: string, name: unknown): Promise<Uint8Array> {
  if (typeof name !== 'string' || !NAMES.has(name)) throw new Error('sound:sample: unknown sound')
  return new Uint8Array(await readFile(join(dir, `${name}.mp3`)))
}

export function registerSoundHandlers(dir: string): void {
  ipcMain.handle('sound:sample', (_e, p: unknown) =>
    readSound(dir, typeof p === 'object' && p !== null ? (p as { name?: unknown }).name : null)
  )
}
