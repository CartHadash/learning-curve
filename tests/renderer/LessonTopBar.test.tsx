// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { LessonTopBar } from '../../src/renderer/src/lesson/LessonTopBar'
import type { PlanNode } from '../../src/core/types'

afterEach(cleanup)

// Made-up plan.
const plan = (current: number): PlanNode[] =>
  [
    'Shape',
    'y-intercept',
    'What a does',
    'Vertex',
    'Completing the square',
    'Roots',
    'Together'
  ].map((title, i) => ({
    id: `n${i + 1}`,
    title,
    dependsOn: [],
    status: i < current ? 'done' : i === current ? 'current' : 'todo'
  }))
const props = { title: 'Quadratic graphs', colour: '#A78BFA' }

const tree = (): HTMLElement => screen.getByRole('button', { name: 'The plan' })
const map = (): HTMLElement => screen.getByRole('dialog', { name: 'The plan' })
const noMap = (): boolean => screen.queryByRole('dialog', { name: 'The plan' }) === null
const point = (name: RegExp): HTMLElement => within(map()).getByRole('button', { name })

describe('LessonTopBar (fix run B: name on top, tree at the left)', () => {
  it('shows the lesson name, and the plan as a tree with a ring per step and one dot', () => {
    render(<LessonTopBar {...props} plan={plan(2)} phase="teaching" rights={2} />)
    expect(screen.getByRole('heading', { name: 'Quadratic graphs' })).toBeTruthy()
    // The step he is on has no ring: the dot stands there.
    const rings = [...tree().querySelectorAll('.step-ring')].map((s) =>
      s.getAttribute('data-state')
    )
    expect(rings).toEqual(['done', 'done', 'later', 'later', 'later', 'later'])
    const dots = tree().querySelectorAll<HTMLElement>('.curve-dot')
    expect(dots).toHaveLength(1)
    expect(dots[0].style.getPropertyValue('--rights')).toBe('2')
    // What he has travelled is ink; the rest is a trace.
    const strands = [...tree().querySelectorAll('.strand')].map((s) => s.getAttribute('data-state'))
    expect(strands.filter((x) => x === 'inked')).toHaveLength(3)
    expect(strands.filter((x) => x === 'ahead')).toHaveLength(4)
  })

  it('the tree shows no names: where he is is read out, and is the tip of the tree', () => {
    render(<LessonTopBar {...props} plan={plan(2)} phase="teaching" />)
    const where = screen.getByRole('status')
    expect(where.textContent).toBe('Step 3 of 7 · What a does')
    expect(where.className).toBe('visually-hidden')
    expect(tree().getAttribute('aria-describedby')).toBe(where.id)
    expect(tree().getAttribute('title')).toBe('Step 3 of 7 · What a does')
    expect(within(tree()).queryByText(/Shape|Vertex/)).toBeNull()
  })

  it('says the phase before there is a plan, with no tree, and when every step is done', () => {
    const { rerender } = render(<LessonTopBar {...props} plan={null} phase="probing" />)
    expect(screen.getByRole('status').textContent).toBe('Finding out what you know')
    expect(screen.queryByRole('button', { name: 'The plan' })).toBeNull()
    rerender(
      <LessonTopBar
        {...props}
        plan={plan(7).map((p) => ({ ...p, status: 'done' as const }))}
        phase="done"
      />
    )
    expect(screen.getByRole('status').textContent).toBe('All seven steps done')
  })

  it('Context holds the lesson files and how full the memory is; without files there is no button', () => {
    const { rerender } = render(
      <LessonTopBar
        {...props}
        plan={plan(2)}
        phase="teaching"
        context={<p>files here</p>}
        memory={42}
      />
    )
    const button = screen.getByRole('button', { name: 'Context' })
    expect(screen.queryByText('files here')).toBeNull()
    fireEvent.click(button)
    const pop = screen.getByRole('dialog', { name: 'Context' })
    expect(within(pop).getByText('files here')).toBeTruthy()
    expect(within(pop).getByText('Claude’s memory of this lesson: 42% full')).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    rerender(<LessonTopBar {...props} plan={plan(2)} phase="teaching" />)
    expect(screen.queryByRole('button', { name: 'Context' })).toBeNull()
  })

  it('says the steps in Russian too', async () => {
    const { makeI18n } = await import('../../src/shared/i18n')
    const { I18nextProvider } = await import('react-i18next')
    render(
      <I18nextProvider i18n={makeI18n('ru')}>
        <LessonTopBar {...props} plan={plan(2)} phase="teaching" />
      </I18nextProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'План' }))
    expect(screen.getByRole('button', { name: 'Шаг 3: What a does, сейчас' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Шаг 1: Shape, пройден' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Шаг 7: Together, позже' })).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'План' })).toBeTruthy()
  })
})

