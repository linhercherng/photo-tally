const Photos=(()=>{
  const palette=['#006658','#3358ab','#ab451c','#763999','#9c2e50','#285468','#785018','#504898']
  function paint(label,labels) {
    return palette[labels.indexOf(label)%palette.length]
  }

  // A blob worker also works from file://. Only raster data crosses the
  // worker boundary. No user file names or code are inserted in the script.
  async function analyze(pixels) {
    if(!window.Worker) return detect(pixels)
    const source=detect.toString()+'\nself.onmessage=e=>postMessage(detect(e.data))'
    const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
    let worker
    try {
      worker=new Worker(url)
      return await new Promise((resolve,reject)=>{
        worker.onmessage=e=>resolve(e.data)
        worker.onerror=e=>reject(new Error(e.message))
        worker.postMessage(pixels)
      })
    } catch {
      return detect(pixels)
    } finally {
      worker?.terminate()
      URL.revokeObjectURL(url)
    }
  }
  function canvas(w,h) {
    const element=document.createElement('canvas')
    element.width=w
    element.height=h
    return element
  }
  function blob(element) {
    return new Promise((resolve,reject)=>element.toBlob(file=>{
      if(file) resolve(file)
      else reject(new Error('無法產生圖片'))
    },'image/png'))
  }
  async function read(file) {
    const demo=!file
    if(file && !/^image\/(jpe?g|png|webp|avif|heic|heif|bmp)$/i.test(file.type) &&
        !(!file.type && /\.(jpe?g|png|webp|avif|heic|heif|bmp)$/i.test(file.name))) {
      throw new Error('不支援此格式')
    }
    const url=URL.createObjectURL(file || await blob(samplePhoto()))
    try {
      const img=new Image()
      img.src=url
      await img.decode()
      const width=img.naturalWidth, height=img.naturalHeight
      const ratio=Math.min(1,810/Math.min(width,height),1280/Math.max(width,height))
      const reduced=canvas(Math.max(1,Math.round(width*ratio)),Math.max(1,Math.round(height*ratio)))
      const ctx=reduced.getContext('2d')
      ctx.fillStyle='white'
      ctx.fillRect(0,0,reduced.width,reduced.height)
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(img,0,0,reduced.width,reduced.height)
      const raw=await analyze(ctx.getImageData(0,0,reduced.width,reduced.height))
      const marks=raw.map(p=>({...p,x:p.x*width/reduced.width,y:p.y*height/reduced.height,r:p.r/ratio}))
      // Keep only a small preview in the strip, even for 12 MP camera files.
      const scale=Math.min(1,192/Math.max(reduced.width,reduced.height))
      const thumb=canvas(Math.max(1,Math.round(reduced.width*scale)),Math.max(1,Math.round(reduced.height*scale)))
      thumb.getContext('2d').drawImage(reduced,0,0,thumb.width,thumb.height)
      return {name:demo?'混合膠囊與圓錠':file.name,demo,url,thumb:thumb.toDataURL('image/jpeg',.82),
        marks,width,height,history:[]}
    } catch (error) {
      URL.revokeObjectURL(url)
      throw error
    }
  }

  function download(data,name) {
    const url=URL.createObjectURL(data)
    const link=document.createElement('a')
    link.download=name
    link.href=url
    link.click()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
  }

  async function annotated(photo,labels) {
    const image=new Image()
    image.src=photo.url
    const counts=Tally.summarize([photo])
    const marks=photo.marks
    const factor=Math.min(1,4096/Math.max(photo.width,photo.height))
    const w=Math.max(1,Math.round(photo.width*factor)), h=Math.max(1,Math.round(photo.height*factor))
    const size=Math.max(13,Math.round(Math.max(480,w)/40))
    const width=Math.max(480,w)
    const out=canvas(width,h+size*(4+2*counts.size))
    const c=out.getContext('2d')
    await image.decode()
    c.fillStyle='white'
    c.fillRect(0,0,out.width,out.height)
    const left=Math.floor((width-w)/2)
    c.drawImage(image,left,0,w,h)
    c.textBaseline='middle'
    c.textAlign='center'
    for(const [i,p] of marks.entries()) {
      const radius=Math.max(7,p.r*factor*.56)
      const x=Math.min(width-radius,Math.max(radius,left+p.x*factor))
      const y=Math.min(h-radius,Math.max(radius,p.y*factor))
      c.beginPath()
      c.arc(x,y,radius,0,Math.PI*2)
      c.fillStyle=paint(p.label,labels)
      c.fill()
      c.strokeStyle='white'
      c.lineWidth=radius*.11
      c.stroke()
      c.fillStyle='white'
      c.font='bold '+radius*(i>=99?.82:1.05)+'px Arial'
      c.fillText(String(i+1),x,y+radius*.06)
    }
    c.fillStyle='#102f2a'
    c.textAlign='left'
    c.font='bold '+Math.round(size*1.25)+'px "Microsoft JhengHei", sans-serif'
    c.fillText('共 '+marks.length+' 顆',size,h+size*1.5)
    c.textAlign='right'
    c.font=size*.79+'px "Microsoft JhengHei", sans-serif'
    c.fillText('逐粒點算   /   依外觀分組，請逐顆核對',width-size,h+size*1.5,width*.64)
    let y=h+size*3.65
    c.font='bold '+size+'px "Microsoft JhengHei", sans-serif'
    for(const [label,n] of counts) {
      c.fillStyle=paint(label,labels)
      c.beginPath()
      c.arc(1.43*size,y,.39*size,0,Math.PI*2)
      c.fill()
      c.textAlign='left'
      c.fillStyle='#193733'
      c.fillText(label,size*2.36,y,width-size*8)
      c.textAlign='right'
      c.fillText(n+' 顆',width-size,y)
      y+=size*2
    }
    return blob(out)
  }
  return {read,download,annotated,paint}
})()
