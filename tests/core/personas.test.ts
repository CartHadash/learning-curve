import { describe, expect, it } from 'vitest'
import { makeI18n } from '../../src/shared/i18n'
import {
  isPersonaId,
  isProjectRole,
  lessonStyle,
  MAX_PERSONA_CHARS,
  projectRole,
  parsePersona,
  withPersona,
  type Persona
} from '../../src/core/personas/persona'

const file = (body: string, header = 'name: Quick\ndescription: Fast and terse.'): string =>
  `---\n${header}\n---\n\n${body}`

describe('parsePersona (tutor personas 2026-12-03)', () => {
  it('reads the header and the instructions under it', () => {
    const r = parsePersona('quick', file('Keep every step short.'))
    expect(r).toEqual({
      ok: true,
      persona: {
        id: 'quick',
        name: 'Quick',
        description: 'Fast and terse.',
        body: 'Keep every step short.'
      }
    })
  })

  it('a file with no header, or an empty name, has no name', () => {
    const problem = 'This file has no name: start it with the short header (see README.md).'
    expect(parsePersona('x', 'Just some instructions.')).toEqual({ ok: false, problem })
    expect(parsePersona('x', file('Text', 'name:\ndescription: d'))).toEqual({ ok: false, problem })
  })

  it('a header with nothing under it has no instructions', () => {
    expect(parsePersona('x', file('   \n'))).toEqual({
      ok: false,
      problem: 'This file has no instructions under its header.'
    })
  })

  it('a file over 6,000 characters is refused', () => {
    expect(MAX_PERSONA_CHARS).toBe(6000)
    const r = parsePersona('x', file('a'.repeat(6000)))
    expect(r).toEqual({
      ok: false,
      problem: 'This file is over 6,000 characters; shorten it to use it.'
    })
  })

  it('a file saved with Windows line endings parses', () => {
    const r = parsePersona('x', file('Line one.\nLine two.').replace(/\n/g, '\r\n'))
    expect(r.ok && r.persona.name).toBe('Quick')
    expect(r.ok && r.persona.body).toBe('Line one.\nLine two.')
  })

  it('a missing description is allowed and left empty', () => {
    const r = parsePersona('x', file('Text.', 'name: Mine'))
    expect(r.ok && r.persona.description).toBe('')
  })
})

describe('withPersona', () => {
  it('puts the base prompt first, then the persona behind its wrapper', () => {
    const r = parsePersona('quick', file('Keep every step short.'))
    if (!r.ok) throw new Error('bad fixture')
    const out = withPersona('BASE PROMPT', r.persona, 'lesson')
    expect(out.startsWith('BASE PROMPT\n\n')).toBe(true)
    expect(out).toContain('Teaching persona: Quick.')
    expect(out).toContain('Keep every step short.')
    expect(out.indexOf('Teaching persona')).toBeLessThan(out.indexOf('Keep every step short.'))
  })
})

describe('withPersona per kind of call (review fix)', () => {
  const quick = (): Persona => {
    const r = parsePersona('quick', file('Keep every step short.'))
    if (!r.ok) throw new Error('bad fixture')
    return r.persona
  }

  it('in a lesson, the method still means one question or check per turn, posed with a tool', () => {
    const out = withPersona('BASE', quick(), 'lesson')
    expect(out).toContain('at most one question or check per turn')
    expect(out).toContain('with a tool')
  })

  it('in a lesson, the persona may set what each step asks for, and holds on every step (live check)', () => {
    const out = withPersona('BASE', quick(), 'lesson')
    expect(out).toMatch(/what each step's check asks the learner to do/)
    expect(out).toMatch(/every step of the lesson/)
    expect(out).not.toMatch(/Where the two disagree, the method wins/)
  })

  it('a side question takes only tone and length, and every answer is correct', () => {
    const out = withPersona('BASE', quick(), 'side')
    expect(out).toMatch(/tone and length only/)
    expect(out).toMatch(/every answer you give is correct/i)
    expect(out).not.toContain('one question or check per turn')
  })

  it('practice keeps the practice rules in charge of what is posed and when', () => {
    const out = withPersona('BASE', quick(), 'practice')
    expect(out).toMatch(/practice rules above decide what you pose and when/)
    expect(out).not.toContain('follow the plan')
  })

  it('the persona text is fenced, so its own headings never read as part of the method', () => {
    const out = withPersona('BASE', quick(), 'lesson')
    expect(out.trimEnd().endsWith('</persona>')).toBe(true)
    expect(out).toContain('<persona>\nKeep every step short.\n</persona>')
  })
})

describe('parsePersona in Russian', () => {
  const ru = makeI18n('ru').t

  it('tells him what is wrong with his file in Russian', () => {
    expect(parsePersona('x', 'Just some instructions.', ru)).toEqual({
      ok: false,
      problem: 'У этого файла нет имени: начните его с короткого заголовка (см. README.md).'
    })
    expect(parsePersona('x', file(''), ru)).toEqual({
      ok: false,
      problem: 'Под заголовком этого файла нет инструкций.'
    })
    expect(parsePersona('x', file('x'.repeat(MAX_PERSONA_CHARS)), ru)).toEqual({
      ok: false,
      problem: 'Файл длиннее 6 000 символов: сократите его, чтобы им пользоваться.'
    })
  })
})

describe('project roles (project roles design 2026-12-21)', () => {
  it('reads a stored role, his own file, and anything else as Mentor', () => {
    expect(projectRole('role:client')).toEqual({ role: 'client', file: null })
    expect(projectRole('file:mine.md')).toEqual({ role: null, file: 'file:mine.md' })
    expect(projectRole('socratic|detailed')).toEqual({ role: 'mentor', file: null })
    expect(projectRole('coach|calm')).toEqual({ role: 'mentor', file: null })
    expect(projectRole(null)).toEqual({ role: 'mentor', file: null })
  })

  it('a role is a stored style; an unknown role is not', () => {
    expect(isPersonaId('role:rubber-duck')).toBe(true)
    expect(isPersonaId('role:nope')).toBe(false)
    expect(isProjectRole('role:supervisor')).toBe(true)
    expect(isProjectRole('file:mine.md')).toBe(true)
    expect(isProjectRole('socratic|detailed')).toBe(false)
    expect(isProjectRole('role:nope')).toBe(false)
  })

  it('a role is never read as a lesson voice', () => {
    expect(lessonStyle('role:client')).toEqual({ voice: null, shape: 'balanced' })
  })

  it('withPersona for a project names the role, keeps the project rules and has no shape', () => {
    const role: Persona = { id: 'supervisor', name: 'Supervisor', description: '', body: 'B' }
    const text = withPersona('BASE', role, 'project')
    expect(text).toMatch(/^BASE\n\nProject role: Supervisor\./)
    expect(text).toContain('<role>\nB\n</role>')
    expect(text).toMatch(/key step/)
    expect(text).toMatch(/no grades/)
    expect(text).not.toContain('Lesson shape')
  })
})
