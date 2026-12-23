// Run against the exact offline folder a user opens. No development server.
const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
const path = require('node:path')
const { scene } = require('./scene')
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

async function check() {
  const browser=await chromium.launch()
  try {
    await checkCamera(browser)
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
