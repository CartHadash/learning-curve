// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { GraphScreen } from '../../src/renderer/src/graph/GraphScreen'
import { DEFAULT_VIEW } from '../../src/core/graph/view-settings'
import type { IdeaListItem } from '../../src/shared/ipc'

afterEach(cleanup)

const idea = (id: number, text: string): IdeaListItem => ({
  id,
  text,
  createdAt: '',
  updatedAt: '',
  from: [{ kind: 'session' as const, sourceId: 's1', label: 'Distance from a point to a plane' }]
})
const items = [idea(1, 'The normal of ax+by+cz=d is (a,b,c)'), idea(2, 'Distance is |AP·n|/|n|')]

let invoke: ReturnType<typeof vi.fn>
let auto = true
let tidyAvailable = true
let deleted: number[] = []
let mapData: unknown
const mapOf = (n: number, total = n): unknown => ({
  ideas: Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    text: `Idea ${i + 1}`,
    group: 'session:s1',
    sources: ['session:s1']
  })),
  links: [],
  groups: [{ key: 'session:s1', label: 'Distance from a point to a plane', count: n }],
  total
})
/** The ideas now live behind the Chains tab, under their lesson. */
const openList = async (): Promise<void> => {
  fireEvent.click(await screen.findByRole('tab', { name: 'Trails' }))
  fireEvent.click(await screen.findByRole('button', { name: /Distance from a point to a plane/ }))
}
/** Select mode shows the tick boxes. */
const startSelecting = async (): Promise<void> => {
  fireEvent.click(await screen.findByRole('button', { name: 'Select' }))
}

