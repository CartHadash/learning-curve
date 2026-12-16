/**
 * Each registered language's CodeMirror language (core/code/languages.ts lists the languages):
 * the code editor's mode, and the parser that colours code blocks in lesson text. Loaded only
 * with the editor or the first coloured block, so lessons without code never pay for it.
 */
import { LanguageSupport, StreamLanguage, type Language } from '@codemirror/language'
import { python, pythonLanguage } from '@codemirror/lang-python'
import { SQLite, sql } from '@codemirror/lang-sql'
import { cpp, cppLanguage } from '@codemirror/lang-cpp'
import { java, javaLanguage } from '@codemirror/lang-java'
import { javascript, javascriptLanguage, typescriptLanguage } from '@codemirror/lang-javascript'
import { rust, rustLanguage } from '@codemirror/lang-rust'
import { csharp } from '@codemirror/legacy-modes/mode/clike'
import type { LanguageId } from '../../../core/code/languages'
import { shell } from './shellMode'

const sqlite = sql({ dialect: SQLite, upperCaseKeywords: true })
const shellLanguage = shell()
const csharpLanguage = StreamLanguage.define(csharp)

/** The editor's mode for each language. */
export const MODES: Record<LanguageId, () => LanguageSupport | Language> = {
  python: () => python(),
  sql: () => sqlite,
  git: () => shellLanguage,
  c: () => cpp(),
  cpp: () => cpp(),
  csharp: () => new LanguageSupport(csharpLanguage),
  java: () => java(),
  javascript: () => javascript(),
  typescript: () => javascript({ typescript: true }),
  rust: () => rust()
}

/** The parser that colours a block of this language in lesson text. */
export const PARSERS: Record<LanguageId, Language> = {
  python: pythonLanguage,
  sql: sqlite.language,
  git: shellLanguage,
  c: cppLanguage,
  cpp: cppLanguage,
  csharp: csharpLanguage,
  java: javaLanguage,
  javascript: javascriptLanguage,
  typescript: typescriptLanguage,
  rust: rustLanguage
}
