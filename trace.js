(() => {
'use strict';

const NS='http://www.w3.org/2000/svg';
const VIEW_W=1000,VIEW_H=700,GRID=20;
const COLS=VIEW_W/GRID,ROWS=VIEW_H/GRID;
const MAX_HISTORY=60;
const AUTOSAVE_KEY='trace-trace.autosave.v2';
const SOURCE_ROOT=window.__TRACE_SOURCE_ROOT__||'./';
const $=s=>document.querySelector(s);

const BUILTIN_PICTURES=[
  {label:'Greenhouse Corner',file:'Study.Greenhouse_Corner.svg'},
  {label:'Mechanical Bird',file:'Study.Mechanical_Bird.svg'},
  {label:'Moon Moth',file:'Study.Moon_Moth.svg'},
  {label:'Reference Sheet 1',file:'Gemini_Generated_Image_3e405b50a6565415.jpeg'},
  {label:'Reference Sheet 2',file:'Gemini_Generated_Image_3e405b50a6565415 2.jpeg'},
  {label:'Reference Sheet 3',file:'Gemini_Generated_Image_3e405b50a6565415 3.jpeg'},
  {label:'Reference Sheet 4',file:'Gemini_Generated_Image_3e405b50a6565415 4.jpeg'}
];

const ui={
  picker:$('#art'),paper:$('#paper'),svg:$('#drawing'),image:$('#reference'),
  grid:$('#grid'),sketchOverlay:$('#sketchOverlay'),thirdsOverlay:$('#thirdsOverlay'),
  symmetryGuide:$('#symmetryGuide'),ghostPrev:$('#ghostPrev'),ghostNext:$('#ghostNext'),
  lines:$('#lines'),current:$('#current'),currentMirror:$('#currentMirror'),
  empty:$('#empty'),peekBadge:$('#peekBadge'),dropOverlay:$('#dropOverlay'),
  brushCursor:$('#brushCursor'),brushTether:$('#brushTether'),brushCross:$('#brushCross'),
  brushLine:$('#brushLine'),brushPixel:$('#brushPixel'),
  quickTools:$('#quickTools'),brushButton:$('#brushButton'),brushName:$('#brushName'),
  brushSwatch:$('#brushSwatch'),brushWidth:$('#brushWidth'),
  penToggle:$('#penToggle'),pointerSpeed:$('#pointerSpeed'),pointerSpeedValue:$('#pointerSpeedValue'),
  status:$('#status'),color:$('#color'),size:$('#strokeSize'),sizeValue:$('#sizeValue'),
  fps:$('#fps'),fpsValue:$('#fpsValue'),opacity:$('#opacity'),
  guide:$('#guide'),onion:$('#onion'),pingPong:$('#pingPong'),play:$('#play'),
  holdBtn:$('#holdBtn'),frameCount:$('#frameCount'),filmstrip:$('#filmstrip'),
  undo:$('#undo'),redo:$('#redo'),fit:$('#fit'),mainMenu:$('#mainMenu'),
  flipToggle:$('#flipToggle'),symmetryToggle:$('#symmetryToggle'),
  snapToggle:$('#snapToggle'),peekToggle:$('#peekToggle'),pressureToggle:$('#pressureToggle'),
  quickSnap:$('#quickSnap'),quickSymmetry:$('#quickSymmetry'),quickFlip:$('#quickFlip'),
  moveLeft:$('#moveLeft'),moveRight:$('#moveRight'),deleteFrame:$('#deleteFrame'),
  animationControls:$('#animationControls')
};

const state={
  frames:[{strokes:[],hold:1}],frameIndex:0,
  selectedUrl:'',selectedName:'Blank canvas',
  mode:'line',pointerSpeed:.75,
  activeStroke:null,mirrorStroke:null,strokeVisible:false,
  view:{x:0,y:0,width:VIEW_W,height:VIEW_H},
  pointers:new Map(),gesture:null,panning:null,spaceHeld:false,suppressDraw:false,
  guideVisible:true,gridMode:'none',flipped:false,symmetry:false,
  snapEnabled:true,pressureEnabled:true,peek:false,
  onionMode:0,pingPong:false,playDir:1,playHoldLeft:1,playing:false,playTimer:0,
  statusTimer:0,autosaveTimer:0,
  activePointerId:null,snapTimer:0,snapPreview:null,erasing:false,eraseChanged:false,
  nib:{x:VIEW_W/2,y:VIEW_H/2},
  penLocked:false,touchGesture:null,holdTimer:0,lastTapTime:0,
  quickMenuOpen:false,quickHover:null,
  history:[],redoStack:[]
};

const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const currentFrame=()=>state.frames[state.frameIndex];
const currentStrokes=()=>currentFrame().strokes;
const hasAnyArt=()=>state.frames.some(f=>f.strokes.length>0);

function say(msg,ms=3000){
  clearTimeout(state.statusTimer);
  ui.status.textContent=msg;
  if(msg)state.statusTimer=setTimeout(()=>{if(ui.status.textContent===msg)ui.status.textContent=''},ms);
}

/* ---------- History & autosave ---------- */

function cloneFrames(frames=state.frames){
  return frames.map(f=>({
    hold:clamp(Number(f.hold)||1,1,3),
    strokes:f.strokes.map(({cells,points,...s})=>({...s}))
  }));
}

function pushHistory(){
  const snap=JSON.stringify({frames:cloneFrames(),frameIndex:state.frameIndex});
  if(state.history.length&&state.history[state.history.length-1]===snap)return;
  state.history.push(snap);
  if(state.history.length>MAX_HISTORY)state.history.shift();
  state.redoStack.length=0;
  updateHistoryButtons();
}

function updateHistoryButtons(){
  ui.undo.disabled=!state.history.length;
  ui.redo.disabled=!state.redoStack.length;
}

function restoreSnapshot(raw){
  stopPlayback();
  const s=JSON.parse(raw);
  state.frames=cloneFrames(s.frames);
  state.frameIndex=clamp(s.frameIndex,0,state.frames.length-1);
  render({rebuildStrip:true});
  scheduleAutosave();
}

function undo(){
  if(!state.history.length)return;
  state.redoStack.push(JSON.stringify({frames:cloneFrames(),frameIndex:state.frameIndex}));
  const prev=state.history.pop();
  updateHistoryButtons();
  restoreSnapshot(prev);
  say('Undone');
}

function redo(){
  if(!state.redoStack.length)return;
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
      const p=projectData();
      if(p.picture.startsWith('data:')&&p.picture.length>400_000)p.picture='';
      localStorage.setItem(AUTOSAVE_KEY,JSON.stringify(p));
    }catch{}
  },450);
}

/* ---------- Pictures (built-in instant list, zero API dependency) ---------- */

function assetUrl(file){
  return SOURCE_ROOT+encodeURIComponent(file);
}

function populatePictures(){
  const cur=ui.picker.value;
  ui.picker.replaceChildren(new Option('Blank canvas',''));
  for(const pic of BUILTIN_PICTURES){
    ui.picker.add(new Option(pic.label,assetUrl(pic.file)));
  }
  if(cur)ui.picker.value=cur;
}

function choosePicture(url,name){
  if(hasAnyArt()&&url!==state.selectedUrl)pushHistory();
  stopPlayback();
  state.selectedUrl=url||'';
  state.selectedName=name||'Blank canvas';
  ui.image.setAttribute('href',state.selectedUrl);
  setView({x:0,y:0,width:VIEW_W,height:VIEW_H});
  setGuide(!!state.selectedUrl);
  render({rebuildStrip:false});
  scheduleAutosave();
  say(state.selectedUrl?name+' loaded':'Blank canvas ready');
}

function loadLocalImageFile(file){
  if(!file||!file.type.startsWith('image/')){say('Choose an image or SVG file.');return}
  const reader=new FileReader();
  reader.onload=()=>{
    const dataUrl=String(reader.result);
    let opt=[...ui.picker.options].find(o=>o.dataset.local==='1'&&o.textContent===file.name);
    if(!opt){opt=new Option(file.name,dataUrl);opt.dataset.local='1';ui.picker.add(opt)}
    else opt.value=dataUrl;
    ui.picker.value=dataUrl;
    choosePicture(dataUrl,file.name);
  };
  reader.readAsDataURL(file);
}

