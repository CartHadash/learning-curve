import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openVisual, type OpenVisual } from './visual-harness'
import { withLook } from '../../src/main/visuals/demo-protocol'
import { TEXT_FONTS, type KitLook, type TextFontId } from '../../src/shared/look'

const basic = `
visual({
  params: {
    n: { type: 'slider', label: 'Start', min: 0, max: 5, step: 1, value: 1 },
    on: { type: 'switch', label: 'Copy', value: false },
    axis: { type: 'choice', label: 'Axis', options: [[0, 'rows'], [1, 'columns']], value: 0 }
  },
  steps: [{ say: 'First \`a[0]\`' }, { say: 'Second', set: { n: 3 } }, { say: 'Third' }],
  compute: (p, step) => { log.push({ ...p, step }); return { twice: p.n * 2, axis: p.axis, on: p.on } },
  draw: (ui, s) => ui.text('out', 'twice is ' + s.twice),
  readout: (s) => [['double', s.twice]],
  tests: [
    { fact: 'good', run: (compute) => compute({ n: 4 }).twice === 8 },
    { fact: 'bad', run: (compute) => compute({ n: 4 }).twice === 9 },
    { fact: 'throws', run: () => { throw new Error('boom') } }
  ]
})`

const last = (v: OpenVisual): Record<string, unknown> => v.window.log.at(-1) as never
const input = (v: OpenVisual, label: string): HTMLInputElement => {
  const l = [...v.document.querySelectorAll('label')].find((x) => x.textContent!.includes(label))!
  return v.document.getElementById(l.htmlFor) as HTMLInputElement
}
const type = (v: OpenVisual, el: HTMLInputElement, value: string): void => {
  el.value = value
  el.dispatchEvent(new v.window.Event('input', { bubbles: true }))
}

afterEach(() => vi.useRealTimers())

describe('controls', () => {
  it('a slider recalculates and redraws, and says its value', () => {
    const v = openVisual(basic)
    expect(v.text()).toContain('twice is 2')
    type(v, input(v, 'Start'), '4')
    expect(last(v)).toMatchObject({ n: 4 })
    expect(v.text()).toContain('twice is 8')
    expect(v.document.querySelector('output')!.textContent).toBe('4')
  })

  it("a slider's track is a plain line with a handle, filled as far as its value", () => {
    const v = openVisual(basic)
    const n = input(v, 'Start')
    const track = n.closest('.lc-track') as HTMLElement
    expect([...track.children].map((c) => c.className || c.tagName)).toEqual([
      'lc-rail',
      'INPUT',
      'lc-thumb'
    ])
    expect(track.querySelector('.lc-rail')!.firstElementChild!.className).toBe('lc-fill')
    expect(track.querySelector('.lc-sand')).toBeNull()
    expect(Number(track.style.getPropertyValue('--p'))).toBeCloseTo(1 / 5)
    type(v, n, '4')
    expect(Number(track.style.getPropertyValue('--p'))).toBeCloseTo(4 / 5)
    v.button('Reset').click()
    expect(Number(track.style.getPropertyValue('--p'))).toBeCloseTo(1 / 5)
  })

  it('a switch and a choice give real values, not text', () => {
    const v = openVisual(basic)
    input(v, 'Copy').click()
    expect(last(v)).toMatchObject({ on: true })
    const columns = [...v.document.querySelectorAll('label')].find(
      (l) => l.textContent === 'columns'
    )!
    columns.click()
    expect(last(v)).toMatchObject({ axis: 1 })
  })

  it('every control has a name', () => {
    const v = openVisual(basic)
    for (const el of v.document.querySelectorAll('input')) {
      const label = v.document.querySelector(`label[for="${el.id}"]`)
      expect(label?.textContent?.trim()).toBeTruthy()
    }
    expect(v.document.querySelector('fieldset legend')!.textContent).toBe('Axis')
  })

  it('Reset puts every control and the step back', () => {
    const v = openVisual(basic)
    v.button('Next').click()
    type(v, input(v, 'Start'), '5')
    input(v, 'Copy').click()
    v.button('Reset').click()
    expect(last(v)).toEqual({ n: 1, on: false, axis: 0, step: 0 })
    expect(input(v, 'Start').value).toBe('1')
    expect(input(v, 'Copy').checked).toBe(false)
  })

  it('keeps the same elements between draws, so focus survives', () => {
    const v = openVisual(basic)
    const part = v.document.querySelector('[data-part="out"]')
    const slider = input(v, 'Start')
    slider.focus()
    type(v, slider, '2')
    expect(v.document.querySelector('[data-part="out"]')).toBe(part)
    expect(v.document.activeElement).toBe(slider)
  })

  it('shows the readout', () => {
    const v = openVisual(basic)
    expect(v.document.querySelector('dl')!.textContent).toBe('double2')
  })
})

