import { AppMark } from '../components/AppMark'
import type { CSSProperties, JSX } from 'react'
import { useTranslation } from 'react-i18next'
import {
  PRESETS,
  PRESET_IDS,
  SAND_AMOUNTS,
  TEXT_FONTS,
  TITLE_FONTS,
  hueName,
  lookOf,
  type GradientId,
  type Look,
  type LookChoice,
  type SandId,
  type TextFontId,
  type TitleFontId
} from '../../../shared/look'
import { SettingRow } from './SettingRow'

const GRADIENTS: GradientId[] = ['plain', ...PRESET_IDS, 'own']
const TITLES = Object.keys(TITLE_FONTS) as TitleFontId[]
const TEXTS = Object.keys(TEXT_FONTS) as TextFontId[]
const SANDS = Object.keys(SAND_AMOUNTS) as SandId[]

interface Slider {
  key: keyof Look
  label: string
  shown: string
  dot: string
  track?: string
}

/**
 * A gradient as a swatch: its two hues at a strength that tells one preset from another. The same
 * in the light and dark looks, where the real backgrounds are too pale or too dark to compare.
 */
function swatch(look: Look): string {
  const c1 = (0.03 + 0.1 * look.k).toFixed(3)
  const c2 = (0.04 + 0.13 * look.k).toFixed(3)
  return `linear-gradient(158deg in oklch, oklch(0.9 ${c1} ${look.h1}), oklch(0.74 ${c2} ${look.h2}))`
}

/**
 * "Your look" (new look design 2026-12-10): the gradient, the two fonts and the sand amount. The
 * learner picks hues and a strength only; how light or dark each colour is stays the app's, so
 * text is readable whatever is picked. `onChange` gets only what changed.
 */
