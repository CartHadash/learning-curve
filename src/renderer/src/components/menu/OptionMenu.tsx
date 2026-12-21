import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Popover } from './Popover'
import { playSound } from '../../sound/useSound'
import type { Side } from './placement'
import { stepFeedback, useWheelStep } from '../useWheelStep'

export interface MenuOption {
  id: string
  name: string
  note?: string
  disabled?: boolean
  usage?: 1 | 2 | 3
  /** A small icon before the name (the personas have one each). */
  icon?: React.ReactNode
}
export interface MenuGroup {
  label?: string
  options: MenuOption[]
}

interface Props {
  label: string
  value: string
  groups: MenuGroup[]
  onChange: (id: string) => void
  disabled?: boolean
  prefer?: Side
  title?: string
  /** A quiet glyph or meter before the word on the pill (option row 2026-12-21). */
  icon?: React.ReactNode
  /** What the pill shows, when it differs from the option's name in the menu. */
  shown?: React.ReactNode
}

const TYPEAHEAD_MS = 500

/** The app's own listbox: a pill that opens a menu growing out of it. Focus stays on the list;
 *  the active option is announced through aria-activedescendant. Escape and outside clicks are
 *  Popover's business, so this component never closes itself on them. */
export function OptionMenu({
  label,
  value,
  groups,
  onChange,
  disabled,
  prefer = 'below',
  title,
  icon,
  shown
}: Props): React.ReactElement {
  const { t } = useTranslation()
  const uid = useId()
  const pill = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const glide = useRef<HTMLDivElement>(null)
  const glideShown = useRef(false)
  const typed = useRef<{ text: string; timer: ReturnType<typeof setTimeout> | undefined }>({
    text: '',
    timer: undefined
  })
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState('')
  const [shownValue, setShownValue] = useState(value)
  const [swapped, setSwapped] = useState(false)

  if (shownValue !== value) {
    setShownValue(value)
    setSwapped(true)
  }

  const all = useMemo(() => groups.flatMap((g) => g.options), [groups])
  const enabled = useMemo(() => all.filter((o) => !o.disabled), [all])
  const chosen = all.find((o) => o.id === value)
  const domId = (id: string): string => `${uid}-${id}`

  const openMenu = (): void => {
    if (disabled || open) return
    setActive(chosen && !chosen.disabled ? chosen.id : (enabled[0]?.id ?? ''))
    glideShown.current = false
    playSound('soft')
    setOpen(true)
  }
  const close = (): void => setOpen(false)
  const pick = (o: MenuOption): void => {
    if (o.disabled) return
    close()
    pill.current?.focus()
    onChange(o.id)
  }

  // The soft highlight follows the active option; its first placement is not animated.
  useLayoutEffect(() => {
    const g = glide.current
    const o = active ? document.getElementById(domId(active)) : null
    if (!open || !g || !o) return
    if (!glideShown.current) g.style.transition = 'none'
    g.style.height = `${o.offsetHeight}px`
    g.style.transform = `translateY(${o.offsetTop}px)`
    if (!glideShown.current) {
      void g.offsetHeight
      g.style.transition = ''
      glideShown.current = true
    }
    o.scrollIntoView?.({ block: 'nearest' })
    // domId depends only on uid
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active])

  const move = (to: MenuOption | undefined): void => {
    if (to) setActive(to.id)
  }
  const step = (dir: 1 | -1): void => {
    const i = enabled.findIndex((o) => o.id === active)
    move(enabled[Math.max(0, Math.min(enabled.length - 1, i + dir))])
  }

  // Scrolling over the closed pill steps to the option before or after the chosen one, skipping
  // disabled ones and crossing groups; at either end nothing happens. Clicking still opens it.
  useWheelStep(
    pill,
    (dir) => {
      if (open) return
      const i = enabled.findIndex((o) => o.id === value)
      // A chosen option that is gone or disabled: down goes to the first, up to the last.
      const to = i < 0 ? enabled[dir > 0 ? 0 : enabled.length - 1] : enabled[i + dir]
      if (!to) return
      stepFeedback()
      onChange(to.id)
    },
    !disabled
  )

  const onListKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') return // Popover closes and refocuses the pill
    if (e.key === 'ArrowDown') step(1)
    else if (e.key === 'ArrowUp') step(-1)
    else if (e.key === 'Home') move(enabled[0])
    else if (e.key === 'End') move(enabled[enabled.length - 1])
    else if (e.key === 'Enter' || (e.key === ' ' && !typed.current.text)) {
      const o = enabled.find((x) => x.id === active)
      if (o) pick(o)
    } else if (e.key === 'Tab') {
      // The list lives in a portal at the end of the document; put focus back on the pill and
      // let Tab carry on from there.
      close()
      pill.current?.focus()
      return
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      clearTimeout(typed.current.timer)
      typed.current.text += e.key.toLowerCase()
      typed.current.timer = setTimeout(() => {
        typed.current.text = ''
      }, TYPEAHEAD_MS)
      const text = typed.current.text
      move(enabled.find((o) => o.name.toLowerCase().startsWith(text)))
    } else return
    e.preventDefault()
  }

  const onPillKey = (e: React.KeyboardEvent): void => {
    if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault()
      openMenu()
    }
  }

  return (
    <>
      <button
        ref={pill}
        type="button"
        className="pill-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={chosen ? `${label}: ${chosen.name}` : label}
        title={title}
        disabled={disabled}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onPillKey}
        // A held Space would otherwise click on release and toggle the menu shut again.
        onKeyUp={(e) => {
          if (e.key === ' ') e.preventDefault()
        }}
      >
        {icon ? (
          <span className="pill-button-icon" aria-hidden>
            {icon}
          </span>
        ) : null}
        <span key={value} className="pill-button-text" data-swap={swapped ? '' : undefined}>
          {shown ?? chosen?.name ?? ''}
        </span>
        <span className="pill-button-chevron" data-open={open ? '' : undefined} aria-hidden />
      </button>
      <Popover
        anchor={pill}
        open={open}
        prefer={prefer}
        onClose={close}
        onPlaced={() => list.current?.focus({ preventScroll: true })}
        label={label}
        className="menu-options"
      >
        <div
          ref={list}
          role="listbox"
          aria-label={label}
          aria-activedescendant={active ? domId(active) : undefined}
          tabIndex={-1}
          className="menu-option-list"
          onKeyDown={onListKey}
        >
          <div ref={glide} className="menu-option-glide" aria-hidden />
          {groups.map((g, gi) => {
            const options = g.options.map((o) => (
              <div
                key={o.id}
                id={domId(o.id)}
                role="option"
                aria-selected={o.id === value}
                aria-disabled={o.disabled ? true : undefined}
                className="menu-option"
                data-active={o.id === active ? '' : undefined}
                onMouseMove={() => !o.disabled && active !== o.id && setActive(o.id)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
              >
                <span className="menu-option-check" aria-hidden>
                  {o.id === value ? (
                    <svg viewBox="0 0 12 12" width="12" height="12">
                      <path
                        d="M2.5 6.4 5 8.8 9.6 3.4"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : null}
                </span>
                {o.icon ? <span className="menu-option-icon">{o.icon}</span> : null}
                <span className="menu-option-body">
                  <span className="menu-option-name">{o.name}</span>
                  {o.note ? <span className="menu-option-note">{o.note}</span> : null}
                </span>
                {o.usage ? (
                  <>
                    <span className="usage-ticks" data-level={o.usage} aria-hidden>
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="visually-hidden">{t(`app.options.usage_${o.usage}`)}</span>
                  </>
                ) : null}
              </div>
            ))
            return g.label ? (
              <div key={gi} role="group" aria-label={g.label} className="menu-option-group">
                <div role="presentation" className="menu-option-heading" aria-hidden>
                  {g.label}
                </div>
                {options}
              </div>
            ) : (
              <div key={gi} role="group" className="menu-option-group">
                {options}
              </div>
            )
          })}
        </div>
      </Popover>
    </>
  )
}