describe('steps', () => {
  it('goes forward and back, stops at the ends, and says where it is', () => {
    const v = openVisual(basic)
    const line = v.document.querySelector('[role="status"]')!
    expect(line.textContent).toBe('First a[0]')
    expect(line.querySelector('code')!.textContent).toBe('a[0]')
    expect(v.text()).toContain('1 / 3')
    expect(v.button('Back').disabled).toBe(true)
    v.button('Next').click()
    v.button('Next').click()
    expect(line.textContent).toBe('Third')
    expect(v.button('Next').disabled).toBe(true)
    v.button('Back').click()
    expect(line.textContent).toBe('Second')
  })

  it("a step's values move its controls, and going back undoes them", () => {
    const v = openVisual(basic)
    v.button('Next').click()
    expect(last(v)).toMatchObject({ n: 3, step: 1 })
    expect(input(v, 'Start').value).toBe('3')
    v.button('Back').click()
    expect(last(v)).toMatchObject({ n: 1, step: 0 })
  })

  it('a step leaves the controls it never sets as the learner left them', () => {
    const v = openVisual(basic)
    input(v, 'Copy').click()
    v.button('Next').click()
    expect(last(v)).toMatchObject({ on: true, n: 3 })
  })

  it('Play moves on by itself and stops at the last step', () => {
    vi.useFakeTimers()
    const v = openVisual(basic)
    // jsdom has timers of its own, so the page's are swapped for the fake ones.
    v.window.setTimeout = setTimeout as never
    v.window.clearTimeout = clearTimeout as never
    v.button('Play').click()
    expect(v.button('Pause')).toBeTruthy()
    vi.advanceTimersByTime(10_000)
    expect(v.text()).toContain('3 / 3')
    expect(v.button('Play')).toBeTruthy()
    // Playing again from the end starts over.
    v.button('Play').click()
    expect(v.text()).toContain('1 / 3')
    v.button('Next').click()
    expect(v.button('Play')).toBeTruthy()
  })

  it('Play waits at a question instead of running past it', () => {
    vi.useFakeTimers()
    const v = openVisual(`visual({
      steps: [{ say: 'a' }, { say: 'b' }, { say: 'c' }],
      compute: (p, i) => i, draw: (ui, i) => ui.text('t', 'at ' + i),
      ask: [{ at: 1, question: 'What next?', pick: { choice: ['x', 'y'] }, answer: () => 0 }]
    })`)
    v.button('Play').click()
    vi.advanceTimersByTime(30_000)
    expect(v.text()).toContain('2 / 3')
    expect(v.text()).toContain('What next?')
    expect(v.button('Play').disabled).toBe(true)
    v.button('Show answer').click()
    expect(v.button('Play').disabled).toBe(false)
    v.button('Play').click()
    vi.advanceTimersByTime(30_000)
    expect(v.text()).toContain('3 / 3')
  })

  it('never leaves an old picture up when a setting cannot be drawn', () => {
    const v = openVisual(`visual({
      params: { n: { type: 'slider', label: 'n', min: 0, max: 60, value: 2 } },
      steps: (p) => Array.from({ length: p.n }, (_, i) => ({ say: 'Step ' + i })),
      compute: (p) => p.n, draw: (ui, s) => ui.text('t', 'is ' + s), readout: (s) => [['n', s]]
    })`)
    type(v, input(v, 'n'), '50')
    expect(v.text()).not.toContain('is 2')
    expect(v.text()).not.toContain('Step 0')
    expect(v.text()).toContain("This setting can't be shown. Try another one.")
    type(v, input(v, 'n'), '3')
    expect(v.text()).toContain('is 3')
    expect(v.text()).not.toContain("can't be shown")
  })

  it('steps can come from the calculation, and follow it when it gets shorter', () => {
    const v = openVisual(`visual({
      params: { n: { type: 'slider', label: 'n', min: 1, max: 5, value: 4 } },
      steps: (p) => Array.from({ length: p.n }, (_, i) => ({ say: 'call ' + i })),
      compute: (p, step) => step,
      draw: (ui, s) => ui.text('t', 'at ' + s)
    })`)
    expect(v.probe.steps).toBe(4)
    v.probe.goto(3)
    expect(v.text()).toContain('at 3')
    v.probe.set('n', 2)
    expect(v.probe.steps).toBe(2)
    expect(v.text()).toContain('at 1')
    expect(v.probe.errors).toEqual([])
  })

  it('without steps, Reset sits with the controls instead of on a row of its own', () => {
    const v = openVisual(`visual({
      params: { n: { type: 'slider', label: 'n', min: 1, max: 5, value: 4 } },
      compute: (p) => p.n, draw: (ui, s) => ui.text('t', 'at ' + s) })`)
    expect(v.button('Reset').closest('.lc-controls')).not.toBeNull()
    expect(openVisual(basic).button('Reset').closest('.lc-bar')).not.toBeNull()
  })

  it('a visual without steps has no step bar', () => {
    const v = openVisual("visual({ compute: () => 1, draw: (ui) => ui.text('t', 'x') })")
    expect(() => v.button('Next')).toThrow()
  })
})

