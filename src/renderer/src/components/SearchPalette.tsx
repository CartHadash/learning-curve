import { useEffect, useId, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { SearchResults } from '../../../shared/ipc'

type Hit =
  | { kind: 'lesson'; id: string; title: string; detail: string | null }
  | { kind: 'idea'; id: number; title: string; detail: null }
  | { kind: 'file'; id: number; title: string; detail: string }

/** The result groups in order; their headings are `app.search.groups.<kind>`. */
const GROUPS: ReadonlyArray<Hit['kind']> = ['lesson', 'idea', 'file']

function flatten(r: SearchResults): Hit[] {
  return [
    ...r.lessons.map((l): Hit => ({ kind: 'lesson', id: l.id, title: l.title, detail: l.snippet })),
    ...r.ideas.map((i): Hit => ({ kind: 'idea', id: i.id, title: i.text, detail: null })),
    ...r.files.map((f): Hit => ({ kind: 'file', id: f.id, title: f.name, detail: f.path }))
  ]
}

/**
 * ⌘K (study tools design §2): one box that searches lessons, graph ideas and Library files as he
 * types. Arrow keys move through the hits, Enter opens one, Esc closes.
 */
export function SearchPalette(props: {
  onClose: () => void
  onLesson: (id: string) => void
  onIdea: (id: number) => void
  onFile: (id: number) => void
}): JSX.Element {
  const { t } = useTranslation()
  const ids = useId()
  const box = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Hit[]>([])
  // An emptied box shows nothing, whatever the last search found.
  const hits = query.trim() ? found : []
  const [active, setActive] = useState(0)

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    box.current?.focus()
    return () => previous?.focus()
  }, [])

  // Search shortly after he stops typing; a later answer never overwrites a newer one.
  useEffect(() => {
    const q = query.trim()
    if (!q) return
    let stale = false
    const timer = setTimeout(() => {
      void window.lc.invoke('search:all', { query: q }).then((r) => {
        if (stale) return
        setFound(flatten(r))
        setActive(0)
      })
    }, 120)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [query])

  function open(h: Hit | undefined): void {
    if (!h) return
    if (h.kind === 'lesson') props.onLesson(h.id)
    else if (h.kind === 'idea') props.onIdea(h.id)
    else props.onFile(h.id)
    props.onClose()
  }

  function onKey(e: React.KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault()
      props.onClose()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!hits.length) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((a) => (a + step + hits.length) % hits.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      open(hits[active])
    }
  }

  const optionId = (i: number): string => `${ids}-hit-${i}`
  return (
    <div className="sheet-backdrop palette-backdrop" onClick={props.onClose}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label={t('app.search.dialog')}
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={box}
          className="palette-input"
          role="combobox"
          aria-label={t('app.search.input')}
          aria-expanded={hits.length > 0}
          aria-controls={`${ids}-list`}
          aria-activedescendant={hits.length ? optionId(active) : undefined}
          placeholder={t('app.search.input')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKey}
        />
        <div
          id={`${ids}-list`}
          role="listbox"
          className="palette-list"
          aria-label={t('app.search.results')}
        >
          {GROUPS.map((kind) => {
            const group = hits.map((h, i) => ({ h, i })).filter(({ h }) => h.kind === kind)
            if (!group.length) return null
            const label = t(`app.search.groups.${kind}`)
            return (
              <div key={kind} role="group" aria-label={label}>
                <div className="palette-group">{label}</div>
                {group.map(({ h, i }) => (
                  <div
                    key={`${h.kind}-${h.id}`}
                    id={optionId(i)}
                    role="option"
                    aria-selected={i === active}
                    className="palette-hit"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => open(h)}
                  >
                    <span className="palette-title">{h.title}</span>
                    {h.detail && <span className="palette-detail">{h.detail}</span>}
                  </div>
                ))}
              </div>
            )
          })}
          {query.trim() && !hits.length && (
            <div className="palette-empty muted">{t('app.search.empty')}</div>
          )}
        </div>
      </div>
    </div>
  )
}
