/*
 * Predict and check: the visual asks before it shows. While a question is open its answer is held
 * back (the grid's highlight, the readout, and whatever the page itself hides with ui.asking).
 * Once it is answered or shown, the learner explores freely and can ask to predict again.
 */
;(() => {
  'use strict'
  const LC = window.LC

  /** Compares an answer with what was given: { right, wrong cells, whether some are missing }. */
  LC.askResult = (answer, given, within) => {
    if (!Array.isArray(answer)) {
      const off = Math.abs(answer - given)
      const room = within === undefined ? 1e-9 + Math.abs(answer) * 1e-6 : within + 1e-12
      return { right: off <= room, wrong: [], missing: false }
    }
    const key = (c) => c.join()
    const want = new Set(answer.map(key))
    const got = new Set(given.map(key))
    const wrong = given.filter((c) => !want.has(key(c)))
    const missing = [...want].some((k) => !got.has(k))
    return { right: !wrong.length && !missing, wrong, missing }
  }

  let current = null // the question on screen: { q, ctx, answer, asked }
  let done = new Set()
  let ui = null
  let grid = null
  let given = null

  const matching = (def, step) =>
    (def.ask || []).find((q) => q.at === undefined || q.at === step) || null
  const words = (v, ctx) => (typeof v === 'function' ? v(ctx.state, ctx.values) : v)
  const isCells = (a) => Array.isArray(a) && a.every((c) => Array.isArray(c) && c.length === 2)

  /** A question that could never be answered is an error now, not when he presses Check. */
  const readAnswer = (q, ctx) => {
    const pick = q.pick || {}
    const a = q.answer(ctx.state, ctx.values)
    if (pick.grid !== undefined) {
      if (!isCells(a)) throw new Error('The answer to a grid question must be a list of cells')
    } else if (pick.choice) {
      if (!(Number.isInteger(a) && a >= 0 && a < pick.choice.length))
        throw new Error('The answer to a choice question must be the place of one of its choices')
    } else if (pick.number) {
      if (!Number.isFinite(a)) throw new Error('The answer to a number question must be a number')
    } else throw new Error('A question needs pick: a grid, a choice or a number')
    return a
  }

  const build = (host) => {
    const question = LC.el('p', 'lc-question')
    question.id = LC.id()
    const answer = LC.el('div', 'lc-answer')
    const check = LC.button(LC.words.check, () => onCheck(), 'lc-strong')
    const show = LC.button(LC.words.show_answer, () => {
      if (LC.trail) LC.trail.ask(ui.question.lcText, null)
      finish(false)
    })
    const again = LC.button(LC.words.again, () => {
      done.delete(current.q)
      clear()
      current.ctx.render()
    })
    const row = LC.el('div', 'lc-nav')
    row.append(check, show, again)
    const verdict = LC.el('p', 'lc-verdict')
    verdict.setAttribute('role', 'status')
    host.append(question, answer, row, verdict)
    ui = { question, answer, check, show, again, verdict }
  }

  const say = (text, kind) => {
    LC.rich(ui.verdict, text)
    ui.verdict.dataset.kind = kind || ''
  }
  const hint = () => say(current.q.pick.grid !== undefined ? LC.words.grid_hint : '')
  const clear = () => {
    given = null
    if (grid) grid.clear()
  }

  /** The choices or the number box for this question; a grid is picked from directly. */
  const fillAnswer = (q) => {
    ui.answer.replaceChildren()
    if (q.pick.choice) {
      const name = LC.id()
      ui.answer.setAttribute('role', 'radiogroup')
      ui.answer.setAttribute('aria-labelledby', ui.question.id)
      ui.answer.className = 'lc-answer lc-options'
      q.pick.choice.forEach((text, i) => {
        const input = LC.el('input')
        input.type = 'radio'
        input.name = name
        input.id = LC.id()
        const label = LC.el('label')
        label.htmlFor = input.id
        LC.rich(label, text)
        input.addEventListener('change', () => {
          given = i
          hint()
        })
        ui.answer.append(input, label)
      })
      return
    }
    ui.answer.removeAttribute('role')
    ui.answer.className = 'lc-answer'
    if (!q.pick.number) return
    const input = LC.el('input', 'lc-number')
    input.type = 'text'
    input.inputMode = 'decimal'
    input.autocomplete = 'off'
    input.setAttribute('aria-labelledby', ui.question.id)
    input.addEventListener('input', () => {
      const text = input.value.trim().replace(',', '.').replace('−', '-')
      given = text === '' || Number.isNaN(Number(text)) ? null : Number(text)
      hint()
    })
    input.addEventListener('keydown', (e) => e.key === 'Enter' && onCheck())
    ui.answer.append(input)
  }

  /** His answer as he gave it, in words, for the tutor's summary. */
  const givenAs = (q, mine) => {
    if (q.pick.choice) return String(q.pick.choice[mine])
    if (Array.isArray(mine)) {
      const cells = mine.slice(0, 8).map((c) => '(' + c.join(', ') + ')')
      return cells.join(' ') + (mine.length > 8 ? ' and ' + (mine.length - 8) + ' more' : '')
    }
    return String(mine)
  }

  const onCheck = () => {
    const { q, answer } = current
    const mine = grid ? grid.picked() : given
    if (mine === null || (grid && !mine.length && answer.length)) return say(LC.words.pick_first)
    const r = LC.askResult(answer, mine, q.pick.within)
    if (LC.trail) LC.trail.ask(ui.question.lcText, givenAs(q, mine), r.right)
    if (r.right) return finish(true)
    if (!grid) return say(LC.words.not_quite, 'wrong')
    grid.markWrong(r.wrong)
    say(
      [r.wrong.length ? LC.words.wrong_cells : '', r.missing ? LC.words.missing_cells : '']
        .filter(Boolean)
        .join(' '),
      'wrong'
    )
  }

  const finish = (right) => {
    const { q, ctx, answer } = current
    if (grid) grid.markWrong(LC.askResult(answer, grid.picked()).wrong)
    const why = q.why === undefined ? '' : ' ' + words(q.why, ctx)
    let text = LC.words.right
    if (!right) {
      const value = q.pick.choice ? q.pick.choice[answer] : answer
      text = grid ? LC.words.here_it_is : LC.words.answer_is + ' ' + value + (why ? '.' : '')
    }
    done.add(q)
    current.said = text + why
    current.kind = right ? 'right' : ''
    ctx.render()
    // Check has gone, so the keyboard goes on from the next thing to do.
    ui.again.focus({ preventScroll: true })
  }

  LC.ask = {
    /** Before drawing: which question is on, and whether its answer must be held back. */
    update: (host, ctx) => {
      const q = matching(ctx.def, ctx.step)
      host.hidden = !q
      if (!q) {
        current = null
        return false
      }
      if (!ui) build(host)
      const open = !done.has(q)
      const asked = JSON.stringify([ctx.values, ctx.step])
      const fresh = !current || current.q !== q || current.asked !== asked
      const was = current
      current = { q, ctx, asked, answer: readAnswer(q, ctx), said: '', kind: '' }
      if (!was || was.q !== q || (open && (fresh || !was.open))) {
        clear()
        fillAnswer(q)
      }
      if (was && !fresh) Object.assign(current, { said: was.said, kind: was.kind })
      else if (grid) grid.clear()
      current.open = open
      LC.rich(ui.question, words(q.question, ctx))
      ui.answer.hidden = !open || q.pick.grid !== undefined
      ui.check.hidden = ui.show.hidden = !open
      ui.again.hidden = open
      if (open) {
        if (fresh || !was.open) hint()
      } else say(current.said, current.kind)
      // While it is open the line keeps its place, so nothing below it jumps on Check.
      ui.verdict.hidden = !open && !current.said
      return open
    },
    /** After drawing: hands the question the grid it picks from. */
    attach: (part) => {
      const id = current && current.q.pick.grid
      const next = id === undefined || id === null ? null : part(id)
      if (grid && grid !== next) {
        grid.clear()
        grid.stopPicking()
      }
      grid = next || null
      if (id !== undefined && id !== null && !next)
        throw new Error('The question picks from a grid called "' + id + '", which is not drawn')
      if (!grid) return
      if (current.open) grid.pick(hint)
      else grid.stopPicking()
    },
    restart: () => {
      done = new Set()
      clear()
      current = null
    },
    reveal: (def) => {
      done = new Set(def.ask || [])
    }
  }
})()
