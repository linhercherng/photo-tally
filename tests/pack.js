// Synthetic foil, translucent pockets, punched openings and highlights.
// Slot occupancy is independent of the pack's position and orientation.
const dark=[20,19,23], red=[191,39,29], white=[241,242,237]
function pack(rows,{angle=0,pitch=102,foil=true,light=1,table}={}) {
  const width=640, height=520
  const data=new Uint8ClampedArray(width*height*4)
  const u=Math.cos(angle), v=Math.sin(angle)
  const slots=rows.flatMap((row,j)=>row.map((item,i)=>{
    const a=(i-(row.length-1)/2)*pitch,b=(j-(rows.length-1)/2)*pitch*1.3
    return {x:width/2+u*a-v*b,y:height/2+v*a+u*b,item,tilt:angle+.83*(i-j)}
  }))
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const a=(x-width/2)*u+(y-height/2)*v,b=(y-height/2)*u-(x-width/2)*v
    const metal= Math.abs(a)<pitch*(rows[0].length/2+.24) && Math.abs(b)<pitch*(rows.length*.65+.15)
    const grain=foil?40*Math.sin(a*.92)*Math.cos(b*1.1):0
    const luma=156+grain+.06*a
    const rgb=metal?[luma,luma+2,luma+4]:table||[148,89,39]
    data.set([...rgb,255],4*(y*width+x))
  }
  for(const {x:cx,y:cy,item,tilt} of slots) {
    const cs=Math.cos(tilt),sn=Math.sin(tilt)
    for(let y=Math.round(cy-pitch*.6);y<=cy+pitch*.6;y++) for(let x=Math.round(cx-pitch*.6);x<=cx+pitch*.6;x++) {
      const a=(x-cx)/pitch, b=(y-cy)/pitch
      const r=Math.hypot((a*u+b*v)/.39,(b*u-a*v)/.53)
      if(r>1) continue
      const t=a*cs+b*sn,s=b*cs-a*sn
      let rgb=r>.94?[214,211,216]:[108,111,114]
      if(!item && r<.78) rgb=table||[115,68,31]
      if(item && (t/.19)**2+(s/.31)**2<1) rgb=item
      if((t+.07)**2+2*(s+.12)**2<.004 || (r>.8 && r<.86 && b<0)) rgb=[252,252,249]
      data.set(rgb,(y*width+x)*4)
    }
  }
  // Short strokes on the edge of the foil.
  for(let i=0;i<5;i++)for(let j=0;j<16;j++)for(let k=-2;k<=2;k++) {
    const a=pitch*(rows[0].length/2+.04)+k+Math.sin(j/3)*3,b=i*23-64+j
    data.set([24,24,25],4*(Math.round(height/2+v*a+u*b)*width+Math.round(width/2+u*a-v*b)))
  }
  if(light!==1) for(let i=0;i<data.length;i++) if(i%4!==3) data[i]*=light
  return {image:{width,height,data},filled:slots.filter(p=>p.item)}
}
module.exports={pack,dark,red,white}
