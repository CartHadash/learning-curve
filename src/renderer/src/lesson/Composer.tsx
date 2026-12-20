import { useRef, useState, type JSX, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from '../components/icons'
import { Popover } from '../components/menu/Popover'
import { DictationDot } from '../dictation/DictationDot'
import { playSound } from '../sound/useSound'

/**
 * The message box under the lesson. He can always write to the teacher: ask, steer, or say something
 * is wrong. While Claude is answering, messages wait and are sent together when it finishes, and
 * Stop cancels the answer in progress. One box holds everything (fix run B): the words on top,
 * and under them Attach and More at the left, the dictation dot and Send at the right.
 */
export function Composer({
  running,
  queued,
  onSend,
  onStop,
  photos = 0,
  onClearPhotos,
  attach,
  more,
  placeholder,
  notice
}: {
  running: boolean
  /** How many messages are waiting for the current answer to finish. */
  queued: number
  onSend: (text: string) => void
  /** Photos waiting to go with the next message (a turn can't take them while one runs). */
  photos?: number
  onClearPhotos?: () => void
  onStop: () => void
  /** The first tool in the box (the lesson's paperclip). */
  attach?: ReactNode
  /** What the More button opens (who teaches and how, and the lesson's other actions). */
  more?: ReactNode
  /** Defaults to the lesson's general invitation. */
  placeholder?: string
  /** Something new in the lesson, said above the box. */
  notice?: ReactNode
}): JSX.Element {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const canSend = text.trim().length > 0 || (photos > 0 && !running)
  const [moreOpen, setMoreOpen] = useState(false)
  const moreBtn = useRef<HTMLButtonElement>(null)

  function send(): void {
    if (!canSend) return
    playSound('press')
    onSend(text.trim())
    setText('')
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>): void {
    // Enter sends; Shift+Enter is a new line. Ignore Enter while an IME is composing a character.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
    }
  }

  return (
    <div className="composer">
      <div className="composer-notice" role="status">
        {notice}
      </div>
      {queued > 0 && (
        <div className="composer-queued muted" role="status">
          {t('lesson.composer.queued', { count: queued })}
        </div>
      )}
      {photos > 0 && (
        <div className="composer-photos muted" role="status">
          <span>
            {running
              ? t('lesson.composer.photos_wait', { count: photos })
              : t('lesson.composer.photos', { count: photos })}
          </span>
          <button
            type="button"
            className="icon-button"
            aria-label={t('lesson.composer.photos_remove')}
            title={t('lesson.composer.photos_remove')}
            onClick={onClearPhotos}
          >
            <Glyph name="close" size={14} />
          </button>
        </div>
      )}
      <div className="composer-row">
        <textarea
          className="composer-input"
          aria-label={t('lesson.composer.label')}
          placeholder={placeholder ?? t('lesson.composer.placeholder')}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="composer-tools">
          {attach}
          {more && (
            <>
              <button
                ref={moreBtn}
                type="button"
                className="icon-button"
                aria-label={t('lesson.composer.more')}
                title={t('lesson.composer.more')}
                aria-haspopup="dialog"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((o) => !o)}
              >
                <Glyph name="more" size={18} />
              </button>
              <Popover
                anchor={moreBtn}
                open={moreOpen}
                prefer="above"
                role="dialog"
                label={t('lesson.composer.more')}
                className="more-pop"
                onClose={() => setMoreOpen(false)}
              >
                {more}
              </Popover>
            </>
          )}
          <span className="composer-gap" />
          {running && (
            <button className="btn" onClick={onStop}>
              {t('lesson.composer.stop')}
            </button>
          )}
          <DictationDot text={text} onText={setText} />
          <button
            className="composer-send"
            disabled={!canSend}
            aria-label={t('lesson.composer.send')}
            title={t('lesson.composer.send')}
            onClick={send}
          >
            <Glyph name="send" size={18} />
          </button>
        </div>
      </div>
    </div>
  )
}
