// Run against the exact offline folder a user opens. No development server.
const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
const path = require('node:path')
const { scene } = require('./scene')
const { mixedTablets } = require('./rounded')
const { pack, dark } = require('./pack')
const zlib = require('node:zlib')

function png(pills) {
  return encode(scene(pills))
}
function encode({data,width,height}) {
  function chunk(type,payload) {
    const len=Buffer.alloc(4), crc=Buffer.alloc(4)
    len.writeUInt32BE(payload.length)
    const contents=Buffer.concat([Buffer.from(type),payload])
    crc.writeUInt32BE(zlib.crc32(contents))
    return Buffer.concat([len,contents,crc])
  }
  const header=Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height,4)
  header[8]=8
  header[9]=6
  const rows=[]
  const bytes=Buffer.from(data.buffer)
  for(let i=0;i<height;i++) rows.push(Buffer.from([0]),bytes.subarray(i*width*4,(i+1)*width*4))
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',zlib.deflateSync(Buffer.concat(rows))),chunk('IEND',Buffer.alloc(0))])
}

async function checkCamera(browser) {
  const page=await browser.newPage({
    viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2
  })
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(/^https?:/.test(r.url())) errors.push(r.url())})
  await page.goto(pathToFileURL(path.resolve('index.html')).href)
  const $=s=>page.locator(s)
  assert.equal(await $('#camera').count(),1,'mobile needs its own rear camera input')
  assert.ok(await $('#startCamera').isVisible())
  assert.equal(await $('.mark').count(),0,'start without demo counts on phones')
  assert.equal(await $('#files').getAttribute('capture'),null)
  const takePhoto=async (button,files)=>{
    const wait=page.waitForEvent('filechooser',{timeout:4000})
    await $(button).tap()
    const dialog=await wait
    assert.equal(dialog.isMultiple(),false)
    assert.equal(await dialog.element().getAttribute('capture'),'environment')
    assert.equal(await dialog.element().getAttribute('accept'),'image/*')
    await dialog.setFiles(files)
  }
  const blue=[170,215,231], red=[235,108,99]
  const frame={name:'image.png',mimeType:'image/png',buffer:png([
    [100,100,28,blue],[200,150,28,blue],[330,150,25,red]
  ])}
  await takePhoto('#startCamera',[frame])
  await page.waitForSelector('.mark',{timeout:8000})
  assert.equal(await $('.mark').count(),3)
  assert.equal(await $('#total').innerText(),'3')
  assert.deepEqual(await $('#groups b').allInnerTexts(),['2','1'])
  assert.equal(await $('#camera').inputValue(),'')
  const firstName=await $('#filename').innerText()
  assert.ok(await $('#takePhoto').isVisible())
  await takePhoto('#takePhoto',[])
  assert.equal(await $('#total').innerText(),'3','cancel must keep the previous result')
  await takePhoto('#takePhoto',[frame])
  await page.waitForSelector('#strip .thumb:nth-of-type(2)',{timeout:8000})
  assert.notEqual(await $('#filename').innerText(),firstName,'same-named photos must remain distinguishable')
  await $('#batch').tap()
  assert.equal(await $('#total').innerText(),'6')
  await $('#single').tap()
  for(const [width,height] of [[320,568],[390,844],[844,390]]) {
    await page.setViewportSize({width,height})
    assert.ok(await $('#takePhoto').isVisible())
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile width '+width)
  }
  // Simulate a partial report from an earlier version. Neither its legend
  // nor the two old badges should be counted as new objects.
  const oldReport=await page.evaluate(async()=>{
    const canvas=document.createElement('canvas')
    canvas.width=1226
    canvas.height=810
    const c=canvas.getContext('2d')
    c.fillStyle='#f3f0ee'
    c.fillRect(0,0,canvas.width,canvas.height)
    const marks=[]
    for(let i=0;i<8;i++) {
      const x=430+114*(i%4), y=365+76*Math.floor(i/4)
      c.fillStyle='#b81a0f'
      c.beginPath()
      c.ellipse(x,y,57,38,0,0,Math.PI*2)
      c.fill()
      if(i===2 || i===5) marks.push({x,y,r:33,label:'紅色圓錠'})
    }
    const blob=await Photos.annotated({marks,width:canvas.width,height:canvas.height,url:canvas.toDataURL()},['紅色圓錠'])
    return [...new Uint8Array(await blob.arrayBuffer())]
  })
  await takePhoto('#takePhoto',[{...frame,buffer:Buffer.from(oldReport)}])
  await page.waitForSelector('#strip .thumb:nth-of-type(3)',{timeout:8000})
  assert.equal(await $('#total').innerText(),'8')
  assert.deepEqual(await $('#groups .name').allTextContents(),['紅色橢圓物'])
  assert.match(await $('#hint').innerText(),/已標記/)
  assert.equal(await page.evaluate(()=>current.height),810,'recover original height after size rounding')
  assert.equal(await $('.mark.check').count(),2)
  // Phones can shrink the complete export, including the text and key.
  const resized=await page.evaluate(async()=>{
    const img=document.querySelector('#preview')
    await img.decode()
    const canvas=document.createElement('canvas')
    canvas.width=480
    canvas.height=Math.round(img.naturalHeight*480/img.naturalWidth)
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
    const file=await new Promise(done=>canvas.toBlob(done,'image/jpeg',.72))
    const photo=await Photos.read(file)
    URL.revokeObjectURL(photo.url)
    return {report:photo.report,height:photo.height,count:photo.marks.length,marks:photo.marks}
  })
  assert.ok(resized.report && Math.abs(resized.height-810*480/1226)<2,'exclude the reduced legend')
  assert.equal(resized.count,8,'resizing an old report must not introduce duplicates')
  for(let i=0;i<8;i++) {
    const x=(430+114*(i%4))*480/1226, y=(365+76*Math.floor(i/4))*480/1226
    const near=resized.marks.filter(p=>Math.hypot(p.x-x,p.y-y)<12)
    assert.equal(near.length,1,'one marker per oval in the resized report')
    assert.equal(near[0].label,'紅色橢圓物')
  }
  const roundTrip=await page.evaluate(async()=>{
    const canvas=document.createElement('canvas')
    canvas.width=800
    canvas.height=600
    const c=canvas.getContext('2d')
    c.fillStyle='#f3f0ee'
    c.fillRect(0,0,800,600)
    for(let i=0;i<8;i++) {
      const x=202+132*(i%4), y=256+88*Math.floor(i/4)
      c.fillStyle='#b81a0f'
      c.beginPath()
      c.ellipse(x,y,66,44,0,0,Math.PI*2)
      c.fill()
    }
    const original=await Photos.read(await new Promise(resolve=>canvas.toBlob(resolve)))
    const annotated=await Photos.annotated(original,[...Tally.summarize([original]).keys()])
    const reloaded=await Photos.read(annotated)
    return [original,reloaded].map(photo=>Object.fromEntries(Tally.summarize([photo])))
  })
  assert.deepEqual(roundTrip,[{'紅色橢圓物':8},{'紅色橢圓物':8}])
  const blister=pack([[dark,null,dark,dark],[null,dark,dark,null]],{angle:-.19})
  await takePhoto('#takePhoto',[{...frame,buffer:encode(blister.image)}])
  await page.waitForSelector('#strip .thumb:nth-of-type(4)',{timeout:8000})
  assert.equal(await $('#total').textContent(),'5')
  assert.deepEqual(await $('#groups .name').allTextContents(),['黑色橢圓粒（排裝）'])
  const reloaded=await page.evaluate(async()=>{
    const result=await Photos.read(await Photos.annotated(current,labels()))
    return Object.fromEntries(Tally.summarize([result]))
  })
  assert.deepEqual(reloaded,{'黑色橢圓粒（排裝）':5})
  assert.deepEqual(errors,[])
  await page.close()
}

