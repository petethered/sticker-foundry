import type { CSSProperties, ReactNode } from 'react'
import { Icon } from './Icon'

export function Row({
  label,
  children,
  hint
}: {
  label: string
  children: ReactNode
  hint?: ReactNode
}): React.JSX.Element {
  return (
    <label className="row">
      <span className="row-label">{label}</span>
      <span className="row-control">{children}</span>
      {hint && <span className="row-hint">{hint}</span>}
    </label>
  )
}

export function Slider({
  value,
  min,
  max,
  step,
  onChange,
  format,
  name
}: {
  value: number
  min: number
  max: number
  step: number
  onChange: (v: number) => void
  format: (v: number) => string
  name: string
}): React.JSX.Element {
  // how far along the track the value sits, for the magenta fill up to the thumb
  const fill = {
    '--fill': `${max > min ? ((value - min) / (max - min)) * 100 : 0}%`
  } as CSSProperties
  return (
    <>
      <input
        type="range"
        data-setting={name}
        min={min}
        max={max}
        step={step}
        value={value}
        style={fill}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <output className="value">{format(value)}</output>
    </>
  )
}

export function Select<T extends string>({
  value,
  options,
  onChange,
  name,
  disabled
}: {
  value: T
  options: [T, string][]
  onChange: (v: T) => void
  name?: string
  disabled?: boolean
}): React.JSX.Element {
  return (
    <select
      data-setting={name}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as T)}
    >
      {options.map(([v, label]) => (
        <option key={v} value={v}>
          {label}
        </option>
      ))}
    </select>
  )
}

export function Section({
  title,
  children,
  open = true
}: {
  title: string
  children: ReactNode
  open?: boolean
}): React.JSX.Element {
  return (
    <details className="section" open={open}>
      <summary>
        <Icon name="chevron" size={14} className="section-chevron" />
        <span className="section-title">{title}</span>
      </summary>
      <div className="section-body">{children}</div>
    </details>
  )
}
