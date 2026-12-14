/**
 * Writing the flashcard questions ("cues") in the background (flashcards design, §7.2): Haiku
 * reads ideas that have none, 40 at a time, and replies with one question each. Each idea is
 * offered once; one the rules reject keeps its name as the front of its card.
 */
import type { CardsRepo } from '../db/cards-repo'
import type { ModelBackend } from './model-backend'
import { parseCues } from '../../core/flashcards/cues'
import cuePrompt from './prompts/cue.md?raw'
import { tMain } from '../language/i18n'

export const CUE_MODEL = 'haiku'
/** Ideas per call, so each reply stays short and checkable. */
export const CUE_BATCH = 40

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim()

export class GraphCuer {
  private running: Promise<void> | null = null
  private again = false

  constructor(
    private readonly deps: { cards: CardsRepo; backend: ModelBackend; systemPrompt?: string }
  ) {}

  /**
   * Cues every idea still without one, CUE_BATCH per call. A failed call or an unreadable reply
   * throws; that batch stays unoffered for the next run.
   */
  async run(): Promise<void> {
    const { cards } = this.deps
    for (;;) {
      const batch = cards.uncued(CUE_BATCH)
      if (!batch.length) return
      const asked = new Map(batch.map((p) => [p.id, { name: p.name, text: p.text }]))
      const lines = batch.map((p) => {
        const name = p.name ? oneLine(p.name) : ''
        return `${p.id}: ${name ? `${name} | ` : ''}${oneLine(p.text)}`
      })
      const reply = await this.ask(['Ideas:', ...lines].join('\n'))
      const parsed = parseCues(reply, asked)
      // An idea edited while the model worked is not written or marked: it is asked again.
      const now = cards.ideas(batch.map((p) => p.id))
      const same = batch.filter((p) => now.get(p.id)?.text === p.text).map((p) => p.id)
      if (parsed.ok) {
        const keep = new Set(same)
        cards.setCues(new Map([...parsed.value].filter(([id]) => keep.has(id))))
      }
      // A reply that never parses would otherwise block every later idea behind this batch.
      cards.markCueTried(same)
      if (!parsed.ok) throw new Error(parsed.error)
    }
  }

  /** Starts run() unless one is going; calls during a run make it run once more after. Never rejects. */
  soon(): Promise<void> {
    if (this.running) {
      this.again = true
      return this.running
    }
    const go = async (): Promise<void> => {
      try {
        do {
          this.again = false
          await this.run()
        } while (this.again)
      } catch {
        // The batch stays unoffered; the next launch or new ideas try again.
      } finally {
        this.running = null
      }
    }
    this.running = go()
    return this.running
  }

  private async ask(text: string): Promise<string> {
    let reply = ''
    await this.deps.backend.runTurn({
      systemPrompt: this.deps.systemPrompt ?? cuePrompt,
      job: { kind: 'cue', label: tMain('main.engine.graph.job_cue') },
      text,
      images: [],
      resumeId: null,
      model: CUE_MODEL,
      effort: 'low',
      toolless: true,
      onText: (d) => (reply += d),
      onToolCall: async () => ({ text: 'No tools are available here.', isError: true })
    })
    return reply
  }
}
