import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PersonaLibrary } from '../../src/main/engine/personas'

/** A persona library over a fresh temp folder holding `files`, with settings in memory. */
export function personaLibrary(files: Record<string, string> = {}): {
  lib: PersonaLibrary
  dir: string
} {
  const dir = mkdtempSync(join(tmpdir(), 'lc-personas-'))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
  const store = new Map<string, string>()
  const lib = new PersonaLibrary({
    dir,
    settings: {
      get: (k) => store.get(k) ?? null,
      set: (k, v) => (v === null ? store.delete(k) : store.set(k, v))
    }
  })
  return { lib, dir }
}
