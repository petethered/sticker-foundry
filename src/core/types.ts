export type Pt = { x: number; y: number }
/** A closed polygon; the last point implicitly joins the first. */
export type Path = Pt[]
export type Rgba = { width: number; height: number; data: Uint8ClampedArray }
/** One byte per pixel: 1 inside, 0 outside. */
export type Mask = { width: number; height: number; data: Uint8Array }
