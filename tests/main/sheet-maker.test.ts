import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { SheetMaker } from '../../src/main/engine/sheet-maker'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'
import { makeI18n } from '../../src/shared/i18n'
import { setMainI18n } from '../../src/main/language/i18n'

// A made-up lesson.
let repo: SessionsRepo
let id: string
beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
  const s = repo.createSession('Numpy and pandas for ML', 'opus')
  id = s.id
  repo.appendMessage(id, 'teacher', 'transform returns one value per row.')
})

const backend = (reply: string, calls: TurnRequest[]): ModelBackend => ({
  async runTurn(req) {
    calls.push(req)
    req.onText(reply)
    return { sessionId: 'x' }
  }
})

describe('SheetMaker', () => {
  it('writes one page on the lesson’s model, without tools, and keeps it', async () => {
    const calls: TurnRequest[] = []
    const maker = new SheetMaker({
      repo,
      backend: backend('# NumPy & pandas\n\n- transform keeps every row', calls)
    })
    const sheet = await maker.make(id)
    expect(sheet.markdown).toContain('transform keeps every row')
    expect(calls[0]).toMatchObject({ model: 'opus', toolless: true, resumeId: null })
    expect(calls[0].job).toMatchObject({ kind: 'sheet', sessionId: id })
    expect(calls[0].text).toContain('transform returns one value per row.')
    expect(repo.getSheet(id)?.markdown).toBe(sheet.markdown)
  })

  it('making it again replaces the old one; an empty reply keeps the old one', async () => {
    await new SheetMaker({ repo, backend: backend('# First version of the sheet', []) }).make(id)
    await new SheetMaker({ repo, backend: backend('# Second version of the sheet', []) }).make(id)
    expect(repo.getSheet(id)?.markdown).toBe('# Second version of the sheet')
    await expect(new SheetMaker({ repo, backend: backend(' ', []) }).make(id)).rejects.toThrow()
    expect(repo.getSheet(id)?.markdown).toBe('# Second version of the sheet')
  })
})

describe('SheetMaker in Russian (Russian version 2026-12-03)', () => {
  afterEach(() => setMainI18n(makeI18n('en')))

  it('names its job and says an empty sheet failed in Russian', async () => {
    setMainI18n(makeI18n('ru'))
    const calls: TurnRequest[] = []
    await new SheetMaker({ repo, backend: backend('# Конспект урока', calls) }).make(id)
    expect(calls[0].job.label).toBe('конспект к уроку «Numpy and pandas for ML»')
    await expect(new SheetMaker({ repo, backend: backend(' ', []) }).make(id)).rejects.toThrow(
      'Конспект пришёл пустым. Попробуйте ещё раз.'
    )
  })
})
