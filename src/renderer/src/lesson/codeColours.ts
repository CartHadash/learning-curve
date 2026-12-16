/**
 * Colours a code block in lesson text the way the editor colours code (code languages design
 * 2026-12-15): the language's own parser marks each token with a class (`tok-keyword`,
 * `tok-string`…), which lesson.css colours from the app's tokens. Loaded with the first coloured
 * block only.
 */
import { classHighlighter, highlightTree } from '@lezer/highlight'
import type { LanguageId } from '../../../core/code/languages'
import { PARSERS } from './codeModes'

/** A stretch of the code and its token classes ('' for plain text). */
export interface Piece {
  text: string
  classes: string
}

export function colourCode(code: string, language: LanguageId): Piece[] {
  const tree = PARSERS[language].parser.parse(code)
  const pieces: Piece[] = []
  let at = 0
  highlightTree(tree, classHighlighter, (from, to, classes) => {
    if (from > at) pieces.push({ text: code.slice(at, from), classes: '' })
    pieces.push({ text: code.slice(from, to), classes })
    at = to
  })
  if (at < code.length) pieces.push({ text: code.slice(at), classes: '' })
  return pieces
}
