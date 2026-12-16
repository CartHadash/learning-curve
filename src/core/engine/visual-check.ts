/**
 * Tries a finished visual before a learner sees it (visual skills design 2026-12-10, §5): opens
 * it, walks every step, moves every control to its ends, answers its questions, runs its tests
 * and measures its width. The rules are here, without Electron; a PageDriver does the opening.
 *
 * Problems are sentences for the builder, which gets one chance to mend the page.
 */

export interface PageDriver {
  /** Opens the page; settles when it has loaded. */
  open(html: string): Promise<void>
  /** Runs an expression in the page. */
  call<T>(expression: string): Promise<T>
  /** Makes the page this many pixels wide. */
  width(px: number): Promise<void>
  /** What the browser complained about so far, such as a blocked address. */
  errors(): string[]
  close(): void
}

const LOAD_MS = 8_000
/** A step or a control that takes longer than this is stuck, not slow. */
const ANSWER_MS = 3_000
const TOTAL_MS = 20_000
/** Enough for the builder to see what is wrong. */
const MAX_PROBLEMS = 8
/** A lesson's column, and a narrow window's. */
const WIDTHS = [640, 380]

/**
 * Whether the stage shows anything: words, a drawing, a control, or a canvas with ink on it. A
 * canvas is looked at pixel by pixel, since an empty one is still an element.
 */
const DRAWN = `(() => {
  const s = document.querySelector('.lc-stage')
  if (!s) return false
  if (s.textContent.trim() !== '' || s.querySelector('svg *, img, input, button')) return true
  const inked = (c) => {
    if (!c.width || !c.height) return false
    let ctx = null
    try { ctx = c.getContext('2d') } catch (e) { ctx = null }
    let data
    if (ctx) data = ctx.getImageData(0, 0, c.width, c.height).data
    else {
      // A canvas drawn some other way (WebGL) is copied onto one that can be read.
      const copy = document.createElement('canvas')
      copy.width = Math.min(c.width, 400)
      copy.height = Math.min(c.height, 400)
      const x = copy.getContext('2d')
      x.drawImage(c, 0, 0, copy.width, copy.height)
      data = x.getImageData(0, 0, copy.width, copy.height).data
    }
    for (let i = 3; i < data.length; i += 4) if (data[i] > 3) return true
    return false
  }
  return [...s.querySelectorAll('canvas')].some(inked)
})()`

/** '' when everything fits; otherwise what sticks out, leaving out boxes that scroll inside. */
const TOO_WIDE = `(() => {
  const root = document.documentElement
  const over = root.scrollWidth - root.clientWidth
  if (over <= 1) return ''
  let worst = null
  for (const e of document.body.querySelectorAll('*')) {
    const r = e.getBoundingClientRect().right
    if (r > root.clientWidth + 1 && (!worst || r > worst.r)) worst = { e, r }
  }
  const e = worst && worst.e
  const name = !e ? 'something' : 'the ' + e.tagName.toLowerCase() +
    (e.getAttribute('class') ? ' "' + e.getAttribute('class') + '"' : '')
  return name + ' sticks out by ' + Math.ceil(over) + ' pixels'
})()`

/** The words in a drawing that its own edge cuts off, which no scrolling brings back. */
const CUT_OFF = `[...document.querySelectorAll('.lc-stage svg text')].filter((t) => {
  const svg = t.ownerSVGElement
  if (!t.textContent.trim() || getComputedStyle(svg).overflow === 'visible') return false
  const a = t.getBoundingClientRect()
  const b = svg.getBoundingClientRect()
  return a.right > b.right + 1 || a.left < b.left - 1 || a.bottom > b.bottom + 1 || a.top < b.top - 1
}).map((t) => t.textContent.trim().slice(0, 40))`

/** Everything that can be wrong with the page as it stands now. */
const LOOK = `({ errors: __visual.errors.slice(), cut: ${CUT_OFF}, wide: ${TOO_WIDE}, drawn: ${DRAWN} })`
interface Look {
  errors: string[]
  cut: string[]
  wide: string
  drawn: boolean
}

/** The page stopped answering: nothing more can be learnt from it. */
class Stuck extends Error {}

type Setting = [name: string, value: unknown]

/** Each control at each value worth trying, then all of them at their ends together. */
function tries(controls: Array<{ name: string; values: unknown[] }>): Setting[][] {
  const each = controls.flatMap((c) => c.values.map((v): Setting[] => [[c.name, v]]))
  if (controls.length < 2) return each
  const all = (pick: (values: unknown[]) => unknown): Setting[] =>
    controls.map((c) => [c.name, pick(c.values)])
  return [...each, all((v) => v[0]), all((v) => v.at(-1))]
}

