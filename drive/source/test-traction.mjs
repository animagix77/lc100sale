import assert from 'node:assert/strict';
import {DrivePhysics,RAPIER} from './physics.mjs';
import {SandField,softnessAt} from './terrain.mjs';
import {stepTyre} from './drivetrain.mjs';
const idle={turn:0},dt=1/120;
async function flat(x=-20,sand=null,z=0){const p=await DrivePhysics.create(sand);p.world.createCollider(RAPIER.ColliderDesc.cuboid(300,.1,300).setTranslation(x,-.1,z));p.reset(x,z,0);for(let i=0;i<240;i++)p.step(dt,{...idle,brake:true});return p}

// A tyre already using 60% of its grip sideways has 80% left for propulsion.
function saturated(sideForce,grip=1){
 return stepTyre({omega:48,angle:0},{dt,roadSpeed:4,driveForce:4000,load:6000,soft:.5,depth:0,contact:true,sideForce,grip});
}
const straight=saturated(0),corner=saturated(.6*straight);
assert(Math.abs(corner-.8*straight)<1e-6);
assert.equal(corner,saturated(-.6*straight),'Left and right cornering cost the same grip');
assert(saturated(.6*straight,.8)<corner,'A slick road runs out of grip sooner');
assert(saturated(1e6)>0&&saturated(1e6)<corner,'Transient impulses leave bounded drive force');

const field=new SandField(),slide=await flat(0,field);
try{
 const start=field.stamps;
 slide.marks.length=0;
 for(const w of slide.tyres){w.travel=.16;w.omega=0}
 slide.rb.setLinvel({x:6,y:0,z:0},true);
 slide.step(dt,idle);
 assert.equal(field.stamps-start,4,'Even a purely sideways slide displaces sand under all four wheels');
 assert(slide.marks.every(m=>m.slip>2.5),'A sliding contact throws material without wheelspin');
 // Isolate an unloaded ray while the other three wheels remain supported.
 const suspension=slide.vehicle.wheelSuspensionForce.bind(slide.vehicle);
 slide.vehicle.wheelSuspensionForce=i=>i===0?0:suspension(i);
 slide.marks.length=0;
 for(const w of slide.tyres){w.travel=.16;w.omega=35}
 slide.step(dt,{gas:true});
 assert(slide.vehicle.wheelIsInContact(0),'The ray still reaches the floor');
 assert(slide.tyres[0].force===0&&slide.tyres[0].audioLoad===0,'Zero pressure means no drive force or crunch');
 assert(!slide.marks.some(m=>m.wheel===0)&&slide.marks.length>0,'Only supported tyres disturb the ground');
 console.log('Combined grip and sliding contact',{straight,corner,loadedMarks:slide.marks.length});
 slide.reset(5,0,0);
 slide.step(dt,{gas:true});
 assert(slide.tyres.every(w=>!w.contact&&w.force===0&&w.audioLoad===0),'Respawning clears stale lateral and vertical loads before the next raycast');
}finally{slide.dispose()}

// The snow line packs beneath repeated passes. Leave untouched powder on
// the other side of the truck to check this is a local contact response.
const climb=await flat(312,null,-600);
try{
 const fresh=climb.tyres.map(w=>w.soft);
 climb.sand=new SandField();
 climb.sand.depthAt=x=>x<312?.24:0;
 climb.step(dt,{brake:true});
 for(const [i,w] of climb.tyres.entries()){
  assert(fresh[i]>.3,'Fixture sits on the snow trail');
  if(i%2===0)assert(w.soft<fresh[i]*.8&&w.soft>fresh[i]*.5,'Existing snow ruts provide a firmer bed');
  else assert(Math.abs(w.soft-fresh[i])<.001,'Untouched powder stays loose');
 }
}finally{climb.dispose()}

