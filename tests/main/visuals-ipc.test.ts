import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { keepActivity } from '../../src/main/visuals/visuals-ipc'

let repo: SessionsRepo
let id: string
const message = (run: string, replays: number): unknown => ({
  type: 'lc-visual-activity',
  run,
  activity: { replays }
})

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
  const s = repo.createSession('Goal', 'sonnet')
  id = repo.addDemo({ sessionId: s.id, messageSeq: 1, title: 'T', brief: 'b' }).id
})

describe('keeping what he did in a visual', () => {
  it('only for a finished visual, and only a message that checks out', () => {
    expect(keepActivity(repo, { id, message: message('r1', 1) })).toBe(false) // still building
    repo.updateDemo(id, { status: 'done', html: '<p></p>' })
    expect(keepActivity(repo, { id: 'nope', message: message('r1', 1) })).toBe(false)
    expect(keepActivity(repo, { id, message: { type: 'lc-visual-height' } })).toBe(false)
    expect(keepActivity(repo, null)).toBe(false)
    expect(repo.getDemoAnswers(id)).toBeNull()
    expect(keepActivity(repo, { id, message: message('r1', 1) }, 5)).toBe(true)
    expect(repo.getDemo(id)!.tried).toBe(true)
  })

  it('keeps each opening as its own run, a later message of a run replacing its earlier one', () => {
    repo.updateDemo(id, { status: 'done', html: '<p></p>' })
    keepActivity(repo, { id, message: message('r1', 1) }, 1)
    keepActivity(repo, { id, message: message('r1', 2) }, 2)
    keepActivity(repo, { id, message: message('r2', 1) }, 3)
    const kept = JSON.parse(repo.getDemoAnswers(id)!)
    expect(
      kept.runs.map((r: { run: string; activity: { replays: number } }) => [
        r.run,
        r.activity.replays
      ])
    ).toEqual([
      ['r1', 2],
      ['r2', 1]
    ])
  })
})
