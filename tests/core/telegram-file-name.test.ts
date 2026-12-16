import { describe, expect, it } from 'vitest'
import { safeFileName, uniqueName } from '../../src/core/telegram/file-name'

describe('safeFileName', () => {
  it('keeps a plain name as sent', () => {
    expect(safeFileName('TEST 4. Complex numbers (SOLUTIONS).pdf', 'Telegram PDF')).toBe(
      'TEST 4. Complex numbers (SOLUTIONS).pdf'
    )
  })

  it('drops folders, hidden dots, control characters and colons', () => {
    expect(safeFileName('../../etc/passwd', 'Telegram PDF')).toBe('passwd.pdf')
    expect(safeFileName('..\\made\\up.pdf', 'Telegram PDF')).toBe('up.pdf')
    expect(safeFileName('.hidden.pdf', 'Telegram PDF')).toBe('hidden.pdf')
    expect(safeFileName('a\u0000b:c\n.pdf', 'Telegram PDF')).toBe('ab-c.pdf')
  })

  it('gives a missing or empty name the fallback, and always the .pdf ending', () => {
    expect(safeFileName(null, 'Telegram PDF')).toBe('Telegram PDF.pdf')
    expect(safeFileName('   ', 'Telegram PDF')).toBe('Telegram PDF.pdf')
    expect(safeFileName('../', 'Telegram PDF')).toBe('Telegram PDF.pdf')
    expect(safeFileName('notes.PDF', 'x')).toBe('notes.PDF')
    expect(safeFileName('notes', 'x')).toBe('notes.pdf')
  })

  it('shortens a very long name, keeping its ending', () => {
    const name = safeFileName(`${'x'.repeat(300)}.pdf`, 'x')
    expect(name.length).toBeLessThanOrEqual(120)
    expect(name.endsWith('.pdf')).toBe(true)
  })
})

describe('uniqueName', () => {
  it('adds a number before the ending when the name is taken', () => {
    const taken = new Set(['pack.pdf', 'pack (2).pdf'])
    expect(uniqueName('pack.pdf', (n) => taken.has(n))).toBe('pack (3).pdf')
    expect(uniqueName('other.pdf', (n) => taken.has(n))).toBe('other.pdf')
  })
})
