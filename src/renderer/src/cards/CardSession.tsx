import { useStudyScreen } from '../study/clock'
import { useEffect, useId, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  gradeForKey,
  sessionSummary,
  type CardResult,
  type FlashCard,
  type Grade
} from '../../../core/flashcards/cards'
import { localDate } from '../../../core/common/dates'
import { MarkdownMath } from '../lesson/MarkdownMath'
import { isTypingTarget } from '../keyboard/shortcuts'
import './cards.css'

type Phase = 'loading' | 'failed' | 'empty' | 'cards' | 'summary'
type Side = 'front' | 'back'

const GRADES: ReadonlyArray<{ grade: Grade; key: string; primary: boolean }> = [
  { grade: 'missed', key: '1', primary: false },
  { grade: 'partly', key: '2', primary: false },
  { grade: 'got', key: '3', primary: true }
]

/** What a card is called in the summary: its idea's name, else its question. */
const labelOf = (c: FlashCard): string => c.name?.trim() || c.front

/** A rendered part of a face as plain words: KaTeX's MathML reading without its TeX source or its
 * drawn copy, and nothing that is hidden from screen readers. */
function plainText(el: Element): string {
  const copy = el.cloneNode(true) as Element
  copy.querySelectorAll('.katex-html, annotation, [aria-hidden="true"]').forEach((n) => n.remove())
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** Parts read one after another, each ending as a sentence. */
const sentences = (parts: string[]): string =>
  parts
    .filter(Boolean)
    .map((p) => (/[.!?:…]$/.test(p) ? p : `${p}.`))
    .join(' ')

/**
 * A flashcard session (guide and flashcards, Task 5): one card at a time, turned with a click or
 * Space, graded Missed, Partly or Got it (1, 2, 3) once its back has been seen, then a summary of
 * how many he got and which cards come back soon. With `ids` it shows those ideas; without, the
 * fading ones.
 */
export function CardSession({ ids, onDone }: { ids?: number[]; onDone: () => void }): JSX.Element {
  useStudyScreen()
  const { t } = useTranslation()
  const [phase, setPhase] = useState<Phase>('loading')
  const [attempt, setAttempt] = useState(0)
  const [cards, setCards] = useState<FlashCard[]>([])
  const [index, setIndex] = useState(0)
  const [side, setSide] = useState<Side>('front')
  const [seenBack, setSeenBack] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [results, setResults] = useState<CardResult[]>([])
  // What the live region says after a turn: the face now shown, as plain text.
  const [spoken, setSpoken] = useState('')
  // Set at once (not on the next render), so a second grade pressed while one saves is dropped.
  const savingRef = useRef(false)
  // The cards already graded. A key handler from the last render can still run after a save comes
  // back and before the next card is on screen; this keeps it from grading the same card again.
  const gradedRef = useRef(new Set<number>())
  const turnRef = useRef<HTMLSpanElement>(null)
  const retryRef = useRef<HTMLButtonElement>(null)
  const cardRef = useRef<HTMLButtonElement>(null)
  const doneRef = useRef<HTMLButtonElement>(null)
  const faceId = useId()
  const idsKey = ids?.join(',')

  useEffect(() => {
    let live = true
    const req = idsKey === undefined ? {} : { ids: idsKey ? idsKey.split(',').map(Number) : [] }
    void window.lc.invoke('cards:list', req).then(
      (list) => {
        if (!live) return
        setCards(list)
        setIndex(0)
        setSide('front')
        setSeenBack(false)
        setResults([])
        setSpoken('')
        gradedRef.current = new Set()
        setPhase(list.length > 0 ? 'cards' : 'empty')
      },
      () => {
        if (live) setPhase('failed')
      }
    )
    return () => {
      live = false
    }
  }, [idsKey, attempt])

  // Focus is never lost: the card has it while cards are shown, Done once the session is over,
  // and Try again when the cards couldn't be loaded.
  useEffect(() => {
    if (phase === 'cards') cardRef.current?.focus()
    else if (phase === 'summary' || phase === 'empty') doneRef.current?.focus()
    else if (phase === 'failed') retryRef.current?.focus()
  }, [phase, index])

  const card = phase === 'cards' ? cards[index] : undefined

  const flip = (): void => {
    if (!card) return
    const next: Side = side === 'front' ? 'back' : 'front'
    setSide(next)
    if (next === 'back') setSeenBack(true)
    // A screen reader hears the face that is now shown (the button's name alone only says what
    // pressing it does).
    const face = turnRef.current?.querySelector(`.flashcard-${next}`)
    if (!face) return
    const part = (selector: string): string => {
      const el = face.querySelector(selector)
      return el ? plainText(el) : ''
    }
    const exampleLabel = part('.flashcard-example > .cards-key')
    setSpoken(
      next === 'front'
        ? sentences([part('.flashcard-question')])
        : sentences([
            part('.flashcard-name'),
            part('.flashcard-statement'),
            exampleLabel && `${exampleLabel}:`,
            part('.flashcard-example > .md')
          ])
    )
  }

  /** End or Esc: the summary if anything was graded, else straight out. Not while a grade saves,
   * so its answer lands before the session closes. */
  const leave = (): void => {
    if (savingRef.current) return
    if (phase === 'cards' && results.length > 0) setPhase('summary')
    else onDone()
  }

  const grade = async (g: Grade): Promise<void> => {
    if (!card || !seenBack || savingRef.current || gradedRef.current.has(card.id)) return
    savingRef.current = true
    setSaving(true)
    setSaveFailed(false)
    try {
      const saved = await window.lc.invoke('cards:grade', { id: card.id, grade: g })
      gradedRef.current.add(card.id)
      // null: the idea was deleted meanwhile, so there is nothing to count.
      const next = saved
        ? [...results, { id: card.id, label: labelOf(card), grade: g, due: saved.due }]
        : results
      setResults(next)
      if (index + 1 < cards.length) {
        setIndex(index + 1)
        setSide('front')
        setSeenBack(false)
        setSpoken('')
      } else if (next.length > 0) setPhase('summary')
      else onDone()
    } catch {
      setSaveFailed(true)
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  // The window's keys. The listener reads the latest handler through a ref, so it always sees
  // this render's state without being added and removed on every render.
  const onKey = (e: KeyboardEvent): void => {
    const target = e.target instanceof Element ? e.target : null
    // While a modal (the ? sheet, search, the tour) is open, its keys are its own, even if focus
    // has fallen to the page behind it.
    if (document.querySelector('[aria-modal="true"]')) return
    if (isTypingTarget(target) || target?.closest('[role="dialog"]')) return
    if (e.key === 'Escape') {
      e.preventDefault()
      leave()
      return
    }
    if (phase !== 'cards') return
    if (e.key === ' ') {
      // A focused button (the card itself included) takes Space as its own click, so the card
      // turns exactly once. Only with nothing focused does the page turn the card itself.
      const onBody = !target || target === document.body || target === document.documentElement
      if (!onBody) return
      e.preventDefault()
      if (e.repeat) return
      flip()
      cardRef.current?.focus()
      return
    }
    // ⌘1 to ⌘5 open the tabs: digits with a modifier are not grades.
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const g = gradeForKey(e.key)
    if (g) {
      e.preventDefault()
      // A held digit repeats: only the first press grades.
      if (!e.repeat) void grade(g)
    }
  }
  const onKeyRef = useRef(onKey)
  useEffect(() => {
    onKeyRef.current = onKey
  })
  useEffect(() => {
    const listener = (e: KeyboardEvent): void => onKeyRef.current(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  const doneButton = (
    <button ref={doneRef} className="btn btn-primary cards-done" onClick={onDone}>
      {t('graph.cards.done')}
    </button>
  )

  let body: JSX.Element
  if (phase === 'loading')
    body = (
      <p className="loading muted" role="status">
        {t('graph.cards.loading')}
      </p>
    )
  else if (phase === 'failed')
    body = (
      <div className="cards-note">
        <p className="error-text" role="alert">
          {t('graph.cards.load_failed')}
        </p>
        <button
          ref={retryRef}
          className="btn"
          onClick={() => {
            setPhase('loading')
            setAttempt((a) => a + 1)
          }}
        >
          {t('graph.cards.retry')}
        </button>
      </div>
    )
  else if (phase === 'empty')
    body = (
      <div className="cards-note">
        <p className="cards-empty">{t('graph.cards.empty')}</p>
        {doneButton}
      </div>
    )
  else if (phase === 'summary') {
    const s = sessionSummary(results, localDate())
    body = (
      <section className="cards-summary">
        <p className="cards-score">{t('graph.cards.got_count', { got: s.got, total: s.total })}</p>
        {s.soon.length > 0 && (
          <div className="cards-soon">
            <h2 className="cards-key">{t('graph.cards.soon')}</h2>
            <ul className="cards-soon-list">
              {s.soon.map((r) => (
                <li key={r.id} className="cards-soon-row">
                  <span className="cards-soon-label">
                    <MarkdownMath markdown={r.label} inline />
                  </span>
                  <span className="cards-soon-when">
                    {t('graph.cards.back_in', {
                      days: t('graph.review_summary.days', { count: r.days })
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {doneButton}
      </section>
    )
  } else {
    const c = card!
    body = (
      <>
        <p className="cards-key cards-progress" role="status">
          {t('graph.cards.progress', { n: index + 1, total: cards.length })}
        </p>
        <button
          ref={cardRef}
          type="button"
          className="flashcard"
          data-side={side}
          aria-label={t(side === 'front' ? 'graph.cards.show_answer' : 'graph.cards.show_question')}
          aria-describedby={`${faceId}-${side}`}
          onClick={flip}
          onKeyDown={(e) => {
            // A held Return repeats the button's click: only the first press turns the card.
            if (e.key === 'Enter' && e.repeat) e.preventDefault()
          }}
        >
          <span ref={turnRef} className="flashcard-turn">
            <span
              id={`${faceId}-front`}
              className="flashcard-face flashcard-front"
              aria-hidden={side !== 'front' || undefined}
            >
              <span className="flashcard-question">
                <MarkdownMath markdown={c.front} />
              </span>
              <span className="flashcard-hint" aria-hidden="true">
                <kbd>Space</kbd>
                {t('graph.cards.show_answer')}
              </span>
            </span>
            <span
              id={`${faceId}-back`}
              className="flashcard-face flashcard-back"
              aria-hidden={side !== 'back' || undefined}
            >
              {c.name && (
                <span className="cards-key flashcard-name">
                  <MarkdownMath markdown={c.name} inline />
                </span>
              )}
              <span className="flashcard-statement">
                <MarkdownMath markdown={c.text} />
              </span>
              {c.example && (
                <span className="flashcard-example">
                  <span className="cards-key">{t('graph.cards.example')}</span>
                  <MarkdownMath markdown={c.example} />
                </span>
              )}
              <span className="flashcard-hint" aria-hidden="true">
                <kbd>Space</kbd>
                {t('graph.cards.show_question')}
              </span>
            </span>
          </span>
        </button>
        <p className="visually-hidden" aria-live="polite">
          {spoken}
        </p>
        {seenBack && (
          <div className="cards-grades">
            {GRADES.map((g) => (
              <button
                key={g.grade}
                className={g.primary ? 'btn btn-primary' : 'btn'}
                aria-keyshortcuts={g.key}
                aria-disabled={saving || undefined}
                onClick={() => void grade(g.grade)}
              >
                <kbd aria-hidden="true">{g.key}</kbd>
                {t(`graph.cards.${g.grade}`)}
              </button>
            ))}
          </div>
        )}
        {saveFailed && (
          <p className="error-text cards-save-failed" role="alert">
            {t('graph.cards.save_failed')}
          </p>
        )}
      </>
    )
  }

  return (
    <div className="cards-session">
      <header className="cards-head">
        <h1 className="cards-title">{t('graph.cards.title')}</h1>
        {phase === 'cards' && (
          <button className="btn btn-quiet cards-end" onClick={leave}>
            {t('graph.cards.end')}
          </button>
        )}
      </header>
      {body}
    </div>
  )
}
