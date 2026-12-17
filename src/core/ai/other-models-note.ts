/**
 * A fixed paragraph added to the end of the system prompt for every model that isn't Claude
 * (ChatGPT through Codex, and OpenAI-compatible services). The prompts were written against
 * Claude's habits; GPT models differ in a few that show on screen: they announce tool calls in a
 * message first (Codex's own instructions ask for that), write maths as \( \) and \[ \], and send
 * null for optional fields. The app also repairs each of these (joinWords, dollarMath,
 * tidyToolArgs); this note keeps them from happening in the first place. Claude's prompt is left
 * byte-identical, so its cache is untouched.
 */
export const OTHER_MODELS_NOTE = [
  'How to write in this app (these rules come before any general habit of yours):',
  'Write text only for the learner. Never announce or describe what you are about to do, and send no message before a tool call just to say you are making it.',
  'When a tool has a `words` field, everything the learner reads at that point goes in it, and nowhere in your text as well.',
  'Write maths in LaTeX between single dollars inline and double dollars for display; never use \\( \\) or \\[ \\].',
  'Leave out an optional tool field you are not using; never send null.'
].join(' ')

export function withOtherModelsNote(systemPrompt: string): string {
  return `${systemPrompt}\n\n${OTHER_MODELS_NOTE}`
}
