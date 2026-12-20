import { Fragment, useCallback, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { Res } from '../../../shared/ipc'
import { localDate, shortDay } from '../../../core/common/dates'
import { useLocale } from '../app/language'
import { importStatus } from './import-status'
import { Glyph } from '../components/icons'
import { clean } from '../subjects/errors'

type Job = Res<'pipeline:list'>[number]

/** The files he added himself (PDFs, slides, photos): name, subject, date added and status. */
export function ImportedFiles(): JSX.Element | null {
  const { t } = useTranslation()
  const locale = useLocale()
  const [jobs, setJobs] = useState<Job[]>([])
  // The file he is being asked about, and what went wrong when a removal was refused.
  const [asking, setAsking] = useState<number | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(
    (): void =>
      void window.lc.invoke('pipeline:list', undefined).then(
        (j) => setJobs(Array.isArray(j) ? j : []),
        () => undefined
      ),
    []
  )
  useEffect(() => {
    load()
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'file-job') load()
    })
  }, [load])

  const remove = (fileId: number): void => {
    setAsking(null)
    setError('')
    void window.lc.invoke('pipeline:remove', { fileId }).then(load, (e: unknown) => {
      setError(clean(e))
      load()
    })
  }

  const statusText = (s: ReturnType<typeof importStatus>): string => {
    switch (s) {
      case 'missing':
        return t('library.imports.status_missing')
      case 'failed':
        return t('library.imports.status_failed')
      case 'waiting':
        return t('library.imports.status_waiting')
      case 'ready':
        return t('library.imports.status_ready')
      default:
        return t('library.imports.status_working')
    }
  }

  if (jobs.length === 0) return null
  return (
    <section className="library-imports">
      <h2>{t('library.imports.title')}</h2>
      <p className="library-intro">{t('library.imports.intro')}</p>
      <table className="library-table">
        <thead>
          <tr>
            <th scope="col">{t('library.imports.col_name')}</th>
            <th scope="col">{t('library.imports.col_subject')}</th>
            <th scope="col">{t('library.imports.col_added')}</th>
            <th scope="col">{t('library.imports.col_status')}</th>
            <td className="visually-hidden">{t('library.imports.col_remove')}</td>
          </tr>
        </thead>
        <tbody>
          {jobs.map((j) => (
            <Fragment key={j.fileId}>
              <tr>
                <th scope="row">{j.name}</th>
                <td>{j.subjectName ?? t('library.imports.no_subject')}</td>
                <td>{shortDay(localDate(new Date(j.addedAt)), locale)}</td>
                <td>{statusText(importStatus(j))}</td>
                <td className="library-remove">
                  {/* A file still being read can't be taken out from under the reader. */}
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={t('library.imports.remove', { name: j.name })}
                    title={t('library.imports.remove', { name: j.name })}
                    disabled={importStatus(j) === 'working'}
                    onClick={() => setAsking(j.fileId)}
                  >
                    <Glyph name="close" size={14} />
                  </button>
                </td>
              </tr>
              {asking === j.fileId && (
                <tr className="library-remove-ask">
                  <td colSpan={5} role="alertdialog" aria-label={t('library.imports.remove_title')}>
                    <span>{t('library.imports.remove_sure', { name: j.name })}</span>{' '}
                    <button type="button" className="btn btn-quiet" onClick={() => setAsking(null)}>
                      {t('common.cancel')}
                    </button>{' '}
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => remove(j.fileId)}
                    >
                      {t('library.imports.remove_do')}
                    </button>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      {error && (
        <p className="library-intro" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
