const { test } = require('node:test')
const assert = require('node:assert/strict')
const { detect } = require('../src/detect')
const { scene } = require('./scene')

const blue = [64, 138, 218]
const square = [[-1,-1], [1,-1], [1,1], [-1,1]]
const trapezoid = [[-.55,-.75], [.55,-.75], [1,.75], [-1,.75]]
function regular(sides) {
  return Array.from({length:sides}, (_,i) => {
    const angle = i*2*Math.PI/sides
    return [Math.cos(angle), Math.sin(angle)]
  })
}

// Rasterise each convex tablet from its known sides without using detector output.
function polygon(img, x, y, vertices, scale, angle, rgb) {
  const c = Math.cos(angle), s = Math.sin(angle)
  const points = vertices.map(([a,b]) => [scale*(a*c-b*s), scale*(a*s+b*c)])
  const bound = Math.ceil(scale*Math.SQRT2)
  for (let j=-bound; j<=bound; j++) for (let i=-bound; i<=bound; i++) {
    const inside = points.every(([a,b],k) => {
      const [p,q] = points[(k+1)%points.length]
      return (p-a)*(j-b) >= (q-b)*(i-a)
    })
    if (inside) img.data.set(rgb, 4*((y+j)*img.width+x+i))
  }
}

function check(img, expected) {
  const found = detect(img)
  assert.equal(found.length, expected.length, JSON.stringify(found))
  for (const [x,y,label] of expected) {
    const matches = found.filter(p => Math.hypot(p.x-x,p.y-y)<7)
    assert.equal(matches.length, 1, 'one centre near '+[x,y])
    assert.equal(matches[0].label, label)
  }
}

test('rotated polygonal tablets retain their shape and colour at different sizes', () => {
  const img = scene([])
  polygon(img, 100, 100, square, 19, .67, blue)
  polygon(img, 240, 100, regular(3), 36, -.24, [215,62,53])
  polygon(img, 380, 100, trapezoid, 32, 1.31, [253,253,253])
  polygon(img, 160, 240, regular(5), 24, .49, [221,88,164])
  polygon(img, 320, 240, regular(6), 31, -.4, [224,140,47])
  check(img, [[100,100,'藍色正方形錠'], [240,100,'紅色三角形錠'], [380,100,'白色梯形錠'],
    [160,240,'粉色五邊形錠'], [320,240,'橙色六邊形錠']])
})

test('a row of identical square tablets with two-pixel gaps gets one mark each', () => {
  const img = scene([])
  const row = Array.from({length:8}, (_,i) => [90+43*i, 180, '藍色正方形錠'])
  for (const [x,y] of row) polygon(img, x, y, square, 20, 0, blue)
  check(img, row)
})

test('the middle of a tightly packed square array is counted even with four neighbours', () => {
  const img = scene([])
  const grid = Array.from({length:9}, (_,i) =>
    [140+43*(i%3), 100+43*Math.floor(i/3), '藍色正方形錠'])
  for (const [x,y] of grid) polygon(img, x, y, square, 20, 0, blue)
  check(img, grid)
})

test('same-colour polygonal and round tablets stay distinct beside a capsule', () => {
  const img = scene([[92,210,23,blue], [158,210,23,blue],
    [335,215,19,[136,216,75],[10,99,76],.35]])
  polygon(img, 104, 130, square, 22, .21, blue)
  polygon(img, 185, 130, trapezoid, 29, -.56, blue)
  check(img, [[92,210,'藍色圓錠'], [158,210,'藍色圓錠'], [335,215,'深淺綠色膠囊'],
    [104,130,'藍色正方形錠'], [185,130,'藍色梯形錠']])
})

test('a blank grid does not produce square tablets', () => {
  const img = scene([])
  for (let y=0; y<img.height; y++) for (let x=0; x<img.width; x++) {
    if (x%48<2 || y%48<2) img.data.set([118,133,141], 4*(y*img.width+x))
  }
  check(img, [])
})

test('the rim of a light tray clipping a coloured grid creates no new tablets', () => {
  const img = scene([[220,200,23,blue]])
  for (let y=0; y<img.height; y++) for (let x=0; x<img.width; x++) {
    if (Math.hypot(x-246,y-176)<159) continue
    const line=(x+Math.floor(y/10))%54<3 || (y-Math.floor(x/10))%54<3
    img.data.set(line ? [126,183,172] : [48,97,82], 4*(y*img.width+x))
  }
  check(img, [[220,200,'藍色圓錠']])
})

test('a rotated rectangle and polygons with more sides stay separate from a round tablet', () => {
  const img = scene([[380,180,26,blue]])
  polygon(img, 85, 180, [[-1.4,-1],[1.4,-1],[1.4,1],[-1.4,1]], 23, .6, blue)
  polygon(img, 185, 180, regular(7), 32, .35, blue)
  polygon(img, 285, 180, regular(8), 31, -.27, blue)
  check(img, [[85,180,'藍色長方形錠'], [185,180,'藍色七邊形錠'],
    [285,180,'藍色八邊形錠'], [380,180,'藍色圓錠']])
})

test('flat sides remain visible when the tray and tablets have nearly equal luminance', () => {
  const img = scene([])
  const paleBlue = [220,228,252]
  polygon(img, 100, 120, square, 26, .25, paleBlue)
  polygon(img, 200, 120, trapezoid, 26, .5, paleBlue)
  polygon(img, 300, 120, regular(6), 26, 1.25, paleBlue)
  polygon(img, 390, 120, regular(5), 26, 1, [225,222,217])
  check(img, [[100,120,'淺藍色正方形錠'], [200,120,'淺藍色梯形錠'],
    [300,120,'淺藍色六邊形錠'], [390,120,'白色五邊形錠']])
})
