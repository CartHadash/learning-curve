// Short plain labels for models whose cost or fit isn't obvious from the id, so a learner picking
// a model can see which one to use. Gemini only for now: Google's "Choosing a model" and pricing
// pages, read 2026-12-20 (Helium and 3.5 Flash-Lite are on the free tier; Neon and Carbon are not).

export type ModelLabel = 'free_best' | 'free_light' | 'paid_key'

const LABELS: Readonly<Record<string, ModelLabel>> = {
  'gemini-helium': 'free_best',
  'gemini-3.5-flash-lite': 'free_light',
  'gemini-4-neon': 'paid_key',
  'gemini-4-carbon': 'paid_key'
}

/** The label for a model id as stored or as a provider lists it ("models/…"), or null. */
export function modelLabel(model: string): ModelLabel | null {
  return LABELS[model.trim().replace(/^models\//, '')] ?? null
}
