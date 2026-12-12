import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import {Ocean,CoastalLight} from './ocean.mjs';
for(const mobile of [true,false]){
 const reflection=new CoastalLight(mobile),camera=new THREE.PerspectiveCamera(),truck=new THREE.Group();
 const geometry=new THREE.BoxGeometry(),paint=new THREE.MeshBasicMaterial();
 const hull=new THREE.Mesh(geometry,paint),trunks=new THREE.InstancedMesh(geometry,paint,2);
 hull.position.y=1;truck.add(hull);trunks.setMatrixAt(0,new THREE.Matrix4().makeTranslation(1,1,1));
 trunks.setMatrixAt(1,new THREE.Matrix4().makeTranslation(201,1,1));camera.position.y=2;
 const islands={trunks,group:new THREE.Group()};islands.group.add(trunks);
 reflection.attach(truck,islands,{});
 let target='scene',mrt='normal',alpha=.7,draws=0;
 const color=new THREE.Color(0x315264);
 const renderer={getRenderTarget:()=>target,getMRT:()=>mrt,getClearAlpha:()=>alpha,
  setRenderTarget:t=>target=t,setMRT:m=>mrt=m,getClearColor:c=>c.copy(color),
  setClearColor:(c,a)=>{color.set(c);alpha=a;},
  render:()=>{assert.equal(target,reflection.target);assert.equal(mrt,null);assert.equal(alpha,0);draws++;}};
 const near={x:-32,y:0,z:0},far={x:200,y:21,z:0},origin={x:0,z:0},quality={mode:'auto',level:3};
 const frame=(pos,t)=>reflection.update(renderer,camera,pos,origin,quality,t);
 frame(far,0);assert.equal(draws,1,'Prime the layout at startup');assert.equal(reflection.strength.value,0);
 frame(far,.2);assert.equal(draws,1,'Skip distant water');
 frame(near,.3);assert.equal(draws,2);assert.equal(reflection.strength.value,1);
 assert.equal(reflection.target.width,mobile?288:544);
 assert.equal(reflection.parts.find(p=>p.source===trunks).copy.count,1);
 assert(Math.abs(reflection.parts.find(p=>p.source===hull).copy.matrix.elements[13]+1.36)<1e-6);
 frame(near,.31);assert.equal(draws,2,'Reuse the projection on intervening frames');
 origin.x=200;frame(near,.32);assert.equal(draws,3,'Reproject immediately after a rebase');
 renderer.render=()=>{throw new Error('Interrupted draw')};assert.throws(()=>frame(near,.6),/Interrupted draw/);
 assert.equal(target,'scene');assert.equal(mrt,'normal');assert.equal(color.getHex(),0x315264);assert.equal(alpha,.7);
 reflection.dispose();trunks.dispose();geometry.dispose();paint.dispose();
}
for(const mobile of [false,true]){
 const scene=new THREE.Scene(),ocean=new Ocean(scene,{mobile});ocean.update({z:0},1,{x:0,z:0});
 const first=ocean.mesh.geometry,p=first.attributes.position;
 assert(p.count<40000,'Ocean geometry stays within the mobile/desktop budget');
 assert([...p.array].every(Number.isFinite),'All ocean positions are finite');
 assert(first.attributes.normal.getY(100)>.99,'Surface faces upward');
 ocean.update({z:1},2,{x:0,z:0});assert.equal(ocean.mesh.geometry,first,'Animation updates uniforms without rebuilding the mesh');
 const worldX=p.getX(100),worldZ=p.getZ(100);
 ocean.update({z:1},3,{x:512,z:-512});
 const rebased=ocean.mesh.geometry.attributes.position;
 assert(Math.abs(rebased.getX(100)+512-worldX)<.001&&Math.abs(rebased.getZ(100)-512-worldZ)<.001,'Floating-origin rebase preserves world-space wave phase');
 ocean.update({z:12000},4,{x:512,z:12000});assert.equal(ocean.mesh.geometry.attributes.position.count,p.count,'Endless coast keeps constant geometry size');
 assert.equal(ocean.mesh.geometry,first,'Crossing stream boundaries retains the ocean geometry');
 assert.equal(ocean.mesh.geometry.attributes.position,p,'Streaming reuses the same GPU position buffer');
 const {shore}=await import('./terrain.mjs');
 for(let j=0;j<=ocean.nz;j+=17)for(let i=0;i<=ocean.nx;i+=13){const k=j*(ocean.nx+1)+i,z=p.getZ(k)+12000,x=p.getX(k)+512;assert(Math.abs(x-shore(z)-ocean.columnOffsets[i])<.0003,'Reused grid follows the world coastline without drift')}

  const contacts=Array.from({length:4},(_,i)=>({x:-36+(i%2)*2,y:-1,z:i<2?-1.4:1.4}));
 const physics={speed:0,origin:{x:0,z:0},vehicle:{wheelContactPoint:i=>contacts[i],wheelIsInContact:()=>true}};
 for(let i=0;i<60;i++)ocean.updateWheelFoam(1/60,physics,1);
 assert(ocean.wheelFoam.every(slot=>slot.value.z>.59),'All four wet tires receive gentle foam even at rest');
 physics.speed=8;for(let i=0;i<60;i++)ocean.updateWheelFoam(1/60,physics,1);
 assert(ocean.wheelFoam.every(slot=>slot.value.z<.001),'Moving forward removes tire rings');
 assert(ocean.wheelImmersion.every(slot=>slot.value>.99),'Contact shading stays with the moving tyres');
 physics.speed=-2;for(let i=0;i<30;i++)ocean.updateWheelFoam(1/60,physics,1);
 assert(ocean.wheelFoam.every(slot=>slot.value.z<.001),'Reverse also keeps rings off');
 physics.speed=0;for(let i=0;i<90;i++)ocean.updateWheelFoam(1/60,physics,1);
 assert(ocean.wheelFoam.every(slot=>slot.value.z>.59),'Stopping restores gentle rings');
 physics.rb={linvel:()=>({x:.5,y:0,z:0})};for(let i=0;i<45;i++)ocean.updateWheelFoam(1/60,physics,1);
 assert(ocean.wheelFoam.every(slot=>slot.value.z<.001),'Sideways sliding removes rings too');
 delete physics.rb;
 physics.origin={x:512,z:-512};contacts.forEach(c=>{c.x-=512;c.z+=512});ocean.updateWheelFoam(1/60,physics,1);
 assert.equal(ocean.wheelFoam[0].value.x,-36,'Foam remains at the world-space wheel after rebasing');
 contacts.forEach(c=>c.y=3);for(let i=0;i<90;i++)ocean.updateWheelFoam(1/60,physics,1);
 assert(ocean.wheelFoam.every(slot=>slot.value.z<.001),'Dry tires shed residual foam');
 assert(ocean.wheelImmersion.every(slot=>slot.value<.001),'No lingering dark marks on dry exit');
 ocean.clear();assert(ocean.wheelFoam.every(slot=>slot.value.z===0),'Recovery/reset clears wheel foam');

 assert.equal(scene.children.length,1,'Streaming does not accumulate ocean meshes');ocean.dispose();
 console.log({mobile,vertices:p.count});
}
console.log('Ocean mesh, streaming, animation budget and rebase checks passed');

