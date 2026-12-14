import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { markPromptFor } from '../../src/main/engine/paper-marker'
import { emptyProfile, type StoredProfile } from '../../src/core/profile/profile'

const stored = (
  origin: StoredProfile['origin'],
  programmeKind: StoredProfile['profile']['programmeKind']
): StoredProfile => ({
  origin,
  profile: { ...emptyProfile(), programmeKind },
  updatedAt: '2026-12-04T00:00:00.000Z'
})

describe('M/A/R marking is only explained for IB (first-run setup 2026-12-04)', () => {
  const mar = readFileSync('src/main/engine/prompts/mark-paper-mar.md', 'utf8')
  const base = readFileSync('src/main/engine/prompts/mark-paper.md', 'utf8')

  it('the neutral prompt names no IB codes; the IB addition does', () => {
    expect(base).not.toMatch(/M method|A accuracy|\["M1"/)
    expect(mar).toMatch(/M method, A accuracy, R reasoning, B independent, AG answer given/)
    expect(mar).toMatch(/\["M1", "A1"\]/)
  })

  it('an IB learner, or an existing install, gets the codes explained', () => {
    expect(markPromptFor(stored('setup', 'ib'))).toContain(mar.trim())
    expect(markPromptFor(stored('existing', null))).toContain(mar.trim())
  })

  it('another programme, or no profile, does not', () => {
    expect(markPromptFor(stored('setup', 'a-level'))).toBe(base)
    expect(markPromptFor(stored('skipped', null))).toBe(base)
    expect(markPromptFor(null)).toBe(base)
  })
})
