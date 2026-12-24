'use strict'

const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require('playwright')
const {compare}=require('./compare')
const cases=require('./real-photos.json')

async function main(){
  if(!process.argv[2])throw new Error('請指定含有實拍原圖的資料夾')
  const browser=await chromium.launch()
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true})
    await page.route(/^https?:/,route=>route.abort())
    await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href)
    const input=await page.evaluateHandle(()=>{
      const element=document.createElement('input')
      element.type='file'
      document.body.append(element)
      return element
    })
    const totals={}
    for(const {file,items} of cases){
      await input.asElement().setInputFiles(path.resolve(process.argv[2],file))
      for(const [size,quality] of [[0,1],[480,.45],[320,.35]]){
        const photo=await input.evaluate(async(el,{size,quality})=>{
          let file=el.files[0]
          if(size){
            const img=new Image()
            img.src=URL.createObjectURL(file)
            await img.decode()
            const c=document.createElement('canvas')
            const scale=size/Math.max(img.naturalWidth,img.naturalHeight)
            c.width=Math.round(img.naturalWidth*scale)
            c.height=Math.round(img.naturalHeight*scale)
            const g=c.getContext('2d')
            g.imageSmoothingQuality='high'
            g.drawImage(img,0,0,c.width,c.height)
            URL.revokeObjectURL(img.src)
            file=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',quality))
            if(!file)throw new Error('JPEG 編碼失敗')
          }
          const {width,height,marks,url}=await Photos.read(file)
          URL.revokeObjectURL(url)
          return {width,height,marks}
        },{size,quality})
        const result=compare(items,photo)
        const row=totals[size]??={exact:0}
        if(!result.missed&&!result.duplicates&&!result.other)row.exact++
        for(const [key,n] of Object.entries(result))row[key]=(row[key]||0)+n
        console.log(JSON.stringify({file,size,...result}))
      }
    }
    console.table(totals)
  } finally {
    await browser.close()
  }
}
main().catch(error=>{console.error(error);process.exitCode=1})
