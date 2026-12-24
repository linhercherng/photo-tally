// Measure complete silhouettes on a plain tray. Use the border to estimate
// the background (including a gentle illumination gradient).
function trayShapes({width:w,height:h,data},component,caps,clearOfBody,rounds,neutralCaps=caps) {
  if(w<64 || h<64) return []
  const n=w*h, span=Math.min(w,h)
  const median=a=>a.sort((a,b)=>a-b)[a.length>>1]
  function corner(x,y) {
    const samples=[[],[],[]]
    for(let j=0;j<8;j++) for(let i=0;i<8;i++) {
      const p=4*(Math.floor((y+j)*h/80)*w+Math.floor((x+i)*w/80))
      for(let c=0;c<3;c++) samples[c].push(data[p+c])
    }
    return samples.map(median)
  }
  const tl=corner(0,0),tr=corner(72,0),bl=corner(0,72),br=corner(72,72)
  for(let c=0;c<3;c++) if(Math.max(tl[c],tr[c],bl[c],br[c])-Math.min(tl[c],tr[c],bl[c],br[c])>65) return []
  // Relative lightness (zero at 128), tint and overall contrast respond
  // differently to cast shadows, bright highlights and JPEG colour bleed.
  const rise=new Uint8ClampedArray(n),lum=new Uint8Array(n)
  const tint=new Uint8Array(n),score=new Uint8Array(n)
  let total=0,background=0
  const bg=[0,0,0],delta=[0,0,0]
  for(let y=0;y<h;y++) {
    const f=(y/h-.05)/.9
    for(let c=0;c<3;c++) {
      const left=tl[c]*(1-f)+bl[c]*f, right=tr[c]*(1-f)+br[c]*f
      delta[c]=(right-left)/(.9*w)
      bg[c]=left-delta[c]*.05*w
    }
    for(let x=0,p=y*w;x<w;x++,p++) {
      const r=data[p*4]-bg[0],g=data[p*4+1]-bg[1],b=data[p*4+2]-bg[2]
      const high=Math.max(r,g,b),low=Math.min(r,g,b)
      rise[p]=128+(r+g*2+b)/4
      lum[p]=(data[4*p]+data[4*p+1]*2+data[4*p+2])>>2
      tint[p]=Math.min(255,high-low)
      score[p]=Math.min(255,Math.max(Math.abs(low),Math.abs(high),1.35*(high-low)))
      for(let c=0;c<3;c++)bg[c]+=delta[c]
      if(x<.04*w || x>.96*w || y<.04*h || y>.96*h) {
        total++
        if(score[p]<12) background++
      }
    }
  }
  if(background<.85*total)return []

  // The buffer used by the flood fill doubles as a blur scratchpad.
  const queue=new Int32Array(n),mask=new Uint8Array(n)
  const gradient=new Uint8Array(n),blur=new Float32Array(queue.buffer)
  const pale=new Uint8Array(n),neutral=new Uint8Array(n)
  for(let c=0;c<3;c++){
    for(let i=w+1;i<n-w-1;i++){
      const j=i*4+c, k=w*4
      blur[i]=(4*data[j]+2*(data[j+4]+data[j-4]+data[j+k]+data[j-k])+data[j+k-4]+data[j+k+4]+data[j-k-4]+data[j-k+4])/16
    }
    for(let i=w;i<n-w;i++) {
      gradient[i]=Math.max(gradient[i],Math.abs(blur[i-1]-blur[i+1]),Math.abs(blur[i-w]-blur[i+w]))
    }
  }
  for(let i=w;i<n-w;i++) {
    pale[i]=rise[i]>105 ? Math.min(255,rise[i]+.8*tint[i]) : 0
    neutral[i]=tint[i]<=20 && rise[i]<108 ? 255-lum[i] : 0
  }

  // A light capsule end can join a nearby neutral tablet through a
  // shadow. Clear only this auxiliary mask inside known capsule bodies.
  for(const capsule of neutralCaps) {
    const {x,y,r,dist,u,v}=capsule,half=dist/2
    const box=half+1.1*r
    for(let j=Math.max(0,Math.floor(y-box));j<=Math.min(h-1,y+box);j++) {
      for(let i=Math.max(0,Math.floor(x-box));i<=Math.min(w-1,x+box);i++) {
        const t=Math.max(-half,Math.min(half,(i-x)*u+(j-y)*v))
        if((i-x-t*u)**2+(j-y-t*v)**2<(1.1*r)**2) neutral[j*w+i]=0
      }
    }
  }

  // Project the outer contour onto a circle of normals. The first
  // harmonic locates its centre. Higher orders measure how regularly
  // corners repeat around it, independent of rotation or object size.
  const rays=72
  const cos=Array.from({length:rays},(_,i)=>Math.cos(2*Math.PI*i/rays))
  const sin=Array.from({length:rays},(_,i)=>Math.sin(2*Math.PI*i/rays))
  const points=[]
  function region(count,edgePass) {
    let l=w,r=0,t=h,b=0,rgb=[0,0,0]
    const boundary=[]
    let strength=0
    for(let j=0;j<count;j++){
      const p=queue[j],x=p%w,y=Math.floor(p/w)
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
      strength+=score[p]/count
      if(!mark[p-1] || !mark[p+1] || !mark[p-w] || !mark[p+w]) boundary.push([x,y])
      for(let c=0;c<3;c++)rgb[c]+=data[4*p+c]/count
    }
    if(strength<7 || boundary.length>span*4 || l<3 || t<3 || r>=w-3 || b>=h-3 ||
       count<.33*(r-l+1)*(b-t+1)) return
    const widths=cos.map((u,i)=>{
      const v=sin[i]
      let best=-Infinity
      for(let j=0;j<boundary.length;j++)best=Math.max(best,boundary[j][0]*u+boundary[j][1]*v)
      return best+.5
    })
    const harmonics=[]
    for(let k=0;k<=8;k++){
      let a=0,b=0
      for(let j=0;j<rays;j++) {
        a+=widths[j]*cos[j*k%rays]
        b+=widths[j]*sin[j*k%rays]
      }
      harmonics.push({a:2*a/rays,b:2*b/rays,amp:Math.hypot(a,b)*2/rays})
    }
    const rad=harmonics[0].a/2,x=harmonics[1].a,y=harmonics[1].b
    const hz=harmonics.map(v=>v.amp/rad)
    // Area of the convex hull from its sampled support function.
    let area=0
    for(let j=0;j<rays;j++){
      const d=widths[j],e=widths[(j+1)%rays]
      area+=d*e-cos[1]*(d*d+e*e)/2
    }
    area/=sin[1]
    const fill=count/area
    if(fill<.60 || !caps.every(q=>clearOfBody({x,y,r:rad},q,.67)))return
    points.push({x,y,r:rad,hz,edgePass,fill,rgb,strength})
  }
  const mark=new Uint8Array(n)
  const softTint=new Uint8Array(n)
  for(let i=w;i<n-w;i++) {
    if(rise[i]>112) softTint[i]=(4*tint[i]+tint[i-1]+tint[i+1]+tint[i-w]+tint[i+w])/8
  }
  const minimum=Math.PI*Math.max(5,span*.012)**2
  const maximum=Math.PI*(span*.18)**2
  // The same edge can be weak on one half of a pill and strong on
  // the other. Keep independent candidates until the final vote.
  const channels=[
    [softTint,[5]], [pale,[129,130,133,136]], [neutral,[54,60,63,68]],
    [score,[10,25,38,50,66,73,93,120]], [tint,[9,14,23,38,65]],
    [rise,[119,125,129,132]], [lum,[218,225,232,239]],
    [gradient,[7,9,11,17,25,36,50]]
  ]
  for(const [field,levels] of channels) for(const threshold of levels) {
    const edge=field===gradient
    for(let i=0;i<n;i++) mark[i]=edge ? field[i]<threshold : field[i]>=threshold
    mask.set(mark)
    for(let i=0;i<n;i++) if(mask[i]) {
      const count=component(mask,i,queue)
      if(count>=minimum && count<=maximum) region(count,edge || field===rise || field===pale || field===softTint)
    }
  }

  // A rounded trapezoid has unequal axes and a strong asymmetric
  // component. Regular polygons instead have one dominant order.
  const regions=[]
  for(const p of points) {
    const {hz:h,fill,edgePass,r}=p
    const [,,e,t,s,f,g,j,k]=h
    let shape='',err=0
    if(e<.09 && t>.089 && s<.05 && f<.04) {
      shape='三角形'
      err=.6*e+s+f
    }else if(e<.30 && e>.068 && t>.049 && t<.16 && s>.026 && s<.13 && f<.04){
      shape='梯形'
      err=f+Math.abs(t-.085)*.6+Math.max(.04-s,0)
    }else if(e<.083 && t<.058 && s>.052 && f<.04) {
      shape='正方形'
      err=.4*e+t+f
    }else if(e<.10 && t<.04 && s<.04 && f>.033 && g<.026) {
      shape='五邊形'
      err=.4*e+t+s+g
    }else if(e<.064 && t<.031 && s<.023 && f<.021 && g>.020 && j<.02) {
      shape='六邊形'
      err=.4*e+t+s+f+j
    }else if(e<.065 && t<.022 && s<.018 && f<.017 && g<.014 && k>.016 && j<.014) {
      shape='八邊形'
      err=.4*e+t+s+f+g+j
    }else if(e<.055 && t<.028 && s<.021 && Math.max(f,g,j,k)<.015) {
      shape='圓'
      err=.4*e+t+s+f+g+j+k
    }
    if(!shape)continue
    // Three or four neighbours can enclose a trapezoid of bare tray.
    // Its apparent sides reflect the neighbours, not a distinct surface.
    if(shape==='梯形' && p.strength<16 && fill<.9)continue
    const round=rounds.find(q=>Math.hypot(q.x-p.x,q.y-p.y)<.48*q.r)
    if(round && round.score>1.06 && shape!=='圓' && !(k>.019 && fill>.88 && err<.03))continue
    if(round && round.score>.83 && (shape==='梯形'||shape==='正方形'||(shape==='八邊形' && (k<.017||r<17))))continue
    if((shape==='梯形' || shape==='正方形') && r<10 && fill<.86)continue
    if(rounds.some(q=>q.r>r*1.24&&Math.hypot(p.x-q.x,p.y-q.y)<q.r)) continue
    if(shape==='圓' && (fill<.80 || r<9))continue
    const quality=Math.min(.96,fill)-1.4*err-(shape==='梯形' && edgePass ? .13 : 0)
    if(quality<(shape==='五邊形' ? .51 : .61) || r<Math.max(6,span*.021))continue
    regions.push({...p,quality,shape})
  }
  const stable=regions.filter(p=>p.quality>.76)
  if(stable.length<2) return []
  const typical=median(stable.map(p=>p.r))
  const chosen=[]
  // Give preference to contours that persist at more than one contrast.
  // Merged neighbours often appear only once, briefly forming a trapezoid.
  for(const p of regions) {
    let votes=0
    for(const q of regions) {
      if(p===q || p.shape!==q.shape || Math.abs(p.r-q.r)>=.15*p.r) continue
      if(Math.hypot(p.x-q.x,p.y-q.y)<.22*p.r && ++votes===3) break
    }
    p.rank=p.quality+.055*votes+.11*Math.log(p.r)
    if(p.shape==='梯形' && !votes && p.quality<.79) p.rank=-Infinity
    if(p.r<typical*.56 || p.r>typical*1.43 && p.quality<.85)p.rank-=.3
  }
  for(const p of regions.sort((a,b)=>b.rank-a.rank)) {
    if(p.rank===-Infinity) continue
    if(p.r>typical*1.45 && p.quality<.82)continue
    if(!chosen.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<.72*(p.r+q.r)))chosen.push(p)
  }
  if(chosen.filter(p=>!['圓','八邊形'].includes(p.shape)&&p.quality>.8).length<2)return []
  const common=median(chosen.map(p=>p.r))
  // If a seam obscures one side, accept weaker symmetry only with
  // independent matches in scale, colour and dominant harmonic.
  const anchors=chosen.filter(q=>q.quality>.78 && ['五邊形','六邊形','八邊形'].includes(q.shape))
  for(const p of points) {
    if(p.fill<.72 || chosen.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<.73*(p.r+q.r))) continue
    const peers=anchors.filter(q=>Math.abs(p.r-q.r)<.15*p.r && q.rgb.every((v,i)=>Math.abs(v-p.rgb[i])<15))
    if(peers.length<2 || !peers.every(q=>q.shape===peers[0].shape)) continue
    const shape=peers[0].shape
    const order={'五邊形':5,'六邊形':6,'八邊形':8}[shape]
    if(p.hz[order]>.58*median(peers.map(q=>q.hz[order])) && p.hz[2]<.11 && p.hz[3]<.07) {
      chosen.push({...p,shape,quality:.6})
    }
  }
  // Very short flats occasionally disappear under JPEG quantisation.
  // Use only repeated peers with matching colour and scale as tie-breakers.
  for(const p of chosen.filter(p=>['八邊形','圓'].includes(p.shape))) {
    const peers=chosen.filter(q=>q!==p && ['八邊形','圓'].includes(q.shape) &&
      Math.abs(q.r-p.r)<.15*p.r && q.rgb.every((v,i)=>Math.abs(v-p.rgb[i])<16))
    if(peers.length>=2 && peers.every(q=>q.shape===peers[0].shape) &&
      (peers[0].shape==='圓'||p.hz[8]>.009))p.shape=peers[0].shape
  }
  return chosen.filter(p=>p.r>common*.63).map(p=>({...p,uncertain:p.quality<.87||p.r<17}))
}
if(typeof module==='object') module.exports=trayShapes