beforeEach(() => {
  auto = true
  tidyAvailable = true
  deleted = []
  mapData = mapOf(2)
  invoke = vi.fn(async (channel: string, req: Record<string, unknown> | undefined) => {
    switch (channel) {
      case 'graph:list':
        return req?.query ? { items: [items[1]], total: 1 } : { items, total: 2 }
      case 'graph:chains':
        return [
          {
            key: 'session:s1',
            label: 'Distance from a point to a plane',
            newest: '2026-12-01T10:00:00.000Z',
            ideas: 2,
            chains: [],
            alone: [
              { id: 1, name: null, text: items[0].text },
              { id: 2, name: null, text: items[1].text }
            ].filter((i) => !deleted.includes(i.id))
          }
        ]
      case 'graph:idea':
        return {
          idea: items[0],
          from: items[0].from,
          chains: [
            {
              id: 9,
              premises: [items[0]],
              conclusion: items[1],
              note: 'use the normal'
            },
            { id: 10, premises: [items[1]], conclusion: items[0], note: null }
          ]
        }
      case 'graph:delete':
        deleted.push(req?.id as number)
        return undefined
      case 'graph:tidy-available':
        return tidyAvailable
      case 'graph:update':
        return { ...items[0], text: req?.text }
      case 'graph:auto':
        if (typeof req?.on === 'boolean') auto = req.on
        return auto
      case 'graph:runs':
        return []
      case 'graph:map':
        return mapData
      case 'graph:view-get':
        return DEFAULT_VIEW
      case 'graph:view-set':
        return { ...DEFAULT_VIEW, ...req }
      default:
        return undefined
    }
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})

describe('GraphScreen', () => {
  it('lists ideas with where each came from', async () => {
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    await openList()
    expect(await screen.findByText('The normal of ax+by+cz=d is (a,b,c)')).toBeTruthy()
    expect(screen.getAllByText(/Distance from a point to a plane/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/2 ideas/).length).toBeGreaterThan(0)
  })

  it('searching asks again with the query', async () => {
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'distance' } })
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('graph:list', { offset: 0, query: 'distance' })
    )
  })

  it('shows what an idea builds on and leads to', async () => {
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    await openList()
    fireEvent.click(await screen.findByText('The normal of ax+by+cz=d is (a,b,c)'))
    const card = await screen.findByRole('article', { name: 'Idea' })
    await waitFor(() => expect(card.querySelectorAll('.idea-chain')).toHaveLength(2))
    expect(within(card).getByText(': use the normal')).toBeTruthy()
  })

  it('editing an idea saves on Enter and cancels on Esc', async () => {
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    await openList()
    fireEvent.click(await screen.findByText('The normal of ax+by+cz=d is (a,b,c)'))
    fireEvent.click(await screen.findByRole('button', { name: /edit/i }))
    const box = screen.getByRole('textbox', { name: 'Idea text' })
    fireEvent.change(box, { target: { value: 'Changed my mind' } })
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(invoke).not.toHaveBeenCalledWith('graph:update', expect.anything())
    fireEvent.click(screen.getByRole('button', { name: /edit/i }))
    const again = screen.getByRole('textbox', { name: 'Idea text' })
    fireEvent.change(again, { target: { value: 'The normal of the plane is (a,b,c)' } })
    fireEvent.keyDown(again, { key: 'Enter' })
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('graph:update', {
        id: 1,
        text: 'The normal of the plane is (a,b,c)',
        name: ''
      })
    )
  })

  it('deleting asks first, naming how many trails go with it', async () => {
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    await openList()
    fireEvent.click(await screen.findByText('The normal of ax+by+cz=d is (a,b,c)'))
    fireEvent.click(await screen.findByRole('button', { name: /^delete$/i }))
    expect(screen.getByText(/delete this idea and its 2 trails\?/i)).toBeTruthy()
    expect(invoke).not.toHaveBeenCalledWith('graph:delete', expect.anything())
    fireEvent.click(screen.getByRole('button', { name: /yes, delete/i }))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('graph:delete', { id: 1 }))
  })

  it('marks the graph seen once, after its map has loaded', async () => {
    const { container } = render(<GraphScreen onOpenLesson={vi.fn()} />)
    await waitFor(() => expect(container.querySelectorAll('[data-idea]')).toHaveLength(2))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('graph:seen', undefined))
    const mapAt = invoke.mock.calls.findIndex((c) => c[0] === 'graph:map')
    const seenAt = invoke.mock.calls.findIndex((c) => c[0] === 'graph:seen')
    expect(seenAt).toBeGreaterThan(mapAt)
    // Searching loads the map again, but it is still one visit.
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'normal' } })
    await waitFor(() =>
      expect(invoke.mock.calls.filter((c) => c[0] === 'graph:map').length).toBeGreaterThan(1)
    )
    expect(invoke.mock.calls.filter((c) => c[0] === 'graph:seen')).toHaveLength(1)
  })

  it('opens on the graph and switches to the chains', async () => {
    const { container } = render(<GraphScreen onOpenLesson={vi.fn()} />)
    await waitFor(() => expect(container.querySelectorAll('[data-idea]')).toHaveLength(2))
    expect(screen.getByRole('tab', { name: 'Graph' }).getAttribute('aria-selected')).toBe('true')
    await openList()
    expect(await screen.findByText('Distance is |AP·n|/|n|')).toBeTruthy()
  })

  it('switching to Chains and back keeps every dot where it was, the hidden map out of reach', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    )
    try {
      const { container } = render(<GraphScreen onOpenLesson={vi.fn()} />)
      await waitFor(() => expect(container.querySelectorAll('[data-idea]')).toHaveLength(2))
      // A physics change re-settles the dots from where they are (reduced motion: at once).
      fireEvent.click(screen.getByRole('button', { name: 'Arrange' }))
      const push = await screen.findByRole('slider', { name: 'Spacing' })
      fireEvent.change(push, { target: { value: '0' } })
      fireEvent.keyDown(push, { key: 'Escape' })
      const where = (): string[] =>
        [...container.querySelectorAll('[data-idea]')].map((n) => n.getAttribute('transform')!)
      const tuned = where()
      fireEvent.click(screen.getByRole('tab', { name: 'Trails' }))
      await screen.findByRole('button', { name: /Distance from a point to a plane/ })
      const body = container.querySelector('.graph-body-map')!
      expect(body.hasAttribute('hidden')).toBe(true)
      expect(screen.queryByRole('button', { name: 'Idea 1' })).toBeNull()
      fireEvent.click(screen.getByRole('tab', { name: 'Graph' }))
      expect(body.hasAttribute('hidden')).toBe(false)
      expect(where()).toEqual(tuned)
      expect(invoke.mock.calls.filter((c) => c[0] === 'graph:pins-get')).toHaveLength(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('from one lesson, the Chains tab shows only that lesson, open', async () => {
    render(<GraphScreen sourceId="s1" onOpenLesson={vi.fn()} />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Trails' }))
    const lesson = await screen.findByRole('button', { name: /Distance from a point to a plane/ })
    expect(lesson.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('button', { name: 'Show all' })).toBeTruthy()
  })

  it('has a Graph and a Trails tab and no pager', async () => {
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    const tabs = (await screen.findAllByRole('tab')).map((t) => t.textContent)
    expect(tabs).toEqual(['Graph', 'Trails'])
    fireEvent.click(screen.getByRole('tab', { name: 'Trails' }))
    await screen.findByRole('button', { name: /Distance from a point to a plane/ })
    expect(screen.queryByRole('button', { name: 'Newer' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Older' })).toBeNull()
  })

  it('clicking a dot opens its idea card', async () => {
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Idea 1' }))
    expect(await screen.findByRole('article', { name: 'Idea' })).toBeTruthy()
    expect(invoke).toHaveBeenCalledWith('graph:idea', { id: 1 })
  })

  it("an idea's card closes from its × button and leaves the graph open", async () => {
    const onClose = vi.fn()
    render(<GraphScreen onOpenLesson={vi.fn()} onClose={onClose} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Idea 1' }))
    await screen.findByRole('article', { name: 'Idea' })
    fireEvent.click(screen.getByRole('button', { name: 'Close this idea' }))
    expect(screen.queryByRole('article', { name: 'Idea' })).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Esc closes an open idea first, then the graph', async () => {
    const onClose = vi.fn()
    render(<GraphScreen onOpenLesson={vi.fn()} onClose={onClose} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Idea 1' }))
    await screen.findByRole('article', { name: 'Idea' })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('article', { name: 'Idea' })).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('clicking empty space on the map closes the idea', async () => {
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Idea 1' }))
    await screen.findByRole('article', { name: 'Idea' })
    fireEvent.click(screen.getByLabelText('Your ideas as a graph'))
    expect(screen.queryByRole('article', { name: 'Idea' })).toBeNull()
  })

  it('Tidy up shows a preview first and applies it only on Apply', async () => {
    const concepts = [
      {
        text: 'Views and copies in NumPy',
        example: 'x[2:6] is a view',
        area: 'Programming',
        tag: 'numpy',
        from: [1, 2]
      }
    ]
    const base = invoke.getMockImplementation() as (c: string, r: unknown) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, req: unknown) => {
      if (channel === 'graph:tidy-preview') return { concepts, before: 2 }
      if (channel === 'graph:tidy-apply') return { before: 2, after: 1 }
      return base(channel, req)
    })
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Tidy up' }))
    const panel = await screen.findByRole('region', { name: 'Tidy up your graph' })
    expect(within(panel).getByText('2 ideas become 1 concept.')).toBeTruthy()
    expect(within(panel).getByText('Views and copies in NumPy')).toBeTruthy()
    expect(within(panel).getByText(/numpy · Programming/)).toBeTruthy()
    expect(invoke).not.toHaveBeenCalledWith('graph:tidy-apply', expect.anything())
    fireEvent.click(within(panel).getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('graph:tidy-apply', { concepts }))
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Tidy up your graph' })).toBeNull()
    )
  })

  it('offers no Tidy up once the one tidy-up has been applied', async () => {
    tidyAvailable = false
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('graph:tidy-available', undefined))
    await screen.findByLabelText('Your ideas as a graph')
    expect(screen.queryByRole('button', { name: 'Tidy up' })).toBeNull()
  })

  it('Tidy up disappears after Apply', async () => {
    const base = invoke.getMockImplementation() as (c: string, r: unknown) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, req: unknown) => {
      if (channel === 'graph:tidy-preview')
        return { concepts: [{ text: 'Views and copies', from: [1, 2] }], before: 2 }
      if (channel === 'graph:tidy-apply') {
        tidyAvailable = false
        return { before: 2, after: 1 }
      }
      return base(channel, req)
    })
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Tidy up' }))
    const panel = await screen.findByRole('region', { name: 'Tidy up your graph' })
    fireEvent.click(within(panel).getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tidy up' })).toBeNull())
  })

  it('Esc closes the tidy-up first, not the graph', async () => {
    const base = invoke.getMockImplementation() as (c: string, r: unknown) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, req: unknown) => {
      if (channel === 'graph:tidy-preview') return new Promise(() => undefined)
      return base(channel, req)
    })
    const onClose = vi.fn()
    render(<GraphScreen onOpenLesson={vi.fn()} onClose={onClose} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Tidy up' }))
    await screen.findByRole('region', { name: 'Tidy up your graph' })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Tidy up your graph' })).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Cancel closes the tidy-up without changing anything', async () => {
    const base = invoke.getMockImplementation() as (c: string, r: unknown) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, req: unknown) => {
      if (channel === 'graph:tidy-preview')
        return {
          concepts: [{ text: 'Views and copies', example: null, area: null, tag: null, from: [1] }],
          before: 2
        }
      return base(channel, req)
    })
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Tidy up' }))
    const panel = await screen.findByRole('region', { name: 'Tidy up your graph' })
    fireEvent.click(within(panel).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('region', { name: 'Tidy up your graph' })).toBeNull()
    expect(invoke).not.toHaveBeenCalledWith('graph:tidy-apply', expect.anything())
  })

  it('a failed tidy-up says so plainly', async () => {
    const base = invoke.getMockImplementation() as (c: string, r: unknown) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, req: unknown) => {
      if (channel === 'graph:tidy-preview')
        throw new Error(
          "Error invoking remote method 'graph:tidy-preview': Error: The tidy-up came back empty."
        )
      return base(channel, req)
    })
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Tidy up' }))
    expect(await screen.findByText('The tidy-up came back empty.')).toBeTruthy()
  })

  it('says when only the newest ideas are drawn', async () => {
    mapData = mapOf(400, 450)
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    expect(await screen.findByText(/showing your newest 400 of 450 ideas/i)).toBeTruthy()
  })

  it('an empty graph shows the friendly message', async () => {
    mapData = mapOf(0)
    invoke.mockImplementation(async (channel: string) =>
      channel === 'graph:map'
        ? mapData
        : channel === 'graph:list'
          ? { items: [], total: 0 }
          : channel === 'graph:runs'
            ? []
            : channel === 'graph:auto'
              ? true
              : undefined
    )
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    expect(await screen.findByText(/ideas appear here as you finish lessons/i)).toBeTruthy()
  })

  it('in the graph, a search says when nothing matches or matches are older than those drawn', async () => {
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    await screen.findByRole('tab', { name: 'Graph' })
    // The list mock answers a query with idea 2 ("Distance…"), which the map (ids 1–2) draws.
    mapData = mapOf(1)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'distance' } })
    expect(await screen.findByText(/1 idea matches.*older than the ideas drawn/i)).toBeTruthy()
    invoke.mockImplementation(async (channel: string, req: Record<string, unknown> | undefined) =>
      channel === 'graph:list'
        ? req?.query
          ? { items: [], total: 0 }
          : { items, total: 2 }
        : channel === 'graph:map'
          ? mapData
          : channel === 'graph:auto'
            ? true
            : channel === 'graph:runs'
              ? []
              : undefined
    )
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } })
    expect(await screen.findByText(/no ideas match that/i)).toBeTruthy()
  })

  it('the automatic toggle reflects and changes the setting', async () => {
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    const toggle = (await screen.findByRole('checkbox', {
      name: /add ideas from lessons automatically/i
    })) as HTMLInputElement
    await waitFor(() => expect(toggle.checked).toBe(true))
    fireEvent.click(toggle)
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('graph:auto', { on: false }))
  })

  it('offers Retry for a failed file run too', async () => {
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'graph:runs')
        return [
          {
            kind: 'file',
            sourceId: '4',
            status: 'failed',
            added: 0,
            reused: 0,
            error: 'Claude is busy.',
            ranAt: ''
          }
        ]
      if (channel === 'graph:list') return { items, total: 2 }
      if (channel === 'graph:auto') return true
      return undefined
    })
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /retry/i }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('graph:retry', { kind: 'file', sourceId: '4' })
    )
  })

  it('Practise these starts practice with the ticked ideas', async () => {
    const onPractise = vi.fn()
    render(<GraphScreen onOpenLesson={vi.fn()} onPractise={onPractise} />)
    await openList()
    await startSelecting()
    fireEvent.click(await screen.findByRole('checkbox', { name: /select the normal of/i }))
    fireEvent.click(screen.getByRole('checkbox', { name: /select distance is/i }))
    expect(screen.getByText('2 ideas selected')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Practise' }))
    expect(onPractise).toHaveBeenCalledWith([1, 2])
  })

  it('offers to add earlier lessons, saying how many', async () => {
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'graph:list') return { items: [], total: 0 }
      if (channel === 'graph:earlier') return 3
      if (channel === 'graph:auto') return true
      if (channel === 'graph:runs') return []
      return undefined
    })
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    fireEvent.click(
      await screen.findByRole('button', { name: /add ideas from your 3 earlier lessons/i })
    )
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('graph:add-earlier', undefined))
  })

  it('closes on Esc, and from its Esc button', async () => {
    const onClose = vi.fn()
    render(<GraphScreen onOpenLesson={vi.fn()} onClose={onClose} />)
    await screen.findByRole('tab', { name: 'Trails' })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: /^Close your graph/ }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('Esc in the search box clears the search first, then closes', async () => {
    const onClose = vi.fn()
    render(<GraphScreen onOpenLesson={vi.fn()} onClose={onClose} />)
    const search = (await screen.findByLabelText('Search your ideas')) as HTMLInputElement
    search.focus()
    fireEvent.change(search, { target: { value: 'planes' } })
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(search.value).toBe('')
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Practise these says why when practice could not start', async () => {
    const onPractise = vi.fn(async () => {
      throw new Error(
        "Error invoking remote method 'sessions:create': Error: Those ideas are no longer in your graph."
      )
    })
    render(<GraphScreen onOpenLesson={vi.fn()} onPractise={onPractise} />)
    await openList()
    await startSelecting()
    fireEvent.click(await screen.findByRole('checkbox', { name: /select the normal of/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Practise' }))
    expect(await screen.findByText('Those ideas are no longer in your graph.')).toBeTruthy()
  })

  it('a deleted idea is no longer ticked for practice', async () => {
    render(<GraphScreen onOpenLesson={vi.fn()} onPractise={vi.fn()} />)
    await openList()
    await startSelecting()
    fireEvent.click(await screen.findByRole('checkbox', { name: /select the normal of/i }))
    fireEvent.click(screen.getByRole('checkbox', { name: /select distance is/i }))
    fireEvent.click(screen.getByText('The normal of ax+by+cz=d is (a,b,c)'))
    const card = await screen.findByRole('article', { name: 'Idea' })
    fireEvent.click(await within(card).findByRole('button', { name: /^delete$/i }))
    fireEvent.click(screen.getByRole('button', { name: /yes, delete/i }))
    expect(await screen.findByText('1 idea selected')).toBeTruthy()
  })

  it('a graph that fails to load says so, with Retry', async () => {
    let fail = true
    const base = invoke.getMockImplementation() as (c: string, p: unknown) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, p: unknown) => {
      if (channel === 'graph:map' && fail) throw new Error('database is locked')
      return base(channel, p)
    })
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    expect(await screen.findByText(/couldn.t draw your graph/i)).toBeTruthy()
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.queryByText(/couldn.t draw your graph/i)).toBeNull())
  })

  it('the notes under the map stack in one column, never on top of each other', async () => {
    mapData = { ...(mapOf(2) as object), total: 500 } // more ideas than drawn: one note
    const { container } = render(<GraphScreen onOpenLesson={vi.fn()} />)
    fireEvent.change(await screen.findByLabelText('Search your ideas'), {
      target: { value: 'zzz' }
    })
    await screen.findByText(/showing your newest/i)
    const notes = container.querySelectorAll('.graph-note')
    expect(notes.length).toBeGreaterThan(0)
    for (const n of notes) expect(n.parentElement!.classList.contains('graph-notes')).toBe(true)
  })

  it('is called What you know', async () => {
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    expect(await screen.findByRole('heading', { name: 'What you know' })).toBeTruthy()
  })

  it("an idea's card shows its tag, area and example, and can start practice on it", async () => {
    const base = invoke.getMockImplementation() as (c: string, r: unknown) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, req: unknown) => {
      if (channel === 'graph:idea')
        return {
          idea: { ...items[0], example: 'For $x+y+z=1$ the normal is $(1,1,1)$', tag: 'vectors' },
          areaName: 'Mathematics',
          from: items[0].from,
          chains: []
        }
      return base(channel, req)
    })
    const onPractise = vi.fn()
    render(<GraphScreen onOpenLesson={vi.fn()} onPractise={onPractise} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Idea 1' }))
    const card = await screen.findByRole('article', { name: 'Idea' })
    expect(await within(card).findByText('vectors · Mathematics')).toBeTruthy()
    expect(within(card).getByText('For example')).toBeTruthy()
    fireEvent.click(within(card).getByRole('button', { name: 'Practise this idea' }))
    expect(onPractise).toHaveBeenCalledWith([1])
  })

  it('an old idea with no example shows no "For example"', async () => {
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Idea 1' }))
    const card = await screen.findByRole('article', { name: 'Idea' })
    expect(within(card).queryByText('For example')).toBeNull()
  })

  it("a next idea's card starts a lesson on it, or hides it for good", async () => {
    mapData = {
      ...(mapOf(2) as object),
      next: [{ id: 4, text: 'Distance between skew lines', areaId: null, tag: null, after: [1] }]
    }
    const onStartLesson = vi.fn()
    render(<GraphScreen onOpenLesson={vi.fn()} onStartLesson={onStartLesson} />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Not learned yet: Distance between skew lines' })
    )
    const card = await screen.findByRole('article', { name: 'Next idea' })
    expect(within(card).getByText('Builds on')).toBeTruthy()
    expect(within(card).getByText('Idea 1')).toBeTruthy()
    fireEvent.click(within(card).getByRole('button', { name: 'Start a lesson on this' }))
    expect(onStartLesson).toHaveBeenCalledWith('Distance between skew lines')
    fireEvent.click(within(card).getByRole('button', { name: 'Not interested' }))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('graph:next-dismiss', { id: 4 }))
  })

  it("a named next idea's card heads with its name and lists what it builds on by name", async () => {
    mapData = {
      ...(mapOf(2) as object),
      ideas: [1, 2].map((id) => ({
        id,
        text: `Idea ${id} says something long`,
        name: id === 1 ? 'Vectors' : null,
        group: 'g',
        sources: []
      })),
      next: [
        {
          id: 4,
          text: 'Distance between skew lines',
          name: 'Skew distance',
          areaId: null,
          tag: null,
          after: [1]
        }
      ]
    }
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Not learned yet: Skew distance: Distance between skew lines'
      })
    )
    const card = await screen.findByRole('article', { name: 'Next idea' })
    expect(within(card).getByRole('heading', { name: 'Skew distance' })).toBeTruthy()
    expect(within(card).getByText('Distance between skew lines')).toBeTruthy()
    expect(within(card).getByText('Vectors')).toBeTruthy()
    expect(within(card).queryByText('Idea 1 says something long')).toBeNull()
  })

  it('renaming an area sends the new name and redraws', async () => {
    mapData = {
      ...(mapOf(2) as object),
      ideas: [1, 2].map((id) => ({ id, text: `Idea ${id}`, group: 'g', sources: [], areaId: '3' })),
      areas: [{ id: '3', name: 'Maths', colour: '#A78BFA', count: 2 }]
    }
    // Area names show (and can be renamed) once zoomed out past "Names until zoom".
    const base = invoke.getMockImplementation() as (
      channel: string,
      req: Record<string, unknown> | undefined
    ) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, req: Record<string, unknown> | undefined) =>
      channel === 'graph:view-get' ? { ...DEFAULT_VIEW, labelsUntil: 1.5 } : base(channel, req)
    )
    render(<GraphScreen onOpenLesson={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Rename the area Maths' }))
    const box = screen.getByRole('textbox', { name: 'Area name' })
    fireEvent.change(box, { target: { value: 'Mathematics' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('graph:area-rename', { id: 3, name: 'Mathematics' })
    )
  })

  it('says why practice on one idea could not start', async () => {
    mapData = {
      ...(mapOf(2) as object),
      ideas: [{ id: 1, text: 'Idea 1', group: 'g', sources: [], subjectId: null }],
      subjects: [{ id: '', name: 'Other', colour: '', count: 1 }]
    }
    const onPractise = vi.fn(() => Promise.reject(new Error('Sign in to Claude first.')))
    render(<GraphScreen onOpenLesson={vi.fn()} onPractise={onPractise} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Idea 1' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Practise this idea' }))
    expect(await screen.findByText('Sign in to Claude first.')).toBeTruthy()
  })

  it("a fading idea's card says so and offers a review of it", async () => {
    mapData = {
      ...(mapOf(2) as object),
      ideas: [
        {
          id: 1,
          text: 'Idea 1',
          group: 'g',
          sources: [],
          subjectId: null,
          fading: true,
          due: '2026-11-08'
        },
        {
          id: 2,
          text: 'Idea 2',
          group: 'g',
          sources: [],
          subjectId: null,
          fading: false,
          due: '2026-12-18'
        }
      ],
      subjects: [{ id: '', name: 'Other', colour: '', count: 2 }]
    }
    const onReview = vi.fn(() => Promise.resolve())
    render(<GraphScreen onOpenLesson={vi.fn()} onReview={onReview} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Idea 1' }))
    expect(await screen.findByText('Fading since Sun 8 Nov.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Review this idea' }))
    expect(onReview).toHaveBeenCalledWith([1])
  })

  describe('Flip cards in the header', () => {
    const near = (): unknown => ({
      ideas: [7, 8, 9, 10].map((id) => ({
        id,
        text: `Idea ${id}`,
        group: 'session:s1',
        sources: ['session:s1']
      })),
      links: [
        { source: 7, target: 8 },
        { source: 9, target: 7 },
        { source: 8, target: 10 }
      ],
      groups: [{ key: 'session:s1', label: 'Distance from a point to a plane', count: 4 }],
      total: 4
    })

    it('flips the search hits drawn in the graph', async () => {
      const base = invoke.getMockImplementation() as (
        c: string,
        req: Record<string, unknown> | undefined
      ) => Promise<unknown>
      invoke.mockImplementation(async (c: string, req: Record<string, unknown> | undefined) =>
        c === 'graph:list' && req?.query ? { items, total: 2 } : base(c, req)
      )
      const onFlashcards = vi.fn()
      render(<GraphScreen onOpenLesson={vi.fn()} onFlashcards={onFlashcards} />)
      await screen.findByRole('button', { name: 'Idea 1' })
      expect(screen.queryByRole('button', { name: /^Flip \d+ cards?$/ })).toBeNull()
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'normal' } })
      fireEvent.click(await screen.findByRole('button', { name: 'Flip 2 cards' }))
      expect(onFlashcards).toHaveBeenCalledWith([1, 2], {})
    })

    it('with no search, flips the selected idea and its neighbours', async () => {
      mapData = near()
      const onFlashcards = vi.fn()
      render(<GraphScreen onOpenLesson={vi.fn()} focusId={7} onFlashcards={onFlashcards} />)
      fireEvent.click(await screen.findByRole('button', { name: 'Flip 3 cards' }))
      expect(onFlashcards).toHaveBeenCalledWith([7, 8, 9], { focusId: 7 })
    })

    it('one card is "Flip 1 card"', async () => {
      render(<GraphScreen onOpenLesson={vi.fn()} focusId={1} onFlashcards={vi.fn()} />)
      expect(await screen.findByRole('button', { name: 'Flip 1 card' })).toBeTruthy()
    })

    it('offers nothing to flip with nothing lit or selected, or without onFlashcards', async () => {
      const { unmount } = render(<GraphScreen onOpenLesson={vi.fn()} onFlashcards={vi.fn()} />)
      await screen.findByRole('button', { name: 'Idea 1' })
      expect(screen.queryByRole('button', { name: /^Flip/ })).toBeNull()
      unmount()
      render(<GraphScreen onOpenLesson={vi.fn()} focusId={1} />)
      await screen.findByRole('button', { name: 'Idea 1' })
      expect(screen.queryByRole('button', { name: /^Flip/ })).toBeNull()
    })

    it('Flashcards on the Chains tab passes the ticked ideas, the open idea and the tab', async () => {
      const onFlashcards = vi.fn()
      render(<GraphScreen onOpenLesson={vi.fn()} onFlashcards={onFlashcards} />)
      await openList()
      fireEvent.click(await screen.findByText('The normal of ax+by+cz=d is (a,b,c)'))
      await screen.findByRole('article', { name: 'Idea' })
      await startSelecting()
      fireEvent.click(await screen.findByLabelText(/^Select Distance is/))
      fireEvent.click(screen.getByRole('button', { name: 'Flashcards' }))
      expect(onFlashcards).toHaveBeenCalledWith([2], { focusId: 1, tab: 'chains', ticked: [2] })
    })

    it('a failed start says why under the header', async () => {
      const onFlashcards = vi.fn(() => Promise.reject(new Error('No cards here.')))
      render(<GraphScreen onOpenLesson={vi.fn()} focusId={1} onFlashcards={onFlashcards} />)
      fireEvent.click(await screen.findByRole('button', { name: 'Flip 1 card' }))
      expect((await screen.findByRole('alert')).textContent).toContain('No cards here.')
    })

    it('coming back from a session, focus goes to the Flip button', async () => {
      render(<GraphScreen onOpenLesson={vi.fn()} focusId={1} onFlashcards={vi.fn()} returnFocus />)
      const flip = await screen.findByRole('button', { name: 'Flip 1 card' })
      await waitFor(() => expect(document.activeElement).toBe(flip))
    })

    it('coming back to Chains: the Chains tab, the ticks, and focus on Flashcards', async () => {
      render(
        <GraphScreen
          onOpenLesson={vi.fn()}
          onFlashcards={vi.fn()}
          initialTab="chains"
          initialTicked={[2]}
          returnFocus
        />
      )
      const bar = await screen.findByRole('region', { name: 'Select' })
      expect(screen.getByRole('tab', { name: 'Trails' }).getAttribute('aria-selected')).toBe('true')
      expect(within(bar).getByText('1 idea selected')).toBeTruthy()
      const flash = within(bar).getByRole('button', { name: 'Flashcards' })
      await waitFor(() => expect(document.activeElement).toBe(flash))
      expect(screen.queryByRole('button', { name: /^Flip/ })).toBeNull()
    })

    it('coming back to Chains with the ticked ideas gone, focus goes to the Chains tab', async () => {
      render(
        <GraphScreen
          onOpenLesson={vi.fn()}
          focusId={1}
          onFlashcards={vi.fn()}
          initialTab="chains"
          initialTicked={[99]}
          returnFocus
        />
      )
      const chains = await screen.findByRole('tab', { name: 'Trails' })
      await waitFor(() => expect(document.activeElement).toBe(chains))
      expect(screen.queryByRole('region', { name: 'Select' })).toBeNull()
    })

    it('coming back with nothing to flip, focus goes to the open tab', async () => {
      render(<GraphScreen onOpenLesson={vi.fn()} onFlashcards={vi.fn()} returnFocus />)
      await screen.findByRole('button', { name: 'Idea 1' })
      await waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Graph' }))
      )
    })
  })

  describe('View panel', () => {
    it('opens from the View button, saves a change debounced, and returns focus on Esc', async () => {
      render(<GraphScreen onOpenLesson={vi.fn()} />)
      const btn = await screen.findByRole('button', { name: 'Arrange' })
      fireEvent.click(btn)
      const dot = await screen.findByRole('slider', { name: 'Name size' })
      vi.useFakeTimers()
      try {
        fireEvent.change(dot, { target: { value: '6' } })
        expect(invoke).not.toHaveBeenCalledWith('graph:view-set', expect.anything())
        await vi.advanceTimersByTimeAsync(350)
      } finally {
        vi.useRealTimers()
      }
      expect(invoke).toHaveBeenCalledWith('graph:view-set', { labelSize: 1.1 })
      fireEvent.keyDown(screen.getByRole('slider', { name: 'Name size' }), { key: 'Escape' })
      expect(screen.queryByRole('slider', { name: 'Name size' })).toBeNull()
      expect(document.activeElement).toBe(btn)
    })

    it('Reset to defaults also lets go of his dragged dots', async () => {
      render(<GraphScreen onOpenLesson={vi.fn()} />)
      fireEvent.click(await screen.findByRole('button', { name: 'Arrange' }))
      await screen.findByRole('slider', { name: 'Name size' })
      expect(invoke).not.toHaveBeenCalledWith('graph:pins-set', expect.anything())
      fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }))
      expect(invoke).toHaveBeenCalledWith('graph:pins-set', { clear: true })
    })

    it('Esc with focus fallen to the page closes only the panel, and focus goes back to View', async () => {
      const onClose = vi.fn()
      render(<GraphScreen onOpenLesson={vi.fn()} onClose={onClose} />)
      const btn = await screen.findByRole('button', { name: 'Arrange' })
      fireEvent.click(btn)
      await screen.findByRole('slider', { name: 'Name size' })
      // A click on a heading or a blank part of the panel leaves focus on the page itself.
      ;(document.activeElement as HTMLElement | null)?.blur()
      fireEvent.keyDown(document.body, { key: 'Escape' })
      expect(screen.queryByRole('slider', { name: 'Name size' })).toBeNull()
      expect(onClose).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(btn)
      fireEvent.keyDown(document.body, { key: 'Escape' })
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('a change still waiting to be saved is saved when the graph closes', async () => {
      const { unmount } = render(<GraphScreen onOpenLesson={vi.fn()} />)
      fireEvent.click(await screen.findByRole('button', { name: 'Arrange' }))
      const dot = await screen.findByRole('slider', { name: 'Name size' })
      fireEvent.change(dot, { target: { value: '6' } })
      expect(invoke).not.toHaveBeenCalledWith('graph:view-set', expect.anything())
      unmount()
      expect(invoke).toHaveBeenCalledWith('graph:view-set', { labelSize: 1.1 })
    })

    it('closes on a click outside', async () => {
      render(<GraphScreen onOpenLesson={vi.fn()} />)
      fireEvent.click(await screen.findByRole('button', { name: 'Arrange' }))
      await screen.findByRole('slider', { name: 'Name size' })
      fireEvent.mouseDown(document.body)
      expect(screen.queryByRole('slider', { name: 'Name size' })).toBeNull()
    })
  })
})