async function checkCompressed(browser) {
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
  await page.goto(pathToFileURL(path.resolve('index.html')).href)
  // A second pass for tiny capsule ends must preserve the larger tablet.
  const green=[136,216,75],dark=[10,99,76]
  const mixture=[[85,100,12,green,dark,.2],[215,100,12,green,dark,.7],
    [340,100,12,green,dark,1.2],[230,255,41,[176,210,225]]]
  await page.locator('#camera').setInputFiles({name:'mixed.png',mimeType:'image/png',buffer:png(mixture)})
  await page.waitForFunction(()=>document.querySelector('#busy').hidden && current)
  const marks=await page.evaluate(()=>current.marks)
  assert.equal(marks.length,mixture.length)
  for(const [x,y,r] of mixture) {
    const near=marks.filter(p=>Math.hypot(p.x-x,p.y-y)<10)
    assert.equal(near.length,1)
    assert.ok(near[0].label.endsWith(r>30?'圓錠':'膠囊'))
  }
  await page.locator('#camera').setInputFiles({name:'tiny.png',mimeType:'image/png',
    buffer:encode(scene([[120,100,21,green]],320,240))})
  await page.waitForFunction(()=>document.querySelector('#busy').hidden && current.width===320)
  assert.match(await page.locator('#hint').textContent(),/縮圖較小/)
  // Exercise actual JPEG subsampling, image decoding and the browser worker.
  // A correct total alone can conceal a missing object and a duplicate.
  const cases=await page.evaluate(async()=>{
    const cases=[]
    for(const kind of ['oval','capsule','tablet']){
      const canvas=document.createElement('canvas')
      canvas.width=960
      canvas.height=760
      const c=canvas.getContext('2d')
      c.fillStyle='#ece8e1'
      c.fillRect(0,0,960,760)
      const expected=[]
      const capsule=kind==='capsule', tablet=kind==='tablet'
      const cols=capsule?4:9, rows=capsule?9:7
      for(let i=0;i<cols*rows;i++){
        const x=480+(i%cols-(cols-1)/2)*(capsule?170:85)
        const y=380+(Math.floor(i/cols)-(rows-1)/2)*(capsule?59:tablet?80:52)
        expected.push([x,y])
        c.save()
        c.translate(x,y)
        c.rotate(capsule?.025:((i%5)-2)*.115)
        if(capsule){
          c.beginPath()
          c.roundRect(-83,-29,166,58,29)
          c.clip()
          c.fillStyle='#196857'
          c.fillRect(-83,-29,83,58)
          c.fillStyle='#a1df44'
          c.fillRect(0,-29,83,58)
        } else if(tablet){
          c.shadowOffsetY=4
          c.shadowColor='#b5aea7'
          c.shadowBlur=7
          c.fillStyle='#dad6ce'
          c.beginPath()
          c.arc(0,0,38,0,2*Math.PI)
          c.fill()
        } else {
          c.scale(42,26)
          const g=c.createRadialGradient(0,-.15,.12,0,0,1)
          g.addColorStop(0,i%2?'#762d2c':'#5e2829')
          g.addColorStop(.78,'#592626')
          g.addColorStop(1,'#341116')
          c.fillStyle=g
          c.beginPath()
          c.arc(0,0,1,0,2*Math.PI)
          c.fill()
          if(i%3!==0){
            c.beginPath()
            c.ellipse(0,-.67,.49,.095,0,0,2*Math.PI)
            c.fillStyle='#e7c5a5'
            c.fill()
          }
        }
        c.restore()
      }
      const variants=[[.5,.55],[.75,.55]]
      if(kind==='oval') variants.push([.2,.55])
      if(tablet) variants.push([.5,.40],[.5,.25])
      for(const [scale,quality] of variants){
        const reduced=document.createElement('canvas')
        reduced.width=960*scale
        reduced.height=760*scale
        reduced.getContext('2d').drawImage(canvas,0,0,reduced.width,reduced.height)
        const blob=await new Promise(done=>reduced.toBlob(done,'image/jpeg',quality))
        const photo=await Photos.read(blob)
        let exportWidth
        if(scale<.5) {
          const output=await Photos.annotated(photo,[...new Set(photo.marks.map(p=>p.label))])
          const bitmap=await createImageBitmap(output)
          exportWidth=bitmap.width
          bitmap.close()
        }
        cases.push({kind,scale,quality,expected,marks:photo.marks,exportWidth})
        URL.revokeObjectURL(photo.url)
      }
    }
    return cases
  })
  for(const {kind,scale,quality,expected,marks,exportWidth} of cases){
    const context=kind+' at scale '+scale+' JPEG '+quality
    assert.equal(marks.length,expected.length,context)
    if(scale<.5) assert.ok(exportWidth>480,'enlarge tiny photos before drawing the numbers')
    for(const [x,y] of expected) {
      const near=marks.filter(p=>Math.hypot(x-p.x/scale,y-p.y/scale)<18)
      assert.equal(near.length,1,context+' at '+[x,y])
      assert.ok(near[0].label.includes({oval:'橢圓物',capsule:'膠囊',tablet:'圓錠'}[kind]))
    }
  }
  await page.close()
}