describe('parts', () => {
  it("gives the page's own drawing the same box every time", () => {
    const v = openVisual(`visual({
      params: { n: { type: 'slider', label: 'n', min: 1, max: 5, value: 1 } },
      compute: (p) => p.n,
      draw: (ui, s) => ui.box('own', (el, n) => { log.push(el); el.textContent = 'n=' + n })
    })`)
    v.probe.set('n', 5)
    expect(v.text()).toContain('n=5')
    expect(v.window.log[0]).toBe(v.window.log[1])
  })

  it('takes away a part that is no longer drawn, and keeps the order of the calls', () => {
    const v = openVisual(`visual({
      params: { n: { type: 'slider', label: 'n', min: 0, max: 1, value: 0 } },
      compute: (p) => p.n,
      draw: (ui, n) => { if (n) ui.text('first', 'one'); ui.text('second', 'two') }
    })`)
    const ids = (): string[] =>
      [...v.document.querySelectorAll<HTMLElement>('[data-part]')].map((p) => p.dataset.part!)
    expect(ids()).toEqual(['second'])
    expect(v.probe.parts()).toBe(1)
    v.probe.set('n', 1)
    expect(ids()).toEqual(['first', 'second'])
    v.probe.set('n', 0)
    expect(ids()).toEqual(['second'])
  })
})

describe('the hook for the hidden check', () => {
  it('lists the values worth trying on each control', () => {
    expect(openVisual(basic).probe.controls).toEqual([
      { name: 'n', values: [0, 5] },
      { name: 'on', values: [false, true] },
      { name: 'axis', values: [0, 1] }
    ])
  })

  it("runs the page's tests one by one", () => {
    expect(openVisual(basic).probe.runTests()).toEqual([
      { fact: 'good', ok: true },
      { fact: 'bad', ok: false },
      { fact: 'throws', ok: false, error: 'boom' }
    ])
  })

  it.each([
    ['compute', "compute: (p) => p.n > 2 ? nope() : p.n, draw: (ui, n) => ui.text('t', 'n ' + n)"],
    ['draw', "compute: (p) => p.n, draw: (ui, n) => { ui.text('t', 'n ' + n); if (n > 2) nope() }"]
  ])('an error in %s is recorded and the controls still work', (_, body) => {
    const v = openVisual(
      `visual({ params: { n: { type: 'slider', label: 'n', min: 1, max: 5, value: 1 } }, ${body} })`
    )
    expect(v.probe.ready).toBe(true)
    expect(v.probe.errors).toEqual([])
    v.probe.set('n', 5)
    expect(v.probe.errors.join()).toContain('nope is not defined')
    v.probe.set('n', 2)
    expect(v.text()).toContain('n 2')
  })

  it('a script that breaks before it starts is not ready, and says why', () => {
    const v = openVisual('nope()')
    expect(v.probe.ready).toBe(false)
    expect(v.probe.errors.join()).toContain('nope is not defined')
  })

  it('names what is missing from the call', () => {
    expect(openVisual('visual({})').probe.errors.join()).toContain('compute')
  })
})