describe('LessonTopBar: the lesson map (fix run B)', () => {
  it('a press on the tree opens the whole plan, with every step named and marked if it has a visual', () => {
    render(
      <LessonTopBar {...props} plan={plan(2)} phase="teaching" visuals={new Set(['n3', 'n5'])} />
    )
    expect(tree().getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(tree())
    // It takes the window: the lesson behind it is dimmed and waits.
    expect(map().getAttribute('aria-modal')).toBe('true')
    expect(map().closest('.map-veil')).toBeTruthy()
    const steps = within(map()).getAllByRole('listitem')
    expect(steps[0].getAttribute('data-state')).toBe('done')
    expect(point(/^Step 3: What a does, now/).getAttribute('aria-current')).toBe('step')
    expect(steps.map((li) => li.querySelector('.map-name-title')?.firstChild?.textContent)).toEqual(
      [
        'Shape',
        'y-intercept',
        'What a does',
        'Vertex',
        'Completing the square',
        'Roots',
        'Together'
      ]
    )
    const marked = steps.filter((li) => within(li).queryByText('with a visual'))
    expect(marked.map((li) => steps.indexOf(li))).toEqual([2, 4])
  })

  it('a press on another point picks that step', () => {
    render(<LessonTopBar {...props} plan={plan(2)} phase="teaching" />)
    fireEvent.click(tree())
    expect(point(/^Step 3/).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(point(/^Step 5: Completing the square/))
    expect(point(/^Step 5/).getAttribute('aria-pressed')).toBe('true')
    expect(point(/^Step 3/).getAttribute('aria-pressed')).toBe('false')
  })

  it('Esc closes it, and so do the close button and a press on the dimmed part', () => {
    render(<LessonTopBar {...props} plan={plan(2)} phase="teaching" />)
    fireEvent.click(tree())
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(noMap()).toBe(true)
    expect(tree().getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(tree())
    fireEvent.click(within(map()).getByRole('button', { name: 'Close' }))
    expect(noMap()).toBe(true)
    fireEvent.click(tree())
    // A press inside the plan leaves it open.
    fireEvent.mouseDown(map())
    expect(noMap()).toBe(false)
    fireEvent.mouseDown(map().closest('.map-veil')!)
    expect(noMap()).toBe(true)
  })

  it('pointing at a step lights its branch and leaves the rest dim', () => {
    render(<LessonTopBar {...props} plan={plan(4)} phase="teaching" />)
    fireEvent.click(tree())
    const art = map().querySelector('.curve-art')!
    fireEvent.pointerEnter(point(/^Step 2: y-intercept/))
    expect(art.hasAttribute('data-focus')).toBe(true)
    // The way to step 2: the stroke into step 1 and the one from 1 to 2, and their two rings.
    expect(art.querySelectorAll('.strand[data-lit]')).toHaveLength(2)
    expect(art.querySelectorAll('.step-ring[data-lit]')).toHaveLength(2)
    fireEvent.pointerLeave(point(/^Step 2: y-intercept/))
    expect(art.hasAttribute('data-focus')).toBe(false)
  })
})

describe('LessonTopBar: a plan that branches', () => {
  // a and b have no prerequisites; d needs both; c needs a; e needs c and d.
  const branching: PlanNode[] = [
    { id: 'a', title: 'Gradient', dependsOn: [], status: 'done' },
    { id: 'b', title: 'Intercept', dependsOn: [], status: 'current' },
    { id: 'c', title: 'Area under a line', dependsOn: ['a'], status: 'todo' },
    { id: 'd', title: 'Line through two points', dependsOn: ['a', 'b'], status: 'todo' },
    { id: 'e', title: 'Everything together', dependsOn: ['c', 'd'], status: 'todo' }
  ]
  const open = (extra: object = {}): void => {
    render(<LessonTopBar {...props} plan={branching} phase="teaching" {...extra} />)
    fireEvent.click(tree())
  }

  it('the tree shows the strands, and the map says which steps are open', () => {
    open({ onJump: vi.fn() })
    expect(tree().querySelectorAll('.strand').length).toBeGreaterThan(5)
    expect(point(/^Step 3: Area under a line, open/)).toBeTruthy()
    expect(point(/^Step 4: Line through two points, later/)).toBeTruthy()
  })

  it('an open step is picked by a press, and "Go here" starts it and closes the map', () => {
    const onJump = vi.fn()
    open({ onJump })
    expect(within(map()).queryByRole('button', { name: 'Go here' })).toBeNull()
    fireEvent.click(point(/^Step 3: Area under a line/))
    fireEvent.click(within(map()).getByRole('button', { name: 'Go here' }))
    expect(onJump).toHaveBeenCalledWith('c')
    expect(noMap()).toBe(true)
  })

  it('a step that still waits cannot be started, and says what it waits for', () => {
    open({ onJump: vi.fn() })
    fireEvent.click(point(/^Step 4: Line through two points/))
    expect(within(map()).queryByRole('button', { name: 'Go here' })).toBeNull()
    expect(within(map()).getByText('Opens after: Intercept')).toBeTruthy()
  })

  it('while the tutor is answering, "Go here" waits', () => {
    open({ onJump: vi.fn(), busy: true })
    fireEvent.click(point(/^Step 3: Area under a line/))
    const go = within(map()).getByRole('button', { name: 'Go here' }) as HTMLButtonElement
    expect(go.disabled).toBe(true)
    expect(go.title).toBe('Wait for the answer to finish.')
  })

  it('a step he has been through, or is on, opens its page of the lesson', () => {
    const onShowStep = vi.fn()
    open({ onJump: vi.fn(), onShowStep })
    fireEvent.click(point(/^Step 1: Gradient, done/))
    fireEvent.click(within(map()).getByRole('button', { name: 'Show this step' }))
    expect(onShowStep).toHaveBeenCalledWith('a')
    expect(noMap()).toBe(true)
  })

  it('where the plan is only shown, no step can be started', () => {
    open()
    fireEvent.click(point(/^Step 3: Area under a line/))
    expect(within(map()).queryByRole('button', { name: 'Go here' })).toBeNull()
  })
})
