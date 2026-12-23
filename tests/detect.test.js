const { test } = require('node:test')
const assert = require('node:assert/strict')
const { detect } = require('../src/detect')
const { scene } = require('./scene')

test('blank background yields no markers', () => {
  assert.deepEqual(detect(scene([])), [])
})

test('finds touching round tablets on a low-contrast background', () => {
  const pills = Array.from({length: 8}, (_, i) =>
    [120 + (i % 4) * 48, 170 + 48 * (i >> 2), 24, [226, 223, 217]])
  const found = detect(scene(pills))
  assert.equal(found.length, pills.length)
  for (const [x, y] of pills) assert.ok(found.some(p => Math.hypot(p.x-x, p.y-y)<5))
  assert.equal(new Set(found.map(p => p.label)).size, 1)
})

const green = [136, 216, 75], dark = [10, 99, 76]
const capsules = [[130, 140, 21, green, dark, 0.79], [290, 146, 21, green, dark, 1.45],
                  [357, 247, 21, dark, green, -0.45], [216, 274, 21, green, dark, 0.01]]

test('each rotated two-colour capsule is a single item', () => {
  const items = detect(scene(capsules))
  assert.equal(items.length, 4)
  assert.equal(new Set(items.map(i => i.label)).size, 1)
  assert.ok(items.every(i => i.label.includes('膠囊')))
  for (const [x, y] of capsules) assert.ok(items.some(p => Math.hypot(p.x-x,p.y-y)<7))
})

test('mixed plate separates capsules and different colours of round tablet', () => {
  const plate = [...capsules, [110, 245, 22, [171, 216, 231]], [200, 180, 22, [165, 211, 221]],
    [229, 77, 22, [231, 218, 189]], [377, 119, 22, [230, 216, 188]]]
  const items = detect(scene(plate))
  assert.equal(items.length, plate.length)
  const counts = Object.values(Object.groupBy(items,p => p.label)).map(a=>a.length).sort()
  assert.deepEqual(counts,[2,2,4])
})

test('rejects invalid image buffers', () => {
  assert.throws(() => detect({data: new Uint8Array(2),width:500,height:200}), /影像/)
})

test('a tightly packed row of tablets does not turn into capsules', () => {
  const pills = Array.from({length: 16}, (_, i) =>
    [110 + (i % 4)*48, 100 + 48*(i>>2), 24, [188, 212, 218]])
  const items = detect(scene(pills))
  assert.equal(items.length, pills.length)
  assert.ok(items.every(i=>i.label.includes('圓錠')))
})

test('capsule colours are orientation-independent and distinguish two pairs', () => {
  const red=[200,49,38], white=[240,245,245]
  const samples = [[120,100,22,red,white,0], [120,200,22,white,red,Math.PI/7],
    [330,100,22,green,dark,0], [330,210,22,dark,green,0]]
  const groups = Object.groupBy(detect(scene(samples)),p=>p.label)
  assert.deepEqual(Object.values(groups).map(group=>group.length),[2,2])
})

test('mixed warm and neutral whites with visibly different diameters stay separate', () => {
  const plate = Array.from({length: 10}, (_, i) => i<5 ?
    [60+79*i, 120, 29, [217,207,190]] : [60+79*(i-5),222,21,[218,209,200]])
  const items=detect(scene(plate))
  assert.equal(items.length,10)
  assert.equal(new Set(items.map(p=>p.label)).size,2)
})

test('dense parallel capsules retain their individual centres at several angles', () => {
  for (const theta of [0, Math.PI/2, .3]) {
    const packed=[]
    for(let x=-1; x<=1; x++)for(let y=-3;y<=3;y++){
      const u=96*x,v=33*y
      packed.push([240+u*Math.cos(theta)-v*Math.sin(theta),
        190+u*Math.sin(theta)+v*Math.cos(theta),16,green,dark,theta])
    }
    const found=detect(scene(packed))
    assert.equal(found.length,packed.length)
    for(const [x,y] of packed) assert.ok(found.some(p=>Math.hypot(p.x-x,p.y-y)<10))
  }
})
