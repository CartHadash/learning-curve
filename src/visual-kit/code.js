/* ui.code: lines of code with the one that runs marked, its variables, and what it printed. */
;(() => {
  'use strict'
  const LC = window.LC

  LC.parts.code = (host) => {
    host.classList.add('lc-code')
    const lines = LC.el('ol', 'lc-lines')
    const side = LC.el('div', 'lc-memory')
    const varsTitle = LC.el('p', 'lc-label', LC.words.variables)
    const vars = LC.el('dl')
    const outTitle = LC.el('p', 'lc-label', LC.words.output)
    const out = LC.el('pre')
    side.append(varsTitle, vars, outTitle, out)
    host.append(lines, side)
    let source = ''

    return {
      update: (d) => {
        if (!Array.isArray(d.lines)) throw new Error('ui.code needs lines as a list')
        const now = d.lines.join('\n')
        if (now !== source || !lines.childElementCount) {
          source = now
          lines.replaceChildren(
            ...d.lines.map((text) => {
              const li = LC.el('li')
              li.append(LC.el('code', '', text))
              return li
            })
          )
        }
        ;[...lines.children].forEach((li, i) => {
          // Lines count from 1, the way an editor numbers them.
          if (i + 1 === d.current) li.setAttribute('aria-current', 'step')
          else li.removeAttribute('aria-current')
        })
        const changed = new Set(d.changed || [])
        vars.replaceChildren(
          ...(d.vars || []).map(([name, value]) => {
            const row = LC.el('div', changed.has(name) ? 'lc-changed' : '')
            row.append(LC.el('dt', '', String(name)), LC.el('dd', '', String(value)))
            return row
          })
        )
        out.textContent = (d.output || []).join('\n')
        // Given as an empty list, a part keeps its place; left out, it isn't there at all.
        varsTitle.hidden = vars.hidden = !d.vars
        outTitle.hidden = out.hidden = !d.output
        side.hidden = !d.vars && !d.output
      }
    }
  }
})()
