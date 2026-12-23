const {test}=require('node:test')
const assert=require('node:assert/strict')
const {detect}=require('../src/detect')
const {scene}=require('./scene')

// Touching ellipses with soft shading and a specular highlight. Positions,
// colours and counts are independent of the real photographs.
function plate(items, pills=[]) {
  const img=scene(pills,600,460)
  for (const [cx,cy,a,b,angle,colour] of items) {
    const u=Math.cos(angle), v=Math.sin(angle)
    for (let y=cy-a; y<=cy+a; y++) for (let x=cx-a; x<=cx+a; x++) {
      const tx=((x-cx)*u+(y-cy)*v)/a
      const ty=((y-cy)*u-(x-cx)*v)/b
      const d=tx*tx+ty*ty
      if(d>1) continue
      const light=1-.4*d*d-.08*ty
      const highlight=160*Math.exp(-((tx+.27)**2+2*(ty+.34)**2)*32)
      const index=(y*img.width+x)*4
      for(let c=0;c<3;c++) img.data[index+c]=colour[c]*light+highlight
    }
  }
  return img
}

const red=[181,19,12], blue=[24,89,205]
function check(found,items,label) {
  assert.equal(found.length,items.length,JSON.stringify(found))
  for (const [x,y] of items) {
    const matches=found.filter(p=>Math.hypot(p.x-x,p.y-y)<13)
    assert.equal(matches.length,1,'requires a single marker near '+x+','+y)
    if(label) assert.equal(matches[0].label,label)
  }
}

test('separates touching glossy ovals and groups different orientations',()=>{
  const items=Array.from({length:12},(_,i)=>[135+85*(i%4),130+54*Math.floor(i/4),43,28,(i%2?1:-1)*.14,red])
  check(detect(plate(items)),items,'紅色橢圓物')
})

test('ovals with different colours stay separate in the same scene',()=>{
  const items=Array.from({length:10},(_,i)=>[130+54*(i%5),155+95*Math.floor(i/5),46,28,1.49,i<5?red:blue])
  const found=detect(plate(items))
  check(found,items)
  assert.deepEqual(Object.fromEntries(Object.entries(Object.groupBy(found,m=>m.label))
    .map(([name,group])=>[name,group.length])),{'紅色橢圓物':5,'藍色橢圓物':5})
})

test('ovals can coexist with an independent capsule and round tablets',()=>{
  const items=Array.from({length:6},(_,i)=>[120+60*i,170,45,30,1.57,red])
  const pills=[[115,321,22,[136,216,75],[10,99,76],0],[260,330,25,blue],[350,330,25,blue]]
  const found=detect(plate(items,pills))
  check(found,[...items,...pills])
  assert.equal(found.filter(m=>m.label.includes('膠囊')).length,1)
  assert.equal(found.filter(m=>m.label.includes('圓錠')).length,2)
})

test('dense coloured circles remain tablets, not a new oval class',()=>{
  const pills=Array.from({length:12},(_,i)=>[110+56*(i%4),95+56*Math.floor(i/4),28,red])
  check(detect(scene(pills)),pills,'紅色圓錠')
})

test('a minority of ovals can coexist with more round tablets of the same colour',()=>{
  const items=Array.from({length:3},(_,i)=>[120+60*i,170,45,30,1.57,red])
  const pills=Array.from({length:4},(_,i)=>[100+63*i,330,28,red])
  const found=detect(plate(items,pills))
  check(found.filter(m=>m.label==='紅色圓錠'),pills)
  check(found.filter(m=>m.label==='紅色橢圓物'),items)
})

test('tight rows of small ovals do not add markers in the gaps',()=>{
  const items=Array.from({length:42},(_,i)=>[129+57*(i%7),145+34*Math.floor(i/7),
    29,18,(i%2?1:-1)*.14,[35,47,204]])
  check(detect(plate(items)),items,'藍色橢圓物')
})

test('flat coloured stripes are not split into a chain of ovals',()=>{
  const img=scene([])
  for(let y=60;y<310;y+=70) for(let j=y;j<y+40;j++) {
    for(let x=50;x<430;x++) img.data.set(red,(j*img.width+x)*4)
  }
  assert.deepEqual(detect(img).map(p=>p.label),[])
})

test('dark touching ovals with light stripes and different shades form one group',()=>{
  const items=Array.from({length:15},(_,i)=>[120+68*(i%5),125+44*Math.floor(i/5),
    35,22,(i%3-1)*.16,i%2?[92,44,46]:[132,50,42]])
  const img=plate(items)
  for(const [x,y] of items) {
    for(let dx=-17;dx<=17;dx++) for(let dy=-2;dy<=2;dy++) {
      if((dx/18)**2+(dy/3)**2<=1) img.data.set([231,204,163],((y+dy-8)*img.width+x+dx)*4)
    }
  }
  check(detect(img),items,'紅色橢圓物')
})

