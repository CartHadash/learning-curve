// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ProjectPanel } from '../../src/renderer/src/lesson/ProjectPanel'
import { CheckCard } from '../../src/renderer/src/lesson/CheckCard'
import { LessonTopBar } from '../../src/renderer/src/lesson/LessonTopBar'
import type { Check } from '../../src/core/types'

afterEach(cleanup)
vi.setConfig({ testTimeout: 15_000 })

const files = [
  { path: 'data.csv', content: '1\n2\n', given: true, updatedAt: '' },
  { path: 'main.py', content: 'print(1)', given: false, updatedAt: '' }
]
let calls: Array<[string, unknown]>
let finishRun: ((r: unknown) => void) | null
beforeEach(() => {
  calls = []
  finishRun = null
  ;(window as unknown as { lc: unknown }).lc = {
    invoke: vi.fn(async (channel: string, req: unknown) => {
      calls.push([channel, req])
      if (channel === 'project:files') return { files, tests: [] }
      if (channel === 'project:run')
        return new Promise((ok) => {
          finishRun = ok
        })
      if (channel === 'project:save-folder')
        return (req as { again?: boolean }).again
          ? { status: 'saved', folder: '/Users/x/report' }
          : { status: 'not-empty', folder: '/Users/x/report' }
      if (channel === 'project:add-test')
        return { id: 1, source: 'student', match: 'exact', ...(req as { test: object }).test }
      return undefined
    }),
    on: vi.fn(() => () => undefined)
  }
})

