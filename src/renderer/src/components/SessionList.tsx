import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type JSX } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { Session } from '../../../core/types'
import { GROUP_KEY, groupOf, type Group } from './sessionGroups'
import { cascadeStyle } from './cascade'
import { displayTitle } from '../../../core/lesson/lesson-name'
import { filterSessions, splitArchived, type SessionFilter } from './sessionFilter'
import { useLocale } from '../app/language'

/** The chat menu's width in px; it must fit inside the widened sidebar (212 px). */
const MENU_WIDTH = 190

function when(iso: string, group: Group | null, locale: string): string {
  const d = new Date(iso)
  if (group === 'Today') return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  if (group === 'This week') return d.toLocaleDateString(locale, { weekday: 'long' })
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })
}

interface Props {
  sessions: Session[]
  selectedId: string | null
  onSelect: (id: string) => void
  /** Archive (true) or unarchive (false) a chat; without it the rows have no menu. */
  onArchive?: (id: string, archived: boolean) => void
  /** Delete a chat and its history, after he confirmed in the menu. */
  onDelete?: (id: string) => void
  /** Each lesson's subject colour, for lessons tagged with a subject. */
  colours?: Record<string, string>
  /** The sidebar search and the Teach / Practice / All choice. */
  query?: string
  filter?: SessionFilter
}

export function SessionList(props: Props): JSX.Element {
  const { t } = useTranslation()
  /** The chat whose menu is open, and whether it is asking to confirm a delete. */
  const [menu, setMenu] = useState<{ id: string; confirm: boolean } | null>(null)

  if (props.sessions.length === 0) return <p className="empty-note">{t('app.sessions.empty')}</p>
  const shown = filterSessions(props.sessions, props.query ?? '', props.filter ?? 'all')
  if (shown.length === 0) return <p className="empty-note">{t('app.sessions.no_match')}</p>

  const { active, archived } = splitArchived(shown)
  const groups = new Map<Group, Session[]>()
  for (const s of active) {
    const g = groupOf(s.updatedAt)
    groups.set(g, [...(groups.get(g) ?? []), s])
  }

  // Rows are numbered in reading order, across the groups, for the cascade.
  const order = new Map(
    [...[...groups.values()].flat(), ...archived].map((s, i) => [s.id, i] as const)
  )
  const row = (s: Session, group: Group | null): JSX.Element => (
    <SessionRow
      key={s.id}
      place={order.get(s.id) ?? 0}
      session={s}
      group={group}
      selected={s.id === props.selectedId}
      colour={props.colours?.[s.id]}
      onSelect={props.onSelect}
      menu={menu?.id === s.id ? menu : null}
      onMenu={props.onArchive || props.onDelete ? (m) => setMenu(m) : undefined}
      onArchive={props.onArchive}
      onDelete={props.onDelete}
    />
  )

  return (
    <div className="session-groups">
      {[...groups].map(([group, sessions]) => (
        <section
          key={group}
          className="session-group"
          aria-label={t(`app.sessions.groups.${GROUP_KEY[group]}`)}
        >
          <h2 className="group-label">{t(`app.sessions.groups.${GROUP_KEY[group]}`)}</h2>
          <ul className="session-list cascade">{sessions.map((s) => row(s, group))}</ul>
        </section>
      ))}
      {archived.length > 0 && (
        <details className="session-archived" open={!!props.query?.trim() || undefined}>
          <summary className="group-label">
            {t('app.sessions.archived', { n: archived.length })}
          </summary>
          <ul className="session-list cascade">{archived.map((s) => row(s, null))}</ul>
        </details>
      )}
    </div>
  )
}

