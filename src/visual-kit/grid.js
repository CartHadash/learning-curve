/*
 * ui.grid: cells with index numbers, for lists, arrays and tables. When a question picks from it,
 * cells are picked by pressing, dragging across them, or with the arrow keys and Space.
 */
;(() => {
  'use strict'
  const LC = window.LC
  const KINDS = ['on', 'second', 'faint']

  LC.parts.grid = (host) => {
    host.classList.add('lc-grid')
    const caption = LC.el('p', 'lc-caption')
    caption.id = LC.id()
    const table = LC.el('table')
    host.append(caption, table)
    let data = { values: [[]] }
    let cells = []
    let shape = ''
    // While picking: what he has picked, which of those are marked wrong, and who to tell.
    let picking = false
    let picked = new Set()
    let wrong = new Set()
    let changed = () => {}
    let drag = null
    let focus = [0, 0]

    const at = (r, c) => r + ',' + c
    const build = () => {
      const { values } = data
      const width = Math.max(0, ...values.map((row) => row.length))
      const cols = data.cols || Array.from({ length: width }, (_, i) => i)
      const rows = data.rows || values.map((_, i) => i)
      const now = JSON.stringify([values.map((r) => r.length), cols, rows])
      if (now === shape) return
      shape = now
      table.replaceChildren()
      if (cols.length) {
        const tr = LC.el('tr')
        if (rows.length) tr.append(LC.el('th', 'lc-corner'))
        for (const c of cols) tr.append(head(c, 'col'))
        const thead = LC.el('thead')
        thead.append(tr)
        table.append(thead)
      }
      const tbody = LC.el('tbody')
      cells = values.map((row, r) => {
        const tr = LC.el('tr')
        if (rows.length) tr.append(head(rows[r] === undefined ? '' : rows[r], 'row'))
        const line = row.map((_, c) => {
          const td = LC.el('td')
          td.dataset.r = r
          td.dataset.c = c
          tr.append(td)
          return td
        })
        tbody.append(tr)
        return line
      })
      table.append(tbody)
    }
    const head = (text, scope) => {
      const th = LC.el('th')
      th.scope = scope
      LC.rich(th, text)
      return th
    }

    const paint = () => {
      const marks = {}
      for (const k of KINDS) {
        // The answer stays hidden while he is being asked for it.
        const list = picking && k !== 'faint' ? [] : data[k] || []
        marks[k] = new Set(list.map(([r, c]) => at(r, c)))
      }
      cells.forEach((line, r) =>
        line.forEach((td, c) => {
          const k = at(r, c)
          const text = String(data.values[r][c])
          if (td.textContent !== text) td.textContent = text
          td.className = [
            ...KINDS.filter((kind) => marks[kind].has(k)).map((kind) => 'lc-' + kind),
            picking && picked.has(k) ? 'lc-picked' : '',
            wrong.has(k) ? 'lc-wrong' : ''
          ]
            .filter(Boolean)
            .join(' ')
          if (picking) {
            td.setAttribute('role', 'gridcell')
            td.setAttribute('aria-selected', String(picked.has(k)))
            td.tabIndex = focus[0] === r && focus[1] === c ? 0 : -1
          } else {
            td.removeAttribute('role')
            td.removeAttribute('aria-selected')
            td.removeAttribute('tabindex')
          }
        })
      )
      table.classList.toggle('lc-picking', picking)
      if (picking) table.setAttribute('role', 'grid')
      else table.removeAttribute('role')
      if (picking) table.setAttribute('aria-multiselectable', 'true')
      else table.removeAttribute('aria-multiselectable')
    }

    const tell = () => {
      wrong = new Set()
      paint()
      changed()
    }
    const cellOf = (e) => {
      const td = e.target.closest ? e.target.closest('td[data-r]') : null
      return td ? [Number(td.dataset.r), Number(td.dataset.c)] : null
    }
    /** Every cell in the rectangle between two corners. */
    const between = ([r1, c1], [r2, c2]) => {
      const out = []
      for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++)
        for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++)
          if (cells[r] && cells[r][c]) out.push(at(r, c))
      return out
    }
    const stretch = (to) => {
      picked = new Set(drag.before)
      for (const k of between(drag.from, to)) drag.drop ? picked.delete(k) : picked.add(k)
      tell()
    }
    const endDrag = () => (drag = null)

    // Press and drag, not click: a press and a release on different cells gives no click at all.
    table.addEventListener('pointerdown', (e) => {
      const here = cellOf(e)
      if (!picking || !here || e.button > 0) return
      // Stops the browser selecting text, which would also stop it focusing the cell.
      e.preventDefault()
      if (e.target.hasPointerCapture && e.target.hasPointerCapture(e.pointerId))
        e.target.releasePointerCapture(e.pointerId)
      drag = { from: here, before: picked, drop: picked.has(at(...here)) }
      focus = here
      stretch(here)
      cells[here[0]][here[1]].focus({ preventScroll: true })
    })
    table.addEventListener('pointerover', (e) => {
      if (!drag) return
      // The button was let go somewhere we couldn't see, such as outside the window.
      if (e.buttons === 0) return endDrag()
      const here = cellOf(e)
      if (here) stretch(here)
    })
    for (const end of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(end, endDrag)

    table.addEventListener('keydown', (e) => {
      const here = cellOf(e)
      if (!picking || !here) return
      const step = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1]
      }[e.key]
      if (step) {
        const to = [here[0] + step[0], here[1] + step[1]]
        if (cells[to[0]] && cells[to[0]][to[1]]) {
          focus = to
          paint()
          cells[to[0]][to[1]].focus()
        }
      } else if (e.key === ' ' || e.key === 'Enter') {
        const k = at(...here)
        picked = new Set(picked)
        if (!picked.delete(k)) picked.add(k)
        tell()
      } else return
      e.preventDefault()
    })

    return {
      update: (d) => {
        if (!Array.isArray(d.values) || !d.values.every(Array.isArray))
          throw new Error('ui.grid needs values as a list of rows')
        data = d
        build()
        caption.hidden = !d.caption
        LC.rich(caption, d.caption)
        if (d.caption) table.setAttribute('aria-labelledby', caption.id)
        else table.removeAttribute('aria-labelledby')
        if (!cells[focus[0]] || !cells[focus[0]][focus[1]]) focus = [0, 0]
        paint()
      },
      /** Lets him pick cells; `onChange` hears about every change. */
      pick: (onChange) => {
        changed = onChange
        if (picking) return
        picking = true
        picked = new Set()
        wrong = new Set()
        paint()
      },
      stopPicking: () => {
        if (!picking) return
        picking = false
        drag = null
        paint()
      },
      clear: () => {
        picked = new Set()
        wrong = new Set()
        paint()
      },
      picked: () => [...picked].map((k) => k.split(',').map(Number)),
      markWrong: (list) => {
        wrong = new Set(list.map(([r, c]) => at(r, c)))
        paint()
      }
    }
  }
})()
