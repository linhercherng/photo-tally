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

// Model a faint tablet outline crossing 8 px compression blocks. Keep the
// plate and the centres deterministic, independent of the browser's encoder.
function paleTablets(target, strength) {
  const centres = Array.from({length:12}, (_,i)=>[56+32*(i%4),52+32*Math.floor(i/4)])
  centres.push(target)
  const image = scene([],304,208)
  const {data,width,height} = image
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    const row=Math.floor(y/8), col=Math.floor(x/8)
    let shade=210+.02*x+5*Math.sin(4*row+7*col)
    for (const centre of centres) {
      const d=Math.hypot(x-centre[0],y-centre[1])
      if (d>17) continue
      const contrast=centre===target ? strength : 18
      shade+=contrast*(Math.min(1,Math.max(0,(13-d)/2))-.48*Math.exp(-((d-13)**2)/5))
    }
    data.set([shade+5,shade,shade-5],4*(y*width+x))
  }
  return {image,centres}
}

for (const [location,target,strength] of [
  ['near the group',[88,145],3],
  ['in isolation',[249,151],4],
  ['beside the frame edge',[17,151],4]
]) {
  test('finds a faint tablet '+location+' despite block noise', () => {
    const {image,centres}=paleTablets(target,strength)
    const marks=detect(image)
    assert.equal(marks.length,centres.length)
    for (const [x,y] of centres) {
      const local=marks.filter(p=>Math.hypot(p.x-x,p.y-y)<5)
      assert.equal(local.length,1,`expected one marker at ${x},${y}`)
      assert.equal(local[0].label,'白色圓錠')
    }
  })
}

test('a pale plate with block noise and an inverted shadow gets no extra marker', () => {
  const {image,centres}=paleTablets([88,145],-5)
  const marks=detect(image)
  assert.equal(marks.length,centres.length-1)
  for (const [x,y] of centres.slice(0,-1)) assert.equal(marks.filter(p=>Math.hypot(p.x-x,p.y-y)<5).length,1)
})

test('one shifted end in a group does not split off a new capsule colour', () => {
  const lime=[146,212,84], emerald=[42,110,88], cyan=[59,113,107]
  const items=Array.from({length:6},(_,i)=>
    [92+148*(i%3),95+86*Math.floor(i/3),16,...(i===0?[cyan,lime]:[lime,emerald]),0])
  const marks=detect(scene(items))
  assert.equal(marks.length,items.length)
  assert.ok(marks.every(m=>m.label==='深淺綠色膠囊'))
})

test('a smaller white tablet stays separate from five larger cream tablets', () => {
  const plate=Array.from({length:5},(_,i)=>[60+79*i,120,29,[217,207,190]])
  plate.push([60,222,21,[218,209,200]])
  const marks=detect(scene(plate))
  assert.equal(marks.filter(m=>m.label==='米白色圓錠').length,5)
  assert.equal(marks.filter(m=>m.label==='白色圓錠').length,1)
})

test('a repeated second capsule colour survives a larger group of close hues', () => {
  const lime=[146,212,84], emerald=[42,110,88], cyan=[59,113,107]
  const plate=Array.from({length:7},(_,i)=>
    [92+148*(i%3),95+86*Math.floor(i/3),16,lime,i<2?cyan:emerald,0])
  const marks=detect(scene(plate))
  assert.equal(marks.filter(m=>m.label==='深淺綠色膠囊').length,5)
  assert.equal(marks.filter(m=>m.label==='綠／青膠囊').length,2)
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
