import { expect, test } from 'vitest'
import { DEFAULT_CALIBRATION, toCommanded } from '../../src/core/printer/calibration'
import { buildCutJob, DEFAULT_CUT, jobHeader, untestedKnife } from '../../src/core/printer/cutjob'

const hex = (b: Uint8Array): string => Buffer.from(b).toString('hex')
const text = (b: Uint8Array): string => Buffer.from(b).toString('latin1')

test('header checksum matches captured CustomCUT jobs', () => {
  expect(hex(jobHeader(0x40, 2.0, 4.25))).toBe('1b2a120c4000c801a9000000000000' + '15')
  expect(hex(jobHeader(0x40, 4.0, 4.25))).toBe('1b2a120c40019001a9000000000000' + 'de')
  expect(hex(jobHeader(0x01, 3.0, 4.0))).toBe('1b2a120c01012c0190000000000000' + '22')
})

test('two-square cut (same shapes as printer-verified job 221; starts at first vertex, not mid-edge)', () => {
  const sq = (x0: number, y0: number, x1: number, y1: number) =>
    [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 }
    ].map((p) => ({ x: p.x * 0.0254, y: p.y * 0.0254 }))
  const job = buildCutJob(
    [sq(300, 300, 800, 800), sq(3000, 2700, 4000, 3700)],
    { lengthMm: 101.6, widthMm: 107.95 },
    DEFAULT_CUT
  )
  expect(hex(job.slice(0, 16))).toBe('1b2a120c40019001a9000000000000de')
  expect(text(job.slice(16))).toBe(
    'IN;SP1;US20;VS20;!FS10;US20;VS20;!FS10;PU300,300;PD800,300;PD800,800;PD300,800;PD300,300;PD320,300;SP1;US20;VS20;!FS10;PU3000,2700;PD4000,2700;PD4000,3700;PD3000,3700;PD3000,2700;PD3020,2700;PU0,0;EX;'
  )
})

test('rejects points closer than 1.27 mm to a page edge', () => {
  expect(() =>
    buildCutJob(
      [
        [
          { x: 0.5, y: 5 },
          { x: 10, y: 5 },
          { x: 10, y: 10 }
        ]
      ],
      { lengthMm: 50.8, widthMm: 107.95 },
      DEFAULT_CUT
    )
  ).toThrow(/edge/)
})

test('the edge check applies to where the knife lands, before calibration', () => {
  // target 0.23 mm inside the bottom edge band of a 32 mm page; its commanded y (31.03 mm) is past the band
  const path = [
    { x: 10, y: 10 },
    { x: 20, y: 10 },
    { x: 20, y: 30.5 },
    { x: 10, y: 30.5 }
  ]
  const job = buildCutJob(
    [path],
    { lengthMm: 32, widthMm: 107.95 },
    DEFAULT_CUT,
    DEFAULT_CALIBRATION
  )
  const c = toCommanded({ x: 20, y: 30.5 }, DEFAULT_CALIBRATION, 32)
  expect(Buffer.from(job.slice(16)).toString('latin1')).toContain(
    `PD${Math.round((c.x / 25.4) * 1000)},${Math.round((c.y / 25.4) * 1000)};`
  )
  expect(() =>
    buildCutJob(
      [
        [
          { x: 10, y: 31 },
          { x: 20, y: 31 },
          { x: 20, y: 25 }
        ]
      ],
      { lengthMm: 32, widthMm: 107.95 },
      DEFAULT_CUT,
      DEFAULT_CALIBRATION
    )
  ).toThrow(/edge/)
})

const sq10 = [
  { x: 10, y: 10 },
  { x: 20, y: 10 },
  { x: 20, y: 20 },
  { x: 10, y: 20 }
]
const page4 = { lengthMm: 101.6, widthMm: 107.95 }

test('knife settings must be whole numbers in the accepted range', () => {
  expect(() => buildCutJob([sq10], page4, { ...DEFAULT_CUT, force: 600 })).toThrow(/knife/i)
  expect(() => buildCutJob([sq10], page4, { ...DEFAULT_CUT, force: 10.5 })).toThrow(/knife/i)
  expect(() => buildCutJob([sq10], page4, { ...DEFAULT_CUT, speed: 0 })).toThrow(/knife/i)
})

test('calibration outside ±5% stretch or ±5 mm offset is refused', () => {
  expect(() =>
    buildCutJob([sq10], page4, DEFAULT_CUT, { ...DEFAULT_CALIBRATION, scaleY: 0 })
  ).toThrow(/calibration/i)
  expect(() =>
    buildCutJob([sq10], page4, DEFAULT_CUT, { ...DEFAULT_CALIBRATION, scaleX: 1.2 })
  ).toThrow(/calibration/i)
  expect(() =>
    buildCutJob([sq10], page4, DEFAULT_CUT, { ...DEFAULT_CALIBRATION, offsetXmm: 7 })
  ).toThrow(/calibration/i)
})

test('page size must be within the printer limits', () => {
  expect(() => buildCutJob([sq10], { lengthMm: 400, widthMm: 107.95 }, DEFAULT_CUT)).toThrow(
    /length/i
  )
  expect(() => buildCutJob([sq10], { lengthMm: 5, widthMm: 107.95 }, DEFAULT_CUT)).toThrow(
    /length/i
  )
  expect(() => buildCutJob([sq10], { lengthMm: 101.6, widthMm: 120 }, DEFAULT_CUT)).toThrow(
    /width/i
  )
})

test('a calibration that would command the knife off the page is refused', () => {
  const nearLeft = [
    { x: 1.27, y: 10 },
    { x: 10, y: 10 },
    { x: 10, y: 20 }
  ]
  expect(() =>
    buildCutJob([nearLeft], page4, DEFAULT_CUT, { ...DEFAULT_CALIBRATION, offsetXmm: 2 })
  ).toThrow(/off the page/i)
})

test('untestedKnife names the knife settings that differ from the observed ones', () => {
  expect(untestedKnife(DEFAULT_CUT)).toEqual([])
  expect(untestedKnife({ ...DEFAULT_CUT, force: 25, upSpeed: 30 })).toEqual(['force', 'upSpeed'])
})
