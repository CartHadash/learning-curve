import { useCallback, useContext, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  Boundary,
  RecurringMistake,
  Res,
  SubjectWithTopics,
  Topic,
  TopicProficiency,
  TopicRow
} from '../../../shared/ipc'
import { FirstRunContext } from '../first-run/FirstRunContext'
import { TopicCurve } from './TopicCurve'
import { RecurringList } from './RecurringList'
import { clean, fullName, listing } from './errors'

const NUMERIC = ['7', '6', '5', '4', '3', '2', '1']
const LETTERS = ['A', 'B', 'C', 'D', 'E']
const percent = (got: number, max: number): string => `${Math.round((got / max) * 100)}%`

/**
 * One subject (run 6): the topics he has studied, each with a small learning curve and a word for
 * how well it is known. Everything else waits behind folds: the whole topic list (rename, add,
 * remove), grade boundaries (only when switched on in Settings), marked papers and assessments.
 */
export function SubjectView({
  subject,
  onBack,
  onChanged,
  onPractise
}: {
  subject: SubjectWithTopics
  onBack: () => void
  onChanged: () => void
  onPractise?: (subjectId: string, topicName: string, subjectName: string) => void
}): JSX.Element {
  const { t } = useTranslation()
  const [deleting, setDeleting] = useState<number | null>(null)
  const [rows, setRows] = useState<Map<string, TopicRow>>(new Map())
  const [recurring, setRecurring] = useState<RecurringMistake[]>([])
  const [boundaries, setBoundaries] = useState<Boundary[]>([])
  const [known, setKnown] = useState<TopicProficiency[]>([])
  const [leaving, setLeaving] = useState(false)
  const showBoundaries = useContext(FirstRunContext).boundaries
  const [marks, setMarks] = useState<Res<'marks:subject'> | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [removing, setRemoving] = useState<Topic | null>(null)
  const [adding, setAdding] = useState<{ area: string; name: string } | null>(null)
  const [editing, setEditing] = useState<{ component: string; lower: string[] } | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [drafting, setDrafting] = useState(false)

  const load = useCallback(() => {
    void window.lc.invoke('boundaries:get', { subjectId: subject.id }).then(setBoundaries)
    void window.lc.invoke('marks:subject', { subjectId: subject.id }).then(setMarks)
    void window.lc.invoke('marks:topics', { subjectId: subject.id }).then(
      (r) => setRows(new Map((r ?? []).map((x) => [x.topicId, x]))),
      () => undefined
    )
    void window.lc.invoke('subjects:proficiency', { subjectId: subject.id }).then(
      (r) => setKnown(r ?? []),
      () => undefined
    )
    void window.lc.invoke('marks:recurring', { subjectId: subject.id }).then(
      (r) => setRecurring(r ?? []),
      () => undefined
    )
  }, [subject.id])
  useEffect(load, [load])

  const act = (p: Promise<unknown>, after?: () => void): void => {
    setMessage(null)
    void p.then(
      () => {
        after?.()
        onChanged()
      },
      (e: unknown) => setMessage(clean(e))
    )
  }

  const notes = new Map((marks?.notes ?? []).map((n) => [n.topicId, n]))
  const areas = [...new Map(subject.topics.map((x) => [x.area, x.areaName])).entries()]
  const studied = subject.topics.flatMap((topic) => {
    const p = known.find((k) => k.topicId === topic.id)
    return p ? [{ topic, p }] : []
  })
  const grades = subject.grading === 'letter' ? LETTERS : subject.grading === 'none' ? [] : NUMERIC

  const redraft = async (): Promise<void> => {
    setMessage(null)
    setDrafting(true)
    try {
      const r = await window.lc.invoke('subjects:redraft', { id: subject.id })
      if (r?.ok) onChanged()
      else setMessage(t('library.subject.redraft_failed'))
    } catch (e) {
      setMessage(clean(e))
    } finally {
      setDrafting(false)
    }
  }

  const remove = async (topic: Topic): Promise<void> => {
    setRemoving(null)
    try {
      const r = await window.lc.invoke('subjects:remove-topic', { id: topic.id })
      if (r.ok) onChanged()
      else
        setMessage(
          t('library.subject.cant_remove', { name: topic.name, list: listing(r.usedIn, t) })
        )
    } catch (e) {
      setMessage(clean(e))
    }
  }

  return (
    <div className="subjects-screen" style={{ ['--subject-colour' as string]: subject.colour }}>
      <header className="subject-head">
        <button className="btn btn-quiet btn-small" onClick={onBack}>
          {t('library.subject.back')}
        </button>
        <h1 className="subject-title">{fullName(subject)}</h1>
      </header>
      {message && (
        <p className="error-text" role="alert">
          {message}
        </p>
      )}

      {!subject.track && (
        <section className="topic-rows" aria-label={t('library.subject.studied')}>
          {studied.length === 0 && <p className="muted">{t('library.subject.studied_empty')}</p>}
          {studied.map(({ topic, p }) => (
            <div key={topic.id} className="topic-row" data-level={p.level}>
              <TopicCurve score={p.score} />
              <span className="topic-row-name">{topic.name}</span>
              <span className="topic-row-level">{t(`library.subject.level_${p.level}`)}</span>
              {rows.get(topic.id)?.gap && (
                <div className="topic-gap">
                  <span>{t('library.subject.gap')}</span>
                  {onPractise && (
                    <button
                      className="btn btn-small"
                      onClick={() => onPractise(subject.id, topic.name, fullName(subject))}
                    >
                      {t('library.subject.practise')}
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {recurring.length > 0 && (
        <RecurringList
          recurring={recurring}
          topicName={(id) => subject.topics.find((x) => x.id === id)?.name ?? id}
        />
      )}

      {!subject.track && (
        <details className="fold">
          <summary>
            <span className="fold-name">{t('library.subject.topics')}</span>
            <span className="fold-n">{subject.topics.length}</span>
          </summary>
          <div className="fold-body">
            {subject.draft && subject.topics.length > 0 && (
              <p className="muted small">{t('library.subject.draft_note')}</p>
            )}
            {subject.draft && subject.topics.length === 0 && (
              <>
                <p className="muted small">{t('library.subject.no_draft_note')}</p>
                <button
                  className="btn btn-small topic-redraft"
                  disabled={drafting}
                  onClick={() => void redraft()}
                >
                  {t(drafting ? 'library.subject.redrafting' : 'library.subject.redraft')}
                </button>
              </>
            )}
            {subject.topics.length > 0 && (
              <table className="chains-table topics-table">
                <thead>
                  <tr>
                    <th scope="col">{t('library.subject.col_code')}</th>
                    <th scope="col">{t('library.subject.col_topic')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {areas.map(([area, areaName]) => [
                    <tr key={`area-${area}`} className="area-row">
                      <th colSpan={3} scope="colgroup">
                        {areaName}
                      </th>
                    </tr>,
                    ...subject.topics
                      .filter((topic) => topic.area === area)
                      .map((topic) => (
                        <tr key={topic.id}>
                          <td className="topic-code muted">{topic.code}</td>
                          <td>
                            {renaming?.id === topic.id ? (
                              <input
                                aria-label={t('library.subject.new_name_for', { name: topic.name })}
                                value={renaming.name}
                                autoFocus
                                onChange={(e) =>
                                  setRenaming({ id: topic.id, name: e.target.value })
                                }
                              />
                            ) : (
                              <span>{topic.name}</span>
                            )}
                            {notes.get(topic.id)?.note && (
                              <p className="muted small topic-note">{notes.get(topic.id)!.note}</p>
                            )}
                          </td>
                          <td className="topic-actions">
                            {renaming?.id === topic.id ? (
                              <>
                                <button
                                  className="btn btn-small"
                                  onClick={() =>
                                    act(window.lc.invoke('subjects:rename-topic', renaming), () =>
                                      setRenaming(null)
                                    )
                                  }
                                >
                                  {t('common.save')}
                                </button>
                                <button
                                  className="btn btn-quiet btn-small"
                                  onClick={() => setRenaming(null)}
                                >
                                  {t('common.cancel')}
                                </button>
                              </>
                            ) : removing?.id === topic.id ? (
                              <>
                                <button
                                  className="btn btn-small"
                                  onClick={() => void remove(topic)}
                                >
                                  {t('library.subject.yes_remove')}
                                </button>
                                <button
                                  className="btn btn-quiet btn-small"
                                  onClick={() => setRemoving(null)}
                                >
                                  {t('library.subject.keep_it')}
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  className="btn btn-quiet btn-small"
                                  aria-label={t('library.subject.rename_name', {
                                    name: topic.name
                                  })}
                                  onClick={() => setRenaming({ id: topic.id, name: topic.name })}
                                >
                                  {t('library.subject.rename')}
                                </button>
                                <button
                                  className="btn btn-quiet btn-small"
                                  aria-label={t('library.subject.remove_name', {
                                    name: topic.name
                                  })}
                                  onClick={() => setRemoving(topic)}
                                >
                                  {t('library.subject.remove')}
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))
                  ])}
                </tbody>
              </table>
            )}
            {adding ? (
              <div className="topic-add">
                {areas.length > 0 && (
                  <label className="field">
                    <span>{t('library.subject.area')}</span>
                    <select
                      value={adding.area}
                      onChange={(e) => setAdding({ ...adding, area: e.target.value })}
                    >
                      {areas.map(([id, n]) => (
                        <option key={id} value={id}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="field">
                  <span>{t('library.subject.topic_name')}</span>
                  <input
                    value={adding.name}
                    onChange={(e) => setAdding({ ...adding, name: e.target.value })}
                  />
                </label>
                <button
                  className="btn btn-primary"
                  disabled={!adding.name.trim()}
                  onClick={() =>
                    act(
                      window.lc.invoke('subjects:add-topic', { subjectId: subject.id, ...adding }),
                      () => setAdding(null)
                    )
                  }
                >
                  {t('library.subject.add_topic')}
                </button>
                <button className="btn btn-quiet" onClick={() => setAdding(null)}>
                  {t('common.cancel')}
                </button>
              </div>
            ) : (
              <button
                className="btn btn-quiet"
                // A first topic opens an area named after the subject.
                onClick={() => setAdding({ area: areas[0]?.[0] ?? subject.name, name: '' })}
              >
                {t('library.subject.add_a_topic')}
              </button>
            )}
          </div>
        </details>
      )}

      {showBoundaries && !subject.track && grades.length > 0 && (
        <details className="fold">
          <summary>
            <span className="fold-name">{t('library.subject.boundaries')}</span>
          </summary>
          <div className="fold-body">
            {boundaries.length === 0 ? (
              <div className="boundaries-empty">
                <span className="muted">{t('library.subject.no_boundaries')}</span>
                <button
                  className="btn btn-small"
                  onClick={() => {
                    // A blank row to type into; nothing is stored until Save.
                    setBoundaries([
                      {
                        subjectId: subject.id,
                        component: 'overall',
                        max: 100,
                        lower: grades.map(() => 0),
                        source: 'edited',
                        timezone: 0
                      }
                    ])
                    setEditing({ component: 'overall', lower: grades.map(() => '') })
                  }}
                >
                  {t('library.subject.add_boundaries')}
                </button>
              </div>
            ) : (
              <>
                <p className="muted small">
                  {boundaries[0].source !== 'edited'
                    ? t('library.subject.boundaries_note_source', { source: boundaries[0].source })
                    : t('library.subject.boundaries_note')}
                </p>
                <table className="chains-table boundaries-table">
                  <thead>
                    <tr>
                      <th scope="col">{t('library.subject.col_component')}</th>
                      {grades.map((g) => (
                        <th key={g} scope="col">
                          {g}
                        </th>
                      ))}
                      <th scope="col">{t('library.subject.col_out_of')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {boundaries.map((b) => {
                      const shown = [...b.lower].reverse()
                      const edit = editing?.component === b.component ? editing : null
                      return (
                        <tr key={b.component}>
                          <th scope="row" className="component">
                            {b.component}
                            {b.source === 'edited' && (
                              <span className="muted small"> {t('library.subject.yours')}</span>
                            )}
                          </th>
                          {shown.map((v, i) => (
                            <td key={grades[i]}>
                              {edit ? (
                                <input
                                  className="boundary-input"
                                  aria-label={t('library.subject.grade_input', {
                                    component: b.component,
                                    grade: grades[i]
                                  })}
                                  inputMode="numeric"
                                  value={edit.lower[i]}
                                  onChange={(e) => {
                                    const lower = [...edit.lower]
                                    lower[i] = e.target.value
                                    setEditing({ component: b.component, lower })
                                  }}
                                />
                              ) : (
                                v
                              )}
                            </td>
                          ))}
                          <td className="muted">{b.max}</td>
                          <td>
                            {edit ? (
                              <button
                                className="btn btn-small"
                                onClick={() =>
                                  act(
                                    window.lc
                                      .invoke('boundaries:set', {
                                        subjectId: subject.id,
                                        component: b.component,
                                        lower: [...edit.lower].reverse().map(Number)
                                      })
                                      .then(setBoundaries),
                                    () => setEditing(null)
                                  )
                                }
                              >
                                {t('common.save')}
                              </button>
                            ) : (
                              <button
                                className="btn btn-quiet btn-small"
                                aria-label={t('library.subject.edit_name', { name: b.component })}
                                onClick={() =>
                                  setEditing({ component: b.component, lower: shown.map(String) })
                                }
                              >
                                {t('library.subject.edit')}
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </details>
      )}

      {marks && marks.results.length > 0 && (
        <details className="fold">
          <summary>
            <span className="fold-name">{t('library.subject.marked_papers')}</span>
            <span className="fold-n">{marks.results.length}</span>
          </summary>
          <table className="chains-table">
            <thead>
              <tr>
                <th scope="col">{t('library.subject.col_date')}</th>
                <th scope="col">{t('library.subject.col_paper')}</th>
                <th scope="col">{t('library.subject.col_marks')}</th>
                <th scope="col">{t('library.subject.col_score')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {marks.results.map((r) => (
                <tr key={r.id}>
                  <td className="muted">{r.date}</td>
                  <td>
                    {r.name}
                    {r.source === 'school' && (
                      <span className="muted small"> {t('library.subject.teacher_marked')}</span>
                    )}
                  </td>
                  <td>{t('library.subject.got_of', { got: r.got, max: r.max })}</td>
                  <td>{percent(r.got, r.max)}</td>
                  <td>
                    {r.source === 'school' &&
                      (deleting === r.id ? (
                        <>
                          <button
                            className="btn btn-small"
                            aria-label={t('library.subject.yes_delete_name', { name: r.name })}
                            onClick={() => {
                              setDeleting(null)
                              act(window.lc.invoke('marks:delete-result', { id: r.id }), load)
                            }}
                          >
                            {t('library.subject.yes_delete')}
                          </button>
                          <button
                            className="btn btn-quiet btn-small"
                            onClick={() => setDeleting(null)}
                          >
                            {t('library.subject.keep_it')}
                          </button>
                        </>
                      ) : (
                        <button
                          className="btn btn-quiet btn-small"
                          aria-label={t('library.subject.delete_name', { name: r.name })}
                          onClick={() => setDeleting(r.id)}
                        >
                          {t('common.delete')}
                        </button>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}

      {marks && marks.assessments.length > 0 && (
        <details className="fold">
          <summary>
            <span className="fold-name">{t('library.subject.assessments')}</span>
            <span className="fold-n">{marks.assessments.length}</span>
          </summary>
          <table className="chains-table">
            <thead>
              <tr>
                <th scope="col">{t('library.subject.col_date')}</th>
                <th scope="col">{t('library.subject.col_assessment')}</th>
                <th scope="col">{t('library.subject.col_papers')}</th>
                <th scope="col">{t('library.subject.col_note')}</th>
              </tr>
            </thead>
            <tbody>
              {marks.assessments.map((a) => (
                <tr key={a.id}>
                  <td className="muted">{a.date}</td>
                  <td>{a.name}</td>
                  <td>
                    {(['p1', 'p2', 'p3'] as const)
                      .filter((k) => a.papers[k])
                      .map((k) =>
                        t('library.subject.paper_result', {
                          n: k[1],
                          got: a.papers[k]!.got,
                          max: a.papers[k]!.max
                        })
                      )
                      .join(', ')}
                  </td>
                  <td className="muted small">{a.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      <div className="subject-leave">
        {leaving ? (
          <>
            <span className="muted small">
              {t('library.subject.remove_subject_sure', { name: fullName(subject) })}
            </span>
            <button
              className="btn btn-small"
              onClick={() =>
                act(window.lc.invoke('subjects:remove', { id: subject.id }), () => {
                  setLeaving(false)
                  onBack()
                })
              }
            >
              {t('library.subject.yes_remove')}
            </button>
            <button className="btn btn-quiet btn-small" onClick={() => setLeaving(false)}>
              {t('library.subject.keep_it')}
            </button>
          </>
        ) : (
          <button className="btn btn-quiet btn-small" onClick={() => setLeaving(true)}>
            {t('library.subject.remove_subject')}
          </button>
        )}
      </div>
    </div>
  )
}
