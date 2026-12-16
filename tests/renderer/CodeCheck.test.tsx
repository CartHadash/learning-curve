// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CheckCard } from '../../src/renderer/src/lesson/CheckCard'
import type { Check } from '../../src/core/types'

afterEach(cleanup)
// The editor loads lazily; under a busy full run that can take longer than the 5 s default.
vi.setConfig({ testTimeout: 15_000 })

let runs: unknown[]
beforeEach(() => {
  runs = []
  ;(window as unknown as { lc: unknown }).lc = {
    invoke: vi.fn(async (channel: string, req: { code: string }) => {
      if (channel !== 'code:run') return undefined
      runs.push(req)
      return req.code.includes('boom')
        ? { output: 'NameError: boom', ok: false, timedOut: false, ms: 5 }
        : { output: '[ 4 20]\n', ok: true, timedOut: false, ms: 5 }
    }),
    on: vi.fn(() => () => undefined)
  }
})

// A made-up numpy check.
const check = (over: Partial<Check> = {}): Check => ({
  id: 'c1',
  sessionId: 's1',
  messageSeq: 2,
  kind: 'code',
  nodeId: 'n1',
  prompt: 'Add the arrays and print the result.',
  code: { language: 'python', starter: 'import numpy as np\nprint(a + b)' },
  createdAt: '',
  ...over
})
const editorText = async (): Promise<string> =>
  (await screen.findByRole('textbox', { name: 'Your code' }, { timeout: 8000 })).textContent ?? ''

describe('code checks', () => {
  it('opens a code editor with the starter code and the language, not the maths editor', async () => {
    const { container } = render(<CheckCard check={check()} onSubmit={vi.fn()} />)
    expect(await editorText()).toContain('import numpy as np')
    expect((screen.getByLabelText('Language') as HTMLSelectElement).value).toBe('python')
    expect(container.querySelector('math-field')).toBeNull()
    expect(container.querySelector('.check-tags')!.textContent).toMatch(/code/i)
  })

  it('Run sends his code to his Mac and shows what it printed', async () => {
    render(<CheckCard check={check()} onSubmit={vi.fn()} />)
    await editorText()
    fireEvent.click(screen.getByRole('button', { name: /^Run/ }))
    expect(await screen.findByText(/\[ 4 20\]/)).toBeTruthy()
    expect(runs).toEqual([
      { language: 'python', code: 'import numpy as np\nprint(a + b)', setup: undefined }
    ])
  })

  it('an error is shown as an error', async () => {
    render(
      <CheckCard
        check={check({ code: { language: 'python', starter: 'boom' } })}
        onSubmit={vi.fn()}
      />
    )
    await editorText()
    fireEvent.click(screen.getByRole('button', { name: /^Run/ }))
    const out = await screen.findByText(/NameError: boom/)
    expect(out.closest('[data-ok]')?.getAttribute('data-ok')).toBe('false')
  })

  it('Submit sends the code, its language and the last run', async () => {
    const onSubmit = vi.fn()
    render(<CheckCard check={check()} onSubmit={onSubmit} />)
    await editorText()
    fireEvent.click(screen.getByRole('button', { name: /^Run/ }))
    await screen.findByText(/\[ 4 20\]/)
    fireEvent.click(screen.getByRole('button', { name: /submit answer/i }))
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'import numpy as np\nprint(a + b)',
        language: 'python',
        run: { output: '[ 4 20]\n', ok: true, timedOut: false }
      })
    )
  })

  it('a SQL check runs on its practice database', async () => {
    render(
      <CheckCard
        check={check({
          code: { language: 'sql', setup: 'CREATE TABLE t (a INT);', starter: 'SELECT * FROM t' }
        })}
        onSubmit={vi.fn()}
      />
    )
    await editorText()
    fireEvent.click(screen.getByRole('button', { name: /^Run/ }))
    await waitFor(() =>
      expect(runs).toEqual([
        { language: 'sql', code: 'SELECT * FROM t', setup: 'CREATE TABLE t (a INT);' }
      ])
    )
  })

  it('an answered code check shows his code as a block', () => {
    const { container } = render(
      <CheckCard
        check={check({
          answer: { code: 'print(1)', language: 'python', run: null },
          verdict: 'correct',
          answeredAt: ''
        })}
        onSubmit={vi.fn()}
      />
    )
    expect(container.querySelector('pre')?.textContent).toContain('print(1)')
  })
})

