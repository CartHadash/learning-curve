// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { LessonOptionsPicker } from '../../src/renderer/src/components/LessonOptionsPicker'
import { AiContext } from '../../src/renderer/src/ai/AiContext'
import {
  CATALOGUE,
  PROVIDER_IDS,
  tierDefaults,
  type AiView,
  type ProviderId,
  type ProviderView,
  type TierModels
} from '../../src/core/ai/providers'

afterEach(cleanup)

const pill = (label: RegExp): HTMLElement => screen.getByRole('button', { name: label })

describe('LessonOptionsPicker', () => {
  it('shows the chosen model and effort', () => {
    render(<LessonOptionsPicker value={{ model: 'opus', effort: 'low' }} onChange={vi.fn()} />)
    expect(pill(/^model/i).textContent).toContain('Opus')
    expect(pill(/^effort/i).textContent).toContain('Low effort')
  })

  it('reports a change to either one, keeping the other', () => {
    const onChange = vi.fn()
    render(<LessonOptionsPicker value={{ model: 'sonnet', effort: 'high' }} onChange={onChange} />)
    fireEvent.click(pill(/^model/i))
    fireEvent.click(screen.getByRole('option', { name: /Haiku/ }))
    expect(onChange).toHaveBeenLastCalledWith({ model: 'haiku', effort: 'high' })
    fireEvent.click(pill(/^effort/i))
    fireEvent.click(screen.getByRole('option', { name: /Medium effort/ }))
    expect(onChange).toHaveBeenLastCalledWith({ model: 'sonnet', effort: 'medium' })
  })

  it('explains each choice: notes in the menu and the pill title', () => {
    render(<LessonOptionsPicker value={{ model: 'opus', effort: 'high' }} onChange={vi.fn()} />)
    expect(pill(/^model/i).getAttribute('title')).toMatch(/limit fastest/i)
    fireEvent.click(pill(/^model/i))
    expect(screen.getByRole('option', { name: /Opus/ }).textContent).toMatch(/limit fastest/i)
  })

  it('marks how much of the limit each model uses', () => {
    render(<LessonOptionsPicker value={{ model: 'opus', effort: 'high' }} onChange={vi.fn()} />)
    fireEvent.click(pill(/^model/i))
    const level = (name: RegExp): string | null =>
      screen
        .getByRole('option', { name })
        .querySelector('.usage-ticks')
        ?.getAttribute('data-level') ?? null
    expect(level(/Haiku/)).toBe('1')
    expect(level(/Sonnet/)).toBe('2')
    expect(level(/Opus/)).toBe('3')
  })

  it('opens above in the lesson box', () => {
    // jsdom measures everything as 0, which leaves no room above; put the pill mid-window.
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ left: 100, top: 400, width: 80, height: 26 } as DOMRect)
    render(
      <LessonOptionsPicker
        value={{ model: 'opus', effort: 'high' }}
        onChange={vi.fn()}
        placement="above"
      />
    )
    fireEvent.click(pill(/^model/i))
    expect(screen.getByRole('listbox').closest('.popover')?.getAttribute('data-side')).toBe('above')
    rect.mockRestore()
  })
})

