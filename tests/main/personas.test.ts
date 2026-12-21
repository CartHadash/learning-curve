import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BUILT_IN_IDS, builtInPersona, PersonaLibrary } from '../../src/main/engine/personas'
import {
  LESSON_SHAPE_IDS,
  MARKER_IDS,
  MAX_PERSONA_CHARS,
  PACE_IDS,
  parsePersona,
  PROJECT_ROLE_IDS
} from '../../src/core/personas/persona'

/** Every built-in part: the voices, the lesson shapes, the markers, the paces and the roles. */
const ALL_PARTS = [
  ...BUILT_IN_IDS,
  ...LESSON_SHAPE_IDS,
  ...MARKER_IDS,
  ...PACE_IDS,
  ...PROJECT_ROLE_IDS
]
import { makeI18n } from '../../src/shared/i18n'
import { en } from '../../src/shared/locales'
import { setMainI18n } from '../../src/main/language/i18n'

let dir: string
let store: Map<string, string>
let lib: PersonaLibrary
const settings = {
  get: (k: string): string | null => store.get(k) ?? null,
  set: (k: string, v: string | null): void => {
    if (v === null) store.delete(k)
    else store.set(k, v)
  }
}
const put = (name: string, text: string): void => writeFileSync(join(dir, name), text)
const valid = (name: string): string =>
  `---\nname: ${name}\ndescription: Mine.\n---\n\nTeach gently.`

beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'lc-personas-')), 'personas')
  store = new Map()
  lib = new PersonaLibrary({ dir, settings })
  lib.ensureFolder()
})
afterEach(() => rmSync(join(dir, '..'), { recursive: true, force: true }))

