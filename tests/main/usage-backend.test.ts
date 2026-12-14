import { describe, expect, it, vi } from 'vitest'
import { withUsageLog } from '../../src/main/engine/usage-backend'
import {
  BackendError,
  type ModelBackend,
  type TurnRequest
} from '../../src/main/engine/model-backend'
import type { UsageCallRow, UsageRepo } from '../../src/main/db/usage-repo'
import type { Job } from '../../src/core/processes/claude-processes'

const request = (job: Job): TurnRequest => ({
  systemPrompt: 'SECRET PROMPT',
  text: 'SECRET QUESTION',
  images: [],
  resumeId: null,
  model: 'sonnet',
  effort: 'high',
  onText: () => undefined,
  onToolCall: async () => ({ text: '' }),
  job
})

function setup(
  inner: ModelBackend['runTurn'],
  percents: Array<number | null> = [null]
): { backend: ModelBackend; rows: UsageCallRow[] } {
  const rows: UsageCallRow[] = []
  const repo = { addCall: (r: UsageCallRow) => rows.push(r) } as unknown as UsageRepo
  let t = 1000
  let i = 0
  return {
    backend: withUsageLog(
      { runTurn: inner },
      {
        repo,
        weekPercent: () => percents[Math.min(i++, percents.length - 1)],
        now: () => (t += 250)
      }
    ),
    rows
  }
}

const lessonJob: Job = { kind: 'lesson', label: 'a lesson', sessionId: 'sess-1' }

describe('withUsageLog', () => {
  it('writes one row per run with its token totals', async () => {
    const { backend, rows } = setup(async () => ({
      sessionId: 'x',
      usage: { input: 1, cacheRead: 2, cacheWrite: 3, output: 4 },
      models: ['claude-sonnet']
    }))
    await backend.runTurn(request({ kind: 'side', label: 'side' }))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      job: 'side',
      model: 'claude-sonnet',
      effort: 'high',
      input: 1,
      cacheRead: 2,
      cacheWrite: 3,
      output: 4,
      ms: 250,
      error: null
    })
  })

  it('a failed run is recorded with its code and no message', async () => {
    const { backend, rows } = setup(async () => {
      throw new BackendError('quota', 'SECRET usage limit reached')
    })
    await expect(backend.runTurn(request(lessonJob))).rejects.toThrow('SECRET usage limit reached')
    expect(rows[0].error).toBe('quota')
    expect(rows[0].input).toBeNull()
    expect(JSON.stringify(rows)).not.toMatch(/SECRET/)
  })

  it('records the weekly percentage before and after', async () => {
    const { backend, rows } = setup(async () => ({ sessionId: 'x' }), [40, 43])
    await backend.runTurn(request(lessonJob))
    expect(rows[0].weekBefore).toBe(40)
    expect(rows[0].weekAfter).toBe(43)
  })

  it('only lesson runs carry a lesson id', async () => {
    const { backend, rows } = setup(async () => ({ sessionId: 'x' }))
    await backend.runTurn(request(lessonJob))
    await backend.runTurn(request({ kind: 'side', label: 's', sessionId: 'sess-1' }))
    expect(rows.map((r) => r.lesson)).toEqual(['sess-1', null])
  })

  it("a failing usage write never changes the turn's result or error", async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const boom = new BackendError('busy', 'x')
    const failing = (
      inner: ModelBackend['runTurn'],
      weekPercent: () => number | null
    ): ModelBackend =>
      withUsageLog(
        { runTurn: inner },
        {
          repo: {
            addCall: () => {
              throw new Error('disk full')
            }
          } as unknown as UsageRepo,
          weekPercent,
          now: () => 1
        }
      )
    const ok = failing(
      async () => ({ sessionId: 'x' }),
      () => null
    )
    await expect(ok.runTurn(request(lessonJob))).resolves.toEqual({ sessionId: 'x' })
    const bad = failing(
      async () => {
        throw boom
      },
      () => null
    )
    await expect(bad.runTurn(request(lessonJob))).rejects.toBe(boom)
    const noPercent = failing(
      async () => ({ sessionId: 'y' }),
      () => {
        throw new Error('no plan')
      }
    )
    await expect(noPercent.runTurn(request(lessonJob))).resolves.toEqual({ sessionId: 'y' })
    quiet.mockRestore()
  })
})
