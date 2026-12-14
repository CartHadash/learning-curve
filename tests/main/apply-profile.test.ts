import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { ProfileRepo } from '../../src/main/db/profile-repo'
import { SubjectsRepo } from '../../src/main/db/subjects-repo'
import { DeadlinesRepo } from '../../src/main/db/deadlines-repo'
import { PersonaLibrary, BUILT_IN_IDS } from '../../src/main/engine/personas'
import { applyProfile } from '../../src/main/setup/apply-profile'
import { readAppearance } from '../../src/main/home/home-ipc'
import { CATALOG } from '../../src/core/subjects/catalog'
import {
  emptyProfile,
  mergeProfile,
  type Profile,
  type ProfileSubject
} from '../../src/core/profile/profile'

let db: Db
let dir: string
let store: Map<string, string>
let profiles: ProfileRepo
let subjects: SubjectsRepo
let deadlines: DeadlinesRepo
let personas: PersonaLibrary
const settings = {
  get: (k: string): string | null => store.get(k) ?? null,
  set: (k: string, v: string | null): void => {
    if (v === null) store.delete(k)
    else store.set(k, v)
  }
}

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  dir = mkdtempSync(join(tmpdir(), 'lc-apply-'))
  store = new Map()
  profiles = new ProfileRepo(db)
  subjects = new SubjectsRepo(db)
  deadlines = new DeadlinesRepo(db)
  personas = new PersonaLibrary({ dir, settings })
  subjects.seed(CATALOG)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const sub = (name: string, over: Partial<ProfileSubject> = {}): ProfileSubject => ({
  name,
  level: null,
  subjectId: null,
  examDate: null,
  goal: null,
  topic: null,
  deadlineId: null,
  ...over
})

const put = (over: Partial<Profile>, origin: 'setup' | 'skipped' = 'setup'): void => {
  profiles.save({ ...emptyProfile(), ...over }, origin)
}
const run = (): ReturnType<typeof applyProfile> =>
  applyProfile({ profiles, subjects, deadlines, personas, settings, catalog: CATALOG })
const stored = (): Profile => profiles.get()!.profile

