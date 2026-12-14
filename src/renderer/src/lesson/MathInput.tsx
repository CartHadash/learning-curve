import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * A maths answer box: MathLive's editor, where he types maths the way it looks (fractions, powers,
 * roots) and the answer comes out as LaTeX. MathLive is loaded the first time a maths check appears,
 * so it never slows down the rest of the app. If it can't load, a plain LaTeX box takes its place.
 */

type MathField = HTMLElement & {
  value: string
  insert: (latex: string, options?: { insertionMode?: string; selectionMode?: string }) => boolean
  executeCommand: (command: string) => boolean
}

/** The structures behind the buttons under the box; #? is a slot he fills in. */
const SHAPES = {
  matrix: '\\begin{pmatrix}#?&#?\\\\#?&#?\\end{pmatrix}',
  column: '\\begin{pmatrix}#?\\\\#?\\\\#?\\end{pmatrix}',
  arrow: '\\vec{#?}'
} as const

/**
 * Shift+Enter starts a new line. Inside a matrix or an earlier line block it adds a row there;
 * otherwise what he has written becomes the first of aligned lines and the caret moves to the next.
 */
function newLine(field: MathField): void {
  if (field.value.includes('\\begin{') && field.executeCommand('addRowAfter')) return
  field.insert(`\\begin{aligned}${field.value}\\\\#?\\end{aligned}`, {
    insertionMode: 'replaceAll',
    selectionMode: 'placeholder'
  })
}

let loading: Promise<void> | null = null

/** Loads MathLive once. Its fonts are the KaTeX fonts the app already has, so it fetches none. */
function loadMathLive(): Promise<void> {
  loading ??= import('mathlive').then(({ MathfieldElement }) => {
    MathfieldElement.fontsDirectory = null
    MathfieldElement.soundsDirectory = null
  })
  return loading
}

export function MathInput({
  value,
  onChange,
  disabled = false,
  load = loadMathLive
}: {
  value: string
  onChange: (latex: string) => void
  disabled?: boolean
  /** How MathLive is loaded (tests pass their own). */
  load?: () => Promise<void>
}): JSX.Element {
  const { t } = useTranslation()
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const ref = useRef<MathField>(null)
  const changed = useRef(onChange)
  useEffect(() => {
    changed.current = onChange
  }, [onChange])

  useEffect(() => {
    let live = true
    load().then(
      () => live && setState('ready'),
      () => live && setState('failed')
    )
    return () => {
      live = false
    }
  }, [load])

  useEffect(() => {
    const field = ref.current
    if (state !== 'ready' || !field) return
    const onInput = (): void => changed.current(field.value ?? '')
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Enter' || !e.shiftKey || e.isComposing) return
      e.preventDefault()
      e.stopPropagation()
      newLine(field)
      onInput()
    }
    field.addEventListener('input', onInput)
    // Capture, so MathLive's own Enter handling never sees it.
    field.addEventListener('keydown', onKey, true)
    return () => {
      field.removeEventListener('input', onInput)
      field.removeEventListener('keydown', onKey, true)
    }
  }, [state])

  // Keep the editor in step when the value is changed from outside (cleared after sending).
  useEffect(() => {
    const field = ref.current
    if (state === 'ready' && field && field.value !== value) field.value = value
  }, [state, value])

  if (state === 'failed')
    return (
      <input
        className="text-answer"
        aria-label={t('lesson.answer_input.your_answer')}
        placeholder={t('lesson.answer_input.latex_placeholder')}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    )
  if (state === 'loading') return <div className="math-answer math-answer-loading" aria-hidden />
  const add = (shape: keyof typeof SHAPES): void => {
    const field = ref.current
    if (!field) return
    field.focus()
    field.insert(SHAPES[shape], { selectionMode: 'placeholder' })
    changed.current(field.value ?? '')
  }
  return (
    <div className="math-box">
      <math-field
        ref={ref}
        class="math-answer"
        aria-label={t('lesson.answer_input.your_answer')}
        math-virtual-keyboard-policy="manual"
        read-only={disabled ? '' : undefined}
      />
      {!disabled && (
        <div className="math-shapes">
          {(Object.keys(SHAPES) as (keyof typeof SHAPES)[]).map((k) => (
            <button
              key={k}
              type="button"
              className="math-shape"
              // Keep the caret in the box: a press must not take focus away first.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => add(k)}
            >
              {t(`lesson.answer_input.shape_${k}`)}
            </button>
          ))}
          <span className="math-shape-hint">{t('lesson.answer_input.new_line_hint')}</span>
        </div>
      )}
    </div>
  )
}
