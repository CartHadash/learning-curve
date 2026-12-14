import { useId, useRef, useState, type JSX, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { HowItWorks } from './HowItWorks'
import { PrivacyPage } from './PrivacyPage'
import { GUIDE_PAGES, type GuidePage } from './pages'
import './guide.css'

/**
 * Settings › Guide: a row of page tabs over the chosen page. The tabs follow the ARIA tabs
 * pattern: only the selected tab is in the Tab order, and the arrow keys, Home and End move
 * between tabs (selecting as they go), so focus always stays on a tab.
 */
export function Guide(): JSX.Element {
  const { t } = useTranslation()
  const [page, setPage] = useState<GuidePage>('how')
  const tabs = useRef(new Map<GuidePage, HTMLButtonElement>())
  const base = useId()
  const tabId = (p: GuidePage): string => `${base}-tab-${p}`
  const panelId = (p: GuidePage): string => `${base}-panel-${p}`

  const go = (p: GuidePage): void => {
    setPage(p)
    tabs.current.get(p)?.focus()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>): void => {
    const n = GUIDE_PAGES.length
    const at = GUIDE_PAGES.indexOf(page)
    const moves: Partial<Record<string, number>> = {
      ArrowRight: (at + 1) % n,
      ArrowLeft: (at - 1 + n) % n,
      Home: 0,
      End: n - 1
    }
    const to = moves[e.key]
    if (to === undefined) return
    e.preventDefault()
    go(GUIDE_PAGES[to])
  }

  return (
    <div className="guide">
      <div className="guide-tabs" role="tablist" aria-label={t('guide.tabs_label')}>
        {GUIDE_PAGES.map((p) => (
          <button
            key={p}
            ref={(el) => {
              if (el) tabs.current.set(p, el)
              else tabs.current.delete(p)
            }}
            type="button"
            role="tab"
            id={tabId(p)}
            className="guide-tab"
            aria-selected={page === p}
            aria-controls={panelId(p)}
            tabIndex={page === p ? 0 : -1}
            onClick={() => setPage(p)}
            onKeyDown={onKeyDown}
          >
            {t(`guide.tabs.${p}`)}
          </button>
        ))}
      </div>
      {/* How it works holds no controls, so its panel takes the Tab stop after the tabs; the
          privacy page's Show in Finder button is its own stop. */}
      <div
        role="tabpanel"
        id={panelId(page)}
        className="guide-panel"
        aria-labelledby={tabId(page)}
        tabIndex={page === 'how' ? 0 : undefined}
      >
        {page === 'how' && <HowItWorks />}
        {page === 'privacy' && <PrivacyPage />}
      </div>
    </div>
  )
}
