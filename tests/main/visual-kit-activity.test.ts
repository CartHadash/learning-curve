import { describe, expect, it } from 'vitest'
import { handClock, openVisual, type OpenVisual } from './visual-harness'
import { readActivity } from '../../src/core/engine/visual-activity'

/** Opens a visual inside a pretend lesson: what it posts to its parent is kept in `heard`. */
function inLesson(js: string): {
  v: OpenVisual
  heard: unknown[]
  clock: ReturnType<typeof handClock>
} {
  const heard: unknown[] = []
  const clock = handClock()
  const v = openVisual(js, {
    before: (w) => {
      clock.install(w)
      Object.defineProperty(w, 'parent', {
        configurable: true,
        value: { postMessage: (data: unknown) => heard.push(data) }
      })
    }
  })
  return { v, heard, clock }
}
const told = (heard: unknown[]): unknown[] =>
  heard.filter((d) => (d as { type?: string }).type === 'lc-visual-activity')
const lastTold = (heard: unknown[]): unknown =>
  (told(heard).at(-1) as { activity: unknown }).activity

const handsOn = `
visual({
  params: {
    n: { type: 'slider', label: 'Rectangles', min: 1, max: 20, step: 1, value: 4 },
    side: { type: 'choice', label: 'Side', options: [['l', 'left'], ['r', 'right']], value: 'l' }
  },
  steps: [{ say: 'one' }, { say: 'two' }, { say: 'three' }],
  compute: (p) => p.n,
  draw: (ui, n) => ui.text('t', 'n is ' + n),
  ask: [{ at: 0, question: 'More or less than the area?', pick: { choice: ['more', 'less'] }, answer: () => 0 }]
})`

const slide = (v: OpenVisual, value: string): void => {
  const input = v.document.querySelector<HTMLInputElement>('input[type=range]')!
  input.value = value
  input.dispatchEvent(new v.window.Event('input', { bubbles: true }))
}

describe('what the learner does in a visual, told to the lesson', () => {
  it('a visual only looked at tells nothing', () => {
    const { heard, clock } = inLesson(handsOn)
    clock.advance(3000)
    expect(told(heard)).toEqual([])
  })

  it('tells his answers, marked as the visual marked them, and Show answer', () => {
    const { v, heard, clock } = inLesson(handsOn)
    const options = [...v.document.querySelectorAll<HTMLInputElement>('.lc-ask input')]
    options[1].click()
    v.button('Check').click()
    options[0].click()
    v.button('Check').click()
    clock.advance(1000)
    expect(lastTold(heard)).toMatchObject({
      asks: [
        {
          q: 'More or less than the area?',
          tries: [
            { a: 'less', right: false },
            { a: 'more', right: true }
          ],
          shown: false
        }
      ]
    })
    // What it sends is what the app accepts.
    expect(readActivity(told(heard).at(-1))).not.toBeNull()
  })

  it('counts the settings he stops at, not every value a drag passes, and where he left it', () => {
    const { v, heard, clock } = inLesson(handsOn)
    v.button('Show answer').click()
    for (const n of ['5', '6', '7', '8']) slide(v, n) // one quick drag
    clock.advance(600)
    slide(v, '12')
    clock.advance(600)
    slide(v, '4') // back where it started: not a try, but where it is now
    clock.advance(1500)
    const a = lastTold(heard) as { controls: unknown[]; asks: unknown[] }
    expect(a.controls).toEqual([{ name: 'n', label: 'Rectangles', tried: ['8', '12'], last: '4' }])
    expect(a.asks).toEqual([{ q: 'More or less than the area?', tries: [], shown: true }])
  })

  it('a choice is told in its own words, steps by how far he went', () => {
    const { v, heard, clock } = inLesson(handsOn)
    v.button('Show answer').click()
    const right = [...v.document.querySelectorAll('label')].find((l) => l.textContent === 'right')!
    right.click()
    v.button('Next').click()
    v.button('Next').click()
    v.button('Back').click()
    clock.advance(1500)
    expect(lastTold(heard)).toMatchObject({
      controls: [{ name: 'side', label: 'Side', tried: ['right'], last: 'right' }],
      steps: { reached: 3, of: 3 }
    })
  })

  it('a watch tells only that he played it again', () => {
    const { v, heard, clock } = inLesson(
      `visual({ kind: 'watch', steps: [{ say: 'a', ms: 300, hold: 0 }], compute: () => 1,
        draw: (ui) => ui.text('t', 'x') })`
    )
    clock.see(true)
    clock.advance(2000)
    expect(told(heard)).toEqual([])
    v.button('Replay').click()
    clock.advance(2000)
    expect(lastTold(heard)).toMatchObject({ replays: 1, asks: [], controls: [] })
  })

  it('on its own, as in the hidden check, it posts nothing', () => {
    const heard: unknown[] = []
    const clock = handClock()
    const v = openVisual(handsOn, {
      before: (w) => {
        clock.install(w)
        w.addEventListener('message', (e) => heard.push(e.data))
      }
    })
    v.button('Show answer').click()
    clock.advance(2000)
    expect(told(heard)).toEqual([])
  })
})
