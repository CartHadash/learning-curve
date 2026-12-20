// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useEffect, type JSX } from 'react'
import { NewSessionForm } from '../../src/renderer/src/components/NewSessionForm'
import { clearDraft, saveDraft } from '../../src/renderer/src/components/new-chat-draft'
import { DEFAULT_LESSON_OPTIONS } from '../../src/core/lesson/lesson-options'
import type { PickedNote } from '../../src/renderer/src/home/MarginNotes'

// The notes and the flight have their own tests; here a stand-in note hands over a pick.
const ctl = vi.hoisted(() => ({ picked: null as PickedNote | null }))
vi.mock('../../src/renderer/src/home/MarginNotes', () => ({
  MarginNotes: (p: { onPick(n: PickedNote): void }): JSX.Element => (
    <button onClick={() => p.onPick(ctl.picked!)}>Pick a note</button>
  )
}))
vi.mock('../../src/renderer/src/home/flight', () => ({ fly: vi.fn(async () => undefined) }))

// Made-up data only.
const PROMPT =
  'Why does ice float on water? Walk me from what water molecules do when they freeze to why lakes freeze from the top down.'
const pickOf = (mode: 'teach' | 'practice'): PickedNote => ({
  prompt: PROMPT,
  mode,
  title: 'Why does ice float?',
  from: { left: 40, top: 300, width: 160, height: 22 } as DOMRect,
  font: { family: 'serif', size: 18, style: 'italic', weight: '400' }
})

beforeEach(() => {
  clearDraft()
  vi.useFakeTimers()
  ;(window as unknown as { lc: unknown }).lc = {
    invoke: vi.fn(async () => []),
    on: vi.fn(() => () => undefined)
  }
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const box = (): HTMLTextAreaElement => screen.getByRole('textbox') as HTMLTextAreaElement
/** The mode word's own description, such as "Practice, 2 of 3". */
const modeText = (): string | null => screen.getByRole('spinbutton').getAttribute('aria-valuetext')
const MODES = ['Lesson', 'Practice', 'Project']
/** Moves the mode word to the one named, with the arrow keys. */
function chooseMode(name: string): void {
  const word = screen.getByRole('spinbutton')
  const from = MODES.findIndex((m) => modeText()?.startsWith(m))
  const to = MODES.indexOf(name)
  for (let i = from; i !== to; i += Math.sign(to - from))
    fireEvent.keyDown(word, { key: to > from ? 'ArrowDown' : 'ArrowUp' })
}

async function pick(mode: 'teach' | 'practice'): Promise<void> {
  ctl.picked = pickOf(mode)
  fireEvent.click(screen.getByRole('button', { name: 'Pick a note' }))
  // The flight, then the words typing themselves in.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000)
  })
}

function Form(props: { onCreate?: () => Promise<void> }): JSX.Element {
  useEffect(() => undefined, [])
  return <NewSessionForm onCreate={props.onCreate ?? vi.fn(async () => undefined)} />
}