/* ---------- View & guides ---------- */

function setView(view){
  const width=clamp(view.width,120,1400);
  const height=width*(VIEW_H/VIEW_W);
  const padX=VIEW_W*0.35,padY=VIEW_H*0.35;
  state.view={
    x:clamp(view.x,-padX,VIEW_W-width+padX),
    y:clamp(view.y,-padY,VIEW_H-height+padY),
    width,height
  };
  ui.svg.setAttribute('viewBox',[state.view.x,state.view.y,width,height].join(' '));
  ui.fit.textContent=Math.round((VIEW_W/width)*100)+'%';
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
  for(const b of document.querySelectorAll('[data-grid]'))b.setAttribute('aria-pressed',String(b.dataset.grid===state.gridMode));
  scheduleAutosave();
}

function setFlipped(on){
  state.flipped=!!on;
  ui.paper.classList.toggle('flipped',state.flipped);
  ui.flipToggle.setAttribute('aria-pressed',String(state.flipped));
  ui.quickFlip.setAttribute('aria-pressed',String(state.flipped));
  scheduleAutosave();
}

function setSymmetry(on){
  state.symmetry=!!on;
  ui.symmetryGuide.setAttribute('display',state.symmetry?'':'none');
  ui.symmetryToggle.setAttribute('aria-pressed',String(state.symmetry));
  ui.quickSymmetry.setAttribute('aria-pressed',String(state.symmetry));
  scheduleAutosave();
}

function setSnap(on){
  state.snapEnabled=!!on;
  ui.snapToggle.setAttribute('aria-pressed',String(state.snapEnabled));
  ui.quickSnap.setAttribute('aria-pressed',String(state.snapEnabled));
  scheduleAutosave();
}

function setPressure(on){
  state.pressureEnabled=!!on;
  ui.pressureToggle.setAttribute('aria-pressed',String(state.pressureEnabled));
  scheduleAutosave();
}

function setPeek(on){
  state.peek=!!on;
  ui.peekToggle.setAttribute('aria-pressed',String(state.peek));
  ui.peekBadge.hidden=!state.peek;
  ui.lines.setAttribute('display',state.peek?'none':'');
  ui.ghostPrev.setAttribute('display',!state.peek&&state.onionMode>=1&&state.frameIndex>0?'':'none');
  ui.ghostNext.setAttribute('display',!state.peek&&state.onionMode>=2&&state.frameIndex<state.frames.length-1?'':'none');
  ui.image.setAttribute('opacity',state.peek&&state.selectedUrl?'1':(state.guideVisible?String(+ui.opacity.value/100):'0'));
}

/* ---------- Stroke geometry & rendering ---------- */

function makeStrokePath(points){
  if(!points.length)return '';
  const f=points[0];
  let d=`M ${f.x.toFixed(1)} ${f.y.toFixed(1)}`;
  if(points.length===1)return d+` L ${f.x.toFixed(1)} ${f.y.toFixed(1)}`;
  for(let i=1;i<points.length-1;i++){
    const p=points[i],n=points[i+1];
    d+=` Q ${p.x.toFixed(1)} ${p.y.toFixed(1)} ${((p.x+n.x)/2).toFixed(1)} ${((p.y+n.y)/2).toFixed(1)}`;
  }
  const l=points[points.length-1];
  return d+` Q ${l.x.toFixed(1)} ${l.y.toFixed(1)} ${l.x.toFixed(1)} ${l.y.toFixed(1)}`;
}

function makeRibbonPath(points,baseWidth){
  if(points.length<2){
    const p=points[0]||{x:0,y:0},r=Math.max(.6,baseWidth*.45);
    return `M ${(p.x-r).toFixed(1)} ${p.y.toFixed(1)} a ${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(r*2).toFixed(1)} 0 a ${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(-r*2).toFixed(1)} 0 Z`;
  }
  const left=[],right=[];
  for(let i=0;i<points.length;i++){
    const prev=points[Math.max(0,i-1)],next=points[Math.min(points.length-1,i+1)];
    const dx=next.x-prev.x,dy=next.y-prev.y,len=Math.hypot(dx,dy)||1;
    const nx=-dy/len,ny=dx/len,r=Math.max(.55,baseWidth*clamp(points[i].p??.5,.12,1)*.85);
    left.push({x:points[i].x+nx*r,y:points[i].y+ny*r});
    right.push({x:points[i].x-nx*r,y:points[i].y-ny*r});
  }
  let d=`M ${left[0].x.toFixed(1)} ${left[0].y.toFixed(1)}`;
  for(let i=1;i<left.length;i++)d+=` L ${left[i].x.toFixed(1)} ${left[i].y.toFixed(1)}`;
  for(let i=right.length-1;i>=0;i--)d+=` L ${right[i].x.toFixed(1)} ${right[i].y.toFixed(1)}`;
  return d+' Z';
}

const mirrorPoint=p=>({x:VIEW_W-p.x,y:p.y,p:p.p});

function makePixelPath(cells){
  return [...cells].map(c=>{const[x,y]=c.split(',').map(Number);return `M${x} ${y}h${GRID}v${GRID}h-${GRID}Z`}).join('');
}

function parsePixelCells(d){
  const cells=new Set(),re=/M(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)h/g;
  let m;
  while((m=re.exec(d))!==null)cells.add(Math.round(Number(m[1]))+','+Math.round(Number(m[2])));
  return cells;
}

function applyStroke(el,stroke,overrideColor=null){
  const color=overrideColor||stroke.color;
  el.setAttribute('d',stroke.d);
  if(stroke.kind==='pixel'){
    el.setAttribute('stroke','none');el.setAttribute('fill',color);
    el.setAttribute('shape-rendering','crispEdges');return;
  }
  if(stroke.kind==='ribbon'){
    el.setAttribute('stroke','none');el.setAttribute('fill',color);
    el.removeAttribute('shape-rendering');return;
  }
  el.setAttribute('fill','none');el.setAttribute('stroke',color);
  el.setAttribute('stroke-width',stroke.width);
  el.setAttribute('stroke-linecap','round');el.setAttribute('stroke-linejoin','round');
  el.removeAttribute('shape-rendering');
}

function renderPaths(group,strokes,overrideColor=null){
  group.replaceChildren(...strokes.map(s=>{
    const el=document.createElementNS(NS,'path');
    applyStroke(el,s,overrideColor);return el;
  }));
}

function renderFilmstrip(){
  const frag=document.createDocumentFragment();
  state.frames.forEach((frame,i)=>{
    const btn=document.createElement('button');
    btn.type='button';btn.className='thumb';
    btn.setAttribute('aria-current',String(i===state.frameIndex));
    const mini=document.createElementNS(NS,'svg');
    mini.setAttribute('viewBox',`0 0 ${VIEW_W} ${VIEW_H}`);
    const bg=document.createElementNS(NS,'rect');
    bg.setAttribute('width',VIEW_W);bg.setAttribute('height',VIEW_H);bg.setAttribute('fill','#fff');
    mini.append(bg);
    for(const s of frame.strokes){const p=document.createElementNS(NS,'path');applyStroke(p,s);mini.append(p)}
    const num=document.createElement('span');num.className='thumb-num';num.textContent=String(i+1);
    btn.append(mini,num);
    if((frame.hold||1)>1){
      const h=document.createElement('span');h.className='thumb-hold';h.textContent=(frame.hold||1)+'×';btn.append(h);
    }
    btn.addEventListener('click',()=>showFrame(i));
    frag.append(btn);
  });
  ui.filmstrip.replaceChildren(frag);
}

function updateActiveThumb(){
  const thumbs=ui.filmstrip.querySelectorAll('.thumb');
  thumbs.forEach((b,i)=>b.setAttribute('aria-current',String(i===state.frameIndex)));
  thumbs[state.frameIndex]?.scrollIntoView?.({block:'nearest',inline:'nearest'});
}

