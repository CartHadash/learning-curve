// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { VisualSkillSettings } from '../../src/renderer/src/library/VisualSkillSettings'

afterEach(cleanup)

// Made-up skills only.
let invoke: ReturnType<typeof vi.fn>
let entries: unknown[]
beforeEach(() => {
  entries = [
    { id: 'maths', name: 'Maths', when: 'Functions and graphs.', builtIn: true },
    { id: 'file:music.md', name: 'Music theory', when: 'Scales and chords.', builtIn: false },
    {
      id: 'file:broken.md',
      name: 'broken.md',
      when: '',
      builtIn: false,
      problem: 'Its header has no “when” line.'
    }
  ]
  invoke = vi.fn(async (channel: string) =>
    channel === 'visual-skills:list' ? entries : undefined
  )
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})

describe('VisualSkillSettings (visual skills Build B)', () => {
  it('lists the built-ins and his own files, each with when it is used', async () => {
    render(<VisualSkillSettings />)
    expect(await screen.findByText('Music theory')).toBeTruthy()
    expect(screen.getByText('Maths')).toBeTruthy()
    expect(screen.getByText('Scales and chords.')).toBeTruthy()
  })

  it("shows a broken file with why it can't be used", async () => {
    render(<VisualSkillSettings />)
    const note = await screen.findByText(/Can’t be used: Its header has no “when” line/)
    expect(note.className).toContain('error-text')
  })

  it('says when he has none of his own yet', async () => {
    entries = entries.slice(0, 1)
    render(<VisualSkillSettings />)
    expect(await screen.findByText(/You have none yet/)).toBeTruthy()
  })

  it('Open folder opens his visual skills folder', async () => {
    render(<VisualSkillSettings />)
    fireEvent.click(await screen.findByRole('button', { name: /open folder/i }))
    expect(invoke).toHaveBeenCalledWith('visual-skills:open-folder', undefined)
  })

  it('reads the list again when the window comes back', async () => {
    render(<VisualSkillSettings />)
    await screen.findByText('Music theory')
    const count = (): number => invoke.mock.calls.filter(([c]) => c === 'visual-skills:list').length
    const before = count()
    window.dispatchEvent(new Event('focus'))
    await waitFor(() => expect(count()).toBe(before + 1))
  })
})
