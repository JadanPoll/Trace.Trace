(() => {
'use strict';

const repo='JadanPoll/Trace.Trace';
const NS='http://www.w3.org/2000/svg';
const VIEW_W=1000,VIEW_H=700,GRID=20;
const COLS=VIEW_W/GRID,ROWS=VIEW_H/GRID;
const MAX_HISTORY=60;
const TAP_GAP_MS=340,TAP_SLOP_PX=10;
const AUTOSAVE_KEY='trace-trace.autosave.v2';
const $=selector=>document.querySelector(selector);

const ui={
  picker:$('#art'),paper:$('#paper'),svg:$('#drawing'),image:$('#reference'),
  grid:$('#grid'),sketchOverlay:$('#sketchOverlay'),thirdsOverlay:$('#thirdsOverlay'),
  symmetryGuide:$('#symmetryGuide'),
  ghostPrev:$('#ghostPrev'),ghostNext:$('#ghostNext'),lines:$('#lines'),
  current:$('#current'),currentMirror:$('#currentMirror'),empty:$('#empty'),
  peekBadge:$('#peekBadge'),dropOverlay:$('#dropOverlay'),
  brushCursor:$('#brushCursor'),brushTether:$('#brushTether'),brushCross:$('#brushCross'),
  brushLine:$('#brushLine'),brushPixel:$('#brushPixel'),
  quickTools:$('#quickTools'),brushButton:$('#brushButton'),brushName:$('#brushName'),
  brushSwatch:$('#brushSwatch'),brushWidth:$('#brushWidth'),
  inputModeButton:$('#inputModeButton'),dragLockButton:$('#dragLockButton'),pointerSpeed:$('#pointerSpeed'),
  pointerSpeedRow:$('#pointerSpeedRow'),pointerSpeedValue:$('#pointerSpeedValue'),
  status:$('#status'),color:$('#color'),size:$('#strokeSize'),sizeValue:$('#sizeValue'),
  fps:$('#fps'),fpsValue:$('#fpsValue'),opacity:$('#opacity'),
  guide:$('#guide'),onion:$('#onion'),pingPong:$('#pingPong'),play:$('#play'),
  holdBtn:$('#holdBtn'),frameCount:$('#frameCount'),filmstrip:$('#filmstrip'),
  undo:$('#undo'),redo:$('#redo'),fit:$('#fit'),
  flipToggle:$('#flipToggle'),symmetryToggle:$('#symmetryToggle'),
  snapToggle:$('#snapToggle'),peekToggle:$('#peekToggle'),pressureToggle:$('#pressureToggle'),
  quickSnap:$('#quickSnap'),quickSymmetry:$('#quickSymmetry'),quickFlip:$('#quickFlip'),
  moveLeft:$('#moveLeft'),moveRight:$('#moveRight'),deleteFrame:$('#deleteFrame'),
  animationControls:$('#animationControls')
};

const state={
  frames:[{strokes:[],hold:1}],frameIndex:0,
  selectedUrl:'',selectedName:'Blank canvas',
  mode:'line',inputMode:'draw',pointerSpeed:.75,
  activeStroke:null,mirrorStroke:null,strokeVisible:false,
  view:{x:0,y:0,width:VIEW_W,height:VIEW_H},
  pointers:new Map(),gesture:null,panning:null,spaceHeld:false,suppressDraw:false,
  guideVisible:true,gridMode:'none',flipped:false,symmetry:false,
  snapEnabled:true,pressureEnabled:true,peek:false,
  onionMode:0, // 0=off, 1=prev, 2=prev+next
  pingPong:false,playDir:1,playHoldLeft:1,playing:false,playTimer:0,
  statusTimer:0,autosaveTimer:0,
  activePointerId:null,pendingDraw:null,longPressTimer:0,
  snapTimer:0,snapPreview:null,erasing:false,eraseChanged:false,
  trackpadPosition:null,trackpadGesture:null,trackpadTimer:0,
  trackpadPendingTap:null,trackpadTapTimer:0,trackpadTouching:false,precisionDragLock:false,
  quickMenuOpen:false,quickMenuPointerId:null,quickHover:null,
  cursor:null,cursorTimer:0,
  history:[],redoStack:[]
};

const currentFrame=()=>state.frames[state.frameIndex];
const currentStrokes=()=>currentFrame().strokes;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

function say(message,duration=3400){
  clearTimeout(state.statusTimer);
  ui.status.textContent=message;
  if(message)state.statusTimer=setTimeout(()=>{
    if(ui.status.textContent===message)ui.status.textContent='';
  },duration);
}

function hasAnyArt(){
  return state.frames.some(frame=>frame.strokes.length>0);
}

function updateEmptyState(){
  ui.empty.hidden=!!state.selectedUrl||hasAnyArt();
}

function cloneFrames(frames=state.frames){
  return frames.map(frame=>({
    hold:clamp(Number(frame.hold)||1,1,3),
    strokes:frame.strokes.map(({cells,...stroke})=>({...stroke}))
  }));
}

function pushHistory(){
  const snap={frames:cloneFrames(),frameIndex:state.frameIndex};
  const serialized=JSON.stringify(snap);
  if(state.history.length&&state.history[state.history.length-1]===serialized)return;
  state.history.push(serialized);
  if(state.history.length>MAX_HISTORY)state.history.shift();
  state.redoStack.length=0;
  updateHistoryButtons();
}

function updateHistoryButtons(){
  ui.undo.disabled=!state.history.length;
  ui.redo.disabled=!state.redoStack.length;
}

function restoreSnapshot(serialized){
  stopPlayback();
  const snap=JSON.parse(serialized);
  state.frames=cloneFrames(snap.frames);
  state.frameIndex=clamp(snap.frameIndex,0,state.frames.length-1);
  render({rebuildStrip:true});
  scheduleAutosave();
}

function undo(){
  if(!state.history.length){say('Nothing to undo');return}
  state.redoStack.push(JSON.stringify({frames:cloneFrames(),frameIndex:state.frameIndex}));
  const prev=state.history.pop();
  updateHistoryButtons();
  restoreSnapshot(prev);
  say('Undone');
}

function redo(){
  if(!state.redoStack.length){say('Nothing to redo');return}
  state.history.push(JSON.stringify({frames:cloneFrames(),frameIndex:state.frameIndex}));
  const next=state.redoStack.pop();
  updateHistoryButtons();
  restoreSnapshot(next);
  say('Redone');
}

function scheduleAutosave(){
  clearTimeout(state.autosaveTimer);
  state.autosaveTimer=setTimeout(()=>{
    try{
      const payload=projectData();
      if(payload.picture.startsWith('data:')&&payload.picture.length>400_000){
        payload.picture='';
      }
      localStorage.setItem(AUTOSAVE_KEY,JSON.stringify(payload));
    }catch{}
  },450);
}

function stopPlayback(){
  state.playing=false;
  state.playDir=1;
  state.playHoldLeft=1;
  clearInterval(state.playTimer);
  ui.play.textContent='▶ Play';
  ui.play.setAttribute('aria-pressed','false');
}

function setGuide(visible){
  state.guideVisible=!!visible;
  ui.image.setAttribute('opacity',state.guideVisible?String(+ui.opacity.value/100):'0');
  ui.guide.setAttribute('aria-pressed',String(state.guideVisible));
  scheduleAutosave();
}

function setGridMode(mode){
  state.gridMode=mode==='thirds'||mode==='sketch'?mode:'none';
  ui.thirdsOverlay.setAttribute('display',state.gridMode==='thirds'?'':'none');
  ui.sketchOverlay.setAttribute('display',state.gridMode==='sketch'?'':'none');
  for(const btn of document.querySelectorAll('[data-grid]')){
    btn.setAttribute('aria-pressed',String(btn.dataset.grid===state.gridMode));
  }
  scheduleAutosave();
}

function setFlipped(flipped){
  state.flipped=!!flipped;
  ui.paper.classList.toggle('flipped',state.flipped);
  ui.flipToggle.setAttribute('aria-pressed',String(state.flipped));
  ui.quickFlip.setAttribute('aria-pressed',String(state.flipped));
  scheduleAutosave();
}

function setSymmetry(enabled){
  state.symmetry=!!enabled;
  ui.symmetryGuide.setAttribute('display',state.symmetry?'':'none');
  ui.symmetryToggle.setAttribute('aria-pressed',String(state.symmetry));
  ui.quickSymmetry.setAttribute('aria-pressed',String(state.symmetry));
  scheduleAutosave();
}

function setSnap(enabled){
  state.snapEnabled=!!enabled;
  ui.snapToggle.setAttribute('aria-pressed',String(state.snapEnabled));
  ui.quickSnap.setAttribute('aria-pressed',String(state.snapEnabled));
  scheduleAutosave();
}

function setPressure(enabled){
  state.pressureEnabled=!!enabled;
  ui.pressureToggle.setAttribute('aria-pressed',String(state.pressureEnabled));
  scheduleAutosave();
}

function setPeek(enabled){
  state.peek=!!enabled;
  ui.peekToggle.setAttribute('aria-pressed',String(state.peek));
  ui.peekBadge.hidden=!state.peek;
  ui.lines.setAttribute('display',state.peek?'none':'');
  ui.ghostPrev.setAttribute('display',state.peek?'none':(state.onionMode>=1&&state.frameIndex>0?'':'none'));
  ui.ghostNext.setAttribute('display',state.peek?'none':(state.onionMode>=2&&state.frameIndex<state.frames.length-1?'':'none'));
  if(state.peek&&state.selectedUrl){
    ui.image.setAttribute('opacity','1');
  }else{
    ui.image.setAttribute('opacity',state.guideVisible?String(+ui.opacity.value/100):'0');
  }
}

function setView(view){
  const width=clamp(view.width,120,1400);
  const height=width*(VIEW_H/VIEW_W);
  const padX=VIEW_W*0.35,padY=VIEW_H*0.35;
  const x=clamp(view.x,-padX,VIEW_W-width+padX);
  const y=clamp(view.y,-padY,VIEW_H-height+padY);
  state.view={x,y,width,height};
  ui.svg.setAttribute('viewBox',[x,y,width,height].join(' '));
  ui.fit.textContent=Math.round((VIEW_W/width)*100)+'%';
}

function makeStrokePath(points){
  if(!points.length)return '';
  const first=points[0];
  let d='M '+first.x.toFixed(1)+' '+first.y.toFixed(1);
  if(points.length===1){
    return d+' L '+first.x.toFixed(1)+' '+first.y.toFixed(1);
  }
  for(let i=1;i<points.length-1;i++){
    const point=points[i],next=points[i+1];
    const x=(point.x+next.x)/2,y=(point.y+next.y)/2;
    d+=' Q '+point.x.toFixed(1)+' '+point.y.toFixed(1)+' '+x.toFixed(1)+' '+y.toFixed(1);
  }
  const last=points[points.length-1];
  return d+' Q '+last.x.toFixed(1)+' '+last.y.toFixed(1)+' '+last.x.toFixed(1)+' '+last.y.toFixed(1);
}

function makeRibbonPath(points,baseWidth){
  if(points.length<2){
    const p=points[0]||{x:0,y:0};
    const r=Math.max(.6,baseWidth*.45);
    return `M ${(p.x-r).toFixed(1)} ${p.y.toFixed(1)} a ${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(r*2).toFixed(1)} 0 a ${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(-r*2).toFixed(1)} 0 Z`;
  }
  const left=[],right=[];
  for(let i=0;i<points.length;i++){
    const prev=points[Math.max(0,i-1)];
    const next=points[Math.min(points.length-1,i+1)];
    const dx=next.x-prev.x,dy=next.y-prev.y;
    const len=Math.hypot(dx,dy)||1;
    const nx=-dy/len,ny=dx/len;
    const pressure=clamp(points[i].p??.5,.12,1);
    const radius=Math.max(.55,baseWidth*pressure*.85);
    left.push({x:points[i].x+nx*radius,y:points[i].y+ny*radius});
    right.push({x:points[i].x-nx*radius,y:points[i].y-ny*radius});
  }
  let d='M '+left[0].x.toFixed(1)+' '+left[0].y.toFixed(1);
  for(let i=1;i<left.length;i++)d+=' L '+left[i].x.toFixed(1)+' '+left[i].y.toFixed(1);
  for(let i=right.length-1;i>=0;i--)d+=' L '+right[i].x.toFixed(1)+' '+right[i].y.toFixed(1);
  return d+' Z';
}

function mirrorPoint(point){
  return {x:VIEW_W-point.x,y:point.y,p:point.p};
}

function makePixelPath(cells){
  return [...cells].map(cell=>{
    const [x,y]=cell.split(',').map(Number);
    return 'M'+x+' '+y+'h'+GRID+'v'+GRID+'h-'+GRID+'Z';
  }).join('');
}

function parsePixelCells(d){
  const cells=new Set();
  const re=/M(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)h/g;
  let match;
  while((match=re.exec(d))!==null){
    cells.add(Math.round(Number(match[1]))+','+Math.round(Number(match[2])));
  }
  return cells;
}

function applyStroke(path,stroke,overrideColor=null){
  const color=overrideColor||stroke.color;
  path.setAttribute('d',stroke.d);
  if(stroke.kind==='pixel'){
    path.setAttribute('stroke','none');
    path.setAttribute('fill',color);
    path.setAttribute('shape-rendering','crispEdges');
    return;
  }
  if(stroke.kind==='ribbon'){
    path.setAttribute('stroke','none');
    path.setAttribute('fill',color);
    path.removeAttribute('shape-rendering');
    return;
  }
  path.setAttribute('fill','none');
  path.setAttribute('stroke',color);
  path.setAttribute('stroke-width',stroke.width);
  path.setAttribute('stroke-linecap','round');
  path.setAttribute('stroke-linejoin','round');
  path.removeAttribute('shape-rendering');
}

function renderPaths(group,strokes,overrideColor=null){
  group.replaceChildren(...strokes.map(stroke=>{
    const path=document.createElementNS(NS,'path');
    applyStroke(path,stroke,overrideColor);
    return path;
  }));
}

function renderFilmstrip(){
  const frag=document.createDocumentFragment();
  state.frames.forEach((frame,index)=>{
    const btn=document.createElement('button');
    btn.type='button';
    btn.className='thumb';
    btn.setAttribute('aria-current',String(index===state.frameIndex));
    btn.setAttribute('aria-label','Frame '+(index+1));
    btn.title='Jump to frame '+(index+1);
    const mini=document.createElementNS(NS,'svg');
    mini.setAttribute('viewBox','0 0 '+VIEW_W+' '+VIEW_H);
    const bg=document.createElementNS(NS,'rect');
    bg.setAttribute('width',VIEW_W);bg.setAttribute('height',VIEW_H);bg.setAttribute('fill','#fff');
    mini.append(bg);
    for(const stroke of frame.strokes){
      const p=document.createElementNS(NS,'path');
      applyStroke(p,stroke);
      mini.append(p);
    }
    const num=document.createElement('span');
    num.className='thumb-num';
    num.textContent=String(index+1);
    btn.append(mini,num);
    if((frame.hold||1)>1){
      const hold=document.createElement('span');
      hold.className='thumb-hold';
      hold.textContent=(frame.hold||1)+'×';
      btn.append(hold);
    }
    btn.addEventListener('click',()=>showFrame(index));
    frag.append(btn);
  });
  ui.filmstrip.replaceChildren(frag);
}

function updateActiveThumb(){
  const thumbs=ui.filmstrip.querySelectorAll('.thumb');
  thumbs.forEach((btn,index)=>{
    btn.setAttribute('aria-current',String(index===state.frameIndex));
  });
  const active=thumbs[state.frameIndex];
  active?.scrollIntoView?.({block:'nearest',inline:'nearest'});
}

function render({rebuildStrip=true}={}){
  renderPaths(ui.lines,currentStrokes());
  const prev=state.frames[state.frameIndex-1];
  const next=state.frames[state.frameIndex+1];
  renderPaths(ui.ghostPrev,state.onionMode>=1&&prev?prev.strokes:[], '#d9534f');
  renderPaths(ui.ghostNext,state.onionMode>=2&&next?next.strokes:[], '#2a85a8');
  ui.ghostPrev.setAttribute('display',!state.peek&&state.onionMode>=1&&prev?'':'none');
  ui.ghostNext.setAttribute('display',!state.peek&&state.onionMode>=2&&next?'':'none');

  const multi=state.frames.length>1;
  ui.frameCount.textContent=(state.frameIndex+1)+' / '+state.frames.length;
  ui.animationControls.hidden=!multi;
  ui.moveLeft.hidden=!multi;
  ui.moveRight.hidden=!multi;
  ui.deleteFrame.hidden=!multi;
  ui.moveLeft.disabled=state.frameIndex===0;
  ui.moveRight.disabled=state.frameIndex===state.frames.length-1;
  $('#prev').disabled=state.frameIndex===0;
  $('#next').disabled=state.frameIndex===state.frames.length-1;
  ui.holdBtn.textContent=(currentFrame().hold||1)+'×';

  updateEmptyState();
  updateHistoryButtons();
  if(rebuildStrip)renderFilmstrip();
  updateActiveThumb();
}

function showFrame(index,{keepPlaying=false}={}){
  if(!keepPlaying)stopPlayback();
  state.frameIndex=clamp(index,0,state.frames.length-1);
  render({rebuildStrip:false});
}

function choosePicture(url,name,{confirmIfDirty=true,recordHistory=true}={}){
  if(confirmIfDirty&&hasAnyArt()&&url!==state.selectedUrl){
    if(recordHistory)pushHistory();
    state.selectedUrl=url;
    state.selectedName=name;
    ui.image.setAttribute('href',url||'');
    setView({x:0,y:0,width:VIEW_W,height:VIEW_H});
    setGuide(!!url);
    render({rebuildStrip:false});
    scheduleAutosave();
    say((url?name:'Blank canvas')+' · your drawing was kept!');
    return;
  }
  stopPlayback();
  state.selectedUrl=url||'';
  state.selectedName=name||'Blank canvas';
  ui.image.setAttribute('href',state.selectedUrl);
  setView({x:0,y:0,width:VIEW_W,height:VIEW_H});
  setGuide(!!state.selectedUrl);
  render({rebuildStrip:false});
  scheduleAutosave();
  say(state.selectedUrl
    ?name+' · trace over it, or use Helpers → Flip to check proportions'
    :'Blank canvas ready · start drawing');
}

function loadLocalImageFile(file){
  if(!file||!file.type.startsWith('image/')){say('Choose an image or SVG file.');return}
  const reader=new FileReader();
  reader.onload=()=>{
    const dataUrl=String(reader.result);
    let opt=[...ui.picker.options].find(o=>o.dataset.local==='1'&&o.textContent===file.name);
    if(!opt){
      opt=new Option(file.name,dataUrl);
      opt.dataset.local='1';
      ui.picker.add(opt);
    }else{
      opt.value=dataUrl;
    }
    ui.picker.value=dataUrl;
    choosePicture(dataUrl,file.name);
  };
  reader.onerror=()=>say('Could not read that image.');
  reader.readAsDataURL(file);
}

async function listPictures(){
  try{
    const response=await fetch('https://api.github.com/repos/'+repo+'/contents');
    if(!response.ok)throw Error();
    const files=await response.json();
    const pictures=files.filter(file=>file.type==='file'&&/\.(svg|png|jpe?g|webp)$/i.test(file.name));
    const currentVal=ui.picker.value;
    ui.picker.replaceChildren(new Option('Blank canvas',''));
    pictures.sort((a,b)=>(/\.svg$/i.test(b.name)-/\.svg$/i.test(a.name))||a.name.localeCompare(b.name));
    for(const file of pictures)ui.picker.add(new Option(file.name,file.download_url));
    if(currentVal)ui.picker.value=currentVal;
  }catch{
    // Offline or rate-limited: Blank canvas + local image drop/paste still work smoothly.
  }
}

function svgPointAt(x,y){
  const point=ui.svg.createSVGPoint();
  point.x=x;point.y=y;
  const ctm=ui.svg.getScreenCTM();
  if(!ctm)return {x:0,y:0};
  return point.matrixTransform(ctm.inverse());
}

function brushPoints(event){
  const rect=ui.svg.getBoundingClientRect();
  const x=clamp(event.clientX,rect.left,rect.right);
  const fingerY=clamp(event.clientY,rect.top,rect.bottom);
  const offset=event.pointerType==='touch'&&state.inputMode==='draw'?38:0;
  const point=svgPointAt(x,clamp(fingerY-offset,rect.top,rect.bottom));
  const rawPressure=event.pointerType==='pen'?event.pressure:.5;
  return{
    point:{x:point.x,y:point.y,p:rawPressure},
    finger:svgPointAt(x,fingerY),
    pointerType:event.pointerType
  };
}

function ensureTrackpadPosition(){
  if(!state.trackpadPosition){
    state.trackpadPosition={
      x:clamp(state.view.x+state.view.width/2,0,VIEW_W),
      y:clamp(state.view.y+state.view.height/2,0,VIEW_H)
    };
  }
  return state.trackpadPosition;
}

function trackpadPoints(fingerX=null,fingerY=null){
  const pos=ensureTrackpadPosition();
  const finger=fingerX!==null&&fingerY!==null?svgPointAt(fingerX,fingerY):{x:pos.x,y:pos.y};
  return{point:{x:pos.x,y:pos.y,p:.5},finger,pointerType:'trackpad',touching:fingerX!==null&&fingerY!==null};
}

function brushPreview(){
  const mode=state.quickHover?.mode||state.mode;
  const color=state.quickHover?.color||ui.color.value;
  const size=state.quickHover?.size||+ui.size.value;
  const cursor=state.cursor;
  if(!cursor){ui.brushCursor.setAttribute('display','none');return}
  const point=cursor.point;
  const gridMode=mode==='pixel'||mode==='fill';
  const isTrackpad=cursor.pointerType==='trackpad';
  const penDown=state.precisionDragLock||!!state.trackpadGesture?.drawing||state.erasing;
  const center=gridMode
    ?{x:Math.floor(point.x/GRID)*GRID+GRID/2,y:Math.floor(point.y/GRID)*GRID+GRID/2}
    :point;
  ui.brushCursor.setAttribute('transform','translate('+center.x+' '+center.y+')');
  ui.brushCursor.setAttribute('display','');
  ui.brushTether.setAttribute('x1','0');ui.brushTether.setAttribute('y1','0');
  const tether=(cursor.pointerType==='touch'&&state.inputMode==='draw')||(isTrackpad&&cursor.touching);
  ui.brushTether.setAttribute('x2',tether?cursor.finger.x-center.x:0);
  ui.brushTether.setAttribute('y2',tether?cursor.finger.y-center.y:0);
  ui.brushTether.setAttribute('display',tether?'':'none');
  ui.brushCross.setAttribute('display',isTrackpad?'':'none');
  ui.brushCross.setAttribute('stroke',penDown?'#d9534f':'#252822');
  if(gridMode){
    ui.brushLine.setAttribute('display','none');
    ui.brushPixel.setAttribute('display','');
    ui.brushPixel.setAttribute('x',-GRID/2);ui.brushPixel.setAttribute('y',-GRID/2);
    ui.brushPixel.setAttribute('width',GRID);ui.brushPixel.setAttribute('height',GRID);
    ui.brushPixel.setAttribute('fill',color);ui.brushPixel.setAttribute('fill-opacity',mode==='fill'?'.35':(penDown?'.4':'.2'));
    ui.brushPixel.setAttribute('stroke',penDown?'#d9534f':color);ui.brushPixel.setAttribute('stroke-width',penDown?'2.2':'1.5');
    ui.brushPixel.removeAttribute('stroke-dasharray');
  }else if(mode==='eraser'){
    ui.brushPixel.setAttribute('display','none');
    ui.brushLine.setAttribute('display','');
    ui.brushLine.setAttribute('r',Math.max(8,size*1.8));
    ui.brushLine.setAttribute('fill','#ffffff');ui.brushLine.setAttribute('fill-opacity',penDown?'.65':'.45');
    ui.brushLine.setAttribute('stroke','#d9534f');ui.brushLine.setAttribute('stroke-width',penDown?'2.4':'1.6');
    ui.brushLine.setAttribute('stroke-dasharray','3 2');
  }else{
    ui.brushPixel.setAttribute('display','none');
    ui.brushLine.setAttribute('display','');
    ui.brushLine.setAttribute('r',Math.max(isTrackpad?3.2:.8,size/2));
    ui.brushLine.setAttribute('fill',color);ui.brushLine.setAttribute('fill-opacity',penDown?'.85':'.22');
    ui.brushLine.setAttribute('stroke',penDown?'#d9534f':color);ui.brushLine.setAttribute('stroke-width',penDown?'2':'1.4');
    ui.brushLine.removeAttribute('stroke-dasharray');
  }
}

function updateBrush(event){
  clearTimeout(state.cursorTimer);
  state.cursor=brushPoints(event);
  brushPreview();
}

function scheduleCursorHide(){
  if(state.inputMode==='trackpad')return; // Persistent nib stays visible
  clearTimeout(state.cursorTimer);
  state.cursorTimer=setTimeout(()=>{state.cursor=null;brushPreview()},1400);
}

function clearPendingTrackpadTap(){
  clearTimeout(state.trackpadTapTimer);
  state.trackpadTapTimer=0;
  state.trackpadPendingTap=null;
}

function setDragLock(on){
  if(state.inputMode!=='trackpad')setInputMode('trackpad');
  const next=!!on;
  if(next===state.precisionDragLock)return;
  clearPendingTrackpadTap();
  const pos=ensureTrackpadPosition();
  if(next){
    if(state.mode==='fill'){
      floodFillPixels(pos);
      refreshQuickTools();brushPreview();
      return;
    }
    state.precisionDragLock=true;
    if(state.mode==='eraser'){
      state.erasing=true;state.eraseChanged=false;
      eraseAt(pos);
    }else{
      createStroke({x:pos.x,y:pos.y,p:.5},{pointerId:'drag-lock',pointerType:'trackpad',pressure:.5});
      revealStroke();
    }
    say('Pen locked down · lift & drag anywhere to continue stroke',2600);
  }else{
    state.precisionDragLock=false;
    if(state.mode==='eraser'){
      state.erasing=false;
      if(state.eraseChanged){render({rebuildStrip:true});scheduleAutosave()}
    }else if(state.activeStroke){
      finishStroke();
    }
    say('Pen released · nib stays right here',1800);
  }
  state.cursor=trackpadPoints();
  refreshQuickTools();brushPreview();
}

function modeLabel(mode){
  if(mode==='pixel')return 'Pixel';
  if(mode==='eraser')return 'Erase';
  if(mode==='fill')return 'Fill';
  return 'Line';
}

function setMode(mode){
  state.mode=['pixel','eraser','fill'].includes(mode)?mode:'line';
  ui.grid.setAttribute('display',state.mode==='pixel'||state.mode==='fill'?'':'none');
  refreshQuickTools();
  brushPreview();
}

function setInputMode(mode){
  state.inputMode=mode==='trackpad'?'trackpad':'draw';
  clearTimeout(state.cursorTimer);
  clearTimeout(state.trackpadTimer);state.trackpadGesture=null;
  clearPendingTrackpadTap();
  state.trackpadTouching=false;
  if(state.precisionDragLock){
    state.precisionDragLock=false;
    if(state.activeStroke)finishStroke();
    state.erasing=false;
  }
  if(state.inputMode==='trackpad'){
    ensureTrackpadPosition();
    state.cursor=trackpadPoints();
  }else{
    state.cursor=null;
  }
  refreshQuickTools();brushPreview();
  scheduleAutosave();
  say(state.inputMode==='trackpad'
    ?'Pointer: drag to aim · tap+drag to draw · or toggle Pen down'
    :'Direct draw: drag to draw · hold canvas for quick tools');
}

function refreshQuickTools(){
  ui.brushName.textContent=modeLabel(state.mode);
  ui.brushSwatch.style.background=state.mode==='eraser'?'#fff':ui.color.value;
  ui.brushSwatch.style.borderColor=state.mode==='eraser'?'#d9534f':'#7c877e';
  ui.brushWidth.hidden=state.mode==='pixel'||state.mode==='fill';
  ui.brushWidth.textContent=ui.size.value;
  ui.brushButton.setAttribute('aria-expanded',String(state.quickMenuOpen));
  ui.inputModeButton.textContent=state.inputMode==='trackpad'?'Pointer':'Draw';
  ui.inputModeButton.setAttribute('aria-pressed',String(state.inputMode==='trackpad'));
  ui.dragLockButton.hidden=state.inputMode!=='trackpad';
  ui.dragLockButton.textContent=state.precisionDragLock?'Release':'Pen down';
  ui.dragLockButton.setAttribute('aria-pressed',String(state.precisionDragLock));
  for(const button of ui.quickTools.querySelectorAll('[data-quick-mode]'))
    button.setAttribute('aria-pressed',String(button.dataset.quickMode===state.mode));
  for(const button of ui.quickTools.querySelectorAll('[data-quick-color]'))
    button.setAttribute('aria-pressed',String(button.dataset.quickColor.toLowerCase()===ui.color.value.toLowerCase()));
  $('#quickSizeRow').hidden=state.mode==='pixel'||state.mode==='fill';
  ui.sizeValue.value=ui.sizeValue.textContent=ui.size.value;
  ui.pointerSpeed.value=state.pointerSpeed;
  ui.pointerSpeedValue.value=ui.pointerSpeedValue.textContent=state.pointerSpeed+'×';
  ui.pointerSpeedRow.hidden=state.inputMode!=='trackpad';
  ui.quickSnap.setAttribute('aria-pressed',String(state.snapEnabled));
  ui.quickSymmetry.setAttribute('aria-pressed',String(state.symmetry));
  ui.quickFlip.setAttribute('aria-pressed',String(state.flipped));
}

function showQuickTools(x,y,placement='above'){
  const width=248,height=230,margin=8;
  ui.quickTools.style.left=clamp(x-width/2,margin,innerWidth-width-margin)+'px';
  const top=placement==='below'?y+10:y-height-18;
  ui.quickTools.style.top=clamp(top,margin,innerHeight-height-margin)+'px';
  ui.quickTools.hidden=false;state.quickMenuOpen=true;refreshQuickTools();
}

function closeQuickTools(){
  state.quickMenuOpen=false;state.quickMenuPointerId=null;state.quickHover=null;
  for(const button of ui.quickTools.querySelectorAll('[data-hover]'))button.removeAttribute('data-hover');
  ui.quickTools.hidden=true;refreshQuickTools();brushPreview();
}

function quickActionAt(x,y){
  return document.elementFromPoint(x,y)?.closest?.('[data-quick-mode],[data-quick-color]')||null;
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

/* ---------- Smart QuickShape (line / angle lock / ellipse / rectangle) ---------- */

function detectQuickShape(points){
  if(points.length<5)return null;
  const first=points[0],last=points[points.length-1];
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,perimeter=0;
  for(let i=0;i<points.length;i++){
    const p=points[i];
    if(p.x<minX)minX=p.x;if(p.x>maxX)maxX=p.x;
    if(p.y<minY)minY=p.y;if(p.y>maxY)maxY=p.y;
    if(i>0)perimeter+=Math.hypot(p.x-points[i-1].x,p.y-points[i-1].y);
  }
  const w=maxX-minX,h=maxY-minY;
  const chord=Math.hypot(last.x-first.x,last.y-first.y);

  // Straight line (with gentle 0° / 45° / 90° snap)
  if(chord>=38){
    let maxDev=0;
    for(const p of points){
      maxDev=Math.max(maxDev,Math.abs((last.x-first.x)*(first.y-p.y)-(first.x-p.x)*(last.y-first.y))/chord);
    }
    if(maxDev<=Math.max(5,chord*.065)){
      let endX=last.x,endY=last.y;
      const angle=Math.atan2(last.y-first.y,last.x-first.x);
      const deg=angle*180/Math.PI;
      const snapDeg=Math.round(deg/45)*45;
      if(Math.abs(deg-snapDeg)<=6){
        const rad=snapDeg*Math.PI/180;
        endX=first.x+Math.cos(rad)*chord;
        endY=first.y+Math.sin(rad)*chord;
      }
      const p1={x:first.x,y:first.y,p:.5},p2={x:endX,y:endY,p:.5};
      return {label:'Line snapped',d:`M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`,points:[p1,p2]};
    }
  }

  // Closed shapes: ellipse/circle or rectangle
  if(w>=28&&h>=28&&chord<=Math.max(32,perimeter*.16)){
    const cx=(minX+maxX)/2,cy=(minY+maxY)/2;
    let rx=w/2,ry=h/2;
    let ellErr=0,rectErr=0;
    for(const p of points){
      const nd=Math.hypot((p.x-cx)/rx,(p.y-cy)/ry);
      ellErr+=Math.abs(nd-1);
      const dEdge=Math.min(Math.abs(p.x-minX),Math.abs(maxX-p.x),Math.abs(p.y-minY),Math.abs(maxY-p.y));
      rectErr+=dEdge/Math.min(rx,ry);
    }
    ellErr/=points.length;
    rectErr/=points.length;
    if(ellErr<.18&&ellErr<=rectErr*1.05){
      const isCircle=Math.abs(rx-ry)/Math.max(rx,ry)<.14;
      if(isCircle){const r=(rx+ry)/2;rx=ry=r}
      const d=`M ${(cx-rx).toFixed(1)} ${cy.toFixed(1)} A ${rx.toFixed(1)} ${ry.toFixed(1)} 0 1 0 ${(cx+rx).toFixed(1)} ${cy.toFixed(1)} A ${rx.toFixed(1)} ${ry.toFixed(1)} 0 1 0 ${(cx-rx).toFixed(1)} ${cy.toFixed(1)} Z`;
      return {label:isCircle?'Circle snapped':'Ellipse snapped',d,points:null};
    }
    if(rectErr<.16){
      const d=`M ${minX.toFixed(1)} ${minY.toFixed(1)} L ${maxX.toFixed(1)} ${minY.toFixed(1)} L ${maxX.toFixed(1)} ${maxY.toFixed(1)} L ${minX.toFixed(1)} ${maxY.toFixed(1)} Z`;
      return {label:'Rectangle snapped',d,points:null};
    }
  }
  return null;
}

function scheduleLineSnap(pointerId,stroke){
  clearTimeout(state.snapTimer);
  if(!state.snapEnabled||stroke.kind!=='line')return;
  const candidate=detectQuickShape(stroke.points);
  if(!candidate)return;
  state.snapTimer=setTimeout(()=>{
    if(state.activeStroke!==stroke||state.activePointerId!==pointerId)return;
    state.snapPreview={pointerId,d:stroke.d,points:stroke.points.slice(),mirrorD:state.mirrorStroke?.d||null};
    stroke.d=candidate.d;
    ui.current.setAttribute('d',stroke.d);
    if(state.mirrorStroke){
      const mirrorCand=detectQuickShape(state.mirrorStroke.points);
      if(mirrorCand){
        state.mirrorStroke.d=mirrorCand.d;
        ui.currentMirror.setAttribute('d',mirrorCand.d);
      }
    }
    say(candidate.label+' · lift to keep or keep moving to undo',1800);
  },430);
}

/* ---------- Pixel helpers & bucket fill ---------- */

function addPixel(stroke,point){
  const x=Math.floor(point.x/GRID)*GRID,y=Math.floor(point.y/GRID)*GRID;
  if(x<0||y<0||x>=VIEW_W||y>=VIEW_H)return false;
  const key=x+','+y;
  if(stroke.cells.has(key))return false;
  stroke.cells.add(key);
  stroke.d=makePixelPath(stroke.cells);
  return true;
}

function floodFillPixels(point){
  const sx=Math.floor(point.x/GRID),sy=Math.floor(point.y/GRID);
  if(sx<0||sy<0||sx>=COLS||sy>=ROWS)return;
  const board=new Map();
  for(const stroke of currentStrokes()){
    if(stroke.kind!=='pixel')continue;
    for(const key of parsePixelCells(stroke.d))board.set(key,stroke.color.toLowerCase());
  }
  const startKey=(sx*GRID)+','+(sy*GRID);
  const target=board.get(startKey)||null;
  const fillColor=ui.color.value.toLowerCase();
  if(target===fillColor)return;

  const visited=new Set([startKey]);
  const queue=[[sx,sy]];
  const filled=new Set();
  while(queue.length){
    const [gx,gy]=queue.pop();
    const key=(gx*GRID)+','+(gy*GRID);
    filled.add(key);
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const nx=gx+dx,ny=gy+dy;
      if(nx<0||ny<0||nx>=COLS||ny>=ROWS)continue;
      const nKey=(nx*GRID)+','+(ny*GRID);
      if(visited.has(nKey))continue;
      if((board.get(nKey)||null)!==target)continue;
      visited.add(nKey);
      queue.push([nx,ny]);
    }
  }
  if(!filled.size)return;
  pushHistory();
  currentStrokes().push({kind:'pixel',d:makePixelPath(filled),color:ui.color.value});
  if(state.symmetry){
    const mirrored=new Set();
    for(const key of filled){
      const [x,y]=key.split(',').map(Number);
      const mx=VIEW_W-GRID-x;
      if(mx>=0&&mx<VIEW_W)mirrored.add(mx+','+y);
    }
    currentStrokes().push({kind:'pixel',d:makePixelPath(mirrored),color:ui.color.value});
  }
  render({rebuildStrip:true});
  scheduleAutosave();
}

/* ---------- Eraser ---------- */

function eraseAt(point){
  const strokes=currentStrokes();
  if(!strokes.length)return;
  const radius=Math.max(8,+ui.size.value*1.8);
  const pathEls=[...ui.lines.children];
  const samples=[[0,0],[radius,0],[-radius,0],[0,radius],[0,-radius],[radius*.7,radius*.7],[-radius*.7,radius*.7],[radius*.7,-radius*.7],[-radius*.7,-radius*.7]];
  const toRemove=new Set();
  let modified=false;

  const gx=Math.floor(point.x/GRID)*GRID,gy=Math.floor(point.y/GRID)*GRID;
  const cellKey=gx+','+gy;

  for(let i=strokes.length-1;i>=0;i--){
    const stroke=strokes[i];
    if(stroke.kind==='pixel'){
      const cells=parsePixelCells(stroke.d);
      if(cells.has(cellKey)){
        if(!state.eraseChanged){pushHistory();state.eraseChanged=true}
        cells.delete(cellKey);
        if(cells.size===0)toRemove.add(i);
        else stroke.d=makePixelPath(cells);
        modified=true;
      }
      continue;
    }
    const el=pathEls[i];
    if(!el)continue;
    let hit=false;
    for(const [ox,oy] of samples){
      const pt=ui.svg.createSVGPoint();
      pt.x=point.x+ox;pt.y=point.y+oy;
      if(stroke.kind==='ribbon'?el.isPointInFill?.(pt):el.isPointInStroke?.(pt)){
        hit=true;break;
      }
    }
    if(hit){
      if(!state.eraseChanged){pushHistory();state.eraseChanged=true}
      toRemove.add(i);
      modified=true;
    }
  }
  if(modified){
    for(const idx of [...toRemove].sort((a,b)=>b-a))strokes.splice(idx,1);
    render({rebuildStrip:false});
  }
}

/* ---------- Stroke lifecycle ---------- */

function createStroke(point,event){
  clearTimeout(state.snapTimer);state.snapPreview=null;
  state.activePointerId=event.pointerId;
  const isPenPressure=event.pointerType==='pen'&&state.pressureEnabled&&event.pressure>0;
  const make=pt=>state.mode==='pixel'
    ?{kind:'pixel',cells:new Set(),d:'',color:ui.color.value}
    :isPenPressure
      ?{kind:'ribbon',points:[pt],d:makeRibbonPath([pt],+ui.size.value),color:ui.color.value,width:+ui.size.value}
      :{kind:'line',points:[pt],d:makeStrokePath([pt]),color:ui.color.value,width:+ui.size.value};
  state.activeStroke=make(point);
  state.mirrorStroke=state.symmetry?make(mirrorPoint(point)):null;
  if(state.mode==='pixel'){
    addPixel(state.activeStroke,point);
    if(state.mirrorStroke)addPixel(state.mirrorStroke,mirrorPoint(point));
  }
  state.strokeVisible=false;
}

function revealStroke(){
  if(!state.activeStroke||state.strokeVisible)return;
  state.strokeVisible=true;
  ui.current.setAttribute('display','');
  applyStroke(ui.current,state.activeStroke);
  if(state.mirrorStroke){
    ui.currentMirror.setAttribute('display','');
    applyStroke(ui.currentMirror,state.mirrorStroke);
  }
  ui.empty.hidden=true;
}

function updateActiveStrokePoints(stroke,mirror,point){
  if(stroke.kind==='pixel'){
    addPixel(stroke,point);
    if(mirror)addPixel(mirror,mirrorPoint(point));
    return;
  }
  const last=stroke.points[stroke.points.length-1];
  if(Math.hypot(point.x-last.x,point.y-last.y)<.35)return;
  stroke.points.push(point);
  if(mirror)mirror.points.push(mirrorPoint(point));
  if(stroke.kind==='ribbon'){
    stroke.d=makeRibbonPath(stroke.points,stroke.width);
    if(mirror)mirror.d=makeRibbonPath(mirror.points,mirror.width);
  }else{
    stroke.d=makeStrokePath(stroke.points);
    if(mirror)mirror.d=makeStrokePath(mirror.points);
  }
}

function finishStroke(){
  clearTimeout(state.snapTimer);state.snapPreview=null;
  const active=state.activeStroke;
  if(!active)return;
  const mirror=state.mirrorStroke;
  pushHistory();
  const {cells,points,...stroke}=active;
  currentStrokes().push(stroke);
  if(mirror){
    const {cells:mc,points:mp,...mStroke}=mirror;
    currentStrokes().push(mStroke);
  }
  state.activeStroke=null;state.mirrorStroke=null;
  state.activePointerId=null;state.strokeVisible=false;
  ui.current.setAttribute('display','none');
  ui.currentMirror.setAttribute('display','none');
  render({rebuildStrip:true});
  scheduleAutosave();
}

function cancelActiveStroke(){
  clearTimeout(state.longPressTimer);clearTimeout(state.snapTimer);
  state.snapPreview=null;state.pendingDraw=null;
  state.activeStroke=null;state.mirrorStroke=null;
  state.activePointerId=null;state.strokeVisible=false;
  ui.current.setAttribute('display','none');
  ui.currentMirror.setAttribute('display','none');
}

/* ---------- Touch pinch & trackpad gestures ---------- */

function beginGesture(){
  const [a,b]=[...state.pointers.values()];
  const rect=ui.svg.getBoundingClientRect();
  const center={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  state.gesture={view:{...state.view},rect,center,distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)),moved:false};
  clearTimeout(state.trackpadTimer);state.trackpadGesture=null;
  clearPendingTrackpadTap();
  state.trackpadTouching=false;
  if(!state.precisionDragLock){
    cancelActiveStroke();
    state.erasing=false;
  }
  if(state.quickMenuOpen)closeQuickTools();
  state.suppressDraw=true;
}

function commitTrackpadTap(event){
  const pos=ensureTrackpadPosition();
  const pt={x:pos.x,y:pos.y,p:.5};
  if(state.mode==='fill')floodFillPixels(pt);
  else if(state.mode==='eraser'){
    state.eraseChanged=false;eraseAt(pt);
    if(state.eraseChanged){render({rebuildStrip:true});scheduleAutosave()}
  }else{
    createStroke(pt,event||{pointerId:'tap',pointerType:'trackpad',pressure:.5});
    revealStroke();finishStroke();
  }
}

function startTrackpadStroke(g,event){
  if(g.drawing)return;
  g.drawing=true;
  const pos=ensureTrackpadPosition();
  const pt={x:pos.x,y:pos.y,p:.5};
  if(state.mode==='fill'){floodFillPixels(pt);return}
  if(state.mode==='eraser'){state.erasing=true;state.eraseChanged=false;eraseAt(pt);return}
  createStroke(pt,event);
  revealStroke();
}

function beginTrackpadGesture(event){
  const pos=ensureTrackpadPosition();
  const now=Date.now();
  const prev=state.trackpadPendingTap;
  const second=!!prev&&now-prev.time<=TAP_GAP_MS&&
    Math.hypot(pos.x-prev.x,pos.y-prev.y)<TAP_SLOP_PX*(state.view.width/Math.max(1,ui.svg.getBoundingClientRect().width)+1);
  if(prev){
    if(!second)commitTrackpadTap(prev.event);
    clearPendingTrackpadTap();
  }
  const g={
    pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,
    lastX:event.clientX,lastY:event.clientY,
    moved:false,secondTap:second,drawing:state.precisionDragLock
  };
  state.trackpadGesture=g;
  state.trackpadTouching=true;
  state.cursor=trackpadPoints(event.clientX,event.clientY);
  brushPreview();
  if(!state.precisionDragLock&&!second){
    state.trackpadTimer=setTimeout(()=>{
      if(state.trackpadGesture!==g||g.moved)return;
      startTrackpadStroke(g,event);
      brushPreview();
      say('Pen down · move to draw · lift to keep nib here',1700);
    },380);
  }
}

function moveTrackpadGesture(event){
  const g=state.trackpadGesture;
  if(!g||g.pointerId!==event.pointerId)return;
  const dx=event.clientX-g.lastX,dy=event.clientY-g.lastY;
  g.lastX=event.clientX;g.lastY=event.clientY;
  const dist=Math.hypot(event.clientX-g.startX,event.clientY-g.startY);
  if(!g.moved&&dist>TAP_SLOP_PX){
    g.moved=true;clearTimeout(state.trackpadTimer);
  }
  if(g.secondTap&&!g.drawing&&g.moved){
    // Exact RE.Microsoft trick: commit pen-down at the persistent cursor BEFORE any drag move.
    startTrackpadStroke(g,event);
    say('Drawing from nib · lift to release',1600);
  }
  if(!g.secondTap||g.drawing||state.precisionDragLock){
    if(g.moved){
      const rect=ui.svg.getBoundingClientRect();
      const scaleX=state.view.width/Math.max(1,rect.width);
      const scaleY=state.view.height/Math.max(1,rect.height);
      const flipX=state.flipped?-1:1;
      const pos=ensureTrackpadPosition();
      state.trackpadPosition={
        x:clamp(pos.x+dx*state.pointerSpeed*scaleX*flipX,0,VIEW_W),
        y:clamp(pos.y+dy*state.pointerSpeed*scaleY,0,VIEW_H)
      };
    }
  }
  state.cursor=trackpadPoints(event.clientX,event.clientY);
  brushPreview();
  if(!g.drawing)return;
  if(state.mode==='eraser'){eraseAt(state.cursor.point);return}
  const stroke=state.activeStroke;
  if(!stroke)return;
  if(state.snapPreview?.pointerId===stroke.pointerId){
    stroke.points=state.snapPreview.points;stroke.d=state.snapPreview.d;
    state.snapPreview=null;
  }
  updateActiveStrokePoints(stroke,state.mirrorStroke,state.cursor.point);
  revealStroke();
  ui.current.setAttribute('d',stroke.d);
  if(state.mirrorStroke)ui.currentMirror.setAttribute('d',state.mirrorStroke.d);
  if(!state.precisionDragLock)scheduleLineSnap(event.pointerId,stroke);
}

function endTrackpadGesture(event){
  const g=state.trackpadGesture;
  if(!g||g.pointerId!==event.pointerId)return false;
  clearTimeout(state.trackpadTimer);state.trackpadGesture=null;
  state.trackpadTouching=false;
  if(event.type==='pointercancel'){
    clearPendingTrackpadTap();
    if(!state.precisionDragLock){
      cancelActiveStroke();
      state.erasing=false;
    }
  }else if(state.precisionDragLock){
    // Keep stroke open and nib right here so next touch continues seamlessly!
    if(state.mode==='eraser'&&state.eraseChanged)render({rebuildStrip:false});
  }else if(g.drawing){
    if(state.mode==='eraser'){
      state.erasing=false;
      if(state.eraseChanged){render({rebuildStrip:true});scheduleAutosave()}
    }else{
      finishStroke();
    }
  }else if(g.secondTap&&!g.moved){
    // Double-tap on the nib places a mark immediately
    commitTrackpadTap(event);
  }else if(!g.moved){
    // Defer single tap by TAP_GAP_MS so a fast tap-then-drag can grab the nib cleanly
    const pos=ensureTrackpadPosition();
    const pending={x:pos.x,y:pos.y,time:Date.now(),event};
    state.trackpadPendingTap=pending;
    state.trackpadTapTimer=setTimeout(()=>{
      if(state.trackpadPendingTap!==pending)return;
      clearPendingTrackpadTap();
      commitTrackpadTap(pending.event);
    },TAP_GAP_MS);
  }
  state.cursor=trackpadPoints();
  brushPreview();
  return true;
}

/* ---------- Main pointer handlers ---------- */

function pointerDown(event){
  if(event.pointerType==='mouse'&&event.button===1){
    event.preventDefault();
    ui.svg.setPointerCapture(event.pointerId);
    state.panning={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,view:{...state.view}};
    return;
  }
  if(event.pointerType==='mouse'&&state.spaceHeld&&event.button===0){
    event.preventDefault();
    ui.svg.setPointerCapture(event.pointerId);
    state.panning={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,view:{...state.view}};
    return;
  }
  if(event.pointerType==='mouse'&&event.button!==0)return;
  stopPlayback();
  if(state.quickMenuOpen)closeQuickTools();
  event.preventDefault();
  ui.svg.setPointerCapture(event.pointerId);
  state.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  if(state.pointers.size>=2){if(state.pointers.size===2)beginGesture();return}
  if(state.suppressDraw)return;
  if(state.inputMode==='trackpad'){
    beginTrackpadGesture(event);return;
  }
  const points=brushPoints(event);
  updateBrush(event);
  if(state.mode==='fill'){
    floodFillPixels(points.point);
    return;
  }
  if(state.mode==='eraser'){
    state.erasing=true;state.eraseChanged=false;state.activePointerId=event.pointerId;
    eraseAt(points.point);
    return;
  }
  createStroke(points.point,event);
  state.pendingDraw={pointerId:event.pointerId,x:event.clientX,y:event.clientY};
  const pointerId=event.pointerId,x=event.clientX,y=event.clientY;
  state.longPressTimer=setTimeout(()=>{
    if(state.pendingDraw?.pointerId!==pointerId||state.gesture)return;
    cancelActiveStroke();
    state.quickMenuPointerId=pointerId;showQuickTools(x,y);
  },500);
}

function pointerMove(event){
  if(state.panning?.pointerId===event.pointerId){
    const rect=ui.svg.getBoundingClientRect();
    const dx=(event.clientX-state.panning.startX)/rect.width*state.panning.view.width*(state.flipped?-1:1);
    const dy=(event.clientY-state.panning.startY)/rect.height*state.panning.view.height;
    setView({
      x:state.panning.view.x-dx,
      y:state.panning.view.y-dy,
      width:state.panning.view.width,
      height:state.panning.view.height
    });
    return;
  }
  if(state.pointers.has(event.pointerId)){
    state.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  }
  if(state.inputMode==='trackpad'&&state.trackpadGesture?.pointerId===event.pointerId){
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
    const width=clamp(state.gesture.view.width/factor,120,1400),height=width*(VIEW_H/VIEW_W);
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
  if(state.erasing&&state.activePointerId===event.pointerId){
    eraseAt(brushPoints(event).point);
    return;
  }
  if(state.pendingDraw?.pointerId===event.pointerId){
    const moved=Math.hypot(event.clientX-state.pendingDraw.x,event.clientY-state.pendingDraw.y);
    if(moved<=8)return;
    clearTimeout(state.longPressTimer);state.pendingDraw=null;
    revealStroke();
  }
  if(state.activePointerId!==event.pointerId)return;
  const stroke=state.activeStroke;
  if(!stroke)return;
  if(state.snapPreview?.pointerId===event.pointerId){
    stroke.points=state.snapPreview.points;stroke.d=state.snapPreview.d;
    if(state.mirrorStroke&&state.snapPreview.mirrorD)state.mirrorStroke.d=state.snapPreview.mirrorD;
    state.snapPreview=null;
  }
  const samples=event.getCoalescedEvents?.();
  for(const sample of (samples?.length?samples:[event])){
    updateActiveStrokePoints(stroke,state.mirrorStroke,brushPoints(sample).point);
  }
  ui.current.setAttribute('d',stroke.d);
  if(state.mirrorStroke)ui.currentMirror.setAttribute('d',state.mirrorStroke.d);
  scheduleLineSnap(event.pointerId,stroke);
}

function pointerEnd(event){
  if(state.panning?.pointerId===event.pointerId){state.panning=null;return}
  const wasGesture=!!state.gesture||state.suppressDraw;
  state.pointers.delete(event.pointerId);
  if(!wasGesture&&state.inputMode==='trackpad'&&endTrackpadGesture(event))return;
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
        state.cursor=trackpadPoints();
        brushPreview();
      }
      if(event.type==='pointerup'&&state.inputMode==='trackpad'&&gesture&&!gesture.moved)
        showQuickTools(gesture.center.x,gesture.center.y);
    }
    return;
  }
  if(state.erasing&&state.activePointerId===event.pointerId){
    state.erasing=false;state.activePointerId=null;
    if(state.eraseChanged){render({rebuildStrip:true});scheduleAutosave()}
    scheduleCursorHide();return;
  }
  if(event.type==='pointercancel'){
    cancelActiveStroke();scheduleCursorHide();return;
  }
  if(state.pendingDraw?.pointerId===event.pointerId){
    clearTimeout(state.longPressTimer);state.pendingDraw=null;revealStroke();
  }
  if(state.activePointerId===event.pointerId)finishStroke();
  scheduleCursorHide();
}

