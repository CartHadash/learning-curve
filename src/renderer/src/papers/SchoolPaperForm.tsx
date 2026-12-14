import { useEffect, useId, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { SubjectWithTopics } from '../../../shared/ipc'
import { clean, fullName } from '../subjects/errors'
import { localDate } from '../../../core/common/dates'

/** A paper his teacher marked: he types the mark and ticks the topics he struggled with. */
export function SchoolPaperForm({
  onDone,
  onCancel
}: {
  onDone: () => void
  onCancel: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const ids = useId()
  const [subjects, setSubjects] = useState<SubjectWithTopics[]>([])
  const [subjectId, setSubjectId] = useState('')
  const [name, setName] = useState('')
  const [date, setDate] = useState(localDate())
  const [got, setGot] = useState('')
  const [max, setMax] = useState('')
  const [struggled, setStruggled] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    void window.lc.invoke('subjects:list', undefined).then(
      (s) => setSubjects((s ?? []).filter((x) => !x.track)),
      () => setSubjects([])
    )
  }, [])

  const subject = subjects.find((s) => s.id === subjectId)
  const areas = subject ? [...new Set(subject.topics.map((t) => t.areaName))] : []
  const toggle = (id: string): void =>
    setStruggled((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  const save = async (): Promise<void> => {
    setSaving(true)
    setError(null)
    try {
      await window.lc.invoke('marks:add-school', {
        subjectId,
        name: name.trim(),
        date,
        got: Number(got),
        max: Number(max),
        struggled,
        note: note.trim() || null
      })
      onDone()
    } catch (e) {
      setError(clean(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="paper-form">
      <h2>{t('papers.school.title')}</h2>
      <p className="muted">{t('papers.school.intro')}</p>
      <div className="paper-form-grid">
        <label className="wide">
          <span>{t('papers.fields.subject')}</span>
          <select
            value={subjectId}
            onChange={(e) => {
              setSubjectId(e.target.value)
              setStruggled([])
            }}
          >
            <option value="" disabled>
              {t('papers.school.choose_subject')}
            </option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {fullName(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="wide" htmlFor={`${ids}-name`}>
          <span>{t('papers.school.name')}</span>
          <input
            id={`${ids}-name`}
            value={name}
            maxLength={120}
            placeholder={t('papers.school.name_placeholder')}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          <span>{t('papers.school.date')}</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          <span>{t('papers.school.your_mark')}</span>
          <input inputMode="decimal" value={got} onChange={(e) => setGot(e.target.value)} />
        </label>
        <label>
          <span>{t('papers.school.out_of')}</span>
          <input inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} />
        </label>
      </div>
      {areas.length > 0 && (
        <div className="school-struggles">
          <p>{t('papers.school.struggled')}</p>
          {areas.map((area) => (
            <fieldset key={area} className="tag-area">
              <legend>{area}</legend>
              {subject!.topics
                .filter((t) => t.areaName === area)
                .map((t) => (
                  <label key={t.id} className="check-label">
                    <input
                      type="checkbox"
                      checked={struggled.includes(t.id)}
                      onChange={() => toggle(t.id)}
                    />
                    <span>{t.name}</span>
                  </label>
                ))}
            </fieldset>
          ))}
        </div>
      )}
      <label className="wide">
        <span>{t('papers.school.note')}</span>
        <textarea
          rows={2}
          value={note}
          maxLength={1000}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {error && <p className="error-text">{error}</p>}
      <div className="idea-actions">
        <button
          className="btn btn-primary"
          disabled={saving || !subjectId || !name.trim() || got === '' || max === ''}
          onClick={() => void save()}
        >
          {t('papers.school.save')}
        </button>
        <button className="btn btn-quiet" onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </div>
  )
}
