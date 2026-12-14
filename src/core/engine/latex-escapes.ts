/**
 * Undoes a JSON accident in the teacher's tool input. When the model writes LaTeX with single
 * backslashes inside a tool call (`\to`, `\binom`, `\frac`), JSON reads `\t`, `\b`, `\f`, `\n`
 * and `\r` as escapes, so `\to` arrives as a TAB followed by "o" and `\binom` as a BACKSPACE
 * followed by "inom". This puts the backslash and its letter back, but only where the letters
 * that follow spell a LaTeX command we know.
 */

/** The control character each JSON escape produces, and the letter it swallowed. */
const SWALLOWED: Record<string, string> = {
  '\t': 't',
  '\b': 'b',
  '\f': 'f',
  '\n': 'n',
  '\r': 'r'
}

/** LaTeX commands that start with one of the swallowed letters. */
const COMMANDS = new Set(
  [
    'to times tau theta text textbf textit textrm textstyle tan tanh tfrac tbinom tilde top',
    'triangle therefore tag tt',
    'binom beta bar bf bm boldsymbol bmod bot bullet big bigg bigl bigr biggl biggr bigcup',
    'bigcap bigoplus bigotimes begin backslash because boxed breve',
    'frac forall flat fbox frown',
    'nu neq ne not notin nabla neg ni nearrow nwarrow newline nleq ngeq nmid nexists nsubseteq',
    'natural',
    'rho right rangle rceil rfloor rightarrow rightleftharpoons rvert rVert rbrace rbrack rm rule'
  ]
    .join(' ')
    .split(' ')
)

/**
 * Puts back the backslashes JSON swallowed. TAB, BACKSPACE and FORM FEED never belong in the
 * teacher's text, so they are repaired anywhere; real newlines (`\n`, `\r`) are common in prose,
 * so those are repaired only inside maths (`$…$` or `$$…$$`), or everywhere when `math` is set
 * for a field that is all LaTeX, such as expectedLatex.
 *
 * It also undoes the opposite accident: the model escapes twice, so `\le` arrives as `\\le`,
 * which LaTeX reads as a line break and the letters "le". Inside maths, two backslashes right
 * before a command's letters become one. Text with a `\begin{…}` is left alone: there a row
 * really can end right before a command.
 */
export function repairLatexEscapes(text: string, opts: { math?: boolean } = {}): string {
  let out = ''
  let inMath = false
  const rows = text.includes('\\begin{')
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\') {
      if (text[i + 1] === '\\' && !rows && (inMath || opts.math)) {
        const name = /^[A-Za-z]{2,}/.exec(text.slice(i + 2))?.[0]
        if (name) {
          out += '\\' + name
          i += 1 + name.length
          continue
        }
      }
      // A real backslash escapes the next character (\$ is a dollar sign, not a delimiter).
      out += ch + (text[i + 1] ?? '')
      i++
      continue
    }
    if (ch === '$') {
      if (text[i + 1] === '$') {
        out += '$$'
        i++
      } else out += '$'
      inMath = !inMath
      continue
    }
    const letter = SWALLOWED[ch]
    if (letter) {
      const rest = /^[A-Za-z]+/.exec(text.slice(i + 1))?.[0] ?? ''
      const isNewline = ch === '\n' || ch === '\r'
      if (rest && COMMANDS.has(letter + rest) && (!isNewline || inMath || opts.math)) {
        out += '\\' + letter + rest
        i += rest.length
        continue
      }
    }
    out += ch
  }
  return out
}
