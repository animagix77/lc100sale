// Judge Dean LLC — driving composition is independent of recovery-board animation.
import {Vector3} from 'three/webgpu';
import {smooth} from './terrain.mjs';

export class ChaseCamera{
 constructor(){this.target=new Vector3();this.reset()}
 reset(yaw=0){this.yaw=yaw;this.aimHeight=null}
 update(camera,dt,{world,local,forward,heading,origin,field,orbit,narrow=false,preview=false,mobile=false,reduced=false}){
  const delta=Math.atan2(Math.sin(heading-this.yaw),Math.cos(heading-this.yaw));
  this.yaw+=delta*(1-Math.exp(-dt*2));
  const canyon=(1-smooth(18,70,Math.abs(world.x-665)))*(1-smooth(45,95,Math.abs(world.z+470)));
  const vista=preview||mobile?0:smooth(40,100,world.y),fov=48+vista*16;
  if(Math.abs(camera.fov-fov)>.03){camera.fov+=(fov-camera.fov)*(1-Math.exp(-dt*2));camera.updateProjectionMatrix()}
  const distance=(preview?9.5:narrow?13.5:10.5)+vista*5.5;
  const lateral=(preview?2:narrow?.5:3.7)*(1-vista*.6);
  const offset=orbit.offset(this.yaw,distance,lateral,(preview?2.8:narrow?4.1:3.3)-vista*.8+canyon*3.5);
  this.target.set(local.x+offset.x,local.y+offset.y,local.z+offset.z);
  this.target.y=Math.max(this.target.y,field.height(this.target.x+origin.x,this.target.z+origin.z)+2);
  camera.position.lerp(this.target,1-Math.exp(-dt*(reduced?12:4)));
  camera.position.y=Math.max(camera.position.y,field.height(camera.position.x+origin.x,camera.position.z+origin.z)+1.2);
  const aim=preview?1:3+vista*21;
  this.aimHeight??=local.y+1;
  this.aimHeight+=(local.y+1+vista*10*(1-canyon*.9)-this.aimHeight)*(1-Math.exp(-dt*(reduced?12:2.4)));
  camera.lookAt(local.x+forward.x*aim*(1-orbit.blend),this.aimHeight*(1-orbit.blend)+(local.y+1)*orbit.blend,local.z+forward.z*aim*(1-orbit.blend));
 }
}

// Camera modes leave the driving orbit and suspension independent. The
// spotter is mounted outside a front fender and looks along the tyre line.
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
export class SpotterCamera{
 constructor(){this.eye=new Vector3();this.target=new Vector3()}
 apply(camera,side,local,rotation,field,origin,portrait=false,tight=false){
  const sign=side==='left'?-1:1;
  this.eye.set(sign*1.84,1.48,.32).applyQuaternion(rotation).add(local);
  // Keep the contact patch above both control rows on small phones.
  // Use the stable viewport tier so a tip or status change cannot move it.
  const line=portrait?(tight?-1.39:-1.91):(tight?-1.58:-2.52);
  this.target.set(sign*1.15,-.54,line).applyQuaternion(rotation).add(local);
  this.eye.y=Math.max(this.eye.y,field.height(this.eye.x+origin.x,this.eye.z+origin.z)+.65);
  camera.position.copy(this.eye);
  camera.lookAt(this.target);
  camera.fov=portrait?(tight?72:64):(tight?63:58);
  camera.updateProjectionMatrix();
 }
}

// Preview and JPEG export use the same integer rectangle in render pixels.
// The driving camera's aspect and the renderer's size never have to change.
const RATIOS={square:1,portrait:4/5,cinema:2.39};
export function photoFrame(width,height,format){
 const aspect=RATIOS[format]||width/height;
 const w=Math.max(1,Math.min(width,Math.round(height*aspect)));
 const h=Math.max(1,Math.min(height,Math.round(width/aspect)));
 return {x:Math.floor((width-w)/2),y:Math.floor((height-h)/2),width:w,height:h};
}

