import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { GraphRepo } from '../../src/main/db/graph-repo'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { LibraryRepo } from '../../src/main/db/library-repo'
import { GraphExtractor, EXTRACT_MODEL } from '../../src/main/engine/graph-extractor'
import { TurnRunner } from '../../src/main/engine/turn-runner'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'
import { BackendError } from '../../src/main/engine/model-backend'
import type { Session } from '../../src/core/types'
import { inLanguage } from '../../src/main/engine/language-backend'
import { languageLine } from '../../src/core/language/language-line'

class Fake implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private replies: Array<string | Error>) {}
  async runTurn(req: TurnRequest): Promise<{ sessionId: string }> {
    this.calls.push(req)
    const r = this.replies.shift()
    if (r === undefined) throw new Error('Fake: no reply left')
    if (r instanceof Error) throw r
    req.onText(r)
    return { sessionId: 'x' }
  }
}

const reply = (o: unknown): string => `\`\`\`json\n${JSON.stringify(o)}\n\`\`\``

let db: ReturnType<typeof openDatabase>
let graph: GraphRepo
let sessions: SessionsRepo
let lesson: Session

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  graph = new GraphRepo(db)
  sessions = new SessionsRepo(db)
  lesson = sessions.createSession('Distance from a point to a plane', 'sonnet')
  sessions.appendMessage(lesson.id, 'learner', lesson.goal)
  sessions.appendMessage(lesson.id, 'teacher', 'The distance is the projection of AP onto n.')
  sessions.updateSession(lesson.id, { phase: 'done' })
})

const make = (backend: ModelBackend): GraphExtractor =>
  new GraphExtractor({ graph, sessions, backend, emit: () => undefined, systemPrompt: 'EXTRACT' })

const twoIdeas = reply({
  propositions: [
    { key: 'p1', text: 'The normal of ax+by+cz=d is (a,b,c)' },
    { key: 'p2', text: 'Distance to a plane is |AP·n|/|n|' }
  ],
  chains: [{ premises: ['p1'], conclusion: 'p2' }]
})