function handleWheel(event){
  event.preventDefault();
  const rect=ui.svg.getBoundingClientRect();
  const factor=event.deltaY<0?1.12:1/1.12;
  const newW=clamp(state.view.width/factor,120,1400);
  const newH=newW*(VIEW_H/VIEW_W);
  const relX=state.flipped?1-(event.clientX-rect.left)/rect.width:(event.clientX-rect.left)/rect.width;
  const relY=(event.clientY-rect.top)/rect.height;
  const anchorX=state.view.x+relX*state.view.width;
  const anchorY=state.view.y+relY*state.view.height;
  setView({x:anchorX-relX*newW,y:anchorY-relY*newH,width:newW,height:newH});
}

/* ---------- Animation frames & playback ---------- */

function addFrame(strokes=[],hold=1){
  pushHistory();
  state.frames.splice(state.frameIndex+1,0,{strokes,hold});
  state.frameIndex=state.frameIndex+1;
  render({rebuildStrip:true});
  scheduleAutosave();
}

function duplicateFrame(){
  const copy=currentStrokes().map(stroke=>({...stroke}));
  addFrame(copy,currentFrame().hold||1);
  say('Frame duplicated');
}

function deleteFrame(){
  stopPlayback();
  if(state.frames.length<2)return;
  pushHistory();
  state.frames.splice(state.frameIndex,1);
  state.frameIndex=Math.min(state.frameIndex,state.frames.length-1);
  render({rebuildStrip:true});
  scheduleAutosave();
  say('Frame deleted');
}

