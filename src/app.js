'use strict'

const $=id=>document.getElementById(id)
const icons={
  shield:'M12 3 4 6v6c0 5 5 8 8 10 3-2 8-5 8-10V6Z M8.5 12l2.5 2.5 4.5-5',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M9 9a3 3 0 1 1 4 2.8Q12 12 12 14 M12 17h.01',
  camera:'M4 6h3l2-3h6l2 3h3q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V8q0-2 2-2Z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  photo:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2Z M3 17l5-5 5 5 3-3 5 5M17 8a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 1 1 3.2 0',
  eye:'M2 12Q12 -4 22 12 12 28 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  trash:'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7m4-7v7',
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',close:'M6 6l12 12M18 6 6 18',
  fit:'M8 4H4v4m12-4h4v4m0 8v4h-4M4 16v4h4',
  undo:'M9 5 3 11l6 6 M3 11h12q6 0 6 8',
  pointer:'M4 3l6 18 3-8 8-3Z',
  add:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M8 12h8m-4-4v8',
  erase:'M7 20l-4-4q-1-1 0-2L14 3q1-1 2 0l5 5q1 1 0 2L11 20H7ZM8 9l7 7m-5 4h11',
  download:'M12 3v13M7 11l5 5 5-5M4 15v5h16v-5',
  table:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2Z M3 9h18 M3 15h18 M10 9v12',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 11v6m0-10h.01',
  pencil:'M15 5l4 4M4 16 16 4q1-1 2 0l2 2q1 1 0 2L8 20l-5 1Z'
}
function icon(name){
  const i=document.createElement('i')
  i.setAttribute('aria-hidden','true')
  i.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[name]+'"/></svg>'
  return i
}
for(const i of document.querySelectorAll('[data-icon]')) i.replaceWith(icon(i.dataset.icon))
function make(tag,css,text){
  const el=document.createElement(tag)
  if(css) el.className=css
  if(text!==undefined) el.textContent=text
  return el
}
function button(title,style,action){
  const el=make('button',style)
  el.title=title
  el.setAttribute('aria-label',title)
  el.onclick=action
  return el
}
function pressed(el,state){el.setAttribute('aria-pressed',String(state))}
let timer
function notify(message) {
  $('notice').textContent=message
  $('notice').hidden=false
  clearTimeout(timer)
  timer=setTimeout(()=>$('notice').hidden=true,5000)
}

const mobile=matchMedia('(max-width:830px), (pointer:coarse)')
let photos=[], current, tool='inspect', original=false, batch=false, zoom=1, editing, shot=0
const labels=()=>[...Tally.summarize(photos).keys()]
const penModes=['inspect','add','erase']

function renderSummary() {
  const scope=batch ? photos : current ? [current] : []
  const counts=Tally.summarize(scope)
  const total=scope.reduce((n,p)=>n+p.marks.length,0)
  const names=labels()
  pressed($('single'),!batch)
  pressed($('batch'),batch)
  $('batch').textContent=photos.length>1?'全部 '+photos.length+' 張':'全部'
  $('total').textContent=total
  $('kinds').textContent=counts.size+' 個類別'
  $('bar').replaceChildren()
  $('groups').replaceChildren()
  $('labels').replaceChildren(...names.map(label=>new Option(label,label)))
  if(!counts.size) $('groups').append(make('p','',current?'沒有找到物件，可使用補標手動加入。':'加入照片後會顯示分類數量。'))
  for(const [name,n] of counts) {
    const colour=Photos.paint(name,names)
    const part=make('span')
    part.style.background=colour
    part.style.flex=String(n)
    $('bar').append(part)
    const row=make('div','group')
    const dot=make('span','swatch')
    dot.style.background=colour
    row.append(dot,make('span','name',name),make('b','',n))
    if(!batch){
      const rename=button('重新命名「'+name+'」','quiet',()=>openEditor({type:'rename',from:name},name))
      rename.append(icon('pencil'))
      row.append(rename)
    }
    $('groups').append(row)
  }
  const priority=scope.reduce((n,p)=>n+p.marks.filter(m=>m.uncertain).length,0)
  $('review').hidden=!priority
  $('review').textContent=priority+' 個標記建議優先核對'
}

