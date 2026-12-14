import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { GraphRepo } from '../../src/main/db/graph-repo'

let db: ReturnType<typeof openDatabase>
let repo: SessionsRepo
let graph: GraphRepo

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
  graph = new GraphRepo(db)
})

const count = (table: string, where = '1'): number =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get() as { n: number }).n

describe('archiving chats', () => {
  it('archives and unarchives a chat without counting it as lesson activity', () => {
    const s = repo.createSession('NumPy basics', 'sonnet')
    const archived = repo.setArchived(s.id, true)
    expect(archived.archivedAt).toEqual(expect.any(String))
    expect(archived.updatedAt).toBe(s.updatedAt)
    const back = repo.setArchived(s.id, false)
    expect(back.archivedAt).toBeNull()
    expect(back.updatedAt).toBe(s.updatedAt)
  })

  it('new chats are not archived', () => {
    expect(repo.createSession('NumPy basics', 'sonnet').archivedAt).toBeNull()
  })
})

describe('chats still in play', () => {
  it('leaves archived chats out of the ones offered to continue', () => {
    const a = repo.createSession('NumPy basics', 'sonnet')
    const b = repo.createSession('Text types', 'sonnet')
    repo.setArchived(b.id, true)
    expect(repo.listActiveSessions().map((s) => s.id)).toEqual([a.id])
    expect(repo.listSessions()).toHaveLength(2)
  })
})

describe('deleting chats', () => {
  it('forgets the chat’s graph runs, so no Retry is left for a chat that is gone', () => {
    const s = repo.createSession('NumPy basics', 'sonnet')
    graph.startRun('session', s.id)
    graph.failRun('session', s.id, 'Claude is busy.')
    repo.deleteSession(s.id)
    expect(graph.getRun('session', s.id)).toBeNull()
  })

  it('removes the chat with its messages, checks and summary sheet', () => {
    const s = repo.createSession('NumPy basics', 'sonnet')
    const other = repo.createSession('Text types', 'sonnet')
    const msg = repo.appendMessage(s.id, 'teacher', 'A slice is a view.')
    repo.appendMessage(other.id, 'teacher', 'Keep me.')
    repo.addCheck({ sessionId: s.id, messageSeq: msg.seq, kind: 'math', prompt: 'Why?' })
    repo.saveSheet(s.id, '# Summary')

    repo.deleteSession(s.id)

    expect(repo.getSession(s.id)).toBeNull()
    expect(count('messages', `session_id = '${s.id}'`)).toBe(0)
    expect(count('checks', `session_id = '${s.id}'`)).toBe(0)
    expect(repo.getSheet(s.id)).toBeNull()
    expect(repo.listMessages(other.id)).toHaveLength(1)
  })

  it('keeps the graph ideas the chat taught, dropping only their link to it', () => {
    const s = repo.createSession('NumPy basics', 'sonnet')
    const other = repo.createSession('More NumPy', 'sonnet')
    const idea = graph.addProposition('Basic slices are views that share memory', {
      kind: 'session',
      sourceId: s.id
    })
    graph.addProposition('Basic slices are views that share memory', {
      kind: 'session',
      sourceId: other.id
    })

    repo.deleteSession(s.id)

    expect(graph.allIdeas().map((i) => i.id)).toContain(idea.id)
    expect(count('provenance', `source_id = '${s.id}'`)).toBe(0)
    expect(count('provenance', `source_id = '${other.id}'`)).toBe(1)
  })
})
