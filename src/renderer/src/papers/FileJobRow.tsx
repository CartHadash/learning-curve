import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { Res } from '../../../shared/ipc'
import type { FileKind } from '../../../core/pipeline/types'

export type FileJobItem = Res<'pipeline:list'>[number]

const KINDS: FileKind[] = ['paper', 'bank', 'scheme', 'other']

/**
 * One file he added, as the pipeline prepares it: its name, what it is and its subject (both
 * his to change), and one line saying where it is.
 */
export function FileJobRow({
  job,
  subjects
}: {
  job: FileJobItem
  subjects: Array<{ id: string; name: string }>
}): JSX.Element {
  const { t } = useTranslation()
  const [showPages, setShowPages] = useState(false)
  const send = (
    channel: 'pipeline:set' | 'pipeline:approve' | 'pipeline:retry',
    extra: Record<string, unknown> = {}
  ): void => {
    void window.lc.invoke(channel, { fileId: job.fileId, ...extra } as never).catch(() => undefined)
  }

  // A stage stopped by an error (other than one waiting for his choice) can be tried again.
  const choice = job.error === 'no-subject' || job.error === 'no-paper'
  const stopped = job.stage === 'failed' || (!!job.error && !choice)

  // Notes, slides and photos are split into sections rather than questions.
  const other = job.kind === 'other'
  let line: JSX.Element | string
  if (stopped) line = job.error ?? t('papers.jobs.failed')
  else if (job.error === 'no-subject') line = t('papers.jobs.no_subject')
  else if (job.error === 'no-paper') line = t('papers.jobs.no_paper')
  else
    switch (job.stage) {
      case 'read':
        line = t('papers.jobs.reading')
        break
      case 'pictures':
        line = job.total
          ? t('papers.jobs.pictures', { done: job.done, total: job.total })
          : t('papers.jobs.pictures_start')
        break
      case 'kind':
        line = t('papers.jobs.kind')
        break
      case 'split':
        line = other
          ? t('papers.jobs.sections_split')
          : job.total
            ? t('papers.jobs.splitting', { done: job.done, total: job.total })
            : t('papers.jobs.splitting_start')
        break
      case 'label':
        line = other
          ? t('papers.jobs.sections_sorting', { count: job.sections || job.total })
          : t('papers.jobs.sorting', { count: job.questions || job.total })
        break
      case 'waiting':
        line = `${t(other ? 'papers.jobs.sections_found' : 'papers.jobs.found', {
          count: other ? job.sections : job.questions
        })} ${t('papers.jobs.ask', {
          count: job.estimate?.requests ?? 1
        })}`
        break
      default:
        line = other
          ? [
              t('papers.jobs.sections', { count: job.sections }),
              job.unlabelled
                ? t(
                    job.subjectId
                      ? 'papers.jobs.sections_unlabelled'
                      : 'papers.jobs.sections_no_subject',
                    { count: job.unlabelled }
                  )
                : '',
              job.labelledBy === 'apple' || job.labelledBy === 'paid'
                ? t(`papers.jobs.by_${job.labelledBy}`)
                : ''
            ]
              .filter(Boolean)
              .join(' ')
          : job.kind === 'scheme'
            ? t('papers.jobs.kept')
            : [
                `${t('papers.jobs.questions', { count: job.questions })}${
                  job.schemeFileId !== null ? t('papers.jobs.paired') : ''
                }.`,
                job.unlabelled ? t('papers.jobs.unlabelled', { count: job.unlabelled }) : '',
                job.labelledBy === 'apple' || job.labelledBy === 'paid'
                  ? t(`papers.jobs.by_${job.labelledBy}`)
                  : '',
                job.unsplitPages.length
                  ? t('papers.jobs.unsplit', { count: job.unsplitPages.length })
                  : ''
              ]
                .filter(Boolean)
                .join(' ')
    }

  return (
    <li className="file-job">
      <div className="file-job-top">
        <span className="file-job-name">{job.name}</span>
        <select
          aria-label={t('papers.jobs.kind_label')}
          value={job.kind}
          onChange={(e) => send('pipeline:set', { kind: e.target.value })}
        >
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`papers.jobs.kinds.${k}`)}
            </option>
          ))}
        </select>
        <select
          aria-label={t('papers.fields.subject')}
          value={job.subjectId ?? ''}
          onChange={(e) => send('pipeline:set', { subjectId: e.target.value })}
        >
          <option value="" disabled>
            {t('papers.jobs.choose_subject')}
          </option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      <div className="file-job-line">
        <span className={stopped ? 'error-text' : 'muted'}>{line}</span>
        {job.stage === 'waiting' && job.estimate && (
          <button className="btn btn-quiet" onClick={() => send('pipeline:approve')}>
            {t('papers.jobs.sort')}
          </button>
        )}
        {stopped && (
          <button className="btn btn-quiet" onClick={() => send('pipeline:retry')}>
            {t('papers.jobs.retry')}
          </button>
        )}
        {job.stage === 'done' && job.unsplitPages.length > 0 && (
          <button className="btn btn-quiet" onClick={() => setShowPages((v) => !v)}>
            {showPages ? t('papers.jobs.hide_pages') : t('papers.jobs.show_pages')}
          </button>
        )}
      </div>
      {showPages && (
        <p className="file-job-pages muted">
          {t('papers.jobs.pages_list', { list: job.unsplitPages.join(', ') })}
        </p>
      )}
    </li>
  )
}