function renderStrip() {
  const strip=$('strip')
  const offset=strip.scrollLeft
  strip.replaceChildren()
  if(!photos.length) return
  for(const p of photos){
    const el=button(p.name+'，'+p.marks.length+' 顆','thumb',()=>select(p))
    const img=make('img')
    img.alt=''
    img.src=p.thumb
    img.loading='lazy'
    el.append(img,make('span','',p.marks.length))
    pressed(el,p===current)
    strip.append(el)
  }
  const more=button('加入更多照片','',()=>$('files').click())
  more.id='more'
  more.append(icon('plus'))
  strip.append(more)
  strip.scrollLeft=offset
}

function positionImage(){
  if(!current) return
  const {width,height}=current
  const box=$('frame')
  const ratio=Math.min(box.clientWidth/width,box.clientHeight/height)*zoom
  $('picture').style.width=Math.floor(width*ratio)+'px'
  $('picture').style.height=Math.floor(height*ratio)+'px'
  $('scale').textContent=Math.round(zoom*100)+'%'
  $('zoomOut').disabled=zoom<=1
  $('zoomIn').disabled=zoom>=5
  for(const [index,el] of [...$('markers').children].entries()){
    const m=current.marks[index]
    const d=Math.max(13,Math.min(58,m.r*ratio*1.22))
    el.style.width=el.style.height=d+'px'
    el.style.fontSize=Math.max(9,d*(index>=99?.39:.5))+'px'
  }
}
new ResizeObserver(positionImage).observe($('frame'))
function magnify(value) {
  const box=$('frame')
  const x=(box.scrollLeft+box.clientWidth/2)/box.scrollWidth
  const y=(box.scrollTop+box.clientHeight/2)/box.scrollHeight
  zoom=Math.max(1,Math.min(5,value))
  positionImage()
  box.scrollLeft=x*box.scrollWidth-box.clientWidth/2
  box.scrollTop=y*box.scrollHeight-box.clientHeight/2
}

function renderMarks() {
  const names=labels()
  $('markers').replaceChildren()
  if(!current) return
  current.marks.forEach((mark,index)=>{
    const name=(index+1)+' 號，'+mark.label+(mark.uncertain?'，建議核對':'')
    const el=button(name,'mark'+(mark.uncertain?' check':''),e=>{
      e.stopPropagation()
      if(tool==='erase') change({type:'remove',index})
      else openEditor({type:'change',index},mark.label)
    })
    el.style.left=mark.x/current.width*100+'%'
    el.style.top=mark.y/current.height*100+'%'
    el.style.setProperty('--swatch',Photos.paint(mark.label,names))
    el.textContent=index+1
    $('markers').append(el)
  })
  positionImage()
}