function render({rebuildStrip=true}={}){
  renderPaths(ui.lines,currentStrokes());
  const prev=state.frames[state.frameIndex-1],next=state.frames[state.frameIndex+1];
  renderPaths(ui.ghostPrev,state.onionMode>=1&&prev?prev.strokes:[], '#d9534f');
  renderPaths(ui.ghostNext,state.onionMode>=2&&next?next.strokes:[], '#2a85a8');
  ui.ghostPrev.setAttribute('display',!state.peek&&state.onionMode>=1&&prev?'':'none');
  ui.ghostNext.setAttribute('display',!state.peek&&state.onionMode>=2&&next?'':'none');
  const multi=state.frames.length>1;
  ui.frameCount.textContent=`${state.frameIndex+1} / ${state.frames.length}`;
  ui.animationControls.hidden=!multi;
  ui.moveLeft.hidden=ui.moveRight.hidden=ui.deleteFrame.hidden=!multi;
  ui.moveLeft.disabled=state.frameIndex===0;
  ui.moveRight.disabled=state.frameIndex===state.frames.length-1;
  ui.holdBtn.textContent=(currentFrame().hold||1)+'×';
  ui.empty.hidden=!!state.selectedUrl||hasAnyArt();
  updateHistoryButtons();
  if(rebuildStrip)renderFilmstrip();
  updateActiveThumb();
}

function showFrame(index,{keepPlaying=false}={}){
  if(!keepPlaying)stopPlayback();
  state.frameIndex=clamp(index,0,state.frames.length-1);
  render({rebuildStrip:false});
}

/* ---------- Persistent nib cursor ---------- */

function svgPointAt(clientX,clientY){
  const pt=ui.svg.createSVGPoint();pt.x=clientX;pt.y=clientY;
  const ctm=ui.svg.getScreenCTM();
  return ctm?pt.matrixTransform(ctm.inverse()):{x:VIEW_W/2,y:VIEW_H/2};
}

function paintNib(fingerSvg=null){
  const mode=state.mode,color=ui.color.value,size=+ui.size.value;
  const penDown=state.penLocked||!!state.touchGesture?.drawing||state.erasing;
  const gridMode=mode==='pixel'||mode==='fill';
  const cx=gridMode?Math.floor(state.nib.x/GRID)*GRID+GRID/2:state.nib.x;
  const cy=gridMode?Math.floor(state.nib.y/GRID)*GRID+GRID/2:state.nib.y;
  ui.brushCursor.setAttribute('transform',`translate(${cx} ${cy})`);
  ui.brushCursor.setAttribute('display','');
  if(fingerSvg){
    ui.brushTether.setAttribute('x1','0');ui.brushTether.setAttribute('y1','0');
    ui.brushTether.setAttribute('x2',fingerSvg.x-cx);ui.brushTether.setAttribute('y2',fingerSvg.y-cy);
    ui.brushTether.setAttribute('display','');
  }else{
    ui.brushTether.setAttribute('display','none');
  }
  ui.brushCross.setAttribute('stroke',penDown?'#d9534f':'#252822');
  if(gridMode){
    ui.brushLine.setAttribute('display','none');
    ui.brushPixel.setAttribute('display','');
    ui.brushPixel.setAttribute('x',-GRID/2);ui.brushPixel.setAttribute('y',-GRID/2);
    ui.brushPixel.setAttribute('width',GRID);ui.brushPixel.setAttribute('height',GRID);
    ui.brushPixel.setAttribute('fill',color);ui.brushPixel.setAttribute('fill-opacity',penDown?'.42':'.2');
    ui.brushPixel.setAttribute('stroke',penDown?'#d9534f':color);
    ui.brushPixel.setAttribute('stroke-width',penDown?'2.2':'1.5');
    ui.brushPixel.removeAttribute('stroke-dasharray');
  }else if(mode==='eraser'){
    ui.brushPixel.setAttribute('display','none');
    ui.brushLine.setAttribute('display','');
    ui.brushLine.setAttribute('r',Math.max(8,size*1.8));
    ui.brushLine.setAttribute('fill','#fff');ui.brushLine.setAttribute('fill-opacity',penDown?'.7':'.45');
    ui.brushLine.setAttribute('stroke','#d9534f');
    ui.brushLine.setAttribute('stroke-width',penDown?'2.4':'1.6');
    ui.brushLine.setAttribute('stroke-dasharray','3 2');
  }else{
    ui.brushPixel.setAttribute('display','none');
    ui.brushLine.setAttribute('display','');
    ui.brushLine.setAttribute('r',Math.max(3.2,size/2));
    ui.brushLine.setAttribute('fill',color);ui.brushLine.setAttribute('fill-opacity',penDown?'.88':'.22');
    ui.brushLine.setAttribute('stroke',penDown?'#d9534f':color);
    ui.brushLine.setAttribute('stroke-width',penDown?'2':'1.4');
    ui.brushLine.removeAttribute('stroke-dasharray');
  }
}

/* ---------- Tools & QuickTools ---------- */

function setMode(mode){
  state.mode=['pixel','eraser','fill'].includes(mode)?mode:'line';
  ui.grid.setAttribute('display',state.mode==='pixel'||state.mode==='fill'?'':'none');
  refreshUI();paintNib();
}

function refreshUI(){
  const labels={line:'Line',pixel:'Pixel',eraser:'Erase',fill:'Fill'};
  ui.brushName.textContent=labels[state.mode];
  ui.brushSwatch.style.background=state.mode==='eraser'?'#fff':ui.color.value;
  ui.brushSwatch.style.borderColor=state.mode==='eraser'?'#d9534f':'#7c877e';
  ui.brushWidth.hidden=state.mode==='pixel'||state.mode==='fill';
  ui.brushWidth.textContent=ui.size.value;
  ui.brushButton.setAttribute('aria-expanded',String(state.quickMenuOpen));
  ui.penToggle.textContent=state.penLocked?'Drawing':'Pen up';
  ui.penToggle.setAttribute('aria-pressed',String(state.penLocked));
  for(const b of ui.quickTools.querySelectorAll('[data-quick-mode]'))
    b.setAttribute('aria-pressed',String(b.dataset.quickMode===state.mode));
  for(const b of ui.quickTools.querySelectorAll('[data-quick-color]'))
    b.setAttribute('aria-pressed',String(b.dataset.quickColor.toLowerCase()===ui.color.value.toLowerCase()));
  $('#quickSizeRow').hidden=state.mode==='pixel'||state.mode==='fill';
  ui.sizeValue.textContent=ui.size.value;
  ui.pointerSpeed.value=state.pointerSpeed;
  ui.pointerSpeedValue.textContent=state.pointerSpeed+'×';
  ui.quickSnap.setAttribute('aria-pressed',String(state.snapEnabled));
  ui.quickSymmetry.setAttribute('aria-pressed',String(state.symmetry));
  ui.quickFlip.setAttribute('aria-pressed',String(state.flipped));
}

function showQuickTools(x,y){
  const w=248,h=250,m=8;
  ui.quickTools.style.left=clamp(x-w/2,m,innerWidth-w-m)+'px';
  ui.quickTools.style.top=clamp(y+8,m,innerHeight-h-m)+'px';
  ui.quickTools.hidden=false;state.quickMenuOpen=true;refreshUI();
}
function closeQuickTools(){
  state.quickMenuOpen=false;ui.quickTools.hidden=true;refreshUI();
}

/* ---------- QuickShape snap ---------- */