describe('LessonOptionsPicker: the frameless row (2026-12-21)', () => {
  const level = (label: RegExp): string | null =>
    pill(label).querySelector('.meter')?.getAttribute('data-level') ?? null

  it('the model shows how fast it uses the limit as a meter', () => {
    render(<LessonOptionsPicker value={{ model: 'sonnet', effort: 'high' }} onChange={vi.fn()} />)
    expect(level(/^model/i)).toBe('2')
    cleanup()
    render(<LessonOptionsPicker value={{ model: 'opus', effort: 'high' }} onChange={vi.fn()} />)
    expect(level(/^model/i)).toBe('3')
    cleanup()
    render(<LessonOptionsPicker value={{ model: 'haiku', effort: 'high' }} onChange={vi.fn()} />)
    expect(level(/^model/i)).toBe('1')
  })

  it('effort shows how hard it thinks as a meter', () => {
    render(<LessonOptionsPicker value={{ model: 'sonnet', effort: 'low' }} onChange={vi.fn()} />)
    expect(level(/^effort/i)).toBe('1')
    cleanup()
    render(<LessonOptionsPicker value={{ model: 'sonnet', effort: 'medium' }} onChange={vi.fn()} />)
    expect(level(/^effort/i)).toBe('2')
  })

  it('the accessible name stays the words, without the meter', () => {
    render(<LessonOptionsPicker value={{ model: 'opus', effort: 'low' }} onChange={vi.fn()} />)
    expect(pill(/^model/i).getAttribute('aria-label')).toBe('Model: Opus')
  })

  it('nothing in the row is cut with an ellipsis', () => {
    const { container } = render(
      <LessonOptionsPicker value={{ model: 'opus', effort: 'low' }} onChange={vi.fn()} />
    )
    for (const el of container.querySelectorAll<HTMLElement>('*')) {
      expect(el.style.textOverflow).not.toBe('ellipsis')
      expect(getComputedStyle(el).textOverflow).not.toBe('ellipsis')
    }
  })
})

