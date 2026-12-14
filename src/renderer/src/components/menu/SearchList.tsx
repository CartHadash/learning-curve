import {
  forwardRef,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'

export interface ListItem {
  id: string
  label: string
  detail?: string
}

export interface SearchListHandle {
  /** Puts focus where typing and arrows work: the search box, or the list when it has none.
   *  Call it from Popover's onPlaced (the card is hidden, so unfocusable, before that). */
  focus: () => void
}

interface Props {
  /** Names the listbox. */
  label: string
  items: readonly ListItem[]
  /** Names the search box. */
  searchLabel: string
  emptyText: string
  /** The search box shows from this many items. */
  searchFrom?: number
  /** Always after the matches, never filtered. */
  last?: ListItem
  onPick: (id: string) => void
}

/** A filterable list for the inside of a Popover. Focus stays in the search box (or on the list
 *  when there is no box) and the active option is announced through aria-activedescendant. Esc,
 *  outside clicks and returning focus to the trigger are Popover's business. */
export const SearchList = forwardRef<SearchListHandle, Props>(function SearchList(
  { label, items, searchLabel, emptyText, searchFrom = 8, last, onPick },
  ref
) {
  const uid = useId()
  const listId = `${uid}-list`
  const box = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [activeId, setActiveId] = useState<string | null>(null)

  const searchable = items.length >= searchFrom
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const found = searchable && q ? items.filter((i) => i.label.toLowerCase().includes(q)) : items
    return last ? [...found, last] : [...found]
  }, [items, last, query, searchable])

  const active = rows.find((r) => r.id === activeId) ?? rows[0]
  const domId = (id: string): string => `${uid}-${id}`

  useImperativeHandle(ref, () => ({
    focus: () => (box.current ?? list.current)?.focus({ preventScroll: true })
  }))

  useLayoutEffect(() => {
    if (active) document.getElementById(domId(active.id))?.scrollIntoView?.({ block: 'nearest' })
    // domId depends only on uid
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id])

  const move = (to: ListItem | undefined): void => {
    if (to) setActiveId(to.id)
  }
  const onKey = (e: React.KeyboardEvent): void => {
    // A composition (IME) uses these keys itself.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    const i = active ? rows.indexOf(active) : -1
    if (e.key === 'ArrowDown') move(rows[Math.min(rows.length - 1, i + 1)])
    else if (e.key === 'ArrowUp') move(rows[Math.max(0, i - 1)])
    else if (e.key === 'Home') move(rows[0])
    else if (e.key === 'End') move(rows[rows.length - 1])
    else if (e.key === 'Enter') {
      if (active) onPick(active.id)
    } else return // Esc is Popover's; letters go to the search box
    e.preventDefault()
  }

  return (
    <div className="search-list">
      {searchable ? (
        <input
          ref={box}
          type="text"
          role="combobox"
          className="search-list-box"
          aria-label={searchLabel}
          placeholder={searchLabel}
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active ? domId(active.id) : undefined}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActiveId(null)
          }}
          onKeyDown={onKey}
        />
      ) : null}
      <div
        ref={list}
        id={listId}
        role="listbox"
        aria-label={label}
        aria-activedescendant={searchable || !active ? undefined : domId(active.id)}
        tabIndex={searchable ? undefined : -1}
        className="search-list-rows"
        onKeyDown={searchable ? undefined : onKey}
      >
        {rows.map((r) => (
          <div
            key={r.id}
            id={domId(r.id)}
            role="option"
            aria-selected={r.id === active?.id}
            className="search-list-row"
            data-active={r.id === active?.id ? '' : undefined}
            onMouseMove={() => activeId !== r.id && setActiveId(r.id)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(r.id)}
          >
            <span className="search-list-name">{r.label}</span>
            {r.detail ? <span className="search-list-detail">{r.detail}</span> : null}
          </div>
        ))}
      </div>
      {rows.length === 0 ? (
        <div role="status" className="search-list-empty">
          {emptyText}
        </div>
      ) : null}
    </div>
  )
})