export async function checkVisual(
  html: string,
  driver: PageDriver,
  o: { facts: number }
): Promise<string[]> {
  const problems: string[] = []
  const known = new Set<string>()
  const end = Date.now() + TOTAL_MS
  let where = 'On opening'

  const inTime = <T>(work: Promise<T>, ms: number, problem: () => string): Promise<T> => {
    let timer: ReturnType<typeof setTimeout>
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Stuck(problem())),
        Math.max(0, Math.min(ms, end - Date.now()))
      )
    })
    return Promise.race([work, late]).finally(() => clearTimeout(timer))
  }
  const call = <T>(expression: string): Promise<T> =>
    inTime(
      driver.call<T>(expression),
      ANSWER_MS,
      () => `${where}: the page stopped answering, perhaps in a loop that never ends.`
    )
  const report = (p: string): void => {
    if (problems.length < MAX_PROBLEMS) problems.push(p)
  }
  const once = (key: string, problem: string): void => {
    if (known.has(key)) return
    known.add(key)
    report(problem)
  }
  let px = WIDTHS[0]
  /** Does one thing in the page, then puts down any new problem to it. */
  const step = async (name: string, expression: string, mustDraw = false): Promise<void> => {
    where = name
    await call(`void (${expression})`)
    const page = await call<Look>(LOOK)
    for (const e of [...driver.errors(), ...page.errors]) once(e, `${name}: ${e}`)
    for (const words of page.cut)
      once(`cut ${words}`, `${name}: "${words}" is cut off at the edge of its drawing.`)
    if (page.wide) {
      const at = /^(On step|With)/.test(name) ? `${name}, at` : 'At'
      once(`wide ${px}`, `${at} ${px} pixels wide, ${page.wide}.`)
    }
    // An empty result at the end of a slider can be right; a step with nothing on it never is.
    if (mustDraw && !page.drawn) once('blank', `${name}: the page is blank, draw shows nothing.`)
  }
  const resize = (to: number): Promise<void> => {
    px = to
    where = `At ${px} pixels wide`
    return inTime(
      driver.width(px),
      ANSWER_MS,
      () => `${where}: the page stopped answering, perhaps in a loop that never ends.`
    )
  }

  try {
    await inTime(
      driver.open(html),
      LOAD_MS,
      () => 'The page did not finish loading. It may be in a loop that never ends.'
    )
    await step('On opening', '0')
    if (!(await call<boolean>('__visual.ready'))) {
      report('visual({...}) was never called, or it failed before it could start.')
      return problems
    }
    const controls = await call<Array<{ name: string; values: unknown[] }>>('__visual.controls')

    /** Everything a learner can reach, with the questions open and again once they are answered. */
    const explore = async (again: string, answered: boolean): Promise<void> => {
      const steps = await call<number>('__visual.steps')
      for (let i = 1; i < steps; i++)
        await step(`On step ${i + 1}`, `__visual.goto(${i})`, answered)
      for (const settings of tries(controls)) {
        const name = `With ${settings.map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join(', ')}`
        const set = settings.map(
          ([k, v]) => `__visual.set(${JSON.stringify(k)}, ${JSON.stringify(v)})`
        )
        await step('After Reset', again)
        await step(name, `(${set.join(', ')})`)
        const last = (await call<number>('__visual.steps')) - 1
        if (last > 0) await step(`${name}, on the last step`, `__visual.goto(${last})`)
      }
      await step('After Reset', again)
    }
    for (const width of WIDTHS) {
      await resize(width)
      await step('On opening', '__visual.reset()')
      await explore('__visual.reset()', false)
      await step('Once the question is answered', '__visual.reveal()', true)
      await explore('(__visual.reset(), __visual.reveal())', true)
    }
    await resize(WIDTHS[0])

    where = 'In the tests'
    const tests =
      await call<Array<{ fact: string; ok: boolean; error?: string }>>('__visual.runTests()')
    for (const t of tests)
      if (!t.ok) report(`The test for "${t.fact}" failed${t.error ? `: ${t.error}` : ''}.`)
    if (tests.length < o.facts)
      report(`There are ${tests.length} tests for ${o.facts} facts: write one for each fact.`)
  } catch (e) {
    if (!(e instanceof Stuck)) throw e
    report(e.message)
  } finally {
    driver.close()
  }
  return problems
}
