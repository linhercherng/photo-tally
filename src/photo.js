const Photos=(()=>{
  const palette=['#006658','#3358ab','#ab451c','#763999','#9c2e50','#285468','#785018','#504898']
  const keys=palette.map(hex=>hex.slice(1).match(/../g).map(v=>parseInt(v,16)))
  const legendSize=width=>Math.max(13,Math.round(width/40))
  function paint(label,labels) {
    return palette[labels.indexOf(label)%palette.length]
  }

  // A blob worker also works from file://. Only raster data crosses the
  // worker boundary. No user file names or code are inserted in the script.
  async function analyze(pixels) {
    if(!window.Worker) return detect(pixels)
    const source=[detectOvals,blisterPills,detectPolygons,trayShapes,mixedPills,detect].join('\n')+
      '\nself.onmessage=e=>postMessage(detect(e.data))'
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
  // Only trim our own export layout. Check the colour key(s), white
  // gutters and title ink together so a plain light tray stays intact.
  function photoHeight(img) {
    const w=img.naturalWidth, h=img.naturalHeight
    if(w<240 || h<w*.16 || h>w*5) return h
    const scale=Math.min(1,520/w)
    const preview=canvas(Math.round(w*scale),Math.round(h*scale))
    const ctx=preview.getContext('2d')
    ctx.drawImage(img,0,0,preview.width,preview.height)
    const {data,width,height}=ctx.getImageData(0,0,preview.width,preview.height)
    function pixel(x,y) {
      const i=4*(Math.round(y)*width+Math.round(x))
      return [data[i],data[i+1],data[i+2]]
    }
    const white=rgb=>rgb.every(v=>v>238)
    const size=w>=480?legendSize(w):w/40
    // A resized export can have smaller legend text than a new export
    // of equal width. Test both layouts, then locate the actual boundary.
    const nativeRows=legendRows(size*scale)
    const rows=nativeRows || legendRows(w*scale/40)
    if(!rows) return h
    function legendRows(u) {
      let rows=0
      while((6+2*rows)*u<height) {
        const y=height-(2.35+2*rows)*u
        const dot=pixel(1.43*u,y)
        if(!keys.some(rgb=>rgb.every((v,i)=>Math.abs(v-dot[i])<45)) ||
            !white(pixel(.5*u,y)) || !white(pixel(2*u,y))) break
        rows++
      }
      if(!rows) return 0
      const top=height-(4+2*rows)*u
      let ink=0
      for(let x=0;x<width;x+=u/2) if(!white(pixel(x,top+.35*u))) return 0
      for(let y=top+.8*u;y<top+2.3*u;y++) {
        for(let x=u;x<6*u;x++) if(pixel(x,y).every(v=>v<130)) ink++
      }
      return ink>u*u*.3 ? rows : 0
    }
    // An exact export uses integer font sizes. A phone can resize the
    // report after export, so check the white boundary for rounding drift.
    const original=h-(4+2*rows)*size
    const scaled=Math.round(h-(4+2*rows)*w/40)
    const start=Math.min(original,scaled)-1
    const lines=Math.abs(original-scaled)+2
    if(start>0 && lines>2) {
      ctx.drawImage(img,0,start,w,lines,0,0,width,lines)
      const strip=ctx.getImageData(0,0,width,lines).data
      const blank=y=>{
        let light=0
        for(let j=y*width*4;j<(y+1)*width*4;j+=4)
          if(Math.min(strip[j],strip[j+1],strip[j+2])>249) light++
        return light>.96*width
      }
      for(let y=1;y<lines;y++) if(blank(y) && !blank(y-1)) return start+y
    }
    return nativeRows ? Math.round(original) : scaled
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
      const width=img.naturalWidth, height=photoHeight(img)
      const report=height!==img.naturalHeight
      const limit=Math.min(810/Math.min(width,height),1280/Math.max(width,height))
      const reduced=canvas(1,1)
      async function analyzeAt(ratio) {
        reduced.width=Math.max(1,Math.round(width*ratio))
        reduced.height=Math.max(1,Math.round(height*ratio))
        const ctx=reduced.getContext('2d')
        ctx.fillStyle='white'
        ctx.fillRect(0,0,reduced.width,reduced.height)
        ctx.imageSmoothingQuality=ratio>1?'low':'high'
        ctx.drawImage(img,0,0,width,height,0,0,reduced.width,reduced.height)
        const pixels=ctx.getImageData(0,0,reduced.width,reduced.height)
        const raw=await analyze({data:pixels.data,width:pixels.width,height:pixels.height,
          reportKeys:report?keys:null})
        return raw.map(p=>({...p,x:p.x*width/reduced.width,y:p.y*height/reduced.height,r:p.r/ratio}))
      }
      let marks=await analyzeAt(Math.min(1,limit))
      // Tiny capsule ends are easily quantized into the same gradient bin.
      // Re-evaluate at finer spacing only for a repeated capsule group.
      // Keep large tablets within the detector's radius range.
      const isCapsule=p=>p.label.endsWith('膠囊')
      const shaped=marks.filter(p=>p.label.endsWith('形錠')).length>=2
      const capsules=marks.filter(isCapsule)
      if(!marks[0]?.mixed && limit>1.25 && capsules.filter(p=>p.r<15).length>=(shaped?2:3)) {
        const other=marks.filter(p=>!p.label.endsWith('膠囊') && !p.uncertain)
        const scale=other.reduce((s,p)=>Math.min(s,62/p.r),Math.min(2,limit))
        if(scale>1.25) {
          const fine=await analyzeAt(scale)
          // In a mixed tray, enlarging a JPEG can erase a scored edge.
          // Prefer the native pass if it retained more distinct bodies.
          const complete=fine.filter(isCapsule)
          const doubtful=items=>items.filter(p=>p.uncertain).length
          const stable=!shaped || fine.length>marks.length ||
            (fine.length===marks.length && (complete.length>capsules.length || doubtful(fine)<=doubtful(marks)))
          if(stable && complete.length>=3 && other.every(p=>
            fine.some(q=>q.label===p.label && Math.hypot(q.x-p.x,q.y-p.y)<p.r))) marks=fine
          else if(shaped && stable && complete.length>capsules.length &&
              complete.filter(p=>!p.uncertain).length>=3 &&
              capsules.every(p=>complete.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<p.r))) {
            // Enlarging may resolve the second half of a capsule while
            // losing a faint tablet. Keep an unmatched native tablet only
            // outside every new outline, including the elongated ends.
            const isolated=other.filter(p=>fine.every(q=>
              Math.hypot(q.x-p.x,q.y-p.y)>(isCapsule(q)?p.r+2.5*q.r:.89*(p.r+q.r))))
            marks=fine.concat(isolated.map(p=>({...p,uncertain:true}))).sort((a,b)=>a.y-b.y || a.x-b.x)
          }
        }
      }
      // Keep only a small preview in the strip, even for 12 MP camera files.
      const scale=Math.min(1,192/Math.max(reduced.width,reduced.height))
      const thumb=canvas(Math.max(1,Math.round(reduced.width*scale)),Math.max(1,Math.round(reduced.height*scale)))
      thumb.getContext('2d').drawImage(reduced,0,0,thumb.width,thumb.height)
      return {name:demo?'混合膠囊與圓錠':file.name,demo,url,thumb:thumb.toDataURL('image/jpeg',.82),
        marks,width,height,report,history:[]}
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
    // At thumbnail size the minimum readable number can cover two items.
    // Enlarge only the export, keeping the original counting coordinates.
    const longest=Math.max(photo.width,photo.height)
    const radii=marks.map(p=>p.r).sort((a,b)=>a-b)
    const typical=radii[Math.floor(radii.length/4)]
    const enlarge=longest<480 && typical>0 ? Math.min(6,Math.ceil(18/typical)) : 1
    const factor=Math.min(Math.max(1,enlarge),4096/longest)
    const w=Math.max(1,Math.round(photo.width*factor)), h=Math.max(1,Math.round(photo.height*factor))
    const width=Math.max(480,w)
    const size=legendSize(width)
    const out=canvas(width,h+size*(4+2*counts.size))
    const c=out.getContext('2d')
    await image.decode()
    c.fillStyle='white'
    c.fillRect(0,0,out.width,out.height)
    const left=Math.floor((width-w)/2)
    c.drawImage(image,0,0,photo.width,photo.height,left,0,w,h)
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
