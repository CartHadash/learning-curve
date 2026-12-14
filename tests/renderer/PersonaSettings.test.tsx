// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PersonaSettings } from '../../src/renderer/src/library/PersonaSettings'

afterEach(cleanup)

let defaultId: string
let practiceDefaultId: string
let invoke: ReturnType<typeof vi.fn>
const entry = (id: string, name: string): { id: string; name: string; description: string } => ({
  id,
  name,
  description: `${name}.`
})
beforeEach(() => {
  defaultId = 'guided|balanced'
  practiceDefaultId = 'coach|calm'
  invoke = vi.fn(async (channel: string, p?: { id: string }) => {
    if (channel === 'personas:list')
      return {
        defaultId,
        practiceDefaultId,
        entries: [
          { id: 'guided', name: 'Guided', description: 'Plain and clear.', builtIn: true },
          { id: 'socratic', name: 'Socratic', description: 'Asks.', builtIn: true },
          { id: 'file:Mine.md', name: 'Mine', description: 'My own.', builtIn: false },
          {
            id: 'file:broken.md',
            name: 'broken.md',
            description: '',
            builtIn: false,
            problem: 'This file has no instructions under its header.'
          }
        ],
        shapes: [entry('balanced', 'Balanced'), entry('quick', 'Quick')],
        markers: [entry('coach', 'Coach'), entry('examiner', 'Examiner')],
        paces: [entry('calm', 'Calm'), entry('drill', 'Drill')]
      }
    if (channel === 'personas:set-default') {
      if (/^(coach|examiner)\|/.test(p!.id)) practiceDefaultId = p!.id
      else defaultId = p!.id
      return p!.id
    }
    return undefined
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})

const pill = (label: RegExp): HTMLElement => screen.getByRole('button', { name: label })

describe('PersonaSettings (split into two choices per mode, 2026-12-13)', () => {
  it('shows the default voice and shape for lessons, and marking and pace for practice', async () => {
    render(<PersonaSettings />)
    await screen.findByRole('button', { name: /^voice/i })
    expect(pill(/^voice/i).textContent).toContain('Guided')
    expect(pill(/^lesson shape/i).textContent).toContain('Balanced')
    expect(pill(/^marking/i).textContent).toContain('Coach')
    expect(pill(/^pace/i).textContent).toContain('Calm')
  })

  it("lists a broken file with why it can't be used, and never picks it", async () => {
    render(<PersonaSettings />)
    fireEvent.click(await screen.findByRole('button', { name: /^voice/i }))
    const broken = screen.getByRole('option', { name: /broken\.md/ })
    expect(broken.getAttribute('aria-disabled')).toBe('true')
    expect(broken.textContent).toMatch(/no instructions under its header/)
  })

  it('picking a shape keeps the voice, and picking a pace keeps the marker', async () => {
    render(<PersonaSettings />)
    fireEvent.click(await screen.findByRole('button', { name: /^lesson shape/i }))
    fireEvent.click(screen.getByRole('option', { name: /Quick/ }))
    expect(invoke).toHaveBeenCalledWith('personas:set-default', { id: 'guided|quick' })
    await waitFor(() => expect(pill(/^lesson shape/i).textContent).toContain('Quick'))
    fireEvent.click(pill(/^pace/i))
    fireEvent.click(screen.getByRole('option', { name: /Drill/ }))
    expect(invoke).toHaveBeenCalledWith('personas:set-default', { id: 'coach|drill' })
  })

  it('Open folder opens his personas folder', async () => {
    render(<PersonaSettings />)
    fireEvent.click(await screen.findByRole('button', { name: /open folder/i }))
    expect(invoke).toHaveBeenCalledWith('personas:open-folder', undefined)
  })

  it('reads the list again when the window comes back, so a file he just saved appears', async () => {
    render(<PersonaSettings />)
    await screen.findByRole('button', { name: /^voice/i })
    const before = invoke.mock.calls.filter(([c]) => c === 'personas:list').length
    window.dispatchEvent(new Event('focus'))
    await waitFor(() =>
      expect(invoke.mock.calls.filter(([c]) => c === 'personas:list').length).toBe(before + 1)
    )
  })
})