// Claude sometimes asks for code and a sentence in one "explain" check (seen 2026-12-02).
describe('explain checks that ask for code', () => {
  const explain = (over: Partial<Check> = {}): Check =>
    check({
      kind: 'explain',
      code: undefined,
      prompt:
        'Paste your two lines of code here, and add a sentence on why the second needs transform.',
      ...over
    })

  it('open the code editor under the text box, so he can run it', async () => {
    render(<CheckCard check={explain()} onSubmit={vi.fn()} />)
    expect(screen.getByRole('textbox', { name: 'Your answer' })).toBeTruthy()
    await editorText()
    expect(screen.getByRole('button', { name: /^Run/ })).toBeTruthy()
  })

  it('send his sentence, his code, its language and the last run together', async () => {
    const onSubmit = vi.fn()
    render(<CheckCard check={explain()} onSubmit={onSubmit} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Your answer' }), {
      target: { value: 'The rate is one row per class.' }
    })
    const editor = await screen.findByRole('textbox', { name: 'Your code' }, { timeout: 8000 })
    // CodeMirror reads typing from the DOM; insert through its view instead. jsdom has no layout,
    // so give its measuring the empty rectangles it expects.
    Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect ??= () => new DOMRect()
    const { EditorView } = await import('@codemirror/view')
    const view = EditorView.findFromDOM(editor)!
    act(() => view.dispatch({ changes: { from: 0, insert: 'print(a + b)' } }))
    const run = screen.getByRole('button', { name: /^Run/ }) as HTMLButtonElement
    await waitFor(() => expect(run.disabled).toBe(false))
    fireEvent.click(run)
    await screen.findByText(/\[ 4 20\]/)
    fireEvent.click(screen.getByRole('button', { name: /submit answer/i }))
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'The rate is one row per class.',
        code: 'print(a + b)',
        language: 'python',
        run: { output: '[ 4 20]\n', ok: true, timedOut: false }
      })
    )
  })

  it('other explain checks show no editor and no Add code button (fix round 3)', () => {
    render(
      <CheckCard
        check={explain({ prompt: 'Explain why transform keeps every row.' })}
        onSubmit={vi.fn()}
      />
    )
    expect(screen.queryByRole('button', { name: /^Run/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /add code/i })).toBeNull()
  })

  it('an answered one shows his sentence and his code', () => {
    const { container } = render(
      <CheckCard
        check={explain({
          answer: { text: 'One row per class.', code: 'print(1)', language: 'python', run: null },
          verdict: 'correct',
          answeredAt: ''
        })}
        onSubmit={vi.fn()}
      />
    )
    expect(container.textContent).toContain('One row per class.')
    expect(container.querySelector('pre')?.textContent).toContain('print(1)')
  })
})

describe('Just tell me (Socratic lessons)', () => {
  it('shows in Socratic lessons and sends that he wants it explained directly', () => {
    const onSubmit = vi.fn()
    render(
      <CheckCard check={check({ kind: 'explain', code: undefined })} onSubmit={onSubmit} socratic />
    )
    fireEvent.click(screen.getByRole('button', { name: /just tell me/i }))
    expect(onSubmit).toHaveBeenCalledWith({ dontKnow: true, justTell: true })
  })

  it('is not there in Guided lessons', () => {
    render(<CheckCard check={check({ kind: 'explain', code: undefined })} onSubmit={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /just tell me/i })).toBeNull()
  })
})

