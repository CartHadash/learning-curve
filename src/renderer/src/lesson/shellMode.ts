/**
 * A small terminal-command mode for the code editor (Git answers). Written here on CodeMirror's
 * own StreamLanguage, so it needs no new package: the first word of a command is a keyword,
 * `-x` and `--flag` options are names, quoted text is a string and `#` starts a comment.
 */
import { StreamLanguage, type StreamParser } from '@codemirror/language'

interface ShellState {
  /** True until the first word of the current command has been read. */
  commandStart: boolean
}

const parser: StreamParser<ShellState> = {
  name: 'shell',
  startState: () => ({ commandStart: true }),
  token(stream, state) {
    if (stream.sol()) state.commandStart = true
    if (stream.eatSpace()) return null
    if (stream.match('#')) {
      stream.skipToEnd()
      return 'comment'
    }
    const quote = stream.peek()
    if (quote === '"' || quote === "'") {
      stream.next()
      let escaped = false
      for (let ch = stream.next(); ch !== undefined; ch = stream.next()) {
        if (ch === quote && !escaped) break
        escaped = !escaped && ch === '\\' && quote === '"'
      }
      state.commandStart = false
      return 'string'
    }
    // A pipe, a && or a ; starts the next command.
    if (stream.match(/^(&&|\|\||[|;])/)) {
      state.commandStart = true
      return 'operator'
    }
    if (stream.match(/^--?[A-Za-z0-9][\w-]*/)) {
      state.commandStart = false
      return 'attributeName'
    }
    if (stream.match(/^[^\s|;&"'#]+/)) {
      const first = state.commandStart
      state.commandStart = false
      return first ? 'keyword' : null
    }
    stream.next()
    return null
  },
  languageData: { commentTokens: { line: '#' } }
}

export const shell = (): StreamLanguage<ShellState> => StreamLanguage.define(parser)
