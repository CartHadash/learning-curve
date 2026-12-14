import { useEffect, useRef, useState, type JSX, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { SideThread as Thread } from '../../../core/types'
import { StreamedAnswer } from './TeacherText'

/**
 * A side question about one passage: the passage, the questions and answers so far, and a box for
 * the next one. It sits under the lesson block the passage came from and never changes the lesson.
 */
export function SideThread({
  quote,
  thread,
  onAsk,
  onClose
}: {
  quote: string
  /** Absent for a new side question that hasn't been sent yet. */
  thread?: Thread
  onAsk: (question: string) => void
  onClose: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const waiting = thread?.exchanges.some((e) => e.status === 'pending') ?? false
  const canSend = text.trim().length > 0 && !waiting

  useEffect(() => {
    if (!thread) boxRef.current?.focus() // a new side question: ready to type
  }, [thread])

  function send(): void {
    if (!canSend) return
    onAsk(text.trim())
    setText('')
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>): void {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
    }
  }

  return (
    <aside className="side-thread" aria-label={t('lesson.side_thread.label')}>
      <div className="side-head">
        <blockquote className="side-quote">{quote}</blockquote>
        <button className="side-close" onClick={onClose} aria-label={t('lesson.side_thread.close')}>
          ×
        </button>
      </div>
      {thread?.exchanges.map((e) => (
        <div key={e.id} className="side-exchange">
          <p className="side-question">{e.question}</p>
          {e.status === 'pending' && !e.answer ? (
            <p className="side-waiting muted">{t('lesson.side_thread.thinking')}</p>
          ) : (
            <div className="side-answer" data-status={e.status}>
              <StreamedAnswer markdown={e.answer} live={e.status === 'pending'} />
            </div>
          )}
        </div>
      ))}
      <div className="side-ask">
        <textarea
          ref={boxRef}
          className="side-input"
          aria-label={t('lesson.side_thread.input_label')}
          placeholder={
            thread
              ? t('lesson.side_thread.follow_up_placeholder')
              : t('lesson.side_thread.first_placeholder')
          }
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <button className="btn" disabled={!canSend} onClick={send}>
          {t('lesson.side_thread.ask')}
        </button>
      </div>
    </aside>
  )
}
