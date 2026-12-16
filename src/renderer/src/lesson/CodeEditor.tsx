/**
 * The code editor in code checks (design 2026-12-02): CodeMirror 6 with the language's colours,
 * line numbers, auto-indent and Tab to indent. ⌘↵ runs the code (never Git commands). Loaded only when a code check
 * first appears, so lessons without code never pay for it.
 */
import { useEffect, useRef, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Compartment, EditorState, type Extension } from '@codemirror/state'
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  keymap,
  lineNumbers
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import {
  HighlightStyle,
  bracketMatching,
  indentOnInput,
  indentUnit,
  syntaxHighlighting
} from '@codemirror/language'
import { tags as t } from '@lezer/highlight'
import { isLanguage } from '../../../core/code/languages'
import { MODES } from './codeModes'

/** The editor mode for a language id (Python for one the registry doesn't know). */
const modeOf = (language: string): Extension => MODES[isLanguage(language) ? language : 'python']()

/** Colours from the app's own tokens, so light and dark both follow the theme. */
const colours = HighlightStyle.define([
  {
    tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.definitionKeyword],
    color: 'var(--accent)',
    fontWeight: '600'
  },
  { tag: [t.string, t.special(t.string)], color: 'var(--success)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--danger)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--muted)', fontStyle: 'italic' },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName)],
    color: 'var(--text)',
    fontWeight: '600'
  },
  { tag: [t.definition(t.variableName), t.className], color: 'var(--text)', fontWeight: '600' },
  { tag: [t.operator, t.punctuation, t.bracket], color: 'var(--text-2)' },
  { tag: [t.typeName, t.standard(t.typeName)], color: 'var(--text)', fontWeight: '600' },
  // C's #include and #define, Rust's attributes, Java's annotations.
  { tag: [t.processingInstruction, t.meta, t.macroName], color: 'var(--muted)' }
])

const look = EditorView.theme({
  '&': {
    background: 'var(--field)',
    color: 'var(--text)',
    fontSize: 'calc(13.5px * var(--ls, 1))'
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-content': {
    fontFamily: "ui-monospace, 'SF Mono', Menlo, monospace",
    caretColor: 'var(--text)'
  },
  '.cm-gutters': { background: 'var(--sheet-quiet)', color: 'var(--faint)', border: 'none' },
  '.cm-activeLine': { background: 'var(--accent-soft)' },
  '.cm-activeLineGutter': { background: 'transparent', color: 'var(--muted)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
    background: 'var(--accent-line)'
  },
  '.cm-matchingBracket': { outline: '1px solid var(--line-strong)', background: 'transparent' }
})

export default function CodeEditor({
  value,
  onChange,
  language,
  onRun,
  disabled
}: {
  value: string
  onChange: (code: string) => void
  language: string
  /** ⌘↵ in the editor. */
  onRun: () => void
  disabled: boolean
}): JSX.Element {
  const { t: tr } = useTranslation()
  const label = tr('lesson.code.editor_label')
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const mode = useRef(new Compartment())
  const editable = useRef(new Compartment())
  const labelled = useRef(new Compartment())
  // The latest handlers, so the editor (made once) always calls the current ones.
  const handlers = useRef({ onChange, onRun })
  useEffect(() => {
    handlers.current = { onChange, onRun }
  })

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          history(),
          drawSelection(),
          highlightActiveLine(),
          indentOnInput(),
          bracketMatching(),
          indentUnit.of('    '),
          syntaxHighlighting(colours),
          look,
          keymap.of([
            {
              key: 'Mod-Enter',
              run: () => {
                handlers.current.onRun()
                return true
              }
            },
            indentWithTab,
            ...defaultKeymap,
            ...historyKeymap
          ]),
          mode.current.of(modeOf(language)),
          editable.current.of(EditorView.editable.of(!disabled)),
          labelled.current.of(
            EditorView.contentAttributes.of({ 'aria-label': label, role: 'textbox' })
          ),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) handlers.current.onChange(u.state.doc.toString())
          })
        ]
      })
    })
    view.current = v
    return () => {
      v.destroy()
      view.current = null
    }
    // Made once; language, disabled, the label and outside changes to the text are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    view.current?.dispatch({
      effects: mode.current.reconfigure(modeOf(language))
    })
  }, [language])
  useEffect(() => {
    view.current?.dispatch({
      effects: editable.current.reconfigure(EditorView.editable.of(!disabled))
    })
  }, [disabled])
  useEffect(() => {
    view.current?.dispatch({
      effects: labelled.current.reconfigure(
        EditorView.contentAttributes.of({ 'aria-label': label, role: 'textbox' })
      )
    })
  }, [label])
  useEffect(() => {
    const v = view.current
    if (v && v.state.doc.toString() !== value)
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } })
  }, [value])

  return <div className="code-editor" ref={host} />
}
