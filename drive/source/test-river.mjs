import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import {DrivePhysics,RAPIER} from './physics.mjs';
import {SandField,clamp,baseHeight} from './terrain.mjs';
import {TerrainView} from './terrain-view.mjs';
import {BeachLife} from './beach-life.mjs';
import {BeachObstacles} from './obstacles.mjs';
import {riverRocksNear} from './river-rocks.mjs';
import {Ocean} from './ocean.mjs';
import {RiverView} from './river-view.mjs';
import {WaterFlow} from './water-flow.mjs';
import {riverBounds,riverZ,riverWidth,riverLevel} from './expedition.mjs';
// A single submerged collider at the apex of a bend isolates the two
// deflected shoulders and the downstream recirculation from the other stones.
{
 const flow=new WaterFlow(),x=140+Math.PI/.05,z=riverZ(x),level=riverLevel(x);
 const geometry=new THREE.BoxGeometry(1.3,.55,1.3),mesh={geometry};
 const rock={x,z,y:level-.15,transform:new THREE.Matrix4().elements};
 const registry={key:'a',groups:new Map([[mesh,{entries:[rock]}]])};
 flow.update(registry,{x,z},0);
 assert.equal(flow.obstacles.length,1);
 const r=flow.obstacles[0].radius,up=flow.sample(x+r,z+r),down=flow.sample(x+r,z-r);
 assert(up.z>.25&&down.z<-.25,'Flow splits to opposite sides at the upstream face');
 assert(flow.sample(x,z+r*1.32).x< -1.4,'Water accelerates around a shoulder');
 assert.equal(Math.abs(flow.sample(x,z).x),0,'No current through the solid core');
 const lee=flow.sample(x-2*r,z);
 assert(lee.x>0,'Downstream separation produces a return flow');
 const n=65,spacing=.25,[X,Z,B,T]=Array.from({length:4},()=>new Float32Array(n*n));
 flow.raster(x-8,z-8,n,spacing,X,Z,B,T,0);
 assert.equal(B[32*n+32],1);assert(Math.max(...T)>.25);
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){
  const k=j*n+i,v=flow.sample(x-8+i*spacing,z-8+j*spacing);
  assert(Math.hypot(v.x-X[k],v.z-Z[k])<1e-5,'Hull and grid see the same velocity');
  assert(Math.hypot(v.x,v.z)<=2.50001,'Current stays bounded');
 }
 flow.raster(x-1,z-1,9,spacing,X,Z,B,T,0);
 for(let i=0;i<9;i++)assert(T[i]===0&&T[72+i]===0&&T[9*i]===0&&T[9*i+8]===0,'No clamped foam streaks beyond the solver edge');
 const revision=flow.revision;
 flow.update(registry,{x,z},.02);assert.equal(flow.revision,revision);
 flow.update(registry,{x,z},.85);
 assert(flow.revision>revision&&Math.abs(flow.sample(x-2*r,z).z-lee.z)>.025,'Lee eddies vary with time');
 rock.y=level-.50;registry.key='b';flow.update(registry,{x,z},1);
 assert(flow.obstacles[0].blockage>0&&flow.obstacles[0].blockage<1,'A sunk boulder allows overtopping');
 rock.y=level+.85;registry.key='c';flow.update(registry,{x,z},1);
 assert.equal(flow.obstacles.length,0,'Dry objects never dam the river');
 Object.assign(rock,{x:-49,z:0,y:-.28});registry.key='d';
 flow.update(registry,rock,1);assert.equal(flow.obstacles.length,1,'A rock in the surf disturbs the same field');
 const before=flow.sample(-47,0).x;flow.update(registry,rock,2.5);
 assert(Math.abs(flow.sample(-47,0).x-before)>.1,'The wave orbit changes the incident coastal flow');
 flow.raster(-57,-8,n,spacing,X,Z,B,T,2.5);
 assert(B[32*n+32]>.9&&Math.max(...T)>.01);
 assert(Math.abs(flow.sample(-47,0).x-X[32*n+40])<1e-5);
 geometry.dispose();
}
for(const mobile of [false,true]){
 const scene=new THREE.Scene(),ocean=new Ocean(scene,{mobile}),river=new RiverView(scene,ocean),life=new BeachLife(scene,{mobile});
 const geometry=river.mesh.geometry;assert(geometry.attributes.position.count<47000,'Bounded river geometry');assert(geometry.attributes.position.count>20000,'Tessellation resolves tyre wakes');
 const vertices=geometry.attributes.position,nz=mobile?28:40;
 let edges=0;
 for(let i=0;i<vertices.count;i+=nz+1)for(const j of [i,i+nz]){
  const x=vertices.getX(j),z=vertices.getZ(j),y=vertices.getY(j);
  assert(Math.abs(Math.abs(z-riverZ(x))-riverWidth(x))<.0001,'Water mesh ends at the shared shoreline, without an overhanging skirt');
  if(x>=0&&x<498){assert(Math.abs(y-baseHeight(x,z))<.0001,'Rendered banks meet the actual terrain');edges++;}
  assert(Math.abs(y-riverLevel(x))<.00001,'Water elevation matches the gameplay sampler');
 }
 assert(edges>1000,'Check both banks across the inland reach');
 assert.equal(vertices.getX(0),riverBounds.minX);assert.equal(vertices.getX(vertices.count-1),riverBounds.maxX);
 assert.equal(river.mesh.material.side,THREE.FrontSide,'No visible underside that reads as a floating water slab');
 assert([...geometry.attributes.riverDepth.array].every(v=>Number.isFinite(v)&&v>=0));assert(geometry.attributes.riffle.array.some(v=>v>.3),'Exposed stones produce turbulent patches');
 life.refresh({x:248,z:-336},{x:0,z:0});assert(life.samples.filter(r=>r.river&&Math.hypot(r.x-248,r.z+336)<22).length>70,'Dense riverbed around the crossing');
 const rocks=riverRocksNear(248,-336,22);assert(rocks.some(r=>r.sy<.75)&&rocks.some(r=>r.sy>1.3),'Low crossing stones and taller bank obstacles');
 const positions=life.rocks.instanceMatrix.array.slice();life.refresh({x:249,z:-335},{x:0,z:0});assert.deepEqual(life.rocks.instanceMatrix.array,positions,'Rocks stay fixed within a streaming cell');
 life.dispose();river.dispose();ocean.dispose();
}
const field=new SandField(),p=await DrivePhysics.create(field),scene=new THREE.Scene(),terrain=new TerrainView(scene,p,field),life=new BeachLife(scene),obstacles=new BeachObstacles(p);
// Far visual tiles do not participate in this physics traversal test.
const geometry=terrain.geometry.bind(terrain);terrain.geometry=(...args)=>args[4]?new THREE.PlaneGeometry(1,1):geometry(...args);
const start={x:243,z:-324},target={x:255,z:-355};terrain.update(start.x,start.z);life.refresh(start,p.origin);obstacles.refresh(life);p.reset(start.x,start.z,field.height(start.x,start.z));
obstacles.refresh(life);const current=p.waterFlow=new WaterFlow();current.update(obstacles,p.position(),0);
assert(current.obstacles.length>50&&current.obstacles.length<=current.max,'Actual ford colliders populate the bounded flow field');
const yaw=Math.atan2(-(target.x-start.x),-(target.z-start.z));p.rb.setRotation({x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)},true);p.setRange('LO');p.setCenterLock(true);
for(let i=0;i<240;i++)p.step(1/120,{brake:true});let rockContacts=0,maxRoll=0,reached=false;
for(let i=0;i<18000;i++){
 const pos=p.position(),fwd=p.forward(),heading=Math.atan2(-fwd.x,-fwd.z),desired=Math.atan2(-(target.x-pos.x),-(target.z-pos.z)),error=Math.atan2(Math.sin(desired-heading),Math.cos(desired-heading));
 terrain.update(pos.x,pos.z);if(i%16===0)terrain.refresh();life.refresh(pos,p.origin);obstacles.refresh(life);current.update(obstacles,pos,i/120);p.step(1/120,{gas:p.speed<2.2,turn:clamp(error*3,-1,1)});
 for(let w=0;w<4;w++)if(obstacles.kind(p.vehicle.wheelGroundObject(w))==='rock')rockContacts++;
 const q=p.rb.rotation(),e=new THREE.Euler().setFromQuaternion(new THREE.Quaternion(q.x,q.y,q.z,q.w));maxRoll=Math.max(maxRoll,Math.abs(e.z));
 p.marks.length=0;p.soundEvents.length=0;
 if(Math.hypot(pos.x-target.x,pos.z-target.z)<3){reached=true;break;}
}
console.log({rockContacts,maxRoll,position:p.position(),reached,colliders:obstacles.colliders.length});
assert(rockContacts>30,'Wheels climb physical river stones');assert(maxRoll>.025,'The chassis responds to uneven stones');assert(reached,'The marked ford remains passable in low range');
// A small rigid probe also lands on a rock, proving chassis collision is present.
const rock=riverRocksNear(248,-336,10)[0],probe=p.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(rock.x,rock.y+3,rock.z)),body=p.world.createCollider(RAPIER.ColliderDesc.ball(.12).setMass(30),probe);let hit=false;
for(let i=0;i<240;i++){p.world.step();for(const c of obstacles.colliders)p.world.contactPair(body,c,()=>{hit=true})}assert(hit,'River stones collide with rigid bodies as well as tyre rays');
obstacles.dispose();life.dispose();p.dispose();console.log('River: geometry budget, shallow visibility, stable rock bed, wheel/chassis contacts and ford traversal passed.');