// Orbit is independent of frame rate and never recentres by itself. Angle
// limits and a terrain sightline check keep the lens above dunes and banks.
export class PhotoOrbit{
 constructor(){this.focus=new Vector3();this.cameraOffset=new Vector3();this.reset(0)}
 reset(heading){this.yaw=heading+.58;this.elevation=.245;this.zoom=1}
 rotate(dx,dy){this.yaw=Math.atan2(Math.sin(this.yaw+dx),Math.cos(this.yaw+dx));this.elevation=clamp(this.elevation+dy,-.14,1.43)}
 scale(ratio){this.zoom=clamp(this.zoom*ratio,.5,2.8)}
 apply(camera,local,origin,field,format='full'){
  this.focus.copy(local);this.focus.y+=format==='cinema'?.25:.55;
  const portrait=camera.aspect<1,aspect=RATIOS[format]||camera.aspect;
  camera.fov=portrait?53:44;
  // Keep room around the truck when the frame is much narrower or shorter
  // than the device. The zoom control then works relative to that framing.
  const span=2*Math.tan(camera.fov*Math.PI/360);
  const width=span*Math.min(camera.aspect,aspect);
  const height=span*Math.min(1,camera.aspect/aspect);
  const radius=Math.max(8.5,6.9/width,5.25/height)/this.zoom;
  const planar=Math.cos(this.elevation)*radius;
  this.cameraOffset.set(Math.sin(this.yaw)*planar,Math.sin(this.elevation)*radius,Math.cos(this.yaw)*planar);
  const x=this.focus.x+origin.x,z=this.focus.z+origin.z;
  // Raise only as far as required along the actual line of sight.
  const samples=Math.ceil(planar/1.2);
  for(let i=1;i<=samples;i++){
   const t=i/samples;
   const floor=field.height(x+this.cameraOffset.x*t,z+this.cameraOffset.z*t);
   this.cameraOffset.y=Math.max(this.cameraOffset.y,(floor+.32-this.focus.y)/t);
  }
  camera.position.copy(this.focus).add(this.cameraOffset);
  camera.lookAt(this.focus);
  camera.updateProjectionMatrix();
 }
}

