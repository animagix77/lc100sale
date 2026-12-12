// Judge Dean LLC — keep occasional actions out of the portrait driving view.
export function createHudMenu(toggle,options,{onOpen=()=>{},onClose=()=>{}}={}){
 const media=matchMedia('(max-width:1050px) and (orientation:portrait)');
 const toolbar=toggle.parentElement;
 function close({focus=false,notify=true}={}){
  const wasOpen=toggle.getAttribute('aria-expanded')==='true';
  toolbar.classList.remove('menu-open');toggle.setAttribute('aria-expanded','false');
  if(wasOpen&&notify)onClose();
  if(focus)toggle.focus({preventScroll:true});
 }
 function activate(){
  if(toggle.getAttribute('aria-expanded')==='true')close();
  else{toolbar.classList.add('menu-open');toggle.setAttribute('aria-expanded','true');onOpen()}
 }
 function outside(event){if(!toolbar.contains(event.target))close()}
 function escape(event){
  if(event.key==='Escape'&&toggle.getAttribute('aria-expanded')==='true'){
   event.preventDefault();event.stopImmediatePropagation();close({focus:true});
  }
 }
 function choose(event){if(event.target.closest('button'))close()}
 function resize(){if(!media.matches)close()}
 toggle.addEventListener('click',activate);options.addEventListener('click',choose);
 document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape,true);
 media.addEventListener('change',resize);
 return {close,dispose(){toggle.removeEventListener('click',activate);options.removeEventListener('click',choose);document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape,true);media.removeEventListener('change',resize)}};
}

// Drive controls remain available with one tap. Dismissing a suggestion
// suppresses it until the terrain has stayed clear for several seconds.
export class TractionTray {
 reset(){this.pinned=false;this.suppressed=false;this.until=0;this.active=false;}
 constructor(){this.reset()}
 get open(){return this.pinned||this.active&&!this.suppressed}
 toggle(){
  if(this.open){this.pinned=false;this.suppressed=this.active;}
  else{this.pinned=true;this.suppressed=false;}
 }
 update(time,wanted){
  if(wanted)this.until=time+5;
  this.active=time<this.until;
  if(!this.active)this.suppressed=false;
 }
}

export function createInstruments(){
 const get=id=>document.getElementById(id);
 const tray=new TractionTray(),toggle=get('drive-tools'),panel=get('traction-controls');
 const speed=get('speed'),gear=get('current-gear'),range=get('range-state'),diff=get('lock-state');
 const rpm=get('rpm'),arc=get('rpm-arc'),lock=get('center-lock'),cruise=get('cruise-state');
 const tires=document.querySelectorAll('.grip rect'),grip=get('grip-label');
 const sliding=new Float64Array(4);
 const write=(el,text)=>{if(el.textContent!==text)el.textContent=text};
 // 0–6000 rpm, 200 rpm per division. Static marks, one moving arc.
 let ticks='';
 for(let i=0;i<=30;i++){
  const a=Math.PI*(.75+i/20),x=Math.cos(a),y=Math.sin(a),r=i%5?54:51;
  ticks+='M'+(60+r*x).toFixed(2)+' '+(60+r*y).toFixed(2)+'L'+(60+56.5*x).toFixed(2)+' '+(60+56.5*y).toFixed(2);
 }
 get('rpm-ticks').setAttribute('d',ticks);
 function show(){
  if(panel.hidden===!tray.open)return;
  if(!tray.open&&panel.contains(document.activeElement))toggle.focus({preventScroll:true});
  panel.hidden=!tray.open;
  toggle.setAttribute('aria-expanded',String(tray.open));
 }
 function toggleTray(event){
  tray.toggle();show();
  if(tray.open&&event.detail===0)panel.querySelector('button').focus({preventScroll:true});
 }
 function escape(event){
  if(event.key!=='Escape'||!tray.open||!(panel.contains(event.target)||event.target===toggle))return;
  event.preventDefault();event.stopImmediatePropagation();tray.toggle();show();
 }
 toggle.addEventListener('click',toggleTray);
 document.addEventListener('keydown',escape,true);
 return {
  reset(){tray.reset();sliding.fill(0);show()},
  update(p,time,request,cruising){
   const revs=Math.round(p.powertrain.rpm/50)*50;
   write(speed,String(Math.round(Math.abs(p.speed)*2.237)));
   write(gear,p.lighting.reversing?'R':'D'+p.powertrain.gear);
   write(range,'4'+p.range);write(diff,p.centerLocked?'Locked':'Open');
   write(lock,p.centerLocked?'Lock on':'Lock off');
   if(cruise.hidden===cruising)cruise.hidden=!cruising;
   if(rpm.textContent!==String(revs)){
    rpm.textContent=String(revs);
    arc.setAttribute('stroke-dashoffset',String(Math.max(0,100-revs/60)));
   }
   let slip=false,contacts=0;
   for(let i=0;i<4;i++){
    const wheel=p.tyres[i],tire=tires[i];
    const loaded=wheel.contact&&wheel.audioLoad>0;
    if(loaded){
     contacts++;
     if(wheel.slip>1.2||wheel.sideSlip>1.8)sliding[i]=time+.32;
    }
    const state=!loaded?'lift':time<sliding[i]?'slip':'ground';
    slip||=state==='slip';
    if(tire.dataset.state!==state)tire.dataset.state=state;
   }
   const label=contacts===0?'Air':slip?'Slip':contacts<4?'Lift':'Grip';
   if(grip.textContent!==label){
    grip.textContent=label;grip.parentElement.setAttribute('aria-label','Tire contact · '+label);
   }
   tray.update(time,request);
   if(!tray.open&&panel.matches(':active,:focus-within'))return;
   show();
  },
  dispose(){toggle.removeEventListener('click',toggleTray);document.removeEventListener('keydown',escape,true)}
 };
}
