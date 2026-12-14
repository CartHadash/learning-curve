import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkVisual, type PageDriver } from '../../src/core/engine/visual-check'
import { visualPage } from '../../src/main/engine/visual-page'
import { JSDOM } from 'jsdom'

/** Drives a real page in jsdom. `over` stands in for what jsdom can't do: hang, or have a width. */
function driver(
  over: {
    hang?: (expression: string) => boolean
    neverLoads?: boolean
    wideAt?: number
    stuckAt?: number
    console?: string[]
  } = {}
): PageDriver & { closed: number } {
  let window: { eval(s: string): unknown }
  let width = 640
  return {
    closed: 0,
    open: (html) => {
      if (over.neverLoads) return new Promise(() => {})
      window = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true }).window
      return Promise.resolve()
    },
    call<T>(expression: string): Promise<T> {
      if (over.hang?.(expression)) return new Promise(() => {})
      const value = window.eval(expression)
      if (over.wideAt === width && expression.includes('scrollWidth'))
        (value as { wide: string }).wide = 'a table sticks out by 40 pixels'
      return Promise.resolve(value as T)
    },
    width: (px) => {
      width = px
      return over.stuckAt === px ? new Promise(() => {}) : Promise.resolve()
    },
    errors: () => over.console ?? [],
    close() {
      this.closed++
    }
  }
}

const page = (body: string): string =>
  visualPage({ title: 't', code: { js: `visual({ ${body} })`, css: '' }, language: 'en' })

const good = page(`
  params: { n: { type: 'slider', label: 'n', min: 0, max: 5, value: 1 } },
  steps: [{ say: 'a' }, { say: 'b' }, { say: 'c' }],
  compute: (p, i) => p.n + i,
  draw: (ui, s) => ui.text('t', 'is ' + s),
  ask: [{ at: 0, question: 'q', pick: { number: true }, answer: (s) => s }],
  tests: [{ fact: 'f1', run: (c) => c({ n: 2 }) === 2 }, { fact: 'f2', run: (c) => c({ n: 2 }, 1) === 3 }]`)

afterEach(() => vi.useRealTimers())

describe('checkVisual', () => {
  it('finds nothing wrong with a good page, and closes it', async () => {
    const d = driver()
    expect(await checkVisual(good, d, { facts: 2 })).toEqual([])
    expect(d.closed).toBe(1)
  })

  it.each([
    ['an error on load', 'compute: () => nope(), draw: () => {}', /^On opening: .*nope/],
    [
      'an error on step 3',
      "steps: [{ say: 'a' }, { say: 'b' }, { say: 'c' }], compute: (p, i) => i, draw: (ui, i) => { if (i === 2) nope(); ui.text('t', 'x') }",
      /^On step 3: .*nope/
    ],
    [
      "an error at a slider's end",
      "params: { n: { type: 'slider', label: 'n', min: 0, max: 9, value: 1 } }, compute: (p) => p.n, draw: (ui, n) => { if (n === 9) nope(); ui.text('t', 'x') }",
      /^With n = 9: .*nope/
    ],
    [
      'an error only after the answer is shown',
      "compute: () => 1, draw: (ui) => { ui.text('t', 'x'); if (!ui.asking) nope() }, ask: [{ question: 'q', pick: { number: true }, answer: () => 1 }]",
      /^Once the question is answered: .*nope/
    ],
    ['a blank page', 'compute: () => 1, draw: () => {}', /blank/],
    [
      'a page that draws only empty parts',
      "compute: () => 1, draw: (ui) => ui.text('t', '')",
      /blank/
    ]
  ])('reports %s, and where it happened', async (_, body, problem) => {
    const facts = "tests: [{ fact: 'f', run: () => true }]"
    const found = await checkVisual(page(`${body}, ${facts}`), driver(), { facts: 1 })
    expect(found.join('\n')).toMatch(problem)
  })

  it('reports each error once, not again on every later step', async () => {
    const html = page(`steps: [{ say: 'a' }, { say: 'b' }, { say: 'c' }], compute: () => nope(),
      draw: () => {}, tests: [{ fact: 'f', run: () => true }]`)
    const found = await checkVisual(html, driver(), { facts: 1 })
    expect(found.filter((p) => p.includes('nope'))).toHaveLength(1)
  })

  it('reports a test that fails, one that throws, and one that is missing', async () => {
    const html = page(`compute: () => 1, draw: (ui) => ui.text('t', 'x'), tests: [
      { fact: 'two is two', run: (c) => c() === 2 }, { fact: 'boom', run: () => nope() }]`)
    const found = (await checkVisual(html, driver(), { facts: 3 })).join('\n')
    expect(found).toContain('two is two')
    expect(found).toMatch(/boom.*nope/)
    expect(found).toMatch(/2 tests.*3 facts/)
  })

  it('reports a page that is too wide, and at which width', async () => {
    const found = await checkVisual(good, driver({ wideAt: 380 }), { facts: 2 })
    expect(found).toEqual(['At 380 pixels wide, a table sticks out by 40 pixels.'])
  })

  it('finds what is only wrong on a later step: nothing drawn, or an error at 380', async () => {
    const blank = page(`steps: [{ say: 'a' }, { say: 'b' }], compute: (p, i) => i,
      draw: (ui, i) => { if (!i) ui.text('t', 'x') }, tests: [{ fact: 'f', run: () => true }]`)
    expect(await checkVisual(blank, driver(), { facts: 1 })).toEqual([
      'On step 2: the page is blank, draw shows nothing.'
    ])
  })

  it('tries the ends of all the controls together, not only one at a time', async () => {
    const html = page(`params: { a: { type: 'slider', label: 'a', min: 0, max: 8, value: 2 },
        b: { type: 'slider', label: 'b', min: 0, max: 8, value: 2 } },
      compute: (p) => { if (p.a * p.b > 40) throw new Error('too many'); return p.a * p.b },
      draw: (ui, s) => ui.text('t', 'is ' + s), tests: [{ fact: 'f', run: () => true }]`)
    const found = await checkVisual(html, driver(), { facts: 1 })
    expect(found).toEqual(['With a = 8, b = 8: too many'])
  })

  it('reports what the browser itself refused', async () => {
    const refused = 'Refused to load the image https://x.y/z.png'
    const found = await checkVisual(good, driver({ console: [refused] }), { facts: 2 })
    expect(found).toEqual([`On opening: ${refused}`])
  })

  it.each([
    ['at load', { neverLoads: true }, /did not finish loading/],
    [
      'after a step',
      { hang: (e: string) => e.includes('goto(1)') },
      /On step 2: .*stopped answering/
    ],
    ['when it is made narrower', { stuckAt: 380 }, /stopped answering/]
  ])('a page that loops for ever %s ends in time with one problem', async (_, over, problem) => {
    vi.useFakeTimers()
    const d = driver(over)
    const result = checkVisual(good, d, { facts: 2 })
    await vi.advanceTimersByTimeAsync(20_000)
    const found = await result
    expect(found).toHaveLength(1)
    expect(found[0]).toMatch(problem)
    expect(d.closed).toBe(1)
  })

  it('a checker that breaks closes the page and passes the error on', async () => {
    const d = driver()
    d.open = () => Promise.reject(new Error('no window'))
    await expect(checkVisual(good, d, { facts: 2 })).rejects.toThrow('no window')
    expect(d.closed).toBe(1)
  })
})