const VIEWS=['chase','hood','left','right'];
const VIEW_LABELS={chase:'Camera',hood:'Hood view',left:'Left wheel',right:'Right wheel'};
export function createTrailCamera({canvas,camera,field,ready,pause,beforePhoto,sceneInfo,draw,change}){
 const byId=id=>document.getElementById(id);
 const game=byId('game'),trigger=byId('hood-camera'),menu=byId('camera-dialog'),bar=byId('photo-tools');
 const status=byId('photo-status'),orbit=new PhotoOrbit(),spotter=new SpotterCamera();
 const matte=byId('photo-frame'),grid=byId('photo-grid'),presets=bar.querySelectorAll('[data-frame]');
 const keys=new Set(),pointers=new Map(),events=new AbortController();
 let mode='chase',photo=null,cut=false,dirty=false,dragged=false,saving=false;
 const listen=(target,type,fn,options={})=>target.addEventListener(type,fn,{...options,signal:events.signal});
 const focus=()=>canvas.focus({preventScroll:true});
 function select(value){
  if(!VIEWS.includes(value)||mode===value)return;
  mode=value;cut=true;change();
  canvas.dataset.cameraMode=mode;
  (trigger.querySelector('[data-camera-label]')||trigger).textContent=VIEW_LABELS[mode];
  trigger.setAttribute('aria-label','Camera · '+(mode==='chase'?'Chase view':VIEW_LABELS[mode]));
 }
 function open(){
  if(!ready()||menu.open||photo)return;
  pause(true);
  for(const button of menu.querySelectorAll('[data-lens]'))button.setAttribute('aria-pressed',String(button.dataset.lens===mode));
  menu.showModal();
  menu.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
 }
 function close(resume=true){
  if(!menu.open)return;
  menu.close();if(resume&&!document.hidden)pause(false);
 }
 function showControls(visible){
  bar.dataset.clean=String(!visible);
  // In a cropped view the matte stays in place as the only overlay.
  bar.hidden=!visible&&photo.format==='full';
  if(!visible)focus();
 }
 function toggleControls(){showControls(bar.dataset.clean==='true')}
 function setFrame(format){
  if(!photo)return;
  photo.format=format;
  const {width,height}=canvas;
  const rect=photoFrame(width,height,format);
  matte.style.left=rect.x/width*100+'%';matte.style.top=rect.y/height*100+'%';
  matte.style.width=rect.width/width*100+'%';matte.style.height=rect.height/height*100+'%';
  byId('photo-meta').textContent=(format==='cinema'?'Cinema 2.39:1':'Photo mode')+' · '+rect.width+' × '+rect.height;
  for(const button of presets)button.setAttribute('aria-pressed',String(button.dataset.frame===format));
  status.textContent=photo.hint;
  dirty=true;
 }
 function toggleGrid(){grid.setAttribute('aria-pressed',String(matte.classList.toggle('thirds')))}
 function resetView(){orbit.reset(photo.heading);dirty=true}
 function takePhoto(){
  if(photo||(!menu.open&&!ready()))return;
  if(menu.open)menu.close();else pause(true);
  beforePhoto();
  const {physics,sky,sun,vista}=sceneInfo(),f=physics.forward(),point=physics.position();
  photo={position:camera.position.clone(),rotation:camera.quaternion.clone(),fov:camera.fov,
   sky:sky.position.clone(),sun:sun.position.clone(),offset:sun.position.clone().sub(camera.position),
   local:physics.rb.translation(),origin:{...physics.origin}};
  photo.heading=vista?Math.atan2(point.x-vista.subject.x,point.z-vista.subject.z)-.58:Math.atan2(-f.x,-f.z);
  photo.hint=(vista?vista.name+' · ':'')+'Drag to orbit. Tap the scene to toggle controls.';
  resetView();
  game.classList.add('photo-active');canvas.dataset.cameraMode='photo';
  setFrame('full');showControls(true);focus();
 }
 function exitPhoto(resume=true){
  if(!photo)return;
  for(const id of pointers.keys())if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
  pointers.clear();keys.clear();bar.hidden=true;
  const {sky,sun}=sceneInfo();sky.position.copy(photo.sky);sun.position.copy(photo.sun);
  camera.position.copy(photo.position);camera.quaternion.copy(photo.rotation);
  camera.fov=photo.fov;camera.updateProjectionMatrix();
  canvas.dataset.cameraMode=mode;game.classList.remove('photo-active');
  photo=null;dirty=false;
  if(resume&&!document.hidden)pause(false);
 }
 function renderPhoto(dt){
  if(!photo)return;
  const x=Number(keys.has('ArrowRight'))-Number(keys.has('ArrowLeft'));
  const y=Number(keys.has('ArrowUp'))-Number(keys.has('ArrowDown'));
  if(x||y){orbit.rotate(x*dt*1.15,y*dt*.8);dirty=true;}
  if(!dirty)return;
  const {sky,sun}=sceneInfo();
  orbit.apply(camera,photo.local,photo.origin,field,photo.format);
  byId('photo-zoom').textContent=orbit.zoom.toFixed(1)+'x';
  sky.position.copy(camera.position);sun.position.copy(camera.position).add(photo.offset);
  draw();dirty=false;
 }
 function save(){
  if(!photo||saving)return;
  const shot=photo;
  const unavailable=()=>{saving=false;if(photo===shot)status.textContent='Hide controls and take a screenshot to save this view.'};
  try{
   // A WebGL drawing buffer can be discarded after presentation. Capture
   // immediately after the render rather than retaining it throughout play.
   dirty=true;renderPhoto(0);saving=true;
   const rect=photoFrame(canvas.width,canvas.height,shot.format);
   let image=canvas;
   if(rect.width!==canvas.width||rect.height!==canvas.height){
    image=document.createElement('canvas');image.width=rect.width;image.height=rect.height;
    image.getContext('2d').drawImage(canvas,rect.x,rect.y,rect.width,rect.height,0,0,rect.width,rect.height);
   }
   image.toBlob(blob=>{
    if(!blob){unavailable();return}
    saving=false;if(shot!==photo)return;
    const url=URL.createObjectURL(blob),link=document.createElement('a');
    link.download='LC100-'+Date.now()+'.jpg';link.href=url;
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
    status.textContent='Photo ready. Check your downloads.';
   },'image/jpeg',.95);
  }catch{unavailable()}
 }
 const zoom=factor=>{orbit.scale(factor);dirty=true};
 listen(menu,'cancel',e=>{e.preventDefault();close()});
 let backdrop=false;
 const outside=e=>{const r=menu.getBoundingClientRect();return e.target===menu&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)};
 listen(menu,'pointerdown',e=>{backdrop=outside(e)});
 listen(menu,'click',e=>{if(backdrop&&outside(e))close();backdrop=false});
 listen(byId('camera-close'),'click',()=>close());
 for(const button of menu.querySelectorAll('[data-lens]'))listen(button,'click',()=>{select(button.dataset.lens);close()});
 listen(byId('photo-enter'),'click',takePhoto);
 listen(byId('photo-exit'),'click',()=>exitPhoto());
 listen(byId('photo-hide'),'click',()=>showControls(false));
 listen(grid,'click',toggleGrid);
 listen(byId('photo-reset'),'click',resetView);
 for(const button of presets)listen(button,'click',()=>setFrame(button.dataset.frame));
 listen(byId('photo-save'),'click',save);
 listen(byId('photo-in'),'click',()=>zoom(1.18));
 listen(byId('photo-out'),'click',()=>zoom(1/1.18));
 listen(canvas,'wheel',e=>{if(photo){e.preventDefault();zoom(Math.exp(clamp(-e.deltaY*.001,-.4,.4))) }},{passive:false});
 listen(canvas,'pointerdown',e=>{
  if(!photo||e.button!==0||pointers.size>=2)return;
  e.preventDefault();focus();dragged=pointers.size>0;
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});canvas.setPointerCapture(e.pointerId);
 });
 const span=()=>{const [a,b]=pointers.values();return Math.max(10,Math.hypot(a.x-b.x,a.y-b.y))};
 listen(canvas,'pointermove',e=>{
  const p=pointers.get(e.pointerId);if(!photo||!p)return;
  const dx=e.clientX-p.x,dy=e.clientY-p.y;
  if(!dragged&&Math.hypot(dx,dy)<5)return;
  const before=pointers.size===2?span():0;
  dragged=true;p.x=e.clientX;p.y=e.clientY;
  if(before){zoom(span()/before);return;}
  const size=Math.max(1,Math.min(canvas.clientWidth,canvas.clientHeight));
  orbit.rotate(-dx*3.7/size,-dy*2/size);dirty=true;
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])listen(canvas,type,e=>{
  if(!pointers.delete(e.pointerId))return;
  if(type==='pointerup'&&!dragged&&photo)toggleControls();
 });
 listen(window,'keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.target?.closest?.('input,select,textarea,[contenteditable]'))return;
  const code=e.code;
  if(menu.open){
   if(code==='Escape'){e.preventDefault();if(!e.repeat)close()}
   return;
  }
  if(!photo){
   if(!ready())return;
   if(code.startsWith('Arrow')&&(mode==='left'||mode==='right')&&!e.target?.closest?.('[data-scroll-message]'))select('chase');
   if(code!=='KeyP'&&code!=='KeyV')return;
   e.preventDefault();if(e.repeat)return;
   if(code==='KeyP')takePhoto();else select(VIEWS[(VIEWS.indexOf(mode)+1)%VIEWS.length]);
   return;
  }
  if(code==='Tab'){showControls(true);return}
  if((code==='Space'||code==='Enter'||code==='NumpadEnter')&&e.target?.closest?.('button'))return;
  e.preventDefault();
  if(code==='Escape'||code==='KeyP'){if(!e.repeat)exitPhoto();return}
  if(code==='KeyH'&&!e.repeat)toggleControls();
  if(code==='KeyR'&&!e.repeat)resetView();
  if(code==='KeyG'&&!e.repeat)toggleGrid();
  if(code==='Space'&&!e.repeat)save();
  if(code==='Minus'||code==='NumpadSubtract')zoom(1/1.12);
  if(code==='Equal'||code==='NumpadAdd')zoom(1.12);
  if(code.startsWith('Arrow')){keys.add(code);if(!e.repeat){orbit.rotate((Number(code==='ArrowRight')-Number(code==='ArrowLeft'))*.035,(Number(code==='ArrowUp')-Number(code==='ArrowDown'))*.025);dirty=true}}
 },{capture:true});
 listen(window,'keyup',e=>keys.delete(e.code));
 // The renderer resizes in another window listener. Re-read backing pixels
 // after it has finished, including when rotating a phone with tools hidden.
 listen(window,'resize',()=>requestAnimationFrame(()=>{if(photo)setFrame(photo.format)}));
 function suspend(){close(false);exitPhoto(false)}
 canvas.dataset.cameraMode=mode;
 return {get mode(){return mode},get wheel(){return mode==='left'||mode==='right'},get manual(){return mode!=='chase'},
  select,open,suspend,renderPhoto,takeCut(){const value=cut;cut=false;return value},
  spot(local,rotation,origin,layout){spotter.apply(camera,mode,local,rotation,field,origin,layout?.enabled&&layout.height>layout.width,layout?.enabled&&layout.height<=670)},
  dispose(){events.abort();suspend()}};
}
