import assert from 'node:assert/strict';
import {DrivePhysics,RAPIER} from './physics.mjs';
import {waterVelocity} from './fording.mjs';
import {VEHICLE_SETUP} from './vehicle-spec.mjs';
import {waterSurfaceHeight,riverWakeOffset,coastalWaterHeight,coastalWakeOffset,oceanHeight,RIVER_WAKE_LIMITS,COASTAL_WAKE_LIMITS} from './ocean-height.mjs';
import {riverZ,riverWidth,riverProfile,riverHeight,riverLevel,waterExists} from './expedition.mjs';
import {baseHeight} from './terrain.mjs';
const dt=1/120;

// Location alone cannot imply water: a dry depression below sea level must
// remain dry, while the real ocean and carved river accept contact forces.
const dry=await DrivePhysics.create();
dry.reset(100,300,-6);dry.step(dt,{});
assert.equal(waterSurfaceHeight(100,300,0),-Infinity,'Dry terrain has no water surface');
assert.equal(dry.rb.userForce().y,0,'Below-sea-level dry terrain receives no phantom buoyancy');
assert(dry.rb.linvel().y<0,'Gravity remains active in a dry depression');
dry.dispose();

// The same wheel can sit on an exposed rock or in water without changing the
// terrain: friction responds to the actual live surface, not a broad river mask.
const p=await DrivePhysics.create();
p.waterHeight=()=>-Infinity;
const floor=p.world.createCollider(RAPIER.ColliderDesc.cuboid(30,.1,30).setTranslation(248,-.1,riverZ(248)));
p.reset(248,riverZ(248),0);
for(let i=0;i<240;i++)p.step(dt,{brake:true});
assert(p.tyres.every(w=>w.contact),'All four wheels settled on the test crossing');
p.rb.setEnabledTranslations(false,false,false,true);p.rb.setEnabledRotations(false,false,false,true);
p.obstacles={has:()=>true,kind:()=> 'rock'};
const contactYs=Array.from({length:4},(_,i)=>p.vehicle.wheelContactPoint(i).y),rockTop=Math.max(...contactYs);
p.waterHeight=()=>rockTop+.015;p.step(dt,{brake:true});
assert(p.tyres.every(w=>w.rock===1&&!w.wet),'Exposed rock audio receives dry contact');
const dryFriction=Array.from({length:4},(_,i)=>p.vehicle.wheelFrictionSlip(i));
assert(dryFriction.every(v=>Math.abs(v-1.9)<1e-5),'Film shallower than 2.5 cm does not create phantom wet rock traction');
p.waterHeight=()=>rockTop+.065;p.step(dt,{brake:true});
for(let i=0;i<4;i++)assert(Math.abs(p.vehicle.wheelFrictionSlip(i)/dryFriction[i]-.82)<1e-5,'Submerged rock uses wet traction at the same threshold as visual effects');
assert(p.tyres.every(w=>w.rock===1&&w.wet),'Wet rock audio receives the same real contact waterline');
p.waterHeight=()=>rockTop-.02;p.step(dt,{brake:true});
for(let i=0;i<4;i++)assert(Math.abs(p.vehicle.wheelFrictionSlip(i)-dryFriction[i])<1e-5,'Emerging contact immediately regains dry grip');

// Sampling remains in world coordinates after the renderer rebases locally.
const before=Array.from({length:4},(_,i)=>({...p.vehicle.wheelContactPoint(i)})),samples=[];
p.rebase(128,-256);p.waterHeight=(x,z,time)=>{samples.push({x,z,time});return -Infinity};
// Rebase static test geometry just as TerrainView does in the application.
floor.setTranslation({x:248-128,y:-.1,z:riverZ(248)+256});
p.step(dt,{brake:true});samples.length=0;p.step(dt,{brake:true});
for(const c of before)assert(samples.some(s=>Math.abs(s.x-c.x)<.01&&Math.abs(s.z-c.z)<.01),'Wheel water samples remain world anchored');
assert(samples.some(s=>Math.abs(s.x-248)<.01&&Math.abs(s.z-riverZ(248))<.01),'Chassis water samples remain world anchored');
assert(samples.every(s=>s.time>0&&Number.isFinite(s.x+s.z)),'Water queries receive finite world coordinates and advancing time');
p.dispose();

