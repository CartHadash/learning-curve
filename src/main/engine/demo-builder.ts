/**
 * Builds a visual the teacher asked for (visual skills design 2026-12-10): a toolless call writes a
 * script, the app makes a page of it with its own parts, and the page is tried out of sight. A
 * page with problems goes back once with the list; after that the card says it couldn't be made.
 * Runs in the background, after the turn.
 */
import type { SessionsRepo } from '../db/sessions-repo'
import { BackendError, type ModelBackend } from './model-backend'
import { extractVisualCode } from '../../core/engine/demo'
import type { Demo, Session } from '../../core/types'
import type { Language } from '../../shared/i18n'
import type { TurnUpdate } from '../../shared/ipc'
import { tMain } from '../language/i18n'
import { visualPage } from './visual-page'
import { visualPrompt } from './visual-prompt'
import { visualSkill } from './visual-skills'

/** Pages need real code, so visuals use the teaching model, not the cheapest one. */
export const DEMO_MODEL = 'sonnet'

const NO_SCRIPT = 'The reply had no complete script in a ```js block.'

/** The call itself got no answer (offline, a usage limit): nothing is wrong with the visual. */
class NoAnswer extends Error {}

export class DemoBuilder {
  /** Being built now, so a second press on Try again starts nothing. */
  private readonly building = new Set<string>()
  /** Visuals made with a plan, waiting their turn. */
  private waiting: string[] = []
  private working = false
  /** The app is closing: what isn't finished waits for the next time it is open. */
  private closed = false

  constructor(
    private readonly deps: {
      repo: SessionsRepo
      backend: ModelBackend
      emit: (u: TurnUpdate) => void
      /** Tries a finished page out of sight; gives its problems, or none. */
      check: (html: string, facts: number) => Promise<string[]>
      /** The language the kit's own words are in. */
      language: () => Language
    }
  ) {}

  async build(demoId: string): Promise<void> {
    const { repo } = this.deps
    const demo = repo.getDemo(demoId)
    if (this.closed || !demo || demo.status !== 'pending' || this.building.has(demoId)) return
    this.building.add(demoId)
    try {
      const html = await this.make(demo)
      if (html) repo.updateDemo(demoId, { status: 'done', html })
      else repo.updateDemo(demoId, { status: 'error', error: tMain('main.engine.demo.failed') })
    } catch (e) {
      if (this.closed) return
      // Not in the lesson yet, so there is no card to press Try again on: it waits, with the rest
      // of the plan's visuals, and the next saved turn asks for them again.
      const now = repo.getDemo(demoId)
      if (e instanceof NoAnswer && now?.nodeId && now.shownSeq === null) {
        this.waiting = []
        return
      }
      repo.updateDemo(demoId, { status: 'error', error: tMain('main.engine.demo.failed') })
    } finally {
      this.building.delete(demoId)
    }
    this.show(demoId)
  }

  /** Starts nothing more. Call it when the app is quitting, before the running calls are ended. */
  close(): void {
    this.closed = true
  }

  /** Builds a plan's visuals one at a time, in order, however each one goes. */
  queue(demoIds: readonly string[]): void {
    this.waiting.push(...demoIds.filter((id) => !this.waiting.includes(id)))
    void this.work()
  }

  private async work(): Promise<void> {
    if (this.working) return
    this.working = true
    try {
      for (let id = this.waiting.shift(); id; id = this.waiting.shift()) await this.build(id)
    } finally {
      this.working = false
    }
  }

  /** His Try again on a visual that couldn't be made. */
  async retry(demoId: string): Promise<void> {
    if (this.deps.repo.getDemo(demoId)?.status !== 'error') return
    this.deps.repo.updateDemo(demoId, { status: 'pending' })
    this.show(demoId)
    await this.build(demoId)
  }

  /** The finished page, or null when neither try worked or the visual is gone. */
  private async make(demo: Demo): Promise<string | null> {
    const request = this.request(demo)
    let text = request
    for (const last of [false, true]) {
      const reply = await this.ask(demo, text)
      // A deleted lesson or an undone turn took the visual with it: spend nothing more.
      if (!this.deps.repo.getDemo(demo.id)) return null
      const code = extractVisualCode(reply)
      const html = code
        ? visualPage({ title: demo.title, code, language: this.deps.language() })
        : null
      const problems = html ? await this.deps.check(html, demo.facts?.length ?? 0) : [NO_SCRIPT]
      if (!problems.length) return html
      if (last || !this.deps.repo.getDemo(demo.id)) return null
      text = [
        request,
        '\nYou already wrote this visual, and the app tried it. It had these problems:',
        ...problems.map((p) => `- ${p}`),
        code ? `\nYour script:\n\`\`\`js\n${code.js}\n\`\`\`` : '',
        code?.css ? `\`\`\`css\n${code.css}\n\`\`\`` : '',
        '\nFind the cause of each problem, mend it, and reply with the whole script again.'
      ].join('\n')
    }
    return null
  }

  private async ask(demo: Demo, text: string): Promise<string> {
    let reply = ''
    try {
      await this.deps.backend.runTurn({
        systemPrompt: visualPrompt(visualSkill(demo.skill)),
        job: { kind: 'demo', label: tMain('main.engine.demo.job') },
        text,
        images: [],
        resumeId: null,
        model: DEMO_MODEL,
        toolless: true,
        onText: (d) => (reply += d),
        onToolCall: async () => ({ text: 'No tools are available here.', isError: true })
      })
    } catch (e) {
      // Stop, pressed on this job, means this visual isn't wanted.
      if (e instanceof BackendError && e.code === 'stopped') throw e
      throw new NoAnswer('', { cause: e })
    }
    return reply
  }

  private request(demo: Demo): string {
    const { repo } = this.deps
    const session = repo.getSession(demo.sessionId)
    const lesson = repo.listMessages(demo.sessionId).find((m) => m.seq === demo.shownSeq)?.markdown
    return [
      `Lesson goal: ${session?.goal ?? ''}`,
      ...(demo.nodeId ? planLines(session, demo.nodeId) : []),
      lesson ? `\nThe lesson text the visual sits under:\n${lesson}` : '',
      `\nTitle: ${demo.title}`,
      `\nWhat the teacher wants it to do:\n${demo.brief}`,
      demo.facts?.length
        ? `\nFacts it must get right, each with a test:\n${demo.facts.map((f) => `- ${f}`).join('\n')}`
        : ''
    ].join('\n')
  }

  /** Tells the window how the visual stands now; nothing if it is gone. */
  private show(demoId: string): void {
    const demo = this.deps.repo.getDemo(demoId)
    if (demo) this.deps.emit({ sessionId: demo.sessionId, kind: 'demo', data: demo })
  }
}

/** Where a planned visual belongs, since it is made before the lesson has any text on it. */
function planLines(session: Session | null, nodeId: string): string[] {
  const lines: string[] = []
  if (session?.plan?.length)
    lines.push(
      '\nThe lesson plan:',
      ...session.plan.map(
        (n) => `- ${n.title}${n.id === nodeId ? ' (this visual is for this step)' : ''}`
      )
    )
  const strands = session?.probe?.strands ?? []
  if (strands.length)
    lines.push(
      '\nWhat the learner knew before the lesson:',
      ...strands.map((s) => {
        const wrong = s.misconceptions.length
          ? ` Mistaken ideas: ${s.misconceptions.join('; ')}.`
          : ''
        return `- ${s.name}. Solid: ${s.floor} Shaky: ${s.ceiling}${wrong}`
      })
    )
  return lines
}
