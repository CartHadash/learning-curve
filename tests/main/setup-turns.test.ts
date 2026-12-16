import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { ProfileRepo } from '../../src/main/db/profile-repo'
import {
  BackendError,
  type ModelBackend,
  type TurnRequest,
  type TurnResult
} from '../../src/main/engine/model-backend'
import { TurnRunner } from '../../src/main/engine/turn-runner'
import { makeSetupTools } from '../../src/main/setup/setup-tools'
import { SETUP_TOOLS } from '../../src/core/engine/tool-schemas'
import { emptyProfile, mergeProfile } from '../../src/core/profile/profile'
import { personaLibrary } from '../fixtures/persona-library'
import type { TurnUpdate } from '../../src/shared/ipc'
import type { Session } from '../../src/core/types'

type Step = (req: TurnRequest) => Promise<TurnResult>

/** Stands in for Claude: replays scripted turns and records what each request carried. */
class FakeBackend implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private script: Step[]) {}
  push(...steps: Step[]): void {
    this.script.push(...steps)
  }
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    this.calls.push(req)
    const step = this.script.shift()
    if (!step) throw new Error('FakeBackend: no scripted step left')
    return step(req)
  }
}

/** A turn that says something, makes the given tool calls in order, and ends. */
const turn =
  (text: string, calls: Array<[string, unknown]>, sdk = 'sdk-setup'): Step =>
  async (req) => {
    req.onText(text)
    for (const [name, args] of calls) {
      const r = await req.onToolCall(name, args)
      results.push({ name, ...r })
    }
    return { sessionId: sdk }
  }

const question = (q: string, options?: string[]): [string, unknown] => [
  'ask_question',
  { words: 'Here is the next one.', question: q, ...(options ? { options } : {}) }
]

let db: Db
let sessions: SessionsRepo
let profile: ProfileRepo
let updates: TurnUpdate[]
let results: Array<{ name: string; text: string; isError?: boolean }>
let rerun: boolean
const { lib: personas } = personaLibrary()

const makeRunner = (backend: ModelBackend): TurnRunner =>
  new TurnRunner({
    repo: sessions,
    backend,
    emit: (u) => updates.push(u),
    systemPrompt: 'LESSON SYSTEM',
    personas: { resolve: () => ({ persona: personas.resolve(null).persona }) },
    setup: makeSetupTools({
      profile,
      personas,
      isRerun: () => rerun,
      fileName: (id) => ({ 12: 'Chemistry syllabus.pdf', 13: 'Physics guide.pdf' })[id] ?? null
    })
  })

const newSetup = (language: 'en' | 'ru' = 'en'): Session =>
  sessions.createSetup({ model: 'sonnet', language })

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  sessions = new SessionsRepo(db)
  profile = new ProfileRepo(db)
  updates = []
  results = []
  rerun = false
})