// The bounded displaced chassis volume keeps deep water forces finite. These
// force checks use the real rigid body integrator, with gravity kept separate.
async function submerged(level){
 const body=await DrivePhysics.create();body.reset(248,riverZ(248),0);body.waterHeight=()=>level;body.rb.setTranslation({x:248,y:1,z:riverZ(248)},true);body.rb.setLinvel({x:3,y:0,z:0},true);body.step(dt,{});const force=body.rb.userForce();body.dispose();return force;
}
const shallow=await submerged(.5),deep=await submerged(10),deeper=await submerged(100);
assert(shallow.y>0&&shallow.y<24000,'Partial submergence produces proportional buoyancy');
assert.equal(deep.y,24000,'Fully immersed chassis buoyancy stays capped');
assert(Math.abs(deep.x-deeper.x)<1e-4&&deep.y===deeper.y,'Deep water cannot increase drag or displaced volume indefinitely');
assert(deep.x<shallow.x&&deep.x<0,'Water drag opposes the moving chassis and grows with immersion');
const x=248,z=riverZ(x)+riverWidth(x)+1;
assert.equal(waterSurfaceHeight(x,z,0),-Infinity,'Bank outside the physical shoreline has no invisible river');
console.log('Water contact: coherent wet threshold, exposed rock, dry depressions, world rebasing and bounded buoyancy/drag passed.');

// An axle, one side or a single corner can enter first. Use a real rigid
// body to check that the corresponding torque goes into the suspension.
const hull=await DrivePhysics.create(),cx=248,cz=riverZ(cx),probes=hull.fording.probes;
function loadAt(height,{speed=0,vertical=0,roll=0,flow=0}={}){
 hull.reset(cx,cz,0);
 hull.rb.setTranslation({x:cx-hull.origin.x,y:1,z:cz-hull.origin.z},true);
 hull.rb.setRotation({x:0,y:0,z:Math.sin(roll/2),w:Math.cos(roll/2)},true);
 hull.rb.setLinvel({x:0,y:vertical,z:-speed},true);
 hull.waterFlow={sample(x,z,out){out.x=flow;out.z=0;return out}};
 hull.waterHeight=height;hull.step(dt,{});
 return {force:hull.rb.userForce(),torque:hull.rb.userTorque()};
}
const flat=()=>.80,front=loadAt((x,z)=>z<cz-1?.8:-Infinity);
assert.deepEqual(probes.map(q=>q.active),[true,true,false,false,false,false]);
assert(front.torque.x>5000&&Math.abs(front.torque.z)<.1,'Only the leading axle lifts at the bank');
assert(loadAt((x,z)=>z>cz+1?.8:-Infinity).torque.x< -5000,'The rear can enter first in reverse');
assert(loadAt((x,z)=>x>cx?.8:-Infinity).torque.z>2000,'Water lifts the submerged side');
assert(loadAt(flat,{roll:.24}).torque.z<0&&loadAt(flat,{roll:-.24}).torque.z>0,'Hydrostatic roll is restoring');
assert(loadAt(flat,{vertical:-1}).force.y>loadAt(flat,{vertical:1}).force.y,'Submerged damping opposes heave');
const crawl=loadAt(flat,{speed:1.5}),fast=loadAt(flat,{speed:10}),backward=loadAt(flat,{speed:-10});
assert(fast.force.z>crawl.force.z*5&&Math.abs(fast.force.z+backward.force.z)<1,'Bumper load opposes both travel directions');
assert.equal(loadAt(flat).force.x,0,'No still-water side force');
assert(loadAt(flat,{flow:1.2}).force.x>0&&loadAt(flat,{flow:-1.2}).force.x<0,'A local eddy can reverse the downstream load');
const stream=waterVelocity(cx,cz);assert(stream.x<0&&Math.abs(stream.z/stream.x-.25*Math.cos((cx-140)*.025))<1e-6);
assert.deepEqual(waterVelocity(110,300),{x:0,z:0});
const baseline=loadAt(flat,{speed:6,flow:1.2}),pose=probes.map(q=>[q.x,q.z]);
hull.rebase(128,-256);
const rebased=loadAt(flat,{speed:6,flow:1.2});
assert(probes.every((q,i)=>Math.hypot(q.x-pose[i][0],q.z-pose[i][1])<.001),'Displacement stays at the world-space bow');
for(const axis of ['x','y','z']){
 assert(Math.abs(baseline.force[axis]-rebased.force[axis])<1);
 assert(Math.abs(baseline.torque[axis]-rebased.torque[axis])<1);
}
hull.reset(100,300,0);let calls=0;hull.waterHeight=()=>{calls++;return -Infinity};hull.step(dt,{});
assert.equal(probes,hull.fording.probes);assert(probes.every(q=>!q.active&&q.depth===0));assert(calls<=5,'No additional on-land water sampling');
hull.dispose();

