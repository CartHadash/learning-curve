import {
  Children,
  isValidElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type ReactNode
} from 'react'
import { useTranslation } from 'react-i18next'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkMath from 'remark-math'
import remarkGfm from 'remark-gfm'
import rehypeKatex from 'rehype-katex'
import { Diagram } from './Diagram'
import { PlotBlock } from '../plot/PlotBlock'
import { rehypeWordSpans } from './wordSpans'
import { repairTableLines } from './tableLines'
import { dollarMath } from '../../../core/engine/math-delimiters'
import { Glyph } from '../components/icons'
import { languageOfFence, type LanguageId } from '../../../core/code/languages'

/** The colourer, loaded with the first block in a language the app knows. */
type Colours = typeof import('./codeColours')
let colours: Colours | null = null
let coloursLoading: Promise<Colours> | null = null

// Broken LaTeX shows as its source in the muted colour instead of crashing the page.
const katexOptions = {
  throwOnError: false,
  strict: 'ignore' as const,
  errorColor: 'var(--text-muted)'
}

const linkComponent: Components['a'] = ({ href, children }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
)

/** A fenced ```mermaid block becomes a diagram and ```plot a graph; other code stays as it was. */
const preComponent: Components['pre'] = ({ children }) => {
  const child = Children.toArray(children)[0]
  if (isValidElement<{ className?: string; children?: ReactNode }>(child)) {
    const { className, children: code } = child.props
    if (className?.split(' ').includes('language-mermaid'))
      return <Diagram source={String(code).trim()} />
    if (className?.split(' ').includes('language-plot'))
      return <PlotBlock source={String(code).trim()} />
    const fence = /(?:^|\s)language-(\S+)/.exec(className ?? '')?.[1]
    const language = languageOfFence(fence)
    if (language && typeof code === 'string')
      return (
        <CodeBlock language={language.id} code={code} className={className}>
          {children}
        </CodeBlock>
      )
  }
  return <CodeBlock>{children}</CodeBlock>
}

/** How long the tick stays after a copy. */
const COPIED_MS = 1600

/**
 * A fenced code block with a quiet copy button in its top right corner. It copies the code as
 * written (read from the block itself, so word-by-word spans while a reply streams don't matter).
 * A block in a language the app knows is coloured as the editor colours it (2026-12-15).
 */
function CodeBlock({
  children,
  language,
  code,
  className
}: {
  children?: ReactNode
  language?: LanguageId
  code?: string
  className?: string
}): JSX.Element {
  const { t } = useTranslation()
  const pre = useRef<HTMLPreElement>(null)
  const [copied, setCopied] = useState(false)
  const [colourer, setColourer] = useState(colours)
  useEffect(() => {
    if (!language || colourer) return
    let live = true
    coloursLoading ??= import('./codeColours')
    void coloursLoading.then((m) => {
      colours = m
      if (live) setColourer(m)
    })
    return () => {
      live = false
    }
  }, [language, colourer])
  const pieces = useMemo(
    () => (colourer && language && code !== undefined ? colourer.colourCode(code, language) : null),
    [colourer, language, code]
  )
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])

  async function copy(): Promise<void> {
    const code = pre.current?.querySelector('code') ?? pre.current
    const text = (code?.textContent ?? '').replace(/\n$/, '')
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      // The clipboard refused (no focus or no permission): nothing to show, he can select it.
    }
  }

  const label = copied ? t('lesson.code.copied') : t('lesson.code.copy')
  return (
    <div className="md-code">
      <pre ref={pre}>
        {pieces ? (
          <code className={className}>
            {pieces.map((p, i) =>
              p.classes ? (
                <span key={i} className={p.classes}>
                  {p.text}
                </span>
              ) : (
                p.text
              )
            )}
          </code>
        ) : (
          children
        )}
      </pre>
      <button
        type="button"
        className="icon-button md-code-copy"
        data-copied={copied || undefined}
        aria-label={label}
        title={label}
        onClick={() => void copy()}
      >
        <Glyph name={copied ? 'check' : 'copy'} size={14} />
      </button>
    </div>
  )
}

/** Teacher text: Markdown with LaTeX ($…$ and $$…$$) typeset by KaTeX. */
export function MarkdownMath({
  markdown,
  inline = false,
  newFrom
}: {
  markdown: string
  /** Render without paragraph wrappers, e.g. inside an option label. */
  inline?: boolean
  /** While a reply streams: words from this offset on fade in (motion design 2026-12-03). */
  newFrom?: number
}): JSX.Element {
  const components: Components = inline
    ? { a: linkComponent, p: ({ children }: { children?: ReactNode }) => <>{children}</> }
    : { a: linkComponent, pre: preComponent }
  const body = (
    <ReactMarkdown
      remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkMath]}
      rehypePlugins={
        newFrom === undefined
          ? [[rehypeKatex, katexOptions]]
          : [
              [rehypeWordSpans, { from: newFrom }],
              [rehypeKatex, katexOptions]
            ]
      }
      components={components}
    >
      {repairTableLines(dollarMath(markdown))}
    </ReactMarkdown>
  )
  return inline ? <span className="md md-inline">{body}</span> : <div className="md">{body}</div>
}
