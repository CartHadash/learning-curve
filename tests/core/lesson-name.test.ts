import { describe, expect, it } from 'vitest'
import { displayTitle } from '../../src/core/lesson/lesson-name'
import { turnHeader } from '../../src/core/engine/turn-input'
import { validateToolCall } from '../../src/core/engine/validate-tools'
import type { Session } from '../../src/core/types'

// Made-up lessons.
const long =
  'Hey, in this chat I want to learn the basics of python libraries numpy and pandas as a part of my machine learning journey. Find the most needed parts.'

describe('displayTitle', () => {
  it('uses the short name when the lesson has one', () => {
    expect(displayTitle({ title: long, shortTitle: 'NumPy & pandas for ML' })).toBe(
      'NumPy & pandas for ML'
    )
  })

  it('otherwise the first sentence, cut at about 60 characters on a word', () => {
    const t = displayTitle({ title: long, shortTitle: null })
    expect(t.length).toBeLessThanOrEqual(61)
    expect(t.endsWith('…')).toBe(true)
    expect(t.startsWith('Hey, in this chat I want to learn')).toBe(true)
    expect(displayTitle({ title: 'Vectors. And planes.' })).toBe('Vectors')
    expect(displayTitle({ title: 'Distance from a point to a plane' })).toBe(
      'Distance from a point to a plane'
    )
  })
})

const session = (over: Partial<Session> = {}): Session =>
  ({
    id: 's1',
    title: long,
    goal: long,
    phase: 'teaching',
    sdkSessionId: null,
    probe: null,
    plan: null,
    currentNodeId: null,
    model: 'sonnet',
    effort: 'high',
    kind: 'lesson',
    targets: [],
    createdAt: '',
    updatedAt: '',
    ...over
  }) as Session

describe('the lesson name in the turn header', () => {
  it('asks for a name while a lesson has none, and stays quiet once it has one', () => {
    expect(turnHeader(session())).toMatch(/name_lesson/)
    expect(turnHeader(session({ shortTitle: 'NumPy & pandas for ML' }))).not.toMatch(/name_lesson/)
    expect(turnHeader(session({ kind: 'practice' }))).not.toMatch(/name_lesson/)
  })
})

describe('name_lesson', () => {
  const ctx = { phase: 'teaching' as const, pendingCheckId: null, hasProbe: true, planIds: [] }
  it('takes a name of 2–40 characters', () => {
    expect(validateToolCall('name_lesson', { title: 'NumPy & pandas for ML' }, ctx).ok).toBe(true)
    expect(validateToolCall('name_lesson', { title: 'x' }, ctx).ok).toBe(false)
    expect(validateToolCall('name_lesson', { title: 'y'.repeat(41) }, ctx).ok).toBe(false)
  })
})
