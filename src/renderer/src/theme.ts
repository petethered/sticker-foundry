/**
 * Colors the label canvas paints with. Canvas can't read CSS custom properties cheaply on every
 * redraw, so these mirror the tokens in app.css (--cut, --ink, --mat); change both together.
 */
export const CANVAS = {
  stock: '#ffffff',
  /** The die-cut line, same as --cut. */
  cut: '#d4127a',
  /** The selected sticker's frame, same as --ink. */
  selection: '#17201c',
  /** The band along the label edges the knife stays out of (--mat at 8%). */
  edgeBand: 'rgba(38, 51, 46, 0.08)'
} as const
