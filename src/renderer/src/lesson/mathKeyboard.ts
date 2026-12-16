/**
 * The matrix-and-vectors tab of MathLive's on-screen keyboard (the one behind the keyboard icon in
 * a maths answer box), added after its own four tabs.
 */

import type { TFunction } from '../../../shared/i18n'

/** One key of MathLive's on-screen keyboard (the part used here; see mathlive's virtual-keyboard). */
type Keycap = {
  latex?: string
  insert?: string
  label?: string
  command?: string
  tooltip?: string
  class?: string
  width?: 0.5 | 1 | 1.5 | 2
}

/** A tab of MathLive's on-screen keyboard. */
export type KeyboardTab = {
  label: string
  labelClass: string
  tooltip: string
  id: string
  rows: (Keycap | string)[][]
}

/** MathLive's on-screen keyboard, shared by every maths box in the window. */
type VirtualKeyboard = { layouts: readonly (string | KeyboardTab)[] }

/** The keyboard's own tabs, as MathLive ships them: 123, ∞≠∈, abc and αβγ. */
const BUILT_IN_TABS = ['numeric', 'symbols', 'alphabetic', 'greek'] as const

/**
 * The structures he can't type with a plain keyboard; #? is a slot he fills in. They live in their
 * own tab of the on-screen keyboard, after MathLive's four, each key showing what it puts in.
 */
const SHAPES = {
  matrix2: '\\begin{pmatrix}#?&#?\\\\#?&#?\\end{pmatrix}',
  matrix3: '\\begin{pmatrix}#?&#?&#?\\\\#?&#?&#?\\\\#?&#?&#?\\end{pmatrix}',
  column2: '\\begin{pmatrix}#?\\\\#?\\end{pmatrix}',
  column3: '\\begin{pmatrix}#?\\\\#?\\\\#?\\end{pmatrix}',
  arrow: '\\vec{#?}',
  arrowLong: '\\overrightarrow{#?}'
} as const

/** A key's words are HTML to MathLive: words go in as text. */
const plain = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The matrix-and-vectors tab of the on-screen keyboard, in his language. */
export function vectorTab(t: TFunction): KeyboardTab {
  const shape = (k: keyof typeof SHAPES, tooltip: string, width?: 1.5): Keycap => ({
    latex: SHAPES[k],
    class: 'small',
    tooltip: plain(tooltip),
    ...(width ? { width } : {})
  })
  const action = (command: string, words: string): Keycap => ({
    label: plain(words),
    command,
    class: 'action small',
    width: 1.5
  })
  return {
    id: 'lc-vectors',
    label: '(&#8942;)',
    labelClass: 'MLK__tex-math',
    tooltip: plain(t('lesson.answer_input.vectors_tab')),
    rows: [
      [
        shape('matrix2', t('lesson.answer_input.shape_matrix'), 1.5),
        shape('matrix3', t('lesson.answer_input.shape_matrix'), 1.5),
        '[separator-5]',
        shape('column2', t('lesson.answer_input.shape_column')),
        shape('column3', t('lesson.answer_input.shape_column')),
        '[separator-5]',
        shape('arrow', t('lesson.answer_input.shape_arrow')),
        shape('arrowLong', t('lesson.answer_input.shape_arrow'))
      ],
      [
        action('addRowAfter', t('lesson.answer_input.add_row')),
        action('addColumnAfter', t('lesson.answer_input.add_column')),
        '[separator-5]',
        { latex: '\\cdot', tooltip: plain(t('lesson.answer_input.dot_product')) },
        { latex: '\\times', tooltip: plain(t('lesson.answer_input.cross_product')) },
        '[separator-5]',
        {
          latex: '\\left|#?\\right|',
          class: 'small',
          tooltip: plain(t('lesson.answer_input.magnitude'))
        },
        { latex: '\\hat{#?}', class: 'small', tooltip: plain(t('lesson.answer_input.unit_vector')) }
      ]
    ]
  }
}

/** Puts the matrix-and-vectors tab into the on-screen keyboard (again when his language changes). */
export function fitKeyboard(t: TFunction): void {
  const keyboard = (window as { mathVirtualKeyboard?: VirtualKeyboard }).mathVirtualKeyboard
  if (keyboard) keyboard.layouts = [...BUILT_IN_TABS, vectorTab(t)]
}
