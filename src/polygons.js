// Find closed, flat-sided tablets independently of circular centre votes.
// All helpers stay inside this function so the offline worker can copy it.
function detectPolygons(image, colour, component, {dx,dy,mag,gradients}) {
  const {width:w,height:h,data}=image
  const span=Math.min(w,h), n=w*h
  const min=Math.max(6,span*.012), max=span*.22
  const mask=new Uint8Array(n), queue=new Int32Array(n)
  const candidates=[]
  // Grid cells clipped by a curved tray can look like triangles or
  // trapezoids. Check the frame colour as well as the local border.
  const border=[]
  const step=Math.max(1,Math.floor((w+h)/160))
  for(let x=0;x<w;x+=step) border.push(4*x,4*((h-1)*w+x))
  for(let y=0;y<h;y+=step) border.push(4*y*w,4*((y+1)*w-1))
  function background([r,g,b]) {
    let matches=0
    const tint=Math.max(r,g,b)-Math.min(r,g,b)
    const limit=tint<40 && Math.max(r,g,b)>145 ? 9 : 33
    for(const i of border) {
      if(Math.abs(data[i]-r)<limit && Math.abs(data[i+1]-g)<limit &&
         Math.abs(data[i+2]-b)<limit && ++matches>border.length*.045) return true
    }
    return false
  }

  // Take only the left and right extrema of each row. Holes from shallow
  // stamps and glare inside the tablet should not create extra vertices.
  const left=new Int32Array(h), right=new Int32Array(h)
  function hull(top,bottom) {
    const points=[]
    function append(x,y,base) {
      while(points.length>base+1) {
        const a=points.at(-2), b=points.at(-1)
        if((b.x-a.x)*(y-b.y)>(b.y-a.y)*(x-b.x)) break
        points.pop()
      }
      points.push({x,y})
    }
    for(let y=top;y<=bottom;y++) append(right[y],y,0)
    const base=points.length
    for(let y=bottom;y>=top;y--) append(left[y],y,base)
    return points
  }

  // Merge short bevels and pixel stairs, stopping before the next real
  // corner. A round silhouette can also be approximated by a polygon, so
  // the original edge directions are verified separately below.
  function simplify(points,r) {
    while(points.length>3) {
      let best=Infinity, index=0
      const count=points.length
      for(let i=0;i<count;i++) {
        const a=points[(i+count-1)%count], b=points[i], c=points[(i+1)%count]
        const error=Math.abs((b.y-a.y)*(c.x-a.x)-(b.x-a.x)*(c.y-a.y)) /
          Math.max(1,Math.hypot(c.x-a.x,c.y-a.y))
        if(error<best) { best=error; index=i }
      }
      if(best>Math.max(1.25,r*.105)) break
      points.splice(index,1)
    }
    // A rounded tip often leaves a short diagonal between two much
    // longer flats. Intersect those flats to recover the original corner.
    for(let i=0;points.length>3 && i<points.length;i++) {
      const m=points.length, a=points[(i+m-1)%m], b=points[i]
      const c=points[(i+1)%m], d=points[(i+2)%m]
      const u=b.x-a.x, v=b.y-a.y, s=d.x-c.x, t=d.y-c.y
      const bevel=Math.hypot(c.x-b.x,c.y-b.y)
      const scale=Math.min(Math.hypot(u,v),Math.hypot(s,t))
      const cross=u*t-v*s
      if(bevel>.52*r || bevel>(m>8 ? .72 : .4)*scale || cross<=.3*scale*scale) continue
      const k=((c.x-b.x)*t-(c.y-b.y)*s)/cross
      if(k<0 || k*Math.hypot(u,v)>1.6*bevel) continue
      points[i]={x:b.x+k*u,y:b.y+k*v}
      points.splice((i+1)%m,1)
    }
    return points
  }

  const names=['','','','三角形','四邊形','五邊形','六邊形','七邊形','八邊形']
  function shape(edges) {
    const n=edges.length
    if(n!==4) return names[n]
    // A one-pixel endpoint error rotates a short side much more than a
    // long one. Allow for that uncertainty when checking parallelism.
    const parallel=(a,b)=>Math.abs(a.u*b.v-a.v*b.u)<.14+1/Math.min(a.len,b.len)
    const one=parallel(edges[0],edges[2]), two=parallel(edges[1],edges[3])
    if(one!==two) return '梯形'
    if(!one || Math.abs(edges[0].u*edges[1].u+edges[0].v*edges[1].v)>.19) return names[4]
    const a=edges[0].len+edges[2].len, b=edges[1].len+edges[3].len
    return Math.max(a,b)<1.14*Math.min(a,b)+2.5 ? '正方形' : '長方形'
  }

  function classify(points,x,y,r,rgb,chroma) {
    const count=points.length
    if(count>8) return
    const edges=points.map((p,k)=>{
      const q=points[(k+1)%count], a=q.x-p.x, b=q.y-p.y
      const len=Math.hypot(a,b)
      return {...p,u:a/len,v:b/len,len}
    })
    let area=0, perimeter=0, support=0, drift=0, contrast=0, faint=0, gaps=0
    let nearest=Infinity, farthest=0
    for(const [k,a] of edges.entries()) {
      const b=edges[(k+1)%count]
      const turn=a.u*b.v-a.v*b.u
      const depth=a.u*(y-a.y)-a.v*(x-a.x)
      if(a.len<Math.max(4,r*.42) || depth<.43*r || turn<.38) return
      area+=depth*a.len/2
      perimeter+=a.len
      nearest=Math.min(nearest,depth)
      farthest=Math.max(farthest,depth)
      // Sample perpendicular to the middle of each side. On a true arc
      // the gradient turns steadily from one end to the other. On a flat
      // edge it stays nearly parallel to the same normal, even if rotated.
      let aligned=0, bend=0, outside=0
      const samples=12
      // On short sides the two-pixel blur kernel reaches farther inward
      // from the corner. Keep those turning gradients out of the fit.
      const inset=Math.min(.18,Math.max(.12,2/a.len))
      for(let j=0;j<samples;j++) {
        const t=(j+.5)/samples-.5
        const along=(.5+(1-2*inset)*t)*a.len
        const sx=a.x+along*a.u, sy=a.y+along*a.v
        let best=0, edge=-1
        for(let d=-1;d<=5;d++) {
          const px=Math.round(sx+d*a.v), py=Math.round(sy-d*a.u)
          if(px<1 || px>=w-1 || py<3 || py>=h-3) continue
          const i=py*w+px
          if(mag[i]>best) {best=mag[i];edge=i}
        }
        if(best<2.5) continue
        const normal=dx[edge]*a.v-dy[edge]*a.u
        const tangent=(dx[edge]*a.u+dy[edge]*a.v)*(normal<0 ? -1 : 1)/best
        if(Math.abs(tangent)<.23) aligned++
        bend+=tangent*Math.sign(t)
        // The far sample can land on the next square in a packed array.
        // Check for a visible seam as well as the wider surrounding tray.
        const d=Math.max(4,r*.22)
        const px=edge%w+Math.round(d*a.v), py=Math.floor(edge/w)-Math.round(d*a.u)
        if(px<0 || px>=w || py<0 || py>=h) continue
        const i=4*(py*w+px)
        const dr=data[i]-rgb[0], dg=data[i+1]-rgb[1], db=data[i+2]-rgb[2]
        if(Math.hypot(dr,dg,db)>15) {
          outside++
          if(Math.abs(dr+2*dg+db)<4*16) faint+=1/samples
        } else if(count===4) {
          const j=4*(edge+Math.round(a.v)-w*Math.round(a.u))
          if(Math.hypot(data[j]-rgb[0],data[j+1]-rgb[1],data[j+2]-rgb[2])>24) gaps+=1/samples
        }
      }
      if(aligned<samples*.5) return
      support+=aligned/samples
      drift+=Math.abs(bend/samples)
      contrast+=outside/samples
    }
    const fit=area/(Math.PI*r*r)
    if(fit<.78 || fit>1.42 || perimeter*perimeter>25*area) return
    // Short sides must be particularly straight to distinguish them from
    // round tablets, coloured capsule ends and the gaps between them.
    const score=(support-drift)/count
    if(score<.9 || background(rgb)) return
    if(contrast<count*.28 && (score<.96 || contrast+gaps<count*.72)) return
    if(chroma && (!contrast || faint<.5*contrast)) return
    // With fewer than nine interior pixels per radius, one compressed
    // capsule end can resemble a polygon. Require clearer side evidence.
    const minimum=r<9 ? .96 : .93
    if(count>=5 && (score<minimum || farthest>1.48*nearest)) return
    const label=colour(rgb)+'色'+shape(edges)+'錠'
    candidates.push({x,y,r:r+1.5,label,score,uncertain:score<.96 || r<16})
  }

  // Use closed regions at different contrasts. A stronger threshold can
  // look through printing, while a weaker one retains pale tablet edges.
  function scan(threshold,chroma=false) {
    for(let i=0;i<n;i++) mask[i]=Number(mag[i]<threshold)
    for(let start=0;start<n;start++) {
      if(!mask[start]) continue
      const size=component(mask,start,queue)
      if(size<Math.PI*(min-1)**2 || size>Math.PI*max*max) continue
      let top=h, bottom=0, lo=w, hi=0
      for(let j=0;j<size;j++) {
        const i=queue[j], a=i%w, b=Math.floor(i/w)
        if(b<top) top=b
        if(b>bottom) bottom=b
        if(a<lo) lo=a
        if(a>hi) hi=a
      }
      if(top<4 || bottom>=h-4 || lo<4 || hi>=w-4 ||
         size<.34*(hi-lo+1)*(bottom-top+1)) continue
      left.fill(w,top,bottom+1)
      right.fill(0,top,bottom+1)
      let sx=0, sy=0, red=0, green=0, blue=0
      for(let j=0;j<size;j++) {
        const i=queue[j], a=i%w, b=Math.floor(i/w)
        left[b]=Math.min(left[b],a)
        right[b]=Math.max(right[b],a)
        sx+=a; sy+=b
        red+=data[4*i]; green+=data[4*i+1]; blue+=data[4*i+2]
      }
      const r=Math.sqrt(size/Math.PI)
      const points=simplify(hull(top,bottom),r)
      classify(points,sx/size,sy/size,r,[red/size,green/size,blue/size],chroma)
    }
  }
  for(const threshold of [4,14,32]) scan(threshold)

  // JPEG colour can bleed across small gaps. Look for same-brightness
  // colour edges in a separate pass, after all luminance measurements.
  // Reuse the queue as temporary storage between scans.
  const scratch=new Float32Array(queue.buffer)
  gradients(0,scratch)
  gradients(2,scratch)
  scan(4,true)
  const result=[]
  for(const p of candidates.sort((a,b)=>b.score-a.score)) {
    if(!result.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<.72*(p.r+q.r))) result.push(p)
  }
  return result
}
if(typeof module==='object') module.exports=detectPolygons
