import { middleCut } from './middleCut'
import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { LessonSource } from '../../../core/types'

/** The files he attached to this lesson, which the teacher looks in first. */
export function SourceStrip({
  sources,
  onAdd,
  onRemove,
  onOpen,
  onAddToGraph
}: {
  sources: LessonSource[]
  onAdd: () => void
  onRemove: (fileId: number) => void
  onOpen: (fileId: number) => void
  /** Adds a file's ideas to his graph; resolves to a sentence saying how it went. */
  onAddToGraph?: (fileId: number) => Promise<string>
}): JSX.Element {
  const { t } = useTranslation()
  // What adding each file to the graph came to ("Adding…" while it runs).
  const [graphNotes, setGraphNotes] = useState<Record<number, { text: string; failed?: boolean }>>(
    {}
  )
  const note = (fileId: number, text: string, failed = false): void =>
    setGraphNotes((n) => ({ ...n, [fileId]: { text, failed } }))
  return (
    <div className="source-strip" aria-label={t('lesson.sources.label')}>
      {sources.map((f) => (
        <span key={f.fileId} className="source-chip" data-status={f.status}>
          <button className="source-name" title={f.path} onClick={() => onOpen(f.fileId)}>
            {middleCut(f.name)}
          </button>
          {f.status === 'error' && (
            <span className="muted">{f.error ?? t('lesson.sources.unreadable')}</span>
          )}
          {onAddToGraph &&
            f.status === 'indexed' &&
            (!graphNotes[f.fileId] || graphNotes[f.fileId].failed) && (
              <button
                className="source-graph"
                aria-label={t('lesson.sources.add_to_graph_label', { name: f.name })}
                title={t('lesson.sources.add_to_graph_title')}
                onClick={() => {
                  note(f.fileId, t('lesson.sources.adding'))
                  onAddToGraph(f.fileId).then(
                    (text) => note(f.fileId, text),
                    (e: unknown) =>
                      note(
                        f.fileId,
                        e instanceof Error
                          ? e.message.replace(
                              /^Error invoking remote method '[^']+': (Error: )?/,
                              ''
                            )
                          : t('lesson.sources.failed'),
                        true
                      )
                  )
                }}
              >
                {t('lesson.sources.graph_button')}
              </button>
            )}
          {graphNotes[f.fileId] && (
            <span className="muted source-graph-note" role="status">
              {graphNotes[f.fileId].text}
            </span>
          )}
          <button
            className="source-remove"
            aria-label={t('lesson.sources.remove', { name: f.name })}
            onClick={() => onRemove(f.fileId)}
          >
            ×
          </button>
        </span>
      ))}
      <button className="btn btn-quiet source-add" onClick={onAdd}>
        {sources.length ? t('lesson.sources.attach_more') : t('lesson.sources.attach_first')}
      </button>
    </div>
  )
}
