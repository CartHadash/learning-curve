// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { isNearBottom, useStickToBottom } from '../../src/renderer/src/lesson/useStickToBottom'

describe('isNearBottom', () => {
  it('is true at the bottom and within the threshold', () => {
    expect(isNearBottom({ scrollTop: 1000, scrollHeight: 1600, clientHeight: 600 })).toBe(true)
    expect(isNearBottom({ scrollTop: 980, scrollHeight: 1600, clientHeight: 600 })).toBe(true)
  })
  it('is false once he has scrolled up to read', () => {
    expect(isNearBottom({ scrollTop: 400, scrollHeight: 1600, clientHeight: 600 })).toBe(false)
  })
  it('is true when everything fits on screen', () => {
    expect(isNearBottom({ scrollTop: 0, scrollHeight: 500, clientHeight: 600 })).toBe(true)
  })
})

/** A lesson page in a `.main` scroll area whose height and position the test sets. */
function mountLesson(): {
  main: HTMLElement
  grow: (px: number) => void
  stream: () => void
  scrollTo: (top: number) => void
} {
  let height = 2000
  let key = 0
  const Probe = ({ k }: { k: number }): ReturnType<typeof createElement> => {
    const ref = useStickToBottom(k)
    return createElement('div', { className: 'main' }, createElement('div', { ref }))
  }
  const { container, rerender } = render(createElement(Probe, { k: key }))
  const main = container.querySelector<HTMLElement>('.main')!
  Object.defineProperty(main, 'scrollHeight', { get: () => height })
  Object.defineProperty(main, 'clientHeight', { get: () => 600 })
  // Like a browser, scrollTop stays between the top and the bottom of the page.
  let top = 0
  Object.defineProperty(main, 'scrollTop', {
    get: () => Math.min(top, height - 600),
    set: (v: number) => (top = Math.max(0, Math.min(v, height - 600)))
  })
  const scrollTo = (to: number): void => {
    main.scrollTop = to
    fireEvent.scroll(main)
  }
  scrollTo(height)
  return {
    main,
    grow: (px) => (height += px),
    stream: () => {
      height += 40
      rerender(createElement(Probe, { k: ++key }))
    },
    scrollTo
  }
}

const bottom = (main: HTMLElement): number => main.scrollHeight - main.clientHeight

describe('useStickToBottom while text streams in', () => {
  afterEach(cleanup)

  it('follows the new text while he is at the bottom', () => {
    const { main, stream } = mountLesson()
    stream()
    stream()
    expect(main.scrollTop).toBe(bottom(main))
  })

  it('lets go the moment he turns the wheel up, before the page has moved far', () => {
    const { main, stream, scrollTo } = mountLesson()
    const before = main.scrollTop
    fireEvent.wheel(main, { deltaY: -40 })
    stream() // text arrives before the wheel's smooth scroll has moved the page
    expect(main.scrollTop).toBe(before)
    scrollTo(main.scrollTop - 20) // its first frame
    const reading = main.scrollTop
    stream()
    expect(main.scrollTop).toBe(reading)
  })

  it('lets go when the page moves up even a little (scroll bar, trackpad)', () => {
    const { main, stream, scrollTo } = mountLesson()
    scrollTo(main.scrollTop - 10)
    const reading = main.scrollTop
    stream()
    expect(main.scrollTop).toBe(reading)
  })

  it('lets go on the keys that scroll up, but not while he types in the reply box', () => {
    const { main, stream } = mountLesson()
    const box = document.createElement('textarea')
    document.body.append(box)
    fireEvent.keyDown(box, { key: 'ArrowUp' })
    stream()
    expect(main.scrollTop).toBe(bottom(main))
    fireEvent.keyDown(document.body, { key: 'PageUp' })
    const reading = main.scrollTop
    stream()
    expect(main.scrollTop).toBe(reading)
    box.remove()
  })

  it('follows again once he scrolls back down to the newest text', () => {
    const { main, stream, scrollTo } = mountLesson()
    fireEvent.wheel(main, { deltaY: -100 })
    scrollTo(main.scrollTop - 300)
    stream()
    scrollTo(bottom(main))
    stream()
    expect(main.scrollTop).toBe(bottom(main))
  })

  it('notices his scrolling on a lesson that showed "Opening…" first', () => {
    // Lessons, practice and review render a loading line (no anchor) until their data arrives.
    let key = 0
    const Probe = ({
      ready,
      k
    }: {
      ready: boolean
      k: number
    }): ReturnType<typeof createElement> => {
      const ref = useStickToBottom(k)
      return createElement(
        'div',
        { className: 'main' },
        ready ? createElement('div', { ref }) : createElement('p', null, 'Opening the lesson…')
      )
    }
    const { container, rerender } = render(createElement(Probe, { ready: false, k: key }))
    const main = container.querySelector<HTMLElement>('.main')!
    let height = 2000
    let top = 0
    Object.defineProperty(main, 'scrollHeight', { get: () => height })
    Object.defineProperty(main, 'clientHeight', { get: () => 600 })
    Object.defineProperty(main, 'scrollTop', {
      get: () => Math.min(top, height - 600),
      set: (v: number) => (top = Math.max(0, Math.min(v, height - 600)))
    })
    rerender(createElement(Probe, { ready: true, k: ++key }))
    expect(main.scrollTop).toBe(bottom(main))
    fireEvent.wheel(main, { deltaY: -40 })
    const reading = main.scrollTop
    height += 40
    rerender(createElement(Probe, { ready: true, k: key + 1 }))
    expect(main.scrollTop).toBe(reading)
  })

  it('keeps following when the text gets shorter and the page clamps upwards', () => {
    const { main, grow, stream, scrollTo } = mountLesson()
    grow(-100)
    scrollTo(bottom(main)) // the browser pulls scrollTop down to the new bottom
    stream()
    expect(main.scrollTop).toBe(bottom(main))
  })
})