function renderTools() {
  for(const id of penModes) pressed($(id),tool===id)
  pressed($('original'),original)
  $('original').setAttribute('aria-label',original?'顯示編號':'看原圖')
  $('original').querySelector('span').textContent=original?'顯示編號':'看原圖'
  $('markers').hidden=original
  $('markers').className=tool==='erase'?'erasing':tool==='add'?'adding':''
  $('addOptions').hidden=tool!=='add'
  $('undo').disabled=!current?.history.length
  $('tip').textContent=batch?'全部統計依類別名稱合計，跨照片不排除重複。':
    tool==='add'?'輸入或選擇類別，再點照片中漏掉的物件。':
    tool==='erase'?'點選誤判的編號即可刪除，其他編號會依序更新。':
    '點選照片中的編號，可修改類別或刪除標記。'
  $('hint').textContent=current?.demo?(mobile.matches?'拍照或從相簿選取':'拖放或貼上照片，開始點算'):!current?'可拖放或貼上照片':
    current.report?'已標記過，建議用原照核對':original?'目前顯示原圖':zoom>1?'捲動查看照片細節':
    Math.max(current.width,current.height)<=480?'縮圖較小，請用原照核對':
    current.marks.some(p=>p.mixed)?'請核對反光、相接和遮擋處':current.width+' × '+current.height+' px'
  for(const id of [...penModes,'fit','original','exportImage','exportCsv','batch','single']) $(id).disabled=!current
  if(!current) $('zoomIn').disabled=$('zoomOut').disabled=true
}
function setTool(mode) {
  tool=mode
  batch=original=false
  if(mode==='add' && !$('newLabel').value.trim()) {
    $('newLabel').value=Tally.summarize([current]).keys().next().value || '未分類'
  }
  renderSummary()
  renderTools()
}
function refresh(){
  renderSummary()
  renderStrip()
  renderMarks()
  renderTools()
}
function select(photo) {
  current=photo
  document.body.classList.toggle('waiting',!current)
  batch=original=false
  tool='inspect'
  zoom=1
  $('newLabel').value=''
  $('empty').hidden=!!current
  $('picture').hidden=!current
  $('removePhoto').hidden=!current
  $('example').hidden=!current?.demo
  $('filename').textContent=current?.name || '照片預覽'
  $('filename').title=current?.name || ''
  if(current) {
    $('preview').style.objectFit=current.report?'cover':'fill'
    $('preview').style.objectPosition='left top'
    $('preview').src=current.url
  }
  else $('preview').removeAttribute('src')
  refresh()
  $('frame').scrollTo(0,0)
  const strip=$('strip')
  const active=strip.querySelector('[aria-pressed=true]')
  if(active) {
    const delta=active.getBoundingClientRect().left-strip.getBoundingClientRect().left
    if(delta<0 || delta+active.offsetWidth>strip.clientWidth) strip.scrollLeft+=delta
  }
}
function change(action) {
  batch=original=false
  if(action) Tally.edit(current,action)
  else Tally.undo(current)
  refresh()
}
function openEditor(action,label) {
  editing=action
  const group=action.type==='rename'
  $('deleteMark').hidden=group
  $('editTitle').textContent=group?'重新命名類別':'修改第 '+(action.index+1)+' 號標記'
  $('editTip').textContent=group?'套用到本張照片的同類標記。使用現有名稱可合併兩類。':'可輸入新類別或選擇現有類別，儲存後視為已核對。'
  $('labelText').value=label
  $('editor').showModal()
  $('labelText').select()
}
$('labelForm').onsubmit=e=>{
  e.preventDefault()
  const label=$('labelText').value.trim()
  if(!label) return $('labelText').focus()
  $('editor').close()
  change({...editing,label})
  if(editing.from===$('newLabel').value) $('newLabel').value=label
}
$('deleteMark').onclick=()=>{
  $('editor').close()
  change({type:'remove',index:editing.index})
}
$('markers').onclick=e=>{
  if(tool!=='add' || !current) return
  const label=$('newLabel').value.trim()
  if(!label) return $('newLabel').focus()
  const box=$('picture').getBoundingClientRect()
  change({type:'add',label,x:(e.clientX-box.left)*current.width/box.width,
    y:(e.clientY-box.top)*current.height/box.height})
}