describe('NewSessionForm: a picked note', () => {
  it('fills an empty box and switches the mode, without starting anything', async () => {
    const onCreate = vi.fn(async () => undefined)
    render(<Form onCreate={onCreate} />)
    await pick('practice')
    expect(box().value).toBe(PROMPT)
    expect(modeText()).toBe('Practice, 2 of 3')
    expect(document.activeElement).toBe(box())
    expect(box().selectionStart).toBe(PROMPT.length)
    expect(onCreate).not.toHaveBeenCalled()
    // An empty box had nothing to put back.
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('replaces his text, keeps his files, and Undo puts the text back', async () => {
    saveDraft({
      goal: 'my own question',
      files: ['/Users/x/notes.pdf'],
      targets: [],
      targetTexts: {},
      mode: 'teach',
      options: DEFAULT_LESSON_OPTIONS
    })
    render(<Form />)
    await pick('teach')
    expect(box().value).toBe(PROMPT)
    expect(screen.getByText('notes.pdf')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(box().value).toBe('my own question')
    expect(screen.getByText('notes.pdf')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('Undo puts back the mode and the chosen ideas too', async () => {
    saveDraft({
      goal: 'distance to a plane',
      files: [],
      targets: [7],
      targetTexts: { 7: 'The normal of ax+by+cz=d is (a,b,c)' },
      mode: 'practice',
      options: DEFAULT_LESSON_OPTIONS
    })
    render(<Form />)
    await pick('teach')
    expect(modeText()).toBe('Lesson, 1 of 3')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(modeText()).toBe('Practice, 2 of 3')
    expect(box().value).toBe('distance to a plane')
    expect(screen.getByText('The normal of ax+by+cz=d is (a,b,c)')).toBeTruthy()
  })

  it('offers Undo for about 8 seconds', async () => {
    saveDraft({
      goal: 'mine',
      files: [],
      targets: [],
      targetTexts: {},
      mode: 'teach',
      options: DEFAULT_LESSON_OPTIONS
    })
    render(<Form />)
    await pick('teach')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8500)
    })
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('⌘Z puts his text back while the prompt is untouched', async () => {
    saveDraft({
      goal: 'mine',
      files: [],
      targets: [],
      targetTexts: {},
      mode: 'teach',
      options: DEFAULT_LESSON_OPTIONS
    })
    render(<Form />)
    await pick('teach')
    fireEvent.keyDown(box(), { key: 'z', metaKey: true })
    expect(box().value).toBe('mine')
  })

  it('⌘Z is ordinary typing undo once he has edited the prompt', async () => {
    saveDraft({
      goal: 'mine',
      files: [],
      targets: [],
      targetTexts: {},
      mode: 'teach',
      options: DEFAULT_LESSON_OPTIONS
    })
    render(<Form />)
    await pick('teach')
    fireEvent.change(box(), { target: { value: `${PROMPT} Use a diagram.` } })
    fireEvent.keyDown(box(), { key: 'z', metaKey: true })
    expect(box().value).toBe(`${PROMPT} Use a diagram.`)
  })

  // Final review 2026-12-04: interrupted and repeated picks.
  const mine = (): void =>
    saveDraft({
      goal: 'my own question',
      files: [],
      targets: [],
      targetTexts: {},
      mode: 'teach',
      options: DEFAULT_LESSON_OPTIONS
    })
  /** Picks a note and lets only the first few words type themselves in. */
  async function pickPartly(): Promise<void> {
    ctl.picked = pickOf('teach')
    fireEvent.click(screen.getByRole('button', { name: 'Pick a note' }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40)
    })
    expect(box().value.length).toBeGreaterThan(0)
    expect(box().value.length).toBeLessThan(PROMPT.length)
  }

  it('a second pick within the Undo time still lets Undo bring back his own text', async () => {
    mine()
    render(<Form />)
    await pick('teach')
    await pick('practice')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(box().value).toBe('my own question')
  })

  it('a second pick while the first is typing in still keeps his own text for Undo', async () => {
    mine()
    render(<Form />)
    await pickPartly()
    await pick('teach')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(box().value).toBe('my own question')
  })

  it('typing during the typing-in stops it, and Undo and the glow go', async () => {
    mine()
    render(<Form />)
    await pickPartly()
    fireEvent.change(box(), { target: { value: 'Why does ice float? And' } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000)
    })
    expect(box().value).toBe('Why does ice float? And')
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    expect(document.querySelector('.start-box[data-glow]')).toBeNull()
  })

  it('Undo during the typing-in puts his text back and the glow goes', async () => {
    mine()
    render(<Form />)
    await pickPartly()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000)
    })
    expect(box().value).toBe('my own question')
    expect(document.querySelector('.start-box[data-glow]')).toBeNull()
  })

  it('keys typed during the flight stop the note from landing', async () => {
    render(<Form />)
    ctl.picked = pickOf('teach')
    let land: () => void = () => undefined
    const { fly } = await import('../../src/renderer/src/home/flight')
    vi.mocked(fly).mockImplementationOnce(() => new Promise<void>((r) => (land = r)))
    fireEvent.click(screen.getByRole('button', { name: 'Pick a note' }))
    fireEvent.change(box(), { target: { value: 'my own' } })
    await act(async () => {
      land()
      await vi.advanceTimersByTimeAsync(3000)
    })
    expect(box().value).toBe('my own')
  })
  it('tells a screen reader that his text was replaced and Undo can bring it back', async () => {
    saveDraft({
      goal: 'mine',
      files: [],
      targets: [],
      targetTexts: {},
      mode: 'teach',
      options: DEFAULT_LESSON_OPTIONS
    })
    render(<Form />)
    const status = screen.getByRole('status')
    expect(status.textContent).toBe('')
    await pick('teach')
    expect(status.textContent).toMatch(/replaced.*Undo/i)
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(status.textContent).toBe('')
  })

  it('comes after the box in Tab order', () => {
    render(<Form />)
    const note = screen.getByRole('button', { name: 'Pick a note' })
    expect(box().compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('a mistake note picked with files attached starts Practice without them, and keeps them for Teach', async () => {
    saveDraft({
      goal: '',
      files: ['/Users/x/notes.pdf'],
      targets: [],
      targetTexts: {},
      mode: 'teach',
      options: DEFAULT_LESSON_OPTIONS
    })
    const onCreate = vi.fn(async () => undefined)
    render(<Form onCreate={onCreate} />)
    await pick('practice')
    expect(modeText()).toBe('Practice, 2 of 3')
    // Practice works from his ideas, not files: the strip steps aside.
    expect(screen.queryByText('notes.pdf')).toBeNull()
    chooseMode('Lesson')
    expect(screen.getByText('notes.pdf')).toBeTruthy()
    chooseMode('Practice')
    await act(async () => {
      fireEvent.keyDown(box(), { key: 'Enter', metaKey: true })
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(onCreate).toHaveBeenCalledWith(PROMPT, [], expect.anything(), { targets: [] })
  })
})
