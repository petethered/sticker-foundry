import { expect, test } from 'vitest'
import { buildStickers, DEFAULT_SETTINGS } from '../../src/core/sticker'
import { signedArea } from '../../src/core/geometry/contour'
import { padMask } from '../../src/core/image/finish'
import { closeMask, emptyMask, fillHoles, growMask, removeSpecks } from '../../src/core/image/mask'
import { loadSample, maskArea } from '../fixtures'

// AI-generated sticker mockups: art in a white die-cut border with a soft drop shadow,
// on a flat near-white background. The cut must hug the art plus our own rim, not the old border.
// The cut's area must match the art's own area grown by the rim. "Art" here is only clearly dark
// or colored pixels (holes filled, near parts joined), so leftover pale shadow hairlines or old
// white border inside the cut show up as extra area.
for (const name of ['cat-mockup', 'skull-hat-mockup', 'skull-glasses-mockup']) {
  test(`${name}: the cut encloses the art plus the rim and nothing else`, () => {
    const img = loadSample(name)
    const s = { ...DEFAULT_SETTINGS, heightMm: 50 }
    const pxPerMm = img.height / s.heightMm
    const strict = emptyMask(img.width, img.height)
    for (let i = 0; i < strict.data.length; i++) {
      const r = img.data[i * 4],
        g = img.data[i * 4 + 1],
        b = img.data[i * 4 + 2]
      strict.data[i] = Math.max(r, g, b) - Math.min(r, g, b) > 25 || Math.min(r, g, b) < 120 ? 1 : 0
    }
    const art = closeMask(
      fillHoles(removeSpecks(strict, s.speckMinAreaMm2 * pxPerMm * pxPerMm).mask),
      s.rimMm * pxPerMm
    )
    const expected = maskArea(growMask(padMask(art, 40), s.rimMm * pxPerMm)) / (pxPerMm * pxPerMm)
    const [st] = buildStickers(img, s)
    const cutArea = st.cutPaths.reduce((a, p) => a + Math.abs(signedArea(p)), 0)
    expect(
      cutArea / expected,
      `cut ${cutArea.toFixed(0)} mm² vs art + rim ${expected.toFixed(0)} mm²`
    ).toBeLessThan(1.03)
    expect(cutArea / expected).toBeGreaterThan(0.95)
  })
}