describe('LessonOptionsPicker: style', () => {
  const entry = (id: string, name: string): { id: string; name: string; description: string } => ({
    id,
    name,
    description: `${name}.`
  })
  const personas = {
    defaultId: 'guided|balanced',
    practiceDefaultId: 'coach|calm',
    entries: [
      { id: 'guided', name: 'Guided', description: 'Plain and clear.', builtIn: true },
      { id: 'socratic', name: 'Socratic', description: 'Asks, never tells.', builtIn: true },
      { id: 'file:mine.md', name: 'Mine', description: 'My own.', builtIn: false },
      {
        id: 'file:broken.md',
        name: 'broken.md',
        description: '',
        builtIn: false,
        problem: 'This file has no name.'
      }
    ],
    shapes: [entry('balanced', 'Balanced'), entry('quick', 'Quick')],
    markers: [entry('coach', 'Coach'), entry('examiner', 'Examiner')],
    paces: [entry('calm', 'Calm'), entry('drill', 'Drill')],
    roles: [
      entry('mentor', 'Mentor'),
      entry('supervisor', 'Supervisor'),
      entry('client', 'Client'),
      entry('rubber-duck', 'Rubber duck')
    ],
    projectDefaultId: 'role:mentor'
  }
  const base = { model: 'sonnet', effort: 'high' } as const

  it('a lesson offers voice and shape; his own voices sit under Yours, broken files left out', () => {
    render(<LessonOptionsPicker value={base} onChange={vi.fn()} personas={personas} />)
    expect(pill(/^voice/i).textContent).toContain('Guided')
    expect(pill(/^shape/i).textContent).toContain('Balanced')
    expect(screen.queryByRole('button', { name: /^marking/i })).toBeNull()
    fireEvent.click(pill(/^voice/i))
    expect(
      within(screen.getByRole('group', { name: 'Yours' }))
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual([expect.stringContaining('Mine')])
    expect(screen.queryByRole('option', { name: /broken/ })).toBeNull()
    expect(screen.queryByRole('option', { name: /Quick/ })).toBeNull()
  })

  it('picking a voice keeps the shape, and picking a shape keeps the voice', () => {
    const onChange = vi.fn()
    render(
      <LessonOptionsPicker
        value={{ ...base, persona: 'socratic|quick' }}
        onChange={onChange}
        personas={personas}
      />
    )
    fireEvent.click(pill(/^voice/i))
    fireEvent.click(screen.getByRole('option', { name: /Mine/ }))
    expect(onChange).toHaveBeenLastCalledWith({ ...base, persona: 'file:mine.md|quick' })
    fireEvent.click(pill(/^shape/i))
    fireEvent.click(screen.getByRole('option', { name: /Balanced/ }))
    expect(onChange).toHaveBeenLastCalledWith({ ...base, persona: 'socratic|balanced' })
  })

  it('practice offers marking and pace, never a voice', () => {
    const onChange = vi.fn()
    render(
      <LessonOptionsPicker
        value={{ ...base, persona: 'guided|quick' }}
        onChange={onChange}
        personas={personas}
        mode="practice"
      />
    )
    expect(screen.queryByRole('button', { name: /^voice/i })).toBeNull()
    expect(pill(/^marking/i).textContent).toContain('Coach')
    fireEvent.click(pill(/^pace/i))
    fireEvent.click(screen.getByRole('option', { name: /Drill/ }))
    expect(onChange).toHaveBeenLastCalledWith({ ...base, persona: 'coach|drill' })
  })

  it('a voice that can no longer be used is shown first as disabled, and picking another replaces it', () => {
    const onChange = vi.fn()
    render(
      <LessonOptionsPicker
        value={{ ...base, persona: 'file:broken.md' }}
        onChange={onChange}
        personas={personas}
      />
    )
    expect(pill(/^voice/i).textContent).toContain('broken.md (can’t be used)')
    fireEvent.click(pill(/^voice/i))
    const lost = screen.getByRole('option', { name: /broken\.md/ })
    expect(lost.getAttribute('aria-disabled')).toBe('true')
    expect(screen.getAllByRole('option')[0]).toBe(lost)
    fireEvent.click(lost)
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('option', { name: /Socratic/ }))
    expect(onChange).toHaveBeenLastCalledWith({ ...base, persona: 'socratic|balanced' })
  })

  it('a deleted file voice is shown by its file name', () => {
    render(
      <LessonOptionsPicker
        value={{ ...base, persona: 'file:gone.md' }}
        onChange={vi.fn()}
        personas={personas}
      />
    )
    expect(pill(/^voice/i).textContent).toContain('gone.md (can’t be used)')
  })

  it('a project offers one role pill, Mentor by default, and no shape (project roles 2026-12-21)', () => {
    render(
      <LessonOptionsPicker value={base} onChange={vi.fn()} personas={personas} mode="project" />
    )
    expect(pill(/^role/i).textContent).toContain('Mentor')
    expect(screen.queryByRole('button', { name: /^shape/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^voice/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^marking/i })).toBeNull()
  })

  it('the role menu lists the four roles, then his own files', () => {
    render(
      <LessonOptionsPicker value={base} onChange={vi.fn()} personas={personas} mode="project" />
    )
    fireEvent.click(pill(/^role/i))
    expect(
      screen.getAllByRole('option').map((o) => o.querySelector('.menu-option-name')?.textContent)
    ).toEqual(['Mentor', 'Supervisor', 'Client', 'Rubber duck', 'Mine'])
  })

  it('picking a role stores it, and his own file is stored on its own', () => {
    const onChange = vi.fn()
    render(
      <LessonOptionsPicker value={base} onChange={onChange} personas={personas} mode="project" />
    )
    fireEvent.click(pill(/^role/i))
    fireEvent.click(screen.getByRole('option', { name: /Client/ }))
    expect(onChange).toHaveBeenLastCalledWith({ ...base, persona: 'role:client' })
    fireEvent.click(pill(/^role/i))
    fireEvent.click(screen.getByRole('option', { name: /Mine/ }))
    expect(onChange).toHaveBeenLastCalledWith({ ...base, persona: 'file:mine.md' })
  })

  it('a lesson voice brought into Project shows the project default, never a shape', () => {
    render(
      <LessonOptionsPicker
        value={{ ...base, persona: 'socratic|quick' }}
        onChange={vi.fn()}
        personas={{ ...personas, projectDefaultId: 'role:supervisor' }}
        mode="project"
      />
    )
    expect(pill(/^role/i).textContent).toContain('Supervisor')
    expect(screen.queryByRole('button', { name: /^shape/i })).toBeNull()
  })

  it('a role brought into a lesson or practice shows their own defaults', () => {
    const value = { ...base, persona: 'role:client' }
    render(<LessonOptionsPicker value={value} onChange={vi.fn()} personas={personas} />)
    expect(pill(/^voice/i).textContent).toContain('Guided')
    expect(pill(/^voice/i).textContent).not.toMatch(/can’t be used/)
    expect(pill(/^shape/i).textContent).toContain('Balanced')
    cleanup()
    render(
      <LessonOptionsPicker
        value={value}
        onChange={vi.fn()}
        personas={{ ...personas, practiceDefaultId: 'examiner|drill' }}
        mode="practice"
      />
    )
    expect(pill(/^marking/i).textContent).toContain('Examiner')
    expect(pill(/^pace/i).textContent).toContain('Drill')
  })

  it('voice, shape and role carry their quiet glyph', () => {
    render(<LessonOptionsPicker value={base} onChange={vi.fn()} personas={personas} />)
    expect(pill(/^voice/i).querySelector('.pill-button-icon .glyph')).toBeTruthy()
    expect(pill(/^shape/i).querySelector('.pill-button-icon .glyph')).toBeTruthy()
    cleanup()
    render(
      <LessonOptionsPicker value={base} onChange={vi.fn()} personas={personas} mode="project" />
    )
    expect(pill(/^role/i).querySelector('.pill-button-icon .glyph')).toBeTruthy()
  })

  it('offers no style where none applies (writing a paper)', () => {
    render(<LessonOptionsPicker value={base} onChange={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /^voice/i })).toBeNull()
  })
})

