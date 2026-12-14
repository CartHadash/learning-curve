import { useContext, useEffect, useRef, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { FirstRunContext } from '../first-run/FirstRunContext'
import { OTHER_KEYS, SHORTCUTS, type ShortcutId } from './shortcuts'

/**
 * The `?` cheat sheet: every shortcut in a table (without ⌘2 or ⌘4 while the Deadlines or Papers
 * tab is off). Esc or the button closes it.
 */
export function ShortcutSheet({ onClose }: { onClose: () => void }): JSX.Element {
  const { t } = useTranslation()
  const { deadlines, papers } = useContext(FirstRunContext)
  // The shortcuts that open a tab that is off are left out.
  const off = new Set<ShortcutId>([
    ...(deadlines ? [] : ['tab-2' as const]),
    ...(papers ? [] : ['tab-4' as const])
  ])
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // Focus moves into the sheet, and back to where it was when the sheet closes.
    const previous = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [onClose])

  const rows = [
    ...SHORTCUTS.filter(({ id }) => !off.has(id)).map(({ display, label }) => ({
      display,
      label
    })),
    ...OTHER_KEYS
  ]
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="sheet-title" className="sheet-title">
          {t('app.shortcuts.title')}
        </h2>
        <table className="sheet-table">
          <tbody>
            {rows.map((r) => (
              <tr key={r.display}>
                <th scope="row">
                  <kbd>{r.display}</kbd>
                </th>
                <td>{t(`app.shortcuts.${r.label}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <button ref={closeRef} className="btn" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </div>
  )
}
