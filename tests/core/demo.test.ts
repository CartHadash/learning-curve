import { describe, expect, it } from 'vitest'
import { DEMO_CSP, MAX_VISUAL_CODE_CHARS, extractVisualCode } from '../../src/core/engine/demo'

describe('DEMO_CSP', () => {
  it('lets the page run its own inline code and nothing from outside', () => {
    expect(DEMO_CSP).toContain("default-src 'none'")
    expect(DEMO_CSP).toContain("script-src 'unsafe-inline'")
    expect(DEMO_CSP).not.toMatch(/https?:|connect-src (?!'none')/)
    // Only fonts may come from the app's own address, never scripts or data.
    expect(DEMO_CSP.match(/lc-demo:/g)).toHaveLength(1)
    expect(DEMO_CSP).toContain('font-src data: lc-demo:')
    // Opened on its own, as the hidden check does, a page is shut in as tightly as in a lesson.
    expect(DEMO_CSP).toMatch(/sandbox allow-scripts(;|$)/)
  })
})

describe('extractVisualCode', () => {
  const block = (lang: string, code: string): string => `\`\`\`${lang}\n${code}\n\`\`\`\n`
  it('takes the script and the styles out of the reply, ignoring the words around them', () => {
    const reply = `Here:\n${block('js', 'visual({})')}and\n${block('css', '.a{}')}Done.`
    expect(extractVisualCode(reply)).toEqual({ js: 'visual({})', css: '.a{}' })
  })
  it('needs a script, but no styles', () => {
    expect(extractVisualCode(block('javascript', 'visual({})'))).toEqual({
      js: 'visual({})',
      css: ''
    })
    expect(extractVisualCode('I cannot do that.')).toBeNull()
    expect(extractVisualCode(block('css', '.a{}'))).toBeNull()
    expect(extractVisualCode(block('js', '  '))).toBeNull()
    expect(extractVisualCode('```js\nvisual({ cut off')).toBeNull()
  })
  it('takes the longest script when there are several', () => {
    const reply = block('js', 'const a = 1') + block('js', 'visual({ compute: () => 1 })')
    expect(extractVisualCode(reply)?.js).toBe('visual({ compute: () => 1 })')
  })
  it('refuses a script over the limit', () => {
    expect(extractVisualCode(block('js', 'x'.repeat(MAX_VISUAL_CODE_CHARS + 1)))).toBeNull()
  })
})
