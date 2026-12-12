import assert from 'node:assert/strict';
import {CameraOrbit} from './camera-orbit.mjs';
import {drivingInput} from './keyboard.mjs';
const near=(a,b)=>assert(Math.abs(a-b)<1e-8,`${a} != ${b}`);
const allArrows=new Set(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown']);
assert.deepEqual(drivingInput(allArrows),{gas:false,reverse:false,brake:false,handbrake:false,turn:0,cruise:false},'Camera keys never move the vehicle');
assert.deepEqual(drivingInput(new Set(['KeyW','KeyA','ArrowUp','ArrowRight'])),{gas:true,reverse:false,brake:false,handbrake:false,turn:1,cruise:false},'WASD and orbit work simultaneously');
assert.equal(drivingInput(allArrows,{gas:.3,turn:-.4,reverse:0}).gas,.3,'Touch retains analog control during camera input');
assert.equal(drivingInput(allArrows,{},true).cruise,true,'Orbit does not cancel cruise');
const orbit=new CameraOrbit();
for(const heading of [0,.8,Math.PI,-2]){
 const o=orbit.offset(heading,10.5,3.7,3.3);
 near(o.x,Math.sin(heading)*10.5+Math.cos(heading)*3.7);near(o.z,Math.cos(heading)*10.5-Math.sin(heading)*3.7);near(o.y,3.3);
}
orbit.nudge('ArrowLeft');assert(orbit.yaw<0&&orbit.active,'A single tap is visible even between render frames');
orbit.reset();orbit.nudge('ArrowUp');assert(orbit.pitch>0);assert(orbit.offset(0,10.5,3.7,3.3).y>3.3);
for(let i=0;i<1000;i++)orbit.update(1/60,new Set(['ArrowUp','ArrowRight']));
assert(orbit.pitch<=1.15&&Math.abs(orbit.yaw)<=Math.PI,'Pitch and continuous rotations stay bounded');
let pose=orbit.offset(0,10.5,3.7,3.3);assert(Object.values(pose).every(Number.isFinite));
const held={yaw:orbit.yaw,pitch:orbit.pitch};orbit.update(.06,new Set());near(orbit.yaw,held.yaw);near(orbit.pitch,held.pitch);
orbit.update(.06,new Set(['ArrowLeft']),{enabled:false});near(orbit.yaw,held.yaw);
orbit.recenter();for(let i=0;i<160;i++)orbit.update(1/60,new Set());assert(!orbit.active);near(orbit.yaw,0);near(orbit.pitch,0);near(orbit.blend,0);
for(let i=0;i<1000;i++)orbit.update(1/60,new Set(['ArrowDown']));pose=orbit.offset(0,10.5,3.7,3.3);assert(pose.y>1,'Low view cannot pass below the target');
orbit.reset();near(orbit.blend,0);near(orbit.yaw,0);assert(!orbit.active);
const outcomes=[];for(const fps of [30,60,120]){const o=new CameraOrbit();for(let i=0;i<fps*2;i++)o.update(1/fps,new Set(['ArrowRight','ArrowUp']));outcomes.push(o)}
near(outcomes[0].yaw,outcomes[1].yaw);near(outcomes[1].yaw,outcomes[2].yaw);near(outcomes[0].blend,outcomes[2].blend);
console.log('Camera orbit: independent driving, touch/cruise preservation, tap/hold, full rotation, pitch limits, recenter, preview freeze, default composition and frame-rate independence passed.');

// The spotter follows the tyre position through pitch and world rebases.
// Photo mode is free to stay on the chosen shot for as long as desired.
import {PhotoOrbit,SpotterCamera,photoFrame} from './chase-camera.mjs';
import {PerspectiveCamera,Vector3,Quaternion,Euler} from 'three/webgpu';
const camera=new PerspectiveCamera(48,1.6,.1,1500),field={height:()=>0};
const origin={x:512,z:-512},local={x:-370,y:.8,z:233},rotation=new Quaternion();
const photo=new PhotoOrbit(),spot=new SpotterCamera();
for(const mobile of [true,false])for(const side of ['left','right']){
 camera.aspect=mobile?.5:1.6;
 for(const pitch of [-.28,0,.36]){
  rotation.setFromEuler(new Euler(pitch,.81,.13,'YXZ'));
  spot.apply(camera,side,local,rotation,field,origin,mobile);camera.updateMatrixWorld();
  const wheel=new Vector3(side==='left'?-.962:.962,-.38,-1.42).applyQuaternion(rotation).add(local).project(camera);
  assert(Math.abs(wheel.x)<.85&&Math.abs(wheel.y)<.85&&wheel.z>0&&wheel.z<1,'Correct front tyre stays in view');
 }
}
photo.reset(.3);photo.scale(.03);near(photo.zoom,.5);photo.scale(40);near(photo.zoom,2.8);
photo.rotate(-133,2);near(photo.elevation,1.43);photo.rotate(.4,-10);near(photo.elevation,-.14);
photo.apply(camera,local,origin,{height:()=>3});assert(camera.position.y>=3.319,'Camera clears even a steep dune');
const pose1=camera.position.clone();photo.apply(camera,local,origin,{height:()=>3});assert.equal(pose1.distanceTo(camera.position),0,'No automatic orbit drift');
console.log('Both wheel cameras retain sight of the selected tire. Photo orbit respects terrain, zoom and pitch bounds.');
// Exercise the same render-pixel crop used for the live matte and JPEG.
// Frame the full lifted body and tyres at unit zoom, including the closest
// sidewall when viewing a long vehicle through a cinema-width crop.
for(const [width,height] of [[320,568],[393,853],[768,1024],[1280,720],[2560,1080],[667,320],[844,390]]){
 camera.aspect=width/height;
 for(const [format,aspect] of Object.entries({full:width/height,square:1,portrait:.8,cinema:2.39})){
  const crop=photoFrame(width,height,format);
  assert(crop.width===width||crop.height===height,'The crop uses the largest available area');
  assert(Math.abs(crop.height*aspect-crop.width)<=.5*Math.max(1,aspect)+1e-8,'Aspect accurate to a render pixel');
  assert(Math.abs(crop.x*2+crop.width-width)<=1&&Math.abs(crop.y*2+crop.height-height)<=1,'Centered crop');
  if(format==='full')assert.deepEqual(crop,{x:0,y:0,width,height});
  for(let yaw=0;yaw<2*Math.PI;yaw+=.19){
   photo.reset(yaw);photo.apply(camera,local,origin,field,format);camera.updateMatrixWorld();
   for(const dx of [-1.12,1.12])for(const dy of [-.85,1.75])for(const dz of [-2.55,2.55]){
    const p=new Vector3(local.x+dx,local.y+dy,local.z+dz).project(camera);
    const u=(p.x+1)*width*.5-crop.x,v=(1-p.y)*height*.5-crop.y;
    assert(u>=0&&u<=crop.width&&v>=0&&v<=crop.height,`Vehicle outside ${format} photo at ${width}x${height}`);
   }
  }
 }
}
console.log('Photo framing passed on seven viewport shapes with all four crops and a complete orbit.');
for(const [width,height,controlsTop] of [[320,568,357],[844,390,280],[667,320,210]]){
 camera.aspect=width/height;
 for(const side of ['left','right']){
  spot.apply(camera,side,local,rotation.identity(),field,origin,width<height,true);camera.updateMatrixWorld();
  for(let a=0;a<Math.PI*2;a+=.06){
   const t=new Vector3(side==='left'?-1.116:1.116,-.36+.426*Math.cos(a),-1.42+.426*Math.sin(a)).add(local).project(camera);
   assert((1-t.y)*height*.5<controlsTop,`The ${side} tire clears the ${width}x${height} control strip`);
  }
 }
}
