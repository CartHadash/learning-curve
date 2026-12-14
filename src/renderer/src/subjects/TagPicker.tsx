import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { SessionTag, SubjectWithTopics } from '../../../shared/ipc'
import { clean, fullName } from './errors'

const NEW_TRACK = 'new-track'
const MAX_TAGS = 3

/** Choose a lesson's topics: a subject, then up to three of its topics, or a learning track. */
export function TagPicker({
  sessionId,
  subjects,
  current,
  onSaved,
  onCancel
}: {
  sessionId: string
  subjects: SubjectWithTopics[]
  current: SessionTag[]
  onSaved: (tags: SessionTag[]) => void
  onCancel: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const [subjectId, setSubjectId] = useState(current[0]?.subjectId ?? '')
  const [picked, setPicked] = useState<string[]>(
    current.map((x) => x.topicId).filter((id): id is string => id !== null)
  )
  const [trackName, setTrackName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const subject = subjects.find((s) => s.id === subjectId)

  const toggle = (id: string): void =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))

  const save = async (): Promise<void> => {
    setSaving(true)
    setError(null)
    try {
      let tags: Array<{ subjectId: string; topicId: string | null }>
      if (subjectId === NEW_TRACK) {
        if (!trackName.trim()) throw new Error(t('library.tags.need_name'))
        const track = await window.lc.invoke('tracks:add', { name: trackName.trim() })
        tags = [{ subjectId: track.id, topicId: null }]
      } else if (subject?.track) {
        tags = [{ subjectId: subject.id, topicId: null }]
      } else {
        const ids = picked.filter((id) => subject?.topics.some((x) => x.id === id))
        if (!subject || !ids.length) throw new Error(t('library.tags.need_topic'))
        tags = ids.map((topicId) => ({ subjectId: subject.id, topicId }))
      }
      onSaved(await window.lc.invoke('tags:set', { sessionId, tags }))
    } catch (e) {
      setError(clean(e))
    } finally {
      setSaving(false)
    }
  }

  const areas = subject && !subject.track ? [...new Set(subject.topics.map((x) => x.areaName))] : []
  return (
    <div className="tag-picker" role="group" aria-label={t('library.tags.picker_label')}>
      <label className="field">
        <span>{t('library.tags.subject')}</span>
        <select
          value={subjectId}
          onChange={(e) => {
            setSubjectId(e.target.value)
            setPicked([])
          }}
        >
          <option value="" disabled>
            {t('library.tags.choose_subject')}
          </option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {fullName(s)}
            </option>
          ))}
          <option value={NEW_TRACK}>{t('library.tags.new_track')}</option>
        </select>
      </label>
      {subjectId === NEW_TRACK && (
        <label className="field">
          <span>{t('library.tags.track')}</span>
          <input
            value={trackName}
            maxLength={80}
            placeholder={t('library.tags.track_placeholder')}
            onChange={(e) => setTrackName(e.target.value)}
          />
        </label>
      )}
      {areas.map((area) => (
        <fieldset key={area} className="tag-area">
          <legend>{area}</legend>
          {subject!.topics
            .filter((topic) => topic.areaName === area)
            .map((topic) => (
              <label key={topic.id} className="tag-option">
                <input
                  type="checkbox"
                  checked={picked.includes(topic.id)}
                  disabled={!picked.includes(topic.id) && picked.length >= MAX_TAGS}
                  onChange={() => toggle(topic.id)}
                />
                <span>{topic.name}</span>
              </label>
            ))}
        </fieldset>
      ))}
      {areas.length > 0 && <p className="muted small">{t('library.tags.up_to_three')}</p>}
      {error && <p className="error-text">{error}</p>}
      <div className="tag-actions">
        <button
          className="btn btn-primary"
          disabled={saving || !subjectId}
          onClick={() => void save()}
        >
          {t('library.tags.save')}
        </button>
        <button className="btn btn-quiet" onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </div>
  )
}
