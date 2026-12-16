import { describe, expect, it } from 'vitest'
import { inLanguage } from '../../src/main/engine/language-backend'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'
import type { JobKind } from '../../src/core/processes/claude-processes'
import { languageLine } from '../../src/core/language/language-line'
import cuePrompt from '../../src/main/engine/prompts/cue.md?raw'
import type { Language } from '../../src/shared/i18n'

const PROMPT = 'You teach one step at a time.'

function setup(lng: { current: Language }): { backend: ModelBackend; seen: TurnRequest[] } {
  const seen: TurnRequest[] = []
  const inner: ModelBackend = {
    async runTurn(req) {
      seen.push(req)
      return { sessionId: 'x' }
    }
  }
  return { backend: inLanguage(inner, () => lng.current), seen }
}

const request = (kind: JobKind): TurnRequest => ({
  systemPrompt: PROMPT,
  text: 'Hello',
  images: [],
  resumeId: null,
  model: 'haiku',
  onText: () => undefined,
  onToolCall: async () => ({ text: '' }),
  job: { kind, label: kind }
})

const SPEAKING: JobKind[] = ['lesson', 'side', 'demo', 'graph', 'paper-mark', 'compact', 'sheet']
/** Jobs that rework his existing ideas: Russian around them, but no idea is translated. */
const KEEPING: JobKind[] = ['tidy', 'name']
const ENGLISH_ONLY: JobKind[] = ['paper-write', 'paper-import', 'file-label', 'file-read']

describe('inLanguage', () => {
  it('in English every request goes through untouched', async () => {
    const { backend, seen } = setup({ current: 'en' })
    for (const kind of [...SPEAKING, ...KEEPING, ...ENGLISH_ONLY]) {
      const req = request(kind)
      await backend.runTurn(req)
      expect(seen.at(-1)).toBe(req)
    }
  })

  it('in Russian every call he reads ends with the language paragraph', async () => {
    const { backend, seen } = setup({ current: 'ru' })
    for (const kind of SPEAKING) {
      await backend.runTurn(request(kind))
      expect(seen.at(-1)!.systemPrompt).toBe(`${PROMPT}\n\n${languageLine('ru')}`)
    }
  })

  it('tidy-up and naming keep each idea in its own language', async () => {
    const { backend, seen } = setup({ current: 'ru' })
    for (const kind of KEEPING) {
      await backend.runTurn(request(kind))
      expect(seen.at(-1)!.systemPrompt).toBe(`${PROMPT}\n\n${languageLine('ru', 'keep')}`)
    }
  })

  it('a cue job writes in Russian', async () => {
    const { backend, seen } = setup({ current: 'ru' })
    await backend.runTurn(request('cue'))
    expect(seen.at(-1)!.systemPrompt.endsWith(languageLine('ru', 'write'))).toBe(true)
    await backend.runTurn({ ...request('cue'), systemPrompt: cuePrompt })
    expect(seen.at(-1)!.systemPrompt.endsWith(languageLine('ru', 'write'))).toBe(true)
  })

  it('writing and importing exam papers stay in English', async () => {
    const { backend, seen } = setup({ current: 'ru' })
    for (const kind of ENGLISH_ONLY) {
      await backend.runTurn(request(kind))
      expect(seen.at(-1)!.systemPrompt).toBe(PROMPT)
    }
  })

  it('reads the language at each call, so a switch applies from the next one', async () => {
    const lng: { current: Language } = { current: 'en' }
    const { backend, seen } = setup(lng)
    await backend.runTurn(request('lesson'))
    lng.current = 'ru'
    await backend.runTurn(request('lesson'))
    expect(seen.map((r) => r.systemPrompt.endsWith(languageLine('ru')))).toEqual([false, true])
  })
})
