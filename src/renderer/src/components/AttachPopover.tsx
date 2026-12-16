import { useEffect, useRef, useState, type JSX, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from '../../../shared/i18n'
import type { InboxItem } from '../../../core/inbox/types'
import { Popover } from './menu/Popover'
import type { Side } from './menu/placement'

const RECENT_DAYS = 14
const SHOWN = 6

const fileName = (p: string): string => p.split('/').pop() ?? p
const ago = (ms: number, t: TFunction): string => {
  const days = Math.floor((Date.now() - ms) / 86_400_000)
  return days <= 0
    ? t('app.attach.today')
    : days === 1
      ? t('app.attach.yesterday')
      : t('app.attach.days_ago', { count: days })
}

/**
 * The paperclip's menu on home (final-version design §5.4): his newest Inbox PDFs and photos first
 * (from Telegram, the last two weeks), which become the lesson's files (a photo's text is read on
 * this Mac), then "Choose a file from your Mac…". In a lesson the end offers two: Photos (images
 * for the open check, or else for his next message) and Files.
 */
export function AttachPopover(props: {
  /** The paperclip the menu grows out of. */
  anchor: RefObject<HTMLElement | null>
  open: boolean
  prefer: Side
  onPickFiles: (paths: string[]) => void
  onClose: () => void
  /**
   * In a lesson: photos answer the open check (null while none is open). Left out on home, where
   * inbox photos become lesson files like PDFs.
   */
  photos?: { onPick: (uploads: string[]) => void } | null
}): JSX.Element {
  const { t } = useTranslation()
  const [items, setItems] = useState<InboxItem[]>([])
  const [photoItems, setPhotoItems] = useState<InboxItem[]>([])
  const inLesson = props.photos !== undefined
  const ref = useRef<HTMLDivElement>(null)
  const moved = useRef(false)
  const { onClose, open } = props

  useEffect(() => {
    if (!open) return
    let live = true
    void window.lc
      .invoke('inbox:list', undefined)
      .then((d) => {
        if (!live || !d) return
        const since = Date.now() - RECENT_DAYS * 86_400_000
        const recent = (kind: InboxItem['kind']): InboxItem[] =>
          d.items
            .filter((i) => i.kind === kind && i.status !== 'dismissed' && i.createdAt >= since)
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, SHOWN)
        // On home a photo item is a lesson file too, newest first among the PDFs.
        setItems(
          inLesson
            ? recent('pdf')
            : [...recent('pdf'), ...recent('photos')]
                .sort((a, b) => b.createdAt - a.createdAt)
                .slice(0, SHOWN)
        )
        setPhotoItems(recent('photos'))
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [open, inLesson])

  const menuItems = (): HTMLElement[] =>
    Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
  const focusFirst = (): void => {
    moved.current = false
    menuItems()[0]?.focus({ preventScroll: true })
  }

  // The recent files arrive after the menu is open and land above "Choose a file": if he has not
  // moved yet, focus follows to the new first item.
  useEffect(() => {
    if (!open || moved.current) return
    const inside = ref.current?.contains(document.activeElement)
    if (inside) menuItems()[0]?.focus({ preventScroll: true })
  }, [open, items, photoItems])

  const onKey = (e: React.KeyboardEvent): void => {
    const all = menuItems()
    const i = all.indexOf(document.activeElement as HTMLElement)
    let to: HTMLElement | undefined
    if (e.key === 'ArrowDown') to = all[Math.min(all.length - 1, i + 1)]
    else if (e.key === 'ArrowUp') to = all[Math.max(0, i - 1)]
    else if (e.key === 'Home') to = all[0]
    else if (e.key === 'End') to = all[all.length - 1]
    else if (e.key === 'Tab') {
      // The menu lives in a portal at the end of the document; hand focus back to the paperclip.
      onClose()
      props.anchor.current?.focus()
      return
    } else return
    e.preventDefault()
    moved.current = true
    to?.focus({ preventScroll: true })
  }

  const pickItem = (item: InboxItem): void =>
    void window.lc
      .invoke('inbox:use', { id: item.id })
      .then((i) => {
        const paths = (i ?? item).files.map((f) => f.path)
        props.onPickFiles(paths)
        onClose()
      })
      .catch(() => undefined)

  const photos = props.photos
  const pickPhotos = (item: InboxItem): void =>
    void window.lc
      .invoke('inbox:use', { id: item.id })
      .then((i) => {
        const uploads = (i ?? item).files.map((f) => f.upload).filter((u): u is string => !!u)
        photos?.onPick(uploads)
        onClose()
      })
      .catch(() => undefined)

  const hasAbove = items.length > 0 || (inLesson && (!photos || photoItems.length > 0))

  return (
    <Popover
      anchor={props.anchor}
      open={open}
      prefer={props.prefer}
      onClose={onClose}
      onPlaced={focusFirst}
      role="menu"
      label={t('app.attach.menu_label')}
      className="attach-menu"
    >
      <div className="attach-list" ref={ref} onKeyDown={onKey}>
        {inLesson && photos && photoItems.length > 0 && (
          <>
            <div className="attach-head">{t('app.attach.photos_head')}</div>
            {photoItems.map((i) => (
              <button
                key={i.id}
                className="attach-item"
                role="menuitem"
                onClick={() => pickPhotos(i)}
              >
                <span className="menu-option-name">
                  {t('app.attach.photos', { count: i.files.length })}
                  {i.note ? ` · ${i.note}` : ''}
                </span>
                <span className="menu-option-note">
                  {i.folder === 'telegram' ? 'Telegram' : t('app.attach.inbox')} ·{' '}
                  {ago(i.createdAt, t)}
                </span>
              </button>
            ))}
          </>
        )}
        {inLesson && !photos && <p className="attach-note">{t('app.attach.photos_note')}</p>}
        {items.length > 0 && (
          <>
            <div className="attach-head">{t('app.attach.recent_head')}</div>
            {items.map((i) => (
              <button
                key={i.id}
                className="attach-item"
                role="menuitem"
                onClick={() => pickItem(i)}
              >
                <span className="menu-option-name">
                  {i.kind === 'photos'
                    ? `${t('app.attach.photos', { count: i.files.length })}${i.note ? ` · ${i.note}` : ''}`
                    : fileName(i.files[0]?.path ?? 'PDF')}
                </span>
                <span className="menu-option-note">
                  {i.folder === 'telegram' ? 'Telegram' : t('app.attach.inbox')} ·{' '}
                  {ago(i.createdAt, t)}
                </span>
              </button>
            ))}
          </>
        )}
        {hasAbove && <div className="attach-divider" role="separator" />}
        {/* In a lesson, photos from the Mac answer the open question, like those from Inbox. */}
        {inLesson && photos && (
          <button
            className="attach-item attach-file"
            role="menuitem"
            onClick={() =>
              void window.lc
                .invoke('files:pick-photos', undefined)
                .then((picked) => {
                  if (picked?.length) photos.onPick(picked)
                  onClose()
                })
                .catch(() => undefined)
            }
          >
            <span className="menu-option-name">{t('app.attach.photos_button')}</span>
          </button>
        )}
        <button
          className="attach-item attach-file"
          role="menuitem"
          onClick={() =>
            void window.lc
              .invoke('files:pick-sources', undefined)
              .then((picked) => {
                if (picked?.length) props.onPickFiles(picked)
                onClose()
              })
              .catch(() => undefined)
          }
        >
          <span className="menu-option-name">
            {inLesson ? t('app.attach.files_button') : t('app.attach.choose_file')}
          </span>
        </button>
      </div>
    </Popover>
  )
}
