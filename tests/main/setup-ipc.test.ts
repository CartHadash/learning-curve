import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { ProfileRepo } from '../../src/main/db/profile-repo'
import { PLANS_URL, setupService, type SetupService } from '../../src/main/setup/setup-ipc'
import { emptyProfile } from '../../src/core/profile/profile'
import type { Language } from '../../src/shared/i18n'

let db: Db
let sessions: SessionsRepo
let profile: ProfileRepo
let started: string[]
let stopped: string[]
let retried: string[]
let running: Set<string>
/** Messages he typed while a turn was running, sent as a new turn when it ends. */
let queue: string[]
let addFile: ReturnType<typeof vi.fn<(path: string) => Promise<number>>>
let applied: number
let opened: string[]
let address: string | undefined
let language: Language
let svc: SetupService

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  sessions = new SessionsRepo(db)
  profile = new ProfileRepo(db)
  started = []
  stopped = []
  retried = []
  running = new Set()
  queue = []
  addFile = vi.fn(async () => 7)
  applied = 0
  opened = []
  address = undefined
  language = 'en'
  // The runner as setup sees it. `stop` (signal only) is kept beside `stopAndWait` so a skip
  // that only signalled would let the queued turn run, as it did before (review I1).
  const runner = {
    start: vi.fn(async (id: string) => {
      started.push(id)
      running.add(id)
    }),
    isRunning: (id: string) => running.has(id),
    // Like the runner: stopping only signals. The turn ends a moment later, and a message
    // still queued then goes out as a new turn, here one that finishes setup.
    stop: (id: string) => {
      stopped.push(id)
      setTimeout(() => {
        running.delete(id)
        if (!queue.length) return
        queue = []
        profile.save(profile.get()?.profile ?? emptyProfile(), 'setup')
        svc.onUpdate({ sessionId: id, kind: 'setup-done', data: null })
      }, 5)
    },
    stopAndWait: async (id: string) => {
      queue = []
      stopped.push(id)
      await new Promise((r) => setTimeout(r, 5))
      running.delete(id)
    },
    retry: vi.fn(async (id: string) => {
      retried.push(id)
    })
  }
  svc = setupService({
    profile,
    sessions,
    runner,
    addFile: (path) => addFile(path),
    language: () => language,
    apply: () => void applied++,
    signInAddress: () => address,
    openExternal: (url) => void opened.push(url)
  })
})

describe('setup:status', () => {
  it('shows setup on a new install, with no conversation yet', () => {
    expect(svc.status()).toEqual({ show: true, sessionId: null })
  })

  it('names the unfinished setup conversation', () => {
    const s = sessions.createSetup({ model: 'sonnet', language: 'en' })
    expect(svc.status()).toEqual({ show: true, sessionId: s.id })
  })

  it('never shows setup once the profile is finished or skipped', () => {
    profile.save(emptyProfile(), 'existing')
    expect(svc.status()).toEqual({ show: false, sessionId: null })
    profile.save(emptyProfile(), 'skipped')
    expect(svc.status().show).toBe(false)
  })
})

describe('setup:begin', () => {
  it('setup:begin resumes the unfinished setup session', async () => {
    const s = sessions.createSetup({ model: 'sonnet', language: 'en' })
    sessions.appendMessage(s.id, 'teacher', 'Hi! What are you studying?')
    const got = await svc.begin()
    expect(got.id).toBe(s.id)
    const count = db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE kind = 'setup'").get()
    expect(count).toEqual({ n: 1 })
    // It is already under way: no second first turn.
    expect(started).toEqual([])
  })

  it('starts a new Sonnet conversation in the app language, and its first turn', async () => {
    language = 'ru'
    const got = await svc.begin()
    expect(got.kind).toBe('setup')
    expect(got.model).toBe('sonnet')
    expect(got.title).toBe(sessions.createSetup({ model: 'sonnet', language: 'ru' }).title)
    expect(started).toEqual([got.id])
  })

  it('Continue restarts the first turn of a conversation that has none, but only once', async () => {
    const s = sessions.createSetup({ model: 'sonnet', language: 'en' })
    await svc.begin({ retry: true })
    await svc.begin({ retry: true })
    expect(started).toEqual([s.id])
  })

  it('resuming at launch never starts or retries a turn by itself', async () => {
    const empty = sessions.createSetup({ model: 'sonnet', language: 'en' })
    await svc.begin({ sessionId: empty.id })
    expect(started).toEqual([])
    sessions.appendMessage(empty.id, 'teacher', 'Hi!')
    sessions.setTurnState({
      sessionId: empty.id,
      status: 'error',
      error: 'Stopped.',
      errorCode: 'stopped',
      pendingCheckId: null
    })
    const got = await svc.begin({ sessionId: empty.id })
    expect(got.id).toBe(empty.id)
    expect(retried).toEqual([])
    expect(started).toEqual([])
  })

  it('comes back to the conversation it left, even once setup has finished', async () => {
    const s = sessions.createSetup({ model: 'sonnet', language: 'en' })
    sessions.appendMessage(s.id, 'teacher', 'Here is what I have.')
    profile.save(emptyProfile(), 'setup')
    const got = await svc.begin({ sessionId: s.id, retry: true })
    expect(got.id).toBe(s.id)
    const count = db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE kind = 'setup'").get()
    expect(count).toEqual({ n: 1 })
  })

  it('never takes a lesson for the setup conversation', async () => {
    const lesson = sessions.createSession('Vectors', 'sonnet')
    const got = await svc.begin({ sessionId: lesson.id })
    expect(got.id).not.toBe(lesson.id)
    expect(got.kind).toBe('setup')
  })

  it('picks up a later turn that failed, so coming back from sign-in carries on', async () => {
    const s = sessions.createSetup({ model: 'sonnet', language: 'en' })
    sessions.appendMessage(s.id, 'teacher', 'Hi! What are you studying?')
    sessions.setTurnState({
      sessionId: s.id,
      status: 'error',
      error: 'Signed out',
      errorCode: 'signed-out',
      pendingCheckId: null
    })
    await svc.begin({ retry: true })
    expect(retried).toEqual([s.id])
    expect(started).toEqual([])
    // A conversation that is fine is left alone.
    sessions.setTurnState({ sessionId: s.id, status: 'idle', pendingCheckId: null })
    await svc.begin({ retry: true })
    expect(retried).toEqual([s.id])
  })

  it('starts afresh when the profile is already finished', async () => {
    const old = sessions.createSetup({ model: 'sonnet', language: 'en' })
    profile.save(emptyProfile(), 'setup')
    const got = await svc.begin()
    expect(got.id).not.toBe(old.id)
  })
})