describe('ProjectPanel', () => {
  it('lists the files, labelling given ones', async () => {
    render(<ProjectPanel sessionId="s1" language="python" onClose={() => undefined} />)
    expect(await screen.findByText('data.csv')).toBeTruthy()
    expect(screen.getByText('main.py')).toBeTruthy()
    expect(screen.getAllByText('given')).toHaveLength(1)
  })

  it('Run shows Building… with Stop, then the output', async () => {
    render(<ProjectPanel sessionId="s1" language="python" onClose={() => undefined} />)
    await screen.findByText('data.csv')
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    expect(await screen.findByText('Building and running…')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(calls.some(([c]) => c === 'project:stop')).toBe(true)
    finishRun!({ output: '3\n', ok: true, timedOut: false, ms: 1 })
    expect(await screen.findByText('3')).toBeTruthy()
    const run = calls.find(([c]) => c === 'project:run')![1] as { tests: boolean }
    expect(run.tests).toBe(false)
  })

  it('Run tests shows each test, and his own test can be added', async () => {
    render(<ProjectPanel sessionId="s1" language="python" onClose={() => undefined} />)
    await screen.findByText('data.csv')
    fireEvent.click(screen.getByRole('button', { name: 'Run tests' }))
    await waitFor(() => expect(finishRun).not.toBeNull())
    finishRun!({
      output: '',
      ok: false,
      timedOut: false,
      ms: 1,
      tests: [
        { name: 'sums', ok: true },
        { name: 'empty', ok: false, message: 'Line 1: expected "0", got "".' }
      ]
    })
    expect(await screen.findByText(/1 of 2 tests passed/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add a test' }))
    fireEvent.change(screen.getByLabelText('What it checks'), { target: { value: 'no rows' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add test' }))
    expect(await screen.findByText('no rows')).toBeTruthy()
  })

  it('Save as folder asks before using a folder that holds something', async () => {
    render(<ProjectPanel sessionId="s1" language="python" onClose={() => undefined} />)
    await screen.findByText('data.csv')
    fireEvent.click(screen.getByRole('button', { name: 'Save as folder' }))
    expect(await screen.findByRole('alertdialog')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save anyway' }))
    expect(await screen.findByText(/Saved to \/Users\/x\/report/)).toBeTruthy()
    expect(calls.filter(([c]) => c === 'project:save-folder').map(([, r]) => r)).toEqual([
      { sessionId: 's1', again: false },
      { sessionId: 's1', again: true }
    ])
  })

  it('a file the tutor rewrote (a practice starter) shows and runs the new text, not his saved edit', async () => {
    let current = files
    const update: { fn: ((u: { sessionId: string; kind: string }) => void) | null } = { fn: null }
    const lc = (window as unknown as { lc: { invoke: ReturnType<typeof vi.fn>; on: unknown } }).lc
    const invoke = lc.invoke.getMockImplementation()! as (c: string, r: unknown) => Promise<unknown>
    lc.invoke.mockImplementation(async (channel: string, req: unknown) => {
      if (channel === 'project:files') {
        calls.push([channel, req])
        return { files: current, tests: [] }
      }
      if (channel === 'project:save-file') {
        calls.push([channel, req])
        const r = req as { path: string; content: string }
        return { path: r.path, content: r.content, given: false, updatedAt: '' }
      }
      return invoke(channel, req)
    })
    lc.on = vi.fn((_: string, fn: typeof update.fn) => {
      update.fn = fn
      return () => undefined
    })
    render(<ProjectPanel sessionId="s1" language="python" onClose={() => undefined} />)
    fireEvent.click(await screen.findByText('main.py'))
    const editor = await screen.findByRole('textbox', { name: 'Your code' }, { timeout: 8000 })
    Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect ??= () => new DOMRect()
    const { EditorView } = await import('@codemirror/view')
    act(() =>
      EditorView.findFromDOM(editor)!.dispatch({ changes: { from: 0, insert: '# fixed\n' } })
    )
    await waitFor(() => expect(calls.some(([c]) => c === 'project:save-file')).toBe(true))

    current = files.map((f) =>
      f.path === 'main.py' ? { ...f, content: 'print("planted")', given: true } : f
    )
    act(() => update.fn!({ sessionId: 's1', kind: 'project-files' }))
    await waitFor(() => expect(editor.textContent).toContain('planted'))
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(calls.some(([c]) => c === 'project:run')).toBe(true))
    expect(calls.find(([c]) => c === 'project:run')![1]).toMatchObject({
      open: { path: 'main.py', content: 'print("planted")' }
    })
  })

  it('Run sends what he typed as input, and Run tests does not (0.3.1)', async () => {
    render(<ProjectPanel sessionId="s1" language="python" onClose={() => undefined} />)
    await screen.findByText('data.csv')
    fireEvent.change(screen.getByLabelText('Input for Run'), { target: { value: 'Ada' } })
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(finishRun).not.toBeNull())
    finishRun!({ output: 'Hi', ok: true, timedOut: false, ms: 1 })
    await screen.findByText('Hi')
    fireEvent.click(screen.getByRole('button', { name: 'Run tests' }))
    await waitFor(() => expect(calls.filter(([c]) => c === 'project:run')).toHaveLength(2))
    const [run, tests] = calls.filter(([c]) => c === 'project:run').map(([, r]) => r)
    expect(run).toMatchObject({ input: 'Ada' })
    expect(tests).not.toHaveProperty('input')
  })

  it('the close button closes it', async () => {
    const onClose = vi.fn()
    render(<ProjectPanel sessionId="s1" language="python" onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Close the project panel' }))
    expect(onClose).toHaveBeenCalled()
  })
})

describe('the panel button and file checks', () => {
  it('the top bar shows the panel button only for a code project', () => {
    const base = { title: 'T', plan: null, phase: 'teaching' as const, colour: null }
    const { rerender } = render(<LessonTopBar {...base} />)
    expect(screen.queryByRole('button', { name: 'Project files' })).toBeNull()
    const onProject = vi.fn()
    rerender(<LessonTopBar {...base} onProject={onProject} projectOpen={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Project files' }))
    expect(onProject).toHaveBeenCalled()
  })

  it('a code check with a file opens that project file and runs the whole project', async () => {
    const check: Check = {
      id: 'c1',
      sessionId: 's1',
      messageSeq: 2,
      kind: 'code',
      nodeId: 'n1',
      prompt: 'Make main.py print the total.',
      code: { language: 'python', file: 'main.py' },
      createdAt: ''
    }
    render(<CheckCard check={check} projectId="s1" onSubmit={() => undefined} />)
    expect(await screen.findByText('main.py')).toBeTruthy()
    await waitFor(async () =>
      expect(
        (await screen.findByRole('textbox', { name: 'Your code' }, { timeout: 8000 })).textContent
      ).toContain('print(1)')
    )
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(calls.some(([c]) => c === 'project:run')).toBe(true))
    expect(calls.find(([c]) => c === 'project:run')![1]).toMatchObject({
      sessionId: 's1',
      open: { path: 'main.py', content: 'print(1)' }
    })
  })
})