function moveFrame(delta){
  const target=state.frameIndex+delta;
  if(target<0||target>=state.frames.length)return;
  stopPlayback();
  pushHistory();
  const [item]=state.frames.splice(state.frameIndex,1);
  state.frames.splice(target,0,item);
  state.frameIndex=target;
  render({rebuildStrip:true});
  scheduleAutosave();
}

function cycleHold(){
  pushHistory();
  const next=((currentFrame().hold||1)%3)+1;
  currentFrame().hold=next;
  render({rebuildStrip:true});
  scheduleAutosave();
  say('Frame hold set to '+next+'×');
}

function cycleOnion(){
  state.onionMode=(state.onionMode+1)%3;
  const labels=['Onion: Off','Onion: Prev','Onion: Prev+Next'];
  ui.onion.textContent=labels[state.onionMode];
  ui.onion.setAttribute('aria-pressed',String(state.onionMode>0));
  render({rebuildStrip:false});
  scheduleAutosave();
}

function tick(){
  if(state.playHoldLeft>1){state.playHoldLeft--;return}
  if(state.pingPong){
    let next=state.frameIndex+state.playDir;
    if(next>=state.frames.length){state.playDir=-1;next=state.frames.length-2}
    else if(next<0){state.playDir=1;next=1}
    state.frameIndex=clamp(next,0,state.frames.length-1);
  }else{
    state.frameIndex=(state.frameIndex+1)%state.frames.length;
  }
  state.playHoldLeft=clamp(currentFrame().hold||1,1,3);
  render({rebuildStrip:false});
}

