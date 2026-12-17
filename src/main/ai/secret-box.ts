/**
 * Provider API keys, kept encrypted in settings (`ai_key_<id>` = base64 ciphertext). The cipher is
 * Electron's safeStorage, whose encryption key lives in the macOS Keychain. A key is never logged,
 * and only `get` and `all` ever hand the plain text back.
 */
import { safeStorage } from 'electron'
import {
  isProviderId,
  CATALOGUE,
  PROVIDER_IDS,
  keyHint,
  keyProblem,
  type KeyStatus,
  type ProviderId
} from '../../core/ai/providers'
import { tMain } from '../language/i18n'
import type { SettingsStore } from '../language/language-start'

export interface Cipher {
  available(): boolean
  encrypt(plain: string): Buffer
  decrypt(data: Buffer): string
}

export const safeStorageCipher: Cipher = {
  available: () => safeStorage.isEncryptionAvailable(),
  encrypt: (plain) => safeStorage.encryptString(plain),
  decrypt: (data) => safeStorage.decryptString(data)
}

const KEY_SENTENCE = {
  empty: 'main.app.ai.key_empty',
  spaces: 'main.app.ai.key_spaces',
  'too-long': 'main.app.ai.key_too_long'
} as const

const slot = (id: ProviderId): string => `ai_key_${id}`

export class SecretBox {
  constructor(private readonly deps: { settings: SettingsStore; cipher: Cipher }) {}

  available(): boolean {
    return this.deps.cipher.available()
  }

  save(id: ProviderId, key: string): void {
    if (!isProviderId(id) || CATALOGUE[id].key === 'none')
      throw new Error(tMain('main.app.ai.unknown_provider'))
    const trimmed = key.trim()
    const problem = keyProblem(trimmed)
    if (problem) throw new Error(tMain(KEY_SENTENCE[problem]))
    if (!this.deps.cipher.available()) throw new Error(tMain('main.app.ai.no_keychain'))
    this.deps.settings.set(slot(id), this.deps.cipher.encrypt(trimmed).toString('base64'))
  }

  get(id: ProviderId): string | null {
    const stored = this.deps.settings.get(slot(id))
    if (!stored || !this.deps.cipher.available()) return null
    try {
      return this.deps.cipher.decrypt(Buffer.from(stored, 'base64'))
    } catch {
      return null
    }
  }

  /** Whether any key is stored. Asks nothing of the Keychain. */
  anyStored(): boolean {
    return PROVIDER_IDS.some((id) => this.has(id))
  }

  /** Whether a key slot is stored, readable or not; nothing is decrypted. */
  has(id: ProviderId): boolean {
    return this.deps.settings.get(slot(id)) !== null
  }

  status(id: ProviderId): KeyStatus {
    const key = this.get(id)
    if (key !== null) return { saved: true, hint: keyHint(key), unreadable: false }
    return { saved: false, hint: null, unreadable: this.deps.settings.get(slot(id)) !== null }
  }

  remove(id: ProviderId): void {
    if (!isProviderId(id)) throw new Error(tMain('main.app.ai.unknown_provider'))
    this.deps.settings.set(slot(id), null)
  }

  /** Every key that can be read, for scrubbing them out of anything shown or logged. */
  all(): string[] {
    const out: string[] = []
    for (const id of PROVIDER_IDS) {
      const key = this.get(id)
      if (key !== null) out.push(key)
    }
    return out
  }
}
