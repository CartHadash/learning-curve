import { useContext, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from './icons'
import { personaGlyph } from './glyphShapes'
import {
  EFFORTS,
  MODELS,
  type LessonOptions,
  type ModelId
} from '../../../core/lesson/lesson-options'
import { TIER_FIELD, menuModels } from '../../../core/ai/providers'
import { modelName as plainModelName } from '../../../core/ai/model-labels'
import { AiContext } from '../ai/AiContext'
import {
  isPracticeStyle,
  joinStyle,
  lessonStyle,
  practiceStyle,
  type PersonaList,
  type StyleEntry
} from '../../../core/personas/persona'
import { OptionMenu, type MenuGroup } from './menu/OptionMenu'
import type { Side } from './menu/placement'
import { UsageRing } from './UsageRing'

/**
 * Small pickers: which Claude teaches, how hard it thinks, and (where it teaches) in which
 * style. Each is the app's own OptionMenu, which opens from its pill and lists what each
 * choice trades off; the pill's tooltip says the same about the current choice. While another
 * AI teaches, the model choices are its tiers, named with the model each one uses.
 */
export function LessonOptionsPicker({
  value,
  onChange,
  disabled = false,
  personas,
  placement = 'below',
  usage = true,
  mode = 'lesson'
}: {
  value: LessonOptions
  onChange: (next: LessonOptions) => void
  disabled?: boolean
  /**
   * Offer the tutor persona too (tutor personas design 2026-12-03): where a lesson or practice
   * starts and in a lesson's message box; not where a paper is written. Broken files are left out.
   */
  personas?: PersonaList | null
  /** Which side the menus prefer to open on: above, in the lesson's message box. */
  placement?: Side
  /** Show the weekly usage ring, which asks the app for the figure; off on the tour's stage. */
  usage?: boolean
  /** A lesson offers voice and shape; practice offers marking and pace (fix round 2026-12-13). */
  mode?: 'lesson' | 'practice'
}): JSX.Element {
  const { t } = useTranslation()
  // The provider's models per tier, or null while Claude teaches (or nothing is known yet).
  const tiers = menuModels(useContext(AiContext))
  const modelName = (id: ModelId): string => {
    if (!tiers) return t(`app.models.${id}.label`)
    const field = TIER_FIELD[id]
    const tier = t(`app.models.tiers.${field}`)
    return tiers[field]
      ? t('app.models.tier_name', { tier, model: plainModelName(tiers[field]) })
      : tier
  }
  const modelNote = (id: ModelId): string =>
    tiers ? t(`app.models.tier_notes.${TIER_FIELD[id]}`) : t(`app.models.${id}.note`)
  const usable = personas?.entries.filter((e) => !e.problem) ?? []
  // A stored style of the other mode (the start screen keeps one value for both) shows the
  // default; a single style stored before the split reads as its nearest pair.
  const practice = mode === 'practice'
  const v = value.persona
  const lesson = lessonStyle(v && !isPracticeStyle(v) ? v : personas?.defaultId)
  const drill = practiceStyle(
    v && (isPracticeStyle(v) || !v.includes('|')) ? v : personas?.practiceDefaultId
  )
  const own = usable.find((e) => e.id === lesson.voice)
  // A voice that can no longer be used (its file deleted or broken) stays shown as such, so
  // picking any usable one, the default included, replaces it.
  const lost =
    personas && lesson.voice && !own
      ? {
          id: lesson.voice,
          name: t('app.options.lost', {
            name:
              personas.entries.find((e) => e.id === lesson.voice)?.name ??
              lesson.voice.replace(/^file:/, '')
          })
        }
      : null
  const voice = own ?? usable[0]
  const model = MODELS.find((m) => m.id === value.model) ?? MODELS[0]
  const effort = EFFORTS.find((e) => e.id === value.effort) ?? EFFORTS[EFFORTS.length - 1]
  const modelGroups: MenuGroup[] = [
    {
      options: MODELS.map((m) => ({
        id: m.id,
        name: modelName(m.id),
        note: modelNote(m.id),
        usage: m.usage
      }))
    }
  ]
  const effortGroups: MenuGroup[] = [
    {
      options: EFFORTS.map((o) => ({
        id: o.id,
        name: t(`app.efforts.${o.id}.label`),
        note: t(`app.efforts.${o.id}.note`)
      }))
    }
  ]
  const voiceGroups: MenuGroup[] = []
  if (lost) voiceGroups.push({ options: [{ id: lost.id, name: lost.name, disabled: true }] })
  for (const builtIn of [true, false]) {
    const options = usable
      .filter((p) => p.builtIn === builtIn)
      .map((p) => ({
        id: p.id,
        name: p.name,
        note: p.description || undefined,
        icon: <Glyph name={personaGlyph(p.id)} on={p.id === lesson.voice} />
      }))
    if (options.length)
      voiceGroups.push({ label: builtIn ? undefined : t('app.options.groups.yours'), options })
  }
  const choices = (list: StyleEntry[]): MenuGroup[] => [
    { options: list.map((e) => ({ id: e.id, name: e.name, note: e.description })) }
  ]
  const menu = (
    label: string,
    list: StyleEntry[] | undefined,
    id: string,
    pick: (id: string) => string
  ): JSX.Element | null =>
    list?.length ? (
      <OptionMenu
        label={label}
        title={list.find((e) => e.id === id)?.description}
        value={id}
        groups={choices(list)}
        disabled={disabled}
        prefer={placement}
        onChange={(next) => onChange({ ...value, persona: pick(next) })}
      />
    ) : null
  const voiceId = lost?.id ?? voice?.id ?? lesson.voice ?? ''
  return (
    <div className="lesson-options">
      <OptionMenu
        label={t('app.options.model')}
        title={modelNote(model.id)}
        value={model.id}
        groups={modelGroups}
        disabled={disabled}
        prefer={placement}
        onChange={(id) => onChange({ ...value, model: id as LessonOptions['model'] })}
      />
      {usage && <UsageRing />}
      <OptionMenu
        label={t('app.options.effort')}
        title={t(`app.efforts.${effort.id}.note`)}
        value={effort.id}
        groups={effortGroups}
        disabled={disabled}
        prefer={placement}
        onChange={(id) => onChange({ ...value, effort: id as LessonOptions['effort'] })}
      />
      {personas && drill && practice && (
        <>
          {menu(t('app.options.marker'), personas.markers, drill.marker, (m) =>
            joinStyle(m, drill.pace)
          )}
          {menu(t('app.options.pace'), personas.paces, drill.pace, (p) =>
            joinStyle(drill.marker, p)
          )}
        </>
      )}
      {personas && voice && !practice && (
        <>
          <OptionMenu
            label={t('app.options.voice')}
            title={lost ? undefined : voice.description}
            value={voiceId}
            groups={voiceGroups}
            disabled={disabled}
            prefer={placement}
            onChange={(id) => onChange({ ...value, persona: joinStyle(id, lesson.shape) })}
          />
          {menu(t('app.options.shape'), personas.shapes, lesson.shape, (sh) =>
            joinStyle(voiceId, sh)
          )}
        </>
      )}
    </div>
  )
}