describe('kit.css', () => {
  it("has the app's colours, in light and dark", () => {
    const tokens = readFileSync('src/renderer/src/styles/tokens.css', 'utf8')
    const kit = readFileSync('src/visual-kit/kit.css', 'utf8')
    const blocks = (css: string): [string, string] => {
      const i = css.indexOf('prefers-color-scheme: dark')
      return [css.slice(0, i), css.slice(i)]
    }
    const value = (css: string, name: string): string | undefined =>
      new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1]
    const [appLight, appDark] = blocks(tokens)
    const [kitLight, kitDark] = blocks(kit)
    for (const name of [
      'bg',
      'panel',
      'field',
      'line',
      'line-strong',
      'text',
      'muted',
      'accent',
      'accent-ink',
      'accent-soft',
      'success',
      'success-soft',
      'danger',
      'danger-soft'
    ]) {
      expect(value(appLight, name), name).toBeTruthy()
      expect(value(kitLight, name), `${name}, light`).toBe(value(appLight, name))
      expect(value(kitDark, name), `${name}, dark`).toBe(value(appDark, name))
    }
  })

  it("has the app's shared parts: sand, the slider, buttons that squash, the pebble and the key", () => {
    const tokens = readFileSync('src/renderer/src/styles/tokens.css', 'utf8')
    const kit = readFileSync('src/visual-kit/kit.css', 'utf8')
    const base = readFileSync('src/renderer/src/styles/base.css', 'utf8')
    // The same springs under a press, to the digit.
    for (const name of ['spring-press', 'dur-press', 'spring-release', 'dur-release']) {
      const line = new RegExp(`--${name}: [^;]+;`)
      expect(line.exec(kit)?.[0], name).toBe(line.exec(tokens)?.[0])
    }
    const rule = (css: string, start: string): string => {
      const i = css.indexOf(start)
      expect(i, start).toBeGreaterThan(-1)
      return css.slice(i, css.indexOf('}', i))
    }
    // The same squash and sand as base.css.
    expect(rule(kit, '.lc-btn:active:not(:disabled) {')).toContain('scale: 0.95 0.88;')
    expect(base).toContain('scale: 0.95 0.88;')
    for (const line of ['background-color: currentColor;', 'mask-size: 160px 160px;']) {
      expect(rule(kit, '.lc-sand {')).toContain(line)
      expect(rule(base, '.sand {')).toContain(line)
    }
    // The same plain slider as base.css: a line, ink up to a handle that glides and grows.
    for (const line of [
      'border: 3px solid var(--accent-ink);',
      'background: var(--accent);',
      'box-shadow: 0 0 0 1px var(--accent);'
    ]) {
      expect(rule(kit, '.lc-thumb {')).toContain(line)
      expect(rule(base, '.slider-thumb {')).toContain(line)
    }
    expect(rule(kit, '.lc-rail {')).toContain('background: var(--line-strong);')
    expect(rule(base, '.slider-rail {')).toContain('background: var(--line-strong);')
    expect(rule(kit, '.lc-fill {')).toContain('scale: var(--p, 0) 1;')
    expect(rule(kit, '.lc-fill {')).not.toContain('mask')
    expect(rule(kit, '.lc-track:has(input:active) .lc-thumb {')).toContain('scale: 1.18;')
    expect(rule(base, '.slider:has(input:active:not(:disabled)) .slider-thumb {')).toContain(
      'scale: 1.18;'
    )
    for (const name of ['dur-glide-fine', 'ease-out']) {
      const line = new RegExp(`--${name}: [^;]+;`)
      expect(line.exec(kit)?.[0], name).toBe(line.exec(tokens)?.[0])
    }
    expect(rule(kit, '.lc-pebble {')).toContain('border-radius: 50%;')
    expect(rule(kit, '.lc-key {')).toContain('text-transform: uppercase;')
    // Reduce Motion: no squash in a visual either.
    const reduced = kit.slice(kit.indexOf('prefers-reduced-motion: reduce'))
    expect(reduced).toContain('scale: none;')
  })

  it("is set in the app's text font, with its files served by the kit", () => {
    const kit = readFileSync('src/visual-kit/kit.css', 'utf8')
    expect(kit).toMatch(/--font: 'Golos Text Variable', 'IBM Plex Sans'/)
    for (const file of ['text-latin', 'text-cyrillic']) {
      expect(kit).toContain(`url('lc-demo://kit/${file}.woff2')`)
    }
    const fonts = readFileSync('src/main/visuals/kit-fonts.ts', 'utf8')
    expect(fonts).toContain("'text-latin': textLatin")
    expect(fonts).toContain("'text-cyrillic': textCyrillic")
    // Every text font he can pick is there for a visual: Literata too, in both scripts.
    for (const file of ['serif-latin', 'serif-cyrillic']) {
      expect(kit).toContain(`url('lc-demo://kit/${file}.woff2')`)
    }
    expect(kit).toMatch(/font-family: 'Literata Variable';/)
    expect(fonts).toContain("'serif-latin': serifLatin")
    expect(fonts).toContain("'serif-cyrillic': serifCyrillic")
  })
})

