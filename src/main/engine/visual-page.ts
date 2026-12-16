/**
 * Makes a finished page out of the builder's script: the app's own parts (src/visual-kit), their
 * words in the lesson's language, then the script. Everything is inside the page, so it needs
 * nothing from the app when it is opened later.
 */
import { makeI18n, type Language } from '../../shared/i18n'
import kitCss from '../../visual-kit/kit.css?raw'
import core from '../../visual-kit/core.js?raw'
import grid from '../../visual-kit/grid.js?raw'
import code from '../../visual-kit/code.js?raw'
import nodes from '../../visual-kit/nodes.js?raw'
import ask from '../../visual-kit/ask.js?raw'
import motion from '../../visual-kit/motion.js?raw'
import plot from '../../visual-kit/plot.js?raw'
import showCss from '../../visual-kit/show.css?raw'
import show from '../../visual-kit/show.js?raw'
import showField from '../../visual-kit/show-field.js?raw'
import showTurn from '../../visual-kit/show-turn.js?raw'
import show3d from '../../visual-kit/show-3d.js?raw'

/** core.js first: the others add to what it sets up. */
const KIT = [core, motion, plot, grid, code, nodes, ask]
/** The canvas and its blocks, only in a page that draws on one: show.js first. */
const CANVAS = [show, showField, showTurn, show3d]

/** Whether a script draws on a canvas (ui.canvas) or calls the canvas helpers (show.outline...). */
export const usesCanvas = (js: string): boolean =>
  /\bui\s*\.\s*canvas\b|\bshow\s*\.\s*[a-z]/.test(js)

export interface VisualCode {
  js: string
  css: string
}

export function visualPage(o: { title: string; code: VisualCode; language: Language }): string {
  const { t } = makeI18n(o.language)
  const words = {
    back: t('main.engine.visual.back'),
    next: t('main.engine.visual.next'),
    play: t('main.engine.visual.play'),
    pause: t('main.engine.visual.pause'),
    replay: t('main.engine.visual.replay'),
    progress: t('main.engine.visual.progress'),
    reset: t('main.engine.visual.reset'),
    check: t('main.engine.visual.check'),
    show_answer: t('main.engine.visual.show_answer'),
    again: t('main.engine.visual.again'),
    grid_hint: t('main.engine.visual.grid_hint'),
    cant_show: t('main.engine.visual.cant_show'),
    pick_first: t('main.engine.visual.pick_first'),
    right: t('main.engine.visual.right'),
    not_quite: t('main.engine.visual.not_quite'),
    wrong_cells: t('main.engine.visual.wrong_cells'),
    missing_cells: t('main.engine.visual.missing_cells'),
    here_it_is: t('main.engine.visual.here_it_is'),
    answer_is: t('main.engine.visual.answer_is'),
    variables: t('main.engine.visual.variables'),
    output: t('main.engine.visual.output'),
    drawing: t('main.engine.visual.drawing'),
    show: {
      strength: t('main.engine.visual.show_strength'),
      weak: t('main.engine.visual.show_weak'),
      strong: t('main.engine.visual.show_strong'),
      angle: t('main.engine.visual.show_angle')
    }
  }
  const canvas = usesCanvas(o.code.js)
  return [
    '<!doctype html>',
    `<html lang="${o.language}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(o.title)}</title>`,
    `<style>${safeCss(kitCss)}\n${canvas ? safeCss(showCss) + '\n' : ''}${safeCss(o.code.css)}</style>`,
    '</head>',
    '<body>',
    `<script>${safeScript(`window.LC = { words: ${JSON.stringify(words)} }`)}</script>`,
    ...[...KIT, ...(canvas ? CANVAS : [])].map((js) => `<script>${safeScript(js)}</script>`),
    // Its own function, so a name it chooses can't clash with the browser's or the kit's.
    `<script>;(() => {\n${safeScript(o.code.js)}\n})()</script>`,
    '</body>',
    '</html>'
  ].join('\n')
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Inside a script, `</script` ends it and `<!--` changes how the rest is read. */
const safeScript = (js: string): string =>
  js.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')

const safeCss = (css: string): string => css.replace(/<\/(style)/gi, '<\\/$1')
