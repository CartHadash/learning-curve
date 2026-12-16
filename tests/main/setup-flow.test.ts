/**
 * The whole first-run setup on the main side, scripted (first-run setup design 2026-12-04,
 * Testing): the gate shows setup, the conversation starts, three turns with a stand-in Claude
 * settle a profile, the finish turns it into subjects and a deadline, and the gate closes.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { ProfileRepo } from '../../src/main/db/profile-repo'
import { SubjectsRepo } from '../../src/main/db/subjects-repo'
import { DeadlinesRepo } from '../../src/main/db/deadlines-repo'
import { PersonaLibrary } from '../../src/main/engine/personas'
import type { ModelBackend, TurnRequest, TurnResult } from '../../src/main/engine/model-backend'
import { TurnRunner } from '../../src/main/engine/turn-runner'
import { makeSetupTools } from '../../src/main/setup/setup-tools'
import { setupService, type SetupService } from '../../src/main/setup/setup-ipc'
import { applyProfile } from '../../src/main/setup/apply-profile'
import { profileView } from '../../src/main/setup/profile-ipc'
import { CATALOG } from '../../src/core/subjects/catalog'
import type { TurnUpdate } from '../../src/shared/ipc'

type Step = (req: TurnRequest) => Promise<TurnResult>

/** Stands in for Claude: plays the scripted turns in order. */
class ScriptedClaude implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private script: Step[]) {}
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    this.calls.push(req)
    const step = this.script.shift()
    if (!step) throw new Error('ScriptedClaude: no turn left')
    return step(req)
  }
}

const turn =
  (text: string, calls: Array<[string, unknown]>): Step =>
  async (req) => {
    req.onText(text)
    for (const [name, args] of calls) {
      const r = await req.onToolCall(name, args)
      if (r.isError) throw new Error(`${name} refused: ${r.text}`)
    }
    return { sessionId: 'sdk-setup' }
  }

// Made-up learner.
const script = (): Step[] => [
  turn('Hi! I’m here to get to know you before your first lesson.', [
    [
      'ask_question',
      {
        words: 'Here is the next one.',
        question: 'What are you studying?',
        options: ['IB', 'A-levels']
      }
    ]
  ]),
  turn('Great.', [
    [
      'note_profile',
      {
        programme: 'A-levels',
        programmeKind: 'a-level',
        stage: 'Year 13',
        subjects: [
          { name: 'Chemistry', level: 'A2', examDate: '2027-06-10', topic: 'chemistry' },
          { name: 'Biology', level: 'A2', topic: 'biology' }
        ]
      }
    ],
    [
      'ask_question',
      { words: 'Here is the next one.', question: 'How do you like things explained?' }
    ]
  ]),
  turn('', [
    ['note_profile', { persona: 'guided' }],
    [
      'setup_done',
      {
        summary:
          'Year 13 A-level student taking Chemistry and Biology at A2, exams from June 2027, likes worked examples first.'
      }
    ]
  ])
]

let db: Db
let dir: string
let sessions: SessionsRepo
let profile: ProfileRepo
let subjects: SubjectsRepo
let deadlines: DeadlinesRepo
let personas: PersonaLibrary
let updates: TurnUpdate[]
let svc: SetupService
let runner: TurnRunner

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  dir = mkdtempSync(join(tmpdir(), 'lc-setup-flow-'))
  const store = new Map<string, string>()
  const settings = {
    get: (k: string): string | null => store.get(k) ?? null,
    set: (k: string, v: string | null): void => {
      if (v === null) store.delete(k)
      else store.set(k, v)
    }
  }
  sessions = new SessionsRepo(db)
  profile = new ProfileRepo(db)
  subjects = new SubjectsRepo(db)
  deadlines = new DeadlinesRepo(db)
  personas = new PersonaLibrary({ dir, settings })
  updates = []
  // As in the app: every update goes to the window, and the setup service watches for the finish.
  const emit = (u: TurnUpdate): void => {
    updates.push(u)
    svc?.onUpdate(u)
  }
  runner = new TurnRunner({
    repo: sessions,
    backend: new ScriptedClaude(script()),
    emit,
    systemPrompt: 'LESSON SYSTEM',
    personas: { resolve: () => ({ persona: personas.resolve(null).persona }) },
    setup: makeSetupTools({ profile, personas, isRerun: () => false })
  })
  svc = setupService({
    profile,
    sessions,
    runner,
    addFile: async () => {
      throw new Error('no files in this run')
    },
    language: () => 'en',
    apply: () =>
      void applyProfile({
        profiles: profile,
        subjects,
        deadlines,
        personas,
        settings,
        catalog: CATALOG
      }),
    signInAddress: () => undefined,
    openExternal: () => undefined
  })
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** Lets the first turn, started in the background by setup:begin, finish. */
const idle = async (id: string): Promise<void> => {
  for (let i = 0; i < 100 && runner.isRunning(id); i++) await new Promise((r) => setTimeout(r, 5))
}

describe('first-run setup, start to finish', () => {
  it('a new install goes from setup to its subjects, a deadline and the app', async () => {
    expect(svc.status()).toEqual({ show: true, sessionId: null })

    const s = await svc.begin()
    await idle(s.id)
    expect(svc.status()).toEqual({ show: true, sessionId: s.id })
    const first = sessions.pendingCheck(s.id)!
    expect(first.kind).toBe('question')
    expect(first.options).toEqual(['IB', 'A-levels'])

    await runner.answer(s.id, first.id, { text: 'A-levels' })
    expect(profile.get()?.origin).toBe('in-progress')
    expect(updates.some((u) => u.kind === 'setup-done')).toBe(false)

    await runner.message(s.id, 'Worked examples first, please.')
    expect(updates.filter((u) => u.kind === 'setup-done')).toEqual([
      { sessionId: s.id, kind: 'setup-done', data: null }
    ])

    // The finish made his two subjects, a deadline for the dated exam, and his style.
    const mine = subjects.list().filter((x) => ['Chemistry', 'Biology'].includes(x.name))
    expect(mine.map((x) => x.name).sort()).toEqual(['Biology', 'Chemistry'])
    expect(deadlines.list()).toHaveLength(1)
    expect(deadlines.list()[0].due).toBe('2027-06-10')
    const card = profileView(profile, subjects)
    expect(card.subjects.map((x) => [x.name, x.level])).toEqual([
      ['Chemistry', 'A2'],
      ['Biology', 'A2']
    ])
    expect(card.subjects.every((x) => x.colour)).toBe(true)
    expect(card.examDate).toBe('2027-06-10')
    expect(card.persona).toBe('guided')

    // Setup is over: the next launch opens the app.
    expect(svc.status()).toEqual({ show: false, sessionId: null })
  })
})
