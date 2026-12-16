import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { CheckKind } from '../../../core/types'
import { Slider } from '../components/Slider'
import { DictationDot } from '../dictation/DictationDot'
import { MarkdownMath } from './MarkdownMath'
import { MathInput } from './MathInput'

/**
 * The answer controls shared by check cards and practice problems: options for multiple choice,
 * the maths editor, or a text box, plus the confidence bar.
 */
export function AnswerInput({
  kind,
  options,
  name,
  choice,
  onChoice,
  text,
  onText,
  disabled,
  hideSuggestions = false
}: {
  kind: CheckKind
  options?: string[]
  /** Groups the radio buttons (unique per card). */
  name: string
  choice: number | null
  onChoice: (i: number) => void
  text: string
  onText: (t: string) => void
  disabled: boolean
  /** The question card draws its own chips (several may be chosen), so these stay hidden. */
  hideSuggestions?: boolean
}): JSX.Element {
  const { t } = useTranslation()
  return (
    <>
      {kind === 'choice' && (
        <div className="options" role="radiogroup" aria-label={t('lesson.answer_input.options')}>
          {options?.map((o, i) => (
            <label key={i} className="option" data-selected={choice === i}>
              <input
                type="radio"
                name={name}
                checked={choice === i}
                disabled={disabled}
                onChange={() => onChoice(i)}
              />
              <span className="option-letter">{String.fromCharCode(65 + i)}</span>
              <MarkdownMath markdown={o} inline />
            </label>
          ))}
        </div>
      )}

      {kind === 'question' && !hideSuggestions && options && options.length > 0 && (
        <div className="suggestions">
          {options.map((o, i) => (
            <button key={i} className="chip" disabled={disabled} onClick={() => onText(o)}>
              {o}
            </button>
          ))}
        </div>
      )}

      {kind === 'math' && <MathInput value={text} onChange={onText} disabled={disabled} />}

      {(kind === 'explain' || kind === 'question') && (
        <span className="dictate-wrap">
          <textarea
            className="text-answer"
            aria-label={t('lesson.answer_input.your_answer')}
            placeholder={
              kind === 'explain'
                ? t('lesson.answer_input.explain_placeholder')
                : t('lesson.answer_input.reply_placeholder')
            }
            value={text}
            disabled={disabled}
            rows={3}
            onChange={(e) => onText(e.target.value)}
          />
          {!disabled && <DictationDot text={text} onText={onText} corner />}
        </span>
      )}
    </>
  )
}

/**
 * How sure he is, as a bar from 0 to 100% in 10% steps. It starts unset, drawn as an empty
 * track, so leaving it alone is a real "skip" rather than a silent 50%. Clicking or dragging
 * anywhere sets it; arrow keys nudge it; Clear unsets it again.
 */
export function ConfidenceSlider({
  value,
  onChange,
  disabled
}: {
  value: number | null
  onChange: (v: number | null) => void
  disabled: boolean
}): JSX.Element {
  const { t } = useTranslation()
  const set = value !== null
  const shown = value ?? 50
  const pick = (raw: string): void => onChange(Math.round(Number(raw) / 10) * 10)
  return (
    <div className="confidence" data-set={set || undefined}>
      <Slider
        className="confidence-range"
        tone="confidence"
        min={0}
        max={100}
        step={10}
        value={shown}
        disabled={disabled}
        aria-label={t('lesson.confidence.label')}
        aria-valuetext={set ? `${value}%` : t('lesson.confidence.not_set')}
        fill={set ? shown / 100 : 0}
        onChange={(e) => pick(e.target.value)}
        // A click on the middle of an unset bar doesn't change its value, so onChange alone
        // would miss it.
        onClick={(e) => pick(e.currentTarget.value)}
      />
      <span className="confidence-value" aria-hidden="true">
        {set ? `${value}%` : t('lesson.confidence.how_sure')}
      </span>
      {set && !disabled && (
        <button type="button" className="link-button" onClick={() => onChange(null)}>
          {t('lesson.confidence.clear')}
        </button>
      )}
    </div>
  )
}
