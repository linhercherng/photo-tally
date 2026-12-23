// Run against the exact offline folder a user opens. No development server.
const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
const path = require('node:path')
const { scene } = require('./scene')
const zlib = require('node:zlib')

function png(pills) {
  const {data,width,height}=scene(pills)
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
    for(const [button,ext] of [['#exportImage','.png'],['#exportCsv','.csv']]) {
      const pending=page.waitForEvent('download')
      await $(button).click()
      const file=await pending
      assert.ok(file.suggestedFilename().endsWith(ext))
      const bytes=require('node:fs').readFileSync(await file.path())
      if (ext==='.csv') assert.ok(bytes.toString().includes('校正類別'))
      else assert.ok(bytes.readUInt32BE(20)>380)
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
    assert.deepEqual(errors,[])
    console.log('Offline UI, mixed batch, corrections, downloads, failure handling and responsive widths passed.')
  } finally {
    await browser.close()
  }
}
check().catch(e=>{console.error(e); process.exitCode=1})
