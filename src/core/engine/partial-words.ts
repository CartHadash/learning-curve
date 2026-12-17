/**
 * The words of a check or question, read while its call is still streaming in (token fix round 2,
 * 2026-12-15). The words travel inside the call, whose input arrives as pieces of JSON; reading
 * them as they come lets him watch them appear, as he does with ordinary text.
 */

/** The tools whose words are shown as they stream in. */
export const WORDS_TOOLS: ReadonlySet<string> = new Set(['ask_check', 'ask_question'])

const ESCAPES: Record<string, string> = {
  '"': '"',
  '\\': '\\',
  '/': '/',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t'
}

/**
 * A JSON string from `start` (just after its opening quote): as much as has arrived, decoded,
 * where it ends (its closing quote), and whether it is whole. An escape cut off at the end is left
 * out until the rest of it comes.
 */
function readString(json: string, start: number): { text: string; end: number; whole: boolean } {
  let text = ''
  for (let i = start; i < json.length; i++) {
    const ch = json[i]
    if (ch === '"') return { text, end: i, whole: true }
    if (ch !== '\\') {
      text += ch
      continue
    }
    const next = json[i + 1]
    if (next === undefined) break
    if (next === 'u') {
      const hex = json.slice(i + 2, i + 6)
      if (hex.length < 4) break
      text += String.fromCharCode(parseInt(hex, 16))
      i += 5
      continue
    }
    text += ESCAPES[next] ?? next
    i++
  }
  return { text, end: json.length, whole: false }
}

/**
 * The value of a top-level string field in an object's JSON that may be cut off anywhere: as much
 * of it as has arrived, decoded. Null until the field's value has started, or when it is no string.
 */
export function partialField(json: string, field: string): string | null {
  let depth = 0
  /** At the top level, the next string is a key. */
  let atKey = false
  /** The key whose value comes next at the top level. */
  let key: string | null = null
  for (let i = 0; i < json.length; i++) {
    const ch = json[i]
    if (ch === '"') {
      const s = readString(json, i + 1)
      if (depth === 1 && atKey) {
        key = s.whole ? s.text : null
        atKey = false
      } else if (depth === 1 && key === field) return s.text
      if (!s.whole) return null
      i = s.end
    } else if (ch === '{' || ch === '[') {
      depth++
      if (depth === 1) atKey = ch === '{'
    } else if (ch === '}' || ch === ']') depth--
    else if (ch === ',' && depth === 1) {
      atKey = true
      key = null
    }
  }
  return null
}

/**
 * Follows the calls of one model reply as their input streams in and passes on the words of each
 * check or question whenever they grow (the whole text so far each time).
 */
export class WordsWatcher {
  private shown = new Map<string | number, string>()

  constructor(private readonly onWords?: (words: string) => void) {}

  /** `json` is all of the call's input so far; `call` tells the reply's calls apart. */
  update(call: string | number, tool: string, json: string): void {
    if (!this.onWords || !WORDS_TOOLS.has(tool)) return
    const words = partialField(json, 'words')?.trimStart()
    if (!words || words === this.shown.get(call)) return
    this.shown.set(call, words)
    this.onWords(words)
  }

  /** A new reply: its calls are counted afresh. */
  reset(): void {
    this.shown.clear()
  }
}

const sameText = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase()
const paragraphs = (s: string): string[] => s.split(/\n\s*\n/)

/**
 * The tutor's message with a check's or question's words after the text written before them, never
 * saying a paragraph twice. Some models (GPT through Codex) write the question as text and then
 * again in the call's words; one copy is enough. While the words still stream in, a last paragraph
 * that matches the start of one already written stays hidden until it says something new.
 */
export function joinWords(text: string, words: string): string {
  const said = paragraphs(text).map(sameText).filter(Boolean)
  if (said.length === 0) return words
  const parts = paragraphs(words)
  const fresh = parts.filter((part, i) => {
    const p = sameText(part)
    if (!p || said.includes(p)) return false
    return !(i === parts.length - 1 && said.some((s) => s.startsWith(p)))
  })
  const before = text.trimEnd()
  return fresh.length ? `${before}\n\n${fresh.map((p) => p.trim()).join('\n\n')}` : before
}
