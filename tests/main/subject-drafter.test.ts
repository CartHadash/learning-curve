import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { CATALOG } from '../../src/core/subjects/catalog'
import { SubjectsRepo } from '../../src/main/db/subjects-repo'
import { SubjectDrafter, type DraftLibrary } from '../../src/main/setup/subject-drafter'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'

type Step = (req: TurnRequest) => Promise<{ sessionId: string }>
class Fake implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private script: Step[]) {}
  async runTurn(req: TurnRequest): Promise<{ sessionId: string }> {
    this.calls.push(req)
    const s = this.script.shift()
    if (!s) throw new Error('no step')
    return s(req)
  }
}

const AREAS = {
  areas: [
    {
      code: 'A',
      name: 'Mechanics',
      topics: [
        { code: 'A1', name: 'Kinematics' },
        { code: 'A2', name: 'Forces' }
      ]
    },
    { code: 'B', name: 'Waves', topics: [{ code: 'B1', name: 'Oscillations' }] }
  ]
}

const page = (n: number): { page: number; text: string } => ({ page: n, text: `text ${n}` })
function library(): { calls: string[]; lib: DraftLibrary } {
  const calls: string[] = []
  return {
    calls,
    lib: {
      search: async (_q: string, _l: number, ids?: number[]) => {
        calls.push(`search:${ids?.join(',') ?? 'all'}`)
        return { hits: [], unindexed: [] }
      },
      read: async (id: number, pages: number[]) => {
        calls.push(`read:${id}:${pages.join(',')}`)
        return { name: 'Syllabus.pdf', pages: pages.map(page) }
      },
      contents: (id: number) => {
        calls.push(`contents:${id}`)
        return { name: 'Syllabus.pdf', outline: [], source: null }
      },
      view: async () => null
    }
  }
}

let subjects: SubjectsRepo
let drafter: (backend: ModelBackend, lib?: DraftLibrary) => SubjectDrafter

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  subjects = new SubjectsRepo(db)
  subjects.create({
    id: 'physics',
    name: 'Physics',
    short: 'Phys',
    level: 'HL',
    colour: '#123456',
    grading: 'numeric',
    draft: true
  })
  drafter = (backend, lib) =>
    new SubjectDrafter({
      backend,
      library: lib,
      subjects,
      programme: () => ({ programme: 'IB Diploma', stage: 'Year 2' })
    })
})

