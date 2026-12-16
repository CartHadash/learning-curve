import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  MAX_OWN_VISUAL_SKILLS,
  MAX_VISUAL_SKILL_CHARS,
  isStoredVisualSkillId,
  parseVisualSkill
} from '../../src/core/engine/visual-skill'
import {
  ensureVisualSkillsFolder,
  setVisualSkillsFolder,
  visualSkill,
  visualSkillEntries,
  visualSkillLines
} from '../../src/main/engine/visual-skills'
import { buildSystemPrompt } from '../../src/main/engine/build-system-prompt'
import { makeI18n } from '../../src/shared/i18n'

let dir: string
const put = (name: string, text: string): void => writeFileSync(join(dir, name), text)
const skill = (name: string, when = 'scales, chords and rhythm.'): string =>
  `---\nname: ${name}\nwhen: ${when}\n---\n\nShow a keyboard and let the learner press keys.`

beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'lc-visual-skills-')), 'visual-skills')
  ensureVisualSkillsFolder(dir)
  setVisualSkillsFolder(dir)
})
afterEach(() => {
  setVisualSkillsFolder(null)
  rmSync(join(dir, '..'), { recursive: true, force: true })
})

describe('his own visual skills', () => {
  it('makes the folder with a README, which is never listed', () => {
    expect(existsSync(join(dir, 'README.md'))).toBe(true)
    expect(visualSkillEntries().filter((e) => !e.builtIn)).toEqual([])
  })

  it('lists a valid file after the built-ins and offers it to the teacher', () => {
    put('music.md', skill('Music theory'))
    const entries = visualSkillEntries()
    expect(entries.slice(0, 4).every((e) => e.builtIn)).toBe(true)
    expect(entries[4]).toEqual({
      id: 'file:music.md',
      name: 'Music theory',
      when: 'scales, chords and rhythm.',
      builtIn: false
    })
    expect(visualSkillLines()).toContain(
      '- `file:music.md` (the learner\'s own skill, "Music theory"): scales'
    )
    expect(buildSystemPrompt()).toContain('`file:music.md`')
    const s = visualSkill('file:music.md')
    expect(s.id).toBe('file:music.md')
    expect(s.body).toContain('keyboard')
    expect(isStoredVisualSkillId(s.id)).toBe(true)
  })

  it('shows a broken or too-long file with its reason, and never offers it', () => {
    put('broken.md', '---\nname: Broken\n---\n\nNo when line.')
    put('long.md', skill('Long') + 'x'.repeat(MAX_VISUAL_SKILL_CHARS))
    put('plain.md', 'Just some notes, no header.')
    const mine = visualSkillEntries().filter((e) => !e.builtIn)
    expect(mine.map((e) => [e.id, e.problem])).toEqual([
      ['file:broken.md', expect.stringContaining('“when”')],
      ['file:long.md', expect.stringContaining('12,000')],
      ['file:plain.md', expect.stringContaining('no name')]
    ])
    expect(visualSkillLines()).not.toContain('file:')
  })

  it('a visual naming a broken, missing or unsafe file is built with How things work', () => {
    put('broken.md', '---\nname: Broken\n---\n\nNo when line.')
    for (const id of ['file:broken.md', 'file:gone.md', 'file:../secret.md', 'file:README.md'])
      expect(visualSkill(id).id).toBe('how-things-work')
  })

  it('refuses a file name that would read badly in the teacher’s list', () => {
    put('odd`name.md', skill('Odd'))
    const [e] = visualSkillEntries().filter((x) => !x.builtIn)
    expect(e.problem).toMatch(/Rename this file/)
    expect(visualSkillLines()).not.toContain('Odd')
  })

  it('checks the name and the when line for length', () => {
    expect(parseVisualSkill('file:a.md', skill('N'.repeat(61)))).toMatchObject({ ok: false })
    expect(parseVisualSkill('file:a.md', skill('A', 'w'.repeat(301)))).toMatchObject({ ok: false })
  })

  it('offers the teacher at most 12 of his files and says why the rest are left out', () => {
    for (let i = 0; i < MAX_OWN_VISUAL_SKILLS + 2; i++)
      put(`s${String(i).padStart(2, '0')}.md`, skill(`Skill ${i}`))
    const mine = visualSkillEntries().filter((e) => !e.builtIn)
    expect(mine.filter((e) => !e.problem)).toHaveLength(MAX_OWN_VISUAL_SKILLS)
    expect(mine.at(-1)!.problem).toMatch(/12 of your skills/)
    expect(visualSkill(mine.at(-1)!.id).id).toBe('how-things-work')
    expect(visualSkillLines().split('\n')).toHaveLength(4 + MAX_OWN_VISUAL_SKILLS)
  })

  it('writes the list in Russian, built-ins and problems alike', () => {
    put('broken.md', '---\nname: Broken\n---\n\nNo when line.')
    const entries = visualSkillEntries(makeI18n('ru').t)
    expect(entries[1].name).toBe('Математика')
    expect(entries[4].problem).toContain('when')
    expect(entries[4].problem).not.toMatch(/[A-Za-z]{5,}/)
  })

  it('with no folder set, only the built-ins exist', () => {
    setVisualSkillsFolder(null)
    expect(visualSkillEntries()).toHaveLength(4)
    expect(visualSkill('file:music.md').id).toBe('how-things-work')
  })
})
