// Plain names for model ids that read badly as ids, so a learner sees "Gemini Helium" rather than
// "gemini-helium" (his call, 2026-12-20: names only, no descriptions). Gemini only for now; ids
// from Google's "Choosing a model" page, read 2026-12-20. Any other id is shown as it is.

const NAMES: Readonly<Record<string, string>> = {
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite',
  'gemini-helium': 'Gemini Helium',
  'gemini-4-neon': 'Gemini 4 Neon',
  'gemini-4-carbon': 'Gemini 4 Carbon'
}

/** The plain name for a model id as stored or as a provider lists it ("models/…"). */
export function modelName(model: string): string {
  const id = model.trim()
  return NAMES[id.replace(/^models\//, '')] ?? id
}
