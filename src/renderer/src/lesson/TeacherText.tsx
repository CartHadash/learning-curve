import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { splitMore } from '../../../core/lesson/more'
import { MarkdownMath } from './MarkdownMath'

/**
 * Drops a last line that is one marker character alone (`-`, `=`, `*`, `+`). While a reply streams,
 * "lead-in:\n-" is a heading underline to Markdown until the list item's text arrives a moment
 * later, so the lead-in would flip to a heading and back, and fade in again each time. A finished
 * message never means anything by such a line, so holding it back is safe either way.
 */
function withoutDanglingMarker(markdown: string): string {
  return markdown.replace(/\n[ \t]*[-=*+][ \t]*$/, '')
}

/**
 * A teacher message: the short step, and any longer explanation folded under "Tell me more".
 * Whatever the step held when it first appeared stays still (history, or a step revealed after
 * "Next step"); words that stream in after that fade in (motion design 2026-12-03).
 */
export function TeacherText({
  markdown,
  live = false
}: {
  markdown: string
  /** Still streaming when it first appeared, so its first words fade in too. */
  live?: boolean
}): JSX.Element {
  const { t } = useTranslation()
  const { main, more } = splitMore(markdown)
  const [shown] = useState(live ? 0 : main.length)
  const [open, setOpen] = useState(false)
  return (
    <>
      {main && <MarkdownMath markdown={withoutDanglingMarker(main)} newFrom={shown} />}
      {more && (
        <>
          <button
            className="link-button tell-more"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? t('lesson.teacher_text.show_less') : t('lesson.teacher_text.tell_more')}
          </button>
          <div className="tell-more-fold" data-open={open || undefined}>
            <div>{open && <MarkdownMath markdown={more} />}</div>
          </div>
        </>
      )}
    </>
  )
}

/**
 * A side-thread answer: one that is still arriving when it first appears has every word fade in;
 * one already answered shows still.
 */
export function StreamedAnswer({
  markdown,
  live
}: {
  markdown: string
  /** Still streaming when it first appeared. */
  live: boolean
}): JSX.Element {
  const [shown] = useState(live ? 0 : markdown.length)
  return <MarkdownMath markdown={withoutDanglingMarker(markdown)} newFrom={shown} />
}
