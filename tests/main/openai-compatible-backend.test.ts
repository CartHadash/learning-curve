import { describe, expect, it, vi } from 'vitest'
import { withOtherModelsNote } from '../../src/core/ai/other-models-note'
import {
  OpenAiCompatibleBackend,
  type CompatibleEndpoint,
  type JobTracker
} from '../../src/main/engine/openai-compatible-backend'
import { BackendError, type TurnRequest } from '../../src/main/engine/model-backend'
import type { Job } from '../../src/core/processes/claude-processes'
import { LESSON_TOOLS } from '../../src/core/engine/tool-schemas'

const KEY = 'sk-test-abcdefgh1234'
const endpoint: CompatibleEndpoint = {
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  key: KEY,
  models: { quick: 'mini', standard: 'big', careful: '' },
  sendEffort: true
}
const job: Job = { kind: 'lesson', label: 'the lesson “Planes”' }

const req = (over: Partial<TurnRequest> = {}): TurnRequest => ({
  systemPrompt: 'You teach.',
  text: 'Hello',
  images: [],
  resumeId: null,
  model: 'sonnet',
  job,
  onText: () => undefined,
  onToolCall: async () => ({ text: 'ok' }),
  ...over
})

const enc = new TextEncoder()

/** Server-sent events for these chunks, ending with [DONE]. */
const sse = (chunks: unknown[], done = true): string =>
  chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + (done ? 'data: [DONE]\n\n' : '')

/** The text in odd-sized pieces, so events and characters are split across reads. */
function streamOf(text: string): ReadableStream<Uint8Array> {
  const bytes = enc.encode(text)
  const sizes = [7, 13, 5, 29, 3]
  return new ReadableStream({
    start(c) {
      let at = 0
      let i = 0
      while (at < bytes.length) {
        const n = sizes[i++ % sizes.length]
        c.enqueue(bytes.slice(at, at + n))
        at += n
      }
      c.close()
    }
  })
}

type Answer = (init: RequestInit) => Response
const ok =
  (chunks: unknown[]): Answer =>
  () =>
    new Response(streamOf(sse(chunks)), { status: 200 })
const fail =
  (status: number, body: string): Answer =>
  () =>
    new Response(body, { status })

/** What a request carried, as far as these tests look. */
interface Sent {
  model: string
  stream: boolean
  stream_options: { include_usage: boolean }
  messages: Array<{
    role: string
    content: unknown
    tool_call_id?: string
    tool_calls?: Array<{ extra_content?: unknown }>
  }>
  tools?: Array<{ function: { name: string } }>
  reasoning_effort?: string
}
type FakeFetch = ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>

/** A fake fetch that gives each request the next answer and records what was sent. */
function fakeFetch(...answers: Answer[]): { fn: FakeFetch; bodies: Sent[] } {
  const bodies: Sent[] = []
  const fn = vi.fn(async (_url: string, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)) as Sent)
    const next = answers.shift()
    if (!next) throw new Error('no more answers')
    return next(init ?? {})
  })
  return { fn, bodies }
}

type Chunk = Record<string, unknown>
const text = (t: string, model = 'big-2026'): Chunk => ({
  model,
  choices: [{ delta: { content: t } }]
})
const usage = (prompt: number, completion: number, cached = 0): Chunk => ({
  model: 'big-2026',
  choices: [],
  usage: {
    prompt_tokens: prompt,
    completion_tokens: completion,
    prompt_tokens_details: { cached_tokens: cached }
  }
})
const toolPiece = (piece: { id?: string; name?: string; args: string }, index = 0): Chunk => ({
  model: 'big-2026',
  choices: [
    {
      delta: {
        tool_calls: [
          {
            index,
            ...(piece.id ? { id: piece.id } : {}),
            function: { ...(piece.name ? { name: piece.name } : {}), arguments: piece.args }
          }
        ]
      }
    }
  ]
})
const askCheck = (id = 'c1'): Chunk[] => [
  toolPiece({ id, name: 'ask_check', args: '{"words":"Here is the ne' }),
  toolPiece({ args: 'xt one.","kind":"expl' }),
  toolPiece({ args: 'ain","prompt":' }),
  toolPiece({ args: '"Why?"}' })
]