describe('GraphExtractor', () => {
  it('a chat deleted while its ideas are being extracted leaves nothing behind', async () => {
    const backend: ModelBackend = {
      async runTurn(req) {
        sessions.deleteSession(lesson.id) // he deletes the chat while Claude is reading it
        req.onText(twoIdeas)
        return { sessionId: 'x' }
      }
    }
    await expect(make(backend).extractSession(lesson.id)).rejects.toThrow(/no longer exists/)
    expect(graph.list(0, 10).items).toHaveLength(0)
    expect(graph.getRun('session', lesson.id)).toBeNull()
    expect(
      (
        db.prepare('SELECT COUNT(*) AS n FROM provenance WHERE source_id = ?').get(lesson.id) as {
          n: number
        }
      ).n
    ).toBe(0)
  })

  it('extracts a finished lesson once, on haiku at low effort, toolless', async () => {
    const backend = new Fake([twoIdeas])
    const run = await make(backend).extractSession(lesson.id)
    expect(backend.calls[0].job.kind).toBe('graph') // every Claude run names its job
    expect(backend.calls[0]).toMatchObject({
      model: EXTRACT_MODEL,
      effort: 'low',
      toolless: true,
      systemPrompt: 'EXTRACT',
      resumeId: null
    })
    expect(EXTRACT_MODEL).toBe('haiku')
    expect(backend.calls[0].text).toContain('projection of AP onto n')
    expect(run).toMatchObject({ status: 'done', added: 2, reused: 0 })
    const ideas = graph.list(0, 10).items
    expect(ideas).toHaveLength(2)
    expect(graph.provenance(ideas[0].id)[0]).toMatchObject({ kind: 'session', sourceId: lesson.id })
    expect(graph.chainsFor(ideas[0].id)).toHaveLength(1)
  })

  it('running it again does nothing', async () => {
    const backend = new Fake([twoIdeas])
    const x = make(backend)
    await x.extractSession(lesson.id)
    const again = await x.extractSession(lesson.id)
    expect(backend.calls).toHaveLength(1)
    expect(again).toMatchObject({ status: 'done', added: 2 })
    expect(graph.list(0, 10).total).toBe(2)
  })

  it('shows Claude which matching ideas already have a name', async () => {
    const other = sessions.createSession('Projections', 'sonnet')
    const named = graph.addProposition('Projection of AP onto n is (AP·n)/|n|', {
      kind: 'session',
      sourceId: other.id
    }).id
    graph.setName(named, 'Projection onto a normal')
    const plain = graph.addProposition('The normal of a plane is perpendicular to it', {
      kind: 'session',
      sourceId: other.id
    }).id
    const backend = new Fake([reply({})])
    await make(backend).extractSession(lesson.id)
    expect(backend.calls[0].text).toContain(
      `${named}: [Projection onto a normal] Projection of AP onto n`
    )
    expect(backend.calls[0].text).toContain(`${plain}: The normal of a plane`)
  })

  it('reuses an idea it was shown instead of adding a copy', async () => {
    const other = sessions.createSession('Projections', 'sonnet')
    const old = graph.addProposition('Projection of AP onto n is (AP·n)/|n|', {
      kind: 'session',
      sourceId: other.id
    }).id
    const backend = new Fake([reply({ reuse: [{ key: 'r1', id: old }] })])
    const run = await make(backend).extractSession(lesson.id)
    expect(backend.calls[0].text).toContain(`${old}: Projection of AP onto n`)
    expect(run).toMatchObject({ added: 0, reused: 1 })
    expect(graph.list(0, 10).total).toBe(1)
    expect(graph.provenance(old).map((p) => p.sourceId)).toEqual([other.id, lesson.id])
  })

  it('never brings back an idea he deleted', async () => {
    const id = graph.addProposition('The normal of ax+by+cz=d is (a,b,c)', {
      kind: 'session',
      sourceId: 'old'
    }).id
    graph.deleteProposition(id)
    await make(new Fake([twoIdeas])).extractSession(lesson.id)
    expect(graph.list(0, 10).items.map((p) => p.text)).toEqual([
      'Distance to a plane is |AP·n|/|n|'
    ])
  })

  it('a bad reply fails the run, leaves the graph unchanged and says why', async () => {
    const run = await make(new Fake(['Sorry, nothing here.'])).extractSession(lesson.id)
    expect(run.status).toBe('failed')
    expect(run.error).toBeTruthy()
    expect(graph.list(0, 10).total).toBe(0)
    const busy = await make(new Fake([new BackendError('busy', 'overloaded')])).extractSession(
      lesson.id
    )
    expect(busy.error).toMatch(/overloaded/i)
  })

  it('lesson_done starts extraction when it is on, and not when he switched it off', async () => {
    const onLessonDone = vi.fn()
    const teach = sessions.createSession('Vectors', 'sonnet')
    sessions.appendMessage(teach.id, 'learner', 'Vectors')
    sessions.updateSession(teach.id, { phase: 'teaching', sdkSessionId: 'sdk' })
    const backend: ModelBackend = {
      runTurn: async (req) => {
        await req.onToolCall('lesson_done', { summary: 'You can now find distances.' })
        return { sessionId: 'sdk' }
      }
    }
    const runner = new TurnRunner({
      repo: sessions,
      backend,
      emit: () => undefined,
      systemPrompt: 'S',
      onLessonDone
    })
    await runner.message(teach.id, 'Thanks')
    expect(onLessonDone).toHaveBeenCalledWith(teach.id)

    const off = new Fake([twoIdeas])
    graph.setAutoExtract(false)
    expect(make(off).afterLesson(lesson.id)).toBeNull()
    expect(off.calls).toHaveLength(0)
    graph.setAutoExtract(true)
    await make(off).afterLesson(lesson.id)
    expect(off.calls).toHaveLength(1)
  })

  it('catches up lessons left mid-way after ten minutes with two answered checks', async () => {
    const old = (min: number): string => new Date(Date.now() - min * 60_000).toISOString()
    graph.markGraphStart(old(600))
    const left = sessions.createSession('Left mid-way', 'sonnet')
    const short = sessions.createSession('Too short', 'sonnet')
    for (const s of [left, short]) {
      sessions.appendMessage(s.id, 'learner', s.goal)
      sessions.appendMessage(s.id, 'teacher', 'Some teaching.')
      for (let i = 0; i < 2; i++) {
        const c = sessions.addCheck({
          sessionId: s.id,
          messageSeq: 2,
          kind: 'choice',
          prompt: 'Q',
          options: ['a', 'b'],
          correctIndex: 0
        })
        sessions.answerCheck(c.id, { choiceIndex: 0 }, 'correct')
      }
    }
    db.prepare('UPDATE sessions SET created_at = ?, updated_at = ? WHERE id = ?').run(
      old(80),
      old(45),
      left.id
    )
    db.prepare('UPDATE sessions SET created_at = ?, updated_at = ? WHERE id = ?').run(
      old(52),
      old(45),
      short.id
    )
    const backend = new Fake([twoIdeas, twoIdeas])
    await make(backend).catchUp()
    expect(backend.calls).toHaveLength(1)
    expect(backend.calls[0].text).toContain('Left mid-way')
  })

  it("adds a file's ideas with the file as their source", async () => {
    const library = new LibraryRepo(db)
    const f = library.upsertFile('/lib', { path: '/lib/Vectors.pdf', size: 1, mtimeMs: 1 })
    library.addPages(f, [
      { page: 1, text: 'A plane is fixed by a point and a normal vector.' },
      { page: 2, text: '' }
    ])
    library.setFileIndexed(f, 2)
    const backend = new Fake([twoIdeas])
    const x = new GraphExtractor({ graph, sessions, backend, emit: () => undefined, library })
    const r = await x.addFile(f)
    expect(r.run).toMatchObject({ kind: 'file', sourceId: String(f), status: 'done', added: 2 })
    expect(r.skippedPages).toBe(1)
    expect(backend.calls[0].text).toContain('Vectors.pdf')
    const id = graph.list(0, 1).items[0].id
    expect(graph.provenance(id)[0]).toMatchObject({ kind: 'file', label: 'Vectors.pdf' })
  })

  it('splits a long file into parts and stops after six', async () => {
    const library = new LibraryRepo(db)
    const f = library.upsertFile('/lib', { path: '/lib/Big.pdf', size: 1, mtimeMs: 1 })
    library.addPages(
      f,
      Array.from({ length: 100 }, (_, i) => ({ page: i + 1, text: 'word '.repeat(400) }))
    )
    library.setFileIndexed(f, 100)
    const backend = new Fake(Array.from({ length: 10 }, () => twoIdeas))
    await new GraphExtractor({ graph, sessions, backend, emit: () => undefined, library }).addFile(
      f
    )
    expect(backend.calls).toHaveLength(6)
  })

  it('a file that is not indexed yet says so instead of running', async () => {
    const library = new LibraryRepo(db)
    const f = library.upsertFile('/lib', { path: '/lib/New.pdf', size: 1, mtimeMs: 1 })
    const backend = new Fake([twoIdeas])
    await expect(
      new GraphExtractor({ graph, sessions, backend, emit: () => undefined, library }).addFile(f)
    ).rejects.toThrow(/not read yet/i)
    expect(backend.calls).toHaveLength(0)
  })

  it('a lesson extracted mid-way is extracted again when it ends', async () => {
    const backend = new Fake([twoIdeas, twoIdeas])
    const x = make(backend)
    await x.extractSession(lesson.id)
    sessions.appendMessage(lesson.id, 'teacher', 'And the shortest path is along the normal.')
    await x.extractSession(lesson.id)
    expect(backend.calls).toHaveLength(2)
    await x.extractSession(lesson.id)
    expect(backend.calls).toHaveLength(2)
  })

  it('a re-read is shown every idea the lesson already added, and may reuse any of them (2026-12-06)', async () => {
    // He saw a lesson worth about five ideas reach eight: each reading counted from zero.
    const backend = new Fake([twoIdeas])
    const x = make(backend)
    await x.extractSession(lesson.id)
    // An idea from this lesson that no search for the new part would find.
    const hidden = graph.addProposition('Zebra crossings are unrelated', {
      kind: 'session',
      sourceId: lesson.id
    }).id
    sessions.appendMessage(lesson.id, 'teacher', 'And the shortest path is along the normal.')
    backend['replies'].push(reply({ reuse: [{ key: 'r1', id: hidden }] }))
    const run = await x.extractSession(lesson.id)
    const text = backend.calls[1].text
    expect(text).toContain('This lesson already added 3 ideas')
    expect(text).toContain(`${hidden}: Zebra crossings are unrelated`)
    expect(text).toContain('The normal of ax+by+cz=d is (a,b,c)')
    expect(run).toMatchObject({ added: 0, reused: 1 })
  })

  it('a first reading has no such block', async () => {
    const backend = new Fake([twoIdeas])
    await make(backend).extractSession(lesson.id)
    expect(backend.calls[0].text).not.toContain('This lesson already added')
  })

  it('catch-up leaves lessons touched in the last half hour or before the graph existed', async () => {
    const old = (min: number): string => new Date(Date.now() - min * 60_000).toISOString()
    const mk = (title: string, created: number, updated: number): void => {
      const s = sessions.createSession(title, 'sonnet')
      sessions.appendMessage(s.id, 'learner', s.goal)
      sessions.appendMessage(s.id, 'teacher', 'Some teaching.')
      for (let i = 0; i < 2; i++) {
        const c = sessions.addCheck({
          sessionId: s.id,
          messageSeq: 2,
          kind: 'choice',
          prompt: 'Q',
          options: ['a', 'b'],
          correctIndex: 0
        })
        sessions.answerCheck(c.id, { choiceIndex: 0 }, 'correct')
      }
      db.prepare('UPDATE sessions SET created_at = ?, updated_at = ? WHERE id = ?').run(
        old(created),
        old(updated),
        s.id
      )
    }
    graph.markGraphStart(old(600))
    mk('Still open', 60, 5)
    mk('From before the graph', 2000, 1500)
    mk('Left an hour ago', 120, 60)
    const backend = new Fake([twoIdeas, twoIdeas, twoIdeas])
    await make(backend).catchUp()
    expect(backend.calls.map((c) => c.text.split('\n')[0])).toEqual(['Goal: Left an hour ago'])
  })

  describe('re-reading lessons that taught more (graph conciseness 2026-12-03)', () => {
    const ago = (min: number): string => new Date(Date.now() - min * 60_000).toISOString()
    const leftFor = (min: number): void => {
      db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(ago(min), lesson.id)
    }
    const lastSeq = (): number => sessions.listMessages(lesson.id).at(-1)!.seq

    it('re-reads a lesson that taught more after its reading, once, after he left it', async () => {
      const backend = new Fake([twoIdeas, twoIdeas, twoIdeas])
      const x = make(backend)
      await x.extractSession(lesson.id)
      for (let i = 0; i < 4; i++) sessions.appendMessage(lesson.id, 'teacher', `Pandas part ${i}.`)
      leftFor(45)
      await x.catchUp()
      expect(backend.calls).toHaveLength(2)
      expect(graph.getRun('session', lesson.id)!.upto).toBe(lastSeq())
      await x.catchUp()
      expect(backend.calls).toHaveLength(2)
    })

    it('leaves a lesson read up to its newest message', async () => {
      const backend = new Fake([twoIdeas, twoIdeas])
      const x = make(backend)
      await x.extractSession(lesson.id)
      leftFor(45)
      await x.catchUp()
      expect(backend.calls).toHaveLength(1)
    })

    it('leaves a lesson whose last reading failed (it waits for Retry)', async () => {
      const backend = new Fake([new Error('busy'), twoIdeas])
      const x = make(backend)
      await x.extractSession(lesson.id).catch(() => undefined)
      expect(graph.getRun('session', lesson.id)!.status).toBe('failed')
      sessions.appendMessage(lesson.id, 'teacher', 'More teaching.')
      leftFor(45)
      await x.catchUp()
      expect(backend.calls).toHaveLength(1)
    })

    it("doesn't load a lesson's messages unless it might re-read it", async () => {
      const backend = new Fake([new Error('busy'), twoIdeas])
      const x = make(backend)
      await x.extractSession(lesson.id).catch(() => undefined)
      leftFor(45)
      const read = vi.spyOn(sessions, 'listMessages')
      await x.catchUp()
      expect(read).not.toHaveBeenCalledWith(lesson.id)
    })

    it("doesn't load the messages of a lesson he was in a moment ago", async () => {
      const backend = new Fake([twoIdeas])
      const x = make(backend)
      await x.extractSession(lesson.id)
      leftFor(5)
      const read = vi.spyOn(sessions, 'listMessages')
      await x.catchUp()
      expect(read).not.toHaveBeenCalledWith(lesson.id)
    })

    it('waits while he may still be in the lesson', async () => {
      const backend = new Fake([twoIdeas, twoIdeas])
      const x = make(backend)
      await x.extractSession(lesson.id)
      sessions.appendMessage(lesson.id, 'teacher', 'More teaching.')
      leftFor(5)
      await x.catchUp()
      expect(backend.calls).toHaveLength(1)
    })
  })

  it('a file already added is not sent again', async () => {
    const library = new LibraryRepo(db)
    const f = library.upsertFile('/lib', { path: '/lib/Vectors.pdf', size: 1, mtimeMs: 1 })
    library.addPages(f, [{ page: 1, text: 'A plane is fixed by a point and a normal vector.' }])
    library.setFileIndexed(f, 1)
    const backend = new Fake([twoIdeas, twoIdeas])
    const x = new GraphExtractor({ graph, sessions, backend, emit: () => undefined, library })
    await x.addFile(f)
    const again = await x.addFile(f)
    expect(backend.calls).toHaveLength(1)
    expect(again.run.status).toBe('done')
  })
})

