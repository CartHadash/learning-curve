// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { cascadeStyle } from '../../src/renderer/src/components/cascade'
import { SessionList } from '../../src/renderer/src/components/SessionList'
import type { Session } from '../../src/core/types'

afterEach(cleanup)

const day = (d: number): string => new Date(Date.now() - d * 86_400_000).toISOString()
const lesson = (id: string, title: string, age: number): Session =>
  ({ id, title, kind: 'lesson', phase: 'teaching', updatedAt: day(age) }) as Session

const indexes = (c: HTMLElement): string[] =>
  [...c.querySelectorAll<HTMLElement>('.session-row')].map((r) => r.style.getPropertyValue('--i'))

describe('cascades (motion design 2026-12-03)', () => {
  it('gives each row its place, capped at 12', () => {
    expect(cascadeStyle(3)).toEqual({ '--i': 3 })
    expect(cascadeStyle(40)).toEqual({ '--i': 12 })
  })

  it("numbers the session list's rows in order across its groups", () => {
    const { container } = render(
      <SessionList
        sessions={[lesson('a', 'Vectors', 0), lesson('b', 'Planes', 0), lesson('c', 'Limits', 40)]}
        selectedId={null}
        onSelect={vi.fn()}
      />
    )
    expect(indexes(container)).toEqual(['0', '1', '2'])
    expect(container.querySelectorAll('ul.session-list.cascade')).toHaveLength(2)
  })

  it('a row added at the end leaves the earlier rows as they were', () => {
    const list = [lesson('a', 'Vectors', 0), lesson('b', 'Planes', 0)]
    const { container, rerender } = render(
      <SessionList sessions={list} selectedId={null} onSelect={vi.fn()} />
    )
    const first = container.querySelector('.session-row')
    rerender(
      <SessionList
        sessions={[...list, lesson('c', 'Limits', 40)]}
        selectedId={null}
        onSelect={vi.fn()}
      />
    )
    expect(container.querySelector('.session-row')).toBe(first)
    expect(indexes(container)).toEqual(['0', '1', '2'])
  })
})
