// Find repeated, strongly coloured short ovals. Distance peaks supply a
// scale even when a whole pile is one connected component.
function detectOvals(image, colour) {
  const {width:w,height:h,data}=image
  const n=w*h, span=Math.min(w,h)
  const minRadius=Math.max(6,span*.014)
  const tones=new Uint8Array(n), value=new Uint8Array(n)
  const groups=new Map()
  for(let i=0;i<n;i++) {
    const r=data[4*i],g=data[4*i+1],b=data[4*i+2]
    const hi=Math.max(r,g,b)
    if(hi<50 || Math.min(r,g,b)>.44*hi) continue
    const name=colour([r,g,b])
    if(name==='黑') continue
    if(!groups.has(name)) groups.set(name,{id:groups.size+1,count:0,edge:0,hist:new Uint32Array(256)})
    const group=groups.get(name)
    tones[i]=group.id
    value[i]=hi
    group.hist[hi]++
    group.count++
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

  // Fill small specular holes before thresholding. Dark contact lines
  // must survive, since they are often the only boundary between pieces.
  function maskFor(group) {
    const mask=new Uint8Array(n)
    const queue=new Int32Array(n)
    for(let i=0;i<n;i++) {
      if(tones[i]===group.id || mask[i]) continue
      let tail=1, open=false, coloured=0
      queue[0]=i
      mask[i]=1
      for(let head=0;head<tail;head++){
        const p=queue[head]
        if(tones[p]) coloured++
        if(p<w || p>=n-w || p%w===0 || (p+1)%w===0) open=true
        for(const j of [p-1,p+1,p-w,p+w]){
          if(j<0 || j>=n || mask[j] || tones[j]===group.id) continue
          mask[j]=1
          queue[tail++]=j
        }
      }
      // A coloured badge can be larger than a reflection. Avoid filling
      // pale gaps between four tightly packed neighbours as well.
      const limit=coloured>tail*.35 ? n*.003 : n*.00065
      if(!open && (tail<limit || badge(queue,tail))) {
        for(let k=0;k<tail;k++) mask[queue[k]]=2
      }
    }
    let level=0, sum=0
    while(sum<.6*group.count) sum+=group.hist[level++]
    const floor=level*.63
    for(let i=0;i<n;i++) mask[i]=Number(mask[i]===2 || tones[i]===group.id && value[i]>=floor)
    return mask
  }

  function distancePeaks(mask) {
    // Two chamfer passes approximate distance to the nearest background.
    const d=new Float32Array(n)
    for(let i=w+1;i<n-w-1;i++) if(mask[i] && i%w>0 && (i+1)%w>0)
      d[i]=Math.min(d[i-1]+1,d[i-w]+1,d[i-w-1]+Math.SQRT2,d[i-w+1]+Math.SQRT2)
    for(let i=n-w-2;i>w;i--) if(d[i])
      d[i]=Math.min(d[i],d[i+1]+1,d[i+w]+1,d[i+w+1]+Math.SQRT2,d[i+w-1]+Math.SQRT2)
    const peaks=[]
    for(let i=w+1;i<n-w-1;i++) {
      const r=d[i]
      if(r<minRadius || r>span*.16 || r<d[i-1] || r<d[i+1] ||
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
      if(keep.every(q=>(p.x-q.x)**2+(p.y-q.y)**2>(1.47*q.r)**2)) keep.push(p)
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
  const result=[]
  for(const [name,group] of groups) {
    // Colours frequent along the frame (e.g. a wooden table or mat)
    // usually belong to the background rather than a pile on the tray.
    if(group.count<Math.max(3*Math.PI*minRadius**2,n*.005) || group.edge>.05*(w+h)) continue
    const mask=maskFor(group)
    const peaks=distancePeaks(mask)
    if(peaks.length<3) continue
    const support=peaks.map(p=>peaks.reduce((n,q)=>n+(Math.abs(q.r-p.r)<p.r*.25?q.r*q.r:0),0))
    const radius=peaks[support.indexOf(Math.max(...support))].r
    const similar=peaks.filter(p=>p.r>=radius*.68 && p.r<=radius*1.35)
    if(similar.length<3)continue
    const objects=regions(mask,similar).filter(p=>p.area>.75 && p.area<2.6 && p.ratio<2.25)
    // Round tablets of the same colour do not vote against an oval group.
    const candidates=objects.filter(p=>!p.circular)
    if(candidates.length<3 || candidates.filter(p=>p.ratio>1.19).length<Math.max(2,candidates.length*.45)) continue
    for(const p of objects) result.push({...p,label:name+'色橢圓物',uncertain:p.area>2 || p.ratio<1.12})
  }
  return result
}
if(typeof module==='object') module.exports=detectOvals
