import { describe, expect, it, vi } from 'vitest'
import { SecretBox } from '../../src/main/ai/secret-box'
import { fakeCipher, memorySettings } from './ai-fakes'

describe('SecretBox', () => {
  it('stores the key encrypted and reads it back', () => {
    const settings = memorySettings()
    const box = new SecretBox({ settings, cipher: fakeCipher() })
    box.save('openai', ' sk-test-abcdefgh1234 ')
    const stored = settings.get('ai_key_openai')!
    expect(stored).not.toBe('sk-test-abcdefgh1234')
    expect(stored).not.toContain('sk-test-abcdefgh1234')
    expect(box.get('openai')).toBe('sk-test-abcdefgh1234')
    expect(box.status('openai')).toEqual({ saved: true, hint: '1234', unreadable: false })
    expect(box.status('gemini')).toEqual({ saved: false, hint: null, unreadable: false })
  })

  it('refuses a bad key and an unavailable keychain', () => {
    const cipher = fakeCipher()
    const box = new SecretBox({ settings: memorySettings(), cipher })
    expect(() => box.save('openai', '  ')).toThrow('Paste the key first.')
    expect(() => box.save('openai', 'a b')).toThrow('A key has no spaces')
    expect(() => box.save('openai', 'x'.repeat(600))).toThrow('too long')
    cipher.on = false
    expect(() => box.save('openai', 'sk-test-abcdefgh1234')).toThrow(
      "This Mac's Keychain isn't available, so the key can't be saved."
    )
    expect(box.get('openai')).toBeNull()
  })

  it('reports a stored key it cannot decrypt', () => {
    const settings = memorySettings()
    const box = new SecretBox({ settings, cipher: fakeCipher() })
    settings.set('ai_key_openai', Buffer.from('garbage').toString('base64'))
    expect(box.get('openai')).toBeNull()
    expect(box.status('openai')).toEqual({ saved: false, hint: null, unreadable: true })
  })

  it('removes a key and lists every readable one', () => {
    const settings = memorySettings()
    const box = new SecretBox({ settings, cipher: fakeCipher() })
    box.save('openai', 'sk-test-aaaaaaaaaaaa')
    box.save('gemini', 'sk-test-bbbbbbbbbbbb')
    settings.set('ai_key_custom', Buffer.from('garbage').toString('base64'))
    expect(box.all().sort()).toEqual(['sk-test-aaaaaaaaaaaa', 'sk-test-bbbbbbbbbbbb'])
    box.remove('openai')
    expect(settings.get('ai_key_openai')).toBeNull()
    expect(box.all()).toEqual(['sk-test-bbbbbbbbbbbb'])
  })

  it('says whether a slot is there without decrypting it', () => {
    const settings = memorySettings()
    const cipher = fakeCipher()
    const box = new SecretBox({ settings, cipher })
    const decrypt = vi.spyOn(cipher, 'decrypt')
    expect(box.has('openai')).toBe(false)
    box.save('openai', 'sk-test-abcdefgh1234')
    expect(box.has('openai')).toBe(true)
    settings.set('ai_key_gemini', Buffer.from('garbage').toString('base64'))
    expect(box.has('gemini')).toBe(true)
    box.remove('openai')
    expect(box.has('openai')).toBe(false)
    expect(decrypt).not.toHaveBeenCalled()
  })
})
