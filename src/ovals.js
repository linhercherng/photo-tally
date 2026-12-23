// Find repeated, strongly coloured short ovals. Distance peaks supply a
// scale even when a whole pile is one connected component.
function detectOvals(image, colour, badges=[]) {
  const {width:w,height:h,data}=image
  const n=w*h, span=Math.min(w,h)
  const minRadius=Math.max(6,span*.014), coreMinimum=2.5
  const tones=new Uint8Array(n), value=new Uint8Array(n)
  const groups=new Map()
  for(let i=0;i<n;i++) {
    const r=data[4*i],g=data[4*i+1],b=data[4*i+2]
    const hi=Math.max(r,g,b), lo=Math.min(r,g,b)
    if(hi<50 || lo>.44*hi) continue
    const name=colour([r,g,b])
    if(name==='黑') continue
    if(!groups.has(name)) groups.set(name,{id:groups.size+1,count:0,edge:0,muted:0,hist:new Uint32Array(256)})
    const group=groups.get(name)
    tones[i]=group.id
    value[i]=hi
    group.hist[hi]++
    group.count++
    // Avoid a single-channel mask for mixed hues such as teal.
    const middle=r+g+b-hi-lo
    if(lo>=.2*hi && middle-lo<=.4*(hi-lo)) group.muted++
    if(i<w || i>=n-w || i%w===0 || (i+1)%w===0) group.edge++
  }

  // Only reports can contain large, white-ringed discs from our palette.
  // Sample an enclosed hole without changing the underlying photograph.
  function badge(queue,tail) {
    if(!image.reportKeys || tail>Math.PI*(.1*span)**2) return false
    let ink=0, white=0, samples=0
    const stride=Math.max(1,Math.floor(tail/80))
    for(let i=0;i<tail;i+=stride) {
      const j=4*queue[i]
      if(Math.min(data[j],data[j+1],data[j+2])>210) white++
      else if(image.reportKeys.some(rgb=>rgb.every((v,c)=>Math.abs(v-data[j+c])<42))) ink++
      samples++
    }
    return ink>samples*.35 && white>samples*.06
  }

  // In dim clusters, shadows and pale streaks break a simple saturation
  // threshold. Measure how much the dominant channel exceeds the others.
  function channelMask(channel) {
    const selected=new Uint8Array(n), difference=new Uint8Array(n)
    for(let i=0;i<n;i++) {
      const j=i*4, hi=data[j+channel]
      const a=data[j+(channel+1)%3], b=data[j+(channel+2)%3]
      if(hi<30 || hi<Math.max(a,b) || Math.abs(a-b)>.4*(hi-Math.min(a,b))) continue
      selected[i]=1
      difference[i]=hi-Math.max(a,b)
    }
    return {selected,difference}
  }

  // Fill small specular holes before thresholding. Dark contact lines
  // must survive, since they are often the only boundary between pieces.
  function maskFor(group,level,channel) {
    const muted=channel>=0
    const {selected,difference}=muted?channelMask(channel):{selected:tones,difference:value}
    const id=muted?1:group.id
    const mask=new Uint8Array(n)
    const queue=new Int32Array(n)
    for(let i=0;i<n;i++) {
      if(selected[i]===id || mask[i]) continue
      let tail=1, open=false, coloured=0, bright=0
      queue[0]=i
      mask[i]=1
      for(let head=0;head<tail;head++){
        const p=queue[head]
        if(tones[p]) coloured++
        if(muted && data[p*4+channel]>level*1.45) bright++
        if(p<w || p>=n-w || p%w===0 || (p+1)%w===0) open=true
        for(const j of [p-1,p+1,p-w,p+w]){
          if(j<0 || j>=n || mask[j] || selected[j]===id) continue
          mask[j]=1
          queue[tail++]=j
        }
      }
      // A coloured badge can be larger than a reflection. Avoid filling
      // pale gaps between four tightly packed neighbours as well.
      const small=muted ? bright>tail*.5 && tail<n*.0015 :
        tail<(coloured>tail*.35 ? n*.003 : n*.00065)
      if(!open && (small || badge(queue,tail))) {
        for(let k=0;k<tail;k++) mask[queue[k]]=2
      }
    }
    // Keep dark seams even after the encoder averages adjacent colours.
    const floor=muted ? Math.round(level*.27) : level*.66
    for(let i=0;i<n;i++) mask[i]=Number(mask[i]===2 || selected[i]===id && difference[i]>=floor)
    return mask
  }

  // A disc on an existing report can hide the entire centre of a dark
  // object. Use it as a seed only if the surrounding colour agrees.
  function coveredPeaks(mask) {
    const hints=[]
    for(const {x,y,r} of badges) {
      let hits=0
      for(let k=0;k<24;k++) {
        const angle=k*Math.PI/12
        const a=Math.round(x+r*Math.cos(angle)*1.35), b=Math.round(y+r*Math.sin(angle)*1.35)
        if(a>=0 && a<w && b>=0 && b<h) hits+=mask[b*w+a]
      }
      if(hits<9) continue
      hints.push({x:Math.round(x),y:Math.round(y),r:r*2})
      for(let b=Math.max(0,Math.floor(y-r*1.23));b<=Math.min(h-1,y+r*1.23);b++) {
        for(let a=Math.max(0,Math.floor(x-r*1.23));a<=Math.min(w-1,x+r*1.23);a++) {
          if((a-x)**2+(b-y)**2<(1.23*r)**2) mask[b*w+a]=1
        }
      }
    }
    return hints
  }
  function distancePeaks(mask,spacing,minimum=minRadius) {
    // Two chamfer passes approximate distance to the nearest background.
    const d=new Float32Array(n)
    for(let i=w+1;i<n-w-1;i++) if(mask[i] && i%w>0 && (i+1)%w>0)
      d[i]=Math.min(d[i-1]+1,d[i-w]+1,d[i-w-1]+Math.SQRT2,d[i-w+1]+Math.SQRT2)
    for(let i=n-w-2;i>w;i--) if(d[i])
      d[i]=Math.min(d[i],d[i+1]+1,d[i+w]+1,d[i+w+1]+Math.SQRT2,d[i+w-1]+Math.SQRT2)
    const peaks=[]
    for(let i=w+1;i<n-w-1;i++) {
      const r=d[i]
      if(r<minimum || r>span*.16 || r<d[i-1] || r<d[i+1] ||
         r<d[i-w] || r<d[i+w] || r<d[i-w-1] || r<d[i-w+1] ||
         r<d[i+w-1] || r<d[i+w+1]) continue
      // A long flat ridge indicates parallel straight edges, not a centre.
      const step=Math.ceil(.6*r)
      if(d[i-step]===r || d[i+step]===r || d[i-step*w]===r || d[i+step*w]===r) continue
      peaks.push({x:i%w,y:Math.floor(i/w),r})
    }
    // Merge nearby peaks along each object's long axis.
    const keep=[]
    for(const p of peaks.sort((a,b)=>b.r-a.r)) {
      if(keep.every(q=>(p.x-q.x)**2+(p.y-q.y)**2>(spacing*q.r)**2)) keep.push(p)
      if(keep.length>500) return []
    }
    return keep
  }

  // Assign local foreground to its nearest centre, then estimate elongation
  // from the eigenvalues of each region's second moments.
  function regions(mask,points) {
    const owner=new Uint16Array(n)
    const cost=new Float32Array(n).fill(Infinity)
    for(const [k,p] of points.entries()) {
      const reach=Math.ceil(1.88*p.r)
      for(let y=Math.max(0,p.y-reach); y<=Math.min(h-1,p.y+reach);y++) {
        for(let x=Math.max(0,p.x-reach); x<=Math.min(w-1,p.x+reach);x++) {
          const j=y*w+x
          if(!mask[j]) continue
          const dist=(p.x-x)**2+(p.y-y)**2
          if(dist<reach*reach && dist<cost[j]) {
            owner[j]=k+1
            cost[j]=dist
          }
        }
      }
    }
    const moments=points.map(()=>({x:0,y:0,xx:0,yy:0,xy:0,count:0}))
    for(let i=0;i<n;i++) {
      if(!owner[i]) continue
      const a=moments[owner[i]-1]
      const x=i%w, y=Math.floor(i/w)
      a.count++
      a.x+=x; a.y+=y; a.xx+=x*x; a.yy+=y*y; a.xy+=x*y
    }
    return moments.map((a,k)=>{
      const {r}=points[k]
      const x=a.x/a.count,y=a.y/a.count
      const xx=a.xx/a.count-x*x,yy=a.yy/a.count-y*y,xy=a.xy/a.count-x*y
      const delta=Math.hypot(xx-yy,2*xy)
      const ratio=Math.sqrt((xx+yy+delta)/(xx+yy-delta))
      const area=a.count/(Math.PI*r*r)
      return {x,y,r,ratio,area,circular:ratio<1.1 && area<1.18}
    })
  }
  // On thumbnails, subsampled chroma can join an entire pile into one
  // component. The dominant channel still contains the dark contact lines.
  // Estimate the scale from those smaller cores, allowing narrow peaks.
  function smallCores(level,channel,foreground) {
    const mask=new Uint8Array(n)
    for(let i=0;i<n;i++) {
      const j=4*i,c=data[j+channel],a=data[j+(channel+1)%3],b=data[j+(channel+2)%3]
      const d=c-Math.max(a,b)
      if(c>.6*level && d>.25*level && d>=1.5*Math.abs(a-b)) mask[i]=1
    }
    const peaks=distancePeaks(mask,1.6,coreMinimum)
    if(peaks.length<3) return null
    // Trim the tails to avoid both thin streaks and remaining merged blobs.
    const trim=Math.floor(peaks.length/4)
    const middle=peaks.slice(trim,peaks.length-trim)
    const mean=middle.reduce((sum,p)=>sum+p.r,0)/middle.length
    // When the two masks agree, the outer boundary is a useful lower
    // bound on size. If many neighbours merge, trust the inner cores.
    const merged=peaks.length>1.5*foreground.length
    const inner=Math.round(2*mean)/2
    if(!merged && inner>=minRadius) return null
    const radius=merged ? inner : Math.max(inner,foreground[Math.floor(foreground.length/2)].r)
    return {mask,peaks,radius}
  }
  // Distance peaks can slide onto a pale streak, or disappear when JPEG
  // subsampling bridges two dark objects. Score the inside and the dim
  // rim of an oriented ellipse independently of the binary mask.
  const scales=[.74,.86,.98,1.10]
  function fitOvals(level,channel,radius,tiny,refit=false) {
    const field=new Float32Array(n)
    const core=tiny ? new Uint8Array(n) : null
    const saturation=level*(tiny ? .55 : .65)
    for(let i=0;i<n;i++) {
      const j=4*i,c=data[j+channel],a=data[j+(channel+1)%3],b=data[j+(channel+2)%3]
      const d=c-Math.max(a,b)
      if(d>Math.abs(a-b)*1.1) field[i]=Math.max(0,Math.min(1,d/saturation,(c/level-.22)*1.4))
      if(core && d>2.7*Math.abs(a-b) && d>.24*c && d>.2*level) core[i]=1
    }
    const step=Math.max(1,Math.round(.21*radius))
    const seeds=[]
    const pad=Math.ceil(2*radius)
    // Sample from both ends so rotating a photo does not change which
    // side of a narrow contact line gets visited by a coarse grid.
    function grid(length) {
      const points=[], mid=Math.floor(length/2)
      for(let a=pad;a<mid;a+=step) points.push(a,length-1-a)
      if(length%2 && mid>=pad) points.push(mid)
      return points
    }
    const rows=grid(h), cols=grid(w)
    for(const y of rows) for(const x of cols) {
      const j=y*w+x, a=2*step, b=w*a
      // A warm background can have the same dominant channel. Require
      // agreement at several points in the interior, not just one pixel.
      if(core && core[j]+core[j-a]+core[j+a]+core[j-b]+core[j+b]<3) continue
      if(field[j]+field[j-a]+field[j+a]+field[j-b]+field[j+b]>1.9)
        seeds.push({x,y,j,score:0})
      if(seeds.length>18000) return []
    }
    // Reuse the same offsets for every location. The outer three samples
    // allow for small changes of perspective and edge blur.
    const rays=24
    for(const scale of scales) for(let angle=0;angle<10;angle++) {
      const r=radius*scale,u=Math.cos(angle*Math.PI/10),v=Math.sin(angle*Math.PI/10)
      const offsets=[]
      for(let i=0;i<rays;i++) {
        const t=i*Math.PI*2/rays,a=r*1.5*Math.cos(t),b=r*Math.sin(t)
        for(const k of [.44,.73,.95,1.08,1.2])
          offsets.push(Math.round((a*v+b*u)*k)*w+Math.round((a*u-b*v)*k))
      }
      for(const p of seeds) {
        const j=p.j
        let sum=0
        for(let i=0;i<offsets.length;i+=5) {
          const inner=field[j+offsets[i]],mid=field[j+offsets[i+1]]
          const rim=Math.min(field[j+offsets[i+2]]+.05,field[j+offsets[i+3]],field[j+offsets[i+4]]+.05)
          sum+=inner*.44+mid*.56-rim*.8
        }
        // Give the centre a small vote against a fit straddling a dark
        // seam. A single pixel is unreliable in the thumbnail core mask.
        const score=sum/rays*(tiny ? 1 : .9+.1*field[j])
        if(score>p.score) Object.assign(p,{score,r,u,v})
      }
    }
    // Suppress competing fits along each ellipse's own long axis. Two
    // side-by-side neighbours can have much closer centres than end-to-end.
    function extent(p,x,y) {
      const t=p.u*x+p.v*y
      // A pale stripe can leave a small, convincing match at either end.
      // Reserve space for the whole body when its width is resolved.
      const r=tiny && !refit ? p.r : Math.max(p.r,.9*radius)
      return r/Math.sqrt(1-(1-1/1.5**2)*t*t)
    }
    const keep=[]
    const clearance=tiny ? .86 : .81
    const minimum=tiny ? .275 : .255
    for(const p of seeds.filter(p=>p.score>minimum).sort((a,b)=>b.score-a.score)) {
      if(keep.every(q=>{
        const x=q.x-p.x,y=q.y-p.y,d=Math.sqrt(x*x+y*y)
        return d>3.5*radius || d>clearance*(extent(p,x/d,y/d)+extent(q,x/d,y/d))
      })) keep.push(p)
      if(keep.length>500) return []
    }
    return keep
  }
  function groupOvals(label,level,channel,mask,peaks,hints,coreRadius=0,body=mask) {
    const muted=channel>=0
    if(hints.length) {
      peaks=peaks.filter(p=>hints.every(q=>Math.hypot(p.x-q.x,p.y-q.y)>1.7*q.r))
      peaks.push(...hints)
      peaks.sort((a,b)=>b.r-a.r)
    }
    if(peaks.length<3) return []
    // On streaked objects the distance peaks are biased low. The upper
    // quartile is stable across small differences in JPEG decoding.
    let radius=coreRadius || peaks[Math.floor(peaks.length*.25)].r
    if(!muted) {
      const support=peaks.map(p=>peaks.reduce((n,q)=>n+(Math.abs(q.r-p.r)<p.r*.25?q.r*q.r:0),0))
      radius=peaks[support.indexOf(Math.max(...support))].r
    }
    let similar=peaks.filter(p=>p.r>=radius*(muted ? .5 : .68) && p.r<=radius*(muted ? 1.5 : 1.35))
    if(similar.length<3) return []
    if(muted && !hints.length) {
      // A stripe can move a peak away from the true centre. Re-centre
      // on the pixels it owns, merging splits at the common object scale.
      similar=similar.map(p=>({...p,r:Math.max(p.r,.85*radius)}))
      for(let pass=0;pass<2;pass++) {
        const refined=[]
        for(const p of regions(mask,similar)) {
          if(refined.every(q=>Math.hypot(q.x-p.x,q.y-p.y)>1.6*radius))
            refined.push({x:Math.round(p.x),y:Math.round(p.y),r:p.r})
        }
        similar=refined
      }
    }
    const objects=regions(mask,similar).filter(p=>p.area>.75 && p.area<2.6 && p.ratio<2.25)
    // Round tablets of the same colour do not vote against an oval group.
    const candidates=objects.filter(p=>!p.circular)
    if(candidates.length<3 || candidates.filter(p=>p.ratio>1.19).length<Math.max(2,candidates.length*.45)) return []
    if(muted && !hints.length) {
      // At the resolution floor the smallest peaks are already censored.
      // The upper quartile then describes merged objects, so use the
      // smaller half of the observed widths for the template search.
      const scale=!coreRadius && radius<1.5*minRadius ? peaks[Math.floor(peaks.length*.6)].r : radius
      const fits=fitOvals(level,channel,scale,!!coreRadius)
      function supported(list) {
        return list.length>=3 && objects.filter(p=>
          list.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<radius)).length>=.7*objects.length
      }
      // Shadows and streaks shrink the distance peaks. If many of the
      // strongest matches hit the largest template, put their median at
      // the second size and search once more. Never add the two passes.
      if(fits.length>=6) {
        const best=fits.slice(0,Math.ceil(fits.length/2)).map(p=>p.r).sort((a,b)=>a-b)
        const wider=best[Math.floor(best.length/2)]/scales[1]
        if(wider>scale*1.05 && best.filter(r=>r>scale).length>=.2*best.length) {
          const refined=markers(fitOvals(level,channel,wider,!!coreRadius,true),wider)
          if(supported(refined)) return refined
        }
      }
      const initial=markers(fits,scale)
      if(supported(initial)) return initial

      function markers(fits,scale) {
        if(fits.length<3) return []
        const result=[]
        // Reassign foreground after separating the centres. Even on
        // thumbnails use the full body here, not just the bright core.
        const shapes=regions(body,fits.map(p=>({...p,r:scale})))
        for(const [i,{x,y,r,score}] of fits.entries()) {
          const shape=shapes[i]
          // A few pixels of wood grain can pass the template test.
          if(shape.area<.2) continue
          const circular=objects.some(p=>p.circular && Math.hypot(x-p.x,y-p.y)<.75*radius)
          const dx=shape.x-x, dy=shape.y-y
          const t=shape.area>.5 ? Math.min(.9,.6*scale/Math.hypot(dx,dy)) : 0
          const cx=x+t*dx, cy=y+t*dy, uncertain=score<.38
          // Refinement can move a weak, partial fit onto a stronger one.
          if(uncertain && shape.area<1 && result.some(p=>Math.hypot(cx-p.x,cy-p.y)<1.6*scale)) continue
          result.push({x:cx,y:cy,r,label,circular:circular || shape.circular,
            elongated:shape.area>.5 && !shape.circular,uncertain,fitted:true})
        }
        // The full sampling ring cannot fit at the frame edge. Keep
        // independent foreground regions there instead of dropping them.
        for(const p of objects) {
          if(Math.min(p.x,p.y,w-1-p.x,h-1-p.y)>Math.ceil(2*scale)) continue
          if(result.every(q=>Math.hypot(q.x-p.x,q.y-p.y)>.8*(q.r+p.r)))
            result.push({...p,label,uncertain:true})
        }
        return result
      }
    }
    return objects.map(p=>({...p,label,uncertain:p.area>2 || p.ratio<1.12}))
  }

  const result=[]
  for(const [name,group] of groups) {
    // Colours frequent along the frame usually belong to the background.
    if(group.edge>.05*(w+h)) continue
    let level=0, sum=0
    while(sum<.6*group.count) sum+=group.hist[level++]
    const channel=level<155 && group.muted>group.count*.5 ? ['紅','綠','藍'].indexOf(name) : -1
    const muted=channel>=0
    const probe=muted && !image.reportKeys && span*.014<minRadius
    const minimum=probe ? coreMinimum : minRadius
    if(group.count<Math.max(3*Math.PI*minimum**2,n*.005)) continue
    const label=name+'色橢圓物'
    const mask=maskFor(group,level,channel)
    const hints=muted ? coveredPeaks(mask) : []
    const peaks=distancePeaks(mask,muted ? 1.6 : 1.47,minimum)
    if(probe) {
      const cores=smallCores(level,channel,peaks)
      if(cores) {
        const matches=groupOvals(label,level,channel,cores.mask,cores.peaks,[],cores.radius,mask)
        // A weak core mask must not hide a valid full-size group. Choose
        // one result, never combine counts from the two masks.
        if(matches.length) {
          result.push(...matches)
          continue
        }
      }
    }
    const full=probe ? peaks.filter(p=>p.r>=minRadius) : peaks
    result.push(...groupOvals(label,level,channel,mask,full,hints))
  }
  return result
}
if(typeof module==='object') module.exports=detectOvals