describe('SubjectDrafter', () => {
  it("drafts from Claude's knowledge when there is no file", async () => {
    const backend = new Fake([
      async (req) => {
        const r = await req.onToolCall('save_topics', AREAS)
        expect(r.isError).toBeFalsy()
        return { sessionId: 's' }
      }
    ])
    const out = await drafter(backend).draft({ subjectId: 'physics', fileId: null })
    expect(out).toBe('drafted')
    const req = backend.calls[0]
    expect(req.tools).toEqual(['save_topics'])
    expect(req.model).toBe('haiku')
    expect(req.job.kind).toBe('subject-draft')
    expect(req.text).toContain('Physics')
    expect(req.text).toContain('IB Diploma')
    expect(subjects.topics('physics').map((t) => t.name)).toEqual([
      'Kinematics',
      'Forces',
      'Oscillations'
    ])
  })

  it("reads only the subject's own file", async () => {
    const { lib, calls } = library()
    let refused = ''
    const backend = new Fake([
      async (req) => {
        expect(req.tools).toEqual(['book_contents', 'search_library', 'read_pages', 'save_topics'])
        await req.onToolCall('search_library', { query: 'topics' })
        await req.onToolCall('book_contents', { file: 7 })
        refused = (await req.onToolCall('read_pages', { file: 9, pages: '1' })).text
        await req.onToolCall('read_pages', { file: 7, pages: '2-3' })
        await req.onToolCall('save_topics', AREAS)
        return { sessionId: 's' }
      }
    ])
    await drafter(backend, lib).draft({ subjectId: 'physics', fileId: 7 })
    expect(calls).toEqual(['search:7', 'contents:7', 'read:7:2,3'])
    expect(refused).toContain('file 7')
  })

  it('stops reading after 20 pages', async () => {
    const { lib, calls } = library()
    const texts: string[] = []
    const backend = new Fake([
      async (req) => {
        for (const p of ['1-5', '6-10', '11-15', '16-20', '21-25'])
          texts.push((await req.onToolCall('read_pages', { file: 7, pages: p })).text)
        await req.onToolCall('save_topics', AREAS)
        return { sessionId: 's' }
      }
    ])
    await drafter(backend, lib).draft({ subjectId: 'physics', fileId: 7 })
    expect(calls).toHaveLength(4)
    expect(texts[4]).toBe('That is 20 pages; draft from what you have read.')
  })

  it('saves the topics as drafts and keeps edited ones', async () => {
    const mine = subjects.addTopic('physics', 'A', 'My own topic') // edited
    const first = new Fake([
      async (req) => {
        await req.onToolCall('save_topics', AREAS)
        return { sessionId: 's' }
      }
    ])
    await drafter(first).draft({ subjectId: 'physics', fileId: null })
    const second = new Fake([
      async (req) => {
        await req.onToolCall('save_topics', {
          areas: [{ code: 'C', name: 'Fields', topics: [{ code: 'C1', name: 'Gravity' }] }]
        })
        return { sessionId: 's' }
      }
    ])
    await drafter(second).draft({ subjectId: 'physics', fileId: null })
    const topics = subjects.topics('physics')
    expect(topics.map((t) => t.name).sort()).toEqual(['Gravity', 'My own topic'])
    expect(topics.find((t) => t.name === 'Gravity')?.draft).toBe(true)
    expect(topics.find((t) => t.id === mine.id)?.edited).toBe(true)
    expect(topics.find((t) => t.name === 'Gravity')?.areaName).toBe('Fields')
  })

  it('a run without save_topics fails quietly', async () => {
    subjects.addTopic('physics', 'A', 'Kept')
    const backend = new Fake([async () => ({ sessionId: 's' })])
    expect(await drafter(backend).draft({ subjectId: 'physics', fileId: null })).toBe('failed')
    expect(subjects.topics('physics').map((t) => t.name)).toEqual(['Kept'])
    const boom = new Fake([
      async () => {
        throw new Error('offline')
      }
    ])
    expect(await drafter(boom).draft({ subjectId: 'physics', fileId: null })).toBe('failed')
  })

  it('leaves a catalogue subject alone', async () => {
    subjects.seed(CATALOG)
    const cat = CATALOG.find((c) => c.topics.length > 0)!
    const before = subjects.topics(cat.id).map((t) => t.id)
    const backend = new Fake([
      async (req) => {
        await req.onToolCall('save_topics', AREAS)
        return { sessionId: 's' }
      }
    ])
    expect(await drafter(backend).draft({ subjectId: cat.id, fileId: null })).toBe('failed')
    expect(await drafter(backend).draft({ subjectId: 'nope', fileId: null })).toBe('failed')
    expect(backend.calls).toHaveLength(0)
    expect(subjects.topics(cat.id).map((t) => t.id)).toEqual(before)
    expect(() => subjects.replaceDraftTopics(cat.id, AREAS.areas)).toThrow()
  })

  it('refuses a badly shaped list and lets the model try again', async () => {
    let first = ''
    const backend = new Fake([
      async (req) => {
        first = (await req.onToolCall('save_topics', { areas: [] })).text
        await req.onToolCall('save_topics', AREAS)
        return { sessionId: 's' }
      }
    ])
    expect(await drafter(backend).draft({ subjectId: 'physics', fileId: null })).toBe('drafted')
    expect(first).toContain('Invalid save_topics')
  })

  it('queues jobs and runs them one at a time', async () => {
    let running = 0
    let peak = 0
    const step: Step = async (req) => {
      running++
      peak = Math.max(peak, running)
      await new Promise((r) => setTimeout(r, 5))
      await req.onToolCall('save_topics', AREAS)
      running--
      return { sessionId: 's' }
    }
    const backend = new Fake([step, step])
    subjects.create({
      id: 'chem',
      name: 'Chemistry',
      short: 'Chem',
      level: 'SL',
      colour: '#654321',
      grading: 'numeric',
      draft: true
    })
    const d = drafter(backend)
    d.queue([
      { subjectId: 'physics', fileId: null },
      { subjectId: 'chem', fileId: null }
    ])
    await d.idle()
    expect(peak).toBe(1)
    expect(subjects.topics('chem').length).toBe(3)
  })
})

describe('a topic list that never came (0.3.1)', () => {
  it('is found again, asked for once however often he presses, and tells the screens', async () => {
    let told = 0
    const backend = new Fake([
      async () => {
        throw new Error('no key')
      },
      async (req) => {
        await req.onToolCall('save_topics', AREAS)
        return { sessionId: 's' }
      }
    ])
    const d = new SubjectDrafter({
      backend,
      subjects,
      programme: () => ({ programme: null, stage: null }),
      onDrafted: () => told++
    })
    const job = { subjectId: 'physics', fileId: null }
    expect(await d.request(job)).toBe('failed')
    expect(subjects.undrafted().map((s) => s.id)).toEqual(['physics'])
    expect(await Promise.all([d.request(job), d.request(job)])).toEqual(['drafted', 'drafted'])
    expect(backend.calls).toHaveLength(2)
    expect(told).toBe(1)
    expect(subjects.undrafted()).toEqual([])
    // A list he emptied himself is his choice.
    for (const t of subjects.topics('physics')) subjects.removeTopic(t.id)
    expect(subjects.undrafted()).toEqual([])
  })
})