// Check the actual JPEG encoder, worker and camera input. A matching
// total alone cannot distinguish a split tablet from a missed one.
async function checkPolygons(browser) {
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(pathToFileURL(path.resolve('index.html')).href)
  let workers=0
  page.on('worker',()=>workers++)
  const cases=await page.evaluate(async()=>{
    const canvas=document.createElement('canvas')
    canvas.width=960
    canvas.height=720
    const g=canvas.getContext('2d')
    g.fillStyle='#eeeae5'
    g.fillRect(0,0,960,720)
    const expected=[]
    const shapes=['正方形','梯形','三角形','五邊形','六邊形','八邊形']
    for(let row=0;row<3;row++) for(let col=0;col<6;col++) {
      const n=[4,4,3,5,6,8][col]
      const x=155+130*col, y=160+200*row, r=[62,49,57][row]
      const points=col===0 ? [[-1,-1],[1,-1],[1,1],[-1,1]] :
        col===1 ? [[-.5,-.8],[.5,-.8],[1,.8],[-1,.8]] :
        Array.from({length:n},(_,k)=>[Math.cos(2*k*Math.PI/n),Math.sin(2*k*Math.PI/n)])
      const rgb=['#3473d3','#d357a3','#339b73'][row]
      expected.push([x,y,['藍色','粉色','綠色'][row]+shapes[col]+'錠'])
      g.save()
      g.translate(x,y)
      g.rotate(row*(col+1)*.29)
      g.beginPath()
      g.moveTo((points[0][0]+points[n-1][0])*r/2,(points[0][1]+points[n-1][1])*r/2)
      points.forEach(([u,v],i)=>{
        const [a,b]=points[(i+1)%n]
        g.arcTo(u*r,v*r,a*r,b*r,.14*r)
      })
      g.closePath()
      g.fillStyle=rgb
      g.shadowColor='rgba(0,0,0,.25)'
      g.shadowOffsetY=3
      g.shadowBlur=3
      g.fill()
      if(row===1) {
        g.shadowColor='transparent'
        g.fillStyle='rgba(0,0,0,.32)'
        g.fillRect(-r*.4,-1.5,r*.8,3)
      }
      g.restore()
    }
    const cases=[]
    for(const scale of [1,.5]) {
      const image=document.createElement('canvas')
      image.width=canvas.width*scale
      image.height=canvas.height*scale
      image.getContext('2d').drawImage(canvas,0,0,image.width,image.height)
      cases.push({scale,expected,base64:image.toDataURL('image/jpeg',.4).split(',')[1]})
    }
    return cases
  })
  for(const {scale,expected,base64} of cases) {
    const name='shapes-'+scale+'.jpg'
    await page.locator('#camera').setInputFiles({name,mimeType:'image/jpeg',buffer:Buffer.from(base64,'base64')})
    await page.waitForFunction(width=>current?.width===width && document.querySelector('#busy').hidden,960*scale)
    const marks=await page.evaluate(()=>current.marks)
    assert.equal(marks.length,expected.length,'JPEG at scale '+scale)
    for(const [x,y,label] of expected) {
      const nearby=marks.filter(p=>Math.hypot(p.x/scale-x,p.y/scale-y)<15)
      assert.deepEqual(nearby.map(p=>p.label),[label],label+' at '+[x,y]+' scale '+scale)
    }
    assert.equal(await page.locator('.mark').count(),expected.length)
    assert.equal(await page.locator('#groups .name').count(),expected.length)
  }
  assert.ok(workers>=cases.length)
  // A correct total can conceal two half-tablets and a missed capsule.
  // Check the centre and label of each object, including the scored ones.
  const {img,truth}=mixedTablets()
  const actual=await page.evaluate(async base64=>{
    const source=new Image()
    source.src='data:image/png;base64,'+base64
    await source.decode()
    const canvas=document.createElement('canvas')
    canvas.width=source.width
    canvas.height=source.height
    canvas.getContext('2d').drawImage(source,0,0)
    const jpeg=await new Promise(done=>canvas.toBlob(done,'image/jpeg',.55))
    const photo=await Photos.read(jpeg)
    URL.revokeObjectURL(photo.url)
    return photo.marks
  },encode(img).toString('base64'))
  assert.equal(actual.length,truth.length,JSON.stringify(actual))
  for(const [x,y,label] of truth) {
    const local=actual.filter(p=>Math.hypot(p.x-x,p.y-y)<8)
    assert.deepEqual(local.map(m=>m.label),[label],label+' at '+[x,y])
  }
  assert.deepEqual(errors,[])
  await page.close()
}

