(() => {
'use strict';

const repo='JadanPoll/Trace.Trace';
const NS='http://www.w3.org/2000/svg';
const GRID=20;
const $=selector=>document.querySelector(selector);
const ui={
  picker:$('#art'),svg:$('#drawing'),image:$('#reference'),grid:$('#grid'),
  ghost:$('#ghost'),lines:$('#lines'),current:$('#current'),empty:$('#empty'),
  status:$('#status'),mode:$('#mode'),color:$('#color'),size:$('#strokeSize'),
  sizeControl:$('#sizeControl'),sizeValue:$('#sizeValue'),fps:$('#fps'),fpsValue:$('#fpsValue'),
  guide:$('#guide'),onion:$('#onion'),play:$('#play'),frameCount:$('#frameCount')
};
const state={
  frames:[{strokes:[]}],frameIndex:0,selectedUrl:'',mode:'line',
  activeStroke:null,view:{x:0,y:0,width:1000,height:700},
  pointers:new Map(),gesture:null,suppressDraw:false,
  guideVisible:true,onion:false,playing:false,playTimer:0,statusTimer:0
};

const currentFrame=()=>state.frames[state.frameIndex];
const currentStrokes=()=>currentFrame().strokes;
function say(message,duration=3600){
  clearTimeout(state.statusTimer);
  ui.status.textContent=message;
  if(message)state.statusTimer=setTimeout(()=>{
    if(ui.status.textContent===message)ui.status.textContent='';
  },duration);
}
function stopPlayback(){
  state.playing=false;
  clearInterval(state.playTimer);
  ui.play.textContent='▶ Play';
  ui.play.setAttribute('aria-pressed','false');
}

function setGuide(visible){
  state.guideVisible=visible;
  ui.image.setAttribute('opacity',visible?String(+$('#opacity').value/100):'0');
  ui.guide.textContent=visible?'Guide on':'Guide off';
  ui.guide.setAttribute('aria-pressed',String(visible));
}
function setView(view){
  state.view=view;
  ui.svg.setAttribute('viewBox',[view.x,view.y,view.width,view.height].join(' '));
}
function makeStrokePath(points){
  const first=points[0];
  let d='M '+first.x.toFixed(1)+' '+first.y.toFixed(1);
  for(let i=1;i<points.length-1;i++){
    const point=points[i],next=points[i+1];
    const x=(point.x+next.x)/2,y=(point.y+next.y)/2;
    d+=' Q '+point.x.toFixed(1)+' '+point.y.toFixed(1)+' '+x.toFixed(1)+' '+y.toFixed(1);
  }
  const last=points[points.length-1];
  return d+' Q '+last.x.toFixed(1)+' '+last.y.toFixed(1)+' '+last.x.toFixed(1)+' '+last.y.toFixed(1);
}
function makePixelPath(cells){
  return [...cells].map(cell=>{
    const [x,y]=cell.split(',').map(Number);
    return 'M'+x+' '+y+'h'+GRID+'v'+GRID+'h-'+GRID+'Z';
  }).join('');
}
function applyStroke(path,stroke){
  path.setAttribute('d',stroke.d);
  path.setAttribute('stroke','none');
  if(stroke.kind==='pixel'){
    path.setAttribute('fill',stroke.color);
    path.setAttribute('shape-rendering','crispEdges');
    return;
  }
  path.setAttribute('fill','none');
  path.setAttribute('stroke',stroke.color);
  path.setAttribute('stroke-width',stroke.width);
  path.setAttribute('stroke-linecap','round');
  path.setAttribute('stroke-linejoin','round');
}
function renderPaths(group,strokes){
  group.replaceChildren(...strokes.map(stroke=>{
    const path=document.createElementNS(NS,'path');
    applyStroke(path,stroke);
    return path;
  }));
}
function render(){
  renderPaths(ui.lines,currentStrokes());
  const previous=state.frames[state.frameIndex-1];
  renderPaths(ui.ghost,state.onion&&previous?previous.strokes:[]);
  ui.ghost.setAttribute('display',state.onion&&state.frameIndex?'':'none');
  ui.frameCount.textContent='Frame '+(state.frameIndex+1)+' / '+state.frames.length;
  $('#animationControls').hidden=state.frames.length<2;
  $('#undo').disabled=!currentStrokes().length;
  $('#prev').disabled=state.frameIndex===0;
  $('#next').disabled=state.frameIndex===state.frames.length-1;
}
function showFrame(index){
  stopPlayback();
  state.frameIndex=Math.max(0,Math.min(state.frames.length-1,index));
  render();
}
function choosePicture(url,name){
  stopPlayback();
  state.selectedUrl=url;
  state.frames=[{strokes:[]}];
  state.frameIndex=0;
  state.activeStroke=null;
  setView({x:0,y:0,width:1000,height:700});
  ui.image.setAttribute('href',url);
  ui.empty.hidden=true;
  setGuide(true);
  render();
  say(name+' · one finger to draw, pinch to zoom');
}
async function listPictures(){
  try{
    const response=await fetch('https://api.github.com/repos/'+repo+'/contents');
    if(!response.ok)throw Error();
    const files=await response.json();
    const pictures=files.filter(file=>file.type==='file'&&/\.(svg|png|jpe?g|webp)$/i.test(file.name));
    ui.picker.replaceChildren(new Option('Choose a picture…',''));
    pictures.sort((a,b)=>(/\.svg$/i.test(b.name)-/\.svg$/i.test(a.name))||a.name.localeCompare(b.name));
    for(const file of pictures)ui.picker.add(new Option(file.name,file.download_url));
    say(pictures.length?pictures.length+' pictures ready':'Add an SVG or image to the repository root.');
  }catch{
    ui.picker.replaceChildren(new Option('Picture list unavailable',''));
    say('Could not reach GitHub. Open this page with internet access.');
  }
}

function svgPoint(event){
  const point=ui.svg.createSVGPoint();
  point.x=event.clientX;point.y=event.clientY;
  return point.matrixTransform(ui.svg.getScreenCTM().inverse());
}
function addPixel(stroke,point){
  const x=Math.floor(point.x/GRID)*GRID,y=Math.floor(point.y/GRID)*GRID,key=x+','+y;
  if(stroke.cells.has(key))return;
  stroke.cells.add(key);
  stroke.d=makePixelPath(stroke.cells);
}
function beginGesture(){
  const [a,b]=[...state.pointers.values()];
  const rect=ui.svg.getBoundingClientRect();
  const center={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  state.gesture={view:{...state.view},rect,center,distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
  state.activeStroke=null;
  ui.current.setAttribute('display','none');
  state.suppressDraw=true;
}
function pointerDown(event){
  if(!state.selectedUrl||(event.pointerType==='mouse'&&event.button!==0))return;
  stopPlayback();
  event.preventDefault();
  ui.svg.setPointerCapture(event.pointerId);
  state.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  if(state.pointers.size>=2){if(state.pointers.size===2)beginGesture();return}
  if(state.suppressDraw)return;
  const point=svgPoint(event),color=ui.color.value;
  state.activeStroke=state.mode==='pixel'
    ?{kind:'pixel',cells:new Set(),d:'',color}
    :{kind:'line',points:[point],d:'',color,width:+ui.size.value};
  if(state.mode==='pixel')addPixel(state.activeStroke,point);
  else state.activeStroke.d=makeStrokePath(state.activeStroke.points);
  ui.current.setAttribute('display','');
  applyStroke(ui.current,state.activeStroke);
}
function pointerMove(event){
  if(state.pointers.has(event.pointerId)){
    state.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  }
  if(state.gesture&&state.pointers.size>=2){
    const [a,b]=[...state.pointers.values()];
    const center={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
    const distance=Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
    const rect=state.gesture.rect,factor=distance/state.gesture.distance;
    const width=Math.max(160,Math.min(1000,state.gesture.view.width/factor)),height=width*.7;
    const anchorX=state.gesture.view.x+(state.gesture.center.x-rect.left)/rect.width*state.gesture.view.width;
    const anchorY=state.gesture.view.y+(state.gesture.center.y-rect.top)/rect.height*state.gesture.view.height;
    setView({
      x:anchorX-(center.x-rect.left)/rect.width*width,
      y:anchorY-(center.y-rect.top)/rect.height*height,
      width,height
    });
    return;
  }
  const stroke=state.activeStroke;
  if(!stroke)return;
  if(stroke.kind==='pixel'){
    addPixel(stroke,svgPoint(event));
    ui.current.setAttribute('d',stroke.d);
    return;
  }
  const samples=event.getCoalescedEvents?.();
  for(const sample of (samples?.length?samples:[event])){
    const point=svgPoint(sample),last=stroke.points[stroke.points.length-1];
    if(Math.hypot(point.x-last.x,point.y-last.y)>.35)stroke.points.push(point);
  }
  stroke.d=makeStrokePath(stroke.points);
  ui.current.setAttribute('d',stroke.d);
}
function finishStroke(){
  const active=state.activeStroke;
  if(!active)return;
  const {cells,...stroke}=active;
  currentStrokes().push(stroke);
  state.activeStroke=null;
  ui.current.setAttribute('display','none');
  render();
}
function pointerEnd(event){
  const wasGesture=!!state.gesture||state.suppressDraw;
  state.pointers.delete(event.pointerId);
  if(wasGesture){
    if(state.pointers.size<2)state.gesture=null;
    if(!state.pointers.size)state.suppressDraw=false;
    return;
  }
  finishStroke();
}
function addFrame(strokes=[]){
  state.frames.splice(state.frameIndex+1,0,{strokes});
  showFrame(state.frameIndex+1);
}
function duplicateFrame(){
  const copy=currentStrokes().map(stroke=>({...stroke}));
  addFrame(copy);
  say('Frame duplicated · edit it to create motion');
}
function deleteFrame(){
  stopPlayback();
  if(state.frames.length<2)return;
  state.frames.splice(state.frameIndex,1);
  state.frameIndex=Math.min(state.frameIndex,state.frames.length-1);
  render();
  say('Frame deleted');
}
function tick(){
  state.frameIndex=(state.frameIndex+1)%state.frames.length;
  render();
}
function startPlayback(){
  state.playing=true;
  ui.play.textContent='Ⅱ Pause';
  ui.play.setAttribute('aria-pressed','true');
  state.playTimer=setInterval(tick,1000/(+ui.fps.value));
}

function projectData(){
  return{
    format:'trace.trace.project',
    version:1,
    picture:state.selectedUrl,
    mode:state.mode,
    settings:{color:ui.color.value,lineWidth:+ui.size.value,fps:+ui.fps.value,onion:state.onion},
    frames:state.frames
  };
}
function validProject(project){
  return project?.format==='trace.trace.project'&&project.version===1&&
    typeof project.picture==='string'&&/^https:\/\//i.test(project.picture)&&
    Array.isArray(project.frames)&&project.frames.length>0&&project.frames.every(frame=>
      Array.isArray(frame.strokes)&&frame.strokes.every(stroke=>
        (stroke.kind==='line'||stroke.kind==='pixel')&&typeof stroke.d==='string'&&
        /^#[0-9a-f]{6}$/i.test(stroke.color)&&
        (stroke.kind==='pixel'||Number.isFinite(stroke.width))
      )
    );
}
function loadProject(project){
  if(!validProject(project))throw Error('That file is not a supported Trace project.');
  stopPlayback();
  state.selectedUrl=project.picture;
  state.frames=project.frames.map(frame=>({strokes:frame.strokes.map(stroke=>({...stroke}))}));
  state.frameIndex=0;
  state.activeStroke=null;
  state.mode=project.mode==='pixel'?'pixel':'line';
  state.onion=!!project.settings?.onion;
  ui.mode.value=state.mode;
  ui.sizeControl.hidden=state.mode==='pixel';
  ui.color.value=/^#[0-9a-f]{6}$/i.test(project.settings?.color)?project.settings.color:'#202622';
  ui.size.value=Number.isFinite(project.settings?.lineWidth)?Math.max(1,Math.min(14,project.settings.lineWidth)):4;
  ui.sizeValue.value=ui.sizeValue.textContent=ui.size.value;
  ui.fps.value=Number.isFinite(project.settings?.fps)?Math.max(1,Math.min(12,project.settings.fps)):6;
  ui.fpsValue.value=ui.fpsValue.textContent=ui.fps.value;
  ui.grid.setAttribute('display',state.mode==='pixel'?'':'none');
  ui.onion.textContent=state.onion?'Onion on':'Onion off';
  ui.onion.setAttribute('aria-pressed',String(state.onion));
  ui.image.setAttribute('href',state.selectedUrl);
  ui.empty.hidden=true;
  setView({x:0,y:0,width:1000,height:700});
  setGuide(true);
  render();
  say('Project opened · '+state.frames.length+' frames');
}
function download(name,content,type='image/svg+xml'){
  const link=document.createElement('a'),blob=new Blob([content],{type});
  link.href=URL.createObjectURL(blob);link.download=name;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function svgRoot(width=1000,height=700){
  const root=document.createElementNS(NS,'svg');
  root.setAttribute('xmlns',NS);
  root.setAttribute('viewBox','0 0 '+width+' '+height);
  return root;
}
async function embeddedReference(){
  const response=await fetch(state.selectedUrl);
  if(!response.ok)throw Error();
  const blob=await response.blob();
  return await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result));
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
function exportFrame(){
  if(!state.selectedUrl){say('Choose a picture first.');return}
  say('Preparing frame SVG…');
  embeddedReference().then(href=>{
    const out=svgRoot(),reference=document.createElementNS(NS,'image');
    for(const [key,value] of Object.entries({
      href,x:0,y:0,width:1000,height:700,preserveAspectRatio:'xMidYMid meet',
      opacity:+$('#opacity').value/100
    }))reference.setAttribute(key,value);
    out.append(reference);
    for(const stroke of currentStrokes()){
      const path=document.createElementNS(NS,'path');
      applyStroke(path,stroke);out.append(path);
    }
    download('trace-frame-'+(state.frameIndex+1)+'.svg',new XMLSerializer().serializeToString(out));
    say('Frame downloaded with its picture included');
  }).catch(()=>say('Could not include the picture. Check the connection and try again.'));
}
function exportSpriteSheet(){
  if(!state.selectedUrl){say('Choose a picture first.');return}
  const out=svgRoot(1000*state.frames.length,700);
  state.frames.forEach((frame,index)=>{
    const group=document.createElementNS(NS,'g');
    group.setAttribute('transform','translate('+(index*1000)+' 0)');
    for(const stroke of frame.strokes){
      const path=document.createElementNS(NS,'path');
      applyStroke(path,stroke);group.append(path);
    }
    out.append(group);
  });
  download('trace-sprite-sheet.svg',new XMLSerializer().serializeToString(out));
  say(state.frames.length+'-frame sprite sheet downloaded');
}
function exportProject(){
  if(!state.selectedUrl){say('Choose a picture first.');return}
  download('trace-project.trace.json',JSON.stringify(projectData()),'application/json');
  say('Editable project downloaded');
}
async function importProject(file){
  try{loadProject(JSON.parse(await file.text()))}
  catch(error){say(error.message||'Could not open that project file.')}
}

ui.picker.addEventListener('change',()=>{
  if(ui.picker.value)choosePicture(ui.picker.value,ui.picker.selectedOptions[0].textContent);
});
$('#opacity').addEventListener('input',()=>setGuide(state.guideVisible));
ui.guide.addEventListener('click',()=>{setGuide(!state.guideVisible);say(state.guideVisible?'Reference shown':'Reference hidden')});
ui.mode.addEventListener('change',()=>{
  state.mode=ui.mode.value;
  ui.grid.setAttribute('display',state.mode==='pixel'?'':'none');
  ui.sizeControl.hidden=state.mode==='pixel';
});
ui.svg.addEventListener('pointerdown',pointerDown);
ui.svg.addEventListener('pointermove',pointerMove);
ui.svg.addEventListener('pointerup',pointerEnd);
ui.svg.addEventListener('pointercancel',pointerEnd);
$('#fit').addEventListener('click',()=>{setView({x:0,y:0,width:1000,height:700});say('Picture fitted to page')});
ui.size.addEventListener('input',()=>ui.sizeValue.value=ui.sizeValue.textContent=ui.size.value);
$('#undo').addEventListener('click',()=>{currentStrokes().pop();render()});
$('#clear').addEventListener('click',()=>{currentFrame().strokes=[];render()});
$('#prev').addEventListener('click',()=>showFrame(state.frameIndex-1));
$('#next').addEventListener('click',()=>showFrame(state.frameIndex+1));
$('#addFrame').addEventListener('click',()=>{stopPlayback();addFrame();say('Blank frame added')});
$('#duplicate').addEventListener('click',duplicateFrame);
$('#deleteFrame').addEventListener('click',deleteFrame);
ui.onion.addEventListener('click',()=>{
  state.onion=!state.onion;
  ui.onion.textContent=state.onion?'Onion on':'Onion off';
  ui.onion.setAttribute('aria-pressed',String(state.onion));
  render();
});
ui.play.addEventListener('click',()=>{
  if(state.playing){stopPlayback();return}
  if(state.frames.length<2){say('Add or duplicate a frame before playing');return}
  startPlayback();
});
ui.fps.addEventListener('input',()=>{
  ui.fpsValue.value=ui.fpsValue.textContent=ui.fps.value;
  if(state.playing){clearInterval(state.playTimer);state.playTimer=setInterval(tick,1000/(+ui.fps.value))}
});
$('#save').addEventListener('click',exportFrame);
$('#sheet').addEventListener('click',exportSpriteSheet);
$('#projectSave').addEventListener('click',exportProject);
$('#projectOpen').addEventListener('click',()=>{$('#fileMenu').open=false;$('#projectFile').click()});
$('#projectFile').addEventListener('change',event=>{
  const file=event.target.files[0];
  if(file)importProject(file);
  event.target.value='';
});
$('#save').addEventListener('click',()=>{$('#fileMenu').open=false});
$('#sheet').addEventListener('click',()=>{$('#fileMenu').open=false});
document.addEventListener('pointerdown',event=>{
  const menu=$('#fileMenu');
  if(menu.open&&!menu.contains(event.target))menu.open=false;
});
render();
listPictures();
window.__TRACE_APP_READY__=true;
window.__TRACE_RELEASE_PAINT__?.(window.__TRACE_RELEASE_STATE__);
})();
