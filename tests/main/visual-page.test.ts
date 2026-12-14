import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { visualPage } from '../../src/main/engine/visual-page'
import { openVisual } from './visual-harness'

const draw = "draw: (ui) => ui.text('t', 'hello')"

describe('visualPage', () => {
  it('keeps code that mentions a closing script tag in one piece', () => {
    const v = openVisual(`
      const s = '</script><b id="leak">x</b>' + "<!-- <script>";
      visual({ compute: () => s, draw: (ui, s) => ui.text('t', s) })`)
    expect(v.document.getElementById('leak')).toBeNull()
    expect(v.text()).toContain('</script><b id="leak">x</b><!-- <script>')
    expect(v.probe.errors).toEqual([])
  })

  it('keeps css that mentions a closing style tag in one piece', () => {
    const css = '.a::after { content: "</style><i id=leak></i>" }'
    const v = openVisual(`visual({ compute: () => 1, ${draw} })`, { css })
    expect(v.document.getElementById('leak')).toBeNull()
  })

  it('escapes the title', () => {
    const html = visualPage({
      title: '</title><script>1</script> & "x"',
      code: { js: '', css: '' },
      language: 'en'
    })
    const { document } = new JSDOM(html).window
    expect(document.title).toBe('</title><script>1</script> & "x"')
  })

  it("speaks the lesson's language", () => {
    const js = `visual({ steps: [{ say: 'a' }, { say: 'b' }], compute: () => 1, ${draw} })`
    const ru = openVisual(js, { language: 'ru' })
    expect(ru.document.documentElement.lang).toBe('ru')
    expect(ru.button('Далее')).toBeTruthy()
    expect(openVisual(js).button('Next')).toBeTruthy()
  })
})