describe('PersonaLibrary (tutor personas 2026-12-03)', () => {
  it('makes the folder with a README, and keeps an edited README', () => {
    expect(existsSync(join(dir, 'README.md'))).toBe(true)
    put('README.md', 'my notes')
    lib.ensureFolder()
    expect(readFileSync(join(dir, 'README.md'), 'utf8')).toBe('my notes')
  })

  it('lists the six built-in voices first, each with a name and a description', () => {
    const list = lib.list()
    expect(list.slice(0, 6).map((e) => e.id)).toEqual([...BUILT_IN_IDS])
    expect(BUILT_IN_IDS).toEqual([
      'guided',
      'socratic',
      'exam-coach',
      'hands-on',
      'teach-it-back',
      'spot-the-mistake'
    ])
    for (const e of list.slice(0, 6)) {
      expect(e.builtIn).toBe(true)
      expect(e.name).not.toBe('')
      expect(e.description).not.toBe('')
    }
  })

  it('lists his files after the built-ins, sorted by name, and skips the README', () => {
    put('zz.md', valid('Zesty'))
    put('My tutor.md', valid('Calm'))
    put('notes.txt', 'not a persona')
    const mine = lib.list().slice(6)
    expect(mine.map((e) => [e.id, e.name, e.builtIn])).toEqual([
      ['file:My tutor.md', 'Calm', false],
      ['file:zz.md', 'Zesty', false]
    ])
  })

  it('lists a broken file with its problem', () => {
    put('broken.md', 'no header here')
    const e = lib.list().find((x) => x.id === 'file:broken.md')
    expect(e?.problem).toMatch(/no name/)
    expect(e?.name).toBe('broken.md')
  })

  it('a file with Cyrillic and spaces in its name works', () => {
    put('Мой учитель.md', valid('Мой'))
    expect(lib.get('file:Мой учитель.md')?.name).toBe('Мой')
  })

  it('refuses ids that reach outside the folder', () => {
    put('ok.md', valid('Ok'))
    expect(lib.get('file:../secret.md')).toBeNull()
    expect(lib.get('file:a/b.md')).toBeNull()
    expect(lib.get('file:..\\b.md')).toBeNull()
    expect(lib.get('file:ok.md')?.name).toBe('Ok')
    expect(lib.get('nonsense')).toBeNull()
  })

  it('reads a file fresh each time, so an edit counts at once', () => {
    put('mine.md', valid('First'))
    expect(lib.get('file:mine.md')?.name).toBe('First')
    put('mine.md', valid('Second'))
    expect(lib.get('file:mine.md')?.name).toBe('Second')
  })

  it('the default is Guided, balanced, until one is set, and falls back when it breaks', () => {
    expect(lib.defaultId()).toBe('guided|balanced')
    put('mine.md', valid('Mine'))
    lib.setDefault('file:mine.md|quick')
    expect(lib.defaultId()).toBe('file:mine.md|quick')
    put('mine.md', '')
    expect(lib.defaultId()).toBe('guided|quick')
  })

  it('setDefault refuses a missing or broken persona', () => {
    put('broken.md', 'no header')
    expect(() => lib.setDefault('file:broken.md')).toThrow("That persona can't be used.")
    expect(() => lib.setDefault('file:gone.md')).toThrow("That persona can't be used.")
  })

  it('resolve uses the stored voice and shape, else the default, and says when it fell back', () => {
    lib.setDefault('socratic|detailed')
    expect(lib.resolve('exam-coach|quick')).toMatchObject({
      persona: { id: 'exam-coach' },
      shape: { id: 'quick' },
      fellBack: false
    })
    expect(lib.resolve(null)).toMatchObject({
      persona: { id: 'socratic' },
      shape: { id: 'detailed' },
      fellBack: false
    })
    expect(lib.resolve('file:gone.md')).toMatchObject({
      persona: { id: 'socratic' },
      fellBack: true
    })
  })

  it('a single style stored before the split reads as its nearest pair', () => {
    expect(lib.resolve('quick')).toMatchObject({
      persona: { id: 'guided' },
      shape: { id: 'quick' }
    })
    expect(lib.resolve('hands-on')).toMatchObject({
      persona: { id: 'hands-on' },
      shape: { id: 'balanced' }
    })
    expect(lib.resolve('exam-coach', 'practice')).toMatchObject({
      persona: { id: 'examiner' },
      shape: { id: 'calm' }
    })
    expect(lib.resolve(null, 'practice')).toMatchObject({
      persona: { id: 'coach' },
      shape: { id: 'calm' }
    })
    lib.setDefault('examiner|exam-pace')
    expect(lib.practiceDefaultId()).toBe('examiner|exam-pace')
    expect(lib.defaultId()).toBe('guided|balanced')
  })

  it('every built-in part parses and is under the size limit', () => {
    for (const id of ALL_PARTS)
      expect(builtInPersona(id).body.length).toBeLessThan(MAX_PERSONA_CHARS)
  })

  it('the README is not a valid persona by mistake', () => {
    expect(parsePersona('x', readFileSync(join(dir, 'README.md'), 'utf8')).ok).toBe(false)
  })
})

describe('project roles (project roles design 2026-12-21)', () => {
  it('lists the four roles in order, with their names, and Mentor as the first default', () => {
    const all = lib.all()
    expect(all.roles.map((r) => [r.id, r.name])).toEqual([
      ['mentor', 'Mentor'],
      ['supervisor', 'Supervisor'],
      ['client', 'Client'],
      ['rubber-duck', 'Rubber duck']
    ])
    expect(all.projectDefaultId).toBe('role:mentor')
  })

  it('resolve for a project uses its role, his own file, else the project default', () => {
    put('mine.md', valid('Mine'))
    expect(lib.resolve('role:supervisor', 'project')).toMatchObject({
      persona: { id: 'supervisor', name: 'Supervisor' },
      fellBack: false
    })
    expect(lib.resolve('role:supervisor', 'project').shape).toBeUndefined()
    expect(lib.resolve('file:mine.md', 'project')).toMatchObject({ persona: { name: 'Mine' } })
    expect(lib.resolve(null, 'project')).toMatchObject({ persona: { id: 'mentor' } })
    expect(lib.resolve('file:gone.md', 'project')).toMatchObject({
      persona: { id: 'mentor' },
      fellBack: true
    })
  })

  it('remembers the last project role apart from the lesson voice', () => {
    put('mine.md', valid('Mine'))
    lib.setProjectDefault('role:client')
    expect(lib.projectDefaultId()).toBe('role:client')
    expect(lib.defaultId()).toBe('guided|balanced')
    lib.setProjectDefault('file:mine.md')
    expect(lib.projectDefaultId()).toBe('file:mine.md')
    // A lesson voice or a lost file is not a project role.
    lib.setProjectDefault('socratic|detailed')
    expect(lib.projectDefaultId()).toBe('file:mine.md')
    put('mine.md', '')
    expect(lib.projectDefaultId()).toBe('role:mentor')
  })

  it('a role never reads as a lesson voice: a side question gets the default voice', () => {
    expect(lib.resolve('role:client', 'side')).toMatchObject({
      persona: { id: 'guided' },
      fellBack: false
    })
  })
})