let queue=Promise.resolve(), pending=0
function setBusy(state) {
  $('busy').hidden=!state
  for (const panel of document.querySelectorAll('aside,.toolbar,.footbar,#frame,#empty,#strip')) {
    panel.inert=state
  }
}
function load(files,captured=false){
  pending++
  setBusy(true)
  queue=queue.then(async()=>{
    const loaded=[], failed=[]
    for(const [i,file] of files.entries()){
      $('busy').querySelector('span').textContent='正在點算 '+(i+1)+' / '+files.length
      try {
        const photo=await Photos.read(file)
        // Camera apps frequently reuse "image.jpg" for consecutive shots.
        if(captured) photo.name='拍照 '+String(++shot).padStart(2,'0')
        loaded.push(photo)
      }
      catch { failed.push(file?.name || '範例') }
    }
    if(loaded.length) {
      if(photos[0]?.demo){
        URL.revokeObjectURL(photos[0].url)
        photos=[]
      }
      photos.push(...loaded)
      select(loaded[0])
      if(mobile.matches) window.scrollTo(0,0)
    } else if(!current) select()
    if(failed.length) notify(captured?'無法讀取相機照片，請重拍或從相簿選取 JPG。':'無法讀取 '+failed.length+' 張照片。請使用清晰的 JPG、PNG 或 WebP。')
  }).catch(()=>notify('無法完成分析，請重新加入照片。')).finally(()=>{
    if(--pending===0) setBusy(false)
  })
}
for(const id of ['camera','files']) {
  $(id).onchange=e=>{
    const files=[...e.target.files]
    e.target.value=''
    if(files.length) load(files,id==='camera')
  }
}
for(const id of ['takePhoto','startCamera']) $(id).onclick=()=>$('camera').click()
for(const id of ['open','choose']) $(id).onclick=()=>$('files').click()
$('removePhoto').onclick=()=>{
  if(!current) return
  if(current.history.length && !confirm('移除這張照片及其校正紀錄？')) return
  const i=photos.indexOf(current)
  URL.revokeObjectURL(current.url)
  photos.splice(i,1)
  select(photos[i] || photos.at(-1))
}
$('loadExample').onclick=()=>load([null])
$('help').onclick=()=>$('guide').showModal()
for(const btn of document.querySelectorAll('.close')) btn.onclick=()=>btn.closest('dialog').close()
for(const mode of penModes) $(mode).onclick=()=>setTool(mode)
$('undo').onclick=()=>change()
$('single').onclick=()=>{batch=false;renderSummary();renderTools()}
$('batch').onclick=()=>{tool='inspect';batch=true;renderSummary();renderTools()}
$('zoomIn').onclick=()=>{magnify(zoom*1.5);renderTools()}
$('zoomOut').onclick=()=>{magnify(zoom/1.5);renderTools()}
$('fit').onclick=()=>{magnify(1);renderTools()}
$('original').onclick=()=>{original=!original;tool='inspect';renderTools()}
$('exportCsv').onclick=()=>Photos.download(new Blob([Tally.csv(photos)],{type:'text/csv;charset=utf-8'}),'逐粒點算-分類統計.csv')
$('exportImage').onclick=async()=>{
  const photo=current
  try {
    const result=await Photos.annotated(photo,labels())
    Photos.download(result,photo.name.replace(/\.[^.]+$/,'')+'-標記.png')
  } catch {notify('無法匯出標記圖，請使用較小的照片再試。')}
}
document.addEventListener('keydown',e=>{
  if(pending || e.target.matches('input') || document.querySelector('dialog[open]')) return
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&current){
    e.preventDefault()
    change()
  }
  if(e.key==='Escape'&&current) setTool('inspect')
})
document.addEventListener('dragover',e=>{
  e.preventDefault()
  if(e.dataTransfer.types.includes('Files')) $('drop').hidden=false
})
document.addEventListener('dragleave',e=>{if(!e.relatedTarget) $('drop').hidden=true})
document.addEventListener('drop',e=>{
  e.preventDefault()
  $('drop').hidden=true
  if(!document.querySelector('dialog[open]') && e.dataTransfer.files.length) load([...e.dataTransfer.files])
})
document.addEventListener('paste',e=>{
  if(e.target.matches('input') || document.querySelector('dialog[open]')) return
  if(e.clipboardData.files.length) load([...e.clipboardData.files])
})
select()
if(!mobile.matches) load([null])
