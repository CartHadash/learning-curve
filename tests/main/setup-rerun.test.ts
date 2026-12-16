import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { ProfileRepo } from '../../src/main/db/profile-repo'
import type { ModelBackend, TurnRequest, TurnResult } from '../../src/main/engine/model-backend'
import { TurnRunner } from '../../src/main/engine/turn-runner'
import { makeSetupTools } from '../../src/main/setup/setup-tools'
import { rerunIds, setupService, type SetupDeps } from '../../src/main/setup/setup-ipc'
import { emptyProfile, mergeProfile } from '../../src/core/profile/profile'
import { SubjectsRepo } from '../../src/main/db/subjects-repo'
import { DeadlinesRepo } from '../../src/main/db/deadlines-repo'
import { applyProfile } from '../../src/main/setup/apply-profile'
import { CATALOG } from '../../src/core/subjects/catalog'
import { personaLibrary } from '../fixtures/persona-library'

/** Stands in for Claude: each turn asks what has changed, or (once told to) finishes setup. */
class FakeBackend implements ModelBackend {
  calls: TurnRequest[] = []
  finish = false
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    this.calls.push(req)
    if (this.finish) {
      req.onText('Thanks, that is all I need.')
      const done = await req.onToolCall('setup_done', {
        summary: 'An IB DP2 student taking Physics HL, with nothing new since last time.'
      })
      if (!done.endTurn) throw new Error('setup_done should end the turn')
    } else {
      req.onText('Hello again. What has changed?')
      await req.onToolCall('ask_question', {
        words: 'Here is the next one.',
        question: 'What has changed?'
      })
    }
    return { sessionId: `sdk-${this.calls.length}` }
  }
}

const { lib: personas } = personaLibrary()

let db: Db
let sessions: SessionsRepo
let profile: ProfileRepo
let applied: number

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  sessions = new SessionsRepo(db)
  profile = new ProfileRepo(db)
  applied = 0
  rerunIds.clear()
})

/** The real runner with setup's tools, as the app wires them. */
const realRunner = (backend: ModelBackend): TurnRunner =>
  new TurnRunner({
    repo: sessions,
    backend,
    emit: () => undefined,
    systemPrompt: 'LESSON SYSTEM',
    personas: { resolve: () => ({ persona: personas.resolve(null).persona }) },
    setup: makeSetupTools({ profile, personas, isRerun: (id) => rerunIds.has(id) })
  })

/** The setup service as the app wires it, with `runner` standing in where a test needs one. */
const service = (
  runner: SetupDeps['runner'],
  over: Partial<SetupDeps> = {}
): ReturnType<typeof setupService> =>
  setupService({
    profile,
    sessions,
    runner,
    addFile: async () => 1,
    language: () => 'en',
    apply: () => void applied++,
    signInAddress: () => undefined,
    openExternal: () => undefined,
    ...over
  })

/** A runner that only records what it was asked to do. */
const recorder = (): SetupDeps['runner'] & { started: string[]; stopped: string[] } => {
  const started: string[] = []
  const stopped: string[] = []
  const running = new Set<string>()
  return {
    started,
    stopped,
    start: vi.fn(async (id: string) => {
      started.push(id)
      running.add(id)
    }),
    isRunning: (id: string) => running.has(id),
    stopAndWait: async (id: string) => {
      stopped.push(id)
      running.delete(id)
    },
    retry: vi.fn(async () => undefined)
  }
}

const known = (): ReturnType<typeof emptyProfile> =>
  mergeProfile(emptyProfile(), {
    programme: 'IB Diploma',
    programmeKind: 'ib',
    stage: 'DP2',
    subjects: [{ name: 'Physics', level: 'HL' }],
    summary: 'An IB DP2 student taking Physics HL.'
  })

const setupCount = (): unknown =>
  db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE kind = 'setup'").get()