export function YourLook(props: {
  value: LookChoice
  onChange: (p: Partial<LookChoice>) => void
  /** Only the dot's colour, or only the rest (gradient, fonts, sand); both when left out. */
  part?: 'dot' | 'more'
}): JSX.Element {
  const { t } = useTranslation()
  const { value, onChange, part } = props
  const look = lookOf(value)
  // Plain is one flat colour: the ground it gives, light or dark as the app is now.
  const chip = (id: GradientId): string =>
    id === 'plain'
      ? `light-dark(oklch(0.945 0.014 ${value.dot}), oklch(0.195 0.013 ${value.dot}))`
      : swatch(id === 'own' ? value.own : PRESETS[id])
  // Moving a slider makes the colours his own, starting from the ones on screen.
  const own = (p: Partial<Look>): void => onChange({ gradient: 'own', own: { ...look, ...p } })
  const fontName = (id: TitleFontId | TextFontId, name: string): string =>
    id === 'system' ? t('settings.appearance.font_system') : name

  // A colour slider runs along the rainbow and says the colour's name; the strength one runs from
  // nearly grey to vivid. Each thumb is filled with what it picks.
  const hue = (key: 'h1' | 'h2', label: string): Slider => ({
    key,
    label,
    shown: t(`settings.appearance.hues.${hueName(look[key])}`),
    dot: `oklch(0.72 0.16 ${look[key]})`
  })
  const sliders: Slider[] = [
    hue('h1', t('settings.appearance.colour_1')),
    hue('h2', t('settings.appearance.colour_2')),
    {
      key: 'k',
      label: t('settings.appearance.strength'),
      shown: `${Math.round(look.k * 100)}%`,
      dot: `oklch(0.74 ${(0.02 + 0.15 * look.k).toFixed(3)} ${look.h1})`,
      track: `linear-gradient(to right in oklch, oklch(0.8 0.012 ${look.h1}), oklch(0.72 0.17 ${look.h1}))`
    }
  ]

  return (
    <>
      {part !== 'dot' && (
        <>
          <SettingRow
            title={t('settings.appearance.gradient')}
            description={t('settings.appearance.gradient_text')}
          >
            {(labelId) => (
              <div className="look-gradient">
                <div className="look-chips" role="radiogroup" aria-labelledby={labelId}>
                  {GRADIENTS.map((id) => (
                    <label
                      key={id}
                      className="look-chip"
                      data-selected={value.gradient === id}
                      title={t(`settings.appearance.gradients.${id}`)}
                      style={{ background: chip(id) }}
                    >
                      <input
                        type="radio"
                        name="look-gradient"
                        aria-label={t(`settings.appearance.gradients.${id}`)}
                        checked={value.gradient === id}
                        onChange={() => onChange({ gradient: id })}
                      />
                      {id === 'own' && (
                        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            d="M4 7h10M18 7h2M4 17h2M10 17h10"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                          />
                          <circle
                            cx="16"
                            cy="7"
                            r="2"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                          />
                          <circle
                            cx="8"
                            cy="17"
                            r="2"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                          />
                        </svg>
                      )}
                    </label>
                  ))}
                  <span className="look-chip-name" aria-hidden="true">
                    {t(`settings.appearance.gradients.${value.gradient}`)}
                  </span>
                </div>
                <div className="look-sliders">
                  {sliders.map((s) => (
                    <div key={s.key} className="look-slider">
                      <span>{s.label}</span>
                      <output aria-hidden="true">{s.shown}</output>
                      <input
                        type="range"
                        className="look-range"
                        style={
                          {
                            '--dot': s.dot,
                            ...(s.track && { '--track': s.track })
                          } as CSSProperties
                        }
                        min={0}
                        max={s.key === 'k' ? 100 : 360}
                        step={1}
                        value={s.key === 'k' ? Math.round(look.k * 100) : look[s.key]}
                        aria-label={s.label}
                        aria-valuetext={s.shown}
                        onChange={(e) => {
                          const n = Number(e.target.value)
                          own({ [s.key]: s.key === 'k' ? n / 100 : n })
                        }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </SettingRow>
        </>
      )}
      {part !== 'more' && (
        <>
          <SettingRow
            title={t('settings.appearance.dot')}
            description={t('settings.appearance.dot_text')}
          >
            {(labelId) => (
              <div className="look-dot">
                <AppMark size={30} />
                <div className="look-slider">
                  <span id={`${labelId}-hue`}>{t('settings.appearance.dot_colour')}</span>
                  <output aria-hidden="true">
                    {t(`settings.appearance.hues.${hueName(value.dot)}`)}
                  </output>
                  <input
                    type="range"
                    className="look-range"
                    style={{ '--dot': `oklch(0.71 0.16 ${value.dot})` } as CSSProperties}
                    min={0}
                    max={360}
                    step={1}
                    value={value.dot}
                    aria-labelledby={`${labelId} ${labelId}-hue`}
                    aria-valuetext={t(`settings.appearance.hues.${hueName(value.dot)}`)}
                    onChange={(e) => onChange({ dot: Number(e.target.value) })}
                  />
                </div>
              </div>
            )}
          </SettingRow>
        </>
      )}
      {part !== 'dot' && (
        <>
          <SettingRow
            title={t('settings.appearance.title_font')}
            description={t('settings.appearance.title_font_text')}
          >
            {(labelId) => (
              <div
                className="text-size language-choice look-fonts"
                role="radiogroup"
                aria-labelledby={labelId}
              >
                {TITLES.map((id) => (
                  <label
                    key={id}
                    className="text-size-option"
                    data-selected={value.titleFont === id}
                    style={{
                      fontFamily: TITLE_FONTS[id].family,
                      fontWeight: TITLE_FONTS[id].weight
                    }}
                  >
                    <input
                      type="radio"
                      name="look-title-font"
                      checked={value.titleFont === id}
                      onChange={() => onChange({ titleFont: id })}
                    />
                    {fontName(id, TITLE_FONTS[id].name)}
                  </label>
                ))}
              </div>
            )}
          </SettingRow>
          <SettingRow
            title={t('settings.appearance.text_font')}
            description={t('settings.appearance.text_font_text')}
          >
            {(labelId) => (
              <div
                className="text-size language-choice look-fonts"
                role="radiogroup"
                aria-labelledby={labelId}
              >
                {TEXTS.map((id) => (
                  <label
                    key={id}
                    className="text-size-option"
                    data-selected={value.textFont === id}
                    style={{ fontFamily: TEXT_FONTS[id].family }}
                  >
                    <input
                      type="radio"
                      name="look-text-font"
                      checked={value.textFont === id}
                      onChange={() => onChange({ textFont: id })}
                    />
                    {fontName(id, TEXT_FONTS[id].name)}
                  </label>
                ))}
              </div>
            )}
          </SettingRow>
          <SettingRow
            title={t('settings.appearance.sand')}
            description={t('settings.appearance.sand_text')}
          >
            {(labelId) => (
              <div
                className="text-size language-choice"
                role="radiogroup"
                aria-labelledby={labelId}
              >
                {SANDS.map((id) => (
                  <label key={id} className="text-size-option" data-selected={value.sand === id}>
                    <input
                      type="radio"
                      name="look-sand"
                      checked={value.sand === id}
                      onChange={() => onChange({ sand: id })}
                    />
                    {t(`settings.appearance.sand_${id}`)}
                  </label>
                ))}
              </div>
            )}
          </SettingRow>
        </>
      )}
    </>
  )
}
