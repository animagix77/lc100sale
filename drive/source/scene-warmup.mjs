// Judge Dean LLC — prepare route materials before handing the driver the keys.
import {Group} from 'three/webgpu';

// Three skips the shadow pass in compileAsync. Draw nearby casters once
// offscreen before launch so approaching the first crossing cannot trigger
// several blocking WebGL program links on successive driving frames.
export function primeRouteShadows(renderer,scenePass,group){
 const visible=group.visible,casters=[];
 try{
  group.visible=true;
  group.traverse(mesh=>{
   if(!mesh.isMesh||!mesh.castShadow||!mesh.frustumCulled)return;
   mesh.frustumCulled=false;casters.push(mesh);
  });
  scenePass.updateBefore({renderer});
 }finally{
  for(const mesh of casters)mesh.frustumCulled=true;
  group.visible=visible;
 }
}

// Three yields once for every submitted draw, including repeated terrain
// tiles. Queue one representative of each material/vertex layout. Keep
// distant biomes out of the first-frame render and precompile them while
// the start screen, intro and approach are running.
export function routeWarmup(renderer,scene,camera,scenePass,{distant=[],critical=[]}={}){
 const lazy=new Set(),first=new Set(),seen=new Map(),active=[],pending=[];
 for(const group of distant)group?.traverse(o=>lazy.add(o));
 for(const group of critical)group?.traverse(o=>first.add(o));
 scene.traverse(o=>{
  if(!o.geometry||!o.material)return;
  let visible=o.material.visible!==false;
  for(let a=o;a;a=a.parent)visible&&=a.visible;
  const priority=first.has(o)||(!lazy.has(o)&&visible&&(o.count??1)>0);
  const type=o.type+(o.isInstancedMesh?'#instances':'')+(o.instanceColor?'#tint':'')+Object.keys(o.geometry.attributes).join();
  let variants=seen.get(o.material);
  if(!variants)seen.set(o.material,variants=new Map());
  if(!variants.has(type)||priority)variants.set(type,{o,priority});
 });
 for(const variants of seen.values())for(const {o,priority} of variants.values())(priority?active:pending).push(o);
 let stopped=false,busy=false;
 function compile(items,onProgress){
  const target=renderer.getRenderTarget(),mrt=renderer.getMRT(),batch=new Group();
  // compileAsync collects the render list synchronously before its first
  // yield. Preserve original transforms, visibility and parent membership.
  const saved=items.map(o=>[o,o.visible,o.frustumCulled,o.count]);
  try{
   for(const o of items){
    o.visible=true;o.frustumCulled=false;
    if(o.isInstancedMesh&&o.count===0)o.count=1;
    batch.children.push(o);
   }
   renderer.setRenderTarget(scenePass.renderTarget);renderer.setMRT(scenePass.getMRT());
   return renderer.compileAsync(batch,camera,scene,onProgress);
  }finally{
   for(const [o,v,f,n] of saved){o.visible=v;o.frustumCulled=f;if(o.isInstancedMesh)o.count=n;}
   renderer.setRenderTarget(target);renderer.setMRT(mrt);
  }
 }
 return {
  async start(progress){
   // Keep several independent pipelines in flight. Three awaits each draw
   // inside a batch. One long list idles the other GPU compiler workers.
   const lanes=Math.min(6,active.length);
   const tally=Array(lanes).fill(0);
   await Promise.all(tally.map((_,lane)=>{
    const work=active.filter((_,index)=>index%lanes===lane);
    return compile(work,e=>{
     tally[lane]=e.total?work.length*e.loaded/e.total:0;
     progress?.({loaded:Math.floor(tally.reduce((a,b)=>a+b,0)),total:active.length});
    });
   }));
   active.length=0;first.clear();lazy.clear();seen.clear();
  },
  get remaining(){return pending.length;},
  pump(){
   if(stopped||busy||!pending.length)return;
   const next=pending.shift();if(!next.parent||next.material.visible===false)return;
   busy=true;
   compile([next]).catch(error=>{if(!stopped)console.warn('Deferred material preparation',error);}).finally(()=>{busy=false;});
  },
  dispose(){stopped=true;pending.length=active.length=0;seen.clear();first.clear();lazy.clear();}
 };
}
// Call during the loading screen, before starting the render loop. The optional
// render callback also warms shadow/effect passes, so keep the canvas covered
// until a normal frame has been rendered after this helper restores the scene.
export async function warmSceneMaterials(renderer,scene,camera,{scenePass=null,onProgress=null,warmRender=null}={}){
 const objects=[],materials=new Map(),target=renderer.getRenderTarget(),mrt=renderer.getMRT();
 scene.traverse(object=>{
  let lightVisible=object.visible;if(object.isLight)for(let parent=object.parent;parent;parent=parent.parent)lightVisible&&=parent.visible;
  objects.push({object,visible:object.visible,lightVisible,frustumCulled:object.frustumCulled,layers:object.layers.mask,count:object.isInstancedMesh?object.count:undefined,autoUpdate:object.isLOD?object.autoUpdate:undefined});
  if(object.material)for(const material of Array.isArray(object.material)?object.material:[object.material])if(!materials.has(material))materials.set(material,material.visible);
 });
 try{
  // compileAsync uses the regular visibility/frustum traversal. An empty forest
  // pool or the distant canyon otherwise compiles only on its first appearance.
  // Preserve the live light set: adding inactive lights changes every lit shader.
  for(const {object,lightVisible} of objects){
   if(object.isLight){object.visible=lightVisible;continue;}
   object.visible=true;object.frustumCulled=false;object.layers.mask|=camera.layers.mask;
   if(object.isInstancedMesh&&object.count===0&&object.instanceMatrix.count>0)object.count=1;
   if(object.isLOD)object.autoUpdate=false;
  }
  for(const material of materials.keys())material.visible=true;
  if(scenePass){
   // Match the color/depth target and MRT used by the gameplay scene pass, not
   // the canvas framebuffer (a different pipeline on WebGPU and WebGL).
   renderer.setRenderTarget(scenePass.renderTarget);renderer.setMRT(scenePass.getMRT());
  }
  await renderer.compileAsync(scene,camera,null,onProgress);
  if(warmRender){
   // Three deliberately skips shadow renders in compileAsync. A loading-only
   // frame includes every casting material while the temporary visibility and
   // culling overrides still hold. Pipelines manage their own render targets.
   renderer.setRenderTarget(target);renderer.setMRT(mrt);
   await warmRender();
  }
 }finally{
  renderer.setRenderTarget(target);renderer.setMRT(mrt);
  for(const state of objects){
   const {object}=state;object.visible=state.visible;object.frustumCulled=state.frustumCulled;object.layers.mask=state.layers;
   if(state.count!==undefined)object.count=state.count;
   if(state.autoUpdate!==undefined)object.autoUpdate=state.autoUpdate;
  }
  for(const [material,visible] of materials)material.visible=visible;
 }
}
