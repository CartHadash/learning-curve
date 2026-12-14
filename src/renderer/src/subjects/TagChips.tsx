import { useCallback, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { SessionTag, SubjectWithTopics } from '../../../shared/ipc'
import { TagPicker } from './TagPicker'
import { clean } from './errors'
import './subjects.css'

/** The topics a lesson or practice session is tagged with. Claude's suggestion shows dashed
 * until he confirms it (or carries on past the plan); "Change" lets him choose his own. */
export function TagChips({ sessionId }: { sessionId: string }): JSX.Element | null {
  const { t } = useTranslation()
  const [tags, setTags] = useState<SessionTag[] | null>(null)
  const [subjects, setSubjects] = useState<SubjectWithTopics[]>([])
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    void window.lc.invoke('tags:get', { sessionId }).then(
      (r) => setTags(r ?? []),
      () => setTags([])
    )
  }, [sessionId])
  const loadSubjects = useCallback(() => {
    void window.lc.invoke('subjects:list', undefined).then(
      (s) => setSubjects(s ?? []),
      () => setSubjects([])
    )
  }, [])
  useEffect(() => {
    load()
    loadSubjects()
    // The plan carries Claude's suggestion, and teaching starting confirms it.
    return window.lc.on('turn:update', (u) => {
      if (u.sessionId === sessionId && (u.kind === 'plan' || u.kind === 'phase')) load()
    })
  }, [sessionId, load, loadSubjects])

  if (!tags) return null
  const name = (tag: SessionTag): string => {
    const s = subjects.find((x) => x.id === tag.subjectId)
    if (!tag.topicId) return s?.name ?? t('library.tags.learning_track')
    return s?.topics.find((x) => x.id === tag.topicId)?.name ?? tag.topicId
  }
  const colour = (tag: SessionTag): string | undefined =>
    subjects.find((x) => x.id === tag.subjectId)?.colour
  const suggested = tags.some((tag) => !tag.confirmed)

  if (editing)
    return (
      <TagPicker
        sessionId={sessionId}
        subjects={subjects}
        current={tags}
        onCancel={() => setEditing(false)}
        onSaved={(next) => {
          setTags(next)
          setEditing(false)
          // A learning track made in the picker is new: fetch it so its chip shows its name.
          loadSubjects()
        }}
      />
    )

  return (
    <div className="tag-chips">
      <span className="muted">
        {tags.length ? t('library.tags.tagged') : t('library.tags.not_tagged')}
      </span>
      {tags.map((tag) => (
        <span
          key={`${tag.subjectId}:${tag.topicId ?? ''}`}
          className="tag-chip"
          data-confirmed={tag.confirmed}
          style={{ ['--tag-colour' as string]: colour(tag) }}
        >
          {name(tag)}
        </span>
      ))}
      {suggested && <span className="muted small">{t('library.tags.suggested')}</span>}
      {suggested && (
        <button
          className="btn btn-quiet btn-small"
          onClick={() =>
            void window.lc
              .invoke('tags:confirm', { sessionId })
              .then(setTags, (e: unknown) => setError(clean(e)))
          }
        >
          {t('library.tags.confirm')}
        </button>
      )}
      <button className="btn btn-quiet btn-small" onClick={() => setEditing(true)}>
        {tags.length ? t('library.tags.change') : t('library.tags.tag')}
      </button>
      {error && <p className="error-text">{error}</p>}
    </div>
  )
}
