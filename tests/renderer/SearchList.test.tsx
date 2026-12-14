// @vitest-environment jsdom
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Popover } from '../../src/renderer/src/components/menu/Popover'
import {
  SearchList,
  type ListItem,
  type SearchListHandle
} from '../../src/renderer/src/components/menu/SearchList'

afterEach(cleanup)

const names = [
  'OpenAI',
  'Anthropic',
  'Google Gemini',
  'OpenRouter',
  'Mistral',
  'Groq',
  'xAI',
  'DeepSeek',
  'Together',
  'Fireworks',
  'Cohere',
  'Perplexity'
]
const twelve: ListItem[] = names.map((n, i) => ({
  id: `p${i}`,
  label: n,
  detail: i === 0 ? 'OPENAI_API_KEY' : undefined
}))
const three = twelve.slice(0, 3)

function Harness(props: {
  items: ListItem[]
  last?: ListItem
  onPick: (id: string) => void
}): React.ReactElement {
  const anchor = useRef<HTMLButtonElement>(null)
  const list = useRef<SearchListHandle>(null)
  return (
    <>
      <button ref={anchor}>Add</button>
      <Popover
        anchor={anchor}
        open
        prefer="below"
        onClose={() => {}}
        onPlaced={() => list.current?.focus()}
        label="Providers"
      >
        <SearchList
          ref={list}
          label="Providers"
          items={props.items}
          searchLabel="Search providers"
          emptyText="Nothing matches."
          last={props.last}
          onPick={props.onPick}
        />
      </Popover>
    </>
  )
}
const box = (): HTMLElement => screen.getByRole('combobox', { name: 'Search providers' })
const activeLabel = (el: HTMLElement): string | null => {
  const id = el.getAttribute('aria-activedescendant')
  return id
    ? (document.getElementById(id)?.querySelector('.search-list-name')?.textContent ?? null)
    : null
}

describe('SearchList', () => {
  it('focuses the search box once the popover has placed itself, and lists everything', () => {
    render(<Harness items={twelve} onPick={vi.fn()} />)
    expect(document.activeElement).toBe(box())
    expect(screen.getAllByRole('option')).toHaveLength(12)
    const detail = screen.getByText('OPENAI_API_KEY')
    expect(detail.className).toContain('search-list-detail')
    expect(box().getAttribute('aria-controls')).toBe(screen.getByRole('listbox').id)
    // The box says what it is for before anything is typed.
    expect(box().getAttribute('placeholder')).toBe('Search providers')
  })

  it('filters by label, case-insensitively', () => {
    render(<Harness items={twelve} onPick={vi.fn()} />)
    fireEvent.change(box(), { target: { value: 'GEM' } })
    const rows = screen.getAllByRole('option')
    expect(rows).toHaveLength(1)
    expect(rows[0].textContent).toBe('Google Gemini')
  })

  it('shows the empty text for no match, and Enter picks nothing', () => {
    const onPick = vi.fn()
    render(<Harness items={twelve} onPick={onPick} />)
    fireEvent.change(box(), { target: { value: 'zzz' } })
    expect(screen.getByRole('status').textContent).toBe('Nothing matches.')
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(onPick).not.toHaveBeenCalled()
  })

  it('moves with the arrows, clamped, and picks with Enter', () => {
    const onPick = vi.fn()
    render(<Harness items={twelve} onPick={onPick} />)
    expect(activeLabel(box())).toBe('OpenAI')
    fireEvent.keyDown(box(), { key: 'ArrowUp' })
    expect(activeLabel(box())).toBe('OpenAI')
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    expect(activeLabel(box())).toBe('Anthropic')
    expect(screen.getByRole('option', { selected: true }).textContent).toBe('Anthropic')
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(onPick).toHaveBeenCalledWith('p1')
    fireEvent.keyDown(box(), { key: 'End' })
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    expect(activeLabel(box())).toBe('Perplexity')
    fireEvent.keyDown(box(), { key: 'Home' })
    expect(activeLabel(box())).toBe('OpenAI')
  })

  it('resets the active row to the first match when the filter changes', () => {
    render(<Harness items={twelve} onPick={vi.fn()} />)
    fireEvent.keyDown(box(), { key: 'End' })
    fireEvent.change(box(), { target: { value: 'open' } })
    expect(activeLabel(box())).toBe('OpenAI')
  })

  it('keeps the last item after the matches, even with none', () => {
    const onPick = vi.fn()
    render(<Harness items={twelve} last={{ id: 'custom', label: 'Other' }} onPick={onPick} />)
    fireEvent.change(box(), { target: { value: 'zzz' } })
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Other'])
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(onPick).toHaveBeenCalledWith('custom')
  })

  it('has no search box for a short list: the listbox takes focus and the keys work', () => {
    const onPick = vi.fn()
    render(<Harness items={three} onPick={onPick} />)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
    const list = screen.getByRole('listbox', { name: 'Providers' })
    expect(document.activeElement).toBe(list)
    fireEvent.keyDown(list, { key: 'ArrowDown' })
    expect(activeLabel(list)).toBe('Anthropic')
    fireEvent.keyDown(list, { key: 'Enter' })
    expect(onPick).toHaveBeenCalledWith('p1')
  })

  it('picks on a click', () => {
    const onPick = vi.fn()
    render(<Harness items={twelve} onPick={onPick} />)
    fireEvent.click(screen.getByRole('option', { name: 'Mistral' }))
    expect(onPick).toHaveBeenCalledWith('p4')
  })

  it('ignores Enter and the arrows during an IME composition', () => {
    const onPick = vi.fn()
    render(<Harness items={twelve} onPick={onPick} />)
    fireEvent.keyDown(box(), { key: 'ArrowDown', isComposing: true })
    fireEvent.keyDown(box(), { key: 'ArrowDown', keyCode: 229 })
    expect(activeLabel(box())).toBe('OpenAI')
    fireEvent.keyDown(box(), { key: 'Enter', isComposing: true })
    fireEvent.keyDown(box(), { key: 'Enter', keyCode: 229 })
    expect(onPick).not.toHaveBeenCalled()
  })

  it('keeps the empty line outside the listbox', () => {
    render(<Harness items={twelve} onPick={vi.fn()} />)
    fireEvent.change(box(), { target: { value: 'zzz' } })
    expect(screen.getByRole('listbox').contains(screen.getByRole('status'))).toBe(false)
  })

  it('scrolls the active row into view as the arrows move', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    render(<Harness items={twelve} onPick={vi.fn()} />)
    scroll.mockClear()
    fireEvent.keyDown(box(), { key: 'ArrowDown' })
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' })
    expect(scroll.mock.contexts.at(-1)).toBe(
      document.getElementById(box().getAttribute('aria-activedescendant')!)
    )
    // @ts-expect-error cleanup of the stub
    delete Element.prototype.scrollIntoView
  })
})
