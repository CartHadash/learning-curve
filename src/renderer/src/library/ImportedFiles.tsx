import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { Res } from '../../../shared/ipc'
import { localDate, shortDay } from '../../../core/common/dates'
import { useLocale } from '../app/language'
import { importStatus } from './import-status'

type Job = Res<'pipeline:list'>[number]

/** The files he added himself (PDFs, slides, photos): name, subject, date added and status. */
export function ImportedFiles(): JSX.Element | null {
  const { t } = useTranslation()
  const locale = useLocale()
  const [jobs, setJobs] = useState<Job[]>([])

  useEffect(() => {
    const load = (): void =>
      void window.lc.invoke('pipeline:list', undefined).then(
        (j) => setJobs(Array.isArray(j) ? j : []),
        () => undefined
      )
    load()
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'file-job') load()
    })
  }, [])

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
          </tr>
        </thead>
        <tbody>
          {jobs.map((j) => (
            <tr key={j.fileId}>
              <th scope="row">{j.name}</th>
              <td>{j.subjectName ?? t('library.imports.no_subject')}</td>
              <td>{shortDay(localDate(new Date(j.addedAt)), locale)}</td>
              <td>{statusText(importStatus(j))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