// Isolate tread response on a 27° climb with 9° camber. Hold the rut depth
// fixed so fresh and packed launches see exactly the same slope.
async function uphillSlip(depth){
 const p=await DrivePhysics.create({depthAt:()=>depth,stamp(){},height:()=>100});
 try{
  const a=27*Math.PI/360,b=9*Math.PI/360;
  const q={x:Math.sin(a)*Math.cos(b),y:-Math.sin(a)*Math.sin(b),z:Math.cos(a)*Math.sin(b),w:Math.cos(a)*Math.cos(b)};
  p.world.createCollider(RAPIER.ColliderDesc.cuboid(50,.1,50).setRotation(q).setTranslation(351,100,-580));
  p.reset(351,-580,100);p.rb.setRotation(q,true);p.setRange('LO');p.setCenterLock(true);
  for(let i=0;i<240;i++)p.step(dt,{brake:true});
  const start=p.position();let peak=0;
  for(let i=0;i<360;i++){
   p.step(dt,{gas:true});
   for(const w of p.tyres){assert(w.contact,'All tyres remain grounded');peak=Math.max(peak,w.slip)}
  }
  assert(start.z-p.position().z>2,'Low range must continue up a snow slope');
  return peak;
 }finally{p.dispose()}
}
const freshSlip=await uphillSlip(0),packedSlip=await uphillSlip(.22);
assert(packedSlip<freshSlip*.95,'Packed snow reduces climbing slip');
console.log('Snow climb peak tread slip (m/s)',{freshSlip,packedSlip});
const p=await flat();for(let i=0;i<600;i++)p.step(dt,{gas:true,turn:0});console.log('HI drive',p.speed,p.position());assert(p.speed>3&&p.speed<22.6);assert(p.position().z<-10);assert(!p.setRange('LO'),'Cannot shift while accelerator is held');for(let i=0;i<300;i++)p.step(dt,{brake:true,turn:0});console.log('brake',p.speed);assert(Math.abs(p.speed)<.2);assert(p.setRange('LO'));for(let i=0;i<720;i++)p.step(dt,{gas:true,turn:0});console.log('LO drive',p.speed);assert(p.speed>1&&p.speed<3.4);p.dispose();
async function hill(range){const p=await DrivePhysics.create();const angle=.48;p.world.createCollider(RAPIER.ColliderDesc.cuboid(100,.1,100).setRotation({x:Math.sin(angle/2),y:0,z:0,w:Math.cos(angle/2)}));p.reset(-22,0,0);p.rb.setRotation({x:Math.sin(angle/2),y:0,z:0,w:Math.cos(angle/2)},true);for(let i=0;i<360;i++)p.step(dt,{brake:true,turn:0});p.setRange(range);const start=p.position();for(let i=0;i<240;i++)p.step(dt,{gas:true,turn:0});const gain=p.position().y-start.y;console.log('hill',range,gain,p.speed);p.dispose();return gain}
const high=await hill('HI'),low=await hill('LO');assert(low>high*1.2&&low>.5,'Low range improves the first two seconds of uphill launch before its road-speed governor limits progress');
const sand=new SandField(),bog=await flat(100,sand);bog.setRange('LO');bog.world.createCollider(RAPIER.ColliderDesc.cuboid(8,2,.3).setTranslation(100,1,-3));let wasStuck=false,maxSpin=0;for(let i=0;i<2400;i++){bog.step(dt,{gas:true,turn:0});wasStuck ||= bog.stuck;maxSpin=Math.max(maxSpin,...bog.tyres.map(w=>Math.abs(w.omega)));}console.log('dig against obstruction',{speed:bog.speed,depth:sand.deepest,maxSpin,wasStuck,soft:softnessAt(100,0)});assert(maxSpin>3,'Tyres spin when blocked');assert(sand.deepest<-.35,'Wheelspin digs deeper than previous ruts');assert(wasStuck,'Driver can bog down');bog.reset(100,15,0);assert(!bog.stuck);assert(bog.tyres.every(w=>w.omega===0));bog.dispose();
function stationary(seconds,hz){const w={omega:0,angle:0},field=new SandField();let dist=0;for(let i=0;i<seconds*hz;i++){stepTyre(w,{dt:1/hz,roadSpeed:0,driveForce:4200,load:6000,soft:.9,depth:field.depthAt(100,0),contact:true,brake:false});dist+=Math.max(0,w.slip-.35)*.8/hz;if(dist>.17){const travel=Math.min(dist,.34);dist-=travel;field.stamp(100,0,1,travel,w.slip)}}return field.deepest}
const d60=stationary(3,60),d120=stationary(3,120);console.log('dig integration',d60,d120);assert(Math.abs(d60-d120)<.035);console.log('Traction, range shifting, climbing, digging and recovery checks passed');