describe('earlier lessons', () => {
  it('counts and adds lessons from before the graph on request, skipping ones already in it', async () => {
    const old = (min: number): string => new Date(Date.now() - min * 60_000).toISOString()
    graph.markGraphStart(old(10))
    const early = sessions.createSession('From last week', 'sonnet')
    sessions.appendMessage(early.id, 'learner', early.goal)
    sessions.appendMessage(early.id, 'teacher', 'Some teaching about planes.')
    db.prepare('UPDATE sessions SET created_at = ?, updated_at = ? WHERE id = ?').run(
      old(9000),
      old(8000),
      early.id
    )
    db.prepare('UPDATE sessions SET created_at = ?, updated_at = ? WHERE id = ?').run(
      old(9000),
      old(8000),
      lesson.id
    )
    const x = make(new Fake([twoIdeas, twoIdeas]))
    expect(x.earlierLessons()).toBe(2)
    await x.addEarlierLessons()
    expect(graph.getRun('session', early.id)?.status).toBe('done')
    expect(graph.getRun('session', lesson.id)?.status).toBe('done')
    expect(x.earlierLessons()).toBe(0)
  })

  it('shows the extractor the areas, tags and suggested next ideas already in the graph', async () => {
    const a = graph.ensureArea('Mathematics')!
    const id = graph.addProposition('A plane has a normal vector', {
      kind: 'session',
      sourceId: lesson.id
    }).id
    graph.setIdeaFields(id, { areaId: a, tag: 'vectors' })
    graph.addNextIdea({ text: 'Distance between two skew lines', after: [id] }, null)
    const backend = new Fake([twoIdeas])
    await make(backend).extractSession(lesson.id)
    const text = backend.calls[0].text
    expect(text).toContain('Areas in the graph: Mathematics (1)')
    expect(text).toContain('Tags in use: vectors')
    expect(text).toMatch(
      /Suggested next ideas not yet learned:\n\d+: Distance between two skew lines/
    )
  })
})