test('dark ovals keep one centre when pale stripes split the foreground',()=>{
  for (const gap of [0,18]) {
    const items=[]
    for(let row=0;row<4;row++) for(let col=0;col<6;col++) {
      const angle=(col+2*row)%3===0 ? .24 : -.19
      const shade=[68,78,90,118][(col+row)%4]
      items.push([80+col*(46+gap),100+row*(32+gap),23,15,angle,[shade,.3*shade,.31*shade]])
    }
    // A real round tablet of the same colour with a score line.
    const tablet=[items[5][0]+41,100,16,[100,33,36]]
    const img=plate(items,[tablet])
    for(let x=tablet[0]-11;x<=tablet[0]+11;x++) {
      img.data.set([180,164,165],(tablet[1]*img.width+x)*4)
    }
    for (const [i,[cx,cy,a,b,angle]] of items.entries()) {
      if(i%4===0) continue
      const u=Math.cos(angle),v=Math.sin(angle)
      for(let dy=-b;dy<=b;dy++) for(let dx=-a;dx<=a;dx++) {
        const x=dx*u+dy*v,y=dy*u-dx*v
        if((x/15)**2+((y-(i%2 ? 11 : -12))/6)**2<1)
          img.data.set([220,180,147],4*((cy+dy)*img.width+cx+dx))
      }
    }
    const marks=detect(img)
    check(marks.filter(p=>p.label==='紅色橢圓物'),items)
    check(marks.filter(p=>p.label==='紅色圓錠'),[tablet])
    assert.equal(marks.length,items.length+1)
  }
})

test('a circular shadow around a dark oval does not change its class',()=>{
  const dim=[100,33,36]
  const items=Array.from({length:12},(_,i)=>[140+76*(i%4),115+50*Math.floor(i/4),33,21,(i%3-1)*.16,dim])
  items.push([281,324,33,20,0,dim])
  check(detect(plate(items,[[281,324,28,[145,134,124]]])),items,'紅色橢圓物')
})

test('blue-green ovals retain their full colour mask in dim lighting',()=>{
  const items=Array.from({length:6},(_,i)=>[120+60*i,170,45,30,1.57,[40,95,142]])
  check(detect(plate(items)),items,'藍色橢圓物')
})

test('dim ovals retain a complete neighbour near the frame and a same-colour tablet',()=>{
  const dim=[105,40,41]
  const items=Array.from({length:12},(_,i)=>[140+76*(i%4),125+50*Math.floor(i/4),35,22,(i%3-1)*.16,dim])
  items.push([38,180,35,22,0,dim])
  const pill=[280,350,23,dim]
  const found=detect(plate(items,[pill]))
  check(found.filter(m=>m.label==='紅色橢圓物'),items)
  check(found.filter(m=>m.label==='紅色圓錠'),[pill])
  assert.equal(found.length,items.length+1)
})

test('a thumbnail keeps one marker per dim oval across spaced and touching layouts',()=>{
  const width=159,height=139
  for(const gap of [0,3]) for(const mixed of [false,true]){
    const image=scene([],width,height),centres=[]
    for(let row=0;row<6;row++) for(let col=0;col<7;col++){
      const cx=30+(12+gap)*col,cy=35+(8+gap)*row
      const blue=mixed && row<2 && col<2
      const tint=blue ? [42,45,106] : [106,42,45]
      centres.push([cx,cy,blue?'藍色橢圓物':'紅色橢圓物'])
      for(let y=cy-4;y<=cy+4;y++) for(let x=cx-6;x<=cx+6;x++){
        const d=((x-cx)/6)**2+((y-cy)/4)**2
        if(d>1) continue
        const l=1-.62*d*d
        const rgb=tint.map(v=>v*l)
        if(row%2 && y===cy-2 && Math.abs(x-cx)<=2) rgb.fill(174)
        image.data.set(rgb,4*(width*y+x))
      }
    }
    const marks=detect(image)
    assert.equal(marks.length,centres.length,'gap '+gap)
    for(const [x,y,label] of centres) {
      const nearby=marks.filter(p=>Math.hypot(x-p.x,y-p.y)<3)
      assert.equal(nearby.length,1,'one marker at '+[x,y])
      assert.equal(nearby[0].label,label)
    }
  }
})