// A render frame can consume several physics marks for each wheel. Keep one
// bounded disturbance cadence regardless of how many marks were batched.
for(const mobile of [false,true]){
 const {riverZ}=await import('./expedition.mjs'),scene=new THREE.Scene(),ocean=new Ocean(scene,{mobile}),z=riverZ(248);
 ocean.update({x:248,z},0,{x:0,z:0});const pixels=ocean.wakePixels,texture=ocean.wakeTexture;
 const run=duplicates=>{
  ocean.clear();
  for(let frame=0;frame<120;frame++){
   const time=frame/120;
   for(let repeat=0;repeat<duplicates;repeat++)for(let wheel=0;wheel<4;wheel++)ocean.disturb({x:248+(wheel%2? .85:-.85),z:z-time*4+(wheel<2?-1.3:1.3),wheel,slip:0},22.352,0,time);
   ocean.wake.step(1/120);
  }
  return {impulses:ocean.wake.impulses,height:ocean.wake.height.slice()};
 };
 const normal=run(1),batch=run(8);assert.equal(batch.impulses,normal.impulses,'Repeated marks at the same time add no extra wake impulses');assert.deepEqual(batch.height,normal.height,'Batch size cannot change water energy');
 assert(batch.impulses<=(mobile?24:30)*4,'Four wet tires stay within the fixed mobile/desktop wake budget');
 ocean.update({x:248,z},1,{x:0,z:0});const before=ocean.height(248,z-.5,1);ocean.update({x:248,z},1,{x:512,z:-512});
 const after=ocean.height(248,z-.5,1);assert.equal(after,before,'Floating-origin rebase preserves the exact large-wake water sample');
 assert.equal(ocean.wakePixels,pixels);assert.equal(ocean.wakeTexture,texture,'Large wakes reuse the same GPU texture');
 ocean.clear();assert(ocean.disturb({x:248,z,wheel:0,slip:0},22.352,0,0),'Reset releases the cadence even when the clock restarts');
 ocean.dispose();
}
console.log('Ocean wake cadence: repeated mark batches, four-wheel/mobile budgets, reusable texture and reset passed');

// Verify scheduling and resource reuse without a device. The browser
// integration check exercises the actual storage textures and WGSL kernels.
for(const mobile of [true,false]){
 const ocean=new Ocean(new THREE.Scene(),{mobile});
 const quality={mode:'auto',level:2};
 const calls=[];
 const renderer={backend:{},compute(pair){
  assert.equal(pair.length,2);
  calls.push({pair,history:ocean.detail?.history.value});
 }};
 ocean.initFluid(renderer,null,quality);
 assert(!ocean.detail&&calls.length===0,'No storage textures or dispatches on WebGL2');
 renderer.backend.isWebGPUBackend=true;
 ocean.initFluid(renderer,null,quality);
 const g=ocean.detail,tex=g.map;
 assert.equal(g.size,mobile?128:256);
 assert.equal(g.map.type,THREE.HalfFloatType);assert.notEqual(g.map,g.back);
 assert.equal(calls.length,1,'Warm both stages before driving');
 g.tick(0,0,0,false);assert.equal(calls.length,1,'Dry land costs no compute');
 const count=(low,t)=>{
  const start=calls.length;
  for(let i=0;i<120;i++)g.tick(0,0,t+i/120,true,low);
  return calls.length-start;
 };
 const full=count(false,1);assert.equal(full,mobile?30:60);
 assert(count(true,2)<full,'Smooth mode reduces dispatches');
 assert(calls.every(entry=>entry.pair===g.pair)&&g.map===tex);
 g.tick(3,-3,4,true);
 assert.deepEqual(g.shift.value.toArray(),[3/g.span,-3/g.span]);
 assert.equal(calls.at(-1).history,1,'Carry the old patch across a grid shift');
 ocean.clear();assert.equal(g.amount.value,0);
 g.tick(0,0,5,true);assert.equal(calls.at(-1).history,0,'No ghost wakes after recovery');
 ocean.dispose();
}
console.log('WebGPU wake budget, reuse, shift, reset and WebGL2 fallback passed');
