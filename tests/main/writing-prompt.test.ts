import { describe, expect, it } from 'vitest'
import voice from '../../src/main/engine/prompts/voice.md?raw'
import side from '../../src/main/engine/prompts/side.md?raw'
import checks from '../../src/main/engine/prompts/checks.md?raw'
import { WRITING, withWriting } from '../../src/main/engine/writing'
import { PracticeTools } from '../../src/main/engine/practice-tools'
import { makeSetupTools } from '../../src/main/setup/setup-tools'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { PracticeRepo } from '../../src/main/db/practice-repo'
import { ProfileRepo } from '../../src/main/db/profile-repo'
import { personaLibrary } from '../fixtures/persona-library'

describe('the writing rules', () => {
  it('say the seven things the learner prefers', () => {
    expect(WRITING.startsWith('# How to write')).toBe(true)
    for (const s of [
      'Lead with the point',
      'One idea per message',
      'numbered list',
      'more than three numbers',
      'bold',
      'Great question',
      'no shorter'
    ])
      expect(WRITING).toContain(s)
  })

  it('follow his picks of 2026-12-06', () => {
    const line = (start: string): string => WRITING.split('\n').find((l) => l.includes(start)) ?? ''
    // Numbers only for a sequence (steps, a plan); bullets when the items have no order.
    expect(line('Number a sequence')).toContain('numbered list')
    expect(line('Number a sequence')).toContain('bullets')
    expect(line('Number a sequence')).toContain('plan')
    // Definitions first, then how it works; a persona may turn that round.
    expect(line('Say what it is first')).toContain('example')
    expect(line('Say what it is first')).toContain('persona')
    // Worked numbers in a table; answer first or hints first is the persona's call.
    expect(line('Lay out worked numbers')).toContain('table')
    expect(line('Lay out worked numbers')).toContain('persona')
    // A central idea may get more room; text after a table or example doesn't retell it.
    expect(line('central idea')).toContain('more room')
    expect(WRITING).toContain('never retell in words what a table or an example has just shown')
    // Shorter, but never by dropping what keeps him working.
    expect(line('no shorter')).toContain('keeps the learner working')
  })

  it('keep a prediction check unspoiled: only the setup, never the answer first', () => {
    const lead = WRITING.split('\n').find((l) => l.includes('Lead with the point')) ?? ''
    expect(lead).toContain('prediction check')
    expect(lead).toContain('only the setup')
    expect(lead).toContain('never state the answer')
  })

  it('agree with the check rules on quoting his words: only the words being corrected', () => {
    expect(WRITING).toContain('quote only the words you are correcting')
    expect(checks).toContain('quote only the words you are correcting')
    expect(checks).not.toContain('where it helps')
  })

  it('side questions defer to them on lists, as the voice rules do', () => {
    expect(side).toContain('How to write says when a list or a table serves better')
    expect(voice).toContain('How to write says when a list or a table serves better')
  })

  it('use no em dashes, here or in the voice rules', () => {
    expect(WRITING).not.toContain('—')
    expect(voice).not.toContain('—')
  })

  it('withWriting puts them after a prompt', () => {
    expect(withWriting('X')).toBe('X\n\n---\n\n' + WRITING)
  })
})

describe('who gets the writing rules', () => {
  const db = openDatabase(':memory:')
  migrate(db)
  const deps = {
    practice: new PracticeRepo(db),
    sessions: new SessionsRepo(db),
    emit: () => {},
    ideas: () => []
  }

  it('practice does by default, and an explicit prompt wins unchanged', () => {
    expect(new PracticeTools(deps).systemPrompt.endsWith(WRITING)).toBe(true)
    expect(new PracticeTools({ ...deps, systemPrompt: 'S' }).systemPrompt).toBe('S')
  })

  it('setup does', () => {
    const tools = makeSetupTools({
      profile: new ProfileRepo(db),
      personas: personaLibrary().lib,
      isRerun: () => false,
      fileName: () => null
    })
    expect(tools.systemPrompt.endsWith(WRITING)).toBe(true)
  })
})
