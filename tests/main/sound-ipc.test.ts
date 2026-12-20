import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { readSound } from '../../src/main/app/sound-ipc'

const dir = join(__dirname, '../../resources/sounds')

describe('readSound', () => {
  it('reads each of the five sound files', async () => {
    for (const name of ['knob', 'press', 'soft', 'on', 'off']) {
      const bytes = await readSound(dir, name)
      expect(bytes.byteLength).toBeGreaterThan(50_000)
    }
  })

  it('refuses any other name, so no path can be asked for', async () => {
    await expect(readSound(dir, '../../package')).rejects.toThrow('unknown sound')
    await expect(readSound(dir, 'LICENSE')).rejects.toThrow('unknown sound')
    await expect(readSound(dir, undefined)).rejects.toThrow('unknown sound')
  })
})
