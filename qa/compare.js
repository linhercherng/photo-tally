// Coordinates and matching radii are fractions of the long edge.
// Maximize one-to-one matches so a second mark can't hide a missed pill.
function compare(expected,photo) {
  const span=Math.max(photo.width,photo.height)
  const marks=photo.marks.map(m=>({...m,x:m.x/span,y:m.y/span}))
  const candidates=expected.map(([x,y,r])=>marks.map((m,j)=>({j,d:Math.hypot(x-m.x,y-m.y)/r}))
    .filter(m=>m.d<=1).sort((a,b)=>a.d-b.d))
  const owner=new Map()
  function claim(i,seen){
    for(const {j} of candidates[i]){
      if(seen.has(j))continue
      seen.add(j)
      if(!owner.has(j)||claim(owner.get(j),seen)){
        owner.set(j,i)
        return true
      }
    }
    return false
  }
  for(let i=0;i<expected.length;i++)claim(i,new Set())
  const colors=s=>[...new Set(s.replace(/米白/g,'米').replace(/[^紅粉橙黃青藍綠白黑紫灰棕米]/g,''))].sort().join('')
  let duplicates=0,wrongKind=0,graded=0,wrongColor=0
  for(const [j,mark] of marks.entries()){
    if(!owner.has(j)){
      if(candidates.some(list=>list.some(m=>m.j===j)))duplicates++
      continue
    }
    const [,,,kind,color]=expected[owner.get(j)]
    if(kind!=='S'){
      graded++
      if(!mark.label.endsWith(kind==='C'?'膠囊':'錠'))wrongKind++
    }
    if(colors(mark.label)!==colors(color))wrongColor++
  }
  return {expected:expected.length,found:marks.length,matched:owner.size,missed:expected.length-owner.size,
    duplicates,other:marks.length-owner.size-duplicates,graded,wrongKind,wrongColor}
}
module.exports={compare}
