import { useId, type JSX, type ReactNode } from 'react'
import { playSound } from '../sound/useSound'

/**
 * One setting (Settings tab design 2026-12-04): its name and a line on what it does at the left,
 * its control at the right. `children` gets the name's element id, so a control can be labelled
 * by the row's own name.
 */
export function SettingRow(props: {
  title: string
  description?: ReactNode
  children?: (labelId: string) => ReactNode
}): JSX.Element {
  const id = useId()
  const titleId = `${id}-title`
  const textId = `${id}-text`
  return (
    <div
      className="setting-row"
      role="group"
      aria-labelledby={titleId}
      aria-describedby={props.description ? textId : undefined}
    >
      <div className="setting-text">
        <span id={titleId} className="setting-title">
          {props.title}
        </span>
        {props.description && (
          <span id={textId} className="setting-desc">
            {props.description}
          </span>
        )}
      </div>
      {props.children && <div className="setting-control">{props.children(titleId)}</div>}
    </div>
  )
}

/** An on/off setting, drawn as a switch. */
export function Switch(props: {
  checked: boolean
  disabled?: boolean
  labelledBy: string
  onChange: (on: boolean) => void
}): JSX.Element {
  return (
    <input
      type="checkbox"
      role="switch"
      className="switch"
      aria-labelledby={props.labelledBy}
      checked={props.checked}
      disabled={props.disabled}
      onChange={(e) => {
        playSound(e.target.checked ? 'on' : 'off')
        props.onChange(e.target.checked)
      }}
    />
  )
}
