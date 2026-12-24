const {scene}=require('./scene')

// A small polygon swept by a disc gives a convex tablet with rounded
// corners. Add a recessed score, a rim shadow, and deterministic texture.
function tablet(img,x,y,vertices,r,angle,rgb) {
  const c=Math.cos(angle),s=Math.sin(angle)
  function distance(u,v) {
    let inside=true,nearest=Infinity
    for(const [i,[a,b]] of vertices.entries()){
      const [p,q]=vertices[(i+1)%vertices.length]
      const dx=p-a,dy=q-b
      if(dx*(v-b)<dy*(u-a))inside=false
      const f=Math.max(0,Math.min(1,((u-a)*dx+(v-b)*dy)/(dx*dx+dy*dy)))
      nearest=Math.min(nearest,Math.hypot(u-a-f*dx,v-b-f*dy))
    }
    return inside ? 0 : nearest
  }
  for(let i=-58;i<=58;i++)for(let j=-58;j<=58;j++){
    const u=c*i+s*j,v=c*j-s*i
    const d=distance(u,v)
    if(d>r+4)continue
    const k=4*((y+j)*img.width+x+i)
    const shade=d<=r ? (Math.abs(v)<1.5 ? -28 : (i*37+j*41)%5) : -4*(r+4-d)
    const base=d<=r ? rgb : img.data.slice(k,k+3)
    for(let a=0;a<3;a++)img.data[k+a]=base[a]+shade
  }
}

function mixedTablets(){
  const img=scene([[80,185,24,[94,186,230]],[160,180,31,[210,202,148]],
    [275,181,15,[132,110,214],[240,240,239],.3],
    [389,180,20,[205,149,8],[121,20,31],-.4]])
  tablet(img,80,85,[[-16,-16],[16,-16],[16,16],[-16,16]],12,.35,[237,170,181])
  tablet(img,165,82,[[-16,-16],[16,-16],[29,16],[-29,16]],10,-.73,[234,157,171])
  for(const [x,n,r,rgb] of [[247,5,7,[234,231,120]],[334,6,9,[208,145,114]],[409,3,12,[166,39,55]]]){
    const verts=Array.from({length:n},(_,i)=>[24*Math.cos(i*2*Math.PI/n),24*Math.sin(i*2*Math.PI/n)])
    tablet(img,x,85,verts,r,.58,rgb)
  }
  const truth=[[80,85,'粉色正方形錠'],[165,82,'粉色梯形錠'],[247,85,'黃色五邊形錠'],
    [334,85,'橙色六邊形錠'],[409,85,'紅色三角形錠'],[80,185,'藍色圓錠'],
    [160,180,'黃色圓錠'],[275,181,'白／紫膠囊'],[389,180,'紅／黃膠囊']]
  return {img,truth}
}
module.exports={mixedTablets,tablet}