// Fast, sudden immersion with all tyres supported must not vault the truck
// over the bumper. Repeat in reverse and with double the physics timestep.
async function entry(direction,step,level){
 const truck=await DrivePhysics.create(),start=300;
 truck.world.createCollider(RAPIER.ColliderDesc.cuboid(30,.1,140).setTranslation(100,-.1,start));
 truck.reset(100,start,0);truck.waterHeight=(x,z)=>(start-z)*direction>4?level:-Infinity;
 for(let i=0;i<2/step;i++)truck.step(step,{brake:true});
 const speed=direction*22.352;
 truck.rb.setLinvel({x:0,y:0,z:-speed},true);
 for(const tyre of truck.tyres)tyre.omega=speed/VEHICLE_SETUP.rollingRadius;
 let maxLift=0,minUp=1,engaged=false;
 const initial=truck.position().y;
 for(let i=0;i<1.1/step;i++){
  truck.step(step,{});
  const q=truck.rb.rotation();
  maxLift=Math.max(maxLift,truck.position().y-initial);
  minUp=Math.min(minUp,1-2*(q.x*q.x+q.z*q.z));
  engaged||=truck.fording.wetProbes>0;
 }
 const result={speed:Math.abs(truck.speed),maxLift,minUp,engaged};truck.dispose();return result;
}
for(const direction of [-1,1]){
 const dryRun=await entry(direction,dt,-Infinity),a=await entry(direction,dt,.52),b=await entry(direction,dt*2,.52);
 assert(a.engaged&&b.engaged&&!dryRun.engaged);
 assert(Math.abs(a.speed-b.speed)<.5&&dryRun.speed-a.speed>2,'Water adds repeatable resistance above normal coasting');
 for(const result of [a,b])assert(result.maxLift<.35&&result.minUp>.90,'High-speed immersion must remain stable');
 console.log('50 mph ford',direction,{dry:dryRun.speed,...a,speedAt60Hz:b.speed});
}
console.log('Hull loads, pressure centres, heave, current reversal, origin rebases and high-speed forward/reverse entry passed.');

// A single shoreline domain serves traction, audio, effects, and sampling,
// including the millimetre-deep fringe and the tapering upstream spring.
for(const x of [-72,-60,-48,-40,-32,-28,0,80,248,475,498,515,519,520,538]){
 for(const side of [-1.5,-1,-.999,-.97,-.7,0,.7,.97,.999,1,1.5]){
  const z=riverZ(x)+riverWidth(x)*side;
  assert.equal(Number.isFinite(waterSurfaceHeight(x,z,2)),waterExists(x,z),`All consumers agree whether water exists at ${x},${side}`);
 }
}
for(const x of [520,525,538])assert.equal(waterSurfaceHeight(x,riverZ(x),2),-Infinity,'Upstream dry terrain never falls back to an invisible ocean');

