import { describe, expect, it } from 'vitest'
import { extrasDefault, showExtras, tourShouldRun } from '../../src/core/profile/first-run'
import {
  emptyProfile,
  type ProfileOrigin,
  type ProgrammeKind,
  type StoredProfile
} from '../../src/core/profile/profile'

const stored = (origin: ProfileOrigin, kind: ProgrammeKind | null): StoredProfile => {
  const profile = emptyProfile()
  profile.programmeKind = kind
  return { origin, profile, updatedAt: '2026-12-05T00:00:00.000Z' }
}

describe('extrasDefault', () => {
  it('is off without a profile', () => expect(extrasDefault(null)).toBe(false))
  it('is on for an existing install', () =>
    expect(extrasDefault(stored('existing', null))).toBe(true))
  it.each(['ib', 'a-level', 'ap'] as const)('is on for %s', (kind) =>
    expect(extrasDefault(stored('setup', kind))).toBe(true)
  )
  it.each(['self-study', 'university', null] as const)('is off for %s', (kind) =>
    expect(extrasDefault(stored('setup', kind))).toBe(false)
  )
  it('is off when setup was skipped', () =>
    expect(extrasDefault(stored('skipped', null))).toBe(false))
})

describe('showExtras', () => {
  it('lets his choice beat the default (off)', () =>
    expect(showExtras(stored('setup', 'ib'), false)).toBe(false))
  it('lets his choice beat the default (on)', () =>
    expect(showExtras(stored('setup', 'self-study'), true)).toBe(true))
  it('falls back to the default without a choice', () =>
    expect(showExtras(stored('setup', 'ib'), null)).toBe(true))
})

describe('tourShouldRun', () => {
  it('runs after setup', () => expect(tourShouldRun(stored('setup', null), false)).toBe(true))
  it('runs after skipping setup', () =>
    expect(tourShouldRun(stored('skipped', null), false)).toBe(true))
  it('does not run for an existing install', () =>
    expect(tourShouldRun(stored('existing', null), false)).toBe(false))
  it('does not run while setup is in progress', () =>
    expect(tourShouldRun(stored('in-progress', null), false)).toBe(false))
  it('does not run without a profile', () => expect(tourShouldRun(null, false)).toBe(false))
  it('does not run twice', () => expect(tourShouldRun(stored('setup', null), true)).toBe(false))
})