function startPlayback(){
  state.playing=true;
  state.playDir=1;
  state.playHoldLeft=clamp(currentFrame().hold||1,1,3);
  ui.play.textContent='Ⅱ Pause';
  ui.play.setAttribute('aria-pressed','true');
  state.playTimer=setInterval(tick,1000/(+ui.fps.value));
}

/* ---------- Project serialization ---------- */

function projectData(){
  return{
    format:'trace.trace.project',
    version:2,
    picture:state.selectedUrl,
    pictureName:state.selectedName,
    mode:state.mode,
    settings:{
      color:ui.color.value,
      lineWidth:+ui.size.value,
      fps:+ui.fps.value,
      onion:state.onionMode>0,
      onionMode:state.onionMode,
      pingPong:state.pingPong,
      guideVisible:state.guideVisible,
      opacity:+ui.opacity.value,
      gridMode:state.gridMode,
      symmetry:state.symmetry,
      snapEnabled:state.snapEnabled,
      pressureEnabled:state.pressureEnabled,
      flipped:state.flipped,
      inputMode:state.inputMode
    },
    frames:cloneFrames()
  };
}

function validProject(project){
  if(project?.format!=='trace.trace.project')return false;
  if(project.version!==1&&project.version!==2)return false;
  const pic=project.picture;
  const picOk=typeof pic==='string'&&(pic===''||/^https:\/\//i.test(pic)||/^data:image\//i.test(pic));
  if(!picOk||!Array.isArray(project.frames)||!project.frames.length)return false;
  return project.frames.every(frame=>
    Array.isArray(frame.strokes)&&frame.strokes.every(stroke=>
      (stroke.kind==='line'||stroke.kind==='pixel'||stroke.kind==='ribbon')&&
      typeof stroke.d==='string'&&/^#[0-9a-f]{6}$/i.test(stroke.color)&&
      (stroke.kind!=='line'||Number.isFinite(stroke.width))
    )
  );
}

function loadProject(project,{silent=false}={}){
  if(!validProject(project))throw Error('That file is not a supported Trace project.');
  stopPlayback();
  state.selectedUrl=project.picture||'';
  state.selectedName=project.pictureName||(state.selectedUrl?'Reference':'Blank canvas');
  state.frames=project.frames.map(frame=>({
    hold:clamp(Number(frame.hold)||1,1,3),
    strokes:frame.strokes.map(stroke=>({...stroke}))
  }));
  state.frameIndex=0;
  cancelActiveStroke();
  const s=project.settings||{};
  setMode(project.mode||'line');
  ui.color.value=/^#[0-9a-f]{6}$/i.test(s.color)?s.color:'#202622';
  ui.size.value=Number.isFinite(s.lineWidth)?clamp(s.lineWidth,1,24):4;
  ui.fps.value=Number.isFinite(s.fps)?clamp(s.fps,1,16):6;
  ui.fpsValue.value=ui.fpsValue.textContent=ui.fps.value;
  ui.opacity.value=Number.isFinite(s.opacity)?clamp(s.opacity,5,100):40;
  state.onionMode=Number.isInteger(s.onionMode)?clamp(s.onionMode,0,2):(s.onion?1:0);
  ui.onion.textContent=['Onion: Off','Onion: Prev','Onion: Prev+Next'][state.onionMode];
  ui.onion.setAttribute('aria-pressed',String(state.onionMode>0));
  state.pingPong=!!s.pingPong;
  ui.pingPong.textContent=state.pingPong?'Ping-pong':'Loop';
  ui.pingPong.setAttribute('aria-pressed',String(state.pingPong));
  setGridMode(s.gridMode||'none');
  setSymmetry(!!s.symmetry);
  setSnap(s.snapEnabled!==false);
  setPressure(s.pressureEnabled!==false);
  setFlipped(!!s.flipped);
  if(s.inputMode==='trackpad')state.inputMode='trackpad';
  else state.inputMode='draw';
  ui.image.setAttribute('href',state.selectedUrl);
  setView({x:0,y:0,width:VIEW_W,height:VIEW_H});
  setGuide(s.guideVisible!==false&&!!state.selectedUrl);
  refreshQuickTools();brushPreview();
  render({rebuildStrip:true});
  if(!silent)say('Project opened · '+state.frames.length+' frame'+(state.frames.length===1?'':'s'));
}

/* ---------- Exports (SVG / PNG / Sprite sheet / WebM) ---------- */

function download(name,content,type='image/svg+xml'){
  const link=document.createElement('a');
  const blob=content instanceof Blob?content:new Blob([content],{type});
  link.href=URL.createObjectURL(blob);link.download=name;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),1500);
}

