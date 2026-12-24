'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {compare}=require('../qa/compare')
const cases=require('../qa/real-photos.json')

test('the real-photo manifest keeps development and held-out frames separate',()=>{
  assert.equal(new Set(cases.map(c=>c.file)).size,cases.length)
  assert.equal(cases.filter(c=>c.split==='holdout').length,8)
  assert.equal(cases.flatMap(c=>c.items).length,144)
  for(const {items} of cases){
    assert.ok(items.some(p=>p[3]==='C') && items.some(p=>p[3]==='T'))
    for(const [x,y,r] of items)assert.ok(x>0&&y>0&&x<1&&y<1&&r>0)
  }
})

test('correct total with a missed tablet and a duplicate capsule still fails',()=>{
  const {items}=cases.find(c=>c.file==='VAIPE_PI_3340.jpg')
  const [x,y]=items.find(p=>p[3]==='C')
  const marks=['白／綠膠囊','綠／白膠囊'].map(label=>({x:x*320,y:y*320,label}))
  const stats=compare(items,{width:240,height:320,marks})
  assert.equal(stats.expected,stats.found)
  assert.equal(stats.missed,1)
  assert.equal(stats.duplicates,1)
  assert.equal(stats.wrongColor,0)
  assert.equal(stats.wrongKind,0)
})
