import { useContext, useLayoutEffect, useRef, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Glyph } from './icons'
import { personaGlyph, roleGlyph, styleGlyph, type GlyphName } from './glyphShapes'
import { Meter } from './Meter'
import {
  EFFORTS,
  MODELS,
  type EffortId,
  type LessonOptions,
  type ModelId
} from '../../../core/lesson/lesson-options'
import { TIER_FIELD, menuModels } from '../../../core/ai/providers'
import { modelName as plainModelName } from '../../../core/ai/model-labels'
import { AiContext } from '../ai/AiContext'
import {
  builtInRole,
  isPracticeStyle,
  isProjectRole,
  joinStyle,
  lessonStyle,
  practiceStyle,
  projectRole,
  roleValue,
  type ProjectRoleId,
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
  /**
   * A lesson offers voice and shape; practice offers marking and pace (fix round 2026-12-13); a
   * project offers one role and no shape (project roles design 2026-12-21).
   */
  mode?: 'lesson' | 'practice' | 'project'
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
  // On the pill, the tier word can drop out when the row runs short, leaving the model's name.
  const modelShown = (id: ModelId): ReactNode => {
    const full = modelName(id)
    const field = TIER_FIELD[id]
    const plain = tiers?.[field] ? plainModelName(tiers[field]) : ''
    if (!plain || !full.endsWith(plain) || full === plain) return full
    return (
      <>
        <span className="pill-tier">{full.slice(0, -plain.length)}</span>
        {plain}
      </>
    )
  }
  const modelNote = (id: ModelId): string =>
    tiers ? t(`app.models.tier_notes.${TIER_FIELD[id]}`) : t(`app.models.${id}.note`)
  const usable = personas?.entries.filter((e) => !e.problem) ?? []
  // A stored style of the other mode (the start screen keeps one value for both) shows the
  // default; a single style stored before the split reads as its nearest pair.
  const practice = mode === 'practice'
  const project = mode === 'project'
  const v = value.persona
  // A built-in project role belongs to projects only; his own file alone is a voice or a role.
  const role = builtInRole(v) !== null
  const lesson = lessonStyle(v && !isPracticeStyle(v) && !role ? v : personas?.defaultId)
  const drill = practiceStyle(
    v && !role && (isPracticeStyle(v) || !v.includes('|')) ? v : personas?.practiceDefaultId
  )
  const job = projectRole(v && isProjectRole(v) ? v : personas?.projectDefaultId)
  // The voice (or, in a project, his file as its role) this row shows.
  const shownFile = project ? job.file : lesson.voice
  const own = usable.find((e) => e.id === shownFile)
  // A voice that can no longer be used (its file deleted or broken) stays shown as such, so
  // picking any usable one, the default included, replaces it.
  const lost =
    personas && shownFile && !own
      ? {
          id: shownFile,
          name: t('app.options.lost', {
            name:
              personas.entries.find((e) => e.id === shownFile)?.name ??
              shownFile.replace(/^file:/, '')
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
  // A project's roles: the four built-ins, then his own files, which work as a role on their own.
  const roleGroups: MenuGroup[] = []
  if (lost && project)
    roleGroups.push({ options: [{ id: lost.id, name: lost.name, disabled: true }] })
  const jobId = lost?.id ?? (job.role ? roleValue(job.role) : (job.file ?? ''))
  roleGroups.push({
    options: (personas?.roles ?? []).map((r) => ({
      id: roleValue(r.id as ProjectRoleId),
      name: r.name,
      note: r.description,
      icon: <Glyph name={roleGlyph(r.id)} on={r.id === job.role} />
    }))
  })
  const mine = usable
    .filter((p) => !p.builtIn)
    .map((p) => ({
      id: p.id,
      name: p.name,
      note: p.description || undefined,
      icon: <Glyph name={roleGlyph(p.id)} on={p.id === job.file} />
    }))
  if (mine.length) roleGroups.push({ label: t('app.options.groups.yours'), options: mine })
  const jobTitle = lost
    ? undefined
    : job.role
      ? personas?.roles.find((r) => r.id === job.role)?.description
      : own?.description
  const choices = (list: StyleEntry[]): MenuGroup[] => [
    { options: list.map((e) => ({ id: e.id, name: e.name, note: e.description })) }
  ]
  const quiet = (name: GlyphName): JSX.Element => <Glyph name={name} size={13} />
  const menu = (
    label: string,
    list: StyleEntry[] | undefined,
    id: string,
    pick: (id: string) => string
  ): JSX.Element | null =>
    list?.length ? (
      <OptionMenu
        icon={quiet(styleGlyph(id))}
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
  const row = useRef<HTMLDivElement>(null)
  // One line, always (his words, 2026-12-21): when the row runs short, the gaps tighten first,
  // then the model drops its tier word. Words are never cut.
  const fitKey = [mode, value.model, value.effort, value.persona, personas?.entries.length, !!tiers]
  useLayoutEffect(() => {
    const el = row.current
    if (!el) return
    const fit = (): void => {
      for (const f of ['0', '1', '2']) {
        el.dataset.fit = f
        if (el.scrollWidth <= el.clientWidth + 1) return
      }
    }
    fit()
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit)
    watch?.observe(el)
    void document.fonts?.ready.then(fit)
    return () => watch?.disconnect()
    // fitKey lists what changes the row's words
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, fitKey)
  return (
    <div className="lesson-options" ref={row}>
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
      {personas && project && (
        <OptionMenu
          icon={quiet(job.role ? roleGlyph(job.role) : 'persona-own')}
          label={t('app.options.role')}
          title={jobTitle}
          value={jobId}
          groups={roleGroups}
          disabled={disabled}
          prefer={placement}
          onChange={(id) => onChange({ ...value, persona: id })}
        />
      )}
      {personas && voice && !practice && !project && (
        <>
          <OptionMenu
            icon={quiet(personaGlyph(voiceId))}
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
      <OptionMenu
        icon={<Meter level={model.usage} />}
        shown={modelShown(model.id)}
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
        icon={<Meter level={EFFORT_LEVEL[effort.id]} />}
        label={t('app.options.effort')}
        title={t(`app.efforts.${effort.id}.note`)}
        value={effort.id}
        groups={effortGroups}
        disabled={disabled}
        prefer={placement}
        onChange={(id) => onChange({ ...value, effort: id as LessonOptions['effort'] })}
      />
    </div>
  )
}

/** How hard each effort thinks, as the effort pill's meter shows it. */
const EFFORT_LEVEL: Record<EffortId, 1 | 2 | 3> = { low: 1, medium: 2, high: 3 }
