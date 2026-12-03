// Generates build/icon-src/icon.svg: the Sticker Foundry app icon.
// A white die-cut sticker (magenta cut line, peeling corner) carrying a forge flame, on a dark slate tile.
import { writeFileSync } from 'node:fs'

const cx = 512,
  cy = 540,
  r = 300
const fold = 290 // the peel fold is the line x - y = fold
// points where the fold crosses the sticker's edge
const s = Math.SQRT1_2
const d = (cx - cy - fold) / Math.SQRT2 // signed distance of the center from the fold line
const half = Math.sqrt(r * r - d * d)
const foot = { x: cx - d * s, y: cy + d * s } // nearest point on the fold to the center
const A = { x: foot.x - half * s, y: foot.y - half * s }
const B = { x: foot.x + half * s, y: foot.y + half * s }
const tip = { x: cx + r * s, y: cy - r * s }
const t = tip.x - tip.y - fold
const P = { x: tip.x - t, y: tip.y + t } // the corner's tip folded back over the sticker
const C = { x: 2 * P.x - (A.x + B.x) / 2, y: 2 * P.y - (A.y + B.y) / 2 }
const f = (n) => n.toFixed(1)
const keep = `M ${f(A.x)} ${f(A.y)} A ${r} ${r} 0 1 0 ${f(B.x)} ${f(B.y)} Z` // the part of the circle that stays down
const curl = `M ${f(A.x)} ${f(A.y)} Q ${f(C.x)} ${f(C.y)} ${f(B.x)} ${f(B.y)} Z`

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="tile" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#34454c"/>
      <stop offset="1" stop-color="#172126"/>
    </linearGradient>
    <linearGradient id="curl" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f4f6f7"/>
      <stop offset="1" stop-color="#b9c3c8"/>
    </linearGradient>
    <linearGradient id="flame" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0" stop-color="#ff3d2e"/>
      <stop offset="0.55" stop-color="#ff7a1a"/>
      <stop offset="1" stop-color="#ffb42b"/>
    </linearGradient>
    <linearGradient id="core" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0" stop-color="#ffd23f"/>
      <stop offset="1" stop-color="#fff3b0"/>
    </linearGradient>
    <filter id="drop" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur in="SourceAlpha" stdDeviation="14"/>
      <feOffset dy="14"/>
      <feComponentTransfer><feFuncA type="linear" slope="0.45"/></feComponentTransfer>
      <feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur in="SourceAlpha" stdDeviation="6"/>
      <feOffset dx="-6" dy="8"/>
      <feComponentTransfer><feFuncA type="linear" slope="0.35"/></feComponentTransfer>
      <feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <clipPath id="kept"><path d="${keep}"/></clipPath>
    <clipPath id="tileClip"><rect x="100" y="100" width="824" height="824" rx="185"/></clipPath>
  </defs>
  <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#tile)"/>
  <!-- cutting-mat grid -->
  <g stroke="#ffffff" stroke-opacity="0.05" stroke-width="3" clip-path="url(#tileClip)">
    ${[200, 300, 400, 500, 600, 700, 800].map((v) => `<line x1="${v}" y1="112" x2="${v}" y2="912"/><line x1="112" y1="${v}" x2="912" y2="${v}"/>`).join('')}
  </g>
  <g filter="url(#drop)">
    <path d="${keep}" fill="#ffffff"/>
  </g>
  <circle cx="${cx}" cy="${cy}" r="${r - 30}" fill="none" stroke="#d4127a" stroke-width="12" stroke-dasharray="30 20" stroke-linecap="round" clip-path="url(#kept)"/>
  <!-- forge flame -->
  <g transform="translate(${cx - 22} ${cy + 34}) scale(0.92)">
    <path d="M 0 -190 C 70 -120 125 -60 118 30 C 112 110 60 150 0 150 C -70 150 -122 105 -122 35 C -122 -25 -88 -62 -62 -100 C -52 -55 -30 -30 -8 -22 C -22 -85 -24 -140 0 -190 Z" fill="url(#flame)"/>
    <path d="M 4 -60 C 44 -20 66 20 60 66 C 55 105 30 122 2 122 C -32 122 -58 98 -58 62 C -58 26 -36 4 -20 -18 C -12 8 0 18 10 20 C 4 -8 -4 -34 4 -60 Z" fill="url(#core)"/>
  </g>
  <!-- peeled corner -->
  <path d="${curl}" fill="url(#curl)" filter="url(#soft)"/>
</svg>
`
writeFileSync(new URL('./icon.svg', import.meta.url), svg)
console.log('wrote icon.svg')