const backend = (fn: unknown, more: Record<string, unknown> = {}): OpenAiCompatibleBackend =>
  new OpenAiCompatibleBackend({ fetch: fn as typeof fetch, newId: () => 'conv-1', ...more })

async function failure(p: Promise<unknown>): Promise<BackendError> {
  try {
    await p
  } catch (e) {
    expect(e).toBeInstanceOf(BackendError)
    return e as BackendError
  }
  throw new Error('expected the turn to fail')
}

describe('OpenAiCompatibleBackend', () => {
  it('streams text and reports usage', async () => {
    const { fn } = fakeFetch(ok([text('Hel'), text('lo there'), text('!'), usage(100, 7, 40)]))
    const pieces: string[] = []
    const r = await backend(fn).run(endpoint, req({ onText: (d) => pieces.push(d) }))
    expect(pieces.join('')).toBe('Hello there!')
    expect(r).toEqual({
      sessionId: 'conv-1',
      models: ['big-2026'],
      usage: { input: 60, cacheRead: 40, cacheWrite: 0, output: 7 },
      contextTokens: 107,
      baseTokens: 100
    })
  })

  it('builds the request', async () => {
    const { fn, bodies } = fakeFetch(
      ok([text('a')]),
      ok([text('b')]),
      ok([text('c')]),
      ok([text('d')])
    )
    const b = backend(fn)
    await b.run(endpoint, req())
    const [url, init] = fn.mock.calls[0]
    expect(url).toBe('https://api.openai.com/v1/chat/completions')
    expect(init?.method).toBe('POST')
    const headers = new Headers(init?.headers)
    expect(headers.get('Authorization')).toBe(`Bearer ${KEY}`)
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(bodies[0].model).toBe('big')
    expect(bodies[0].stream).toBe(true)
    expect(bodies[0].stream_options.include_usage).toBe(true)
    expect(bodies[0].messages[0]).toEqual({
      role: 'system',
      content: withOtherModelsNote('You teach.')
    })
    expect(bodies[0].messages[1]).toEqual({ role: 'user', content: 'Hello' })
    expect(bodies[0].tools?.map((t) => t.function.name)).toEqual(LESSON_TOOLS)

    await b.run(endpoint, req({ model: 'haiku' }))
    expect(bodies[1].model).toBe('mini')
    await b.run(endpoint, req({ model: 'opus' }))
    expect(bodies[2].model).toBe('big')
    await b.run(endpoint, req({ toolless: true }))
    expect('tools' in bodies[3]).toBe(false)
  })

  it('sends no Authorization header without a key', async () => {
    const { fn } = fakeFetch(ok([text('a')]))
    await backend(fn).run({ ...endpoint, key: null }, req())
    expect(new Headers(fn.mock.calls[0][1]?.headers).has('Authorization')).toBe(false)
  })

  it('runs a tool loop', async () => {
    const { fn, bodies } = fakeFetch(
      ok([text('First.'), ...askCheck(), usage(10, 2)]),
      ok([text('Second.'), usage(20, 3)])
    )
    const pieces: string[] = []
    const onToolCall = vi.fn(async () => ({ text: 'He answered 4.' }))
    const r = await backend(fn).run(endpoint, req({ onText: (d) => pieces.push(d), onToolCall }))
    expect(onToolCall).toHaveBeenCalledWith('ask_check', {
      words: 'Here is the next one.',
      kind: 'explain',
      prompt: 'Why?'
    })
    expect(fn).toHaveBeenCalledTimes(2)
    const msgs = bodies[1].messages
    expect(msgs.at(-2)).toEqual({
      role: 'assistant',
      content: 'First.',
      tool_calls: [
        {
          id: 'c1',
          type: 'function',
          function: {
            name: 'ask_check',
            arguments: '{"words":"Here is the next one.","kind":"explain","prompt":"Why?"}'
          }
        }
      ]
    })
    expect(msgs.at(-1)).toEqual({ role: 'tool', tool_call_id: 'c1', content: 'He answered 4.' })
    expect(pieces.join('')).toBe('First.\n\nSecond.')
    expect(r.usage).toEqual({ input: 30, cacheRead: 0, cacheWrite: 0, output: 5 })
    expect(r.contextTokens).toBe(23)
  })

  it('ends the turn after a tool that asks for it, keeping a well-formed conversation', async () => {
    const { fn, bodies } = fakeFetch(
      ok([text('First.'), ...askCheck(), usage(10, 2)]),
      ok([text('Next turn.'), usage(30, 3)])
    )
    const onToolCall = vi.fn(async () => ({ text: 'Check shown.', endTurn: true }))
    const b = backend(fn)
    const r = await b.run(endpoint, req({ onToolCall }))
    expect(fn).toHaveBeenCalledTimes(1)
    expect(r.usage).toEqual({ input: 10, cacheRead: 0, cacheWrite: 0, output: 2 })
    // The next turn continues after the tool's answer: every call has its result.
    await b.run(endpoint, req({ resumeId: r.sessionId, text: 'My answer' }))
    const msgs = bodies[1].messages
    expect(msgs.at(-2)).toEqual({ role: 'tool', tool_call_id: 'c1', content: 'Check shown.' })
    expect(msgs.at(-1)).toEqual({ role: 'user', content: 'My answer' })
  })

  it('keeps going after a refused call even when it carried endTurn', async () => {
    const { fn } = fakeFetch(ok([...askCheck(), usage(10, 2)]), ok([text('Fixed.'), usage(20, 3)]))
    const onToolCall = vi.fn(async () => ({ text: 'No.', isError: true, endTurn: true }))
    await backend(fn).run(endpoint, req({ onToolCall }))
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('treats a null optional field as left out (GPT sends null where Claude omits it)', async () => {
    const { fn } = fakeFetch(
      ok([
        toolPiece({
          id: 'c1',
          name: 'ask_question',
          args: '{"words":"Next.","question":"Which level?","options":null}'
        })
      ]),
      ok([text('done')])
    )
    const onToolCall = vi.fn(async () => ({ text: 'ok' }))
    await backend(fn).run(endpoint, req({ onToolCall }))
    expect(onToolCall).toHaveBeenCalledWith('ask_question', {
      words: 'Next.',
      question: 'Which level?'
    })
  })

  it('refuses bad arguments', async () => {
    const { fn, bodies } = fakeFetch(
      ok([toolPiece({ id: 'c1', name: 'ask_check', args: '{"oops"' })]),
      ok([toolPiece({ id: 'c2', name: 'ask_check', args: '{"kind":"nope"}' })]),
      ok([toolPiece({ id: 'c3', name: 'run_shell', args: '{}' })]),
      ok([text('done')])
    )
    const onToolCall = vi.fn(async () => ({ text: 'ok' }))
    await backend(fn).run(endpoint, req({ onToolCall }))
    expect(onToolCall).not.toHaveBeenCalled()
    expect(bodies[1].messages.at(-1)?.content).toMatch(/^Invalid arguments for ask_check/)
    expect(bodies[2].messages.at(-1)?.content).toMatch(/^Invalid arguments for ask_check: /)
    expect(bodies[3].messages.at(-1)).toEqual({
      role: 'tool',
      tool_call_id: 'c3',
      content: 'Unknown tool: run_shell'
    })
  })

  it('answers a tool the turn does not offer as unknown', async () => {
    const { fn, bodies } = fakeFetch(ok([...askCheck()]), ok([text('done')]))
    const onToolCall = vi.fn(async () => ({ text: 'ok' }))
    await backend(fn).run(endpoint, req({ tools: ['set_plan'], onToolCall }))
    expect(onToolCall).not.toHaveBeenCalled()
    expect(bodies[0].tools?.map((t) => t.function.name)).toEqual(['set_plan'])
    expect(bodies[1].messages.at(-1)?.content).toBe('Unknown tool: ask_check')
  })

  it('sends tool pictures and attached pictures', async () => {
    const { fn, bodies } = fakeFetch(
      ok([
        ...askCheck('c1'),
        toolPiece(
          { id: 'c2', name: 'ask_check', args: '{"words":"W","kind":"math","prompt":"x?"}' },
          1
        )
      ]),
      ok([text('I see it.')])
    )
    const onToolCall = vi.fn(async () => ({
      text: 'page 3',
      image: { mediaType: 'image/png' as const, base64: 'UE5H' }
    }))
    await backend(fn).run(
      endpoint,
      req({ images: [{ mediaType: 'image/jpeg', base64: 'SlBH' }], onToolCall })
    )
    const first = bodies[0].messages[1]
    expect(first.role).toBe('user')
    expect(first.content).toEqual([
      { type: 'text', text: 'Hello' },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,SlBH' } }
    ])
    const msgs = bodies[1].messages
    expect(msgs.at(-3)?.role).toBe('tool')
    expect(msgs.at(-2)?.role).toBe('tool')
    expect(msgs.at(-1)).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'The picture(s) the tool returned:' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,UE5H' } },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,UE5H' } }
      ]
    })
  })

  it('stops after 12 rounds', async () => {
    const answers = Array.from({ length: 13 }, (_, i) => ok(askCheck(`c${i}`)))
    const { fn } = fakeFetch(...answers)
    const onToolCall = vi.fn(async () => ({ text: 'ok' }))
    await expect(backend(fn).run(endpoint, req({ onToolCall }))).resolves.toMatchObject({
      sessionId: 'conv-1'
    })
    expect(fn).toHaveBeenCalledTimes(12)
    expect(onToolCall).toHaveBeenCalledTimes(12)
  })

  it('makes one round for a toolless request', async () => {
    const { fn } = fakeFetch(ok(askCheck()), ok([text('never')]))
    await backend(fn).run(endpoint, req({ toolless: true }))
    expect(fn).toHaveBeenCalledTimes(1)
  })

  describe('conversations', () => {
    it('stores an empty reply as an empty string, not null', async () => {
      const { fn, bodies } = fakeFetch(
        ok([usage(5, 0)]),
        ok([]), // only [DONE]
        ok([text('b')])
      )
      const b = backend(fn)
      const first = await b.run(endpoint, req({ text: 'one' }))
      await b.run(endpoint, req({ text: 'two', resumeId: first.sessionId }))
      await b.run(endpoint, req({ text: 'three', resumeId: first.sessionId }))
      expect(bodies[1].messages[2]).toEqual({ role: 'assistant', content: '' })
      expect(bodies[2].messages[4]).toEqual({ role: 'assistant', content: '' })
    })

    it("sends a tool call's extra_content back with it", async () => {
      const signed: Chunk = {
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: 'c1',
                  function: {
                    name: 'ask_check',
                    arguments: '{"words":"Here is the next one.","kind":"explain","prompt":"Why?"}'
                  },
                  extra_content: { google: { thought_signature: 'x' } }
                }
              ]
            }
          }
        ]
      }
      const { fn, bodies } = fakeFetch(ok([signed]), ok([text('done')]))
      await backend(fn).run(endpoint, req())
      const assistant = bodies[1].messages.at(-2)
      expect(assistant?.content).toBeNull()
      expect(assistant?.tool_calls?.[0].extra_content).toEqual({
        google: { thought_signature: 'x' }
      })
    })

    it('an unknown resume id is resume-failed with no request', async () => {
      const { fn } = fakeFetch(ok([text('a')]))
      const e = await failure(backend(fn).run(endpoint, req({ resumeId: 'nope' })))
      expect(e.code).toBe('resume-failed')
      expect(fn).not.toHaveBeenCalled()
    })

    it('continues a conversation', async () => {
      const { fn, bodies } = fakeFetch(ok([text('Hi!')]), ok([text('Sure.')]))
      const b = backend(fn)
      const first = await b.run(endpoint, req({ text: 'one' }))
      const second = await b.run(
        endpoint,
        req({ text: 'two', resumeId: first.sessionId, systemPrompt: 'New prompt.' })
      )
      expect(second.sessionId).toBe(first.sessionId)
      expect(bodies[1].messages).toEqual([
        { role: 'system', content: withOtherModelsNote('New prompt.') },
        { role: 'user', content: 'one' },
        { role: 'assistant', content: 'Hi!' },
        { role: 'user', content: 'two' }
      ])
    })

    it('keeps only the most recent conversations', async () => {
      const { fn } = fakeFetch(ok([text('a')]), ok([text('b')]), ok([text('c')]), ok([text('d')]))
      let n = 0
      const b = backend(fn, { keep: 2, newId: () => `id${++n}` })
      await b.run(endpoint, req())
      await b.run(endpoint, req())
      await b.run(endpoint, req())
      const e = await failure(b.run(endpoint, req({ resumeId: 'id1' })))
      expect(e.code).toBe('resume-failed')
      await expect(b.run(endpoint, req({ resumeId: 'id2' }))).resolves.toMatchObject({
        sessionId: 'id2'
      })
    })

    it('drops the least recently used conversation first', async () => {
      const { fn } = fakeFetch(ok([text('a')]), ok([text('b')]), ok([text('c')]), ok([text('d')]))
      let n = 0
      const b = backend(fn, { keep: 2, newId: () => `id${++n}` })
      await b.run(endpoint, req())
      await b.run(endpoint, req())
      await b.run(endpoint, req({ resumeId: 'id1' })) // id1 is now the most recent
      await b.run(endpoint, req()) // id3 pushes out id2
      expect((await failure(b.run(endpoint, req({ resumeId: 'id2' })))).code).toBe('resume-failed')
    })

    it('resumes only on the endpoint that holds the conversation', async () => {
      const local: CompatibleEndpoint = {
        provider: 'local',
        baseUrl: 'http://localhost:11434/v1',
        key: null,
        models: { quick: 'llama', standard: 'llama', careful: '' },
        sendEffort: false
      }
      const { fn, bodies } = fakeFetch(ok([text('Hi!')]), ok([text('Sure.')]))
      const b = backend(fn)
      const first = await b.run(endpoint, req({ text: 'one' }))
      // Another provider: its history is not this one's to carry on.
      const e = await failure(b.run(local, req({ text: 'two', resumeId: first.sessionId })))
      expect(e.code).toBe('resume-failed')
      // The same provider at another address is another endpoint too.
      const moved = { ...endpoint, baseUrl: 'https://proxy.example.com/v1' }
      expect(
        (await failure(b.run(moved, req({ text: 'two', resumeId: first.sessionId })))).code
      ).toBe('resume-failed')
      expect(fn).toHaveBeenCalledTimes(1)
      // Back on the first endpoint, the conversation is still there.
      await b.run(endpoint, req({ text: 'two', resumeId: first.sessionId }))
      expect(bodies[1].messages.slice(1)).toEqual([
        { role: 'user', content: 'one' },
        { role: 'assistant', content: 'Hi!' },
        { role: 'user', content: 'two' }
      ])
    })

    it('keeps no conversation for a run that is never resumed', async () => {
      const answers = Array.from({ length: 6 }, () => ok([text('a')]))
      const { fn } = fakeFetch(...answers)
      let n = 0
      const b = backend(fn, { keep: 2, newId: () => `id${++n}` })
      await b.run(endpoint, req())
      await b.run(endpoint, req({ job: { kind: 'setup', label: 'setting up' } }))
      for (const kind of ['graph', 'side', 'compact'] as const) {
        const r = await b.run(endpoint, req({ job: { kind, label: kind } }))
        expect(r.sessionId).toBeTruthy()
      }
      await expect(b.run(endpoint, req({ resumeId: 'id1' }))).resolves.toMatchObject({
        sessionId: 'id1'
      })
    })

    it('a failed turn leaves the conversation as it was', async () => {
      const { fn, bodies } = fakeFetch(ok([text('Hi!')]), fail(500, 'oops'), ok([text('Again.')]))
      const b = backend(fn)
      const first = await b.run(endpoint, req({ text: 'one' }))
      await failure(b.run(endpoint, req({ text: 'two', resumeId: first.sessionId })))
      await b.run(endpoint, req({ text: 'three', resumeId: first.sessionId }))
      expect(bodies[2].messages.slice(1)).toEqual([
        { role: 'user', content: 'one' },
        { role: 'assistant', content: 'Hi!' },
        { role: 'user', content: 'three' }
      ])
    })
  })

  describe('Stop', () => {
    /** One text chunk, then nothing until the request is aborted. */
    const hanging: Answer = (init) =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(enc.encode(sse([text('Part')], false)))
            init.signal?.addEventListener('abort', () =>
              c.error(new DOMException('aborted', 'AbortError'))
            )
          }
        }),
        { status: 200 }
      )

    it('aborts the stream from req.signal', async () => {
      const { fn } = fakeFetch(hanging)
      const ctl = new AbortController()
      const e = await failure(
        backend(fn).run(endpoint, req({ signal: ctl.signal, onText: () => ctl.abort() }))
      )
      expect(e.code).toBe('stopped')
      expect(e.message).toBe('Stopped.')
    })

    it('aborts the stream from the job tracker', async () => {
      const { fn } = fakeFetch(hanging)
      let stop: () => void = () => undefined
      const done = vi.fn()
      const jobs: JobTracker = {
        track: vi.fn((_job: Job, s: () => void) => {
          stop = s
          return done
        })
      }
      const e = await failure(backend(fn, { jobs }).run(endpoint, req({ onText: () => stop() })))
      expect(e.code).toBe('stopped')
      expect(jobs.track).toHaveBeenCalledWith(job, expect.any(Function))
      expect(done).toHaveBeenCalledTimes(1)
    })

    it('an aborted fetch is stopped', async () => {
      const ctl = new AbortController()
      const fn = vi.fn(async () => {
        ctl.abort() // Stop pressed while the request is on its way
        throw new DOMException('aborted', 'AbortError')
      })
      const e = await failure(backend(fn).run(endpoint, req({ signal: ctl.signal })))
      expect(e.code).toBe('stopped')
      expect(fn).toHaveBeenCalledTimes(1)
    })

    it('makes no request when already stopped', async () => {
      const ctl = new AbortController()
      ctl.abort()
      const { fn } = fakeFetch(ok([text('a')]))
      const e = await failure(backend(fn).run(endpoint, req({ signal: ctl.signal })))
      expect(e.code).toBe('stopped')
      expect(fn).not.toHaveBeenCalled()
    })

    it('calls done when the turn fails while it is being set up', async () => {
      const { fn } = fakeFetch(ok([text('a')]))
      const done = vi.fn()
      const e = await backend(fn, { jobs: { track: () => done } })
        .run(endpoint, req({ images: [null as never] }))
        .catch((x: unknown) => x)
      expect(e).toBeInstanceOf(Error)
      expect(done).toHaveBeenCalledTimes(1)
      expect(fn).not.toHaveBeenCalled()
    })

    it('calls done once after a turn that succeeds', async () => {
      const { fn } = fakeFetch(ok([text('a')]))
      const done = vi.fn()
      await backend(fn, { jobs: { track: () => done } }).run(endpoint, req())
      expect(done).toHaveBeenCalledTimes(1)
    })
  })

  describe('failures', () => {
    it('scrubs the key before cutting a long body', async () => {
      const shownStart = KEY.slice(0, 10)
      const { fn } = fakeFetch(fail(400, `${'x'.repeat(3990)}${KEY} and more`))
      const e = await failure(backend(fn).run(endpoint, req()))
      expect(e.message).not.toContain(shownStart)
      expect(e.shown).not.toContain(shownStart)

      const pad = 'y'.repeat(3990 - '{"error":{"message":"'.length)
      const mid = fakeFetch(ok([{ error: { message: `${pad}${KEY} and more` } }]))
      const m = await failure(backend(mid.fn).run(endpoint, req()))
      expect(m.message).not.toContain(shownStart)
      expect(m.shown).not.toContain(shownStart)
    })

    it('releases the stream when reading it fails', async () => {
      const cancelled = vi.fn()
      const { fn } = fakeFetch(
        () =>
          new Response(
            new ReadableStream<Uint8Array>({
              start(c) {
                c.enqueue(enc.encode(sse([text('Hi')], false)))
              },
              cancel: cancelled
            }),
            { status: 200 }
          )
      )
      const onText = (): void => {
        throw new Error('boom')
      }
      await expect(backend(fn).run(endpoint, req({ onText }))).rejects.toThrow('boom')
      expect(cancelled).toHaveBeenCalledTimes(1)
    })

    it('a 401 whose body repeats the key never shows it', async () => {
      const { fn } = fakeFetch(
        fail(401, `{"error":{"message":"Incorrect API key provided: ${KEY}"}}`)
      )
      const e = await failure(backend(fn).run(endpoint, req()))
      expect(e.code).toBe('key-refused')
      expect(e.message).not.toContain(KEY)
      expect(e.shown).toBeDefined()
      expect(e.shown).not.toContain(KEY)
    })

    it('hides a key that has no known prefix', async () => {
      const odd = 'zz-unusual-key-0987654321'
      const { fn } = fakeFetch(fail(400, `{"error":{"message":"bad request for ${odd}"}}`))
      const e = await failure(backend(fn).run({ ...endpoint, key: odd }, req()))
      expect(e.message).not.toContain(odd)
      expect(e.shown).not.toContain(odd)
    })

    it('never follows a redirect, and a refused one is a network fault', async () => {
      let seen: RequestInit | undefined
      const refuse = vi.fn(async (_url: string, init?: RequestInit) => {
        seen = init
        throw new TypeError('fetch failed')
      })
      const e = await failure(backend(refuse).run(endpoint, req()))
      expect(seen?.redirect).toBe('error')
      expect(e.code).toBe('network')
    })

    it('a refused redirect says the address redirects and suggests https (review 2026-12-17)', async () => {
      const redirect = vi.fn(async () => {
        throw new TypeError('fetch failed', { cause: new Error('unexpected redirect') })
      })
      const plain: CompatibleEndpoint = {
        ...endpoint,
        provider: 'custom',
        baseUrl: 'http://ai.example.com/v1'
      }
      const e = await failure(backend(redirect).run(plain, req()))
      expect(e.code).toBe('other')
      expect(e.shown).toContain('http://ai.example.com/v1')
      expect(e.shown).toContain('https://')
    })

    it('a 200 that is not a chat stream fails as a wrong address (review 2026-12-17)', async () => {
      const page = (): Response =>
        new Response('<html><body>Sign in</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' }
        })
      const whole = (): Response =>
        new Response(
          JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Hi' } }] }),
          { status: 200 }
        )
      const empty = (): Response => new Response(null, { status: 200 })
      for (const answer of [page, whole, empty]) {
        const e = await failure(backend(fakeFetch(answer).fn).run(endpoint, req()))
        expect(e.code).toBe('other')
        expect(e.shown).toBe(
          'Nothing at https://api.openai.com/v1 answers like an OpenAI-compatible service. Check the address in Settings › AI model.'
        )
      }
    })

    it('a conversation too long for the model gets its own sentence (review 2026-12-17)', async () => {
      const long = await failure(
        backend(
          fakeFetch(
            fail(
              400,
              '{"error":{"message":"This model\'s maximum context length is 8192 tokens.","code":"context_length_exceeded"}}'
            )
          ).fn
        ).run(endpoint, req())
      )
      expect(long.code).toBe('other')
      expect(long.shown).toContain('too long for big')
      const midStream = await failure(
        backend(
          fakeFetch(ok([{ error: { message: 'prompt is too long: 210000 tokens' } }])).fn
        ).run(endpoint, req())
      )
      expect(midStream.shown).toContain('too long for big')
    })

    it('maps failures', async () => {
      const quota = await failure(backend(fakeFetch(fail(429, '{}')).fn).run(endpoint, req()))
      expect(quota.code).toBe('quota')
      const busy = await failure(backend(fakeFetch(fail(503, 'down')).fn).run(endpoint, req()))
      expect(busy.code).toBe('busy')

      const offline = vi.fn(async () => {
        throw new TypeError('fetch failed')
      })
      const local: CompatibleEndpoint = {
        ...endpoint,
        provider: 'local',
        baseUrl: 'http://localhost:11434/v1',
        key: null
      }
      const net = await failure(backend(offline).run(local, req()))
      expect(net.code).toBe('network')
      expect(net.shown).toContain('http://localhost:11434/v1')

      const missing = await failure(
        backend(
          fakeFetch(fail(404, '{"error":{"message":"The model `big` does not exist"}}')).fn
        ).run(endpoint, req())
      )
      expect(missing.shown).toBe("The model big wasn't found.")

      const midStream = await failure(
        backend(
          fakeFetch(ok([text('Par'), { error: { code: 429, message: 'Resource exhausted' } }])).fn
        ).run(endpoint, req())
      )
      expect(midStream.code).toBe('quota')

      const oddCode = await failure(
        backend(fakeFetch(ok([{ error: { code: 'internal', message: 'boom' } }])).fn).run(
          endpoint,
          req()
        )
      )
      expect(oddCode.code).toBe('busy')
    })

    it('pictures the model cannot read', async () => {
      const { fn } = fakeFetch(fail(400, '{"error":{"message":"image input is not supported"}}'))
      const e = await failure(
        backend(fn).run(endpoint, req({ images: [{ mediaType: 'image/png', base64: 'UE5H' }] }))
      )
      expect(e.shown).toBe(
        "This model can't read pictures; choose one that can in Settings › AI model."
      )
    })
  })

  describe('effort', () => {
    it('sends reasoning_effort only when asked and allowed', async () => {
      const { fn, bodies } = fakeFetch(ok([text('a')]), ok([text('b')]), ok([text('c')]))
      const b = backend(fn)
      await b.run(endpoint, req({ effort: 'low' }))
      expect(bodies[0].reasoning_effort).toBe('low')
      await b.run({ ...endpoint, sendEffort: false }, req({ effort: 'low' }))
      expect('reasoning_effort' in bodies[1]).toBe(false)
      await b.run(endpoint, req({ effort: 'max' }))
      expect('reasoning_effort' in bodies[2]).toBe(false)
    })

    it('retries without effort when refused, and remembers the model', async () => {
      const { fn, bodies } = fakeFetch(
        fail(
          400,
          '{"error":{"message":"Unknown name \\"reasoning_effort\\": Cannot find field."}}'
        ),
        ok([text('fine')]),
        ok([text('again')])
      )
      const b = backend(fn)
      const pieces: string[] = []
      await b.run(endpoint, req({ effort: 'high', onText: (d) => pieces.push(d) }))
      expect(pieces.join('')).toBe('fine')
      expect(bodies[0].reasoning_effort).toBe('high')
      expect('reasoning_effort' in bodies[1]).toBe(false)
      await b.run(endpoint, req({ effort: 'high' }))
      expect('reasoning_effort' in bodies[2]).toBe(false)
      expect(fn).toHaveBeenCalledTimes(3)
    })
  })
})