describe('neutral Claude calls get no persona (tutor personas 2026-12-03)', () => {
  const engine = join(__dirname, '../../src/main/engine')
  it('only lessons, practice and side questions add a persona', () => {
    const users = readdirSync(engine)
      .filter((f) => f.endsWith('.ts'))
      .filter((f) => /withPersona|personas\?:/.test(readFileSync(join(engine, f), 'utf8')))
    expect(users.sort()).toEqual(['side-runner.ts', 'turn-runner.ts'])
  })

  it('marking, extraction, naming, tidy-up, compaction and summary prompts carry none', () => {
    for (const f of ['mark-paper.md', 'extract.md', 'name.md', 'tidy.md', 'compact.md', 'sheet.md'])
      expect(readFileSync(join(engine, 'prompts', f), 'utf8'), f).not.toContain('Teaching persona')
  })
})

describe('persona texts keep the one-question rule (review fix)', () => {
  it("The Feynman technique's classmate asks one naive question per turn, as an explain check", () => {
    const body = builtInPersona('teach-it-back').body
    expect(body).toMatch(/one naive question per turn/)
    expect(body).toMatch(/`explain` check/)
    expect(body).not.toMatch(/one or two at a time/)
  })

  it('Spot the mistake never gives the mistake away before the answer', () => {
    expect(builtInPersona('spot-the-mistake').body).toMatch(/Never give it away/)
  })
})

describe('personas in Russian (Russian version 2026-12-03)', () => {
  afterEach(() => setMainI18n(makeI18n('en')))

  it('the English dictionary says exactly what each built-in file’s header says', () => {
    for (const id of ALL_PARTS) {
      const p = builtInPersona(id)
      expect(en.personas[id], id).toEqual({ name: p.name, description: p.description })
    }
  })

  it('lists the built-ins in Russian and his own files exactly as written', () => {
    put('mine.md', valid('My calm tutor'))
    setMainI18n(makeI18n('ru'))
    const list = lib.list()
    const guided = list.find((e) => e.id === 'guided')!
    expect(guided.name).toBe('С наставником')
    expect(guided.description).toMatch(/^Ясный и доброжелательный/)
    for (const e of list.slice(0, 6)) {
      expect(e.name, e.id).toMatch(/[а-яё]/i)
      expect(e.description, e.id).toMatch(/[а-яё]/i)
    }
    expect(list.find((e) => e.id === 'file:mine.md')).toMatchObject({
      name: 'My calm tutor',
      description: 'Mine.'
    })
  })

  it('keeps the English name for Claude: get and resolve are not translated', () => {
    setMainI18n(makeI18n('ru'))
    expect(lib.get('guided')?.name).toBe('Guided')
    expect(lib.resolve('socratic').persona.name).toBe('Socratic')
  })

  it('refuses in Russian', () => {
    setMainI18n(makeI18n('ru'))
    expect(() => lib.setDefault('file:gone.md')).toThrow('Эту персону нельзя использовать.')
  })
})