function SessionRow(props: {
  session: Session
  group: Group | null
  selected: boolean
  colour?: string
  onSelect: (id: string) => void
  menu: { id: string; confirm: boolean } | null
  onMenu?: (m: { id: string; confirm: boolean } | null) => void
  onArchive?: (id: string, archived: boolean) => void
  onDelete?: (id: string) => void
  /** Its place in the list, for the cascade. */
  place: number
}): JSX.Element {
  const { t } = useTranslation()
  const s = props.session
  const locale = useLocale()
  const name = displayTitle(s)
  const ref = useRef<HTMLLIElement>(null)
  const moreRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const { menu, onMenu } = props
  const open = menu !== null
  // The list scrolls, which would clip a menu inside it, so the menu is drawn straight into the
  // sidebar (a portal), placed under the ⋯ button. Staying inside the sidebar keeps it hovered,
  // so it doesn't fold away while he moves to the menu.
  const [place, setPlace] = useState<{ style: CSSProperties; host: Element } | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    const more = moreRef.current
    const r = more?.getBoundingClientRect()
    if (!more || !r) return
    setPlace({
      style: { top: r.bottom + 4, left: Math.max(8, r.right - MENU_WIDTH) },
      host: more.closest('.rail') ?? document.body
    })
  }, [open])

  // An open menu closes on Escape or a click anywhere outside its row.
  useEffect(() => {
    if (!open || !onMenu) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onMenu(null)
      }
    }
    const onDown = (e: MouseEvent): void => {
      const t = e.target as Node
      if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) onMenu(null)
    }
    window.addEventListener('keydown', onKey, true)
    document.addEventListener('mousedown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.removeEventListener('mousedown', onDown)
    }
  }, [open, onMenu])

  return (
    <li
      ref={ref}
      className="session-row"
      style={cascadeStyle(props.place)}
      data-menu={open || undefined}
    >
      <button
        className="session-item"
        aria-current={props.selected}
        title={s.title}
        onClick={() => props.onSelect(s.id)}
        onContextMenu={
          onMenu
            ? (e) => {
                e.preventDefault()
                onMenu({ id: s.id, confirm: false })
              }
            : undefined
        }
      >
        <span className="session-title">
          {props.colour && (
            <span className="session-dot" aria-hidden="true" style={{ background: props.colour }} />
          )}
          {name}
        </span>
        <span className="session-meta">
          {t('app.sessions.meta', {
            status:
              s.kind === 'practice'
                ? s.phase === 'done'
                  ? t('app.sessions.practice_done')
                  : t('app.sessions.practice')
                : t(`app.sessions.phases.${s.phase}`),
            when: when(s.updatedAt, props.group, locale)
          })}
        </span>
      </button>
      {onMenu && (
        <button
          ref={moreRef}
          className="session-more"
          aria-label={t('app.sessions.more', { name })}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => onMenu(open ? null : { id: s.id, confirm: false })}
        >
          ⋯
        </button>
      )}
      {open &&
        onMenu &&
        createPortal(
          <>
            {!menu.confirm && (
              <div
                ref={menuRef}
                style={place?.style}
                className="session-menu"
                role="menu"
                aria-label={t('app.sessions.actions', { name })}
              >
                {props.onArchive && (
                  <button
                    role="menuitem"
                    className="session-menu-item"
                    onClick={() => {
                      onMenu(null)
                      props.onArchive?.(s.id, !s.archivedAt)
                    }}
                  >
                    {s.archivedAt ? t('app.sessions.unarchive') : t('app.sessions.archive')}
                  </button>
                )}
                {props.onDelete && (
                  <button
                    role="menuitem"
                    className="session-menu-item session-menu-danger"
                    onClick={() => onMenu({ id: s.id, confirm: true })}
                  >
                    {t('app.sessions.delete_menu')}
                  </button>
                )}
              </div>
            )}
            {menu.confirm && (
              <div
                ref={menuRef}
                style={place?.style}
                className="session-menu session-confirm"
                role="alertdialog"
                aria-label={t('app.sessions.delete_title')}
              >
                <p>{t('app.sessions.delete_confirm')}</p>
                <div className="session-confirm-actions">
                  <button className="btn" onClick={() => onMenu(null)}>
                    {t('common.cancel')}
                  </button>
                  <button
                    className="btn btn-danger"
                    onClick={() => {
                      onMenu(null)
                      props.onDelete?.(s.id)
                    }}
                  >
                    {t('common.delete')}
                  </button>
                </div>
              </div>
            )}
          </>,
          place?.host ?? document.body
        )}
    </li>
  )
}
