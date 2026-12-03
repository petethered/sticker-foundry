import { expect, test } from 'vitest'
import { MM_PER_IN, mmToCut, mmToIn, mmToPt } from '../../src/core/units'

test('unit conversions', () => {
  expect(MM_PER_IN).toBe(25.4)
  expect(mmToIn(25.4)).toBe(1)
  expect(mmToPt(101.6)).toBeCloseTo(288, 9)
  expect(mmToCut(10)).toBeCloseTo(393.7, 1)
})
