import { useEffect, useId, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { DEFAULT_LESSON_OPTIONS, type LessonOptions } from '../../../core/lesson/lesson-options'
import type { NewPaperRequest } from '../../../shared/ipc'
import { LessonOptionsPicker } from '../components/LessonOptionsPicker'
import { useBusy } from '../components/useBusy'

/** The question mixes, in order; each one's label is `papers.new_paper.mix.<id>`. */
const MIX: Array<NewPaperRequest['mix']> = ['new', 'mixed', 'past']

/** Describing the paper he wants: subject, paper, topics, time, calculator, mix and style. */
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
      ? (subjects.find((s) => subjectMatches(s, initial.subjectId)) ?? initial.subjectName)
      : (subjects[0] ?? '')
  )
  const [paper, setPaper] = useState('Paper 1')
  const [topics, setTopics] = useState(initial?.topics ?? '')
  const [minutes, setMinutes] = useState('60')
  const [calculator, setCalculator] = useState(false)
  const [mix, setMix] = useState<NewPaperRequest['mix']>(subjects.length ? 'mixed' : 'new')
  const [description, setDescription] = useState('')
  const [options, setOptions] = useState<LessonOptions>(DEFAULT_LESSON_OPTIONS)
  useEffect(() => {
    void window.lc
      .invoke('lesson-options:defaults', undefined)
      .then((o) => o && setOptions(o))
      .catch(() => undefined)
  }, [])

  const mins = Number(minutes)
  const ready =
    !!subject.trim() && !!paper.trim() && Number.isInteger(mins) && mins >= 5 && mins <= 240

  const [busy, run] = useBusy()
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
            topics: topics
              .split(/[,;\n]/)
              .map((t) => t.trim())
              .filter(Boolean),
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
          {subjects.map((s) => (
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
      <label>
        <span className="field-label">{t('papers.new_paper.topics')}</span>
        <input
          value={topics}
          onChange={(e) => setTopics(e.target.value)}
          placeholder={t('papers.new_paper.topics_placeholder')}
        />
      </label>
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

/** Whether a past-paper subject name ("Math AA HL") is the subject with this id. */
function subjectMatches(name: string, subjectId: string): boolean {
  const n = name.toLowerCase()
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
