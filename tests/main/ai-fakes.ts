import type { Cipher } from '../../src/main/ai/secret-box'
import type { SettingsStore } from '../../src/main/language/language-start'

export function memorySettings(): SettingsStore & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    get: (k) => map.get(k) ?? null,
    set: (k, v) => {
      if (v === null) map.delete(k)
      else map.set(k, v)
    }
  }
}

export function fakeCipher(): Cipher & { on: boolean } {
  const c = {
    on: true,
    available: () => c.on,
    encrypt: (plain: string) => Buffer.from('FAKE:' + plain.split('').reverse().join('')),
    decrypt: (data: Buffer) => {
      const s = data.toString()
      if (!s.startsWith('FAKE:')) throw new Error('bad')
      return s.slice(5).split('').reverse().join('')
    }
  }
  return c
}