function svgRoot(width=VIEW_W,height=VIEW_H){
  const root=document.createElementNS(NS,'svg');
  root.setAttribute('xmlns',NS);
  root.setAttribute('viewBox','0 0 '+width+' '+height);
  root.setAttribute('width',width);root.setAttribute('height',height);
  return root;
}

async function embeddedReference(){
  if(!state.selectedUrl)return null;
  if(state.selectedUrl.startsWith('data:'))return state.selectedUrl;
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

async function renderSvgToCanvas(svgEl,width,height,bgColor=null){
  const xml=new XMLSerializer().serializeToString(svgEl);
  const blob=new Blob([xml],{type:'image/svg+xml;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  try{
    const img=new Image();
    img.decoding='async';
    await new Promise((resolve,reject)=>{
      img.onload=resolve;img.onerror=reject;img.src=url;
    });
    const canvas=document.createElement('canvas');
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d');
    if(bgColor){ctx.fillStyle=bgColor;ctx.fillRect(0,0,width,height)}
    ctx.drawImage(img,0,0,width,height);
    return canvas;
  }finally{
    URL.revokeObjectURL(url);
  }
}

async function buildFrameSvg(frame,includeReference=true){
  const out=svgRoot();
  if(includeReference&&state.selectedUrl&&state.guideVisible){
    try{
      const href=await embeddedReference();
      if(href){
        const ref=document.createElementNS(NS,'image');
        for(const [k,v] of Object.entries({href,x:0,y:0,width:VIEW_W,height:VIEW_H,preserveAspectRatio:'xMidYMid meet',opacity:+ui.opacity.value/100}))
          ref.setAttribute(k,v);
        out.append(ref);
      }
    }catch{}
  }
  for(const stroke of frame.strokes){
    const path=document.createElementNS(NS,'path');
    applyStroke(path,stroke);out.append(path);
  }
  return out;
}

async function exportFrameSvg(){
  say('Preparing frame SVG…');
  const out=await buildFrameSvg(currentFrame(),true);
  download('trace-frame-'+(state.frameIndex+1)+'.svg',new XMLSerializer().serializeToString(out));
  say('Frame SVG downloaded');
}

async function exportFramePng(){
  say('Rendering frame PNG…');
  try{
    const out=await buildFrameSvg(currentFrame(),true);
    const canvas=await renderSvgToCanvas(out,VIEW_W*2,VIEW_H*2,'#ffffff');
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    download('trace-frame-'+(state.frameIndex+1)+'.png',blob,'image/png');
    say('Frame PNG downloaded (2000×1400)');
  }catch{
    say('Could not export PNG. Try SVG instead.');
  }
}

function buildSpriteSheetSvg(){
  const out=svgRoot(VIEW_W*state.frames.length,VIEW_H);
  state.frames.forEach((frame,index)=>{
    const group=document.createElementNS(NS,'g');
    group.setAttribute('transform','translate('+(index*VIEW_W)+' 0)');
    for(const stroke of frame.strokes){
      const path=document.createElementNS(NS,'path');
      applyStroke(path,stroke);group.append(path);
    }
    out.append(group);
  });
  return out;
}

function exportSpriteSheetSvg(){
  const out=buildSpriteSheetSvg();
  download('trace-sprite-sheet.svg',new XMLSerializer().serializeToString(out));
  say(state.frames.length+'-frame sprite sheet SVG downloaded');
}

async function exportSpriteSheetPng(){
  say('Rendering sprite sheet PNG…');
  try{
    const out=buildSpriteSheetSvg();
    const canvas=await renderSvgToCanvas(out,VIEW_W*state.frames.length,VIEW_H,null);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    download('trace-sprite-sheet.png',blob,'image/png');
    say(state.frames.length+'-frame transparent PNG sprite sheet downloaded');
  }catch{
    say('Could not render sprite sheet PNG.');
  }
}

async function exportWebm(){
  if(typeof MediaRecorder==='undefined'){say('WebM export is not supported in this browser.');return}
  if(state.frames.length<2){say('Add at least 2 frames to export an animation.');return}
  say('Recording animation WebM…');
  try{
    const canvas=document.createElement('canvas');
    canvas.width=VIEW_W;canvas.height=VIEW_H;
    const ctx=canvas.getContext('2d');
    const rendered=await Promise.all(state.frames.map(async frame=>{
      const svg=await buildFrameSvg(frame,false);
      return await renderSvgToCanvas(svg,VIEW_W,VIEW_H,'#ffffff');
    }));
    const sequence=[];
    state.frames.forEach((frame,i)=>{
      const hold=clamp(frame.hold||1,1,3);
      for(let h=0;h<hold;h++)sequence.push(rendered[i]);
    });
    if(state.pingPong&&sequence.length>2){
      for(let i=sequence.length-2;i>0;i--)sequence.push(sequence[i]);
    }
    const fps=+ui.fps.value;
    const stream=canvas.captureStream(fps);
    const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(m=>MediaRecorder.isTypeSupported(m))||'video/webm';
    const recorder=new MediaRecorder(stream,{mimeType:mime});
    const chunks=[];
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    const done=new Promise(resolve=>{recorder.onstop=resolve});
    recorder.start();
    const frameMs=1000/fps;
    for(const frameCanvas of sequence){
      ctx.drawImage(frameCanvas,0,0);
      await new Promise(r=>setTimeout(r,frameMs));
    }
    recorder.stop();
    await done;
    const blob=new Blob(chunks,{type:'video/webm'});
    download('trace-animation.webm',blob,'video/webm');
    say('Animation WebM downloaded');
  }catch{
    say('Could not record WebM in this browser.');
  }
}

function exportProject(){
  download('trace-project.trace.json',JSON.stringify(projectData()),'application/json');
  say('Editable project saved');
}

async function importProject(file){
  try{
    pushHistory();
    loadProject(JSON.parse(await file.text()));
    scheduleAutosave();
  }catch(error){
    say(error.message||'Could not open that project file.');
  }
}

/* ---------- Event wiring ---------- */

ui.picker.addEventListener('change',()=>{
  const name=ui.picker.selectedOptions[0]?.textContent||'Blank canvas';
  choosePicture(ui.picker.value,name);
});
ui.opacity.addEventListener('input',()=>setGuide(state.guideVisible));
ui.guide.addEventListener('click',()=>{
  setGuide(!state.guideVisible);
  say(state.guideVisible?'Reference shown':'Reference hidden');
});
ui.brushButton.addEventListener('click',()=>{
  if(state.quickMenuOpen){closeQuickTools();return}
  const rect=ui.brushButton.getBoundingClientRect();
  showQuickTools(rect.left+rect.width/2,rect.bottom,'below');
});
ui.inputModeButton.addEventListener('click',()=>setInputMode(state.inputMode==='trackpad'?'draw':'trackpad'));
ui.dragLockButton.addEventListener('click',()=>setDragLock(!state.precisionDragLock));
ui.flipToggle.addEventListener('click',()=>{setFlipped(!state.flipped);$('#practiceMenu').open=false;say(state.flipped?'Canvas flipped · great for spotting proportions':'Canvas unflipped')});
ui.symmetryToggle.addEventListener('click',()=>{setSymmetry(!state.symmetry);$('#practiceMenu').open=false;say(state.symmetry?'Symmetry draw on':'Symmetry draw off')});
ui.snapToggle.addEventListener('click',()=>{setSnap(!state.snapEnabled);say(state.snapEnabled?'QuickShape snap on':'QuickShape snap off')});
ui.peekToggle.addEventListener('click',()=>{setPeek(!state.peek);$('#practiceMenu').open=false});
ui.pressureToggle.addEventListener('click',()=>{setPressure(!state.pressureEnabled);say(state.pressureEnabled?'Pen pressure on':'Pen pressure off')});
for(const btn of document.querySelectorAll('[data-grid]')){
  btn.addEventListener('click',()=>{setGridMode(btn.dataset.grid);$('#practiceMenu').open=false});
}

ui.svg.addEventListener('pointerdown',pointerDown);
ui.svg.addEventListener('pointermove',pointerMove);
ui.svg.addEventListener('pointerup',pointerEnd);
ui.svg.addEventListener('pointercancel',pointerEnd);
ui.svg.addEventListener('wheel',handleWheel,{passive:false});
ui.svg.addEventListener('pointerleave',event=>{
  if(event.pointerType==='mouse'&&state.inputMode!=='trackpad'&&!state.activeStroke&&!state.quickMenuOpen&&!state.erasing){
    state.cursor=null;brushPreview();
  }
});

ui.fit.addEventListener('click',()=>{setView({x:0,y:0,width:VIEW_W,height:VIEW_H});say('Reset zoom to 100%')});
ui.size.addEventListener('input',()=>{refreshQuickTools();brushPreview()});
ui.pointerSpeed.addEventListener('input',()=>{
  state.pointerSpeed=+ui.pointerSpeed.value;
  ui.pointerSpeedValue.value=ui.pointerSpeedValue.textContent=state.pointerSpeed+'×';
});
ui.color.addEventListener('input',()=>{refreshQuickTools();brushPreview()});
ui.undo.addEventListener('click',undo);
ui.redo.addEventListener('click',redo);
$('#clear').addEventListener('click',()=>{
  $('#fileMenu').open=false;
  if(!currentStrokes().length){say('Frame is already blank');return}
  pushHistory();
  currentFrame().strokes=[];
  render({rebuildStrip:true});
  scheduleAutosave();
  say('Frame cleared · Undo to restore');
});

$('#prev').addEventListener('click',()=>showFrame(state.frameIndex-1));
$('#next').addEventListener('click',()=>showFrame(state.frameIndex+1));
$('#addFrame').addEventListener('click',()=>{stopPlayback();addFrame();say('Blank frame added')});
$('#duplicate').addEventListener('click',duplicateFrame);
ui.moveLeft.addEventListener('click',()=>moveFrame(-1));
ui.moveRight.addEventListener('click',()=>moveFrame(1));
ui.deleteFrame.addEventListener('click',deleteFrame);
ui.holdBtn.addEventListener('click',cycleHold);
ui.onion.addEventListener('click',cycleOnion);
ui.pingPong.addEventListener('click',()=>{
  state.pingPong=!state.pingPong;
  ui.pingPong.textContent=state.pingPong?'Ping-pong':'Loop';
  ui.pingPong.setAttribute('aria-pressed',String(state.pingPong));
  scheduleAutosave();
});
ui.play.addEventListener('click',()=>{
  if(state.playing){stopPlayback();return}
  if(state.frames.length<2){say('Add or duplicate a frame to animate');return}
  startPlayback();
});
ui.fps.addEventListener('input',()=>{
  ui.fpsValue.value=ui.fpsValue.textContent=ui.fps.value;
  if(state.playing){clearInterval(state.playTimer);state.playTimer=setInterval(tick,1000/(+ui.fps.value))}
  scheduleAutosave();
});

$('#projectSave').addEventListener('click',exportProject);
$('#projectOpen').addEventListener('click',()=>{$('#fileMenu').open=false;$('#projectFile').click()});
$('#addLocalImage').addEventListener('click',()=>{$('#fileMenu').open=false;$('#imageFile').click()});
$('#save').addEventListener('click',()=>{$('#fileMenu').open=false;exportFrameSvg()});
$('#savePng').addEventListener('click',()=>{$('#fileMenu').open=false;exportFramePng()});
$('#sheet').addEventListener('click',()=>{$('#fileMenu').open=false;exportSpriteSheetSvg()});
$('#sheetPng').addEventListener('click',()=>{$('#fileMenu').open=false;exportSpriteSheetPng()});
$('#exportWebm').addEventListener('click',()=>{$('#fileMenu').open=false;exportWebm()});

$('#projectFile').addEventListener('change',event=>{
  const file=event.target.files[0];
  if(file)importProject(file);
  event.target.value='';
});
$('#imageFile').addEventListener('change',event=>{
  const file=event.target.files[0];
  if(file)loadLocalImageFile(file);
  event.target.value='';
});

ui.quickTools.addEventListener('click',event=>{
  if(event.target.closest('#quickClose')){closeQuickTools();return}
  const action=event.target.closest('[data-quick-mode],[data-quick-color]');
  if(action)applyQuickAction(action);
});
ui.quickSnap.addEventListener('click',()=>setSnap(!state.snapEnabled));
ui.quickSymmetry.addEventListener('click',()=>setSymmetry(!state.symmetry));
ui.quickFlip.addEventListener('click',()=>setFlipped(!state.flipped));

/* Drag & drop + clipboard paste */
let dragDepth=0;
document.addEventListener('dragenter',e=>{
  if(e.dataTransfer?.types?.includes('Files')){dragDepth++;ui.dropOverlay.hidden=false}
});
document.addEventListener('dragleave',()=>{
  dragDepth=Math.max(0,dragDepth-1);
  if(!dragDepth)ui.dropOverlay.hidden=true;
});
document.addEventListener('dragover',e=>{if(e.dataTransfer?.types?.includes('Files'))e.preventDefault()});
document.addEventListener('drop',e=>{
  if(!e.dataTransfer?.files?.length)return;
  e.preventDefault();dragDepth=0;ui.dropOverlay.hidden=true;
  const file=e.dataTransfer.files[0];
  if(/\.json$/i.test(file.name))importProject(file);
  else loadLocalImageFile(file);
});
document.addEventListener('paste',e=>{
  const items=[...(e.clipboardData?.items||[])];
  const imgItem=items.find(item=>item.type.startsWith('image/'));
  if(imgItem){
    const file=imgItem.getAsFile();
    if(file){e.preventDefault();loadLocalImageFile(file)}
  }
});

/* Keyboard shortcuts */
document.addEventListener('keydown',event=>{
  const tag=event.target?.tagName;
  if(tag==='INPUT'||tag==='SELECT'||tag==='TEXTAREA')return;
  const key=event.key.toLowerCase();
  if(key==='escape'){
    if(state.quickMenuOpen)closeQuickTools();
    $('#fileMenu').open=false;$('#practiceMenu').open=false;
    return;
  }
  if((event.metaKey||event.ctrlKey)&&key==='z'){
    event.preventDefault();
    if(event.shiftKey)redo();else undo();
    return;
  }
  if((event.metaKey||event.ctrlKey)&&key==='y'){
    event.preventDefault();redo();return;
  }
  if(event.metaKey||event.ctrlKey||event.altKey)return;
  if(key===' '){
    event.preventDefault();
    state.spaceHeld=true;
    if(!event.repeat&&state.frames.length>1){
      if(state.playing)stopPlayback();else startPlayback();
    }
    return;
  }
  if(key==='b'){setMode('line');say('Line brush')}
  else if(key==='p'){setMode('pixel');say('Pixel brush')}
  else if(key==='e'){setMode('eraser');say('Eraser')}
  else if(key==='f'){setMode('fill');say('Pixel bucket fill')}
  else if(key==='g'){setGuide(!state.guideVisible)}
  else if(key==='l'){setDragLock(!state.precisionDragLock)}
  else if(key==='m'){setFlipped(!state.flipped);say(state.flipped?'Canvas flipped':'Canvas unflipped')}
  else if(key==='['){ui.size.value=clamp(+ui.size.value-1,1,24);refreshQuickTools();brushPreview()}
  else if(key===']'){ui.size.value=clamp(+ui.size.value+1,1,24);refreshQuickTools();brushPreview()}
  else if(event.key==='ArrowLeft'&&state.frames.length>1){event.preventDefault();showFrame(state.frameIndex-1)}
  else if(event.key==='ArrowRight'&&state.frames.length>1){event.preventDefault();showFrame(state.frameIndex+1)}
});
document.addEventListener('keyup',event=>{if(event.key===' ')state.spaceHeld=false});

document.addEventListener('pointerdown',event=>{
  if(state.quickMenuOpen&&!ui.quickTools.contains(event.target)&&!ui.brushButton.contains(event.target))closeQuickTools();
  const fileMenu=$('#fileMenu');
  if(fileMenu.open&&!fileMenu.contains(event.target))fileMenu.open=false;
  const practiceMenu=$('#practiceMenu');
  if(practiceMenu.open&&!practiceMenu.contains(event.target))practiceMenu.open=false;
});

/* Boot: restore autosave if present, keep blank canvas ready */
try{
  const saved=localStorage.getItem(AUTOSAVE_KEY);
  if(saved){
    const parsed=JSON.parse(saved);
    if(validProject(parsed)&&(parsed.frames.some(f=>f.strokes.length>0)||parsed.frames.length>1)){
      loadProject(parsed,{silent:true});
      say('Restored your last session');
    }
  }
}catch{}

render({rebuildStrip:true});
refreshQuickTools();
listPictures();
window.__TRACE_APP_READY__=true;
window.__TRACE_RELEASE_PAINT__?.(window.__TRACE_RELEASE_STATE__);
})();
