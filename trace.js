(() => {
'use strict';

const repo='JadanPoll/Trace.Trace';
const NS='http://www.w3.org/2000/svg';
const GRID=20;
const $=selector=>document.querySelector(selector);
const ui={
  picker:$('#art'),svg:$('#drawing'),image:$('#reference'),grid:$('#grid'),
  ghost:$('#ghost'),lines:$('#lines'),current:$('#current'),empty:$('#empty'),
  brushCursor:$('#brushCursor'),brushTether:$('#brushTether'),brushLine:$('#brushLine'),brushPixel:$('#brushPixel'),quickTools:$('#quickTools'),
  brushButton:$('#brushButton'),brushName:$('#brushName'),brushSwatch:$('#brushSwatch'),brushWidth:$('#brushWidth'),
  inputModeButton:$('#inputModeButton'),pointerSpeed:$('#pointerSpeed'),pointerSpeedRow:$('#pointerSpeedRow'),pointerSpeedValue:$('#pointerSpeedValue'),
  status:$('#status'),color:$('#color'),size:$('#strokeSize'),sizeValue:$('#sizeValue'),fps:$('#fps'),fpsValue:$('#fpsValue'),
  guide:$('#guide'),onion:$('#onion'),play:$('#play'),frameCount:$('#frameCount')
};
const state={
  frames:[{strokes:[]}],frameIndex:0,selectedUrl:'',mode:'line',inputMode:'draw',pointerSpeed:.75,
  activeStroke:null,strokeVisible:false,view:{x:0,y:0,width:1000,height:700},
  pointers:new Map(),gesture:null,suppressDraw:false,
  guideVisible:true,onion:false,playing:false,playTimer:0,statusTimer:0,
  activePointerId:null,pendingDraw:null,longPressTimer:0,snapTimer:0,snapPreview:null,
  trackpadPosition:null,trackpadGesture:null,trackpadTimer:0,
  quickMenuOpen:false,quickMenuPointerId:null,quickHover:null,
  cursor:null,cursorTimer:0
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
  say(name+' · draw · tap the active brush for options · hold canvas for options · pause to snap a line');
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

function svgPointAt(x,y){
  const point=ui.svg.createSVGPoint();
  point.x=x;point.y=y;
  return point.matrixTransform(ui.svg.getScreenCTM().inverse());
}
function brushPoints(event){
  const rect=ui.svg.getBoundingClientRect();
  const x=Math.max(rect.left,Math.min(rect.right,event.clientX));
  const fingerY=Math.max(rect.top,Math.min(rect.bottom,event.clientY));
  const point=event.pointerType==='touch'
    ?svgPointAt(x,Math.max(rect.top,Math.min(rect.bottom,fingerY-38)))
    :svgPointAt(x,fingerY);
  return{point,finger:svgPointAt(x,fingerY),pointerType:event.pointerType};
}
function trackpadPoints(cursorX,cursorY,fingerX,fingerY){
  const rect=ui.svg.getBoundingClientRect();
  const x=Math.max(rect.left,Math.min(rect.right,cursorX));
  const y=Math.max(rect.top,Math.min(rect.bottom,cursorY));
  return{point:svgPointAt(x,y),finger:svgPointAt(fingerX,fingerY),pointerType:'trackpad'};
}
function brushPreview(){
  const mode=state.quickHover?.mode||state.mode;
  const color=state.quickHover?.color||ui.color.value;
  const size=state.quickHover?.size||+ui.size.value;
  const cursor=state.cursor;
  if(!cursor){ui.brushCursor.setAttribute('display','none');return}
  const point=cursor.point;
  const center=mode==='pixel'
    ?{x:Math.floor(point.x/GRID)*GRID+GRID/2,y:Math.floor(point.y/GRID)*GRID+GRID/2}
    :point;
  ui.brushCursor.setAttribute('transform','translate('+center.x+' '+center.y+')');
  ui.brushCursor.setAttribute('display','');
  ui.brushTether.setAttribute('x1','0');ui.brushTether.setAttribute('y1','0');
  const tether=cursor.pointerType==='touch'||cursor.pointerType==='trackpad';
  ui.brushTether.setAttribute('x2',tether?cursor.finger.x-center.x:0);
  ui.brushTether.setAttribute('y2',tether?cursor.finger.y-center.y:0);
  ui.brushTether.setAttribute('display',tether?'':'none');
  if(mode==='pixel'){
    ui.brushLine.setAttribute('display','none');
    ui.brushPixel.setAttribute('display','');
    ui.brushPixel.setAttribute('x',-GRID/2);ui.brushPixel.setAttribute('y',-GRID/2);
    ui.brushPixel.setAttribute('width',GRID);ui.brushPixel.setAttribute('height',GRID);
    ui.brushPixel.setAttribute('fill',color);ui.brushPixel.setAttribute('fill-opacity','.2');
    ui.brushPixel.setAttribute('stroke',color);ui.brushPixel.setAttribute('stroke-width','1.5');
  }else{
    ui.brushPixel.setAttribute('display','none');
    ui.brushLine.setAttribute('display','');
    ui.brushLine.setAttribute('r',Math.max(.7,size/2));
    ui.brushLine.setAttribute('fill',color);ui.brushLine.setAttribute('fill-opacity','.2');
    ui.brushLine.setAttribute('stroke',color);ui.brushLine.setAttribute('stroke-width','1.5');
  }
}
function updateBrush(event){
  clearTimeout(state.cursorTimer);
  state.cursor=brushPoints(event);
  brushPreview();
}
function scheduleCursorHide(){
  clearTimeout(state.cursorTimer);
  state.cursorTimer=setTimeout(()=>{state.cursor=null;brushPreview()},1400);
}
function setMode(mode){
  state.mode=mode==='pixel'?'pixel':'line';
  ui.grid.setAttribute('display',state.mode==='pixel'?'':'none');
  refreshQuickTools();brushPreview();
}
function setInputMode(mode){
  state.inputMode=mode==='trackpad'?'trackpad':'draw';
  clearTimeout(state.cursorTimer);
  clearTimeout(state.trackpadTimer);state.trackpadGesture=null;
  if(state.inputMode==='trackpad'){
    const rect=ui.svg.getBoundingClientRect();
    state.trackpadPosition={x:rect.left+rect.width/2,y:rect.top+rect.height/2};
    state.cursor=trackpadPoints(state.trackpadPosition.x,state.trackpadPosition.y,state.trackpadPosition.x,state.trackpadPosition.y);
  }else{
    state.trackpadPosition=null;state.cursor=null;
  }
  refreshQuickTools();brushPreview();
  say(state.inputMode==='trackpad'
    ?'Trackpad: move cursor · hold, then drag to draw · tap to place a mark'
    :'Finger draw: drag to draw · hold canvas for quick tools');
}
function refreshQuickTools(){
  ui.brushName.textContent=state.mode==='pixel'?'Pixel':'Line';
  ui.brushSwatch.style.background=ui.color.value;
  ui.brushWidth.hidden=state.mode==='pixel';
  ui.brushWidth.textContent=ui.size.value;
  ui.brushButton.setAttribute('aria-expanded',String(state.quickMenuOpen));
  ui.brushButton.setAttribute('aria-label',state.mode+' brush, '+ui.color.value+(state.mode==='line'?', size '+ui.size.value:'')+'. Tap to change.');
  ui.inputModeButton.textContent=state.inputMode==='trackpad'?'Pointer':'Draw';
  ui.inputModeButton.setAttribute('aria-pressed',String(state.inputMode==='trackpad'));
  ui.inputModeButton.setAttribute('aria-label',state.inputMode==='trackpad'
    ?'Pointer mode on. Tap to return to direct finger drawing.'
    :'Direct finger drawing on. Tap for relative pointer mode.');
  ui.inputModeButton.title=state.inputMode==='trackpad'
    ?'Relative pointer: move to aim, hold then drag to draw, tap to place a mark'
    :'Direct finger drawing: drag to draw, tap to place a mark';
  ui.brushButton.title=state.inputMode==='trackpad'
    ?'Tap for brush options; two-finger tap on the canvas also opens them'
    :'Tap for brush options; hold on the canvas to open them';
  for(const button of ui.quickTools.querySelectorAll('[data-quick-mode]'))
    button.setAttribute('aria-pressed',String(button.dataset.quickMode===state.mode));
  for(const button of ui.quickTools.querySelectorAll('[data-quick-color]'))
    button.setAttribute('aria-pressed',String(button.dataset.quickColor.toLowerCase()===ui.color.value.toLowerCase()));
  $('#quickSizeRow').hidden=state.mode==='pixel';
  ui.sizeValue.value=ui.sizeValue.textContent=ui.size.value;
  ui.pointerSpeed.value=state.pointerSpeed;
  ui.pointerSpeedValue.value=ui.pointerSpeedValue.textContent=state.pointerSpeed+'×';
  ui.pointerSpeedRow.hidden=state.inputMode!=='trackpad';
}
function showQuickTools(x,y,placement='above'){
  const width=220,height=205,margin=8;
  ui.quickTools.style.left=Math.max(margin,Math.min(innerWidth-width-margin,x-width/2))+'px';
  const top=placement==='below'?y+12:y-height-20;
  ui.quickTools.style.top=Math.max(margin,Math.min(innerHeight-height-margin,top))+'px';
  ui.quickTools.hidden=false;state.quickMenuOpen=true;refreshQuickTools();
}
function closeQuickTools(){
  state.quickMenuOpen=false;state.quickMenuPointerId=null;state.quickHover=null;
  ui.quickTools.hidden=true;refreshQuickTools();brushPreview();
}
function quickActionAt(x,y){
  return document.elementFromPoint(x,y)?.closest?.('[data-quick-mode],[data-quick-color],[data-quick-size]')||null;
}
function applyQuickAction(button){
  if(!button)return;
  if(button.dataset.quickMode)setMode(button.dataset.quickMode);
  if(button.dataset.quickColor){ui.color.value=button.dataset.quickColor;refreshQuickTools();brushPreview()}
  closeQuickTools();
}
function previewQuickAction(button){
  state.quickHover=null;
  if(button?.dataset.quickMode)state.quickHover={mode:button.dataset.quickMode};
  if(button?.dataset.quickColor)state.quickHover={color:button.dataset.quickColor};
  refreshQuickTools();brushPreview();
}
function lineSnapCandidate(points){
  if(points.length<3)return false;
  const first=points[0],last=points[points.length-1];
  const length=Math.hypot(last.x-first.x,last.y-first.y);
  if(length<40)return false;
  let deviation=0;
  for(const point of points){
    deviation=Math.max(deviation,Math.abs((last.x-first.x)*(first.y-point.y)-(first.x-point.x)*(last.y-first.y))/length);
  }
  return deviation<=Math.max(4,length*.07);
}
function scheduleLineSnap(pointerId,stroke){
  clearTimeout(state.snapTimer);
  if(stroke.kind!=='line'||!lineSnapCandidate(stroke.points))return;
  state.snapTimer=setTimeout(()=>{
    if(state.activeStroke!==stroke||state.activePointerId!==pointerId)return;
    state.snapPreview={pointerId,points:stroke.points.slice()};
    stroke.points=[stroke.points[0],stroke.points[stroke.points.length-1]];
    stroke.d=makeStrokePath(stroke.points);
    ui.current.setAttribute('d',stroke.d);
    say('Straight-line preview · lift to keep or keep moving to cancel',1800);
  },420);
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
  state.gesture={view:{...state.view},rect,center,distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),moved:false};
  clearTimeout(state.longPressTimer);clearTimeout(state.snapTimer);state.pendingDraw=null;state.snapPreview=null;
  clearTimeout(state.trackpadTimer);state.trackpadGesture=null;
  state.activeStroke=null;state.activePointerId=null;
  if(state.quickMenuOpen)closeQuickTools();
  state.strokeVisible=false;
  ui.current.setAttribute('display','none');
  state.suppressDraw=true;
}
function createStroke(point,event){
  clearTimeout(state.snapTimer);state.snapPreview=null;
  state.activePointerId=event.pointerId;
  state.activeStroke=state.mode==='pixel'
    ?{kind:'pixel',cells:new Set(),d:'',color:ui.color.value}
    :{kind:'line',points:[point],d:makeStrokePath([point]),color:ui.color.value,width:+ui.size.value};
  if(state.mode==='pixel')addPixel(state.activeStroke,point);
  state.strokeVisible=false;
}
function beginTrackpadGesture(event){
  const rect=ui.svg.getBoundingClientRect();
  if(!state.trackpadPosition)state.trackpadPosition={x:rect.left+rect.width/2,y:rect.top+rect.height/2};
  const g={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,
    lastX:event.clientX,lastY:event.clientY,moved:false,drawing:false};
  state.trackpadGesture=g;
  state.cursor=trackpadPoints(state.trackpadPosition.x,state.trackpadPosition.y,event.clientX,event.clientY);
  brushPreview();
  state.trackpadTimer=setTimeout(()=>{
    if(state.trackpadGesture!==g||g.moved)return;
    g.drawing=true;
    createStroke(state.cursor.point,event);
    revealStroke();
    say('Drawing · move to trace · lift to finish',1800);
  },420);
}
function moveTrackpadGesture(event){
  const g=state.trackpadGesture;
  if(!g||g.pointerId!==event.pointerId)return;
  const dx=event.clientX-g.lastX,dy=event.clientY-g.lastY;
  g.lastX=event.clientX;g.lastY=event.clientY;
  if(!g.moved&&Math.hypot(event.clientX-g.startX,event.clientY-g.startY)>8){
    g.moved=true;clearTimeout(state.trackpadTimer);
  }
  if(g.moved){
    const rect=ui.svg.getBoundingClientRect();
    state.trackpadPosition={
      x:Math.max(rect.left,Math.min(rect.right,state.trackpadPosition.x+dx*state.pointerSpeed)),
      y:Math.max(rect.top,Math.min(rect.bottom,state.trackpadPosition.y+dy*state.pointerSpeed))
    };
  }
  state.cursor=trackpadPoints(state.trackpadPosition.x,state.trackpadPosition.y,event.clientX,event.clientY);
  brushPreview();
  if(!g.drawing)return;
  const stroke=state.activeStroke,point=state.cursor.point;
  if(!stroke)return;
  if(state.snapPreview?.pointerId===event.pointerId){
    stroke.points=state.snapPreview.points;state.snapPreview=null;
  }
  if(stroke.kind==='pixel'){
    addPixel(stroke,point);revealStroke();ui.current.setAttribute('d',stroke.d);return;
  }
  const last=stroke.points[stroke.points.length-1];
  if(Math.hypot(point.x-last.x,point.y-last.y)>.35)stroke.points.push(point);
  stroke.d=makeStrokePath(stroke.points);revealStroke();ui.current.setAttribute('d',stroke.d);
  scheduleLineSnap(event.pointerId,stroke);
}
function endTrackpadGesture(event){
  const g=state.trackpadGesture;
  if(!g||g.pointerId!==event.pointerId)return false;
  clearTimeout(state.trackpadTimer);state.trackpadGesture=null;
  if(event.type==='pointercancel'){
    clearTimeout(state.snapTimer);state.snapPreview=null;
    state.activeStroke=null;state.activePointerId=null;state.strokeVisible=false;
    ui.current.setAttribute('display','none');
  }else if(g.drawing){
    finishStroke();
  }else if(!g.moved){
    createStroke(state.cursor.point,event);revealStroke();finishStroke();
  }
  state.cursor=trackpadPoints(state.trackpadPosition.x,state.trackpadPosition.y,
    state.trackpadPosition.x,state.trackpadPosition.y);
  brushPreview();
  return true;
}
function revealStroke(){
  if(!state.activeStroke||state.strokeVisible)return;
  state.strokeVisible=true;
  ui.current.setAttribute('display','');
  applyStroke(ui.current,state.activeStroke);
}
function pointerDown(event){
  if(!state.selectedUrl||(event.pointerType==='mouse'&&event.button!==0))return;
  stopPlayback();
  if(state.quickMenuOpen)closeQuickTools();
  event.preventDefault();
  ui.svg.setPointerCapture(event.pointerId);
  state.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  if(state.pointers.size>=2){if(state.pointers.size===2)beginGesture();return}
  if(state.suppressDraw)return;
  if(state.inputMode==='trackpad'&&event.pointerType==='touch'){
    beginTrackpadGesture(event);return;
  }
  const points=brushPoints(event);
  updateBrush(event);createStroke(points.point,event);
  state.pendingDraw={pointerId:event.pointerId,x:event.clientX,y:event.clientY};
  const pointerId=event.pointerId,x=event.clientX,y=event.clientY;
  state.longPressTimer=setTimeout(()=>{
    if(state.pendingDraw?.pointerId!==pointerId||state.gesture)return;
    state.pendingDraw=null;state.activeStroke=null;state.activePointerId=null;
    state.strokeVisible=false;ui.current.setAttribute('display','none');
    state.quickMenuPointerId=pointerId;showQuickTools(x,y);
  },500);
}
function pointerMove(event){
  if(state.pointers.has(event.pointerId)){
    state.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  }
  if(state.inputMode==='trackpad'&&event.pointerType==='touch'&&state.trackpadGesture?.pointerId===event.pointerId){
    moveTrackpadGesture(event);return;
  }
  updateBrush(event);
  if(state.gesture&&state.pointers.size>=2){
    const [a,b]=[...state.pointers.values()];
    const center={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
    const distance=Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
    if(Math.hypot(center.x-state.gesture.center.x,center.y-state.gesture.center.y)>8||
       Math.abs(distance-state.gesture.distance)>8)state.gesture.moved=true;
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
  if(state.quickMenuOpen&&state.quickMenuPointerId===event.pointerId){
    const target=quickActionAt(event.clientX,event.clientY);
    state.quickHover=null;
    for(const button of ui.quickTools.querySelectorAll('[data-hover]'))button.removeAttribute('data-hover');
    if(target){target.setAttribute('data-hover','true');previewQuickAction(target)}
    else brushPreview();
    return;
  }
  if(state.pendingDraw?.pointerId===event.pointerId){
    const moved=Math.hypot(event.clientX-state.pendingDraw.x,event.clientY-state.pendingDraw.y);
    if(moved<=10)return;
    clearTimeout(state.longPressTimer);state.pendingDraw=null;
    revealStroke();
  }
  if(state.activePointerId!==event.pointerId)return;
  const stroke=state.activeStroke;
  if(!stroke)return;
  if(state.snapPreview?.pointerId===event.pointerId){
    stroke.points=state.snapPreview.points;state.snapPreview=null;
  }
  if(stroke.kind==='pixel'){
    addPixel(stroke,brushPoints(event).point);
    ui.current.setAttribute('d',stroke.d);
    return;
  }
  const samples=event.getCoalescedEvents?.();
  for(const sample of (samples?.length?samples:[event])){
    const point=brushPoints(sample).point,last=stroke.points[stroke.points.length-1];
    if(Math.hypot(point.x-last.x,point.y-last.y)>.35)stroke.points.push(point);
  }
  stroke.d=makeStrokePath(stroke.points);
  ui.current.setAttribute('d',stroke.d);
  scheduleLineSnap(event.pointerId,stroke);
}
function finishStroke(){
  clearTimeout(state.snapTimer);state.snapPreview=null;
  const active=state.activeStroke;
  if(!active)return;
  const {cells,...stroke}=active;
  currentStrokes().push(stroke);
  state.activeStroke=null;state.activePointerId=null;state.strokeVisible=false;
  ui.current.setAttribute('display','none');
  render();
}
function pointerEnd(event){
  const wasGesture=!!state.gesture||state.suppressDraw;
  state.pointers.delete(event.pointerId);
  if(!wasGesture&&state.inputMode==='trackpad'&&event.pointerType==='touch'&&endTrackpadGesture(event))return;
  if(state.quickMenuOpen&&state.quickMenuPointerId===event.pointerId){
    const target=event.type==='pointerup'?quickActionAt(event.clientX,event.clientY):null;
    state.quickMenuPointerId=null;
    if(target)applyQuickAction(target);
    else{state.quickHover=null;refreshQuickTools();brushPreview()}
    scheduleCursorHide();
    return;
  }
  if(wasGesture){
    if(!state.pointers.size){
      const gesture=state.gesture;
      state.gesture=null;state.suppressDraw=false;
      if(state.inputMode==='trackpad'&&state.trackpadPosition){
        state.cursor=trackpadPoints(state.trackpadPosition.x,state.trackpadPosition.y,
          state.trackpadPosition.x,state.trackpadPosition.y);brushPreview();
      }
      if(event.type==='pointerup'&&state.inputMode==='trackpad'&&gesture&&!gesture.moved)
        showQuickTools(gesture.center.x,gesture.center.y);
    }
    return;
  }
  if(event.type==='pointercancel'){
    clearTimeout(state.longPressTimer);clearTimeout(state.snapTimer);state.snapPreview=null;state.pendingDraw=null;
    state.activeStroke=null;state.activePointerId=null;state.strokeVisible=false;
    ui.current.setAttribute('display','none');scheduleCursorHide();return;
  }
  if(state.pendingDraw?.pointerId===event.pointerId){
    clearTimeout(state.longPressTimer);state.pendingDraw=null;revealStroke();
  }
  if(state.activePointerId===event.pointerId)finishStroke();
  scheduleCursorHide();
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
  refreshQuickTools();brushPreview();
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
ui.brushButton.addEventListener('click',()=>{
  if(state.quickMenuOpen){closeQuickTools();return}
  const rect=ui.brushButton.getBoundingClientRect();
  showQuickTools(rect.left+rect.width/2,rect.bottom,'below');
});
ui.inputModeButton.addEventListener('click',()=>setInputMode(state.inputMode==='trackpad'?'draw':'trackpad'));
ui.svg.addEventListener('pointerdown',pointerDown);
ui.svg.addEventListener('pointermove',pointerMove);
ui.svg.addEventListener('pointerup',pointerEnd);
ui.svg.addEventListener('pointercancel',pointerEnd);
ui.svg.addEventListener('pointerleave',event=>{
  if(event.pointerType==='mouse'&&!state.activeStroke&&!state.quickMenuOpen){state.cursor=null;brushPreview()}
});
$('#fit').addEventListener('click',()=>{setView({x:0,y:0,width:1000,height:700});say('Picture fitted to page')});
ui.size.addEventListener('input',()=>{
  ui.sizeValue.value=ui.sizeValue.textContent=ui.size.value;
  refreshQuickTools();brushPreview();
});
ui.pointerSpeed.addEventListener('input',()=>{
  state.pointerSpeed=+ui.pointerSpeed.value;
  ui.pointerSpeedValue.value=ui.pointerSpeedValue.textContent=state.pointerSpeed+'×';
});
ui.color.addEventListener('input',()=>{refreshQuickTools();brushPreview()});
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
ui.quickTools.addEventListener('click',event=>{
  if(event.target.closest('#quickClose')){closeQuickTools();return}
  const action=event.target.closest('[data-quick-mode],[data-quick-color],[data-quick-size]');
  if(action)applyQuickAction(action);
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&state.quickMenuOpen)closeQuickTools()});
$('#save').addEventListener('click',()=>{$('#fileMenu').open=false});
$('#sheet').addEventListener('click',()=>{$('#fileMenu').open=false});
document.addEventListener('pointerdown',event=>{
  if(state.quickMenuOpen&&!ui.quickTools.contains(event.target)&&!ui.brushButton.contains(event.target))closeQuickTools();
  const menu=$('#fileMenu');
  if(menu.open&&!menu.contains(event.target))menu.open=false;
});
render();
refreshQuickTools();
listPictures();
window.__TRACE_APP_READY__=true;
window.__TRACE_RELEASE_PAINT__?.(window.__TRACE_RELEASE_STATE__);
})();