function detectQuickShape(points){
  if(points.length<5)return null;
  const first=points[0],last=points[points.length-1];
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,perim=0;
  for(let i=0;i<points.length;i++){
    const p=points[i];
    if(p.x<minX)minX=p.x;if(p.x>maxX)maxX=p.x;
    if(p.y<minY)minY=p.y;if(p.y>maxY)maxY=p.y;
    if(i>0)perim+=Math.hypot(p.x-points[i-1].x,p.y-points[i-1].y);
  }
  const w=maxX-minX,h=maxY-minY,chord=Math.hypot(last.x-first.x,last.y-first.y);
  if(chord>=38){
    let dev=0;
    for(const p of points)dev=Math.max(dev,Math.abs((last.x-first.x)*(first.y-p.y)-(first.x-p.x)*(last.y-first.y))/chord);
    if(dev<=Math.max(5,chord*.065)){
      let ex=last.x,ey=last.y;
      const deg=Math.atan2(last.y-first.y,last.x-first.x)*180/Math.PI;
      const snapDeg=Math.round(deg/45)*45;
      if(Math.abs(deg-snapDeg)<=6){
        const rad=snapDeg*Math.PI/180;
        ex=first.x+Math.cos(rad)*chord;ey=first.y+Math.sin(rad)*chord;
      }
      return {label:'Line snapped',d:`M ${first.x.toFixed(1)} ${first.y.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)}`};
    }
  }
  if(w>=28&&h>=28&&chord<=Math.max(32,perim*.16)){
    const cx=(minX+maxX)/2,cy=(minY+maxY)/2;
    let rx=w/2,ry=h/2,ellErr=0,rectErr=0;
    for(const p of points){
      ellErr+=Math.abs(Math.hypot((p.x-cx)/rx,(p.y-cy)/ry)-1);
      rectErr+=Math.min(Math.abs(p.x-minX),Math.abs(maxX-p.x),Math.abs(p.y-minY),Math.abs(maxY-p.y))/Math.min(rx,ry);
    }
    ellErr/=points.length;rectErr/=points.length;
    if(ellErr<.18&&ellErr<=rectErr*1.05){
      const isCircle=Math.abs(rx-ry)/Math.max(rx,ry)<.14;
      if(isCircle)rx=ry=(rx+ry)/2;
      return {
        label:isCircle?'Circle snapped':'Ellipse snapped',
        d:`M ${(cx-rx).toFixed(1)} ${cy.toFixed(1)} A ${rx.toFixed(1)} ${ry.toFixed(1)} 0 1 0 ${(cx+rx).toFixed(1)} ${cy.toFixed(1)} A ${rx.toFixed(1)} ${ry.toFixed(1)} 0 1 0 ${(cx-rx).toFixed(1)} ${cy.toFixed(1)} Z`
      };
    }
    if(rectErr<.16){
      return {label:'Rectangle snapped',d:`M ${minX.toFixed(1)} ${minY.toFixed(1)} L ${maxX.toFixed(1)} ${minY.toFixed(1)} L ${maxX.toFixed(1)} ${maxY.toFixed(1)} L ${minX.toFixed(1)} ${maxY.toFixed(1)} Z`};
    }
  }
  return null;
}

function scheduleSnap(stroke){
  clearTimeout(state.snapTimer);
  if(!state.snapEnabled||state.penLocked||stroke.kind!=='line')return;
  const cand=detectQuickShape(stroke.points);
  if(!cand)return;
  state.snapTimer=setTimeout(()=>{
    if(state.activeStroke!==stroke)return;
    state.snapPreview={d:stroke.d,points:stroke.points.slice(),mirrorD:state.mirrorStroke?.d||null};
    stroke.d=cand.d;ui.current.setAttribute('d',stroke.d);
    if(state.mirrorStroke){
      const mc=detectQuickShape(state.mirrorStroke.points);
      if(mc){state.mirrorStroke.d=mc.d;ui.currentMirror.setAttribute('d',mc.d)}
    }
    say(cand.label,1500);
  },430);
}

/* ---------- Pixel fill & eraser ---------- */

function addPixel(stroke,pt){
  const x=Math.floor(pt.x/GRID)*GRID,y=Math.floor(pt.y/GRID)*GRID;
  if(x<0||y<0||x>=VIEW_W||y>=VIEW_H)return false;
  const k=x+','+y;
  if(stroke.cells.has(k))return false;
  stroke.cells.add(k);stroke.d=makePixelPath(stroke.cells);return true;
}

