const {test}=require('node:test')
const assert=require('node:assert/strict')
const {detect}=require('../src/detect')
const {scene}=require('./scene')

const {mixedTablets}=require('./rounded')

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
