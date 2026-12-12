import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import {WetnessState,VehicleWetness} from './vehicle-wetness.mjs';
import {VehicleLights} from './vehicle-lights.mjs';
import {VehicleSnow} from './vehicle-snow.mjs';

const coat=new WetnessState();coat.update(1,{rain:1});assert(coat.rain>.2&&coat.rain<.3,'Rain wets progressively');
coat.update(20,{rain:1});assert(coat.rain>.99);
coat.update(10,{});assert(coat.rain>.85&&coat.rain<.9,'Paint stays damp after rainfall');
coat.reset();coat.update(1,{contact:1,depth:.35,speed:4});assert(coat.water>.9&&coat.splashHeight<1.3,'Crossings wet lower body, not an instant roof blanket');
const wet=coat.amount,drain=coat.draining;coat.update(8,{});assert(coat.amount>wet*.85);assert(coat.draining<drain*.38,'Dripping ends before the finish dries');
const amount=coat.amount;coat.update(NaN,{rain:1});coat.update(0,{rain:1});assert.equal(coat.amount,amount);
coat.update(1000,{});assert(coat.amount<.00001);coat.reset();assert.equal(coat.amount,0);

for(const mobile of [false,true]){
 const scene=new THREE.Scene(),truck=new THREE.Group(),body=new THREE.Group();body.name='Body';truck.add(body);scene.add(truck);
 const original=new THREE.MeshStandardMaterial({map:new THREE.Texture(),color:'#718291',roughness:.38,metalness:.3}),shell=new THREE.Mesh(new THREE.BoxGeometry(1.8,1.3,4).translate(0,1.25,0),original);body.add(shell);
 const wheelMaterial=new THREE.MeshStandardMaterial({color:'#202428',roughness:.94}),wheel=new THREE.Mesh(new THREE.SphereGeometry(.4),wheelMaterial),roll=new THREE.Group();roll.name='Roll_FL';roll.add(wheel);truck.add(roll);
 const rollRight=new THREE.Group(),rightWheel=new THREE.Mesh(wheel.geometry,wheelMaterial);rollRight.name='Roll_FR';rollRight.add(rightWheel);truck.add(rollRight);
 const lights=new VehicleLights(truck,{mobile});const lampMat=shell.material,emission=lampMat.emissiveNode;
 const wetness=new VehicleWetness(scene,truck,{mobile,groundHeight:()=>0});
 assert.equal(wetness.max,mobile?8:16);assert.notEqual(shell.material,lampMat);assert.equal(shell.material.emissiveNode,emission);assert.equal(shell.material.map,original.map);assert.equal(shell.material.metalness,original.metalness);
 assert(shell.material.colorNode&&shell.material.roughnessNode);assert.notEqual(wheel.material,wheelMaterial);assert.equal(wheel.material,rightWheel.material,'Wheel-specific dirt reuses the same material graph');
 const snow=new VehicleSnow(truck),snowMaterial=snow.material;
 for(let i=0;i<240;i++)wetness.update(1/60,{rain:.8},{contact:1,depth:.35},{x:0,z:0},{x:1,y:0,z:2},i/60);
 assert(wetness.stats.drips>0);assert(wetness.stats.drips<=wetness.max);assert(wetness.stats.wetness>.8);assert.equal(snow.material,snowMaterial);assert(snow.meshes.every(m=>m.material===snowMaterial));
 assert(wetness.drops.instanceMatrix.array.every(Number.isFinite));
 // Drops already in the air are stored in world coordinates, independent of origin rebases.
 const drop=wetness.pool.find(d=>d.alive);drop.vx=drop.vy=drop.vz=0;const absoluteX=drop.x;truck.position.set(-100,0,-100);
 wetness.update(.001,{rain:0},{},{x:100,z:100},{x:0,y:0,z:0},5);assert.equal(drop.x,absoluteX);
 let slot=wetness.pool.filter(d=>d.alive).indexOf(drop),matrix=new THREE.Matrix4();wetness.drops.getMatrixAt(slot,matrix);assert(Math.abs(matrix.elements[12]-(absoluteX-100))<.00001);
 wetness.reset();assert.equal(wetness.drops.count,0);assert(!wetness.drops.visible);assert.equal(wetness.state.amount,0);
 // Left front tire starts on deep clay. The clean side stays free of mud.
 const tyres=Array.from({length:4},(_,i)=>({contact:true,omega:10,slip:0,soft:i===0?.8:0,audioLoad:6000,audioSurface:{mud:i===0?1:0,wet:i===0?.8:0}}));
 wetness.soilUpdate(6,tyres,{});
 const panels=wetness.panelMud;
 assert(panels[0]>.75&&panels[1]>panels[2]&&panels[2]>panels[3],'Front spray lands progressively on the nearby doors');
 assert(panels.slice(4,8).every(v=>v===0)&&panels[8]>panels[9],'Mud stays local to the throwing tire');
 assert.deepEqual(wetness.leftMud.value.toArray(),panels.slice(0,4),'Body shader receives individual fender and door values');
 for(const t of tyres)t.audioSurface={mud:1,wet:1};
 wetness.soilUpdate(8,tyres,{});
 const before=[...panels],ford={marks:tyres.map((_,i)=>({active:i%2===0,x:406,z:-336.4,depth:i%2===0?.45:0})),contact:.5,depth:.45};
 for(const t of tyres){t.audioSurface={mud:0,wet:1};t.soft=0}
 tyres[0].audioSurface.mud=.94; // The river crosses clay on the return route.
 wetness.soilUpdate(3,tyres,ford);
 wetness.update(1,{},ford);
 assert(panels.slice(0,4).every((v,i)=>v<before[i]*.25),'Only the immersed side washes off');
 assert.deepEqual(panels.slice(4,8),before.slice(4,8));
 assert(wetness.wheelWater[0].value>.8&&wetness.wheelWater[1].value===0);
 assert(wetness.wheelMud[0].value<wetness.wheelMud[1].value*.1);
 wetness.reset();assert(panels.every(n=>n===0)&&wetness.wheelMud.every(u=>u.value===0));
 truck.position.set(0,0,0);
 const crossing={contact:.25,depth:.64,marks:Array.from({length:4},(_,i)=>({active:i===0,depth:.64,relativeSpeed:6}))};
 const forward={x:0,y:0,z:-7},origin={x:0,z:0},drains=wetness.streams.geometry;
 for(let i=0;i<60;i++)wetness.update(1/60,{},crossing,origin,forward,i/60);
 assert.equal(wetness.stats.streams,0,'Submerged corners do not drain');
 crossing.marks[0].active=false;crossing.contact=crossing.depth=0;
 for(let i=0;i<12;i++)wetness.update(1/60,{},crossing,origin,forward,1+i/60);
 assert.equal(wetness.stats.streams,3,'A single corner drains from its wheel well, bumper and sill');
 assert.equal(drains.drawRange.count,3*wetness.segments*24);
 const coords=drains.attributes.position,tail=wetness.segments*4;
 for(let i=0;i<3*(wetness.segments+1)*4;i++){
  assert(coords.getX(i)<-.5&&coords.getY(i)>=0,'Water stays on the wet side and above the ground');
 }
 assert(coords.getZ(tail)>coords.getZ(0)&&coords.getY(tail)<coords.getY(0),'Gravity draws moving runoff down and behind the body');
 // The sheet tapers as it empties. Compare the centre of the lip.
 const anchor=(coords.getX(0)+coords.getX(1))*.5;
 truck.position.x=-100;origin.x=100;
 wetness.update(.001,{},crossing,origin,forward,1.2);
 assert(Math.abs((coords.getX(0)+coords.getX(1))*.5+100-anchor)<.001,'Anchors stay on the moving truck after rebasing');
 assert.equal(wetness.streams.geometry,drains,'No new meshes at the waterline');
 for(let i=0;i<180;i++)wetness.update(1/60,{},crossing,origin,forward,1.2+i/60);
 assert(!wetness.streams.visible);assert.equal(drains.drawRange.count,0);
 wetness.reset();assert(wetness.drainLoad.every(v=>v===0));
 wetness.reduced=true;for(let i=0;i<120;i++)wetness.update(1/60,{rain:1},{contact:1,depth:.5});assert.equal(wetness.stats.drips,0);assert(wetness.state.amount>.9,'Reduced motion keeps wet finish without droplets');
 wetness.update(.05);assert(!wetness.streams.visible,'Reduced motion suppresses cascades too');
 snow.dispose();wetness.dispose();assert.equal(shell.material,lampMat);assert.equal(wheel.material,wheelMaterial);lights.dispose();assert.equal(shell.material,original);assert(!scene.children.includes(wetness.drops));
 assert(!scene.children.includes(wetness.streams));
 original.map.dispose();original.dispose();wheelMaterial.dispose();shell.geometry.dispose();wheel.geometry.dispose();
}
console.log('Vehicle wetness: gradual rain, localized crossing coat, drying/draining, light/texture/snow preservation, bounded drops, rebasing, reset, reduced motion and disposal passed.');