function floodFillAt(pt){
  const sx=Math.floor(pt.x/GRID),sy=Math.floor(pt.y/GRID);
  if(sx<0||sy<0||sx>=COLS||sy>=ROWS)return;
  const board=new Map();
  for(const s of currentStrokes())if(s.kind==='pixel')for(const k of parsePixelCells(s.d))board.set(k,s.color.toLowerCase());
  const startKey=(sx*GRID)+','+(sy*GRID),target=board.get(startKey)||null,fillColor=ui.color.value.toLowerCase();
  if(target===fillColor)return;
  const visited=new Set([startKey]),q=[[sx,sy]],filled=new Set();
  while(q.length){
    const[gx,gy]=q.pop();filled.add((gx*GRID)+','+(gy*GRID));
    for(const[dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const nx=gx+dx,ny=gy+dy;
      if(nx<0||ny<0||nx>=COLS||ny>=ROWS)continue;
      const nk=(nx*GRID)+','+(ny*GRID);
      if(visited.has(nk)||(board.get(nk)||null)!==target)continue;
      visited.add(nk);q.push([nx,ny]);
    }
  }
  if(!filled.size)return;
  pushHistory();
  currentStrokes().push({kind:'pixel',d:makePixelPath(filled),color:ui.color.value});
  if(state.symmetry){
    const mir=new Set();
    for(const k of filled){const[x,y]=k.split(',').map(Number);const mx=VIEW_W-GRID-x;if(mx>=0)mir.add(mx+','+y)}
    currentStrokes().push({kind:'pixel',d:makePixelPath(mir),color:ui.color.value});
  }
  render({rebuildStrip:true});scheduleAutosave();
}

function eraseAt(pt){
  const strokes=currentStrokes();if(!strokes.length)return;
  const r=Math.max(8,+ui.size.value*1.8),els=[...ui.lines.children];
  const samples=[[0,0],[r,0],[-r,0],[0,r],[0,-r],[r*.7,r*.7],[-r*.7,r*.7],[r*.7,-r*.7],[-r*.7,-r*.7]];
  const cellKey=(Math.floor(pt.x/GRID)*GRID)+','+(Math.floor(pt.y/GRID)*GRID);
  const remove=new Set();let changed=false;
  for(let i=strokes.length-1;i>=0;i--){
    const s=strokes[i];
    if(s.kind==='pixel'){
      const cells=parsePixelCells(s.d);
      if(cells.has(cellKey)){
        if(!state.eraseChanged){pushHistory();state.eraseChanged=true}
        cells.delete(cellKey);
        if(!cells.size)remove.add(i);else s.d=makePixelPath(cells);
        changed=true;
      }
      continue;
    }
    const el=els[i];if(!el)continue;
    let hit=false;
    for(const[ox,oy] of samples){
      const sp=ui.svg.createSVGPoint();sp.x=pt.x+ox;sp.y=pt.y+oy;
      if(s.kind==='ribbon'?el.isPointInFill?.(sp):el.isPointInStroke?.(sp)){hit=true;break}
    }
    if(hit){if(!state.eraseChanged){pushHistory();state.eraseChanged=true}remove.add(i);changed=true}
  }
  if(changed){
    for(const idx of [...remove].sort((a,b)=>b-a))strokes.splice(idx,1);
    render({rebuildStrip:false});
  }
}

/* ---------- Stroke lifecycle ---------- */

function createStroke(pt,isPen=false,pressure=.5){
  clearTimeout(state.snapTimer);state.snapPreview=null;
  const useRibbon=isPen&&state.pressureEnabled&&pressure>0;
  const make=p=>state.mode==='pixel'
    ?{kind:'pixel',cells:new Set(),d:'',color:ui.color.value}
    :useRibbon
      ?{kind:'ribbon',points:[p],d:makeRibbonPath([p],+ui.size.value),color:ui.color.value,width:+ui.size.value}
      :{kind:'line',points:[p],d:makeStrokePath([p]),color:ui.color.value,width:+ui.size.value};
  state.activeStroke=make(pt);
  state.mirrorStroke=state.symmetry?make(mirrorPoint(pt)):null;
  if(state.mode==='pixel'){
    addPixel(state.activeStroke,pt);
    if(state.mirrorStroke)addPixel(state.mirrorStroke,mirrorPoint(pt));
  }
  state.strokeVisible=true;
  ui.current.setAttribute('display','');
  applyStroke(ui.current,state.activeStroke);
  if(state.mirrorStroke){ui.currentMirror.setAttribute('display','');applyStroke(ui.currentMirror,state.mirrorStroke)}
  ui.empty.hidden=true;
}

function extendStroke(pt){
  const s=state.activeStroke,m=state.mirrorStroke;
  if(!s)return;
  if(state.snapPreview){
    s.points=state.snapPreview.points;s.d=state.snapPreview.d;
    if(m&&state.snapPreview.mirrorD)m.d=state.snapPreview.mirrorD;
    state.snapPreview=null;
  }
  if(s.kind==='pixel'){
    addPixel(s,pt);if(m)addPixel(m,mirrorPoint(pt));
  }else{
    const last=s.points[s.points.length-1];
    if(Math.hypot(pt.x-last.x,pt.y-last.y)<.35)return;
    s.points.push(pt);if(m)m.points.push(mirrorPoint(pt));
    if(s.kind==='ribbon'){
      s.d=makeRibbonPath(s.points,s.width);
      if(m)m.d=makeRibbonPath(m.points,m.width);
    }else{
      s.d=makeStrokePath(s.points);
      if(m)m.d=makeStrokePath(m.points);
    }
  }
  ui.current.setAttribute('d',s.d);
  if(m)ui.currentMirror.setAttribute('d',m.d);
  scheduleSnap(s);
}

function finishStroke(){
  clearTimeout(state.snapTimer);state.snapPreview=null;
  const s=state.activeStroke;if(!s)return;
  const m=state.mirrorStroke;
  pushHistory();
  const {cells,points,...clean}=s;
  currentStrokes().push(clean);
  if(m){const {cells:mc,points:mp,...mcClean}=m;currentStrokes().push(mcClean)}
  state.activeStroke=null;state.mirrorStroke=null;state.strokeVisible=false;
  ui.current.setAttribute('display','none');
  ui.currentMirror.setAttribute('display','none');
  render({rebuildStrip:true});
  scheduleAutosave();
}

function cancelStroke(){
  clearTimeout(state.snapTimer);state.snapPreview=null;
  state.activeStroke=null;state.mirrorStroke=null;state.strokeVisible=false;
  ui.current.setAttribute('display','none');
  ui.currentMirror.setAttribute('display','none');
}

function setPenLocked(on){
  const next=!!on;
  if(next===state.penLocked)return;
  if(next){
    if(state.mode==='fill'){floodFillAt(state.nib);return}
    state.penLocked=true;
    if(state.mode==='eraser'){state.erasing=true;state.eraseChanged=false;eraseAt(state.nib)}
    else createStroke({x:state.nib.x,y:state.nib.y,p:.5});
    say('Drawing · lift & slide anywhere to keep drawing');
  }else{
    state.penLocked=false;
    if(state.mode==='eraser'){
      state.erasing=false;
      if(state.eraseChanged){render({rebuildStrip:true});scheduleAutosave()}
    }else if(state.activeStroke){
      finishStroke();
    }
    say('Pen up · nib stays right here');
  }
  refreshUI();paintNib();
}

/* ---------- Unified Pointer / Touch Input ---------- */

function beginPinch(){
  const[a,b]=[...state.pointers.values()];
  const rect=ui.svg.getBoundingClientRect();
  state.gesture={view:{...state.view},rect,center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
  clearTimeout(state.holdTimer);
  state.touchGesture=null;
  if(!state.penLocked){cancelStroke();state.erasing=false}
  state.suppressDraw=true;
  if(state.quickMenuOpen)closeQuickTools();
}

function pointerDown(event){
  event.preventDefault();
  stopPlayback();
  if(state.quickMenuOpen)closeQuickTools();
  ui.svg.setPointerCapture?.(event.pointerId);

  // Middle-drag or Space+drag pans
  if(event.pointerType==='mouse'&&(event.button===1||(state.spaceHeld&&event.button===0))){
    state.panning={id:event.pointerId,sx:event.clientX,sy:event.clientY,view:{...state.view}};
    return;
  }

  state.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  if(state.pointers.size>=2){if(state.pointers.size===2)beginPinch();return}
  if(state.suppressDraw)return;

  // Touch uses persistent relative nib (zero occlusion, zero accidental dots!)
  if(event.pointerType==='touch'){
    const g={id:event.pointerId,sx:event.clientX,sy:event.clientY,lx:event.clientX,ly:event.clientY,moved:false,drawing:state.penLocked};
    state.touchGesture=g;
    paintNib(svgPointAt(event.clientX,event.clientY));
    if(!state.penLocked){
      clearTimeout(state.holdTimer);
      state.holdTimer=setTimeout(()=>{
        if(state.touchGesture!==g||g.moved)return;
        g.drawing=true;
        if(state.mode==='fill')floodFillAt(state.nib);
        else if(state.mode==='eraser'){state.erasing=true;state.eraseChanged=false;eraseAt(state.nib)}
        else createStroke({x:state.nib.x,y:state.nib.y,p:.5});
        paintNib(svgPointAt(g.lx,g.ly));
        say('Drawing · slide to draw · lift to stop',1500);
      },320);
    }
    return;
  }

  // Mouse / Apple Pencil draws directly where the tip touches
  if(event.pointerType==='mouse'&&event.button!==0)return;
  const pt=svgPointAt(event.clientX,event.clientY);
  state.nib={x:clamp(pt.x,0,VIEW_W),y:clamp(pt.y,0,VIEW_H)};
  state.activePointerId=event.pointerId;
  if(state.mode==='fill'){floodFillAt(state.nib);paintNib();return}
  if(state.mode==='eraser'){state.erasing=true;state.eraseChanged=false;eraseAt(state.nib);paintNib();return}
  createStroke({x:state.nib.x,y:state.nib.y,p:event.pointerType==='pen'?event.pressure:.5},event.pointerType==='pen',event.pressure);
  paintNib();
}

function pointerMove(event){
  if(state.panning?.id===event.pointerId){
    const rect=ui.svg.getBoundingClientRect();
    const dx=(event.clientX-state.panning.sx)/rect.width*state.panning.view.width*(state.flipped?-1:1);
    const dy=(event.clientY-state.panning.sy)/rect.height*state.panning.view.height;
    setView({x:state.panning.view.x-dx,y:state.panning.view.y-dy,width:state.panning.view.width,height:state.panning.view.height});
    return;
  }
  if(state.pointers.has(event.pointerId))state.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});

  if(state.gesture&&state.pointers.size>=2){
    const[a,b]=[...state.pointers.values()];
    const center={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
    const dist=Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
    const rect=state.gesture.rect,factor=dist/state.gesture.distance;
    const width=clamp(state.gesture.view.width/factor,120,1400),height=width*(VIEW_H/VIEW_W);
    const ax=state.gesture.view.x+(state.gesture.center.x-rect.left)/rect.width*state.gesture.view.width;
    const ay=state.gesture.view.y+(state.gesture.center.y-rect.top)/rect.height*state.gesture.view.height;
    setView({x:ax-(center.x-rect.left)/rect.width*width,y:ay-(center.y-rect.top)/rect.height*height,width,height});
    return;
  }

  // Touch relative nib motion
  if(event.pointerType==='touch'&&state.touchGesture?.id===event.pointerId){
    const g=state.touchGesture;
    const dx=event.clientX-g.lx,dy=event.clientY-g.ly;
    g.lx=event.clientX;g.ly=event.clientY;
    if(!g.moved&&Math.hypot(event.clientX-g.sx,event.clientY-g.sy)>6){
      g.moved=true;clearTimeout(state.holdTimer);
    }
    const rect=ui.svg.getBoundingClientRect();
    const scaleX=state.view.width/Math.max(1,rect.width);
    const scaleY=state.view.height/Math.max(1,rect.height);
    const flipX=state.flipped?-1:1;
    state.nib={
      x:clamp(state.nib.x+dx*state.pointerSpeed*scaleX*flipX,0,VIEW_W),
      y:clamp(state.nib.y+dy*state.pointerSpeed*scaleY,0,VIEW_H)
    };
    paintNib(svgPointAt(event.clientX,event.clientY));
    if(g.drawing){
      if(state.mode==='eraser')eraseAt(state.nib);
      else extendStroke({x:state.nib.x,y:state.nib.y,p:.5});
    }
    return;
  }

  // Mouse / Apple Pencil direct motion
  const pt=svgPointAt(event.clientX,event.clientY);
  state.nib={x:clamp(pt.x,0,VIEW_W),y:clamp(pt.y,0,VIEW_H)};
  paintNib();
  if(state.activePointerId!==event.pointerId)return;
  if(state.erasing){eraseAt(state.nib);return}
  const samples=event.getCoalescedEvents?.();
  for(const s of (samples?.length?samples:[event])){
    const sp=svgPointAt(s.clientX,s.clientY);
    extendStroke({x:clamp(sp.x,0,VIEW_W),y:clamp(sp.y,0,VIEW_H),p:s.pointerType==='pen'?s.pressure:.5});
  }
}

function pointerEnd(event){
  if(state.panning?.id===event.pointerId){state.panning=null;return}
  const wasGesture=!!state.gesture||state.suppressDraw;
  state.pointers.delete(event.pointerId);
  if(wasGesture){
    if(!state.pointers.size){state.gesture=null;state.suppressDraw=false;paintNib()}
    return;
  }

  if(event.pointerType==='touch'&&state.touchGesture?.id===event.pointerId){
    const g=state.touchGesture;
    clearTimeout(state.holdTimer);state.touchGesture=null;
    if(event.type==='pointercancel'){
      if(!state.penLocked){cancelStroke();state.erasing=false}
    }else if(state.penLocked){
      if(state.mode==='eraser'&&state.eraseChanged)render({rebuildStrip:false});
    }else if(g.drawing){
      if(state.mode==='eraser'){
        state.erasing=false;
        if(state.eraseChanged){render({rebuildStrip:true});scheduleAutosave()}
      }else finishStroke();
    }else if(!g.moved){
      // Only an intentional double-tap places a single dot (never a stray single tap!)
      const now=Date.now();
      if(now-state.lastTapTime<340){
        state.lastTapTime=0;
        if(state.mode==='fill')floodFillAt(state.nib);
        else if(state.mode==='eraser'){
          state.eraseChanged=false;eraseAt(state.nib);
          if(state.eraseChanged){render({rebuildStrip:true});scheduleAutosave()}
        }else{
          createStroke({x:state.nib.x,y:state.nib.y,p:.5});finishStroke();
        }
      }else{
        state.lastTapTime=now;
      }
    }
    paintNib();
    return;
  }

  if(state.activePointerId!==event.pointerId)return;
  state.activePointerId=null;
  if(state.erasing){
    state.erasing=false;
    if(state.eraseChanged){render({rebuildStrip:true});scheduleAutosave()}
  }else if(event.type==='pointercancel')cancelStroke();
  else finishStroke();
  paintNib();
}

function handleWheel(e){
  e.preventDefault();
  const rect=ui.svg.getBoundingClientRect();
  const factor=e.deltaY<0?1.12:1/1.12;
  const newW=clamp(state.view.width/factor,120,1400),newH=newW*(VIEW_H/VIEW_W);
  const relX=state.flipped?1-(e.clientX-rect.left)/rect.width:(e.clientX-rect.left)/rect.width;
  const relY=(e.clientY-rect.top)/rect.height;
  setView({x:state.view.x+relX*state.view.width-relX*newW,y:state.view.y+relY*state.view.height-relY*newH,width:newW,height:newH});
}

/* ---------- Animation ---------- */

function stopPlayback(){
  state.playing=false;state.playDir=1;state.playHoldLeft=1;clearInterval(state.playTimer);
  ui.play.textContent='▶ Play';ui.play.setAttribute('aria-pressed','false');
}

function addFrame(strokes=[],hold=1){
  pushHistory();state.frames.splice(state.frameIndex+1,0,{strokes,hold});
  state.frameIndex++;render({rebuildStrip:true});scheduleAutosave();
}
function duplicateFrame(){addFrame(currentStrokes().map(s=>({...s})),currentFrame().hold||1);say('Frame duplicated')}
function deleteFrame(){
  stopPlayback();if(state.frames.length<2)return;
  pushHistory();state.frames.splice(state.frameIndex,1);
  state.frameIndex=Math.min(state.frameIndex,state.frames.length-1);
  render({rebuildStrip:true});scheduleAutosave();
}
function moveFrame(d){
  const t=state.frameIndex+d;if(t<0||t>=state.frames.length)return;
  stopPlayback();pushHistory();
  const[it]=state.frames.splice(state.frameIndex,1);
  state.frames.splice(t,0,it);state.frameIndex=t;
  render({rebuildStrip:true});scheduleAutosave();
}
function cycleHold(){
  pushHistory();currentFrame().hold=((currentFrame().hold||1)%3)+1;
  render({rebuildStrip:true});scheduleAutosave();
}
function cycleOnion(){
  state.onionMode=(state.onionMode+1)%3;
  ui.onion.textContent=['Onion: Off','Onion: Prev','Onion: Prev+Next'][state.onionMode];
  ui.onion.setAttribute('aria-pressed',String(state.onionMode>0));
  render({rebuildStrip:false});scheduleAutosave();
}
function tick(){
  if(state.playHoldLeft>1){state.playHoldLeft--;return}
  if(state.pingPong){
    let n=state.frameIndex+state.playDir;
    if(n>=state.frames.length){state.playDir=-1;n=state.frames.length-2}
    else if(n<0){state.playDir=1;n=1}
    state.frameIndex=clamp(n,0,state.frames.length-1);
  }else state.frameIndex=(state.frameIndex+1)%state.frames.length;
  state.playHoldLeft=clamp(currentFrame().hold||1,1,3);
  render({rebuildStrip:false});
}
function startPlayback(){
  state.playing=true;state.playDir=1;state.playHoldLeft=clamp(currentFrame().hold||1,1,3);
  ui.play.textContent='Ⅱ Pause';ui.play.setAttribute('aria-pressed','true');
  state.playTimer=setInterval(tick,1000/(+ui.fps.value));
}

/* ---------- Project & exports ---------- */

function projectData(){
  return{
    format:'trace.trace.project',version:2,
    picture:state.selectedUrl,pictureName:state.selectedName,mode:state.mode,
    settings:{
      color:ui.color.value,lineWidth:+ui.size.value,fps:+ui.fps.value,
      onion:state.onionMode>0,onionMode:state.onionMode,pingPong:state.pingPong,
      guideVisible:state.guideVisible,opacity:+ui.opacity.value,gridMode:state.gridMode,
      symmetry:state.symmetry,snapEnabled:state.snapEnabled,pressureEnabled:state.pressureEnabled,
      flipped:state.flipped,pointerSpeed:state.pointerSpeed
    },
    frames:cloneFrames()
  };
}

function validProject(p){
  if(p?.format!=='trace.trace.project'||(p.version!==1&&p.version!==2))return false;
  const pic=p.picture;
  if(typeof pic!=='string'||!(pic===''||/^https:\/\//i.test(pic)||/^data:image\//i.test(pic)||pic.startsWith('./')))return false;
  return Array.isArray(p.frames)&&p.frames.length>0&&p.frames.every(f=>
    Array.isArray(f.strokes)&&f.strokes.every(s=>
      ['line','pixel','ribbon'].includes(s.kind)&&typeof s.d==='string'&&/^#[0-9a-f]{6}$/i.test(s.color)
    )
  );
}

function loadProject(p,{silent=false}={}){
  if(!validProject(p))throw Error('Unsupported Trace project file.');
  stopPlayback();
  state.selectedUrl=p.picture||'';
  state.selectedName=p.pictureName||(state.selectedUrl?'Reference':'Blank canvas');
  state.frames=p.frames.map(f=>({hold:clamp(Number(f.hold)||1,1,3),strokes:f.strokes.map(s=>({...s}))}));
  state.frameIndex=0;cancelStroke();
  const s=p.settings||{};
  setMode(p.mode||'line');
  ui.color.value=/^#[0-9a-f]{6}$/i.test(s.color)?s.color:'#202622';
  ui.size.value=Number.isFinite(s.lineWidth)?clamp(s.lineWidth,1,24):4;
  ui.fps.value=Number.isFinite(s.fps)?clamp(s.fps,1,16):6;
  ui.fpsValue.textContent=ui.fps.value;
  ui.opacity.value=Number.isFinite(s.opacity)?clamp(s.opacity,5,100):40;
  if(Number.isFinite(s.pointerSpeed))state.pointerSpeed=clamp(s.pointerSpeed,.25,1.75);
  state.onionMode=Number.isInteger(s.onionMode)?clamp(s.onionMode,0,2):(s.onion?1:0);
  ui.onion.textContent=['Onion: Off','Onion: Prev','Onion: Prev+Next'][state.onionMode];
  ui.onion.setAttribute('aria-pressed',String(state.onionMode>0));
  state.pingPong=!!s.pingPong;
  ui.pingPong.textContent=state.pingPong?'Ping-pong':'Loop';
  ui.pingPong.setAttribute('aria-pressed',String(state.pingPong));
  setGridMode(s.gridMode||'none');setSymmetry(!!s.symmetry);setSnap(s.snapEnabled!==false);
  setPressure(s.pressureEnabled!==false);setFlipped(!!s.flipped);
  ui.image.setAttribute('href',state.selectedUrl);
  if(state.selectedUrl)ui.picker.value=state.selectedUrl;
  setView({x:0,y:0,width:VIEW_W,height:VIEW_H});
  setGuide(s.guideVisible!==false&&!!state.selectedUrl);
  refreshUI();paintNib();render({rebuildStrip:true});
  if(!silent)say(`Opened · ${state.frames.length} frame${state.frames.length===1?'':'s'}`);
}

function download(name,content,type='image/svg+xml'){
  const a=document.createElement('a'),blob=content instanceof Blob?content:new Blob([content],{type});
  a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}

function svgRoot(w=VIEW_W,h=VIEW_H){
  const r=document.createElementNS(NS,'svg');
  r.setAttribute('xmlns',NS);r.setAttribute('viewBox',`0 0 ${w} ${h}`);
  r.setAttribute('width',w);r.setAttribute('height',h);return r;
}

async function embeddedReference(){
  if(!state.selectedUrl)return null;
  if(state.selectedUrl.startsWith('data:'))return state.selectedUrl;
  const res=await fetch(state.selectedUrl);if(!res.ok)throw Error();
  const blob=await res.blob();
  return await new Promise((res2,rej)=>{const fr=new FileReader();fr.onload=()=>res2(String(fr.result));fr.onerror=rej;fr.readAsDataURL(blob)});
}

async function svgToCanvas(svg,w,h,bg=null){
  const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml;charset=utf-8'}));
  try{
    const img=new Image();
    await new Promise((r,j)=>{img.onload=r;img.onerror=j;img.src=url});
    const c=document.createElement('canvas');c.width=w;c.height=h;
    const ctx=c.getContext('2d');if(bg){ctx.fillStyle=bg;ctx.fillRect(0,0,w,h)}ctx.drawImage(img,0,0,w,h);return c;
  }finally{URL.revokeObjectURL(url)}
}

async function buildFrameSvg(frame,withRef=true){
  const out=svgRoot();
  if(withRef&&state.selectedUrl&&state.guideVisible){
    try{
      const href=await embeddedReference();
      if(href){
        const ref=document.createElementNS(NS,'image');
        for(const[k,v] of Object.entries({href,x:0,y:0,width:VIEW_W,height:VIEW_H,preserveAspectRatio:'xMidYMid meet',opacity:+ui.opacity.value/100}))ref.setAttribute(k,v);
        out.append(ref);
      }
    }catch{}
  }
  for(const s of frame.strokes){const p=document.createElementNS(NS,'path');applyStroke(p,s);out.append(p)}
  return out;
}

async function exportFrameSvg(){
  download(`trace-frame-${state.frameIndex+1}.svg`,new XMLSerializer().serializeToString(await buildFrameSvg(currentFrame(),true)));
  say('Frame SVG downloaded');
}
async function exportFramePng(){
  try{
    const c=await svgToCanvas(await buildFrameSvg(currentFrame(),true),VIEW_W*2,VIEW_H*2,'#fff');
    download(`trace-frame-${state.frameIndex+1}.png`,await new Promise(r=>c.toBlob(r,'image/png')),'image/png');
    say('Frame PNG downloaded');
  }catch{say('Could not export PNG.')}
}
function buildSheetSvg(){
  const out=svgRoot(VIEW_W*state.frames.length,VIEW_H);
  state.frames.forEach((f,i)=>{
    const g=document.createElementNS(NS,'g');g.setAttribute('transform',`translate(${i*VIEW_W} 0)`);
    for(const s of f.strokes){const p=document.createElementNS(NS,'path');applyStroke(p,s);g.append(p)}
    out.append(g);
  });
  return out;
}
function exportSheetSvg(){download('trace-sprite-sheet.svg',new XMLSerializer().serializeToString(buildSheetSvg()));say('Sprite sheet SVG downloaded')}
async function exportSheetPng(){
  try{
    const c=await svgToCanvas(buildSheetSvg(),VIEW_W*state.frames.length,VIEW_H,null);
    download('trace-sprite-sheet.png',await new Promise(r=>c.toBlob(r,'image/png')),'image/png');
    say('Sprite sheet PNG downloaded');
  }catch{say('Could not export sprite sheet PNG.')}
}
async function exportWebm(){
  if(typeof MediaRecorder==='undefined'||state.frames.length<2){say('Add 2+ frames to export WebM.');return}
  say('Recording WebM…');
  try{
    const c=document.createElement('canvas');c.width=VIEW_W;c.height=VIEW_H;const ctx=c.getContext('2d');
    const frames=await Promise.all(state.frames.map(async f=>svgToCanvas(await buildFrameSvg(f,false),VIEW_W,VIEW_H,'#fff')));
    const seq=[];state.frames.forEach((f,i)=>{for(let h=0;h<clamp(f.hold||1,1,3);h++)seq.push(frames[i])});
    if(state.pingPong&&seq.length>2)for(let i=seq.length-2;i>0;i--)seq.push(seq[i]);
    const fps=+ui.fps.value,rec=new MediaRecorder(c.captureStream(fps));
    const chunks=[];rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    const done=new Promise(r=>{rec.onstop=r});rec.start();
    for(const fc of seq){ctx.drawImage(fc,0,0);await new Promise(r=>setTimeout(r,1000/fps))}
    rec.stop();await done;
    download('trace-animation.webm',new Blob(chunks,{type:'video/webm'}),'video/webm');
    say('Animation WebM downloaded');
  }catch{say('WebM export unavailable in this browser.')}
}

/* ---------- Events & iOS Safari selection kill ---------- */

document.addEventListener('selectstart',e=>{if(e.target?.tagName!=='INPUT')e.preventDefault()},{passive:false});
document.addEventListener('contextmenu',e=>e.preventDefault());
ui.paper.addEventListener('touchstart',e=>e.preventDefault(),{passive:false});
ui.paper.addEventListener('touchmove',e=>e.preventDefault(),{passive:false});

ui.picker.addEventListener('change',()=>choosePicture(ui.picker.value,ui.picker.selectedOptions[0]?.textContent||'Blank canvas'));
ui.opacity.addEventListener('input',()=>setGuide(state.guideVisible));
ui.guide.addEventListener('click',()=>setGuide(!state.guideVisible));
ui.brushButton.addEventListener('click',()=>{
  if(state.quickMenuOpen){closeQuickTools();return}
  const r=ui.brushButton.getBoundingClientRect();
  showQuickTools(r.left+r.width/2,r.bottom);
});
ui.penToggle.addEventListener('click',()=>setPenLocked(!state.penLocked));
ui.undo.addEventListener('click',undo);
ui.redo.addEventListener('click',redo);
ui.fit.addEventListener('click',()=>setView({x:0,y:0,width:VIEW_W,height:VIEW_H}));

ui.svg.addEventListener('pointerdown',pointerDown);
ui.svg.addEventListener('pointermove',pointerMove);
ui.svg.addEventListener('pointerup',pointerEnd);
ui.svg.addEventListener('pointercancel',pointerEnd);
ui.svg.addEventListener('wheel',handleWheel,{passive:false});

ui.size.addEventListener('input',()=>{refreshUI();paintNib()});
ui.pointerSpeed.addEventListener('input',()=>{state.pointerSpeed=+ui.pointerSpeed.value;refreshUI()});
ui.color.addEventListener('input',()=>{refreshUI();paintNib()});

ui.quickTools.addEventListener('click',e=>{
  if(e.target.closest('#quickClose')){closeQuickTools();return}
  const mb=e.target.closest('[data-quick-mode]');if(mb){setMode(mb.dataset.quickMode);closeQuickTools();return}
  const cb=e.target.closest('[data-quick-color]');if(cb){ui.color.value=cb.dataset.quickColor;refreshUI();paintNib();closeQuickTools()}
});
ui.quickSnap.addEventListener('click',()=>setSnap(!state.snapEnabled));
ui.quickSymmetry.addEventListener('click',()=>setSymmetry(!state.symmetry));
ui.quickFlip.addEventListener('click',()=>setFlipped(!state.flipped));

ui.flipToggle.addEventListener('click',()=>{setFlipped(!state.flipped);ui.mainMenu.open=false});
ui.symmetryToggle.addEventListener('click',()=>{setSymmetry(!state.symmetry);ui.mainMenu.open=false});
ui.snapToggle.addEventListener('click',()=>setSnap(!state.snapEnabled));
ui.pressureToggle.addEventListener('click',()=>setPressure(!state.pressureEnabled));
ui.peekToggle.addEventListener('click',()=>{setPeek(!state.peek);ui.mainMenu.open=false});
for(const b of document.querySelectorAll('[data-grid]'))b.addEventListener('click',()=>{setGridMode(b.dataset.grid);ui.mainMenu.open=false});

$('#addFrame').addEventListener('click',()=>{stopPlayback();addFrame()});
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
ui.play.addEventListener('click',()=>{if(state.playing)stopPlayback();else if(state.frames.length>1)startPlayback()});
ui.fps.addEventListener('input',()=>{
  ui.fpsValue.textContent=ui.fps.value;
  if(state.playing){clearInterval(state.playTimer);state.playTimer=setInterval(tick,1000/(+ui.fps.value))}
  scheduleAutosave();
});

$('#addLocalImage').addEventListener('click',()=>{ui.mainMenu.open=false;$('#imageFile').click()});
$('#projectSave').addEventListener('click',()=>{ui.mainMenu.open=false;download('trace-project.trace.json',JSON.stringify(projectData()),'application/json');say('Project saved')});
$('#projectOpen').addEventListener('click',()=>{ui.mainMenu.open=false;$('#projectFile').click()});
$('#clear').addEventListener('click',()=>{
  ui.mainMenu.open=false;if(!currentStrokes().length)return;
  pushHistory();currentFrame().strokes=[];render({rebuildStrip:true});scheduleAutosave();say('Frame cleared · Undo to restore');
});
$('#save').addEventListener('click',()=>{ui.mainMenu.open=false;exportFrameSvg()});
$('#savePng').addEventListener('click',()=>{ui.mainMenu.open=false;exportFramePng()});
$('#sheet').addEventListener('click',()=>{ui.mainMenu.open=false;exportSheetSvg()});
$('#sheetPng').addEventListener('click',()=>{ui.mainMenu.open=false;exportSheetPng()});
$('#exportWebm').addEventListener('click',()=>{ui.mainMenu.open=false;exportWebm()});

$('#projectFile').addEventListener('change',async e=>{
  const f=e.target.files[0];if(f){try{pushHistory();loadProject(JSON.parse(await f.text()));scheduleAutosave()}catch(err){say(err.message||'Could not open project.')}}
  e.target.value='';
});
$('#imageFile').addEventListener('change',e=>{const f=e.target.files[0];if(f)loadLocalImageFile(f);e.target.value=''});

/* Drag & drop + paste */
let dragDepth=0;
document.addEventListener('dragenter',e=>{if(e.dataTransfer?.types?.includes('Files')){dragDepth++;ui.dropOverlay.hidden=false}});
document.addEventListener('dragleave',()=>{dragDepth=Math.max(0,dragDepth-1);if(!dragDepth)ui.dropOverlay.hidden=true});
document.addEventListener('dragover',e=>{if(e.dataTransfer?.types?.includes('Files'))e.preventDefault()});
document.addEventListener('drop',async e=>{
  if(!e.dataTransfer?.files?.length)return;
  e.preventDefault();dragDepth=0;ui.dropOverlay.hidden=true;
  const f=e.dataTransfer.files[0];
  if(/\.json$/i.test(f.name)){try{pushHistory();loadProject(JSON.parse(await f.text()));scheduleAutosave()}catch(err){say(err.message)}}
  else loadLocalImageFile(f);
});
document.addEventListener('paste',e=>{
  const item=[...(e.clipboardData?.items||[])].find(i=>i.type.startsWith('image/'));
  if(item){const f=item.getAsFile();if(f){e.preventDefault();loadLocalImageFile(f)}}
});

/* Keyboard shortcuts */
document.addEventListener('keydown',e=>{
  if(['INPUT','SELECT','TEXTAREA'].includes(e.target?.tagName))return;
  const k=e.key.toLowerCase();
  if(k==='escape'){closeQuickTools();ui.mainMenu.open=false;return}
  if((e.metaKey||e.ctrlKey)&&k==='z'){e.preventDefault();if(e.shiftKey)redo();else undo();return}
  if((e.metaKey||e.ctrlKey)&&k==='y'){e.preventDefault();redo();return}
  if(e.metaKey||e.ctrlKey||e.altKey)return;
  if(k===' '){e.preventDefault();state.spaceHeld=true;if(!e.repeat&&state.frames.length>1){if(state.playing)stopPlayback();else startPlayback()}return}
  if(k==='b')setMode('line');
  else if(k==='p')setMode('pixel');
  else if(k==='e')setMode('eraser');
  else if(k==='f')setMode('fill');
  else if(k==='g')setGuide(!state.guideVisible);
  else if(k==='l')setPenLocked(!state.penLocked);
  else if(k==='m')setFlipped(!state.flipped);
  else if(k==='['){ui.size.value=clamp(+ui.size.value-1,1,24);refreshUI();paintNib()}
  else if(k===']'){ui.size.value=clamp(+ui.size.value+1,1,24);refreshUI();paintNib()}
  else if(e.key==='ArrowLeft'&&state.frames.length>1){e.preventDefault();showFrame(state.frameIndex-1)}
  else if(e.key==='ArrowRight'&&state.frames.length>1){e.preventDefault();showFrame(state.frameIndex+1)}
});
document.addEventListener('keyup',e=>{if(e.key===' ')state.spaceHeld=false});

document.addEventListener('pointerdown',e=>{
  if(state.quickMenuOpen&&!ui.quickTools.contains(e.target)&&!ui.brushButton.contains(e.target))closeQuickTools();
  if(ui.mainMenu.open&&!ui.mainMenu.contains(e.target))ui.mainMenu.open=false;
});

/* Boot */
populatePictures();
try{
  const saved=localStorage.getItem(AUTOSAVE_KEY);
  if(saved){
    const p=JSON.parse(saved);
    if(validProject(p)&&(p.frames.some(f=>f.strokes.length>0)||p.frames.length>1)){
      loadProject(p,{silent:true});
      say('Restored your last session');
    }
  }
}catch{}
render({rebuildStrip:true});
refreshUI();
paintNib();
window.__TRACE_APP_READY__=true;
window.__TRACE_RELEASE_PAINT__?.(window.__TRACE_RELEASE_STATE__);
})();
