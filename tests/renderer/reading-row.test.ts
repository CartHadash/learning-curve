import { describe, expect, it } from 'vitest'
import { readingLabel } from '../../src/renderer/src/components/reading-row'
import { makeI18n } from '../../src/shared/i18n'
import type { LibraryView } from '../../src/shared/ipc'

const t = makeI18n('en').t
const ru = makeI18n('ru').t

// Only the state and file matter here; the counters are filled with zeros.
const st = (state: LibraryView['status']['state'], current?: string): LibraryView['status'] =>
  ({
    state,
    current,
    files: 0,
    indexed: 0,
    pending: 0,
    errors: 0,
    scansDone: 0
  }) as unknown as LibraryView['status']

describe('readingLabel', () => {
  it('says which file is being read', () => {
    expect(readingLabel(st('indexing', 'bio.pdf'), t)).toBe('Reading bio.pdf')
  })
  it('says when scanned pages are read', () => {
    expect(readingLabel(st('reading-scans', 'bio.pdf'), t)).toBe('Reading scanned pages of bio.pdf')
  })
  it('says why reading is paused', () => {
    expect(readingLabel(st('paused-battery', 'bio.pdf'), t)).toBe(
      'Reading bio.pdf (paused: low battery)'
    )
    expect(readingLabel(st('paused-low-power', 'bio.pdf'), t)).toContain('Low Power Mode')
    expect(readingLabel(st('paused-heat', 'bio.pdf'), t)).toContain('Mac cooling down')
  })
  it('names the library when no file is known', () => {
    expect(readingLabel(st('indexing'), t)).toBe('Reading your library')
    expect(readingLabel(st('paused-heat'), t)).toBe(
      'Reading your library (paused: Mac cooling down)'
    )
  })
  it('shows nothing when idle or scanning', () => {
    expect(readingLabel(st('idle'), t)).toBeNull()
    expect(readingLabel(st('scanning'), t)).toBeNull()
  })
  it('speaks Russian too', () => {
    expect(readingLabel(st('indexing', 'bio.pdf'), ru)).toBe('Читаю «bio.pdf»')
  })
})
