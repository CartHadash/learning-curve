/**
 * The setup side of a turn (first-run setup design 2026-12-04, §3): the prompt, the header each
 * turn starts with, and the answers to `note_profile` and `setup_done`. Every save goes straight
 * to the profile row, so a conversation cut off half-way loses nothing.
 */
import type { ProfileRepo } from '../db/profile-repo'
import type { PersonaLibrary } from '../engine/personas'
import type { ValidatedCall } from '../../core/engine/validate-tools'
import {
  emptyProfile,
  liveSubjects,
  mergeProfile,
  type Profile,
  type ProfilePatch
} from '../../core/profile/profile'
import type { Session } from '../../core/types'
import { LANGUAGES, RESOURCES, type Language } from '../../shared/i18n'
import setupPrompt from '../engine/prompts/setup.md?raw'
import { withWriting } from '../engine/writing'

export interface SetupTools {
  systemPrompt: string
  header(s: Session): string
  context(): { subjects: number; personaIds: readonly string[] }
  /**
   * Answers `note_profile` (saved at once) and `setup_done`. Finishing is handed back as `finish`,
   * for the runner to call only once the turn is saved: a turn that fails after `setup_done` must
   * leave setup unfinished, or the next launch would skip it with no summary card ever shown.
   * `refresh` marks a `note_profile` saved after the card was shown (a correction): once the turn
   * is saved, the profile is applied and the card drawn again, exactly as after `setup_done`.
   */
  handle(call: ValidatedCall, s: Session): { text: string; finish?: () => void; refresh?: true }
}

/**
 * The language a setup conversation was started in. Its title was written in that language when
 * it was made (`createSetup`), so it still says so after he switches the app's language.
 */
export function setupLanguage(s: Session): Language {
  const found = LANGUAGES.find(
    (l) => RESOURCES[l.id].translation.main.engine.setup.title === s.title
  )
  return found?.id ?? 'en'
}

/**
 * What setup still needs before `setup_done` can be called, in one line ('' when nothing is). Only
 * a subject is required (design §3); everything else is optional, so it is never listed as a gap
 * to fill, which would push the conversation towards an interrogation.
 */
export function stillUnknown(p: Profile): string {
  return liveSubjects(p).length ? '' : 'Still needed before setup_done: at least one subject.'
}

export function makeSetupTools(deps: {
  profile: ProfileRepo
  personas: PersonaLibrary
  /** True for a setup he asked to go through again (Settings), so a profile already exists. */
  isRerun: (sessionId: string) => boolean
  /** A library file's name, for the header's list of files added during setup. */
  fileName?: (fileId: number) => string | null
}): SetupTools {
  const usable = (): Array<{ id: string; name: string; description: string }> =>
    deps.personas.list().filter((p) => !p.problem)

  const current = (): Profile => deps.profile.get()?.profile ?? emptyProfile()

  /** Setup conversations whose setup_done was saved while the app has been open. */
  const finished = new Set<string>()
  /**
   * Whether this conversation's summary card has been shown. The first setup's card shows once its
   * profile is finished ('setup'; 'existing' only ever comes from a finished rerun or the migration).
   * A rerun starts from a finished profile, so its card counts only once it has finished itself.
   */
  const cardShown = (s: Session): boolean => {
    if (finished.has(s.id)) return true
    const origin = deps.profile.get()?.origin
    return !deps.isRerun(s.id) && (origin === 'setup' || origin === 'existing')
  }

  /**
   * Merges and saves, keeping the origin it had (a new row is in progress). Finishing makes it
   * 'setup', except on an install from before setup (a rerun there): it stays 'existing', which
   * keeps its catalogue seeding at launch and its IB features.
   */
  const save = (patch: ProfilePatch, finished = false): Profile => {
    const stored = deps.profile.get()
    const merged = mergeProfile(stored?.profile ?? emptyProfile(), patch)
    const kept = stored?.origin ?? 'in-progress'
    deps.profile.save(merged, finished && kept !== 'existing' ? 'setup' : kept)
    return merged
  }

  return {
    systemPrompt: withWriting(setupPrompt),

    header(s) {
      const lines: string[] = []
      // The first turn of a Claude conversation (or one that had to start again from the
      // transcript) is told who it is talking to.
      if (s.sdkSessionId === null) {
        lines.push(`The learner's language: ${setupLanguage(s)}.`)
        if (deps.isRerun(s.id)) {
          // The summary is left out: it would only repeat the rest, worded for the teacher.
          const known: Partial<Profile> = { ...current() }
          delete known.summary
          lines.push(
            `Here is what you already know about them, as JSON: ${JSON.stringify(known)}. Ask what has changed.`
          )
        }
      }
      // Files he dropped in during setup, with their ids, so Claude can link each to its subject
      // with note_profile (the message he sends names the file only). Local to this prompt: no
      // name ever reaches the usage report.
      const files = current().files
      if (files.length) {
        const rows = files.map((f) => {
          const name = deps.fileName?.(f.fileId) ?? 'a file'
          const linked = f.subject ? `subject: ${f.subject}` : 'not linked to a subject yet'
          return `- file ${f.fileId}: ${name} (${linked})`
        })
        lines.push(
          `Files they added during setup (link one to its subject with note_profile, by file id):\n${rows.join('\n')}`
        )
      }
      const list = usable()
        .map((p) => `- ${p.id}: ${p.name}. ${p.description}`.trim())
        .join('\n')
      lines.push(`The tutoring styles (persona ids) you can suggest:\n${list}`)
      return lines.join('\n')
    },

    context() {
      return {
        subjects: liveSubjects(current()).length,
        personaIds: usable().map((p) => p.id)
      }
    },

    handle(call, s) {
      switch (call.name) {
        case 'note_profile': {
          // The language they are talking in is theirs: it is saved with what they said.
          const correction = cardShown(s)
          const saved = save({ ...call.args, language: setupLanguage(s) })
          const left = stillUnknown(saved)
          return {
            text: left ? `Saved. ${left}` : 'Saved.',
            ...(correction ? { refresh: true as const } : {})
          }
        }
        case 'setup_done': {
          const { summary } = call.args
          return {
            text: 'Saved. Show nothing more; the summary card is on screen.',
            finish: () => {
              save({ summary }, true)
              finished.add(s.id)
            }
          }
        }
        default:
          throw new Error(`${call.name} is not a setup tool`)
      }
    }
  }
}
