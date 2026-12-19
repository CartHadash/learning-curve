import { useCallback, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { LibraryView } from '../../../shared/ipc'
import { statusLine } from './statusLine'
import { useLocale } from '../app/language'
import { ImportedFiles } from './ImportedFiles'

/** His library folders, how far the background reading has got, and any files it couldn't read. */
export function LibraryFolders(): JSX.Element {
  const { t } = useTranslation()
  const locale = useLocale()
  const [view, setView] = useState<LibraryView | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    void window.lc.invoke('library:get', undefined).then(setView)
  }, [])

  useEffect(() => {
    load()
    let timer: ReturnType<typeof setTimeout> | null = null
    const off = window.lc.on('turn:update', (u) => {
      if (u.kind !== 'library') return
      // Progress arrives often while reading; refresh at most twice a second.
      if (!timer)
        timer = setTimeout(() => {
          timer = null
          load()
        }, 500)
    })
    return () => {
      off()
      if (timer) clearTimeout(timer)
    }
  }, [load])

  function act(p: Promise<LibraryView>): void {
    setError(null)
    p.then(setView).catch((e: unknown) =>
      setError(
        String(e instanceof Error ? e.message : e).replace(
          /^Error invoking remote method '[^']+': (Error: )?/,
          ''
        )
      )
    )
  }

  if (!view) return <div className="loading muted">{t('library.folders.loading')}</div>
  const reading = ['indexing', 'scanning', 'reading-scans'].includes(view.status.state)

  return (
    <div className="library">
      <p className="library-intro">{t('library.folders.intro')}</p>

      <div className="library-status" data-state={view.status.state} role="status">
        {reading && <span className="pulse" aria-hidden="true" />}
        <span>{statusLine(view.status, t, locale)}</span>
        {view.status.state.startsWith('paused') && (
          <button
            className="btn btn-quiet"
            onClick={() => act(window.lc.invoke('library:read-now', undefined))}
          >
            {t('library.folders.read_now')}
          </button>
        )}
      </div>

      {view.folders.length > 0 && (
        <table className="library-table">
          <thead>
            <tr>
              <th scope="col">{t('library.folders.col_folder')}</th>
              <th scope="col">{t('library.folders.col_files')}</th>
              <th scope="col">{t('library.folders.col_pages')}</th>
              <th scope="col">{t('library.folders.col_unreadable')}</th>
              <th scope="col">
                <span className="visually-hidden">{t('library.folders.col_actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {view.folders.map((f) => (
              <tr key={f.path}>
                <th scope="row" title={f.path}>
                  {f.path.replace(/^\/Users\/[^/]+/, '~')}
                </th>
                <td>
                  {t('library.folders.indexed_of', {
                    indexed: f.indexed.toLocaleString(locale),
                    files: f.files.toLocaleString(locale)
                  })}
                </td>
                <td>{f.pages.toLocaleString(locale)}</td>
                <td>{f.errors || '–'}</td>
                <td className="folder-actions">
                  <button
                    className="btn btn-quiet"
                    onClick={() =>
                      act(window.lc.invoke('library:remove-folder', { folder: f.path }))
                    }
                  >
                    {t('library.folders.remove')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div>
        <button
          className="btn btn-primary"
          onClick={() => act(window.lc.invoke('library:add-folder', undefined))}
        >
          {t('library.folders.add')}
        </button>
      </div>
      {error && <div className="error-text">{error}</div>}

      {view.errors.length > 0 && (
        <section className="library-errors">
          <h2>{t('library.folders.unreadable_title')}</h2>
          <table className="library-table">
            <tbody>
              {view.errors.map((e) => (
                <tr key={e.path}>
                  <th scope="row" title={e.path}>
                    {e.name}
                  </th>
                  <td>{e.error}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <ImportedFiles />
    </div>
  )
}
