/**
 * The visual skills (visual skills design 2026-12-10): the built-ins, shipped inside the app, and
 * his own `.md` files in a folder he can open (Build B, the way personas work). His files are read
 * fresh on every call (they are small), so an edit counts from the next visual. A broken, missing
 * or too-long file is never offered to the teacher, and a visual that names one is built with the
 * skill that covers everything, so no lesson waits on it or breaks.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  FALLBACK_VISUAL_SKILL,
  MAX_OWN_VISUAL_SKILLS,
  MAX_VISUAL_SKILL_CHARS,
  VISUAL_SKILL_FILE_ID,
  VISUAL_SKILL_IDS,
  isVisualSkillId,
  parseVisualSkill,
  type VisualSkill,
  type VisualSkillEntry,
  type VisualSkillFile,
  type VisualSkillId
} from '../../core/engine/visual-skill'
import { tEn, type TFunction } from '../../shared/i18n'
import programming from './prompts/visuals/programming.md?raw'
import howThingsWork from './prompts/visuals/how-things-work.md?raw'
import maths from './prompts/visuals/maths.md?raw'
import science from './prompts/visuals/science.md?raw'
import folderReadme from './prompts/visuals/README-for-folder.md?raw'

const TEXT: Record<VisualSkillId, string> = {
  programming,
  maths,
  science,
  'how-things-work': howThingsWork
}

/** His folder; null until the app sets it (and in tests that don't need it). */
let ownDir: string | null = null

/** Where his own skills live; set once when the app starts. */
export function setVisualSkillsFolder(dir: string | null): void {
  ownDir = dir
}

/** Makes his folder, with a README explaining the format, if either is missing. */
export function ensureVisualSkillsFolder(dir: string): void {
  mkdirSync(dir, { recursive: true })
  const readme = join(dir, 'README.md')
  if (!existsSync(readme)) writeFileSync(readme, folderReadme)
}

function builtIn(id: VisualSkillId): VisualSkill {
  const file = parseVisualSkill(id, TEXT[id])
  if (!file.ok) throw new Error(`The visual skill "${id}" can't be used: ${file.problem}`)
  return file.skill
}

/** His `.md` files, sorted, without the README or hidden files. */
function ownFiles(): string[] {
  if (!ownDir) return []
  try {
    return readdirSync(ownDir)
      .filter((f) => f.toLowerCase().endsWith('.md') && f !== 'README.md' && !f.startsWith('.'))
      .sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}

/** One of his files, checked the same way as the built-ins. */
function readOwn(file: string, t: TFunction): VisualSkillFile {
  const id = `file:${file}`
  if (!ownDir || !VISUAL_SKILL_FILE_ID.test(id))
    return { ok: false, problem: t('main.engine.visual_skills.bad_file_name') }
  try {
    const path = join(ownDir, file)
    // Far past the limit: refused without reading it all.
    if (statSync(path).size > MAX_VISUAL_SKILL_CHARS * 4)
      return { ok: false, problem: t('main.engine.visual_skills.too_long') }
    return parseVisualSkill(id, readFileSync(path, 'utf8'), t)
  } catch {
    return { ok: false, problem: t('main.engine.visual_skills.unreadable') }
  }
}

/** His files as the list shows them; usable ones past the limit carry a problem too. */
function ownEntries(t: TFunction): VisualSkillEntry[] {
  let usable = 0
  return ownFiles().map((file): VisualSkillEntry => {
    const r = readOwn(file, t)
    if (!r.ok)
      return { id: `file:${file}`, name: file, when: '', builtIn: false, problem: r.problem }
    const { id, name, when } = r.skill
    if (++usable > MAX_OWN_VISUAL_SKILLS)
      return { id, name, when, builtIn: false, problem: t('main.engine.visual_skills.too_many') }
    return { id, name, when, builtIn: false }
  })
}

/**
 * Every skill for the Settings list: built-ins first (their names and lines in his language),
 * then his files in file-name order, broken ones with the reason.
 */
export function visualSkillEntries(t: TFunction = tEn): VisualSkillEntry[] {
  const builtIns = VISUAL_SKILL_IDS.map((id): VisualSkillEntry => {
    const s = builtIn(id)
    return {
      id,
      name: t(`main.engine.visual_skills.built_in.${id}.name`, { defaultValue: s.name }),
      when: t(`main.engine.visual_skills.built_in.${id}.when`, { defaultValue: s.when }),
      builtIn: true
    }
  })
  return [...builtIns, ...ownEntries(t)]
}

/**
 * The skill with this id: a built-in, or one of his usable files. A missing, unknown or broken
 * one becomes the skill that covers everything.
 */
export function visualSkill(id: string | null | undefined): VisualSkill {
  if (isVisualSkillId(id)) return builtIn(id)
  const m = typeof id === 'string' ? VISUAL_SKILL_FILE_ID.exec(id) : null
  if (m && ownEntries(tEn).some((e) => e.id === id && !e.problem)) {
    const r = readOwn(m[1], tEn)
    if (r.ok) return r.skill
  }
  return builtIn(FALLBACK_VISUAL_SKILL)
}

/**
 * The two kinds a visual can be, and when to ask for one in colour on a canvas (2026-12-15), for
 * the teacher (visual run 1, 2026-12-15). The kind is asked
 * for in the brief, so no tool or stored field changes; the builder reads it there.
 */
export const VISUAL_KINDS = [
  '- **Hands-on**, the usual kind: he moves controls, steps through and predicts.',
  '- **Watch**: it plays a process by itself, scene by scene, with only Pause and Replay, for an idea that is a motion to follow rather than a value to try (a shape changing under a transformation, a curve drawn by a moving point, an area filling up, something passing through stages). Start the brief with "A watch:" to ask for one. He changes nothing in it, so ask your prediction before it or check after it.',
  '',
  'Either kind can be a **rich picture in colour**, for an idea that lives in colour, light or thousands of moving things: specks drifting along a field, a complex function coloured over the plane, circles turning to draw an outline, a surface in space, a flow or a heat map over a region. It costs about three times a plain visual, so write "in colour" in the brief, naming what is coloured or what moves, only where colour or motion carries the idea.'
].join('\n')

/**
 * What the teacher chooses from: one line per skill, the built-ins then his usable files (named,
 * since their ids are file names). The text only changes when his folder does, so the
 * instructions stay cached between turns.
 */
export function visualSkillLines(): string {
  const lines = VISUAL_SKILL_IDS.map((id) => `- \`${id}\`: ${builtIn(id).when}`)
  for (const e of ownEntries(tEn))
    if (!e.problem) lines.push(`- \`${e.id}\` (the learner's own skill, "${e.name}"): ${e.when}`)
  return lines.join('\n')
}
