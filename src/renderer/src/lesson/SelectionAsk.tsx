import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

export interface Passage {
  anchorSeq: number
  quote: string
}

const MAX_QUOTE = 1200

/** The passage currently selected inside one teacher block, or null. */
function selectedPassage(): { passage: Passage; rect: DOMRect } | null {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null
  const quote = sel.toString().replace(/\s+/g, ' ').trim()
  if (quote.length < 2) return null
  const range = sel.getRangeAt(0)
  const startNode =
    range.startContainer instanceof Element
      ? range.startContainer
      : range.startContainer.parentElement
  const endNode =
    range.endContainer instanceof Element ? range.endContainer : range.endContainer.parentElement
  const block = startNode?.closest<HTMLElement>('[data-role="teacher"]')
  // Only teacher text, and only within one block, so the side question has one clear anchor.
  if (!block || block !== endNode?.closest('[data-role="teacher"]')) return null
  return {
    passage: { anchorSeq: Number(block.dataset.seq), quote: quote.slice(0, MAX_QUOTE) },
    rect: range.getBoundingClientRect()
  }
}

/** A small "Ask about this" button that appears under a selection in the lesson text. */
export function SelectionAsk({ onAsk }: { onAsk: (p: Passage) => void }): JSX.Element | null {
  const { t } = useTranslation()
  const [found, setFound] = useState<{ passage: Passage; rect: DOMRect } | null>(null)

  useEffect(() => {
    const update = (): void => setFound(selectedPassage())
    // Checked when the mouse or keyboard finishes a selection, not on every change while dragging.
    document.addEventListener('mouseup', update)
    document.addEventListener('keyup', update)
    const clear = (): void => setFound(null)
    document.querySelector('.main')?.addEventListener('scroll', clear, { passive: true })
    return () => {
      document.removeEventListener('mouseup', update)
      document.removeEventListener('keyup', update)
      document.querySelector('.main')?.removeEventListener('scroll', clear)
    }
  }, [])

  if (!found) return null
  return (
    <button
      className="btn selection-ask"
      style={{ top: found.rect.bottom + 8, left: Math.max(16, found.rect.left) }}
      // Keep the selection while clicking.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        onAsk(found.passage)
        window.getSelection()?.removeAllRanges()
        setFound(null)
      }}
    >
      {t('lesson.selection_ask.ask')}
    </button>
  )
}
