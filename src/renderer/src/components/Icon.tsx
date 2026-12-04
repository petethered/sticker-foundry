const PATHS = {
  plus: 'M10 4.5v11M4.5 10h11',
  close: 'M5.5 5.5l9 9M14.5 5.5l-9 9',
  chevron: 'M7.5 5l5 5-5 5',
  file: 'M5.5 3.5h6l3 3v10h-9zM11.5 3.5v3h3',
  folder: 'M3.5 6V15.5h13V7.5H9.5L8 5.5H4A.5.5 0 0 0 3.5 6z',
  save: 'M4.5 3.5h9l2 2v11h-11zM7 3.5v4h6v-4M7 16.5v-5h6v5',
  rotate: 'M15.5 9.5a5.5 5.5 0 1 1-1.8-4.1M15.5 3.5v3h-3',
  'rotate-left': 'M4.5 9.5a5.5 5.5 0 1 0 1.8-4.1M4.5 3.5v3h3',
  unpin: 'M8 3.5h4l-.5 5 2.5 2.5H6l2.5-2.5zM10 11v5.5M4 4l12 12',
  warn: 'M10 3.5l7 12.5H3zM10 8.5v3.5M10 14v.01',
  cut: 'M10 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14z'
} as const

export type IconName = keyof typeof PATHS

/**
 * A thin line icon, drawn on a 20-unit grid at a 1.4 stroke so it sits with Geist at 13 px.
 * Decorative (aria-hidden): the control around it carries the label. `cut` is drawn dashed, like a
 * die-cut line.
 */
export function Icon({
  name,
  size = 16,
  className
}: {
  name: IconName
  size?: number
  className?: string
}): React.JSX.Element {
  return (
    <svg
      className={className ? `icon ${className}` : 'icon'}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={name === 'cut' ? '2.6 2' : undefined}
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
