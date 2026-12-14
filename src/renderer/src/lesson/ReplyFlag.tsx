import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '../components/icons'

/**
 * A tutor reply he thinks is wrong (mistake log 2026-12-14): one press marks it, with an optional
 * one-line note under it; another press takes the mark off. Kept only on his Mac.
 */
export function ReplyFlag(props: {
  messageId: string
  flagged: boolean
  onChange: (flagged: boolean) => void
}): JSX.Element {
  const { t } = useTranslation()
  const [noting, setNoting] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const toggle = (): void => {
    if (busy) return
    setBusy(true)
    const next = !props.flagged
    void window.lc
      .invoke(next ? 'slips:flag' : 'slips:unflag', { messageId: props.messageId })
      .then(
        () => {
          props.onChange(next)
          setNoting(next)
          if (!next) setNote('')
        },
        () => undefined
      )
      .finally(() => setBusy(false))
  }

  const save = (): void => {
    setNoting(false)
    if (!note.trim()) return
    void window.lc
      .invoke('slips:flag', { messageId: props.messageId, note: note.trim() })
      .catch(() => undefined)
  }

  return (
    <>
      <button
        type="button"
        className="icon-button reply-flag"
        aria-pressed={props.flagged}
        data-on={props.flagged || undefined}
        aria-label={t('lesson.flag.mark')}
        title={props.flagged ? t('lesson.flag.marked') : t('lesson.flag.mark')}
        onClick={toggle}
      >
        <Glyph name="flag" size={14} />
      </button>
      {noting && (
        <div className="reply-flag-note">
          <input
            className="side-input"
            autoFocus
            value={note}
            maxLength={300}
            aria-label={t('lesson.flag.note_label')}
            placeholder={t('lesson.flag.note_placeholder')}
            onChange={(e) => setNote(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save()
              if (e.key === 'Escape') setNoting(false)
            }}
          />
        </div>
      )}
    </>
  )
}
