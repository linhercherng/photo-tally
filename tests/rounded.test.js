const {test}=require('node:test')
const assert=require('node:assert/strict')
const {detect}=require('../src/detect')
const {scene}=require('./scene')

const {mixedTablets,tablet}=require('./rounded')

function check(img,truth){
  const marks=detect(img)
  assert.equal(marks.length,truth.length,JSON.stringify(marks))
  for(const [x,y,label] of truth){
    const matches=marks.filter(p=>Math.hypot(x-p.x,y-p.y)<6)
    assert.equal(matches.length,1,'one mark at '+[x,y])
    assert.equal(matches[0].label,label)
  }
}

test('rounded and scored tablets keep their outlines beside round tablets and different capsules',()=>{
  const {img,truth}=mixedTablets()
  check(img,truth)
})

test('mixed capsule colours do not recover a capsule between a round pill and bare tray',()=>{
  const items=[]
  for(let i=0;i<3;i++){
    items.push([90+140*i,70,17,[193,143,8],[102,12,21],.13],
      [90+140*i,165,17,[97,181,189],[199,199,195],.1],
      [100+140*i,285,29,[145,179,165]])
  }
  check(scene(items),items.map(([x,y])=>[x,y,y===70?'紅／黃膠囊':y===165?'白／青膠囊':'綠色圓錠']))
})

test('adjacent orange and white tablets are not the two ends of a missing capsule',()=>{
  const capsules=[]
  for(let i=0;i<3;i++) {
    capsules.push([89+145*i,66,20,[193,127,99],[148,170,182],.05],
      [90+145*i,139,18,[127,99,220],[239,236,232],-.1])
  }
  const img=scene(capsules)
  const truth=capsules.map(([x,y])=>[x,y,y===66?'橙／藍膠囊':'白／紫膠囊'])
  for(const [x,y,n] of [[86,270,8],[380,245,6],[201,236,8],[253,280,6]]) {
    const vertices=Array.from({length:n},(_,i)=>[27*Math.cos(i*2*Math.PI/n),27*Math.sin(i*2*Math.PI/n)])
    tablet(img,x,y,vertices,7,.05,n===8?[172,172,170]:[194,128,104])
    truth.push([x,y,n===8?'白色八邊形錠':'橙色六邊形錠'])
  }
  check(img,truth)
})