// Big wakes remain visible in the middle of the ford but lose displacement
// at the shallow shoreline. Even an extreme impulse cannot punch through bed.
for(const depth of [0,.001,.004,.01,.03,.08,.15,.25,.36,.8]){
 const crest=riverWakeOffset(depth,100),trough=riverWakeOffset(depth,-100);
 assert(crest>=0&&crest<=Math.min(RIVER_WAKE_LIMITS.crest,depth*RIVER_WAKE_LIMITS.crestDepth)+1e-12,'Raised crest is limited by available river depth');
 assert(trough<=0&&trough>=-depth*.70-1e-12,'Trough leaves water above the underlying riverbed');
 if(depth<.01)assert(Math.max(crest,-trough)<.0001,'Displacement resolves into the bank rather than leaving a floating edge');
}
assert(riverWakeOffset(.36,1.1)>.95,'Full ford depth supports the large crest of a fast crossing');
assert(riverWakeOffset(.36,.06)===.06,'Raising the crest limit does not amplify a slow crossing');
for(const x of [0,80,160,248,279,350,475,510,519])for(const side of [-.99,-.8,-.6,0,.6,.8,.99]){
 const z=riverZ(x)+riverWidth(x)*side,profile=riverProfile(x,z);
 for(const time of [0,.7,2,3.5,5.3,8])for(const wake of [-.45,0,.07,.6,1.1,100]){
  const h=waterSurfaceHeight(x,z,time,1,wake);
  assert(h>profile.ground,'Combined ripples and wake do not invert the shallow water column');
  assert(h>baseHeight(x,z)-.025,'Bed microtexture stays within the visible waterline tolerance');
 }
}
for(const x of [80,248,475]){
 const z=riverZ(x)+riverWidth(x)*.9999;
 for(const time of [0,1,3])assert(Math.abs(waterSurfaceHeight(x,z,time,1,1.1)-riverLevel(x))<1e-7,'Water meets the mean bank contour without an elevated wake edge');
 assert.equal(waterSurfaceHeight(x,riverZ(x)+riverWidth(x)*1.001,1),-Infinity,'A point just beyond the river bank is dry');
}

// The estuary ends in the same live ocean displacement rather than a separate
// horizontal river sheet. Both ends of the blend have continuous heights.
for(const time of [0,1.3,4,9])for(const wake of [-.25,0,.3]){
 const seaX=-48,seaZ=riverZ(seaX),landX=-28,landZ=riverZ(landX),landProfile=riverProfile(landX,landZ);
 assert(Math.abs(waterSurfaceHeight(seaX,seaZ,time,1,wake)-coastalWaterHeight(seaX,seaZ,time,1,wake))<1e-12,'River mouth starts on the exact ocean surface');
 assert(Math.abs(waterSurfaceHeight(landX,landZ,time,1,wake)-(riverHeight(landX,landZ,time)+riverWakeOffset(landProfile.depth,wake)))<1e-12,'Landward mouth resolves into the shallow river surface');
 for(const edge of [seaX,landX]){
  const a=edge-.001,b=edge+.001,ha=waterSurfaceHeight(a,riverZ(a),time,1,wake),hb=waterSurfaceHeight(b,riverZ(b),time,1,wake);
  assert(Math.abs(ha-hb)<.001,'The longitudinal mouth transition has no height step');
 }
}
console.log('River sampling: shared wet domain, dry spring, depth-limited wakes, shore closure and ocean-mouth continuity passed.');

// The coast has much less depth than the ford. Saturation preserves a water
// column even under extreme impulses, and an undisturbed sea stays identical.
for(const depth of [0,.001,.004,.01,.03,.08,.15,.25,.36,.8,4]){
 for(const raw of [-100,-1.1,-.45,-.01,0,.01,.45,1.1,100]){
  const offset=coastalWakeOffset(depth,raw);
  assert(offset>=-Math.min(COASTAL_WAKE_LIMITS.trough,depth*COASTAL_WAKE_LIMITS.troughDepth)-1e-12,'Coastal trough preserves at least 76% of the available water');
  assert(offset<=Math.min(COASTAL_WAKE_LIMITS.crest,depth*COASTAL_WAKE_LIMITS.crestDepth)+1e-12,'Coastal crest stays proportional to available depth');
  if(depth<.01)assert(Math.abs(offset)<.0001,'Coastal disturbance tapers away at the wet edge');
 }
 assert.equal(coastalWakeOffset(depth,0),0,'Zero wake introduces no water offset');
}
for(const x of [-72,-60,-48,-40])for(const z of [15.3,-50,riverZ(x)])for(const time of [0,1.3,4,9])for(const scale of [.3,1,1.8]){
 assert.equal(coastalWaterHeight(x,z,time,scale,0),oceanHeight(x,z,time,scale),'The original natural sea is bit-for-bit unchanged without a wake');
}
console.log('Coastal sampling: depth-budgeted trough/crest, unchanged natural swells and shared estuary surface passed.');
