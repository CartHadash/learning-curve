import { describe, expect, it } from 'vitest'
import { statusLine } from '../../src/renderer/src/library/statusLine'

const base = {
  files: 58,
  indexed: 41,
  pending: 17,
  errors: 0,
  pages: 12480,
  scansPending: 0,
  scansDone: 0
}

describe('statusLine', () => {
  it('describes each state in one plain sentence', () => {
    expect(statusLine({ ...base, state: 'indexing', current: 'Hodder CS.pdf' })).toBe(
      'Reading “Hodder CS.pdf”: 41 of 58 files done.'
    )
    expect(statusLine({ ...base, state: 'paused-battery' })).toMatch(/battery is under 10%/i)
    expect(statusLine({ ...base, state: 'paused-low-power' })).toMatch(/low power mode/i)
    expect(statusLine({ ...base, state: 'paused-heat' })).toMatch(/cool/i)
    expect(statusLine({ ...base, state: 'idle', pending: 0, indexed: 58 })).toBe(
      'Up to date: 58 files, 12,480 pages.'
    )
    expect(
      statusLine({ ...base, state: 'idle', files: 0, indexed: 0, pending: 0, pages: 0 })
    ).toMatch(/add a folder/i)
  })
  it('mentions scanned pages: while reading them, and once they are done', () => {
    expect(
      statusLine({
        ...base,
        state: 'reading-scans',
        current: 'Mock P1.pdf',
        scansPending: 30,
        scansDone: 12
      })
    ).toBe('Reading scanned pages of “Mock P1.pdf”: 12 of 42 done.')
    expect(statusLine({ ...base, state: 'idle', pending: 0, indexed: 58, scansDone: 42 })).toBe(
      'Up to date: 58 files, 12,480 pages (42 of them read from scans).'
    )
  })
})
