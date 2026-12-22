/**
 * IPC for the Subjects screen: his subjects and topic lists, and edits to them.
 */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import type { SubjectsRepo } from '../db/subjects-repo'
import { recurring } from '../../core/marks/topic-stats'
import type { MarksRepo } from '../db/marks-repo'
import type { GraphRepo } from '../db/graph-repo'
import { isRealDate, localDate } from '../../core/common/dates'
import { tMain } from '../language/i18n'
import { proficiency } from '../../core/subjects/proficiency'
import { addSubject, removeSubject, type SubjectListDeps } from './subject-list'

/** A real day, or a plain error (an impossible date like 31 February is refused). */
const realDate = (s: string): string => {
  if (!isRealDate(s)) throw new Error(tMain('main.data.subjects.real_date'))
  return s
}

/** Today on his Mac, as YYYY-MM-DD. */
const today = (): string => localDate()

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

/** The fields these handlers read; each has its own whole-sentence error in both languages. */
type Field = 'topic' | 'name' | 'subject' | 'area' | 'component' | 'date' | 'session'

const text = (v: unknown, what: Field): string => {
  if (typeof v !== 'string' || !v.trim())
    throw new Error(tMain(`main.data.subjects.missing_${what}`))
  if (v.length > 300) throw new Error(tMain(`main.data.subjects.too_long_${what}`))
  return v
}

export function registerSubjectsHandlers(deps: { subjects: SubjectsRepo; marks: MarksRepo }): void {
  const { subjects, marks } = deps
  handle('subjects:list', () =>
    subjects.subjects().map((s) => ({ ...s, topics: subjects.topics(s.id) }))
  )
  handle('subjects:rename-topic', (p) =>
    subjects.renameTopic(text(p?.id, 'topic'), text(p?.name, 'name'))
  )
  handle('subjects:add-topic', (p) =>
    subjects.addTopic(text(p?.subjectId, 'subject'), text(p?.area, 'area'), text(p?.name, 'name'))
  )
  handle('subjects:remove-topic', (p) => subjects.removeTopic(text(p?.id, 'topic')))
  handle('subjects:proficiency', (p) =>
    subjects.topicEvidence(text(p?.subjectId, 'subject')).map(proficiency)
  )
  handle('boundaries:get', (p) => subjects.boundaries(text(p?.subjectId, 'subject')))
  handle('boundaries:set', (p) => {
    if (!Array.isArray(p?.lower)) throw new Error(tMain('main.data.subjects.missing_boundaries'))
    subjects.setBoundary(
      text(p.subjectId, 'subject'),
      text(p.component, 'component'),
      p.lower.map(Number)
    )
    return subjects.boundaries(p.subjectId)
  })
  handle('marks:subject', (p) => {
    const subjectId = text(p?.subjectId, 'subject')
    return {
      results: marks.results(subjectId),
      assessments: marks.assessments(subjectId),
      notes: marks.notes().filter((n) => subjects.topic(n.topicId)?.subjectId === subjectId)
    }
  })
  handle('marks:topics', (p) => {
    const subjectId = text(p?.subjectId, 'subject')
    const overall = subjects.boundaries(subjectId).find((b) => b.component === 'overall')
    return marks.topicTable(
      subjectId,
      today(),
      (id) => subjects.topicUnderstood(id),
      overall?.lower ?? null
    )
  })
  handle('marks:recurring', (p) =>
    recurring(marks.mistakes(typeof p?.subjectId === 'string' ? p.subjectId : null), today())
  )
  handle('marks:add-school', (p) => {
    const subjectId = text(p?.subjectId, 'subject')
    if (!subjects.subject(subjectId)) throw new Error(tMain('main.data.subjects.choose_subject'))
    const struggled = Array.isArray(p.struggled)
      ? p.struggled.filter(
          (t): t is string => typeof t === 'string' && subjects.topic(t)?.subjectId === subjectId
        )
      : []
    const id = marks.addSchoolResult({
      subjectId,
      name: text(p.name, 'name').slice(0, 120),
      date: realDate(text(p.date, 'date')),
      got: Number(p.got),
      max: Number(p.max),
      struggled,
      note: typeof p.note === 'string' ? p.note.slice(0, 1000) : null
    })
    return { id }
  })
  handle('marks:delete-result', (p) => {
    if (typeof p?.id !== 'number') throw new Error(tMain('main.data.subjects.choose_paper'))
    marks.deleteResult(p.id)
  })
  handle('tags:get', (p) => subjects.tags(text(p?.sessionId, 'session')))
  handle('tags:set', (p) => {
    const sessionId = text(p?.sessionId, 'session')
    if (!Array.isArray(p.tags) || p.tags.length > 3)
      throw new Error(tMain('main.data.subjects.up_to_three'))
    subjects.setTags(
      sessionId,
      p.tags.map((t) => ({
        subjectId: text(t?.subjectId, 'subject'),
        topicId: t?.topicId === null ? null : text(t?.topicId, 'topic')
      }))
    )
    return subjects.tags(sessionId)
  })
  handle('tags:confirm', (p) => {
    const sessionId = text(p?.sessionId, 'session')
    subjects.confirmTags(sessionId)
    return subjects.tags(sessionId)
  })
  handle('tracks:add', (p) => subjects.addTrack(text(p?.name, 'name')))
}

/** Adding and removing a subject from the Subjects page. */
export function registerSubjectListHandlers(deps: SubjectListDeps): void {
  handle('subjects:add', (p) => ({
    id: addSubject(deps, text(p?.name, 'name'), typeof p?.level === 'string' ? p.level : null)
  }))
  handle('subjects:remove', (p) => removeSubject(deps, text(p?.id, 'subject')))
  handle('subjects:redraft', async (p) => ({
    ok: (await deps.redraft?.(text(p?.id, 'subject'))) === 'drafted'
  }))
}

/** The lessons a practice session's ideas came from, so it can start with their tags. */
export function lessonsOf(graph: GraphRepo, ideaIds: number[]): string[] {
  const lessons = new Set<string>()
  for (const id of ideaIds)
    for (const p of graph.provenance(id)) if (p.kind === 'session') lessons.add(p.sourceId)
  return [...lessons]
}
