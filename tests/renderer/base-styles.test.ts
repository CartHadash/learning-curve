import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(__dirname, '../../src/renderer/src/styles/base.css'), 'utf8')
/** The text of a block from its opening line to its closing brace at column 0. */
const block = (start: string): string => {
  const i = css.indexOf(start)
  expect(i, start).toBeGreaterThan(-1)
  return css.slice(i, css.indexOf('\n}', i))
}

describe('base styles (leftovers 2026-12-03)', () => {
  it('cascade rows after the twelfth arrive last, not first', () => {
    expect(block('.cascade > :nth-child(n + 13)')).toMatch(/--i:\s*12/)
  })

  it('pop-in only scales; fade-in carries the opacity', () => {
    expect(block('@keyframes pop-in')).not.toMatch(/opacity/)
  })

  it("answered options don't shrink when pressed: only the open ones (labels) do", () => {
    const press = css.slice(css.indexOf('/* Presses'), css.indexOf('/* Each screen fades in'))
    const lists = [...press.matchAll(/:is\(([^)]*)\)/g)].map((m) =>
      m[1].split(',').map((x) => x.trim())
    )
    // At rest, pressed, the rows that only dip, and Reduce Motion.
    expect(lists).toHaveLength(4)
    for (const list of lists) {
      expect(list).toContain('label.option')
      expect(list).not.toContain('.option')
    }
  })
})

