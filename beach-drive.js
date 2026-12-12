// Judge Dean LLC — keep the same GPU scene when the preview expands into a drive.
(() => {
 const section=document.getElementById('test-drive'),trigger=document.getElementById('open-drive'),dialog=document.getElementById('drive-dialog'),frame=document.getElementById('drive-frame');
 const stage=section.querySelector('.drive-preview-stage'),motion=matchMedia('(prefers-reduced-motion: reduce)');
 const url='drive/index.html?v=cockpit-20261212-1&showcase=1';
 let overflow='',visible=false,ready=false,timer,closed=false;
 // A dialog enters the browser's top layer without reparenting or navigating
 // its iframe. Never relocate the frame after it has acquired a GPU context.
 document.getElementById('drive-preview-frame').replaceWith(dialog);
 dialog.inert=true;
 function send(){
  frame.contentWindow?.postMessage({type:'lc100:showcase',playing:dialog.open,visible:visible&&!document.hidden&&!motion.matches},location.origin);
 }
 function unload(){
  if(dialog.open)return;
  ready=false;stage.classList.remove('is-live');stage.dataset.previewState='unloaded';
  frame.removeAttribute('src');
 }
 function sync(){
  clearTimeout(timer);
  if(dialog.open){send();return;}
  section.querySelector('.drive-hint').textContent=motion.matches?'Take the wheel · Keyboard or touch controls':'Live trail scene · Take the wheel with keyboard or touch';
  if(!visible)closed=false;
  if(visible&&!closed&&!document.hidden&&!motion.matches){
   if(!frame.hasAttribute('src'))frame.src=url;
   stage.dataset.previewState=ready?'playing':'loading';
  }else{
   stage.dataset.previewState='paused';
   if(frame.hasAttribute('src'))timer=setTimeout(unload,motion.matches?0:12000);
  }
  send();
 }
 new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;sync()}).observe(stage);
 document.addEventListener('visibilitychange',sync);motion.addEventListener('change',sync);
 trigger.addEventListener('click',()=>{
  if(dialog.open)return;
  clearTimeout(timer);overflow=document.documentElement.style.overflow;
  document.documentElement.style.overflow='hidden';dialog.inert=false;
  dialog.showModal();if(!frame.hasAttribute('src'))frame.src=url;
  send();frame.focus();
 });
 document.getElementById('close-drive').addEventListener('click',()=>dialog.close());
 dialog.addEventListener('close',()=>{
  dialog.inert=true;closed=true;unload();document.documentElement.style.overflow=overflow;
  trigger.focus({preventScroll:true});sync();
 });
 window.addEventListener('message',event=>{
  if(event.origin!==location.origin||event.source!==frame.contentWindow)return;
  if(event.data?.type==='lc100:showcase-ready'&&frame.hasAttribute('src')){
   ready=true;stage.classList.add('is-live');sync();
  }
  if(event.data?.type==='lc100:drive-close'&&dialog.open)dialog.close();
 });
})();
