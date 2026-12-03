import { useEffect, useRef } from 'react'
import type { Rgba } from '../../../core/types'

/** A sticker raster scaled into a small square. */
export function Thumb({ raster, size = 44 }: { raster: Rgba; size?: number }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = c.height = size * dpr
    const g = c.getContext('2d')!
    const src = document.createElement('canvas')
    src.width = raster.width
    src.height = raster.height
    src
      .getContext('2d')!
      .putImageData(
        new ImageData(new Uint8ClampedArray(raster.data), raster.width, raster.height),
        0,
        0
      )
    const s = (size * dpr) / Math.max(raster.width, raster.height)
    g.clearRect(0, 0, c.width, c.height)
    g.drawImage(
      src,
      (c.width - raster.width * s) / 2,
      (c.height - raster.height * s) / 2,
      raster.width * s,
      raster.height * s
    )
  }, [raster, size])
  return <canvas ref={ref} className="thumb" style={{ width: size, height: size }} />
}