describe('the shared parts (new look, batch 2)', () => {
  const presses = css.slice(css.indexOf('/* Presses'), css.indexOf('/* Each screen fades in'))

  it('a pressed button squashes flat on the press spring and comes back on the release one', () => {
    const [rest, pressed] = presses.split(':active:not(:disabled)')
    expect(rest).toContain('.btn,')
    expect(rest).toMatch(/scale var\(--dur-release\) var\(--spring-release\)/)
    expect(pressed).toMatch(/^\s*\{\s*scale: 0\.95 0\.88;/)
    expect(pressed).toMatch(/scale var\(--dur-press\) var\(--spring-press\)/)
  })

  it('a wide row only dips, and Reduce Motion takes the squash away', () => {
    // The start screen's rows joined the rows that dip (new look, batch 4).
    const dips = presses.match(
      /html\s+:is\(([^)]*)\):active:not\(\s*:disabled\s*\) \{\s*scale: 0\.985;/
    )
    expect(dips?.[1].split(',').map((s) => s.trim())).toEqual([
      'label.option',
      '.session-menu-item',
      '.link-button',
      '.home-line'
    ])
    const reduced = presses.slice(presses.indexOf('prefers-reduced-motion: reduce'))
    expect(reduced).toContain('.btn,')
    expect(reduced).toContain('.home-line')
    expect(reduced).toMatch(/scale: none;/)
  })

  it('sand is a mask over the box in its own colour, in three densities', () => {
    const sand = block('.sand {')
    expect(sand).toMatch(/background-color:\s*currentColor/)
    expect(sand).toMatch(/mask-image:\s*var\(--sand-2\)/)
    expect(sand).toMatch(/mask-size:\s*160px 160px/)
    expect(block('.sand-1 {')).toMatch(/var\(--sand-1\)/)
    expect(block('.sand-3 {')).toMatch(/var\(--sand-3\)/)
  })

  it('a slider is plain, with no sand, and its handle glides to its place (his note, 2026-12-11)', () => {
    expect(css).not.toMatch(/\.sand-track|\.sand-fill|\.sand-bed/)
    const rail = block('.slider-rail {')
    expect(rail).toMatch(/background:\s*var\(--line-strong\)/)
    // The line runs between the two places the middle of the handle can be.
    expect(rail).toMatch(/left:\s*calc\(var\(--thumb\) \/ 2\)/)
    expect(rail).toMatch(/right:\s*calc\(var\(--thumb\) \/ 2\)/)
    const fill = block('.slider-fill {')
    expect(fill).toMatch(/background:\s*var\(--slider-ink, var\(--accent\)\)/)
    expect(fill).toMatch(/scale:\s*var\(--p, 0\) 1/)
    expect(fill).toMatch(/transition:\s*scale var\(--glide\) var\(--ease-out\)/)
    expect(fill).not.toMatch(/mask/)
    const thumb = block('.slider-thumb {')
    expect(thumb).toMatch(/translate:\s*calc\(\(100cqw - var\(--thumb\)\) \* var\(--at, 0\)\) 0/)
    expect(thumb).toMatch(/translate var\(--glide\) var\(--ease-out\)/)
    expect(block('.slider {')).toMatch(/container-type:\s*inline-size/)
    // The input's own handle is still there to be pressed, the size of the drawn one.
    const own = block('.slider input::-webkit-slider-thumb {')
    expect(own).toMatch(/width:\s*var\(--thumb\)/)
    expect(own).toMatch(/opacity:\s*0/)
    expect(block('.slider input:focus-visible {')).toMatch(/outline:\s*2px solid var\(--accent\)/)
    expect(block('.slider:has(input:active:not(:disabled)) .slider-thumb {')).toMatch(
      /scale:\s*1\.18/
    )
    // Reduce Motion: no glide and no growing.
    const still = css.slice(css.indexOf('.slider-fill,\n  .slider-thumb {'))
    expect(still.slice(0, still.indexOf('}'))).toMatch(/transition:\s*none/)
  })

  it('a message box has the strong line and takes the dot colour while he types', () => {
    const box = block('.start-box {')
    expect(box).toMatch(/border:\s*1px solid var\(--line-strong\)/)
    expect(box).toMatch(/border-radius:\s*var\(--radius-box\)/)
    expect(block('.start-box:focus-within {')).toMatch(/border-color:\s*var\(--dot\)/)
  })

  it('a setting under a message box is a free word, not a pill (option row 2026-12-21)', () => {
    const word = block('.pill-button {')
    expect(word).toMatch(/border:\s*0/)
    expect(word).toMatch(/background:\s*none/)
    expect(word).not.toMatch(/border-radius/)
    expect(block('.pill-button:focus-visible {')).toMatch(/outline:\s*2px solid var\(--accent\)/)
  })

  it('the pebble and the key label exist once, for every screen', () => {
    expect(block('.pebble {')).toMatch(/border-radius:\s*50%/)
    expect(block('.key {')).toMatch(/font-family:\s*var\(--font-key\)/)
  })
})

describe('home lines and the graph header (flashcards, Task 6)', () => {
  it('the home lines are not a size container: containment would size them as if empty', () => {
    const lines = block('.home-lines {')
    expect(lines).not.toMatch(/container(-type)?\s*:/)
    // The container is the start column, whose width is set (100%, at most 660 px).
    const column = block('.start-column {')
    expect(column).toMatch(/container:\s*home-lines\s*\/\s*inline-size/)
    expect(column).toMatch(/width:\s*100%/)
  })

  it('the graph header wraps, and "Flip N cards" may wrap its words, so nothing runs past the edge', () => {
    const graph = readFileSync(join(__dirname, '../../src/renderer/src/graph/graph.css'), 'utf8')
    const rule = (start: string): string => {
      const i = graph.indexOf(start)
      expect(i, start).toBeGreaterThan(-1)
      return graph.slice(i, graph.indexOf('\n}', i))
    }
    expect(rule('.graph-page .graph-head {')).toMatch(/flex-wrap:\s*wrap/)
    const flip = rule('.graph-page .graph-head .graph-flip {')
    expect(flip).not.toMatch(/nowrap/)
    expect(flip).toMatch(/min-width:\s*min-content/)
    expect(flip).toMatch(/max-width:\s*max-content/)
    // The search never gets narrower than its longest placeholder: «Поиск по Вашим идеям» is
    // 141 px in IBM Plex Sans at 13 px, plus 20 px of padding and 2 px of border.
    const search = rule('.graph-page .graph-search {')
    const floor = Number(/min-width:\s*(\d+)px/.exec(search)?.[1])
    expect(floor).toBeGreaterThanOrEqual(164)
    expect(search).toMatch(new RegExp(`flex:\\s*1 1 ${floor}px`))
    expect(search).toMatch(/font-size:\s*13px/)
    // View and ⋯ go onto the next row together, never ⋯ alone.
    expect(rule('.graph-page .graph-head-end {')).toMatch(/flex:\s*none/)
  })
})

describe('the start screen (new look, batch 4)', () => {
  const home = readFileSync(join(__dirname, '../../src/renderer/src/home/home.css'), 'utf8')
  const rule = (css: string, start: string): string => {
    const i = css.indexOf(start)
    expect(i, start).toBeGreaterThan(-1)
    return css.slice(i, css.indexOf('}', i))
  }

  it('the Continue line is small and quiet under the box, not a card, with no stripe at the side', () => {
    const lines = rule(css, '\n.home-lines {')
    expect(lines).toMatch(/display: flex/)
    expect(lines).toMatch(/justify-content: center/)
    expect(lines).not.toMatch(/border|background/)
    // Considerably smaller than the box's own text (his note on the mock, 2026-12-12).
    expect(rule(css, '\n.home-line {')).toMatch(/font-size: 12\.5px/)
    // Long lesson names wrap whole; nothing is cut short.
    expect(css.slice(css.indexOf("/* Home's lines")).slice(0, 4000)).not.toMatch(
      /border-(left|right):|text-overflow|white-space: nowrap;\s*overflow/
    )
  })

  it('a row keeps a focus ring in the dot colour, and Continue carries the dot', () => {
    const ring = rule(css, '.home-line:focus-visible,')
    expect(ring).toMatch(/outline: 2px solid var\(--dot\)/)
    expect(rule(css, '.home-continue > .home-key::before {')).toMatch(/background: var\(--dot\)/)
  })

  it('a day is a small bar in his two colours whose height is the day, still under Reduce Motion', () => {
    const bar = rule(home, '\n.week-pile {')
    expect(bar).toMatch(/height: calc\(var\(--h\) \* 0\.65px\)/)
    expect(bar).toMatch(/var\(--look-h2\)/)
    expect(bar).toMatch(/var\(--look-h1\)/)
    // Today has a cap in the dot colour; no sand is left in the week.
    expect(rule(home, ".week-day[aria-current='date'][data-on] .week-pile::after {")).toMatch(
      /background: var\(--dot\)/
    )
    expect(home.slice(home.indexOf('"This week"'))).not.toMatch(/\.sand|clip-path/)
    expect(rule(home, '.week-pile:focus-visible {')).toMatch(/outline: 2px solid var\(--dot\)/)
    const reduced = home.slice(home.lastIndexOf('prefers-reduced-motion: reduce'))
    expect(reduced).toMatch(/\.week-pile \{\s*animation: none;\s*transition: none;/)
  })

  it('the week, the review and the next deadline wait behind one small mark at the bottom left', () => {
    // Fix run B (2026-12-13): nothing of them is on the start screen itself.
    const mark = rule(home, '\n.home-mark {')
    expect(mark).toMatch(/position: fixed/)
    expect(mark).toMatch(/left: 16px/)
    expect(mark).toMatch(/bottom: 14px/)
    expect(home).not.toMatch(/\.start-week/)
    expect(rule(home, '.home-mark:focus-visible {')).toMatch(/outline: 2px solid var\(--dot\)/)
  })

  it('the box sits in the middle of the whole window: the column is shifted by two measured lengths', () => {
    expect(rule(css, '\n.start-column {')).toMatch(
      /translate: var\(--centre-x, 0\) var\(--centre-y, 0\)/
    )
  })

  it('sand on the start screen is the week only: none in a floating question or a row', () => {
    // His call on 2026-12-11: the line under a question is drawn, not sand.
    const mark = rule(home, '\n.note-mark {')
    expect(mark).toMatch(/stroke: var\(--c, var\(--faint\)\)/)
    expect(mark).toMatch(/fill: none/)
    expect(home).not.toMatch(/\.note[^{]*\.pebble/)
    expect(css).not.toMatch(/\.home-meter/)
    expect(css).not.toMatch(/\.home-key \.pebble/)
  })
})

describe('the lesson screen (new look, batch 5)', () => {
  const lesson = readFileSync(join(__dirname, '../../src/renderer/src/styles/lesson.css'), 'utf8')
  const rule = (css: string, start: string): string => {
    const from = css.indexOf(start)
    expect(from, start).toBeGreaterThanOrEqual(0)
    return css.slice(from, css.indexOf('}', from))
  }

  it('the lesson curve is ink: his colours where he has been, a trace ahead, and one dot', () => {
    // Run 2 of the new build (2026-12-12): the sand bar gave way to the ink curve in a lesson.
    const art = rule(lesson, '\n.curve-art {')
    expect(art).toMatch(/--ink-a: var\(--subject, oklch\([^)]*var\(--look-h2\)\)\)/)
    expect(art).toMatch(/--ink-b: var\(--subject, oklch\([^)]*var\(--look-h1\)\)\)/)
    expect(art).toMatch(/pointer-events: none/)
    // Ahead is dotted, and thinner than travelled ink; a strand open to him is a thin solid line.
    expect(rule(lesson, ".strand[data-state='ahead'] {")).toMatch(/stroke-dasharray: 0 /)
    expect(rule(lesson, ".strand[data-state='open'] {")).not.toMatch(/dasharray/)
    // The dot is in the dot colour he picked, and it rests under Reduce Motion.
    const dot = rule(lesson, '\n.curve-dot {')
    expect(dot).toMatch(/background: var\(--dot\)/)
    expect(dot).toMatch(/var\(--dot-soft\)/)
    expect(rule(lesson, '.curve-dot::after {')).toMatch(/dot-breathe [\d.]+s ease-in-out infinite/)
    const calm = lesson.slice(lesson.lastIndexOf('.curve-dot::after {'))
    expect(calm.slice(0, calm.indexOf('}'))).toMatch(/animation: none/)
    // No sand in the lesson bar any more; Review keeps its sand slots.
    expect(rule(lesson, '.lesson-progress .segs {')).toMatch(/gap: var\(--step-gap\)/)
    expect(lesson).not.toMatch(/\.curve-step:hover/)
  })

  it('there is no line under the lesson bar', () => {
    expect(rule(lesson, '\n.lesson-header {')).not.toMatch(/border-bottom/)
  })

  it('the lesson map is glass over most of the window with the rest dimmed, and "Go here" is in the dot colour', () => {
    // His correction on 2026-12-13: one large plan, no small panel, the lesson behind goes dim.
    const plan = rule(lesson, '\n.lesson-map {')
    expect(plan).toMatch(/background: var\(--glass\)/)
    expect(plan).toMatch(/width: min\(1120px, 86vw\)/)
    expect(rule(lesson, '\n.map-veil {')).toMatch(/background: var\(--veil-soft\)/)
    // A name is never cut short.
    expect(rule(lesson, '\n.map-name {')).not.toMatch(/nowrap|ellipsis/)
    expect(rule(lesson, '\n.map-go {\n  height')).toMatch(/background: var\(--dot\)/)
  })

  it('the confidence he gave shows as a plain line on an answered card, not sand', () => {
    const shown = rule(lesson, '\n.confidence-track {')
    expect(shown).toMatch(/background: var\(--line-strong\)/)
    expect(
      lesson.slice(lesson.indexOf('.confidence {'), lesson.indexOf('.check-actions {'))
    ).not.toMatch(/mask|sand-/)
  })

  it('a pebble marks where he is, in the subject colour, and stays put under Reduce Motion', () => {
    const here = rule(lesson, '\n.seg-here {')
    expect(here).toMatch(/--dot: var\(--subject, var\(--accent\)\)/)
    expect(here).toMatch(/transition: translate var\(--dur-settle\)/)
    const reduced = lesson.slice(lesson.indexOf('.seg-here {', lesson.indexOf(here) + 10))
    expect(reduced).toMatch(/^\.seg-here \{\s*transition: none;/)
  })

  it('the plan tree and each point of the map show a focus ring; the tree stands level with the middle of the window', () => {
    expect(rule(lesson, '.lesson-tree:focus-visible {')).toMatch(/outline: 2px solid var\(--dot\)/)
    expect(rule(lesson, '.map-btn:focus-visible,\n.map-point:focus-visible,')).toMatch(
      /outline: 2px solid var\(--dot\)/
    )
    const tree = rule(lesson, '\n.lesson-tree {')
    expect(tree).toMatch(/position: fixed;\s+top: 50vh/)
    expect(tree).toMatch(/translate: 0 -50%/)
    // Pointing at a step dims every branch but its own.
    expect(rule(lesson, '.curve-art[data-focus] .strand:not([data-lit]),')).toMatch(
      /opacity: 0\.26/
    )
  })

  it("a check's options are bordered rows with a round letter; his pick turns to ink", () => {
    expect(rule(lesson, '\n.option {')).toMatch(/border: 1px solid var\(--line\)/)
    const letter = rule(lesson, '\n.option-letter {')
    expect(letter).toMatch(/border-radius: 50%/)
    expect(letter).toMatch(/background: var\(--accent\)/)
    expect(letter).toMatch(/color: var\(--accent-ink\)/)
    const picked = rule(lesson, ".option[data-selected='true'] {")
    expect(picked).toMatch(/background: var\(--accent\)/)
    expect(picked).toMatch(/color: var\(--accent-ink\)/)
    const pickedLetter = rule(lesson, ".option[data-selected='true'] .option-letter {")
    expect(pickedLetter).toMatch(/background: var\(--accent-ink\)/)
    // His pick's words (and code in them) take the row's light colour, not a reply's own.
    expect(lesson).toMatch(
      /\.option\[data-selected='true'\] \.md,\s*\.option\[data-selected='true'\] \.md :is\(code, a, strong, em\) \{\s*color: inherit;/
    )
    // The focus ring on an option stays.
    expect(rule(lesson, '.option:has(input:focus-visible) {')).toMatch(/outline: 2px solid/)
  })

  it('the message box is one box: the words, the paperclip and Send inside one line', () => {
    const box = rule(lesson, '\n.composer-row {')
    expect(box).toMatch(/border: 1px solid var\(--line-strong\)/)
    expect(box).toMatch(/border-radius: var\(--radius-box\)/)
    expect(box).toMatch(/background: var\(--sheet\)/)
    const input = rule(lesson, '\n.composer-input {')
    expect(input).toMatch(/border: 0/)
    expect(input).toMatch(/outline: none/)
    // Typing shows on the whole box instead.
    expect(rule(lesson, '.composer-row:has(.composer-input:focus-visible) {')).toMatch(
      /border-color: var\(--dot\)/
    )
    // Send is the arrow alone, on a round ink button.
    const send = rule(lesson, '\n.composer-send {')
    expect(send).toMatch(/border-radius: 50%/)
    expect(send).toMatch(/background: var\(--text\)/)
  })

  it("today's pile takes its time when a lesson pours in, by a token Reduce Motion zeroes", () => {
    const home = readFileSync(join(__dirname, '../../src/renderer/src/home/home.css'), 'utf8')
    const tokens = readFileSync(join(__dirname, '../../src/renderer/src/styles/tokens.css'), 'utf8')
    expect(rule(home, '.week-pile[data-pour] {')).toMatch(/transition-duration: var\(--dur-pour\)/)
    expect(tokens).toMatch(/--dur-pour: 1100ms/)
    expect(tokens.slice(tokens.indexOf('prefers-reduced-motion'))).toMatch(/--dur-pour: 0ms/)
  })
})

describe('glass on what floats (new look, batch 7)', () => {
  const read = (file: string): string =>
    readFileSync(join(__dirname, '../../src/renderer/src', file), 'utf8')
  const sheets = {
    base: read('styles/base.css'),
    lesson: read('styles/lesson.css'),
    graph: read('graph/graph.css'),
    home: read('home/home.css'),
    sidebar: read('components/sidebar.css'),
    tokens: read('styles/tokens.css')
  }
  /** The first rule whose selector list holds `selector` on a line of its own. */
  const rule = (sheet: string, selector: string): string => {
    const at = sheet.search(
      new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(,\\n[^{]*)? \\{`)
    )
    if (at < 0) throw new Error(`no rule for ${selector}`)
    return sheet.slice(at, sheet.indexOf('}', at))
  }
  const isGlass = (body: string): boolean =>
    /background: var\(--glass(-side)?\)/.test(body) &&
    /backdrop-filter: var\(--glass-filter\)/.test(body) &&
    /box-shadow: var\(--shadow-glass\)/.test(body) &&
    /border(-color)?: [^;]*var\(--glass-edge\)/.test(body)

  it('menus, tips, search, the shortcut sheet, the idea card and the Arrange panel are glass', () => {
    const floating: [keyof typeof sheets, string][] = [
      ['base', '.popover'],
      ['base', '.session-menu'],
      ['base', '.palette'],
      ['base', '.sheet'],
      ['lesson', '.lesson-map'],
      ['lesson', '.selection-ask'],
      ['graph', '.graph-more-menu'],
      ['graph', '.graph-page .idea-card'],
      ['graph', '.view-panel'],
      ['graph', '.ct-bar'],
      ['home', '.week-tip']
    ]
    const plain = floating.filter(([sheet, selector]) => !isGlass(rule(sheets[sheet], selector)))
    expect(plain).toEqual([])
  })

  it('cards he reads from stay solid: no blur anywhere else', () => {
    const blurred = Object.values(sheets)
      .join('\n')
      .match(/backdrop-filter: [^;]+;/g)
    expect(new Set(blurred)).toEqual(new Set(['backdrop-filter: var(--glass-filter);']))
    for (const [sheet, selector] of [
      ['lesson', '.side-thread'],
      ['graph', '.idea-card'],
      ['graph', '.tidy-panel']
    ] as const)
      expect(rule(sheets[sheet], selector)).not.toMatch(/glass/)
  })

  it('the sidebar is glass, with the blur on a layer behind it so a chat menu is not clipped', () => {
    const card = rule(sheets.sidebar, '.rail')
    expect(card).toMatch(/background: var\(--glass-side\)/)
    expect(card).not.toMatch(/backdrop-filter/)
    const out = rule(sheets.sidebar, '.rail[data-out]')
    expect(out).toMatch(/box-shadow: var\(--shadow-glass\)/)
    // No transform while it is out: a chat's menu is placed in the window, not in the card.
    expect(out).toMatch(/transform: none/)
    expect(rule(sheets.sidebar, '.rail[data-out]::before')).toMatch(
      /backdrop-filter: var\(--glass-filter\)/
    )
  })

  it('the glass is made in one place, and goes solid when macOS reduces transparency', () => {
    expect(sheets.tokens).toMatch(/--glass-filter: blur\(22px\) saturate\(1\.7\);/)
    const reduced = sheets.tokens.slice(sheets.tokens.indexOf('prefers-reduced-transparency'))
    const block = reduced.slice(0, reduced.indexOf('@media', 10))
    expect(block).toMatch(/--glass: var\(--panel\);/)
    expect(block).toMatch(/--glass-side: var\(--sidebar\);/)
    expect(block).toMatch(/--glass-filter: none;/)
  })

  it('the page behind a pop-up dims in the look colour, not plain black', () => {
    expect(rule(sheets.base, '.sheet-backdrop')).toMatch(/background: var\(--veil\)/)
    // The veil covers the sidebar too (which sits at 20 and 21).
    expect(rule(sheets.base, '.sheet-backdrop')).toMatch(/z-index: 30/)
    // Lighter behind glass, which shows what is behind it.
    expect(rule(sheets.base, '.sheet-backdrop:has(> .sheet)')).toMatch(
      /background: var\(--veil-soft\)/
    )
    expect(read('tour/tour.css')).toMatch(/--tour-veil: var\(--veil\);/)
    expect(sheets.lesson).toMatch(/\.page-viewer \{[^}]*background: var\(--veil\);/)
  })
})

describe('the option row (2026-12-21)', () => {
  it('stays on one line and never cuts a word', () => {
    expect(block('.lesson-options {')).toMatch(/flex-wrap:\s*nowrap/)
    const row = css.slice(css.indexOf('.lesson-options {'), css.indexOf('.menu-options {'))
    expect(row).not.toMatch(/ellipsis/)
    expect(block('.pill-button {')).not.toMatch(/border-bottom:\s*1px dashed/)
  })

  it('a line draws in from the left under the item pointed at', () => {
    const after = block('.pill-button::after')
    expect(after).toMatch(/transform:\s*scaleX\(0\)/)
    expect(after).toMatch(/transform-origin:\s*left/)
    expect(css).toMatch(/@media \(hover: hover\)[\s\S]*?\.pill-button:hover[^{]*::after/)
  })
})
