// Look for visible contents surrounded by textured silver foil. A pocket
// can be open, empty, or larger than its pill, so never count a grid cell.
function blisterPills(image, colour, loose, component, badges) {
  const {width:w,height:h,data}=image
  const n=w*h, span=Math.min(w,h), step=Math.max(1,Math.round(span/260))
  const gray=new Uint8Array(n), tone=new Uint8Array(n), foil=new Uint8Array(n)
  const border=new Map()
  const histogram=new Uint32Array(256)
  let neutral=0
  for(let i=0;i<n;i++) {
    const j=4*i, r=data[j],g=data[j+1],b=data[j+2]
    const l=gray[i]=(r+2*g+b)>>2
    const hi=Math.max(r,g,b), range=hi-Math.min(r,g,b)
    const neutralColour=range<=30
    if(neutralColour) {
      histogram[l]++
      neutral++
      foil[i]=1
    } else if(range>Math.max(60,hi*.46)) {
      tone[i]=3
    }
    if(i<w || i>=n-w || i%w===0 || (i+1)%w===0) {
      // Keep shaded wood distinct from a black pill under poor lighting.
      const key=!neutralColour ? colour([r*200/hi,g*200/hi,b*200/hi]) :
        l<85?'黑':l>210?'白':'灰'
      border.set(key,(border.get(key)||0)+1)
    }
  }

  // Adapt to exposure using the median neutral tone, excluding the table.
  if(neutral<n*.02) return loose
  let mid=0, sum=0
  while(sum<neutral/2) sum+=histogram[mid++]
  const dark=Math.max(38,Math.min(83,.55*mid))
  const contrastMin=Math.max(24,Math.min(42,.31*mid))
  // Foil alternates light and dark over short distances. A smooth white
  // tray, a shadow edge, or a few isolated reflections are weak evidence.
  let count=0
  const row=step*w
  for(let i=0;i<n;i++) if(foil[i]) {
    if(gray[i]<dark || gray[i]>211) {
      tone[i]=gray[i]<dark?1:2
      foil[i]=0
      continue
    }
    const l=2*gray[i]
    const contrast=Math.max(Math.abs(l-gray[i-step]-gray[i+step]),
      Math.abs(l-gray[i-row]-gray[i+row]))
    foil[i]=Number(contrast>contrastMin && i%w>=step && i%w<w-step)
    count+=foil[i]
  }
  if(count<n*.008) return loose
  // Reflections on the edge of the bubble can connect to a light pill
  // through a thin bridge. Remove that bridge before measuring its axes.
  const inset=Math.max(1,Math.round(span*.003))
  for(let i=0;i<n;i++) if(tone[i]===2 && (gray[i-inset]<212 ||
    gray[i+inset]<212 || gray[i-w*inset]<212 || gray[i+w*inset]<212)) tone[i]=0
  const rays=Array.from({length:40},(_,k)=>[Math.cos(k*Math.PI/20),Math.sin(k*Math.PI/20)])
  function onFoil({x,y,r},minHits) {
    let hits=0, directions=0
    for(const [u,v] of rays) {
      let support=0
      for(let k=0;k<6;k++) {
        const d=r*(1.4+.4*k)
        const a=Math.round(x+u*d), b=Math.round(y+v*d)
        if(a>=0 && a<w && b>=0 && b<h) support+=foil[b*w+a]
      }
      hits+=support
      if(support) directions++
    }
    // Require frequent texture in nearly half the angular directions.
    // One edge on a smooth tray can otherwise appear to be a foil rim.
    return hits>=minHits && directions>=16
  }

  const queue=new Int32Array(n), found=[]
  const min=Math.max(7,.016*span)

  // Use the visible surround for connectivity, excluding the old ink
  // from the colour estimate when a report is analysed again.
  const covered=badges.length ? new Uint8Array(n) : null
  if(covered) {
    for(const {x,y,r} of badges) {
      const votes=[0,0,0,0]
      for(const [u,v] of rays) {
        const a=Math.round(x+u*r*1.3), b=Math.round(y+v*r*1.3)
        if(a>=0 && a<w && b>=0 && b<h) votes[tone[b*w+a]]++
      }
      const kind=votes.findIndex(v=>v>=18)
      for(let b=Math.max(0,Math.floor(y-r*1.2));b<=Math.min(h-1,y+r*1.2);b++) {
        for(let a=Math.max(0,Math.floor(x-r*1.2));a<=Math.min(w-1,x+r*1.2);a++) {
          if((a-x)**2+(b-y)**2>(r*1.2)**2) continue
          tone[b*w+a]=Math.max(0,kind)
          covered[b*w+a]=1
        }
      }
    }
  }
  // A hole showing the tabletop tends to fill the whole pocket. A pill
  // of the same colour still has a smooth transparent margin before the foil.
  function fillsPocket(x,y,r) {
    let close=0
    for(const [u,v] of rays) for(const scale of [1.25,1.35,1.45]) {
      const a=Math.round(x+u*r*scale), b=Math.round(y+v*r*scale)
      if(a>=0 && a<w && b>=0 && b<h) close+=foil[b*w+a]
    }
    return close>=rays.length*3*.4
  }

  // Extract connected regions of similar contrast. Use second moments
  // to estimate ellipse axes and reject thin printing and jagged scraps.
  const matchesTable=name=>(border.get(name)||0)>.09*(w+h)
  let openings=0
  for(let start=0;start<n;start++) {
    const kind=tone[start]
    if(!kind) continue
    const size=component(tone,start,queue)
    if(size<Math.PI*min*min || size>n*.08) continue
    let x=0,y=0,xx=0,yy=0,xy=0,red=0,green=0,blue=0,visible=0
    for(let j=0;j<size;j++) {
      const i=queue[j],a=i%w,b=Math.floor(i/w)
      x+=a; y+=b; xx+=a*a; yy+=b*b; xy+=a*b
      if(covered?.[i]) continue
      visible++
      red+=data[4*i];green+=data[4*i+1];blue+=data[4*i+2]
    }
    if(visible<size*.3) continue
    x/=size; y/=size
    xx=xx/size-x*x; yy=yy/size-y*y; xy=xy/size-x*y
    const delta=Math.hypot(xx-yy,2*xy)
    const major=Math.sqrt(2*(xx+yy+delta)), minor=Math.sqrt(2*(xx+yy-delta))
    const fill=size/(Math.PI*major*minor)
    if(minor<min || major>span*.2 || major>2.65*minor || fill<.76) continue
    const name=kind===1?'黑':kind===2?'白':colour([red/visible,green/visible,blue/visible])
    const r=Math.sqrt(major*minor)
    if(!onFoil({x,y,r},54)) continue
    if(matchesTable(name) && (kind===3 || fillsPocket(x,y,r))) {
      openings++
      continue
    }
    const shape=major/minor>1.2?'橢圓粒':'圓粒'
    const badge=badges.find(b=>Math.hypot(x-b.x,y-b.y)<r*.6)
    found.push({x:badge?.x??x,y:badge?.y??y,r,label:name+'色'+shape+'（排裝）',uncertain:!!badge || fill<.86})
  }
  // Bubble rims also trigger the normal circle/capsule detectors. Only
  // replace markers local to the foil, retaining loose items elsewhere.
  const other=loose.filter(p=>{
    if(found.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<.8*(p.r+q.r))) return false
    // The larger bubble outlines can reach beyond an edge of the pack.
    if(!onFoil(p,42)) return true
    if(found.length || openings) return false
    // Texture alone on a patterned mat is not a reason to remove a pill.
    const j=4*(Math.round(p.y)*w+Math.round(p.x))
    return !matchesTable(colour([data[j],data[j+1],data[j+2]]))
  })
  return [...other,...found]
}
if(typeof module==='object') module.exports=blisterPills
