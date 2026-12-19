import { useCallback, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { RecurringMistake, SubjectWithTopics } from '../../../shared/ipc'
import { RecurringList } from './RecurringList'
import { SubjectView } from './SubjectView'
import { clean, fullName } from './errors'
import './subjects.css'

/** His subjects: one row each, a way to add one, and each subject's own page. */
export function SubjectsScreen({
  onPractise
}: {
  onPractise?: (subjectId: string, topicName: string, subjectName: string) => void
} = {}): JSX.Element {
  const { t } = useTranslation()
  const [recurring, setRecurring] = useState<RecurringMistake[]>([])
  const [subjects, setSubjects] = useState<SubjectWithTopics[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState<{ name: string; level: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    void window.lc
      .invoke('subjects:list', undefined)
      .then(setSubjects, (e: unknown) => setError(clean(e)))
  }, [])
  useEffect(load, [load])
  // A new subject's topic list is drafted in the background: the list follows when it lands.
  useEffect(
    () =>
      window.lc.on?.('turn:update', (u) => {
        if (u.kind === 'today') load()
      }),
    [load]
  )
  useEffect(() => {
    void window.lc.invoke('marks:recurring', {}).then(
      (r) => setRecurring(r ?? []),
      () => undefined
    )
  }, [])
  if (!subjects)
    return <div className="loading muted">{error ?? t('library.subjects.loading')}</div>
  const current = subjects.find((s) => s.id === open)
  if (current)
    return (
      <SubjectView
        subject={current}
        onBack={() => setOpen(null)}
        onChanged={load}
        onPractise={onPractise}
      />
    )
  const topicName = (id: string): string =>
    subjects.flatMap((s) => s.topics).find((x) => x.id === id)?.name ?? id

  const add = (): void => {
    if (!adding?.name.trim() || busy) return
    setBusy(true)
    setError(null)
    void window.lc
      .invoke('subjects:add', { name: adding.name, level: adding.level || null })
      .then(
        () => {
          setAdding(null)
          load()
        },
        (e: unknown) => setError(clean(e))
      )
      .finally(() => setBusy(false))
  }

  return (
    <div className="subjects-screen">
      <header className="subjects-head">
        <h1>{t('library.subjects.title')}</h1>
        {!adding && (
          <button className="btn btn-primary" onClick={() => setAdding({ name: '', level: '' })}>
            {t('library.subjects.new_subject')}
          </button>
        )}
      </header>

      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}

      {adding && (
        <form
          className="subject-new"
          onSubmit={(e) => {
            e.preventDefault()
            add()
          }}
        >
          <label className="field subject-new-name">
            <span>{t('library.subjects.new_name')}</span>
            <input
              autoFocus
              maxLength={80}
              value={adding.name}
              onChange={(e) => setAdding({ ...adding, name: e.target.value })}
            />
          </label>
          <label className="field subject-new-level">
            <span>{t('library.subjects.new_level')}</span>
            <input
              maxLength={20}
              value={adding.level}
              onChange={(e) => setAdding({ ...adding, level: e.target.value })}
            />
          </label>
          <button className="btn btn-primary" disabled={!adding.name.trim() || busy}>
            {t('library.subjects.add_subject')}
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => setAdding(null)}>
            {t('common.cancel')}
          </button>
          <p className="muted small subject-new-note">{t('library.subjects.new_note')}</p>
        </form>
      )}

      {subjects.length === 0 && !adding && <p className="muted">{t('library.subjects.empty')}</p>}

      <section className="subject-rows">
        {subjects.map((s) => (
          <button
            key={s.id}
            className="subject-row"
            style={{ ['--subject-colour' as string]: s.colour }}
            onClick={() => setOpen(s.id)}
          >
            <span className="subject-name">{fullName(s)}</span>
            <span className="subject-row-n">
              {s.track
                ? t('library.subjects.learning_track')
                : s.draft
                  ? t('library.subjects.topics_count_draft', { count: s.topics.length })
                  : t('library.subjects.topics_count', { count: s.topics.length })}
            </span>
          </button>
        ))}
      </section>

      {recurring.length > 0 && <RecurringList recurring={recurring} topicName={topicName} />}
    </div>
  )
}
