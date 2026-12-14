import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { IdeaListItem } from '../../../shared/ipc'
import { MarkdownMath } from '../lesson/MarkdownMath'

export const MAX_TARGETS = 12

/** Choosing ideas from his graph to practise: search, tick up to twelve, Done. */
export function GraphPicker({
  selected,
  onChange,
  onClose
}: {
  selected: number[]
  onChange: (ids: number[], texts: Record<number, string>) => void
  onClose: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<IdeaListItem[] | null>(null)
  const [texts, setTexts] = useState<Record<number, string>>({})
  const [total, setTotal] = useState(0)

  const remember = (list: IdeaListItem[]): void =>
    setTexts((now) => ({ ...now, ...Object.fromEntries(list.map((i) => [i.id, i.text])) }))

  useEffect(() => {
    let live = true
    const q = query.trim()
    void window.lc.invoke('graph:list', q ? { offset: 0, query: q } : { offset: 0 }).then((r) => {
      if (!live || !r) return
      setItems(r.items)
      setTotal(r.total)
      remember(r.items)
    })
    return () => {
      live = false
    }
  }, [query])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const full = selected.length >= MAX_TARGETS
  const shown = items?.length ?? 0
  const more = (): void => {
    const q = query.trim()
    void window.lc
      .invoke('graph:list', q ? { offset: shown, query: q } : { offset: shown })
      .then((r) => {
        if (!r) return
        setItems((now) => [...(now ?? []), ...r.items])
        setTotal(r.total)
        remember(r.items)
      })
  }
  const toggle = (id: number): void => {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]
    onChange(next, texts)
  }

  return (
    <div className="sheet-backdrop" role="presentation">
      <div
        className="graph-picker"
        role="dialog"
        aria-modal="true"
        aria-label={t('papers.picker.dialog')}
      >
        <header className="graph-picker-head">
          <h2>{t('papers.picker.title')}</h2>
          <span className="muted">
            {t('papers.picker.count', { n: selected.length, max: MAX_TARGETS })}
          </span>
        </header>
        <input
          type="search"
          className="graph-search"
          aria-label={t('papers.picker.search')}
          placeholder={t('papers.picker.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ul className="graph-picker-list">
          {items?.length === 0 && (
            <li className="muted">
              {query.trim() ? t('papers.picker.no_match') : t('papers.picker.empty')}
            </li>
          )}
          {items?.map((i) => {
            const on = selected.includes(i.id)
            return (
              <li key={i.id}>
                <label className="graph-picker-item">
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={!on && full}
                    aria-label={i.text}
                    onChange={() => toggle(i.id)}
                  />
                  <MarkdownMath markdown={i.text} inline />
                </label>
              </li>
            )
          })}
        </ul>
        {total > shown && (
          <button className="btn btn-quiet graph-picker-more" onClick={more}>
            {t('papers.picker.more', { n: total - shown })}
          </button>
        )}
        <div className="idea-actions graph-picker-actions">
          <button className="btn btn-primary" onClick={onClose}>
            {t('papers.picker.done')}
          </button>
        </div>
      </div>
    </div>
  )
}