describe('Run setup again', () => {
  it('Run setup again starts a new conversation and keeps the old one', async () => {
    const old = sessions.createSetup({ model: 'sonnet', language: 'en' })
    sessions.appendMessage(old.id, 'teacher', 'What are you studying?')
    sessions.appendMessage(old.id, 'learner', 'IB, Physics HL.')
    profile.save(known(), 'setup')
    const runner = recorder()
    const svc = service(runner)

    const s = await svc.rerun()
    expect(s.kind).toBe('setup')
    expect(s.model).toBe('sonnet')
    expect(s.id).not.toBe(old.id)
    expect(setupCount()).toEqual({ n: 2 })
    // The old conversation is kept as it was.
    expect(sessions.listMessages(old.id).map((m) => m.markdown)).toEqual([
      'What are you studying?',
      'IB, Physics HL.'
    ])
    // The click is his: the new conversation's first turn starts, flagged as a rerun.
    expect(runner.started).toEqual([s.id])
    expect(rerunIds.has(s.id)).toBe(true)
    expect(rerunIds.has(old.id)).toBe(false)
    // His profile and the app's gate are untouched: setup doesn't take over the app next launch.
    expect(profile.get()?.origin).toBe('setup')
    expect(svc.status()).toEqual({ show: false, sessionId: null })
    // Coming back to it (sign-in, or the window again) never starts its first turn twice.
    await svc.begin({ sessionId: s.id })
    expect(runner.started).toEqual([s.id])
  })

  it("the rerun's first turn carries the profile", async () => {
    profile.save(known(), 'existing')
    const backend = new FakeBackend()
    const runner = realRunner(backend)
    const svc = service(runner)

    const s = await svc.rerun()
    await vi.waitFor(() => expect(sessions.listMessages(s.id).length).toBeGreaterThan(0))
    expect(backend.calls).toHaveLength(1)
    const first = backend.calls[0].text
    expect(first).toContain('Here is what you already know about them, as JSON:')
    expect(first).toContain('"programme":"IB Diploma"')
    expect(first).toContain('"name":"Physics"')
    expect(first).toContain('Ask what has changed.')
    // The summary, worded for the teacher, is left out.
    expect(first).not.toContain('An IB DP2 student taking Physics HL.')

    // A brand-new setup (not a rerun) is handed no profile.
    const fresh = sessions.createSetup({ model: 'sonnet', language: 'en' })
    await runner.start(fresh.id)
    expect(backend.calls[1].text).not.toContain('already know about them')
  })

  it('a rerun on an existing install hands Claude his live subjects, and applying changes none', async () => {
    // His install from before setup: the migration's row knows IB and no subjects.
    const subjects = new SubjectsRepo(db)
    const deadlines = new DeadlinesRepo(db)
    subjects.seed(CATALOG)
    subjects.setRemoved('spanish-b-sl', true)
    subjects.addTrack('Guitar')
    profile.save(
      mergeProfile(emptyProfile(), { programme: 'IB Diploma', programmeKind: 'ib' }),
      'existing'
    )
    const rows = subjects.listAll()
    const backend = new FakeBackend()
    const runner = realRunner(backend)
    const s = await service(runner, { liveSubjects: () => subjects.subjects() }).rerun()
    await vi.waitFor(() => expect(backend.calls).toHaveLength(1))

    const live = subjects.subjects()
    const saved = profile.get()!
    expect(saved.origin).toBe('existing')
    expect(saved.profile.subjects.map((x) => x.subjectId)).toEqual(live.map((r) => r.id))
    expect(saved.profile.subjects.map((x) => x.name)).toEqual(live.map((r) => r.name))
    expect(saved.profile.subjects.some((x) => x.subjectId === 'spanish-b-sl')).toBe(false)
    // A learning track has no level of its own.
    expect(saved.profile.subjects.find((x) => x.name === 'Guitar')?.level).toBeNull()
    const first = backend.calls[0].text
    for (const r of live) expect(first).toContain(`"subjectId":"${r.id}"`)

    // Applying right after (Skip, or a finish with nothing changed) touches no subject row.
    applyProfile({
      profiles: profile,
      subjects,
      deadlines,
      personas,
      settings: { get: () => null, set: () => undefined },
      catalog: CATALOG
    })
    expect(subjects.listAll()).toEqual(rows)
    expect(deadlines.list()).toEqual([])
    await vi.waitFor(() => expect(runner.isRunning(s.id)).toBe(false))

    // A profile that already has subjects is left as it was.
    profile.save(known(), 'existing')
    await service(recorder(), { liveSubjects: () => subjects.subjects() }).rerun()
    expect(profile.get()!.profile).toEqual(known())
  })

  it('finishing a rerun keeps an existing install existing', async () => {
    // An install from before setup stays one (its catalogue keeps seeding at launch); a finished
    // setup stays finished; a skipped one is now set up.
    const cases = [
      ['existing', 'existing'],
      ['setup', 'setup'],
      ['skipped', 'setup']
    ] as const
    for (const [origin, after] of cases) {
      profile.save(known(), origin)
      const backend = new FakeBackend()
      const runner = realRunner(backend)
      const s = await service(runner).rerun()
      await vi.waitFor(() => expect(backend.calls).toHaveLength(1))
      await vi.waitFor(() => expect(runner.isRunning(s.id)).toBe(false))
      backend.finish = true
      await runner.message(s.id, 'Nothing has changed.')
      expect(profile.get()?.profile.summary).toBe(
        'An IB DP2 student taking Physics HL, with nothing new since last time.'
      )
      expect(profile.get()?.origin).toBe(after)
    }
  })

  it('skipping a rerun keeps the profile he already had', async () => {
    for (const origin of ['existing', 'setup'] as const) {
      profile.save(known(), origin)
      const before = profile.get()!.profile
      const runner = recorder()
      const svc = service(runner)
      const s = await svc.rerun()

      await svc.skip()
      // The running turn is stopped first, and the profile he had is left as it was.
      expect(runner.stopped).toEqual([s.id])
      expect(profile.get()?.origin).toBe(origin)
      expect(profile.get()?.profile).toEqual(before)
      expect(svc.status().show).toBe(false)
    }
    // Only a setup never finished becomes skipped.
    profile.save(known(), 'in-progress')
    await service(recorder()).skip()
    expect(profile.get()?.origin).toBe('skipped')
  })
})
