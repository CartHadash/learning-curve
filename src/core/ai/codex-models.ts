/**
 * The models a ChatGPT sign-in offers, read from the list Codex keeps for it
 * (`<CODEX_HOME>/models_cache.json`, refreshed by Codex from OpenAI; no secrets in it). With
 * nothing chosen in Settings, each lesson tier runs one of them, so the lesson menu names a real
 * model and Quick, Standard and Careful differ where the plan allows (2026-12-17: every tier ran
 * Codex's default before).
 */
import type { TierModels } from './providers'

export interface CodexModel {
  slug: string
  /** As OpenAI words it, e.g. "Fast and affordable model for easier tasks." */
  description: string
}

/** The models Codex lists for this sign-in, its own first choice first; [] when unknown. */
export function listedCodexModels(cache: unknown): CodexModel[] {
  const models = (cache as { models?: unknown } | null)?.models
  if (!Array.isArray(models)) return []
  return models
    .filter(
      (m): m is { slug: string; description?: unknown; priority?: unknown } =>
        typeof m === 'object' &&
        m !== null &&
        typeof (m as { slug?: unknown }).slug === 'string' &&
        (m as { visibility?: unknown }).visibility === 'list'
    )
    .sort((a, b) => num(a.priority) - num(b.priority))
    .map((m) => ({
      slug: m.slug,
      description: typeof m.description === 'string' ? m.description : ''
    }))
}

/**
 * What each blank tier runs: Standard and Careful the first listed (Codex's own pick), Quick the
 * first one OpenAI calls fast that isn't a legacy model, else the same. All blank when unknown,
 * which leaves the choice to Codex as before.
 */
export function codexTierDefaults(list: readonly CodexModel[]): TierModels {
  const first = list[0]?.slug ?? ''
  const fast = list.find(
    (m) => /\b(fast|quick|light)/i.test(m.description) && !/legacy/i.test(m.description)
  )
  return { quick: fast?.slug ?? first, standard: first, careful: first }
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : Number.MAX_SAFE_INTEGER
}
