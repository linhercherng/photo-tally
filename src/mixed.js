// Mixed trays can have dark and light backgrounds, hard shadows and glare.
// Look for compact regions stable in at least one colour/contrast channel.
// The region is only a proposal. Verify the outside of each whole object.
function mixedPills(image,previous) {
  'use strict'
  const {width,height,data}=image
  const scale=Math.min(1.5,520/Math.max(width,height))
  const w=Math.round(width*scale),h=Math.round(height*scale),span=Math.min(w,h)
  if(span<128 || image.reportKeys)return null

  // Preserve coherent single-product groups and regular blister grids.
  const labels=new Map()
  for(const {label} of previous)labels.set(label,(labels.get(label)||0)+1)
  if(previous.length>=5 && (labels.size===1 || previous.every(p=>p.label.endsWith('（排裝）'))))return null
  // A small first pass may leave stray fragments around a large, uniform
  // group. Preserve its end pairs for the higher-resolution pass in Photos.
  for(const [label,count] of labels){
    if(label.endsWith('膠囊') && count>=5 && count>previous.length*.55)return null
  }
  const capsulesOnly=previous.length>=4 && previous.every(p=>p.label.endsWith('膠囊'))
  if(capsulesOnly && labels.size<=previous.length/2)return null
  const ovals=previous.filter(p=>p.label.endsWith('橢圓物'))
  if(ovals.length>=5 && ovals.length>.6*previous.length &&
     new Set(ovals.map(p=>p.label)).size===1){
    const radius=ovals.map(p=>p.r).sort((a,b)=>a-b)[ovals.length>>1]
    if((previous.some(p=>p.label.endsWith('圓錠')) || ovals.length===previous.length ||
        ovals.filter(p=>!p.uncertain).length>ovals.length/2) &&
       previous.every(p=>p.r>radius*.5 && p.r<2*radius))return null
  }
  if(previous.length>=8 && labels.size<=3 && [...labels.values()].every(n=>n>=2))return null
  const facets=previous.filter(p=>p.label.endsWith('形錠'))
  if(facets.length>=2 && previous.some(p=>p.label.endsWith('膠囊')) &&
     facets.every(p=>previous.some(q=>q.label.endsWith('圓錠') && q.label[0]===p.label[0])))return null
  if(previous.filter(p=>p.label.endsWith('形錠') && !p.uncertain).length>=3 && !ovals.length)return null
  if(previous.filter(p=>p.label.endsWith('膠囊') && !p.uncertain).length>=4 &&
     previous.filter(p=>p.label.endsWith('錠') && !p.uncertain).length>=2)return null
  // A mixed scene needs a saturated object. Do not run the additional
  // component searches on neutral tablets, packaging, or a bare tray.
  let vivid=0
  for(let j=0;j<data.length;j+=16){
    const high=Math.max(data[j],data[j+1],data[j+2])
    if(high>105 && high-Math.min(data[j],data[j+1],data[j+2])>64)vivid++
  }
  if(vivid<width*height*.00045)return null
  const n=w*h, rgb=new Uint8Array(n*3)
  const plane=new Uint8Array(n),mask=new Uint8Array(n),queue=new Int32Array(n)
  const lo=Math.max(2.9,.011*span),hi=.18*span
  const near=(x,y)=>Math.round(x)+Math.round(y)*w
  const clamp=(x,b)=>Math.max(0,Math.min(x,b-1))
  const px=(x,y)=>3*near(clamp(x,w),clamp(y,h))
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
    const X=clamp((x+.5)*width/w-.5,width),Y=clamp((y+.5)*height/h-.5,height)
    const u=Math.floor(X),v=Math.floor(Y),fx=X-u,fy=Y-v
    const top=4*(v*width+u),bottom=top+(v<height-1?4*width:0)
    const step=u<width-1?4:0
    for(let c=0;c<3;c++){
      const a=data[top+c]*(1-fx)+data[top+c+step]*fx
      const b=data[bottom+c]*(1-fx)+data[bottom+c+step]*fx
      rgb[3*i+c]=Math.round(a*(1-fy)+b*fy)
    }
  }

  const proposals=[]
  function region(k,x,y,xx,yy,xy) {
    x/=k;y/=k;xx=xx/k-x*x;yy=yy/k-y*y;xy=xy/k-x*y
    const d=Math.sqrt((xx-yy)**2+4*xy*xy)
    const b=Math.sqrt(2*(xx+yy-d)),a=Math.sqrt(2*(xx+yy+d))
    if(!(b>=lo*.76 && b<=hi && a<=3.9*b && a<=span*.27))return
    const fill=k/(Math.PI*a*b)
    if(fill<.745)return
    const angle=.5*Math.atan2(2*xy,xx-yy)
    proposals.push({x,y,a,b,angle,fill})
  }
  // Sweep one channel in intensity order. Only a region that acquired
  // pixels since the preceding threshold needs its moments evaluated.
  const heads=new Int32Array(256),parent=new Int32Array(n),changed=new Int32Array(n)
  const sx=new Int32Array(n),sy=new Int32Array(n),sxx=new Float64Array(n),syy=new Float64Array(n),sxy=new Float64Array(n)
  function root(i){
    while(parent[i]>0)i=parent[i]
    return i
  }
  function join(i,j){
    if(!parent[j])return i
    j=root(j)
    if(i===j)return i
    if(parent[i]>parent[j]){const t=i;i=j;j=t}
    parent[i]+=parent[j]
    parent[j]=i
    sx[i]+=sx[j];sy[i]+=sy[j]
    sxx[i]+=sxx[j];syy[i]+=syy[j];sxy[i]+=sxy[j]
    return i
  }
  function sweep(levels,sign){
    heads.fill(0)
    parent.fill(0)
    for(let y=1;y<h-1;y++)for(let i=y*w+1;i<(y+1)*w-1;i++){
      const value=plane[i]
      queue[i]=heads[value]
      heads[value]=i
    }
    let value=sign>0?255:0
    for(const threshold of (sign>0?levels.slice().reverse():levels)){
      let count=0
      for(;sign*(value-threshold)>0;value-=sign){
        for(let i=heads[value];i;i=queue[i]){
          const x=i%w,y=(i/w)|0
          sx[i]=x;sy[i]=y;sxx[i]=x*x;syy[i]=y*y;sxy[i]=x*y
          parent[i]=-1
          let id=join(i,i+1)
          id=join(id,i-1);id=join(id,i+w);id=join(id,i-w)
          if(!mask[id]){
            changed[count++]=id
            mask[id]=1
          }
        }
      }
      for(let j=0;j<count;j++){
        const id=changed[j],k=-parent[id]
        mask[id]=0
        if(k>=lo*lo*1.8&&k<n*.13)region(k,sx[id],sy[id],sxx[id],syy[id],sxy[id])
      }
    }
  }
  for(let c=0;c<8;c++){
    const next=(c+1)%3
    for(let i=0,j=0;i<n;i++,j+=3){
      plane[i]=c===6?Math.min(rgb[j],rgb[j+1],rgb[j+2]):c===7?Math.max(rgb[j],rgb[j+1],rgb[j+2]):c<3?rgb[j+c]:128+((rgb[j+c-3]-rgb[j+next])>>1)
    }
    const levels=[],step=c>=6?23:c<3?18:15
    for(let t=c>=6?30:c<3?20:39;t<250;t+=step)levels.push(t)
    sweep(levels,1)
    sweep(levels,-1)
  }

  // The interior of a scored tablet remains connected at several
  // gradient levels even when its brightness matches the background.
  for(let i=w;i<n-w;i++){
    let m=0
    for(let j=i*3;j<i*3+3;j++){
      const x=rgb[j-3]-rgb[j+3],y=rgb[j-w*3]-rgb[j+w*3]
      m=Math.max(m,x*x+y*y)
    }
    plane[i]=Math.min(255,Math.sqrt(m))
  }
  sweep([9,14,20,28,40,54,75,100],-1)

  // Pale surfaces often differ from the cast shadow by only a few
  // levels. Subtract illumination within windows at two object scales.
  const stride=w+1, table=new Int32Array(stride*(h+1))
  for(let y=0,i=0;y<h;y++){
    let sum=0
    for(let x=0;x<w;x++,i++){
      const j=3*i
      plane[i]=(rgb[j]+2*rgb[j+1]+rgb[j+2])>>2
      sum+=plane[i]
      table[(y+1)*stride+x+1]=sum+table[y*stride+x+1]
    }
  }
  sweep([146,168,183,195,209,222,232,240,245,249,252],1)
  for(const radius of [.035,.085]){
    const r=Math.round(radius*span)
    for(let y=0,i=0;y<h;y++){
      const top=Math.max(0,y-r),bottom=Math.min(h,y+r+1)
      for(let x=0;x<w;x++,i++){
        const l=Math.max(0,x-r),right=Math.min(w,x+r+1)
        const sum=table[bottom*stride+right]-table[bottom*stride+l]-table[top*stride+right]+table[top*stride+l]
        const j=3*i
        const lum=(rgb[j]+2*rgb[j+1]+rgb[j+2])*.25
        plane[i]=Math.min(255,Math.max(0,lum-sum/((bottom-top)*(right-l))))
      }
    }
    sweep([5,10,18,30,50],1)
  }

  for(let mode=0;mode<2;mode++){
    for(let j=0,i=0;i<n;i++,j+=3){
      const r=rgb[j],g=rgb[j+1],b=rgb[j+2]
      // Cream against a cool white tray, and specular translucent shells.
      plane[i]=mode===0?Math.max(0,Math.min(255,(r+g-b+125)*.66)):Math.max(r,g,b)-Math.min(r,g,b)
    }
    sweep((mode===0?[206,216,226,232,237,241,245,249,252]:[15,22,31,43,57,72,86,108,133,161,193]),1)
  }

  // Sample both flanks of a possible edge. A highlight inside the pill
  // does not normally continue around most of its perimeter.
  const dist=(i,j)=>Math.max(Math.abs(rgb[i]-rgb[j]),Math.abs(rgb[i+1]-rgb[j+1]),Math.abs(rgb[i+2]-rgb[j+2]))
  const rays=32,angles=Array.from({length:rays},(_,i)=>[Math.cos(i*2*Math.PI/rays),Math.sin(i*2*Math.PI/rays)])
  function verify(p,f){
    const {x,y,a,b,u,v}=p
    let support=0,rim=0,inner=0,sharp=0,opposite=0
    const scores=new Float32Array(rays)
    const k=a/b
    for(let i=0;i<rays;i++){
      const [c,s]=angles[i]
      // Interpolate between elliptical and straight parallel sides.
      const m=1+.16*Math.min(1,k-1)*4*c*c*s*s
      const dx=m*f*(a*c*u-b*s*v),dy=m*f*(a*c*v+b*s*u)
      const d=Math.max(.12,1.15/b)/Math.hypot(k*c,s)
      const A=px(x+dx*(1-3.5*d),y+dy*(1-3.5*d))
      const B=px(x+dx*(1-d),y+dy*(1-d))
      const C=px(x+dx*(1+d),y+dy*(1+d))
      const D=px(x+dx*(1+2.4*d),y+dy*(1+2.4*d))
      const jump=dist(B,C),nearby=dist(A,B),far=dist(B,D),delta=dist(A,C)
      const score=Math.min(1,(jump+.35*Math.max(0,far-jump))/(27+.5*nearby))
      const edge=score*(.6+.4*Math.min(1,delta/34))
      support+=edge
      if(i>=rays/2)opposite+=Math.min(edge,scores[i-rays/2])
      scores[i]=edge
      sharp+=Math.min(1,jump/70)
      inner+=Math.min(1,nearby/50)
      rim+=Math.min(1,delta/70)
    }
    return (.47*support+.32*opposite+.22*sharp+.15*rim-.17*inner)/rays
  }
  const candidates=[]
  // Limit worst-case work on text, cloth or a busy tabletop.
  if(proposals.length>12000)return null
  proposals.sort((a,b)=>b.fill-a.fill)
  for(const p of proposals){
    if(candidates.some(q=>Math.abs(q.b-p.b)<.09*p.b && Math.abs(q.a-p.a)<.09*p.a &&
      Math.abs(q.x-p.x)<.13*p.b && Math.abs(q.y-p.y)<.13*p.b && (p.a<1.25*p.b||Math.abs(Math.sin(p.angle-q.angle))<.1)))continue
    p.u=Math.cos(p.angle);p.v=Math.sin(p.angle)
    let scaleBest=1,best=0
    for(const f of [1,1.12,.91,1.25]){
      const score=verify(p,f)-.15*Math.abs(f-1)
      if(score>best){scaleBest=f;best=score}
    }
    p.score=best-.35*(1-p.fill)
    if(p.score<.22)continue
    p.a*=scaleBest;p.b*=scaleBest
    candidates.push(p)
    if(candidates.length>1800)return null
  }
  function inside(p,q,f=1){
    const x=p.x-q.x,y=p.y-q.y
    return ((x*q.u+y*q.v)/q.a)**2+((y*q.u-x*q.v)/q.b)**2<f*f
  }
  const median=a=>a.sort((a,b)=>a-b)[a.length>>1]
  function patch(p,t){
    const values=[[],[],[]]
    for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){
      const a=(t+i*.095)*p.a,b=j*.16*p.b
      const n=px(p.x+p.u*a-p.v*b,p.y+p.v*a+p.u*b)
      for(let k=0;k<3;k++)values[k].push(rgb[n+k])
    }
    return values.map(median)
  }
  const diff=(a,b)=>Math.max(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]),Math.abs(a[2]-b[2]))
  const range=a=>Math.max(...a)-Math.min(...a)
  const pool=[]
  function evaluate(p){
    const k=p.a/p.b
    const A=patch(p,.48),B=patch(p,-.48)
    const delta=diff(A,B)
    const saturated=Math.max(range(A),range(B))
    const bi=delta>67 && saturated>57
    const mid=patch(p,0)
    const ends=diff(mid,A)+diff(mid,B)-delta
    const pColor=A.map((a,i)=>(a+B[i])*.5)
    p.one=A;p.two=B;p.bi=bi;p.rgb=pColor
    p.score+=Math.min(.07,Math.max(0,p.b/lo-1)*.05)
    p.score-=Math.min(.17,Math.max(0,ends-65)*.002)
    if(k>2.3 && k<3.75)p.score+=.055
    if(k>2.1 && k<3.65 && bi && ends<140)p.score+=.18
    if(k>3.55)p.score-=.1
    if(p.score<.23)return
    let neck=0
    for(const side of [-1,1]){
      let e=0
      for(const step of [-.18,-.06,.06,.18]){
        const x=p.x+step*p.a*p.u+side*p.b*p.v*.64,y=p.y+step*p.a*p.v-side*p.b*p.u*.64
        const j=px(x,y)
        const color=[rgb[j],rgb[j+1],rgb[j+2]]
        e=Math.max(e,Math.min(diff(color,A),diff(color,B)))
      }
      neck+=e*.5
    }
    p.neck=Math.round(neck)
    let align=0
    for(const [c,s] of angles){
      const shape=1+.16*Math.min(1,k-1)*4*c*c*s*s
      const x=p.x+shape*(p.a*c*p.u-p.b*s*p.v), y=p.y+shape*(p.a*c*p.v+p.b*s*p.u)
      const t=Math.min(1,(k-1)*.7),ca=c/k,sa=s*(1+2*t*Math.abs(c)),z=1/Math.hypot(ca,sa)
      const u=(ca*p.u-sa*p.v)*z,v=(ca*p.v+sa*p.u)*z
      let best=0
      for(const off of [-.16,0,.16]){
        const X=x+u*off*p.b,Y=y+v*off*p.b,larg=Math.max(1,p.b*.09)
        const l=px(X-larg,Y),r=px(X+larg,Y),b=px(X,Y+larg),a=px(X,Y-larg)
        let strength=0,cos=0
        for(let j=0;j<3;j++){
          const dx=rgb[r+j]-rgb[l+j],dy=rgb[b+j]-rgb[a+j]
          const sq=dx*dx+dy*dy
          if(sq>strength){strength=sq;cos=(dx*u+dy*v)**2/sq}
        }
        best=Math.max(best,(cos-.65)/.35*Math.min(1,Math.sqrt(strength)/22)*(off===0?1:.84))
      }
      align+=best
    }
    p.align=align/rays
    let inlier=0,rim=0,top=0,bot=0
    // Sample across both halves, ignoring the equator. A pair of
    // adjacent tablets typically has two inward notches or a gap.
    for(let i=-6;i<=6;i++){
      const t=i*.13, x=p.x+p.u*p.a*t, y=p.y+p.v*p.a*t
      const taper=Math.sqrt(1-Math.max(0,1-k*(1-Math.abs(t)))**2)
      const radius=p.b*(.65*taper+.35*Math.sqrt(1-t*t))
      const at=f=>px(x+p.v*radius*f,y-p.u*radius*f)
      const ref=i<0?B:A
      const err=j=>Math.max(Math.abs(rgb[j]-ref[0]),Math.abs(rgb[j+1]-ref[1]),Math.abs(rgb[j+2]-ref[2]))
      const center=at(0)
      for(const side of [-1,1]){
        const a=at(.6*side),b=at(1.28*side)
        const e=err(a)
        if(i!==0){
          inlier+=Math.max(0,1-(e+err(center))*.0075)
          const edge=Math.min(1,Math.max(0,(dist(a,b)-.5*e)/48))
          if(side===1)top+=edge
          else bot+=edge
        }
        if(Math.abs(i)<=1)rim+=Math.min(1,dist(a,b)/56)
      }
    }
    p.solid=inlier/24
    p.sides=Math.min(top,bot)/12
    p.join=rim/6

    pool.push(p)
  }
  for(const p of candidates)evaluate(p)

  // Look for two different halves with the same width and a common
  // axis. Recheck the entire outline before accepting the join.
  const ends=[]
  for(const p of pool.slice().sort((a,b)=>b.score-a.score)){
    if(p.score<.34 || p.a>2.15*p.b || p.b<lo || ends.some(q=>inside(p,q,.5)))continue
    ends.push(p)
    if(ends.length>90)break
  }
  for(const [i,p] of ends.entries())for(let j=0;j<i;j++){
    const q=ends[j],x=q.x-p.x,y=q.y-p.y,d=Math.hypot(x,y)
    const b=(p.b+q.b)/2
    if(d<2*b || d>4.2*b || Math.abs(p.b-q.b)>.75*b || diff(p.rgb,q.rgb)<43)continue
    const u=x/d,v=y/d
    if([p,q].some(t=>t.a>1.58*t.b && Math.abs(u*t.u+v*t.v)<.72))continue
    const obj={x:(p.x+q.x)/2,y:(p.y+q.y)/2,u,v,a:d*.5+(p.a+q.a)*.5,b}
    if(obj.a/b>3.78 || obj.a/b<2.2)continue
    obj.score=Math.max(verify(obj,1),verify(obj,1.1),verify(obj,.92))
    if(obj.score>.34)evaluate(obj)
  }
  // Search for a matching half when only the coloured cap is isolated.
  for(const p of ends) {
    if(p.a<1.15*p.b || p.score<.52 || p.solid<.43 || range(p.rgb)<60)continue
    for(const sign of [-1,1]){
      const b=p.b,u=sign*p.u,v=sign*p.v
      const obj={x:p.x+u*1.43*b,y:p.y+v*1.43*b,u,v,a:2.9*b,b}
      const other=patch(obj,.5)
      if(diff(other,p.rgb)<63)continue
      obj.score=verify(obj,1)-.06
      if(obj.score>.42)evaluate(obj)
    }
  }
  function tint([r,g,b]){
    const m=Math.max(r,g,b),l=Math.min(r,g,b),s=m-l
    if(r<100 && r>g+28 && g>=b)return '棕'
    if(m<65)return '黑'
    if(r>165&&g>100&&g<166&&b>=g&&r>g+36)return '粉'
    if(b>=g+12 && r>=g+12 && r>145 && l>117)return '粉'
    if(g>r+29&&b>r+29&&Math.abs(g-b)<16&&l>148)return '青'
    if(s<Math.max(23,.14*m))return m>180?'白':'灰'
    if(r>=248&&g>235&&b>=200)return '白'
    if(b===m)return r>g+15?'紫':s<44&&m<180?'灰':'藍'
    if(g===m&&b>g-.32*s)return '青'
    if(g===m&&r<g-.10*s)return '綠'
    if(r>230 && g>45 && b-g>=27 && b>102 && g<160)return '粉'
    if(r>180 && l>126 && g-b<.4*s)return '粉'
    if(m>165 && s<63 && g>b+12)return '米白'
    if(g-b>.91*s && m<220 && b>49)return '綠'
    if(g-b>.63*s)return '黃'
    if(g-b>.28*s)return '橙'
    return b>g+70 && g>60?'粉':'紅'
  }
  const results=[]
  for(const p of pool) {
    const {one,two,rgb}=p
    const k=p.a/p.b
    const A=tint(one),B=tint(two)
    const delta=Math.max(...one.map((x,i)=>Math.abs(x-two[i])))
    const sat=Math.max(...rgb)-Math.min(...rgb)
    const pale=Math.min(...rgb)>154 && sat<40 && p.neck<28 && delta<46
    const pair=k>2.2 && k<3.61 && p.bi && delta>68 && A!==B
    p.pair=pair
    p.pale=pale
    p.sat=sat
    p.value=.46*p.score+.22*p.align+.23*p.solid+.14*p.sides+.09*p.join
    if(pair)p.value+=.07
    if(k>2.27&&k<3.61 && p.sat>60)p.value+=.065
    if(!p.bi&&k>2.38&&p.neck<50)p.value+=.055
    if(pale && p.neck<20)p.value+=.09
    if(p.bi&&!pair)p.value-=.06
    if(p.neck>90)p.value-=.08
  }
  pool.sort((a,b)=>b.value-a.value)
  const long=pool.filter(p=>p.value>.9 && p.a>2.35*p.b && (p.pair||p.sat>85))
  const widths=[]
  const refs=[]
  for(const p of long)if(!refs.some(q=>inside(p,q,1.2)||inside(q,p,1.2))){
    widths.push(p.b)
    refs.push(p)
  }
  widths.sort((a,b)=>a-b)
  const medianWidth=widths[widths.length>>1]||0
  const mostlyLong=refs.length>=3 && refs.length*2>=pool.filter(p=>p.value>1&&p.a<1.8*p.b).length
  for(const p of pool){
    const k=p.a/p.b
    if(medianWidth && p.b<.58*medianWidth)p.value-=.13
    if(p.pair && (p.solid<.45||p.neck>55))p.value-=.04
    if(p.pale && k<1.55 && p.value>.84)p.value+=.07
    if(k>2.3 && p.sat>100 && !p.bi)p.value+=.04
    if(p.sat>135&&k>2.36&&k<3.65&&p.sides>.86)p.value+=.085
    if(p.pair&&p.sides>.55&&p.join>.62&&k>2.52&&p.neck<75)p.value+=.055
    if(p.b<lo*1.15 && !p.pale)p.value-=.04
  }
  function overlaps(p,q){
    if(inside(p,q,1.14)||inside(q,p,1.14))return true
    const limit=.72*(p.b+q.b)
    for(const i of [-1,0,1]){
      const t=i*(p.a-p.b),x=p.x+t*p.u-q.x,y=p.y+t*p.v-q.y
      const a=Math.max(0,Math.abs(x*q.u+y*q.v)-q.a+q.b)
      const b=x*q.v-y*q.u
      if(a*a+b*b<limit*limit)return true
    }
    return false
  }
  pool.sort((a,b)=>b.value-a.value)
  for(const p of pool){
    const k=p.a/p.b
    if(p.b<lo || p.value<.635)continue
    if(p.b<.5*medianWidth && p.value<.935)continue
    if(p.b>2.36*medianWidth && medianWidth&&p.value<.99)continue
    if(!p.pair && p.sat<35 && Math.max(...p.rgb)<100&&k>2.15)continue
    if(p.join<.38 && p.value<.84 && !p.pale)continue
    if(mostlyLong && p.sat<120 && !p.pair && p.value<.95 && !p.pale && p.b>lo*1.8)continue
    if(mostlyLong && p.pale && k>1.7 && p.value<1.04 && p.sat<20)continue
    if(mostlyLong && p.pale && p.value<.94 && p.b<.78*medianWidth)continue
    if(mostlyLong && p.b>2.28*medianWidth && p.value<1.055)continue
    const strong=p.value>.895
    if(!strong){
      if(k>2.28&&(p.pair||p.sat>125||p.pale)){
        if(p.value<.72||p.sides<.24)continue
      }else if(p.pale&&p.neck<20){
        if(p.b<lo*1.52||p.value<.665)continue
      }else if(p.value<.825 || p.sat<60 && p.neck>30)continue
    }
    if(results.some(q=>overlaps(p,q)))continue
    results.push(p)
  }

  const capsules=results.filter(p=>p.a>2.18*p.b && (p.pair||p.sat>65||p.pale))
  if(results.length<2 || !capsules.length)return null
  const colours=new Set(results.map(p=>tint(p.rgb)))
  if(colours.size<2&&!capsules.some(p=>p.pair))return null
  if(!capsules.some(p=>p.value>=.80) && !results.some(p=>p.value>1.03))return null
  return results.map(p=>{
    const k=p.a/p.b
    const end=a=>tint(a)==='黑' && Math.max(...a)>30?'灰':tint(a)
    const A=end(p.one),B=end(p.two)
    const two=p.pair
    const col=tint(p.rgb)
    const cap=two || k>2.26 && (col==='紅'||col==='粉'&&p.sat>74) || k>3.04||k>2.68&&col==='白'&&p.sat>15
    const label=cap&&two?[A,B].sort().join('／')+'膠囊':col+'色'+(cap?'膠囊':k>1.73?'長錠':'圓錠')
    return {x:p.x/scale,y:p.y/scale,r:p.b/scale,label,mixed:true,
      uncertain:p.value<.98 || p.neck>40 || k>1.6 || Math.max(width,height)<=480}
  })
}
if(typeof module==='object')module.exports=mixedPills
