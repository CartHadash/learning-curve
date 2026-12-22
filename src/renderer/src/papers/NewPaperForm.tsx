import { useEffect, useId, useMemo, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from '../../../shared/i18n'
import { DEFAULT_LESSON_OPTIONS, type LessonOptions } from '../../../core/lesson/lesson-options'
import { suggestScope, type ScopeSuggestion } from '../../../core/papers/scope'
import type { PaperScope } from '../../../core/papers/types'
import type { SubjectWithTopics } from '../../../core/subjects/types'
import type { NewPaperRequest } from '../../../shared/ipc'
import { LessonOptionsPicker } from '../components/LessonOptionsPicker'
import { useBusy } from '../components/useBusy'
import { localDate } from '../../../core/common/dates'

/** The question mixes, in order; each one's label is `papers.new_paper.mix.<id>`. */
const MIX: Array<NewPaperRequest['mix']> = ['new', 'mixed', 'past']
const SCOPES: PaperScope[] = ['full', 'weak', 'topic']

const listOf = (xs: string[], t: TFunction): string =>
  xs.length <= 1
    ? (xs[0] ?? '')
    : t('papers.attempt.list_and', { rest: xs.slice(0, -1).join(', '), last: xs.at(-1) })

/** The tutor's one-line reason for the scope it suggests. */
function reasonText(s: ScopeSuggestion, t: TFunction): string {
  const r = s.reason
  switch (r.kind) {
    case 'test':
      return r.days === 0
        ? t('papers.new_paper.why.test_today', { title: r.title })
        : t('papers.new_paper.why.test', { title: r.title, count: r.days })
    case 'finals':
      return t('papers.new_paper.why.finals', { count: r.days })
    case 'weak':
      return t('papers.new_paper.why.weak', { list: listOf(r.topics, t) })
    case 'one':
      return t(r.mistakes ? 'papers.new_paper.why.one_mistakes' : 'papers.new_paper.why.one', {
        topic: r.topic
      })
    case 'fading':
      return t('papers.new_paper.why.fading', { count: r.count })
    default:
      return t('papers.new_paper.why.fresh')
  }
}

/** His subject that a paper's subject name means: the same name or short name, or its words. */
function findSubject(name: string, all: SubjectWithTopics[]): SubjectWithTopics | null {
  const n = name.trim().toLowerCase()
  if (!n) return null
  return (
    all.find((s) => s.name.toLowerCase() === n || s.short.toLowerCase() === n) ??
    all.find((s) => subjectMatches(n, s.id)) ??
    null
  )
}

/**
 * Describing the paper he wants: subject, paper, time, and what it covers (a full mock, his weak
 * spots, or one topic). The tutor suggests one scope with a reason, worked out from his marks,
 * mistakes, fading ideas and tests coming up, without asking the AI.
 */
export function NewPaperForm({
  subjects,
  onCreate,
  onCancel,
  initial
}: {
  subjects: string[]
  /** Prefilled from a gap on a subject's page: its subject id and the topic to practise. */
  initial?: { subjectId: string; subjectName: string; topics: string }
  /** May return a promise: the button stays disabled until it settles. */
  onCreate: (req: NewPaperRequest) => unknown
  onCancel: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const ids = useId()
  const [subject, setSubject] = useState(
    initial
      ? (subjects.find((s) => subjectMatches(s.toLowerCase(), initial.subjectId)) ??
          initial.subjectName)
      : (subjects[0] ?? '')
  )
  /** Null until he types: "Paper 1" is an IB name, so other learners start from a plain one. */
  const [typedPaper, setPaper] = useState<string | null>(null)
  const [ib, setIb] = useState(true)
  const paper = typedPaper ?? (ib ? 'Paper 1' : t('papers.new_paper.default_name'))
  const [minutes, setMinutes] = useState('60')
  const [calculator, setCalculator] = useState(false)
  const [mix, setMix] = useState<NewPaperRequest['mix']>(subjects.length ? 'mixed' : 'new')
  const [description, setDescription] = useState('')
  const [options, setOptions] = useState<LessonOptions>(DEFAULT_LESSON_OPTIONS)
  const [mine, setMine] = useState<SubjectWithTopics[]>([])
  /** The tutor's suggestion, for the subject it was worked out for. */
  const [suggested, setSuggested] = useState<{ subjectId: string; s: ScopeSuggestion } | null>(null)
  // A gap opens on its topic; otherwise the tutor's suggestion picks the scope until he does.
  const [scope, setScope] = useState<PaperScope | null>(initial?.topics ? 'topic' : null)
  const [topic, setTopic] = useState(initial?.topics ?? '')

  useEffect(() => {
    void window.lc
      .invoke('lesson-options:defaults', undefined)
      .then((o) => o && setOptions(o))
      .catch(() => undefined)
    void window.lc
      .invoke('profile:get', undefined)
      .then((p) => p && setIb(p.ib))
      .catch(() => undefined)
    void window.lc
      .invoke('subjects:list', undefined)
      .then((s) => setMine((s ?? []).filter((x) => !x.track)))
      .catch(() => undefined)
  }, [])

  const match = useMemo(() => findSubject(subject, mine), [subject, mine])
  const suggestion = match && suggested?.subjectId === match.id ? suggested.s : null
  useEffect(() => {
    if (!match) return
    let live = true
    void Promise.all([
      window.lc.invoke('subjects:proficiency', { subjectId: match.id }),
      window.lc.invoke('marks:recurring', { subjectId: match.id }),
      window.lc.invoke('countdown:fading', undefined),
      window.lc.invoke('today:get', undefined)
    ])
      .then(([prof, recurring, fading, today]) => {
        if (!live) return
        const byId = new Map((prof ?? []).map((p) => [p.topicId, p]))
        setSuggested({
          subjectId: match.id,
          s: suggestScope({
            today: today?.date ?? localDate(),
            examDate: today?.examDate ?? '',
            deadlines: (today?.deadlines ?? []).filter((d) => d.subject?.id === match.id),
            topics: match.topics.map((tp) => ({
              id: tp.id,
              name: tp.name,
              level: byId.get(tp.id)?.level ?? 'studied',
              score: byId.get(tp.id)?.score ?? null
            })),
            mistakeTopics: (recurring ?? []).flatMap((m) => m.topics),
            fading: fading?.[match.id]?.length ?? 0
          })
        })
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [match])

  const chosen: PaperScope = scope ?? suggestion?.scope ?? 'full'
  const weak = suggestion?.reason.kind === 'weak' ? suggestion.topics : []
  const topicNames = match?.topics.map((x) => x.name) ?? []
  // The suggested single topic fills the picker until he chooses one.
  const pickedTopic = topic || (suggestion?.scope === 'topic' ? (suggestion.topics[0] ?? '') : '')
  const topicsSent =
    chosen === 'weak' ? weak : chosen === 'topic' && pickedTopic.trim() ? [pickedTopic.trim()] : []

  const mins = Number(minutes)
  const ready =
    !!subject.trim() &&
    !!paper.trim() &&
    Number.isInteger(mins) &&
    mins >= 5 &&
    mins <= 240 &&
    (chosen === 'full' || topicsSent.length > 0)

  const [busy, run] = useBusy()
  const names = [...new Set([...subjects, ...mine.map((s) => s.name)])]
  return (
    <form
      className="paper-form paper-new"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready || busy) return
        run(() =>
          onCreate({
            subject: subject.trim(),
            paper: paper.trim(),
            topics: topicsSent,
            scope: chosen,
            minutes: mins,
            calculator,
            mix,
            description: description.trim(),
            model: options.model,
            effort: options.effort
          })
        )
      }}
    >
      <h2>{t('papers.new_paper.title')}</h2>
      <label>
        <span className="field-label">{t('papers.fields.subject')}</span>
        <input
          list={`${ids}-subjects`}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder={t('papers.fields.subject_placeholder')}
        />
        <datalist id={`${ids}-subjects`}>
          {names.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </label>
      <div className="paper-new-pair">
        <label>
          <span className="field-label">{t('papers.fields.paper')}</span>
          <input value={paper} onChange={(e) => setPaper(e.target.value)} />
        </label>
        <label>
          <span className="field-label">{t('papers.fields.minutes')}</span>
          <input
            type="number"
            min={5}
            max={240}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        </label>
      </div>

      <fieldset className="paper-scope">
        <legend className="field-label">{t('papers.new_paper.scope_label')}</legend>
        {SCOPES.map((s) => (
          <label key={s} className="paper-scope-row" data-on={chosen === s || undefined}>
            <input
              type="radio"
              name={`${ids}-scope`}
              checked={chosen === s}
              onChange={() => setScope(s)}
            />
            <span className="paper-scope-name">
              {t(`papers.new_paper.scope.${s}`)}
              {suggestion?.scope === s && (
                <span className="paper-scope-tip">{t('papers.new_paper.suggested')}</span>
              )}
            </span>
            <span className="paper-scope-note">{t(`papers.new_paper.scope_note.${s}`)}</span>
          </label>
        ))}
        {suggestion && <p className="paper-scope-why">{reasonText(suggestion, t)}</p>}
      </fieldset>

      {/* The weak-spots reason already names its topics. */}
      {chosen === 'weak' && suggestion?.reason.kind !== 'weak' && (
        <p className="paper-scope-covers">
          {weak.length
            ? t('papers.new_paper.covers', { list: listOf(weak, t) })
            : t('papers.new_paper.no_weak')}
        </p>
      )}
      {chosen === 'topic' && (
        <label>
          <span className="field-label">{t('papers.new_paper.topic')}</span>
          {topicNames.length ? (
            <select value={pickedTopic} onChange={(e) => setTopic(e.target.value)}>
              <option value="">{t('papers.new_paper.topic_choose')}</option>
              {pickedTopic && !topicNames.includes(pickedTopic) && (
                <option value={pickedTopic}>{pickedTopic}</option>
              )}
              {topicNames.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          ) : (
            <input
              value={pickedTopic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={t('papers.new_paper.topic_placeholder')}
            />
          )}
        </label>
      )}

      <label className="check-label">
        <input
          type="checkbox"
          checked={calculator}
          onChange={(e) => setCalculator(e.target.checked)}
        />
        {t('papers.fields.calculator_allowed')}
      </label>
      {/* What he rarely changes: the question mix, a description and the model. */}
      <details className="fold">
        <summary>
          <span className="fold-name">{t('papers.new_paper.more')}</span>
        </summary>
        <div className="fold-body">
          <fieldset className="paper-mix">
            <legend className="field-label">{t('papers.new_paper.questions')}</legend>
            {MIX.map((m) => (
              <label key={m}>
                <input
                  type="radio"
                  name={`${ids}-mix`}
                  checked={mix === m}
                  onChange={() => setMix(m)}
                />
                {t(`papers.new_paper.mix.${m}`)}
              </label>
            ))}
          </fieldset>
          <label>
            <span className="field-label">{t('papers.new_paper.describe')}</span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('papers.new_paper.describe_placeholder')}
            />
          </label>
          <LessonOptionsPicker value={options} onChange={setOptions} />
        </div>
      </details>
      <div className="paper-new-actions">
        <button type="submit" className="btn btn-primary" disabled={!ready || busy}>
          {t('papers.new_paper.write')}
        </button>
        <button type="button" className="btn btn-quiet" onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  )
}

/** Whether a past-paper subject name ("math aa hl", lower case) is the subject with this id. */
function subjectMatches(n: string, subjectId: string): boolean {
  const words: Record<string, string[]> = {
    'math-aa-hl': ['math'],
    'business-hl': ['business'],
    'english-a-hl': ['english'],
    'cs-sl': ['computer', 'cs'],
    'spanish-b-sl': ['spanish'],
    'physics-sl': ['physics']
  }
  return (words[subjectId] ?? []).some((w) => new RegExp(`\\b${w}\\b`).test(n))
}