describe('applyProfile (first-run setup 2026-12-04, section 5)', () => {
  it('an A-level maths subject gets a new row, not the IB template', () => {
    put({
      programmeKind: 'a-level',
      subjects: [sub('Maths', { level: 'A-level' })],
      files: [{ fileId: 7, subject: 'Maths' }]
    })
    const { drafts } = run()
    const id = stored().subjects[0].subjectId!
    const row = subjects.subject(id)!
    expect(id).toBe('maths-a-level')
    expect(row).toMatchObject({ name: 'Maths', level: 'A-level', grading: 'none', draft: true })
    expect(subjects.subject('math-aa-hl')!.id).not.toBe(id)
    expect(drafts).toEqual([{ subjectId: id, fileId: 7 }])
  })

  it('an IB subject at the right level gets the catalogue topics and colour', () => {
    put({ programmeKind: 'ib', subjects: [sub('Maths AA', { level: 'HL' })] })
    const { drafts } = run()
    const cat = CATALOG.find((c) => c.id === 'math-aa-hl')!
    expect(stored().subjects[0].subjectId).toBe('math-aa-hl')
    expect(subjects.subject('math-aa-hl')!.colour).toBe(cat.colour)
    expect(subjects.topics('math-aa-hl').length).toBe(cat.topics.length)
    expect(drafts).toEqual([])
  })

  it('an alias-matched IB subject keeps the catalogue name and level when applied twice', () => {
    put({ programmeKind: 'ib', subjects: [sub('maths aa', { level: 'hl' })] })
    run()
    const first = stored()
    const cat = CATALOG.find((c) => c.id === 'math-aa-hl')!
    run()
    expect(stored()).toEqual(first)
    expect(subjects.subject('math-aa-hl')).toMatchObject({ name: cat.name, level: cat.level })
  })

  it('a correction through mergeProfile reaches a template subject', () => {
    put({
      programmeKind: 'ib',
      subjects: [sub('maths aa', { level: 'HL', examDate: '2027-05-10' })]
    })
    run()
    expect(deadlines.list()).toHaveLength(1)
    put(mergeProfile(stored(), { subjects: [{ name: 'maths aa', level: 'SL' }] }))
    run()
    // No SL entry in the catalogue, so the corrected subject is a new row of his own.
    const live = subjects
      .list()
      .filter((r) => /maths? aa/i.test(r.name) || r.id.startsWith('math-aa'))
    expect(live).toHaveLength(1)
    expect(live[0]).toMatchObject({ id: 'maths-aa-sl', level: 'SL' })
    expect(subjects.subject('math-aa-hl')).toBeTruthy()
    expect(subjects.list().some((r) => r.id === 'math-aa-hl')).toBe(false)
    expect(stored().subjects).toHaveLength(1)
    expect(stored().subjects[0].subjectId).toBe('maths-aa-sl')
    expect(deadlines.list()).toHaveLength(1)
    expect(deadlines.list()[0].subjectId).toBe('maths-aa-sl')
    const again = stored()
    run()
    expect(stored()).toEqual(again)
  })

  it('an IB template subject that is already a row is reused, and brought back if removed', () => {
    subjects.setRemoved('math-aa-hl', true)
    put({ programmeKind: 'ib', subjects: [sub('Maths AA', { level: 'HL' })] })
    run()
    expect(subjects.subject('math-aa-hl')!.id).toBe('math-aa-hl')
    expect(subjects.list().some((s) => s.id === 'math-aa-hl')).toBe(true)
  })

  it('two new subjects never share a colour', () => {
    put({
      programmeKind: 'a-level',
      subjects: [sub('Maths', { level: 'A-level' }), sub('Further Maths', { level: 'A-level' })]
    })
    run()
    const [a, b] = stored().subjects.map((s) => subjects.subject(s.subjectId!)!)
    expect(a.colour).not.toBe(b.colour)
    expect(a.short).toBe('Maths')
    expect(b.short).toBe('FM')
  })

  it('an exam date becomes a deadline', () => {
    put({
      programmeKind: 'a-level',
      subjects: [sub('Maths', { level: 'A-level', examDate: '2027-05-10' })]
    })
    run()
    const s = stored().subjects[0]
    const d = deadlines.list()
    expect(d).toEqual([
      { id: s.deadlineId, title: 'Maths exam', due: '2027-05-10', subjectId: s.subjectId }
    ])
  })

  it('the exam title is in the profile language when it is set', () => {
    put({
      language: 'ru',
      programmeKind: 'a-level',
      subjects: [sub('Математика', { examDate: '2027-05-10' })]
    })
    run()
    expect(deadlines.list()[0].title).toBe('Экзамен: Математика')
  })

  it('applying twice changes nothing; a correction updates in place', () => {
    put({
      programmeKind: 'a-level',
      subjects: [sub('Maths', { level: 'AS', examDate: '2027-05-10' }), sub('Art')]
    })
    run()
    const first = stored()
    const rows = subjects.list().length
    run()
    expect(stored()).toEqual(first)
    expect(subjects.list().length).toBe(rows)
    expect(deadlines.list().length).toBe(1)

    // level changes: the row updates, no duplicate
    const id = first.subjects[0].subjectId!
    put({
      ...first,
      subjects: [{ ...first.subjects[0], level: 'A2', examDate: '2027-06-01' }, first.subjects[1]]
    })
    run()
    expect(subjects.subject(id)!.level).toBe('A2')
    expect(subjects.list().length).toBe(rows)
    // date moves the same deadline
    expect(deadlines.list()).toHaveLength(1)
    expect(deadlines.list()[0]).toMatchObject({
      id: first.subjects[0].deadlineId,
      due: '2027-06-01'
    })

    // clearing the date removes it
    const mid = stored()
    put({ ...mid, subjects: [{ ...mid.subjects[0], examDate: null }, mid.subjects[1]] })
    run()
    expect(deadlines.list()).toEqual([])
    expect(stored().subjects[0].deadlineId).toBeNull()

    // a removed subject is flagged and loses its deadline
    const cur = stored()
    put({ ...cur, subjects: [{ ...cur.subjects[0], examDate: '2027-06-01' }, cur.subjects[1]] })
    run()
    expect(deadlines.list()).toHaveLength(1)
    const again = stored()
    put({ ...again, subjects: [{ ...again.subjects[0], removed: true }, again.subjects[1]] })
    run()
    expect(deadlines.list()).toEqual([])
    expect(subjects.list().some((s) => s.id === id)).toBe(false)
    expect(subjects.subject(id)!).toBeTruthy()
    expect(stored().subjects[0].deadlineId).toBeNull()

    // kept again (mergeProfile clears `removed` when he names it): the same row comes back,
    // with its exam deadline on the live row
    put(mergeProfile(stored(), { subjects: [{ name: 'Maths' }] }))
    run()
    expect(stored().subjects[0].removed).toBeUndefined()
    expect(stored().subjects[0].subjectId).toBe(id)
    expect(subjects.list().some((s) => s.id === id)).toBe(true)
    expect(subjects.list().length).toBe(rows)
    expect(deadlines.list()).toHaveLength(1)
    expect(deadlines.list()[0].subjectId).toBe(id)
  })

  it('a new subject never takes the id or colour of a removed row', () => {
    put({ programmeKind: 'a-level', subjects: [sub('Chemistry')] })
    run()
    const old = subjects.subject('chemistry')!
    // He removed it outside setup (Settings), so the profile no longer knows the row.
    subjects.setRemoved('chemistry', true)
    put({ programmeKind: 'a-level', subjects: [sub('Chemistry'), sub('Biology')] })
    expect(() => run()).not.toThrow()
    const [chem, bio] = stored().subjects.map((s) => subjects.subject(s.subjectId!)!)
    expect(chem.id).not.toBe('chemistry')
    expect(chem.colour).not.toBe(old.colour)
    expect(bio.colour).not.toBe(old.colour)
    expect(chem.colour).not.toBe(bio.colour)
  })

  it("the start screen's topics follow the subjects", () => {
    put({
      programmeKind: 'a-level',
      subjects: [
        sub('Maths', { topic: 'maths' }),
        sub('Art', { topic: 'art' }),
        sub('Chem', { topic: 'maths' }),
        sub('Gone', { topic: 'music', removed: true })
      ]
    })
    run()
    expect(readAppearance(settings).topics).toEqual(['maths', 'art'])
  })

  it('every topic shows when no subject has one', () => {
    put({ programmeKind: 'a-level', subjects: [sub('Thing')] })
    run()
    expect(readAppearance(settings).topics).toBeNull()
  })

  it("never wipes the start screen's topics he chose when no subject has one", () => {
    store.set('home_notes_topics', JSON.stringify(['history', 'music']))
    // Skip with nothing known, and a rerun on his own install, both apply the profile.
    put({ programmeKind: 'ib' }, 'skipped')
    run()
    expect(readAppearance(settings).topics).toEqual(['history', 'music'])
    put({ programmeKind: 'ib', subjects: [sub('Thing')] })
    run()
    expect(readAppearance(settings).topics).toEqual(['history', 'music'])
  })

  it('the persona becomes the default, when it is a known one', () => {
    put({ persona: BUILT_IN_IDS[1] })
    run()
    expect(store.get('persona_default')).toBe(`${BUILT_IN_IDS[1]}|balanced`)
    store.clear()
    put({ persona: 'file:nope.md' })
    run()
    expect(store.size).toBe(0)
  })

  it('keeps the origin it was given', () => {
    put({ subjects: [sub('Art')] }, 'skipped')
    run()
    expect(profiles.get()!.origin).toBe('skipped')
  })
})