describe('code checks with tests', () => {
  it('Run tests sends the hidden tests with his code and lists each result', async () => {
    const invoke = vi.fn(async (_c: string, req: { tests?: unknown[] }) =>
      req.tests
        ? {
            output: '',
            ok: false,
            timedOut: false,
            ms: 5,
            tests: [
              { name: 'adds them', ok: true },
              { name: 'keeps the shape', ok: false, message: 'expected (2,)' }
            ]
          }
        : { output: '', ok: true, timedOut: false, ms: 5 }
    )
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    const onSubmit = vi.fn()
    const tests = [
      { name: 'adds them', code: 'assert True' },
      { name: 'keeps the shape', code: 'assert False' }
    ]
    render(
      <CheckCard
        check={check({ code: { language: 'python', starter: 'print(a + b)', tests } })}
        onSubmit={onSubmit}
      />
    )
    await editorText()
    fireEvent.click(screen.getByRole('button', { name: /run tests/i }))
    expect(await screen.findByText(/1 of 2 tests passed/)).toBeTruthy()
    expect(screen.getByText(/keeps the shape/)).toBeTruthy()
    expect(screen.getByText(/expected \(2,\)/)).toBeTruthy()
    expect(invoke).toHaveBeenCalledWith('code:run', expect.objectContaining({ tests }))
    fireEvent.click(screen.getByRole('button', { name: /submit answer/i }))
    expect(onSubmit.mock.calls[0][0].run.tests).toHaveLength(2)
  })
})

describe('an answered code check with tests', () => {
  it('lists which tests passed', () => {
    render(
      <CheckCard
        check={check({
          answer: {
            code: 'x = 1',
            language: 'python',
            run: {
              output: '',
              ok: false,
              tests: [{ name: 'x is 2', ok: false, message: 'x was 1' }]
            }
          },
          verdict: 'incorrect',
          answeredAt: ''
        })}
        onSubmit={vi.fn()}
      />
    )
    expect(screen.getByText(/0 of 1 tests passed/)).toBeTruthy()
    expect(screen.getByText(/x was 1/)).toBeTruthy()
  })
})

describe('Git code checks', () => {
  it('opens the editor with Git chosen and no Run button, and never runs the commands', async () => {
    const onSubmit = vi.fn()
    render(
      <CheckCard
        check={check({
          prompt: 'Stage notes.txt.',
          code: { language: 'git', starter: 'git add ' }
        })}
        onSubmit={onSubmit}
      />
    )
    expect(await editorText()).toContain('git add')
    expect((screen.getByLabelText('Language') as HTMLSelectElement).value).toBe('git')
    expect(screen.queryByRole('button', { name: /^Run/ })).toBeNull()
    expect(screen.queryByText('⌘↵ runs it')).toBeNull()
    expect(runs).toEqual([])
  })
})

describe("the lesson's code language", () => {
  it('an explain check asking for code opens in the language the lesson teaches', async () => {
    render(
      <CheckCard
        check={check({
          kind: 'explain',
          code: undefined,
          prompt: 'Write the function and say why it works.'
        })}
        codeLanguage="rust"
        onSubmit={vi.fn()}
      />
    )
    await editorText()
    expect((screen.getByLabelText('Language') as HTMLSelectElement).value).toBe('rust')
  })

  it("a check's own language still wins", async () => {
    render(<CheckCard check={check()} codeLanguage="rust" onSubmit={vi.fn()} />)
    await editorText()
    expect((screen.getByLabelText('Language') as HTMLSelectElement).value).toBe('python')
  })

  it('the picker offers every language', async () => {
    render(<CheckCard check={check()} onSubmit={vi.fn()} />)
    await editorText()
    const options = [...(screen.getByLabelText('Language') as HTMLSelectElement).options]
    expect(options.map((o) => o.textContent)).toEqual([
      'Python',
      'SQL',
      'Git',
      'C',
      'C++',
      'C#',
      'Java',
      'JavaScript',
      'TypeScript',
      'Rust'
    ])
  })
})