describe('setup:skip', () => {
  it('saves the profile as skipped, keeping what is known, and applies it', async () => {
    const p = emptyProfile()
    p.programme = 'A-levels'
    profile.save(p, 'in-progress')
    await svc.skip()
    expect(profile.get()).toMatchObject({ origin: 'skipped', profile: { programme: 'A-levels' } })
    expect(applied).toBe(1)
    expect(svc.status().show).toBe(false)
  })

  it('works with no profile at all', async () => {
    await svc.skip()
    expect(profile.get()?.origin).toBe('skipped')
  })

  it('stops a setup turn still running before saving', async () => {
    const s = sessions.createSetup({ model: 'sonnet', language: 'en' })
    running.add(s.id)
    const order: string[] = []
    const save = profile.save.bind(profile)
    profile.save = (p, o) => {
      order.push(`save:${o}:${running.has(s.id) ? 'running' : 'stopped'}`)
      return save(p, o)
    }
    await svc.skip()
    expect(stopped).toEqual([s.id])
    expect(order).toEqual(['save:skipped:stopped'])
    expect(applied).toBe(1)
  })

  it('a message queued behind the stopped turn never runs after the skip', async () => {
    const s = sessions.createSetup({ model: 'sonnet', language: 'en' })
    running.add(s.id)
    queue = ['Physics is SL']
    await svc.skip()
    await new Promise((r) => setTimeout(r, 30))
    expect(profile.get()?.origin).toBe('skipped')
    expect(applied).toBe(1)
  })
})

describe('setup:add-file', () => {
  it("adds the file to the library and to setup's own list, keeping the origin", async () => {
    const p = emptyProfile()
    p.programme = 'A-levels'
    profile.save(p, 'in-progress')
    const got = await svc.addFile('/Users/sam/Documents/Chemistry syllabus.pdf')
    expect(addFile).toHaveBeenCalledWith('/Users/sam/Documents/Chemistry syllabus.pdf')
    expect(got).toEqual({ fileId: 7, name: 'Chemistry syllabus.pdf' })
    expect(profile.get()).toMatchObject({
      origin: 'in-progress',
      profile: { programme: 'A-levels', files: [{ fileId: 7, subject: null }] }
    })
  })

  it('starts the profile when there is none yet, and never forgets a subject already given', async () => {
    await svc.addFile('/tmp/guide.pdf')
    expect(profile.get()?.origin).toBe('in-progress')
    const stored = profile.get()!
    stored.profile.files = [{ fileId: 7, subject: 'Chemistry' }]
    profile.save(stored.profile, 'in-progress')
    await svc.addFile('/tmp/guide.pdf')
    expect(profile.get()?.profile.files).toEqual([{ fileId: 7, subject: 'Chemistry' }])
  })

  it('passes on a file the library refuses, saving nothing', async () => {
    addFile.mockRejectedValueOnce(new Error('Only PDFs, code or text files'))
    await expect(svc.addFile('/tmp/photo.png')).rejects.toThrow('Only PDFs')
    expect(profile.get()).toBeNull()
  })
})

describe('setup:open', () => {
  it("opens Claude's plans page", () => {
    svc.open('plans')
    expect(opened).toEqual([PLANS_URL])
    expect(PLANS_URL.startsWith('https://')).toBe(true)
  })

  it('opens the sign-in address only when it is https', () => {
    svc.open('sign-in')
    address = 'file:///etc/passwd'
    svc.open('sign-in')
    address = 'javascript:alert(1)'
    svc.open('sign-in')
    expect(opened).toEqual([])
    address = 'https://claude.ai/oauth/authorize?x=1'
    svc.open('sign-in')
    expect(opened).toEqual(['https://claude.ai/oauth/authorize?x=1'])
  })

  it('ignores anything else', () => {
    svc.open('https://evil.example' as never)
    expect(opened).toEqual([])
  })
})

describe('finishing', () => {
  it('applies the profile when a setup conversation finishes, and only then', () => {
    svc.onUpdate({ sessionId: 's', kind: 'state', data: null })
    expect(applied).toBe(0)
    svc.onUpdate({ sessionId: 's', kind: 'setup-done', data: null })
    expect(applied).toBe(1)
    // A correction saved after the card applies the same way.
    svc.onUpdate({ sessionId: 's', kind: 'setup-done', data: { correction: true } })
    expect(applied).toBe(2)
  })
})