describe('GraphExtractor in Russian', () => {
  it('keeps his English ideas, names and areas as they are, and adds new ones in Russian', async () => {
    const a = graph.ensureArea('Mathematics')!
    const old = graph.addProposition('A plane has a normal vector', {
      kind: 'session',
      sourceId: lesson.id
    }).id
    graph.setIdeaFields(old, { areaId: a })
    graph.setName(old, 'Plane normal')
    const fake = new Fake([
      reply({
        reuse: [{ key: 'r1', id: old, name: 'Нормаль плоскости' }],
        propositions: [
          { key: 'p1', text: 'Расстояние до плоскости равно |AP·n|/|n|', area: 'Mathematics' }
        ],
        chains: [{ premises: ['r1'], conclusion: 'p1' }]
      })
    ])
    await make(inLanguage(fake, () => 'ru')).extractSession(lesson.id)
    expect(fake.calls[0].systemPrompt).toBe(`EXTRACT\n\n${languageLine('ru')}`)
    const ideas = graph.allIdeas()
    const kept = ideas.find((i) => i.id === old)!
    expect(kept).toMatchObject({
      text: 'A plane has a normal vector',
      name: 'Plane normal',
      areaId: a
    })
    expect(ideas.find((i) => i.id !== old)).toMatchObject({
      text: 'Расстояние до плоскости равно |AP·n|/|n|',
      areaId: a
    })
    expect(graph.areas().map((x) => x.name)).toEqual(['Mathematics'])
  })
})