describe("the learner's look in a visual (new look, batch 3)", () => {
  type Kit = { look(o: unknown): void }
  const moss: KitLook = { h1: 150, h2: 205, k: 0.65, text: 'literata', sand: 1.7 }
  const root = (v: OpenVisual, name: string): string =>
    v.document.documentElement.style.getPropertyValue(name)
  const kitOf = (v: OpenVisual): Kit => (v.window as unknown as { LC: Kit }).LC
  const tell = (v: OpenVisual, data: unknown, source: unknown): boolean =>
    v.window.dispatchEvent(new v.window.MessageEvent('message', { data, source: source as never }))

  it('is told the look as it is served, before the page draws anything', () => {
    const v = openVisual(basic, { look: moss })
    expect(v.probe.ready).toBe(true)
    expect([root(v, '--look-h1'), root(v, '--look-h2'), root(v, '--look-k')]).toEqual([
      '150',
      '205',
      '0.65'
    ])
    expect(root(v, '--font')).toBe(TEXT_FONTS.literata.family)
  })

  it("with no look told, keeps the stylesheet's own", () => {
    const v = openVisual(basic)
    expect(v.document.documentElement.getAttribute('style')).toBeNull()
    expect(v.probe.ready).toBe(true)
  })

  it('takes only numbers in range and a font from its own list', () => {
    const v = openVisual(basic, { look: moss })
    for (const bad of [
      null,
      'dark',
      { h1: 'red', h2: 400, k: -1, text: 'comic', sand: 99 },
      { h1: NaN, h2: Infinity, k: '0.5', text: 'toString', sand: 0 },
      { h1: '10; background: url(x)', text: "x'; color: red" }
    ]) {
      kitOf(v).look(bad)
    }
    expect([root(v, '--look-h1'), root(v, '--look-h2'), root(v, '--look-k')]).toEqual([
      '150',
      '205',
      '0.65'
    ])
    expect(root(v, '--font')).toBe(TEXT_FONTS.literata.family)
    // One good field among bad ones is still taken.
    kitOf(v).look({ h1: 20, h2: 'x' })
    expect([root(v, '--look-h1'), root(v, '--look-h2')]).toEqual(['20', '205'])
  })

  it('knows the same text fonts as the app, by the same names', () => {
    const v = openVisual(basic)
    for (const id of Object.keys(TEXT_FONTS) as TextFontId[]) {
      kitOf(v).look({ text: id })
      expect(root(v, '--font'), id).toBe(TEXT_FONTS[id].family)
    }
  })

  it('follows a change the lesson sends while it is open, and no one else', () => {
    const v = openVisual(basic, { look: moss })
    const ink = { ...moss, h1: 285, h2: 235, k: 0.5, text: 'golos' }
    tell(v, { type: 'lc-look', look: ink }, null)
    tell(v, { type: 'something-else', look: ink }, v.window.parent)
    expect(root(v, '--look-h1')).toBe('150')
    tell(v, { type: 'lc-look', look: ink }, v.window.parent)
    expect([root(v, '--look-h1'), root(v, '--look-h2'), root(v, '--look-k')]).toEqual([
      '285',
      '235',
      '0.5'
    ])
    expect(root(v, '--font')).toBe(TEXT_FONTS.golos.family)
    expect(v.probe.errors).toEqual([])
  })

  it('the look is added as a page is served: the stored page has none', () => {
    const stored = '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n</head>'
    expect(withLook(stored, moss)).toBe(
      '<!doctype html>\n<html lang="en">\n<head><script>window.LC_LOOK = ' +
        '{"h1":150,"h2":205,"k":0.65,"text":"literata","sand":1.7}</script>\n<meta charset="utf-8">\n</head>'
    )
    expect(withLook('<p>not a page</p>', moss)).toBe('<p>not a page</p>')
  })
})
