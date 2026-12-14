import { useEffect, useRef, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Slider } from '../components/Slider'
import {
  DEFAULT_VIEW,
  LADDERS,
  type GraphViewSettings,
  type ShownSlider
} from '../../../core/graph/view-settings'

const valueText = (v: number): string => `${v}×`

/**
 * The graph's View settings, cut down on 2026-12-06 to what he uses: what to group by, the two
 * switches, name size and one Spacing slider. Each slider walks a fixed ladder of steps (the
 * default in the middle); changes are reported at once.
 */
export function ViewPanel({
  value,
  onChange,
  onReset,
  onClose
}: {
  value: GraphViewSettings
  onChange: (next: GraphViewSettings) => void
  /** Also called when everything is reset to the defaults (his dragged dots let go too). */
  onReset?: () => void
  onClose: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    first.current?.focus()
  }, [])
  const set = <K extends keyof GraphViewSettings>(key: K, v: GraphViewSettings[K]): void =>
    onChange({ ...value, [key]: v })

  const slider = (key: ShownSlider): JSX.Element => {
    const ladder = LADDERS[key]
    let idx = ladder.indexOf(value[key])
    if (idx < 0) idx = ladder.indexOf(DEFAULT_VIEW[key])
    const label = t(`graph.view.${key}`)
    return (
      <div className="view-row" key={key}>
        <label htmlFor={`view-${key}`} className="view-label">
          {label}
        </label>
        <Slider
          id={`view-${key}`}
          className="view-range"
          min={0}
          max={ladder.length - 1}
          step={1}
          value={idx}
          aria-valuetext={valueText(ladder[idx])}
          onChange={(e) => set(key, ladder[Number(e.target.value)] as never)}
        />
        <span className="view-value" aria-hidden="true">
          {valueText(ladder[idx])}
        </span>
      </div>
    )
  }
  const check = (key: 'regions' | 'areaNames'): JSX.Element => (
    <label className="view-check" key={key}>
      <input type="checkbox" checked={value[key]} onChange={(e) => set(key, e.target.checked)} />
      {t(`graph.view.${key}`)}
    </label>
  )

  return (
    <div
      className="view-panel"
      role="dialog"
      aria-label={t('graph.view.title')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <div className="view-row view-group-by" role="group" aria-labelledby="view-groupby">
        <span className="view-label" id="view-groupby">
          {t('graph.view.groupBy')}
        </span>
        <span className="view-seg">
          {(['area', 'lesson'] as const).map((w, i) => (
            <button
              key={w}
              ref={i === 0 ? first : undefined}
              type="button"
              className="view-seg-btn"
              aria-pressed={value.groupBy === w}
              onClick={() => set('groupBy', w)}
            >
              {t(`graph.view.group_${w}`)}
            </button>
          ))}
        </span>
      </div>
      {check('regions')}
      {check('areaNames')}
      {slider('labelSize')}
      {slider('spacing')}
      <button
        type="button"
        className="btn view-reset"
        onClick={() => {
          onChange({ ...DEFAULT_VIEW })
          onReset?.()
        }}
      >
        {t('graph.view.reset')}
      </button>
    </div>
  )
}
