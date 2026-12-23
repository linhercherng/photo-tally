const {test} = require('node:test')
const assert = require('node:assert/strict')
const {edit, undo, summarize, csv, markerSize} = require('../src/tally')

function photo(name='A.png') {
  return {name, width:600, height:800, history:[], marks:[
    {x:50,y:50,r:24,label:'白色圓錠',uncertain:true},
    {x:50,y:128,r:24,label:'白色圓錠'}, {x:120,y:150,r:26,label:'膠囊'}]}
}

test('manual add, relabel, remove and undo use one source of truth', () => {
  const a=photo()
  edit(a,{type:'add',x:199,y:78,label:'藍色圓錠'})
  edit(a,{type:'change',index:0,label:' 藍色圓錠 '})
  assert.equal(a.marks[0].uncertain,false)
  assert.deepEqual([...summarize([a])],[['藍色圓錠',2],['白色圓錠',1],['膠囊',1]])
  edit(a,{type:'remove',index:2})
  assert.equal(a.marks.length,3)
  undo(a)
  undo(a)
  undo(a)
  undo(a)
  assert.deepEqual(a,photo())
})

test('a group can be renamed or merged without changing total or other photos', () => {
  const a=photo(), b=photo('B.png')
  edit(a,{type:'rename',from:'膠囊',label:'白色圓錠'})
  assert.deepEqual([...summarize([a,b])],[['白色圓錠',5],['膠囊',1]])
  undo(a)
  assert.deepEqual(a,photo())
})

test('new labels and empty photos are supported, invalid edits have no effect', () => {
  const a=photo()
  a.marks=[]
  assert.equal(summarize([a]).size,0)
  edit(a,{type:'remove',index:0})
  edit(a,{type:'add',x:0,y:0,label:'   '})
  edit(a,{type:'add',x:800,y:0,label:'圓錠'})
  assert.equal(a.marks.length,0)
  assert.equal(a.history.length,0)
  edit(a,{type:'add',x:15,y:31,label:'橙色圓錠'})
  assert.ok(markerSize(a)>0)
})

test('CSV handles commas, quotes, formulas, blank photos and an overall row', () => {
  const a=photo('=9+2,"1".jpg'), b=photo('empty.jpg')
  b.marks=[]
  edit(a,{type:'rename',from:'膠囊',label:'@formula'})
  const text=csv([a,b])
  assert.ok(text.startsWith('\uFEFF'))
  assert.ok(text.includes('"\'=9+2,""1"".jpg"'))
  assert.ok(text.includes('"\'@formula"'))
  assert.ok(text.includes('"empty.jpg",0,0,0'))
  assert.ok(text.endsWith('"全部合計",2,1,3'))
})
