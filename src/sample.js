// A self-contained demonstration. Its pixels go through exactly the same
// detector as an imported photo, without embedding anyone's photos.
function samplePhoto() {
  const image=document.createElement('canvas')
  image.width=1080
  image.height=810
  const c=image.getContext('2d')
  function fill(path,style,shadow=false) {
    c.save()
    c.fillStyle=style
    if(shadow) {
      c.shadowColor='#272b2470'
      c.shadowOffsetY=7
      c.shadowOffsetX=3
      c.shadowBlur=10
    }
    c.fill(path)
    c.restore()
  }
  function disc(x,y,r) {
    const p=new Path2D()
    p.arc(x,y,r,0,Math.PI*2)
    return p
  }
  function gradient(x,y,u,v,colours) {
    const g=c.createLinearGradient(x,y,u,v)
    colours.forEach((s,i)=>g.addColorStop(i/(colours.length-1),s))
    return g
  }

  fill(disc(540,405,820),gradient(0,0,1080,810,['#74a69e','#3c776e']))
  c.strokeStyle='#d5f5e337'
  c.lineWidth=1.1
  for(let i=0;i<1080;i+=54) {
    c.beginPath()
    c.moveTo(0,i+26);c.lineTo(1080,i+26)
    c.moveTo(i+26,0);c.lineTo(i+26,810)
    c.stroke()
  }
  fill(disc(544,409,390),'#c2c8bf',true)
  fill(disc(540,405,390),gradient(160,80,920,740,['#fffef9','#e7e7df']))
  const well=c.createRadialGradient(548,417,305,540,405,373)
  well.addColorStop(0,'#efeee7')
  well.addColorStop(.78,'#eae8e1')
  well.addColorStop(.94,'#dadbd3')
  well.addColorStop(1,'#c7cac4')
  fill(disc(540,405,374),well)
  for(const [x,y,angle] of [[469,172,-.35],[675,205,.88],[341,321,-1.03],
      [518,395,.85],[728,441,-.62],[373,552,.58],[596,631,-.23]]) {
    c.save()
    c.translate(x,y)
    c.rotate(angle)
    const body=new Path2D()
    body.roundRect(-81,-28,162,56,28)
    fill(body,'#125d50',true)
    c.clip(body)
    const green=gradient(0,-28,0,28,['#79bf61','#bded85','#a8db70','#96cd5f','#79aa4c'])
    const teal=gradient(0,-28,0,28,['#105c4e','#3c9982','#117361','#076450','#004339'])
    c.fillStyle=green
    c.fillRect(0,-28,82,56)
    c.fillStyle=teal
    c.fillRect(-82,-28,85,56)
    c.fillStyle='#072d333c'
    c.fillRect(2,-28,2,56)
    c.fillStyle='#ffffff52'
    const gloss=new Path2D()
    gloss.roundRect(-65,-18,112,4,2)
    c.fill(gloss)
    c.restore()
  }
  function tablet(x,y,r,tint,rotation) {
    fill(disc(x,y+4,r),tint[2],true)
    fill(disc(x,y,r),gradient(x-r,y-r,x+r,y+r,tint))
    c.save()
    c.translate(x,y);c.rotate(rotation)
    c.lineCap='round'
    c.lineWidth=2.3
    c.strokeStyle='#40556840'
    c.beginPath();c.moveTo(3-r,0);c.lineTo(r-3,0);c.stroke()
    c.strokeStyle='#ffffffab'
    c.beginPath();c.moveTo(3-r,2);c.lineTo(r-3,2);c.stroke()
    c.restore()
  }
  for (const [x,y] of [[577,225],[439,275],[296,438],[589,522],[760,319],[476,645]])
    tablet(x,y,38,['#d3f4ff','#a5d5ee','#89bedf'],x/38)
  for (const [x,y] of [[472,512],[393,414],[659,341],[730,558],[561,314]])
    tablet(x,y,35,['#ffdbac','#ffba78','#ee9e55'],y/40)
  return image
}
