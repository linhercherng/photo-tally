const {test}=require('node:test')
const assert=require('node:assert/strict')
const {detect}=require('../src/detect')

const {pack,dark,red,white}=require('./pack')

function verify(rows,options) {
  const {image,filled}=pack(rows,options)
  const found=detect(image)
  assert.equal(found.length,filled.length,JSON.stringify(found.slice(0,12)))
  for(const p of filled) {
    const matches=found.filter(q=>Math.hypot(q.x-p.x,q.y-p.y)<8)
    assert.equal(matches.length,1,'expected one marker on each visible pill')
    const colour=p.item===dark?'黑':p.item===red?'紅':'白'
    assert.equal(matches[0].label,colour+'色橢圓粒（排裝）')
  }
}

test('counts tablets under glare, skipping opened slots and foil printing',()=>{
  verify([[dark,null,dark,dark],[null,dark,dark,null]],{angle:-.19})
})
test('rotated pack with a single pill does not fill in missing rows',()=>{
  verify([[null,null],[dark,null],[null,null]],{angle:1.31,pitch:89})
})
test('an empty blister does not produce markers',()=>{
  verify([[null,null,null],[null,null,null]],{angle:.3})
})
test('openings showing a matching dark or light tabletop are not pills',()=>{
  verify([[dark,null,dark,dark,dark],[null,dark,dark,dark,dark]],{table:dark})
  verify([[null,white,white],[null,null,null]],{table:white,angle:.3})
  verify([[null,null,null],[null,null,null]],{table:dark,angle:.12})
})
test('separates darker pills from dimmed pocket shadows',()=>{
  verify([[dark,null,dark],[dark,dark,null]],{angle:-.15,light:.62})
})
test('distinguishes dark, white and red contents by appearance',()=>{
  verify([[dark,white,red],[red,dark,white]],{angle:.15})
})
test('a smooth background alone is insufficient evidence of foil packaging',()=>{
  const {image}=pack([[dark,white,red],[red,dark,white]],{foil:false,angle:.17})
  assert.ok(detect(image).every(p=>!p.label.includes('排裝')))
})

test('a loose tablet on a patterned mat stays in the loose results',()=>{
  const width=200,height=156,data=new Uint8ClampedArray(width*height*4)
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const v=150+31*Math.cos(2*x)*Math.sin(2*y)
    data.set(Math.hypot(x-100,y-78)<=13?[174,197,200,255]:[v,v,v,255],4*(y*width+x))
  }
  assert.deepEqual(detect({width,height,data}).map(m=>m.label),['淺藍色圓錠'])
})
