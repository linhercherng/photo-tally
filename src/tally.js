const Tally = (() => {
  function markerSize(photo) {
    const sizes = photo.marks.map(m=>m.r).sort((a,b)=>a-b)
    return sizes[Math.floor(sizes.length/2)] || Math.min(photo.width,photo.height)/32
  }

  function edit(photo, action) {
    const { type, x, y, index, from } = action
    const label = action.label?.trim().slice(0,32)
    if (type!=='remove' && !label) return
    const marks = photo.marks.slice()
    if (type==='add') {
      if (!(x>=0 && x<=photo.width && y>=0 && y<=photo.height)) return
      marks.push({x,y,r:markerSize(photo),label,uncertain:false})
    } else if (type==='rename') {
      if (from===label || !marks.some(m=>m.label===from)) return
      marks.forEach((m,i) => {
        if (m.label===from) marks[i]={...m,label}
      })
    } else if (type==='change' && marks[index]) {
      marks[index]={...marks[index],label,uncertain:false}
    } else if (type==='remove' && marks[index]) {
      marks.splice(index,1)
    } else return
    if (photo.history.length>=100) photo.history.shift()
    photo.history.push(photo.marks)
    photo.marks=marks
  }

  function undo(photo) {
    if (photo.history.length) photo.marks=photo.history.pop()
  }

  function summarize(photos) {
    const counts=new Map()
    for (const photo of photos) {
      for (const {label} of photo.marks) counts.set(label,(counts.get(label)||0)+1)
    }
    return new Map([...counts].sort((a,b)=>b[1]-a[1]))
  }

  function csv(photos) {
    const all=summarize(photos)
    const labels=[...all.keys()]
    function quote(s) {
      // File names and user-entered labels must be text in spreadsheets.
      const safe=/^\s*[=+@\-\t\r]/.test(s) ? "'"+s : s
      return '"'+safe.replaceAll('"','""')+'"'
    }
    function row(name,counts) {
      const values=labels.map(label=>counts.get(label)||0)
      return [quote(name),...values,values.reduce((a,b)=>a+b,0)].join(',')
    }
    return '\uFEFF'+[
      ['照片',...labels,'合計'].map(quote).join(','),
      ...photos.map(photo=>row(photo.name,summarize([photo]))),
      row('全部合計',all)
    ].join('\r\n')
  }
  return {edit,undo,summarize,csv,markerSize}
})()
if(typeof module==='object') module.exports=Tally
