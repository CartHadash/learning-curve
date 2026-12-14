import { useCallback, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { PapersOverview } from '../../../shared/ipc'
import { NewPaperForm } from './NewPaperForm'
import { AddPastPaper } from './AddPastPaper'
import { SchoolPaperForm } from './SchoolPaperForm'
import { SitPastForm } from './SitPastForm'
import { FileJobRow, type FileJobItem } from './FileJobRow'
import { fullName } from '../subjects/errors'
import './papers.css'

const clean = (e: unknown): string =>
  String(e instanceof Error ? e.message : e).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

/**
 * His papers (written for him), then two folds that stay shut until asked for: the example
 * papers new ones take their style from, and school papers with the tracker.
 */
export function PapersScreen({
  onOpenPaper,
  practise,
  importPath
}: {
  onOpenPaper: (id: string) => void
  /** Opened from a gap on a subject's page: a timed paper on that topic. */
  practise?: { subject: string; topic: string; name: string }
  /** Opened from the inbox: import this PDF as a past paper. */
  importPath?: string
}): JSX.Element {
  const { t } = useTranslation()
  const [view, setView] = useState<PapersOverview | null>(null)
  const [mode, setMode] = useState<'list' | 'new' | 'school'>(practise ? 'new' : 'list')
  /** Files he added, as the pipeline prepares them. */
  const [jobs, setJobs] = useState<FileJobItem[]>([])
  const [subjects, setSubjects] = useState<Array<{ id: string; name: string }>>([])
  const [sitting, setSitting] = useState<number | null>(null)
  /** The example papers' fold: shut until he opens it, or he came here to add one. */
  const [examples, setExamples] = useState(!!importPath)
  const [error, setError] = useState<string | null>(null)
  /** The example paper whose Remove is waiting for a yes. */
  const [removing, setRemoving] = useState<number | null>(null)

  const load = useCallback(() => {
    void window.lc.invoke('papers:list', undefined).then(setView)
  }, [])
  const loadJobs = useCallback(() => {
    void window.lc.invoke('pipeline:list', undefined).then(setJobs, () => undefined)
  }, [])
  useEffect(() => {
    load()
    loadJobs()
    void window.lc.invoke('subjects:list', undefined).then(
      (s) =>
        setSubjects(
          (Array.isArray(s) ? s : [])
            .filter((x) => !x.track)
            .map((x) => ({ id: x.id, name: fullName(x) }))
        ),
      () => undefined
    )
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'paper') load()
      if (u.kind === 'file-job') {
        loadJobs()
        if ((u.data as { stage?: string } | null)?.stage === 'done') load()
      }
    })
  }, [load, loadJobs])
  const act = (channel: 'papers:retry-past' | 'papers:remove-past', id: number): void =>
    void window.lc.invoke(channel, { id }).then(load, (e: unknown) => setError(clean(e)))

  const waiting = view?.papers.filter((p) => p.waiting) ?? []

  if (!view) return <div className="loading muted">{t('papers.screen.loading')}</div>

  return (
    <div className="papers-screen">
      <header className="papers-head">
        <h1>{t('papers.screen.title')}</h1>
        {mode === 'list' && (
          <button className="btn btn-primary" onClick={() => setMode('new')}>
            {t('papers.screen.new_paper')}
          </button>
        )}
      </header>
      {error && <p className="error-text">{error}</p>}

      {mode === 'school' && (
        <SchoolPaperForm onCancel={() => setMode('list')} onDone={() => setMode('list')} />
      )}

      {mode === 'new' && (
        <NewPaperForm
          subjects={view.subjects}
          initial={
            practise
              ? { subjectId: practise.subject, subjectName: practise.name, topics: practise.topic }
              : undefined
          }
          onCancel={() => setMode('list')}
          onCreate={(req) =>
            void window.lc.invoke('papers:create', req).then(
              (p) => {
                setMode('list')
                onOpenPaper(p.id)
              },
              (e: unknown) => setError(clean(e))
            )
          }
        />
      )}

      {mode === 'list' && waiting.length > 0 && (
        <div className="papers-waiting">
          {waiting.map((p) => (
            <button
              key={p.id}
              className="home-line home-continue"
              onClick={() => onOpenPaper(p.id)}
            >
              <span className="home-key">{t('papers.screen.to_approve')}</span>
              <span className="home-what">{p.title}</span>
            </button>
          ))}
        </div>
      )}

      {mode === 'list' && (
        <section className="papers-list" aria-label={t('papers.screen.title')}>
          {view.papers.length === 0 && <p className="muted">{t('papers.screen.empty')}</p>}
          {view.papers.map((p) => (
            <button key={p.id} className="paper-row" onClick={() => onOpenPaper(p.id)}>
              <span className="paper-row-title">{p.title}</span>
              <span className="paper-row-from">
                {p.subject}, {p.paper}
              </span>
              <span className="paper-row-state">
                {p.status === 'writing'
                  ? t('papers.screen.status_writing')
                  : p.status === 'failed'
                    ? t('papers.screen.status_failed')
                    : p.latest
                      ? t('papers.screen.score', {
                          awarded: p.latest.awarded,
                          marks: p.latest.marks
                        })
                      : ''}
              </span>
            </button>
          ))}
        </section>
      )}

      {/* A form is the one thing on the page while it is open. */}
      {mode === 'list' && (
        <details
          className="fold"
          open={examples}
          onToggle={(e) => setExamples(e.currentTarget.open)}
        >
          <summary>
            <span className="fold-name">{t('papers.screen.past_title')}</span>
            {view.pastPapers.length > 0 && <span className="fold-n">{view.pastPapers.length}</span>}
          </summary>
          <div className="fold-body">
            <div className="papers-fold-top">
              <p className="muted">{t('papers.screen.examples_note')}</p>
              <AddPastPaper initialPaperPath={importPath} onAdded={loadJobs} />
            </div>
            {sitting !== null && view.pastPapers.some((p) => p.id === sitting) && (
              <SitPastForm
                pastPaper={view.pastPapers.find((p) => p.id === sitting)!}
                onCancel={() => setSitting(null)}
                onOpen={(id) => {
                  setSitting(null)
                  onOpenPaper(id)
                }}
              />
            )}
            {view.pastPapers.length > 0 && (
              <table className="chains-table">
                <thead>
                  <tr>
                    <th scope="col">{t('papers.fields.subject')}</th>
                    <th scope="col">{t('papers.fields.paper')}</th>
                    <th scope="col">{t('papers.fields.session')}</th>
                    <th scope="col">{t('papers.screen.col_done')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {view.pastPapers.map((p) => (
                    <tr key={p.id} title={p.name}>
                      <td>{p.subject}</td>
                      <td>{p.paper}</td>
                      <td>{p.session}</td>
                      <td>
                        {p.status === 'pending' && p.progress ? (
                          <div className="past-progress">
                            {t('papers.screen.reading_part', p.progress)}
                            <progress value={p.progress.part - 1} max={p.progress.of} />
                          </div>
                        ) : p.status === 'pending' ? (
                          t('papers.screen.waiting')
                        ) : p.status === 'failed' ? (
                          (p.error ?? t('papers.screen.read_failed'))
                        ) : (
                          `${t('papers.screen.done_of', { done: p.done, total: p.questions })}${p.toCheck ? ` · ${t('papers.screen.to_check', { n: p.toCheck })}` : ''}`
                        )}
                      </td>
                      <td className="past-actions">
                        {p.status === 'done' && p.questions > 0 && (
                          <button className="btn btn-quiet" onClick={() => setSitting(p.id)}>
                            {t('papers.screen.sit')}
                          </button>
                        )}
                        {p.status === 'failed' && removing !== p.id && (
                          <>
                            <button
                              className="btn btn-quiet"
                              onClick={() => act('papers:retry-past', p.id)}
                            >
                              {t('papers.screen.read_again')}
                            </button>
                            <button className="btn btn-quiet" onClick={() => setRemoving(p.id)}>
                              {t('papers.screen.remove')}
                            </button>
                          </>
                        )}
                        {removing === p.id && (
                          <>
                            <span className="muted">{t('papers.screen.remove_sure')}</span>
                            <button className="btn btn-quiet" onClick={() => setRemoving(null)}>
                              {t('papers.screen.keep')}
                            </button>
                            <button
                              className="btn btn-quiet danger"
                              onClick={() => {
                                setRemoving(null)
                                act('papers:remove-past', p.id)
                              }}
                            >
                              {t('papers.screen.remove')}
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {jobs.length > 0 && (
              <ul className="file-jobs">
                {jobs.map((j) => (
                  <FileJobRow key={j.fileId} job={j} subjects={subjects} />
                ))}
              </ul>
            )}
          </div>
        </details>
      )}

      {mode === 'list' && (
        <details className="fold" open={view.trackerError ? true : undefined}>
          <summary>
            <span className="fold-name">{t('papers.screen.more_title')}</span>
          </summary>
          <div className="fold-body">
            <div className="papers-fold-actions">
              {mode === 'list' && (
                <button className="btn" onClick={() => setMode('school')}>
                  {t('papers.screen.add_school')}
                </button>
              )}
              {view.pastPapers.length > 0 && (
                <button
                  className="btn"
                  onClick={() =>
                    void window.lc
                      .invoke('papers:open-tracker', undefined)
                      .catch((e: unknown) => setError(clean(e)))
                  }
                >
                  {t('papers.screen.open_tracker')}
                </button>
              )}
            </div>
            <p className="muted tracker-line">
              {view.trackerFolder
                ? t('papers.screen.tracker_in', { folder: view.trackerFolder })
                : t('papers.screen.tracker_default')}{' '}
              <button
                className="link-button"
                onClick={() =>
                  void window.lc
                    .invoke('papers:tracker-folder', { pick: true })
                    .then(load, (e: unknown) => setError(clean(e)))
                }
              >
                {t('papers.screen.choose_folder')}
              </button>
            </p>
            {view.trackerError && <p className="graph-failed">{view.trackerError}</p>}
          </div>
        </details>
      )}
    </div>
  )
}