async function check() {
  const browser=await chromium.launch()
  try {
    await checkCamera(browser)
    await checkCompressed(browser)
    await checkPolygons(browser)
    const page=await browser.newPage({viewport:{width:1440,height:940}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
    page.on('request',r=>{if(/^https?:/.test(r.url())) errors.push(r.url())})
    await page.goto(pathToFileURL(path.resolve('index.html')).href)
    const $=s=>page.locator(s)
    const count=async n=> {
      await page.waitForFunction(n=>document.getElementById('total').textContent===String(n), n, {timeout:8000})
    }
    await count(18)
    assert.equal(await $('#groups .group').count(),3)
    const blue=[170,215,231],red=[235,108,99]
    const photo={name:'一號.png',mimeType:'image/png',buffer:png([[100,100,28,blue],
      [200,150,28,blue],[330,150,25,red]])}
    // Capture the busy state on its first frame, before either worker can finish.
    const busyState=page.waitForFunction(()=>{
      if (document.getElementById('busy').hidden) return false
      const blocked=selector=>{
        const el=document.querySelector(selector)
        return el.disabled || !!el.closest('[inert]')
      }
      return ['#exportCsv','#exportImage','#groups button','#removePhoto','.thumb'].map(blocked)
    })
    await $('#files').setInputFiles([photo,{...photo,name:'二號.png'}])
    assert.deepEqual(await (await busyState).jsonValue(),[true,true,true,true,true],
      'previous results must not be exportable or editable during a new batch')
    await count(3)
    await page.waitForSelector('#strip .thumb:nth-of-type(2)')
    assert.equal(await $('#groups .group').count(),2)
    await $('#batch').click()
    await count(6)
    await $('#single').click()
    await $('#add').click()
    await $('#picture').click({position:{x:25,y:35}})
    await count(4)
    await $('#undo').click()
    await count(3)
    await $('#erase').click()
    await $('.mark').first().click()
    await count(2)
    await $('#undo').click()
    await count(3)
    await $('#inspect').click()
    await $('.mark').first().click()
    await $('#labelText').fill('校正類別')
    await $('#saveLabel').click()
    assert.equal(await $('#groups .group').count(),3)
    await $('#zoomIn').click()
    await $('#fit').click()
    await $('#original').click()
    assert.equal(await $('.mark:visible').count(),0)
    await $('#original').click()
    assert.equal(await $('.mark:visible').count(),3)
    let report
    for(const [button,ext] of [['#exportImage','.png'],['#exportCsv','.csv']]) {
      const pending=page.waitForEvent('download')
      await $(button).click()
      const file=await pending
      assert.ok(file.suggestedFilename().endsWith(ext))
      const bytes=require('node:fs').readFileSync(await file.path())
      if (ext==='.csv') assert.ok(bytes.toString().includes('校正類別'))
      else {
        assert.ok(bytes.readUInt32BE(20)>380)
        report=bytes
      }
    }
    await $('#strip .thumb').nth(1).click()
    assert.equal(await $('#groups .group').count(),2)
    for (const width of [320,390,768,1024,1440]) {
      await page.setViewportSize({width,height:850})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), 'width '+width)
    }
    await $('#files').setInputFiles({...photo,name:'broken.png',buffer:Buffer.from('bad')})
    await $('#notice').filter({hasText:/無法/}).waitFor()
    await count(3)
    await $('#files').setInputFiles({...photo,name:'空白.png',buffer:png([])})
    await count(0)
    await $('#files').setInputFiles({...photo,name:'統計圖.png',buffer:report})
    await page.waitForFunction(()=>document.getElementById('filename').textContent==='統計圖.png')
    assert.match(await $('#hint').innerText(),/已標記/)
    const box=await $('#picture').boundingBox()
    assert.ok(Math.abs(box.height/box.width-380/480)<.01,'omit the previous statistics from the photo')
    const pending=page.waitForEvent('download')
    await $('#exportImage').click()
    const bytes=require('node:fs').readFileSync(await (await pending).path())
    const groups=await $('#groups .group').count()
    assert.equal(bytes.readUInt32BE(20),380+13*(4+2*groups),'only one footer on export')
    assert.deepEqual(errors,[])
    console.log('Offline UI, mixed batch, corrections, downloads, failure handling and responsive widths passed.')
  } finally {
    await browser.close()
  }
}
check().catch(e=>{console.error(e); process.exitCode=1})
