// All geometry is in analysis pixels. The same implementation runs in a
// browser worker and in Node, with no model downloads or image uploads.
function detect(image) {
  'use strict'
  const { width: w, height: h, data } = image
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 ||
      data?.length !== w*h*4) throw new Error('影像格式錯誤')
  const size = w*h
  const span = Math.min(w,h)
  const rMin = Math.max(7, Math.round(span*0.014))
  const rMax = Math.min(68, Math.round(span*0.13))
  const gray = new Float32Array(size)
  const dx = new Float32Array(size)
  const dy = new Float32Array(size)
  const mag = new Float32Array(size)

  // Smoothing before the gradient keeps faint white-on-white boundaries
  // while reducing sensor noise and small printed characters.
  function gradients(channel=-1, scratch=dx) {
    for (let i=0; i<size; i++) {
      gray[i] = channel<0 ? (data[4*i]+2*data[4*i+1]+data[4*i+2])/4 : data[4*i+channel]*.5
    }
    for (let i=2; i<size-2; i++) {
      scratch[i] = (gray[i-2]+4*gray[i-1]+6*gray[i]+4*gray[i+1]+gray[i+2])/16
    }
    for (let i=2*w; i<size-2*w; i++) {
      gray[i] = (scratch[i-2*w]+4*scratch[i-w]+6*scratch[i]+4*scratch[i+w]+scratch[i+2*w])/16
    }
    for (let i=3*w; i<size-3*w; i++) {
      const u=gray[i+1]-gray[i-1], v=gray[i+w]-gray[i-w]
      const strength=Math.sqrt(u*u+v*v)
      if(channel>=0 && strength<=mag[i]) continue
      dx[i]=u
      dy[i]=v
      mag[i]=strength
    }
  }

  // Each edge maximum votes in both directions. Reversing lighting or
  // putting a tablet on a darker tray should not reverse the decision.
  function seeds() {
    const edges = []
    for (let y=4; y<h-4; y++) {
      for (let x=4; x<w-4; x++) {
        const i = y*w+x, m = mag[i]
        if (m<0.85) continue
        const step = Math.abs(dx[i])>Math.abs(dy[i]) ? 1 : w
        if (mag[i-step]>m || mag[i+step]>=m) continue
        edges.push(x/2, y/2, dx[i]/m/2, dy[i]/m/2)
      }
    }
    const cols = Math.ceil(w/2), rows = Math.ceil(h/2)
    const bins = new Uint16Array(cols*rows)
    const smooth = new Uint16Array(cols*rows)
    const points = []
    for (let r=rMin; r<=rMax; r+=2) {
      bins.fill(0)
      for(let k=0; k<edges.length; k+=4) {
        const x=edges[k], y=edges[k+1], u=r*edges[k+2], v=r*edges[k+3]
        if (x+u>=0 && x+u<cols) bins[Math.round(y+v)*cols+Math.round(x+u)]++
        if (x-u>=0 && x-u<cols) bins[Math.round(y-v)*cols+Math.round(x-u)]++
      }
      for(let i=cols+1; i<bins.length-cols-1; i++) {
        smooth[i]=bins[i]+bins[i-1]+bins[i+1]+
          bins[i-cols]+bins[i-cols-1]+bins[i-cols+1]+
          bins[i+cols]+bins[i+cols-1]+bins[i+cols+1]
      }
      const pad = Math.ceil(r/2)+1
      for(let y=pad; y<rows-pad; y++) {
        for(let x=pad; x<cols-pad; x++) {
          const i=y*cols+x, n=smooth[i]
          if(n<Math.max(8,r*.39) || n<=smooth[i-1] || n<smooth[i+1] ||
            n<=smooth[i-cols] || n<smooth[i+cols] || n<=smooth[i-cols-1] ||
            n<=smooth[i-cols+1] || n<smooth[i+cols-1] || n<smooth[i+cols+1]) continue
          points.push({x:x*2,y:y*2,r,votes:n/Math.sqrt(r)})
        }
      }
    }
    points.sort((a,b)=>b.votes-a.votes)
    const keep=[]
    const seen=Array.from({length:4},()=>new Uint8Array(size))
    for(const p of points) {
      const mask=seen[Math.max(0,Math.min(3, Math.floor(Math.log2(p.r/10))))]
      if(mask[p.y*w+p.x]) continue
      keep.push(p)
      if(keep.length>=2400) break
      const d=Math.max(6, Math.round(p.r*0.32))
      for(let j=p.y-d;j<=p.y+d;j++) mask.fill(1,j*w+p.x-d,j*w+p.x+d+1)
    }
    return keep
  }

  // Compare a contour's normal with nearby gradients. Only the strongest
  // aligned edge along each normal counts, regardless of edge thickness.
  const N=48
  const normals=Array.from({length:N},(_,k)=>[Math.cos(2*Math.PI*k/N),Math.sin(2*Math.PI*k/N)])
  let offset=0
  function support(x,y,u,v,range) {
    let best=0
    offset=0
    for(let d=-range;d<=range;d++) {
      const i=Math.round(y+v*d)*w+Math.round(x+u*d)
      const m=mag[i]
      if(!(m>0.6)) continue
      const cos=Math.abs(dx[i]*u+dy[i]*v)/m
      const strength=Math.min(1, m*.27+.32)
      const value=(cos-.91)/.09 * strength * (1-.62*d*d/(range*range))
      if(value>best) { best=value; offset=d }
    }
    return best
  }
  function refine(p) {
    let {x,y,r}=p
    let score=0
    const arcs=[]
    for(let round=0; round<3; round++) {
      const range=Math.min(5, Math.max(2,Math.round(r*.105)))+(round===0?2:0)
      let sx=0, sy=0, sr=0, weight=0
      for(let k=0;k<N;k++) {
        const [u,v]=normals[k]
        const s=support(x+r*u,y+r*v,u,v,range)
        sx+=s*offset*u
        sy+=s*offset*v
        sr+=s*offset
        weight+=s
        arcs[k]=s
      }
      score=weight/N
      if(score<.18) return null
      if(round<2) {
        x+=1.6*sx/weight
        y+=1.6*sy/weight
        r+=sr/weight
      }
    }
    return {x,y,r,score,arcs,votes:p.votes}
  }
  function clearOfBody(point, capsule, clearance=.74) {
    const x=point.x-capsule.x, y=point.y-capsule.y
    const half=capsule.dist/2
    const d=Math.min(half,Math.max(-half,x*capsule.u+y*capsule.v))
    return Math.hypot(x-d*capsule.u,y-d*capsule.v)>clearance*(capsule.r+point.r)
  }
  // Two different midpoints can still claim the same rounded end. Check
  // both caps as well as the body, including during neighbour recovery.
  function separateCapsules(p,q) {
    if(!clearOfBody(p,q) || !clearOfBody(q,p)) return false
    for(const a of [-.5,.5]) for(const b of [-.5,.5]) {
      const x=p.x+a*p.dist*p.u-q.x-b*q.dist*q.u
      const y=p.y+a*p.dist*p.v-q.y-b*q.dist*q.v
      if(x*x+y*y<(.61*(p.r+q.r))**2) return false
    }
    return true
  }
  function distinct(candidates, elongated=false) {
    const result=[]
    for (const p of candidates.sort((a,b)=>b.score-a.score)) {
      const separate=result.every(q=>elongated
        ? separateCapsules(p,q)
        : (q.x-p.x)**2+(q.y-p.y)**2 > ((p.r+q.r)*.77)**2)
      if (separate) result.push(p)
    }
    return result
  }

  function sample(x,y,r) {
    const rgb=[0,0,0]
    for(let j=-2;j<=2;j++) {
      for(let i=-2;i<=2;i++) {
        const index=(Math.round(y+j*.17*r)*w+Math.round(x+i*.17*r))*4
        for(let c=0;c<3;c++) rgb[c]+=data[index+c]/25
      }
    }
    return rgb.map(Math.round)
  }
  function diff(a,b) {
    return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
  }
  function capsules(ends) {
    const candidates=[]
    for(let i=0; i<ends.length; i++) {
      const a=ends[i]
      for(let j=0; j<i; j++) {
        const b=ends[j]
        const r=(a.r+b.r)/2
        if (Math.abs(a.r-b.r) > .31*r) continue
        const xx=b.x-a.x, yy=b.y-a.y
        const dist=Math.sqrt(xx*xx+yy*yy)
        if (dist<2.05*r || dist>4.9*r) continue
        const u=xx/dist, v=yy/dist
        let first=0, last=0
        for(let k=0; k<N; k++) {
          const dot=u*normals[k][0]+v*normals[k][1]
          if(dot<0) first+=a.arcs[k]
          else last+=b.arcs[k]
        }
        first/=N/2
        last/=N/2
        if (Math.min(first,last)<.37) continue
        const range=Math.max(3,Math.round(.17*r))
        let left=0,right=0
        for(let k=0; k<24; k++) {
          const f=(k+.5)/24, radius=a.r+(b.r-a.r)*f
          const x=a.x+xx*f, y=a.y+yy*f
          left+=support(x-v*radius,y+u*radius,-v,u,range)
          right+=support(x+v*radius,y-u*radius,v,-u,range)
        }
        left/=24
        right/=24
        const score=(first+last+left+right)/4
        if (score<.62) continue
        const x=(a.x+b.x)/2, y=(a.y+b.y)/2
        const one=sample(a.x,a.y,r)
        const two=sample(b.x,b.y,r)
        const contrast=diff(one,two)
        const seam=diff(sample(x-.67*r*u,y-.67*r*v,r),one)+
          diff(sample(x+.67*r*u,y+.67*r*v,r),two)
        const votes=(a.votes+b.votes)/2
        const quality=score-.08*Math.abs(dist/r-3.8)+Math.min(16,votes)*.012+
          Math.min(120,contrast)*.0009-Math.min(160,seam)*.001
        const closure=Math.max(a.score,b.score)
        candidates.push({x,y,r,score,u,v,dist,quality,one,two,seam,contrast,closure})
      }
    }
    return candidates
  }

  gradients()
  const proposals=seeds()
  const ends=proposals.map(refine).filter(Boolean)
  const caps=capsules(ends.filter(p=>p.score>.36))

  function median(arr) {
    arr.sort((a,b)=>a-b)
    return arr[Math.floor(arr.length/2)]
  }
  // A pair with two complete circles is more likely adjacent tablets.
  // Learn the common scale from strong shapes, then rescue weak neighbours.
  const viable=caps.filter(p=>p.closure<.76 && p.score>=.65 &&
    (p.contrast>52 || (p.score>.82 && p.closure<.68 && p.seam<42)))
  const reliable=distinct(viable.filter(p=>p.quality>.96))
  function samePair(p,q,tolerance) {
    return (diff(p.one,q.one)<tolerance && diff(p.two,q.two)<tolerance) ||
      (diff(p.one,q.two)<tolerance && diff(p.two,q.one)<tolerance)
  }
  const families=[]
  const strong=distinct(viable.filter(p=>p.quality>.90),true)
  for(const p of strong) {
    if(families.some(q=>samePair(p,q,85))) continue
    if(strong.some(q=>p!==q && samePair(p,q,55))) families.push(p)
  }
  const mixed=families.length>=2
  const length=reliable.length>=3 ? median(reliable.map(p=>p.dist+2*p.r)) : 0
  const pairs=distinct(viable.map(p=>{
    // The size bonus should not promote a background patch paired with
    // an unrelated capsule end. Both colours must match a strong pair.
    const similar=length && reliable.some(q=>samePair(p,q,mixed?45:60))
    const relative=similar ? Math.abs((p.dist+2*p.r)/length-1) : 1
    return {...p,score:p.quality+Math.max(0,.145-.52*relative)}
  }).filter(p=>p.score>=.91),true)
  // When adjacent sides disappear, use the two colours and dimensions
  // learned from intact capsules. Start at a rounded end, then verify both
  // interiors and reject any hypothesis that crosses an existing body.
  function recover(group) {
    if(group.length<2 || group.length===2 && (!mixed || group.some(p=>p.quality<.9))) return []
    const r=median(group.map(p=>p.r))
    const dist=median(group.map(p=>p.dist))
    const palette=group.map(p=>[p.one,p.two].sort((a,b)=>a[0]+a[1]+a[2]-b[0]-b[1]-b[2]))
    const colours=[0,1].map(n=>[0,1,2].map(c=>median(palette.map(pair=>pair[n][c]))))
    if (diff(...colours)<90) return []
    const candidates=[]
    const clear=p=>pairs.every(q=>clearOfBody(p,q))
    for(const end of ends) {
      if(end.votes<Math.min(8,1.9*Math.sqrt(r)) || Math.abs(end.r-r)>.55*r || !clear(end)) continue
      const one=sample(end.x,end.y,r)
      const index=diff(one,colours[0])<diff(one,colours[1])?0:1
      const tolerance=mixed?34:58
      if(diff(one,colours[index])>tolerance) continue
      for(const [u,v] of normals) {
        const ex=end.x+dist*u, ey=end.y+dist*v
        if(ex<r || ey<r || ex>=w-r || ey>=h-r) continue
        const x=(end.x+ex)/2, y=(end.y+ey)/2
        if(!clear({x,y,r}) || !clear({x:ex,y:ey,r})) continue
        const two=sample(ex,ey,r)
        if(diff(two,colours[1-index])>tolerance) continue
        let fit=0
        for(const side of [-1,1]) {
          const target=colours[side<0?index:1-index]
          for(const position of [.15,.32,.5,.62]) {
            const t=dist*side*position
            for(const d of [-.56,0,.56]) {
              const j=4*(Math.round(y+t*v+d*r*u)*w+Math.round(x+t*u-d*r*v))
              const err=Math.hypot(data[j]-target[0],data[j+1]-target[1],data[j+2]-target[2])
              if(err<75) fit+=1-err/190
            }
          }
        }
        if(fit<=15) continue
        let arc=0
        for(const [nx,ny] of normals) {
          const far=nx*u+ny*v>0
          const ax=(far?ex:end.x)+r*nx, ay=(far?ey:end.y)+r*ny
          arc+=support(ax,ay,nx,ny,Math.ceil(r*.25))
        }
        arc/=N
        if(arc<=.34) continue
        // Rank real side walls above a diagonal across touching capsules.
        let sides=0
        for(const sign of [-1,1]) for(let k=0;k<12;k++) {
          const off=((k+.5)/12-.5)*dist
          sides+=support(x+off*u-v*r*sign,y+off*v+u*r*sign,-v,u,Math.max(2,Math.round(.22*r)))
        }
        if(mixed && (sides/24<.48 || fit<17)) continue
        candidates.push({x,y,r,u,v,dist,one,two,contrast:diff(one,two),
          score:fit/24+arc*.45+sides/24*.55, quality:0})
      }
    }
    return distinct(candidates,true)
  }
  // Learning the two halves independently across unrelated capsules can
  // pair a tablet with bare tray. Learn only from matching pairs.
  const unmatched=new Set(pairs.filter(p=>p.contrast>90))
  for(const p of unmatched) {
    const group=[...unmatched].filter(q=>!mixed || Math.abs(p.r-q.r)<.23*p.r && samePair(p,q,55))
    for(const q of group) unmatched.delete(q)
    pairs.push(...recover(group))
  }
  // Restore a compressed capsule if both ends and the side walls agree
  // with multiple already accepted capsules, at their own size.
  if(mixed) for(const p of viable) {
    if(p.quality<.78 || !pairs.every(q=>separateCapsules(p,q))) continue
    const peers=pairs.filter(q=>q.quality>.9 && Math.abs(p.r-q.r)<.2*q.r &&
      Math.abs(p.dist-q.dist)<.18*q.dist && samePair(p,q,40))
    if(peers.length>=2) pairs.push(p)
  }
  const tablets=distinct(ends.filter(p=>p.score>=.75 && p.votes>=13))
  const radius=median(tablets.map(p=>p.r))
  const references=tablets.map(p=>({...p,rgb:sample(p.x,p.y,p.r)}))
  const circles=ends.filter(p=>{
    if(p.score<.535 || p.votes<9) return false
    if(p.score>=.76 && p.votes>=12.5 && (tablets.length<4 || p.r>=radius*.61 || p.score>.9)) return true
    const rgb=sample(p.x,p.y,p.r)
    const peers=references.filter(q=>Math.abs(q.r-p.r)<.16*p.r && diff(q.rgb,rgb)<46 &&
      Math.abs((q.rgb[0]-q.rgb[2])-(rgb[0]-rgb[2]))<18)
    if (peers.length<3) return false
    if (p.score>=.59 && p.votes>=11) return true
    if (peers.length<6 || p.r<=.75*radius) return false
    // A partial outline can underestimate the radius. Use the reference
    // scale for this tolerance so shrinkage does not tighten it again.
    const reference=median(peers.map(q=>q.r))
    return Math.abs(p.r-reference)<.11*reference
  })
  const free=circles.filter(c=>pairs.every(p=>clearOfBody(c,p)))
  const rounds=distinct(free.map(p=>({...p,score:p.score+.008*Math.min(26,p.votes)})))
    .map(p=>({...p,one:sample(p.x,p.y,p.r)}))

  // JPEG blocking scatters gradient votes, especially on small, almost
  // white tablets. Recheck the common radius without requiring a sharp
  // accumulator peak. Only a consistent, well-supported group can do this.
  function recoverTablets() {
    const minimum=6
    if(tablets.length<minimum || radius>26) return
    const peers=references.filter(p=>Math.abs(p.r-radius)<.13*radius && Math.min(...p.rgb)>130)
    if(peers.length<minimum) return
    const rgb=[0,1,2].map(k=>median(peers.map(p=>p.rgb[k])))
    const tintError=c=>Math.abs(c[0]-c[2]-rgb[0]+rgb[2])
    const matches=c=>diff(c,rgb)<48 && tintError(c)<16
    const group=peers.filter(p=>matches(p.rgb))
    if(group.length<minimum) return
    const r=median(group.map(p=>p.r))
    // Check luminance close to the edge, but sample chroma farther apart
    // because JPEG subsampling smears colour beyond the outline.
    const pixelTint=i=>data[4*i]-data[4*i+2]
    function edge({x,y,r}) {
      let count=0, sum=0, colourStep=0, low=255, high=0, rise=0, drift=0
      for(const [u,v] of normals) {
        // Near a frame edge use only complete rays, without wrapping rows.
        const endX=x+1.47*r*u, endY=y+1.47*r*v
        if(endX<0 || endY<0 || endX>w-1 || endY>h-1) continue
        count++
        const at=t=>Math.round(y+t*r*v)*w+Math.round(x+t*r*u)
        const step=gray[at(.82)]-gray[at(1.14)]
        sum+=Math.max(-1,Math.min(1,step/6))
        const inner=at(.68), outer=at(1.22)
        colourStep+=pixelTint(inner)-pixelTint(outer)
        rise+=Math.abs(gray[inner]-gray[outer])
        drift+=Math.abs(gray[outer]-gray[at(1.47)])
        low=Math.min(low,gray[outer])
        high=Math.max(high,gray[outer])
      }
      // A real edge usually settles again just outside the tablet.
      if(count<N/2) return {contrast:0,range:255}
      const tone=rgb[0]-rgb[2], shift=Math.sign(tone)*colourStep/count
      return {contrast:sum/count, range:high-low, rise:rise/count, stable:drift<.48*rise,
        shift, coloured:Math.abs(tone)>15 && shift>3}
    }
    const bright=median(group.map(p=>edge(p).contrast))>.48
    // A bright plate rim can enclose a dark, circular-looking gap. Discard
    // weak arcs with inverted contrast only within this one size/colour.
    const tentative=[]
    for(let i=rounds.length-1;i>=0;i--) {
      const p=rounds[i]
      if(!bright || p.score>=.84 || Math.abs(p.r-r)>=.28*r) continue
      const profile=edge(p)
      if(matches(p.one) && profile.contrast<-.38) rounds.splice(i,1)
      else if(profile.contrast<.3 && profile.shift<0 && tintError(p.one)>=8 && diff(p.one,rgb)<48) {
        // A shadow with the opposite colour transition can offset the
        // centre. Only replace it if the search finds a better outline.
        tentative.push(...rounds.splice(i,1))
      }
    }
    const gap=Math.round(r*1.51)
    const used=new Uint8Array(size)
    for(const p of [...rounds,...pairs]) {
      const x=Math.round(p.x), y=Math.round(p.y)
      for(let k=-gap;k<=gap;k++) {
        if(y+k<0 || y+k>=h) continue
        const d=Math.round(Math.sqrt(gap*gap-k*k)),line=(y+k)*w
        used.fill(1,line+Math.max(0,x-d),line+Math.min(w,x+d+1))
      }
    }
    const margin=Math.ceil(1.28*r)+2, step=Math.max(2,Math.round(r*.16))
    const recovered=[]
    const overlapsRound=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y)<.82*(p.r+q.r)
    for(let y=margin;y<h-margin;y+=step) for(let x=margin;x<w-margin;x+=step) {
      const i=y*w+x
      if(used[i] || Math.abs(gray[i]-rgb[1])>35) continue
      let coarse=0
      for(let k=0;k<N;k+=3) {
        const [u,v]=normals[k]
        coarse+=support(x+r*u,y+r*v,u,v,3)
      }
      if(coarse<4.9 || !matches(sample(x,y,r))) continue
      let best=null
      for(let a=x-1;a<=x+1;a++) for(let b=y-1;b<=y+1;b++) {
        for(const rad of [r-1,r,r+1]) {
          let score=0
          for(const [u,v] of normals) score+=support(a+rad*u,b+rad*v,u,v,Math.max(2,Math.round(rad*.105)))
          score/=N
          if(score>.44 && (!best || score>best.score)) best={x:a,y:b,r:rad,score}
        }
      }
      if(!best) continue
      // Reject plate rims crossing a dark background. For weak arcs look
      // for the same colour transition or shadow as the reference tablets.
      const profile=edge(best)
      if(profile.range>90 || (bright && profile.contrast<-.34)) continue
      if(best.score<=.49) {
        if(!bright || profile.contrast<=.3 || !profile.stable || profile.rise<4.8 || profile.range>=40) continue
      } else if(best.score<.60) {
        const colourEdge=profile.coloured && best.score>.54
        const shadow=bright && (profile.contrast>.38 || (profile.contrast>.18 && best.score>.56))
        const cleanEdge=best.score>.56 && profile.shift>.5 && profile.stable
        if(!colourEdge && !shadow && !cleanEdge) continue
      }
      const one=sample(best.x,best.y,r)
      if(!pairs.every(p=>clearOfBody(best,p)) || rounds.some(p=>Math.hypot(p.x-best.x,p.y-best.y)<.82*(p.r+r))) continue
      if(tentative.some(p=>p.score>=best.score && overlapsRound(p,best))) continue
      recovered.push({...best,one,profile})
    }
    // Compare weak outlines with the nearest tablets, including faint ones
    // on the same shaded part of the tray. Gaps often have a different tint.
    const additions=distinct(recovered)
    const local=[...rounds,...additions].filter(p=>Math.abs(p.r-r)<.2*r && matches(p.one))
    function nearby(p) {
      const close=local.filter(q=>p!==q && Math.hypot(q.x-p.x,q.y-p.y)<4.8*r)
      const profile=p.profile || edge(p)
      // An isolated tablet needs independent edge evidence.
      if(!close.length) return matches(p.one) && bright && profile.contrast>.43 &&
        profile.range<=90 && (p.score>.57 || (profile.stable && profile.rise>5))
      const tint=median(close.map(q=>q.one[0]-q.one[2]))
      const delta=Math.abs(p.one[0]-p.one[2]-tint)
      if(p.score<=.49) return delta<=1
      if(profile.coloured) return delta<14
      if((p.score>.6 && profile.shift>=1) || (p.score>.55 && profile.range>40 && profile.contrast>.4)) return delta<11
      return delta<(p.score<.6 ? 7 : 8)
    }
    for(let i=rounds.length-1;i>=0;i--) {
      const p=rounds[i]
      if(p.score<.69 && local.includes(p) && !nearby(p)) rounds.splice(i,1)
    }
    rounds.push(...additions.filter(p=>p.score>=.7 || nearby(p)))
    for(const p of tentative) {
      if(!rounds.some(q=>overlapsRound(q,p))) rounds.push(p)
    }
  }
  recoverTablets()

  // Group by visible appearance only. Do not infer medicine identity.
  function colour([r,g,b]) {
    const max=Math.max(r,g,b), range=max-Math.min(r,g,b)
    if(max<65) return '黑'
    if (range<40 && max>145) {
      if (b-r>=11 || g-r>=13) return '淺藍'
      if (r-b>=17 && g-b>=11) return '米白'
      if (r-g>=15) return '粉'
      return '白'
    }
    if(range<17) return '灰'
    if(g===max) return b>g-10 && r<g-35 ? '青' : '綠'
    if(b===max) return r>g+12 ? '紫' : '藍'
    if(g>r-range*.25) return '黃'
    if(g>b+range*.35) return '橙'
    return b>g+range*.3 ? '粉' : '紅'
  }

  // On a neutral tray, separate pale pink from red and account for
  // yellow, orange and teal bodies darkened by a shadow or printing.
  function trayColour(rgb) {
    const [r,g,b]=rgb
    const max=Math.max(r,g,b),range=max-Math.min(r,g,b)
    if(max>150 && range<17) return '白'
    if(Math.min(g,r)>166 && Math.abs(r-g)<.16*range && b<r-34) return '黃'
    if(g>r+20 && g>b+10) return '綠'
    if(g>r+60 && Math.abs(g-b)<.19*range) return '青'
    if(g>r+28 && g>b+7) return '綠'
    if(b>r+25 && b>=g+4 && r<g-10) return '藍'
    if(r===max && range>=18) {
      if(r>204 && r-g>=18 && g-b<.50*range && b>140) return '粉'
      if(r-g<.36*range && (range>68 || r>171 && range>48)) return '黃'
      if(r-g<.58*range && range<67) return '米白'
      if(g-b>.22*range && range>60) return '橙'
    }
    return colour(rgb)
  }

  function capsuleLabel(p) {
    const tint=rgb=>{
      if(!mixed && !outlines.length) return colour(rgb)
      return Math.min(...rgb)>190 && Math.max(...rgb)-Math.min(...rgb)<30 ? '白' : trayColour(rgb)
    }
    const a=tint(p.one), b=tint(p.two)
    if(outlines.length && [a,b].includes('綠') && [a,b].includes('青') &&
       p.contrast>90 && Math.min(p.one[1],p.two[1])<145) return '深淺綠色膠囊'
    if(a!==b) return [a,b].sort().join('／')+'膠囊'
    return (p.contrast>85?'深淺':'')+a+'色膠囊'
  }
  function capsuleName(p) {
    // A small colour shift at a rounded end can create a spurious new
    // category. Require several peers matching both halves in either order.
    const peers=retained.filter(q=>p!==q && Math.abs(q.r-p.r)<.16*p.r && (
      (diff(p.one,q.one)<34 && diff(p.two,q.two)<34) ||
      (diff(p.one,q.two)<34 && diff(p.two,q.one)<34)))
    if(peers.length>=3) {
      const name=capsuleLabel(peers[0])
      if(peers.every(q=>capsuleLabel(q)===name)) return name
    }
    return capsuleLabel(p)
  }
  // Merge isolated slight white-balance shifts with a large majority.
  const neutral=rounds.filter(p=>['米白','白'].includes(colour(p.one)))
  const cream=neutral.filter(p=>colour(p.one)==='米白').map(p=>p.r)
  const white=neutral.filter(p=>colour(p.one)==='白').map(p=>p.r)
  const warm=cream.length, creamSize=median(cream), whiteSize=median(white)
  // For a rare colour a single noisy radius can skew the median. Trust
  // a separate size class only when the measured ranges are disjoint.
  const different=cream.length && white.length && (Math.min(warm,white.length)<3
    ? Math.min(...cream)>1.16*Math.max(...white) || Math.min(...white)>1.16*Math.max(...cream)
    : creamSize>1.16*whiteSize || whiteSize>1.16*creamSize)
  function tabletName(p) {
    const green=p.one[1]>p.one[0]+25 && p.one[1]>p.one[2]+10
    let name=outlines.length || green ? trayColour(p.one) : colour(p.one)
    // Chroma quantisation can nudge a beige tablet across the pink boundary.
    if(name==='粉' && warm>=6 && warm>neutral.length*.75 && p.one[1]-p.one[2]>=9 &&
       Math.abs(p.r-creamSize)<.16*creamSize) name='米白'
    if ((name==='白' || name==='米白') && neutral.length>=3) {
      if (different) name=Math.abs(p.r-creamSize)<Math.abs(p.r-whiteSize)?'米白':'白'
      else if (warm>neutral.length*.75) name='米白'
      else if (warm<neutral.length*.25) name='白'
    }
    return name+'色圓錠'
  }

  function marker(p,label,uncertain) {
    return {x:p.x,y:p.y,r:p.r,label,uncertain}
  }
  // Reuse a single queue for each connected region within a mask.
  function component(mask,start,queue) {
    const kind=mask[start]
    let size=1
    queue[0]=start
    mask[start]=0
    for(let head=0;head<size;head++) {
      const i=queue[head], a=i%w
      if(a>0 && mask[i-1]===kind) { queue[size++]=i-1; mask[i-1]=0 }
      if(a<w-1 && mask[i+1]===kind) { queue[size++]=i+1; mask[i+1]=0 }
      if(mask[i-w]===kind) { queue[size++]=i-w; mask[i-w]=0 }
      if(mask[i+w]===kind) { queue[size++]=i+w; mask[i+w]=0 }
    }
    return size
  }

  // Require both our palette and a white rim before treating a region
  // as a burned-in marker, and only on a verified report layout.
  function reportDiscs() {
    if(!image.reportKeys) return []
    const badges=[], queue=new Int32Array(size), n=size
    function brightness(i) {return (data[4*i]+2*data[4*i+1]+data[4*i+2])/4}
    const ink=new Uint8Array(n)
    for(let i=0;i<n;i++) if(image.reportKeys.some(rgb=>rgb.every((v,c)=>Math.abs(v-data[4*i+c])<30))) ink[i]=1
    for(let i=0;i<n;i++) if(ink[i]) {
      const size=component(ink,i,queue)
      if(size<60 || size>n*.04) continue
      let left=w,right=0,top=h,bottom=0
      for(let j=0;j<size;j++) {
        const a=queue[j]%w,b=Math.floor(queue[j]/w)
        left=Math.min(left,a);right=Math.max(right,a)
        top=Math.min(top,b);bottom=Math.max(bottom,b)
      }
      const x=(left+right)/2,y=(top+bottom)/2,r=(right-left+bottom-top+2)/4
      if(size<.55*Math.PI*r*r || Math.abs(right-left-bottom+top)>.3*r) continue
      let rim=0
      for(const [u,v] of normals) {
        const at=d=>Math.round(y+v*r*d)*w+Math.round(x+u*r*d)
        if(brightness(at(1.05))>170 || brightness(at(1.12))>170) rim++
      }
      if(rim<15) continue
      badges.push({x,y,r})
    }
    return badges
  }
  const badges=reportDiscs()

  // A capsule end can resemble a small oval. Keep complete capsules,
  // then avoid counting a round contour inside a coloured oval twice.
  const findOvals=typeof module==='object' ? require('./ovals') : detectOvals
  const overlaps=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y)<.77*(p.r+q.r)
  const groups=findOvals(image,colour,badges)
  // A streak or shadow can look like a second capsule colour. Prefer a
  // repeated oval outline enclosing the centre of a narrower false pair.
  // Without a reliable capsule group, a weak pair can also run from the
  // shadow between neighbours to the centre of an entire oval.
  const retained=pairs.filter(q=>!groups.some(p=>p.fitted && overlaps(p,q) &&
    (p.r>1.15*q.r || q.contrast<80 ||
     (!length && q.quality<.96 && p.elongated && !p.circular && !p.uncertain && p.r>=q.r))))
  // Curved sides of adjacent ovals can vote for a large circle in the gap.
  const separateRounds=rounds.filter(q=>groups.filter(p=>p.fitted && overlaps(p,q)).length<2)
  const ovals=groups.filter(p=>{
    if(retained.some(q=>!clearOfBody(p,q,p.r<q.r ? .94 : .74))) return false
    // A complete round tablet can share a colour and scale with nearby
    // ovals. Retain its label when the filled region is also circular.
    return !separateRounds.some(q=>{
      if(!overlaps(p,q)) return false
      // A weak circular shadow can surround an elongated foreground.
      // Keep strong, complete circles and substantially larger tablets.
      const circular=p.circular || (p.fitted && q.score>=1)
      if(p.elongated && !circular && !p.uncertain &&
         q.r<1.8*p.r && Math.hypot(p.x-q.x,p.y-q.y)<.65*q.r) return false
      return q.r>(circular ? .9 : 1.15)*p.r
    })
  })
  const tabletsOnly=separateRounds.filter(p=>!ovals.some(q=>overlaps(p,q)))
  // A previous report may already have a numbered disc over the centre.
  // Align the replacement so the two numbers are not shown side by side.
  if(image.reportKeys) for(const p of ovals) {
    const disc=rounds.find(q=>q.r<.85*p.r && Math.hypot(q.x-p.x,q.y-p.y)<.65*p.r)
    if(disc) Object.assign(p,{x:disc.x,y:disc.y,r:Math.max(p.r,disc.r*1.95),uncertain:true})
  }
  // A many-sided tablet can also cast a convincing circle vote or be
  // included in a similarly coloured oval group. Keep one marker only.
  const findPolygons=typeof module==='object' ? require('./polygons') : detectPolygons
  const polygons=findPolygons(image,colour,component,{dx,dy,mag,gradients})
    .filter(p=>retained.every(q=>clearOfBody(p,q)))
    // Reject fragments of scored round tablets and small patches of
    // exposed tray enclosed by a cluster of larger objects.
    .filter(p=>!tabletsOnly.some(q=>overlaps(p,q) && (q.r>1.24*p.r || (p.score<.93 && q.score>=1))) &&
      ovals.filter(q=>q.r>1.5*p.r && Math.hypot(p.x-q.x,p.y-q.y)<2.3*q.r).length<3)
  const silhouettes=typeof module==='object' ? require('./silhouettes') : trayShapes
  // A tray dominated by touching ovals lacks separated silhouettes. In
  // that case use the existing fits that separate adjacent objects.
  const ovalTray=ovals.length>=6 && ovals.length>2*(polygons.length+retained.length+tabletsOnly.length)
  // Recovered pairs have no second measured end. Let the tray detector
  // test for two separate tablet bodies before reserving that area.
  const inferred=q=>mixed && q.quality===0
  const bodies=retained.filter(q=>q.quality>=.96 || q.contrast>52)
  const outlines=ovalTray?[]:silhouettes(image,component,bodies.filter(q=>!inferred(q)),clearOfBody,tabletsOnly,bodies)
  if(outlines.length) {
    for(let i=retained.length-1;i>=0;i--) {
      const q=retained[i]
      if(inferred(q)) {
        const ends=[-1,1].map(sign=>outlines.find(p=>p.r>1.22*q.r &&
          Math.hypot(p.x-q.x-sign*q.u*q.dist/2,p.y-q.y-sign*q.v*q.dist/2)<.85*p.r))
        if(ends[0] && ends[1] && ends[0]!==ends[1])retained.splice(i,1)
        else for(let j=outlines.length-1;j>=0;j--) {
          if(!clearOfBody(outlines[j],q,.67))outlines.splice(j,1)
        }
        continue
      }
      if(q.quality<.96 && q.contrast<=52 && outlines.some(p=>p.r>1.4*q.r&&overlaps(p,q)))retained.splice(i,1)
    }
    for(const p of outlines) {
      // Prefer directly measured straight sides over a fitted circle.
      // A short trapezoid can also have nearly equal width and height.
      const flat=polygons.find(q=>Math.hypot(q.x-p.x,q.y-p.y)<.35*p.r &&
        Math.abs(p.r-q.r)<.23*p.r && (p.shape==='圓' || q.score>=.93 && /梯形|正方形|長方形/.test(q.label)))
      p.label=flat?.label ?? (trayColour(p.rgb)+'色'+p.shape+'錠')
    }
    for(let i=polygons.length-1;i>=0;i--) {
      if(outlines.some(q=>overlaps(q,polygons[i])))polygons.splice(i,1)
    }
    polygons.push(...outlines)
    // A deep score may split a trapezoid into two short trapezoids.
    // Require a continuous surface and two whole examples at the same
    // scale before joining fragments. Never join by label alone.
    for(const p of polygons) {
      if(!p.uncertain || !p.label.endsWith('梯形錠'))continue
      const q=polygons.find(q=>q!==p && q.label===p.label && Math.abs(q.r-p.r)<.22*p.r &&
        Math.hypot(q.x-p.x,q.y-p.y)<.95*(p.r+q.r))
      if(!q)continue
      const x=(p.x+q.x)/2,y=(p.y+q.y)/2,r=p.r+q.r
      const rgb=sample(x,y,r*.7)
      if([p,q].some(a=>diff(sample(a.x,a.y,a.r),rgb)>38))continue
      const peers=outlines.filter(a=>a.label===p.label && a.r>.75*r && a.r<.98*r &&
        a.quality>.82 && diff(a.rgb,rgb)<38)
      if(peers.length<2)continue
      polygons[polygons.indexOf(p)]={x,y,r:median(peers.map(a=>a.r)),label:p.label,uncertain:true}
      polygons.splice(polygons.indexOf(q),1)
    }
  }
  const separate=p=>!polygons.some(q=>overlaps(p,q))
  const loose=[
    ...retained.map(p=>marker(p,capsuleName(p),p.quality<.96)),
    ...polygons.map(p=>marker(p,p.label,p.uncertain)),
    ...tabletsOnly.filter(separate).map(p=>marker(p,tabletName(p),p.score<.87)),
    ...ovals.filter(separate).map(p=>marker(p,p.label,p.uncertain))
  ]
  const checkPacks=typeof module==='object' ? require('./blister') : blisterPills
  const initial=checkPacks(image,colour,loose,component,badges)
  const mixedTray=typeof module==='object' ? require('./mixed') : mixedPills
  return (mixedTray(image,initial) || initial).sort((a,b)=>a.y-b.y || a.x-b.x)
}
if (typeof module === 'object') module.exports = { detect }