describe('LessonOptionsPicker: other AIs', () => {
  /** A view with `active` in use, its tier models set to `models`. */
  const viewWith = (active: ProviderId, models?: TierModels): AiView => {
    const providers = {} as Record<ProviderId, ProviderView>
    for (const id of PROVIDER_IDS) {
      const stored = id === active && models ? models : {}
      providers[id] = {
        address: null,
        models: id === active && models ? models : { ...CATALOGUE[id].defaults },
        defaults: tierDefaults(id, stored),
        key: null,
        missing: []
      }
    }
    return { active, chosen: active, added: [], keychain: true, providers }
  }
  const show = (ai: AiView | null): void => {
    render(
      <AiContext.Provider value={ai}>
        <LessonOptionsPicker value={{ model: 'sonnet', effort: 'high' }} onChange={vi.fn()} />
      </AiContext.Provider>
    )
  }

  it('names each choice by its tier and the provider’s model', () => {
    show(viewWith('openai', { quick: 'gpt-5-mini', standard: 'gpt-5', careful: '' }))
    expect(pill(/^model/i).textContent).toContain('Standard · gpt-5')
    expect(pill(/^model/i).getAttribute('title')).toBe('Strong teaching at a steady cost')
    fireEvent.click(pill(/^model/i))
    const standard = screen.getByRole('option', { name: /Standard · gpt-5/ })
    expect(standard.textContent).toMatch(/Strong teaching at a steady cost/)
    expect(standard.querySelector('.usage-ticks')?.getAttribute('data-level')).toBe('2')
    expect(screen.getByRole('option', { name: /Most careful · gpt-5/ })).toBeTruthy()
    expect(screen.getByRole('option', { name: /Quick · gpt-5-mini/ })).toBeTruthy()
    expect(screen.queryByRole('option', { name: /Sonnet/ })).toBeNull()
  })

  it('keeps Claude’s names for Claude with a key, and with no provider known', () => {
    show(viewWith('claude-key'))
    expect(pill(/^model/i).textContent).toContain('Sonnet')
    cleanup()
    show(null)
    expect(pill(/^model/i).textContent).toContain('Sonnet')
  })
})
