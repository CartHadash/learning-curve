// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LessonStage } from '../../src/renderer/src/tour/LessonStage'
import { GraphStage } from '../../src/renderer/src/tour/GraphStage'
import { FADING_ID, exampleGraph, exampleLesson } from '../../src/renderer/src/tour/examples'
import { tEn } from '../../src/shared/i18n'
import { DEFAULT_LESSON_SIZE } from '../../src/core/lesson/lesson-size'
import { AREA_PALETTE } from '../../src/core/graph/areas'

const invoke = vi.fn(() => Promise.resolve(undefined))

beforeEach(() => {
  invoke.mockClear()
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const stageRoot = (container: HTMLElement): HTMLElement => {
  const root = container.querySelector<HTMLElement>('[data-tour-stage]')
  expect(root).not.toBeNull()
  return root!
}

const slider = (): HTMLInputElement =>
  screen.getByRole('slider', { hidden: true, name: /how sure/i }) as HTMLInputElement

describe('the example lesson stage', () => {
  it('is built from the real lesson parts, marked as an example, and asks nothing of the app', () => {
    const { container } = render(<LessonStage />)
    const root = stageRoot(container)
    expect(root.getAttribute('aria-hidden')).toBe('true')
    expect(root.hasAttribute('inert')).toBe(true)
    expect(container.querySelector('[data-tour="steps"]')).not.toBeNull()
    expect(container.querySelector('[data-tour="check"]')).not.toBeNull()
    expect(screen.getByText('Example')).toBeTruthy()
    // The real top bar, plan tree, teacher text and check card.
    expect(container.querySelector('.lesson-top .lesson-tree .curve-art')).not.toBeNull()
    // Four steps: a ring for three, and the dot on the one he is on.
    expect(container.querySelectorAll('.lesson-top .step-ring')).toHaveLength(3)
    expect(container.querySelectorAll('.lesson-top .curve-dot')).toHaveLength(1)
    expect(screen.getByText(/open rings of six/)).toBeTruthy()
    expect(container.querySelector('[data-tour="check"] .check-card')).not.toBeNull()
    // The check's confidence row, unset until the checks stop.
    expect(container.querySelector('[data-tour="check"] .confidence')).not.toBeNull()
    expect(slider().getAttribute('aria-valuetext')).toBe('Not set')
    expect(invoke).not.toHaveBeenCalled()
  })

  it('is laid out like the real lesson: default text size, done steps before, the next step after', () => {
    const { container } = render(<LessonStage />)
    expect(container.querySelector('.lesson')?.getAttribute('data-size')).toBe(DEFAULT_LESSON_SIZE)
    const lesson = exampleLesson(tEn)
    const blocks = container.querySelectorAll('.lesson-column > .past-steps')
    expect(blocks).toHaveLength(2)
    const after = blocks[1].querySelector('.past-step-line')
    expect(after?.textContent).toContain(`4. ${lesson.plan[3].title}`)
    expect(after?.querySelector('.past-tick')?.textContent).toBe('·')
    expect(after?.querySelector('.past-tick')?.hasAttribute('data-done')).toBe(false)
    expect(blocks[0].nextElementSibling?.classList.contains('lesson-step')).toBe(true)
  })

  it('shows a confidence as chosen 450 ms after the checks stop begins', () => {
    vi.useFakeTimers()
    const { rerender } = render(<LessonStage confidenceShown={false} />)
    rerender(<LessonStage confidenceShown />)
    act(() => vi.advanceTimersByTime(400))
    expect(slider().getAttribute('aria-valuetext')).toBe('Not set')
    act(() => vi.advanceTimersByTime(60))
    expect(slider().getAttribute('aria-valuetext')).toMatch(/^\d+%$/)
    // Back to the lesson stop: the row is unset again.
    rerender(<LessonStage confidenceShown={false} />)
    expect(slider().getAttribute('aria-valuetext')).toBe('Not set')
    expect(invoke).not.toHaveBeenCalled()
  })

  it('without motion, shows the confidence at once', () => {
    vi.useFakeTimers()
    render(<LessonStage confidenceShown motion={false} />)
    expect(slider().getAttribute('aria-valuetext')).toMatch(/^\d+%$/)
  })
})

describe('the example graph stage', () => {
  it('is the real map with its sand, marked as an example, and asks nothing of the app', () => {
    const { container } = render(<GraphStage fadingShown={false} />)
    const root = stageRoot(container)
    expect(root.getAttribute('aria-hidden')).toBe('true')
    expect(root.hasAttribute('inert')).toBe(true)
    expect(container.querySelector('[data-tour="map"] .graph-map-canvas')).not.toBeNull()
    expect(container.querySelector('[data-tour="map"] canvas')).not.toBeNull()
    expect(container.querySelector('[data-tour="fading"]')).not.toBeNull()
    expect(screen.getByText('Example')).toBeTruthy()
    expect(container.querySelectorAll('[data-idea]')).toHaveLength(12)
    expect(invoke).not.toHaveBeenCalled()
  })

  it('is laid out like the real Graph tab: the map, with the pick hint in the detail corner', () => {
    const { container } = render(<GraphStage fadingShown={false} />)
    const map = container.querySelector('[data-tour="map"]')
    expect(map?.classList.contains('graph-map-wrap')).toBe(true)
    const hint = container.querySelector('.graph-body-map > .idea-detail > .idea-pick')
    expect(hint?.textContent).toBe(tEn('graph.screen.pick'))
  })

  it('draws the fading idea pale with a ring on the fading stop only', () => {
    const { container, rerender } = render(<GraphStage fadingShown={false} />)
    const dot = (): Element | null =>
      container.querySelector(`[data-idea="${FADING_ID}"] .graph-dot`)
    const ring = (): Element | null => container.querySelector('[data-tour="fading"]')
    expect(dot()?.getAttribute('data-status')).toBe('solid')
    expect(ring()?.hasAttribute('data-ring')).toBe(false)
    rerender(<GraphStage fadingShown />)
    expect(dot()?.getAttribute('data-status')).toBe('dim')
    expect(ring()?.hasAttribute('data-ring')).toBe(true)
    expect(invoke).not.toHaveBeenCalled()
  })
})

describe('the example content', () => {
  it('is a four-step lesson on why ice floats, on its third step, with a graded choice check', () => {
    const lesson = exampleLesson(tEn)
    expect(lesson.steps).toEqual(['done', 'done', 'current', 'todo'])
    expect(lesson.title).toMatch(/ice/i)
    expect(lesson.text).toContain('open rings of six')
    expect(lesson.check.kind).toBe('choice')
    expect(lesson.check.options?.length).toBeGreaterThanOrEqual(2)
    expect(lesson.check.correctIndex).toBeDefined()
    expect(lesson.check.answer).toBeUndefined()
  })

  it('is twelve ideas in three areas with six links, exactly one of them fading', () => {
    const graph = exampleGraph(tEn)
    expect(graph.ideas).toHaveLength(12)
    expect(graph.areas).toHaveLength(3)
    expect(new Set(graph.ideas.map((i) => i.areaId)).size).toBe(3)
    expect(graph.links).toHaveLength(6)
    const ids = new Set(graph.ideas.map((i) => i.id))
    for (const l of graph.links) {
      expect(ids.has(l.source)).toBe(true)
      expect(ids.has(l.target)).toBe(true)
    }
    for (const a of graph.areas ?? []) expect(AREA_PALETTE).toContain(a.colour)
    const fading = graph.ideas.filter((i) => i.fading)
    expect(fading.map((i) => i.id)).toEqual([FADING_ID])
  })
})