describe('the setup conversation', () => {
  it('a setup turn offers only the setup tools on Sonnet', async () => {
    const s = newSetup()
    const backend = new FakeBackend([turn('Hi! What are you studying?', [question('What?')])])
    await makeRunner(backend).start(s.id)

    const req = backend.calls[0]
    expect(req.tools).toEqual(SETUP_TOOLS)
    expect(req.model).toBe('sonnet')
    expect(req.job.kind).toBe('setup')
    expect(req.job.sessionId).toBe(s.id)
    expect(req.systemPrompt).not.toContain('LESSON SYSTEM')
    // No persona block: the setup prompt is the whole system prompt.
    expect(req.systemPrompt).not.toContain('<persona>')
    expect(req.systemPrompt).not.toContain('Teaching persona:')
    expect(req.text).toContain("The learner's language: en.")
    expect(req.text).toContain('guided')
    expect(sessions.pendingCheck(s.id)?.kind).toBe('question')
    // Setup has no goal, so no empty learner message is stored.
    expect(sessions.listMessages(s.id).map((m) => m.role)).toEqual(['teacher'])
  })

  it('note_profile saves the profile as in-progress', async () => {
    const s = newSetup('ru')
    const backend = new FakeBackend([
      turn('Отлично.', [
        [
          'note_profile',
          {
            programme: 'IB Diploma',
            programmeKind: 'ib',
            subjects: [{ name: 'Physics', level: 'HL' }]
          }
        ],
        question('Когда экзамены?')
      ])
    ])
    await makeRunner(backend).start(s.id)

    expect(results[0].isError).toBeFalsy()
    // With a subject saved nothing more is needed to finish, so nothing is listed as missing:
    // the optional parts are never handed to Claude as gaps to fill (no interrogation).
    expect(results[0].text).toBe('Saved.')
    const stored = profile.get()!
    expect(stored.origin).toBe('in-progress')
    expect(stored.profile.programme).toBe('IB Diploma')
    expect(stored.profile.subjects.map((x) => [x.name, x.level])).toEqual([['Physics', 'HL']])
    // The language of the conversation is stored with the first save.
    expect(stored.profile.language).toBe('ru')
  })

  it('before any subject, note_profile says only that a subject is still needed', async () => {
    const s = newSetup()
    const backend = new FakeBackend([
      turn('', [['note_profile', { programme: 'A-levels' }], question('What do you study?')])
    ])
    await makeRunner(backend).start(s.id)
    expect(results[0].isError).toBeFalsy()
    expect(results[0].text).toMatch(/^Saved\. /)
    expect(results[0].text).toMatch(/subject/)
    for (const word of ['topic', 'exam', 'goal', 'hours', 'hard', 'explanations', 'style', 'stage'])
      expect(results[0].text).not.toContain(word)
  })

  it('note_profile refuses a persona that does not exist', async () => {
    const s = newSetup()
    const backend = new FakeBackend([
      turn('', [['note_profile', { persona: 'nobody' }], question('Which style?')])
    ])
    await makeRunner(backend).start(s.id)
    expect(results[0].isError).toBe(true)
    expect(profile.get()).toBeNull()
  })

  it('setup_done before any subject is refused and the turn goes on', async () => {
    const s = newSetup()
    const backend = new FakeBackend([
      turn('Let us start.', [
        ['setup_done', { summary: 'A learner we know nothing about yet, so far nothing at all.' }],
        question('What do you study?')
      ])
    ])
    await makeRunner(backend).start(s.id)

    expect(results[0].isError).toBe(true)
    expect(results[0].text).toMatch(/subject/)
    expect(results[1].isError).toBeFalsy()
    expect(sessions.getTurnState(s.id).status).toBe('idle')
    expect(sessions.pendingCheck(s.id)?.kind).toBe('question')
    expect(updates.some((u) => u.kind === 'setup-done')).toBe(false)
    expect(profile.get()?.origin).not.toBe('setup')
  })

  it('setup_done emits setup-done only after the turn is saved', async () => {
    const s = newSetup()
    const summary =
      'Studies IB Physics HL with exams in May 2027 and likes worked examples before theory.'
    const backend = new FakeBackend([
      turn('', [question('What do you study?')]),
      turn('Here is what I have.', [
        ['note_profile', { subjects: [{ name: 'Physics', level: 'HL' }] }],
        ['setup_done', { summary }]
      ])
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    await runner.message(s.id, 'Physics HL')

    const done = results.find((r) => r.name === 'setup_done')!
    expect(done).toEqual({
      name: 'setup_done',
      text: 'Saved. Show nothing more; the summary card is on screen.',
      endTurn: true
    })
    const stored = profile.get()!
    expect(stored.origin).toBe('setup')
    expect(stored.profile.summary).toBe(summary)

    const kinds = updates.map((u) => u.kind)
    const at = kinds.indexOf('setup-done')
    expect(at).toBeGreaterThan(-1)
    expect(kinds.filter((k) => k === 'setup-done')).toHaveLength(1)
    expect(updates[at]).toEqual({ sessionId: s.id, kind: 'setup-done', data: null })
    // The turn's final state (idle) reaches the window before the card's signal does.
    const lastState = kinds.lastIndexOf('state', at)
    expect(lastState).toBeGreaterThan(-1)
    expect(updates[lastState].data).toMatchObject({ status: 'idle' })
    expect(sessions.getSession(s.id)!.sdkSessionId).toBe('sdk-setup')
    // The session stays where it was, so corrections still work.
    expect(sessions.getSession(s.id)!.phase).toBe('probing')
  })

  it('a failed setup_done turn emits nothing and undoes its text', async () => {
    const s = newSetup()
    profile.save(mergeProfile(emptyProfile(), { subjects: [{ name: 'Physics' }] }), 'in-progress')
    const backend = new FakeBackend([
      async (req) => {
        req.onText('Done!')
        await req.onToolCall('setup_done', {
          summary: 'Studies physics and wants to understand it rather than memorise it.'
        })
        throw new Error('network down')
      }
    ])
    await makeRunner(backend).start(s.id)
    expect(sessions.getTurnState(s.id).status).toBe('error')
    expect(updates.some((u) => u.kind === 'setup-done')).toBe(false)
    expect(sessions.listMessages(s.id)).toEqual([])
    // Setup is not finished: the next launch still shows it, and nothing of the summary is kept.
    const stored = profile.get()!
    expect(stored.origin).toBe('in-progress')
    expect(stored.profile.summary).toBeNull()
    expect(profile.needsSetup()).toBe(true)
  })

  it('a failed setup turn keeps why it failed, so the page can say a plan is needed', async () => {
    const s = newSetup()
    const backend = new FakeBackend([
      async () => {
        throw new BackendError('quota', 'billing_error')
      }
    ])
    await makeRunner(backend).start(s.id)
    const state = sessions.getTurnState(s.id)
    expect(state.status).toBe('error')
    expect(state.errorCode).toBe('quota')
    // Any other failure keeps its own code, and a turn that works clears it.
    backend.push(async () => {
      throw new Error('fetch failed')
    })
    await makeRunner(backend).retry(s.id)
    expect(sessions.getTurnState(s.id).errorCode).toBe('network')
    backend.push(turn('Hi!', [question('What do you study?')]))
    await makeRunner(backend).retry(s.id)
    expect(sessions.getTurnState(s.id)).not.toHaveProperty('errorCode')
  })

  it('a correction after setup_done reaches Claude and can finish again', async () => {
    const s = newSetup()
    const backend = new FakeBackend([
      turn('', [
        ['note_profile', { subjects: [{ name: 'Physics', level: 'HL' }] }],
        ['setup_done', { summary: 'Studies IB Physics at higher level and likes examples first.' }]
      ]),
      turn('Fixed.', [
        ['note_profile', { subjects: [{ name: 'Physics', level: 'SL' }] }],
        [
          'setup_done',
          { summary: 'Studies IB Physics at standard level and likes examples first.' }
        ]
      ])
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    await runner.message(s.id, 'Physics is SL')

    expect(backend.calls[1].text).toContain('Physics is SL')
    expect(backend.calls[1].resumeId).toBe('sdk-setup')
    expect(backend.calls[1].tools).toEqual(SETUP_TOOLS)
    expect(results.every((r) => !r.isError)).toBe(true)
    expect(updates.filter((u) => u.kind === 'setup-done')).toHaveLength(2)
    const stored = profile.get()!
    expect(stored.profile.subjects.map((x) => x.level)).toEqual(['SL'])
    expect(stored.profile.summary).toMatch(/standard level/)
    expect(stored.origin).toBe('setup')
  })

  it('a correction saved after the card applies at once, without another setup_done', async () => {
    const s = newSetup()
    const backend = new FakeBackend([
      turn('', [
        ['note_profile', { subjects: [{ name: 'Physics', level: 'HL' }] }],
        question('Anything else?')
      ]),
      turn('', [
        ['setup_done', { summary: 'Studies IB Physics at higher level and likes examples first.' }]
      ]),
      // Claude answers the correction with note_profile and a sentence, no setup_done.
      turn('Got it, Physics is SL now.', [
        ['note_profile', { subjects: [{ name: 'Physics', level: 'SL' }] }]
      ])
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    // Before the card, a save refreshes nothing.
    expect(updates.some((u) => u.kind === 'setup-done')).toBe(false)
    await runner.message(s.id, 'That is all')
    expect(updates.filter((u) => u.kind === 'setup-done')).toEqual([
      { sessionId: s.id, kind: 'setup-done', data: null }
    ])
    updates = []
    await runner.message(s.id, 'Physics is SL')

    expect(profile.get()!.profile.subjects.map((x) => x.level)).toEqual(['SL'])
    const kinds = updates.map((u) => u.kind)
    const at = kinds.indexOf('setup-done')
    expect(at).toBeGreaterThan(-1)
    // The same signal as setup_done's, marked as a correction (no second finish to record),
    // sent only once the turn is saved.
    expect(updates[at]).toEqual({ sessionId: s.id, kind: 'setup-done', data: { correction: true } })
    expect(updates[kinds.lastIndexOf('state', at)].data).toMatchObject({ status: 'idle' })
    expect(profile.get()!.origin).toBe('setup')
  })

  it('a correction turn that fails refreshes nothing', async () => {
    profile.save(
      mergeProfile(emptyProfile(), { subjects: [{ name: 'Physics', level: 'HL' }] }),
      'setup'
    )
    const s = newSetup()
    const backend = new FakeBackend([
      async (req) => {
        await req.onToolCall('note_profile', { subjects: [{ name: 'Physics', level: 'SL' }] })
        throw new Error('network down')
      }
    ])
    await makeRunner(backend).message(s.id, 'Physics is SL')
    expect(sessions.getTurnState(s.id).status).toBe('error')
    expect(updates.some((u) => u.kind === 'setup-done')).toBe(false)
  })

  it('in a rerun, saves refresh the card only once that conversation has finished', async () => {
    rerun = true
    profile.save(
      mergeProfile(emptyProfile(), { subjects: [{ name: 'Chemistry', level: 'A2' }] }),
      'setup'
    )
    const s = newSetup()
    const backend = new FakeBackend([
      turn('', [['note_profile', { goals: 'Top grades' }], question('Anything else?')]),
      turn('', [['setup_done', { summary: 'Takes A-level Chemistry and wants top grades.' }]]),
      turn('Noted.', [['note_profile', { goals: 'An A*' }]])
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    expect(updates.some((u) => u.kind === 'setup-done')).toBe(false)
    await runner.message(s.id, 'Nothing else')
    await runner.message(s.id, 'Actually, an A*')
    expect(updates.filter((u) => u.kind === 'setup-done').map((u) => u.data)).toEqual([
      null,
      { correction: true }
    ])
  })

  it('resumes the unfinished setup conversation', async () => {
    const s = newSetup()
    await makeRunner(new FakeBackend([turn('Hello.', [question('What do you study?')])])).start(
      s.id
    )

    // The app restarts: a new runner over the same database.
    const backend = new FakeBackend([turn('Nice.', [question('Which level?')], 'sdk-2')])
    const runner = makeRunner(backend)
    const latest = sessions.latestSetup()!
    expect(latest.id).toBe(s.id)
    await runner.message(latest.id, 'Physics')

    expect(backend.calls[0].resumeId).toBe('sdk-setup')
    expect(backend.calls[0].text).toContain('Physics')
    // Not the first turn any more: no language line or profile again, the persona list still.
    expect(backend.calls[0].text).not.toContain("The learner's language")
    expect(backend.calls[0].text).toContain('guided')
    expect(sessions.getSession(s.id)!.sdkSessionId).toBe('sdk-2')
  })

  it('a rerun hands Claude the current profile on the first turn', async () => {
    rerun = true
    profile.save(
      mergeProfile(emptyProfile(), {
        programme: 'A-levels',
        programmeKind: 'a-level',
        subjects: [{ name: 'Chemistry', level: 'A2' }],
        summary: 'SECRET SUMMARY TEXT'
      }),
      'setup'
    )
    const s = newSetup()
    const backend = new FakeBackend([
      turn('', [question('What has changed?')]),
      turn('', [['note_profile', { goals: 'Top grades' }], question('Anything else?')])
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)

    const first = backend.calls[0].text
    expect(first).toContain('Here is what you already know about them, as JSON:')
    expect(first).toContain('"programme":"A-levels"')
    expect(first).toContain('Chemistry')
    expect(first).not.toContain('SECRET SUMMARY TEXT')
    expect(first).toContain('Ask what has changed.')

    await runner.message(s.id, 'I dropped nothing')
    expect(backend.calls[1].text).not.toContain('as JSON')

    // A save during a rerun keeps the origin it had until setup_done.
    expect(profile.get()!.origin).toBe('setup')
  })

  it('every turn tells Claude the files added during setup, by id, so it can link them', async () => {
    const s = newSetup()
    const backend = new FakeBackend([
      turn('', [question('What do you study?')]),
      turn('', [
        ['note_profile', { files: [{ fileId: 12, subject: 'Chemistry' }] }],
        question('Anything else?')
      ])
    ])
    const runner = makeRunner(backend)
    await runner.start(s.id)
    expect(backend.calls[0].text).not.toContain('Files they added')

    // He drops two files (setup:add-file keeps them in the profile, not linked yet).
    profile.save(
      mergeProfile(profile.get()?.profile ?? emptyProfile(), {
        files: [
          { fileId: 12, subject: null },
          { fileId: 13, subject: 'Physics' }
        ]
      }),
      'in-progress'
    )
    await runner.message(s.id, "I've added Chemistry syllabus.pdf.")
    const header = backend.calls[1].text
    expect(header).toContain('file 12: Chemistry syllabus.pdf (not linked to a subject yet)')
    expect(header).toContain('file 13: Physics guide.pdf (subject: Physics)')
    expect(results.find((r) => r.name === 'note_profile')?.isError).toBeFalsy()
    expect(profile.get()!.profile.files).toContainEqual({ fileId: 12, subject: 'Chemistry' })
  })

  it('a lesson never offers the setup tools', async () => {
    const s = sessions.createSession('Vectors', 'sonnet')
    const backend = new FakeBackend([
      async (req) => {
        const r = await req.onToolCall('note_profile', { goals: 'x' })
        results.push({ name: 'note_profile', ...r })
        await req.onToolCall('ask_question', { words: 'Here is the next one.', question: 'Level?' })
        return { sessionId: 'sdk-l' }
      }
    ])
    await makeRunner(backend).start(s.id)
    expect(backend.calls[0].tools).not.toContain('note_profile')
    expect(backend.calls[0].tools).not.toContain('setup_done')
    expect(backend.calls[0].job.kind).toBe('lesson')
    expect(results[0].isError).toBe(true)
    expect(profile.get()).toBeNull()
  })
})
