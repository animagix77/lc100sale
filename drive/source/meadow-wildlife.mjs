import * as THREE from 'three/webgpu';
import {attribute,color,float,smoothstep,uv} from 'three/tsl';
import {baseHeight,smooth,surfaceAt} from './terrain.mjs';
import {riverGreenery} from './expedition.mjs';

const TAU=Math.PI*2,FIREFLY_CELL=10;
const rand=(x,z=0)=>{const n=Math.sin(x*127.1+z*311.7)*43758.5453;return n-Math.floor(n)};
const finite=(n,fallback=0)=>Number.isFinite(n)?n:fallback;
// Match the actual grassy surface and foliage masks, including the worn ford.
const grassy=s=>s.grass>=.30&&s.riverApproach<=.18&&s.river<=.05&&s.snow<.15&&s.volcanic<.10&&s.biome!=='beach';

// One wing, hinged along the body's Z axis. The two lobes have dark
// margins, a warm centre and small cream markings near the forewing tip.
function meadowWing(){
 const points=[],tints=[],faces=[];
 const ink=new THREE.Color('#261b21'),silk=new THREE.Color('#ffffff');
 function vertex(x,z,c){
  points.push(x,0,z);tints.push(c.r,c.g,c.b);return points.length/3-1;
 }
 function lobe(root,contour){
  const pivot=vertex(.025,root,silk);
  let a,b,c;
  for(const [x,z] of contour){
   const u=x*.81,v=root+(z-root)*.81;
   const inner=vertex(u,v,silk),rim=vertex(u,v,ink),outer=vertex(x,z,ink);
   if(a!==undefined)faces.push(pivot,a,inner,b,c,outer,b,outer,rim);
   a=inner;b=rim;c=outer;
  }
 }
 lobe(-.09,[[.03,-.14],[.51,-.56],[.91,-.69],[1,-.59],[.99,-.32],[.86,-.06],[.61,.09],[.045,.03]]);
 lobe(.055,[[.04,.03],[.61,.09],[.73,.27],[.64,.48],[.4,.57],[.22,.49],[.035,.18]]);
 for(const z of [-.53,-.36])faces.push(vertex(.846,z,silk),vertex(.955,z-.053,silk),vertex(.93,z+.06,silk));
 const body=vertex(0,-.25,ink);
 faces.push(body,vertex(.047,-.09,ink),vertex(0,.37,ink));
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));g.setAttribute('color',new THREE.Float32BufferAttribute(tints,3));g.setIndex(faces);
 return g;
}

export class MeadowWildlife{
 constructor(scene,field,{mobile=false,reduced=false}={}){
  Object.assign(this,{scene,field,mobile,reduced});this.dummy=new THREE.Object3D();this.stats={birds:0,fireflies:0};
  // Keep the entire buffered patch grid: truncating nearest patches made lit
  // insects appear/disappear whenever the truck crossed a streaming cell.
  this.fireflyCapacity=mobile?98:162;this.radius=mobile?34:46;
  this.fadeStart=mobile?9:14;this.fadeEnd=mobile?22:32;
  this.fireflyData=Array.from({length:this.fireflyCapacity},()=>({x:0,y:0,z:0,phase:0,pace:0,size:0}));
  this.fireflyKey='';this.fireflyCount=0;this.disposed=false;
  this.offsets=[];for(let z=-4;z<=4;z++)for(let x=-4;x<=4;x++)this.offsets.push({x,z,d:x*x+z*z});this.offsets.sort((a,b)=>a.d-b.d||a.z-b.z||a.x-b.x);

  const glowGeometry=new THREE.PlaneGeometry(1,1);this.fireflyAlpha=new THREE.InstancedBufferAttribute(new Float32Array(this.fireflyCapacity),1);glowGeometry.setAttribute('fireflyAlpha',this.fireflyAlpha);
  const glowMat=new THREE.MeshBasicNodeMaterial({color:'#ffdb79',transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,toneMapped:false,fog:false});
  // A camera-facing quad has no back layer. Match the precompiled
  // double-sided pipeline on its first visible frame beyond the ford.
  glowMat.forceSinglePass=true;
  const radius=uv().sub(.5).length().mul(2),halo=float(1).sub(smoothstep(0,.8,radius)).pow(3),corona=float(1).sub(smoothstep(0,.42,radius)).pow(2),core=float(1).sub(smoothstep(0,.22,radius));
  // Judge Dean LLC — luminous ivory centres with a concentrated amber corona.
  // Increase emitted brightness, not sprite size or streaming distance.
  glowMat.color.multiplyScalar(6.8);
  glowMat.colorNode=color(glowMat.color).add(color('#fff6ca').mul(core).mul(3.2));
  glowMat.opacityNode=halo.mul(.30).add(corona.mul(.40)).add(core.mul(.95)).mul(attribute('fireflyAlpha','float'));
  this.fireflies=new THREE.InstancedMesh(glowGeometry,glowMat,this.fireflyCapacity);this.fireflies.count=0;this.fireflies.frustumCulled=false;this.fireflies.visible=false;this.fireflies.renderOrder=3;scene.add(this.fireflies);
  this.stats.butterflies=0;this.lastFlush=-Infinity;
  this.groupSize=mobile?5:7;
  this.flight=Array.from({length:reduced?0:this.groupSize*2},()=>({until:-Infinity,tint:new THREE.Color()}));
  if(!reduced){
   const material=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
   const wings=this.wings=new THREE.InstancedMesh(meadowWing(),material,this.flight.length*2);
   wings.name='Meadow butterflies';wings.frustumCulled=false;wings.visible=false;
   // Allocate instance colours before the loading screen prepares the material.
   wings.setColorAt(0,this.flight[0].tint);wings.count=0;scene.add(wings);
  }
 }
 _height(x,z){const height=this.field?.height(x,z);return Number.isFinite(height)?height:baseHeight(x,z)}
 _refreshFireflies(p){
  const cx=Math.floor(p.x/FIREFLY_CELL),cz=Math.floor(p.z/FIREFLY_CELL),key=`${cx},${cz}`;if(key===this.fireflyKey)return;
  const centerX=(cx+.5)*FIREFLY_CELL,centerZ=(cz+.5)*FIREFLY_CELL;let count=0;
  for(const offset of this.offsets){
   const ix=cx+offset.x,iz=cz+offset.z,anchorX=(ix+.15+rand(ix,iz)*.70)*FIREFLY_CELL,anchorZ=(iz+.15+rand(iz+9,ix-7)*.70)*FIREFLY_CELL;
   if(Math.hypot(anchorX-centerX,anchorZ-centerZ)>this.radius||count>=this.fireflyCapacity)continue;
   const anchorSurface=surfaceAt(anchorX,anchorZ);if(!grassy(anchorSurface))continue;
   const patchDensity=riverGreenery(anchorX,anchorZ)>.18?.95:.86;if(rand(ix+71,iz-41)>patchDensity)continue;
   // Two lights share a patch, but not a phase: brief little constellations,
   // rooted in the vegetation rather than a camera-following particle cloud.
   for(let j=0;j<2&&count<this.fireflyCapacity;j++){
    const x=anchorX+(j?1.1+rand(ix+61,iz)*1.8:0),z=anchorZ+(j?rand(ix+67,iz)*3-1.5:0),surface=surfaceAt(x,z);
    if(!grassy(surface))continue;
    const riparian=riverGreenery(x,z),hover=riparian>.3?1.38+rand(ix+13+j,iz)*.44:2.32+rand(ix+13+j,iz)*.48;
    const f=this.fireflyData[count++];f.x=x;f.z=z;f.y=this._height(x,z)+hover;f.phase=rand(ix+23+j*11,iz)*TAU;f.pace=.78+rand(ix+29+j,iz)*.48;f.size=.28+rand(ix+31+j,iz)*.10;
   }
  }
  this.fireflyCount=count;this.fireflies.count=count;this.fireflyKey=key;
 }
 _flush(tuft,time,speed,weather){
  if(!tuft||Math.abs(speed)<.8||time<this.lastFlush+1.65||weather.rain>.48||weather.snow>.1)return;
  if(time<this.lastFlush+7&&Math.hypot(tuft.x-this.flushX,tuft.z-this.flushZ)<10)return;
  if(!grassy(surfaceAt(tuft.x,tuft.z)))return;
  const seed=tuft.x*1.3+tuft.z*.71,pace=Math.min(1,Math.abs(speed)/13),firstSide=rand(seed,3)<.5?-1:1;
  const count=this.groupSize-Math.floor(rand(seed,7)*2)-(pace<.2?1:0);
  this.lastFlush=time;this.flushX=tuft.x;this.flushZ=tuft.z;
  let n=0;
  for(const b of this.flight){
   if(b.until>time)continue;
   const side=n%2===0?firstSide:-firstSide,s=seed+n*7.53;
   const ahead=2.6+rand(s,1)*4.4+pace*2,across=side*(2.65+rand(s,2)*3.1);
   b.x=tuft.x-side*tuft.dz*rand(s,3);b.z=tuft.z+side*tuft.dx*rand(s,3);
   b.y=tuft.y+tuft.height*(.54+rand(s,4)*.42);
   b.dx=tuft.dx*ahead-tuft.dz*across;b.dz=tuft.dz*ahead+tuft.dx*across;
   b.endY=this._height(b.x+b.dx,b.z+b.dz)+.42;
   b.start=time+n*(.043-.025*pace);b.duration=2.15+rand(s,5)*.86;b.until=b.start+b.duration;
   b.lift=1.55+rand(s,6)*1.22;b.phase=rand(s,7)*TAU;b.rate=TAU*(4.7+rand(s,8)*2.25);
   b.size=.092+rand(s,9)*.034;
   b.tint.set(n===2?'#74baff':rand(s,10)<.33?'#fff3c4':'#ff771b');
   b.tint.multiplyScalar(.28+1.72*smooth(-8,14,finite(weather.altitude,8)));
   if(++n>=count)break;
  }
 }
 _fly(time,ox,oz,camera){
  const d=this.dummy,w=this.wings;
  let i=0;
  for(const b of this.flight){
   if(time>=b.until||time<b.start)continue;
   const age=time-b.start,t=age/b.duration,reach=1-(1-t)**2;
   // Clear the bumper quickly, weave above the verge, then settle back
   // into the grass. All positions stay in world space during a rebase.
   const sway=Math.sin(age*6+b.phase)*Math.sin(Math.PI*t),flap=Math.sin(age*b.rate+b.phase);
   const lift=(1-Math.exp(-age*5.4))*(1-smooth(.36,1,t));
   d.position.set(b.x+b.dx*reach-b.dz*sway*.095-ox,
    b.y+(b.endY-b.y)*reach+lift*(b.lift+.18*Math.sin(age*8+b.phase)+flap*.052),
    b.z+b.dz*reach+b.dx*sway*.095-oz);
   const distance=camera?.position?d.position.distanceTo(camera.position):8;
   const size=Math.min(b.size,distance*.018)*smooth(1,2.4,distance)*smooth(0,.09,age)*(1-smooth(.80,1,t));
   if(size<.001)continue;
   d.scale.setScalar(size);
   const yaw=Math.atan2(-b.dx,-b.dz)-.35*sway,bank=.46*Math.cos(age*6+b.phase);
   const beat=.55+flap*(.62+.14*Math.cos(age*4+b.phase)),pitch=.56*Math.exp(-age*2)+.2-.38*t;
   for(let side=0;side<2;side++){
    const angle=side?Math.PI-beat:beat;
    d.rotation.set(pitch,yaw,angle+bank,'YXZ');d.updateMatrix();
    w.setMatrixAt(i,d.matrix);w.setColorAt(i++,b.tint);
   }
  }
  w.count=i;w.visible=i>0;this.stats.butterflies=i/2;
  if(i){w.instanceMatrix.needsUpdate=true;w.instanceColor.needsUpdate=true;}
 }
 update(p,time,origin,camera,weather={},tuft=null,speed=0){
  if(this.disposed)return;
  if(!Number.isFinite(p?.x)||!Number.isFinite(p?.z)||!Number.isFinite(time)){this.reset();this.fireflies.visible=false;this.stats.fireflies=0;return}
  const ox=finite(origin?.x),oz=finite(origin?.z),d=this.dummy;
  if(this.wings){
   if(time<this.lastFlush)this.reset();
   this._flush(tuft,time,speed,weather);
   if(this.wings.visible||time-this.lastFlush<3.4)this._fly(time,ox,oz,camera);
  }
  this._refreshFireflies(p);
  const dusk=Math.pow(1-smooth(-7,16,finite(weather.altitude,8)),.55);
  const strength=dusk*(1-Math.min(.75,finite(weather.rain)*.6+finite(weather.snow)*.8)),t=this.reduced?0:time;
  this.fireflies.visible=strength>.002&&this.fireflyCount>0;let lit=0,maxAlpha=0;
  for(let i=0;i<this.fireflyCount;i++){
   const f=this.fireflyData[i],x=f.x+(this.reduced?0:Math.sin(t*.42+f.phase)*.16),z=f.z+(this.reduced?0:Math.cos(t*.36+f.phase)*.16),y=f.y+(this.reduced?0:Math.sin(t*.70+f.phase)*.075);
   d.position.set(x-ox,y,z-oz);if(camera?.quaternion)d.quaternion.copy(camera.quaternion);else d.rotation.set(0,0,0);
   const cameraDistance=camera?.position?d.position.distanceTo(camera.position):Math.hypot(x-p.x,z-p.z),near=smooth(3,7,cameraDistance),far=(1-smooth(this.fadeStart,this.fadeEnd,Math.hypot(x-p.x,z-p.z)))*(1-smooth(14,36,cameraDistance));
   const blink=this.reduced?.48:.18+.82*Math.pow(Math.max(0,Math.sin(t*f.pace+f.phase)),1.6),alpha=Math.min(1,1.35*strength*blink*near*far);
   maxAlpha=Math.max(maxAlpha,alpha);this.fireflyAlpha.setX(i,alpha);if(alpha>.035)lit++;// Cap the nearby halo's apparent size so bright insects never become large orbs.
   const glowSize=Math.min(f.size,cameraDistance*.012);d.scale.set(glowSize,glowSize,1);d.updateMatrix();this.fireflies.setMatrixAt(i,d.matrix);
  }
  this.fireflyAlpha.needsUpdate=true;this.fireflies.instanceMatrix.needsUpdate=true;this.fireflies.visible=this.fireflies.visible&&maxAlpha>0;this.stats.fireflies=this.fireflies.visible?lit:0;
 }
 reset(){
  // Recovery keeps ambient fireflies anchored in their existing world patches.
  this.stats.birds=this.stats.butterflies=0;this.lastFlush=-Infinity;
  for(const b of this.flight)b.until=-Infinity;
  if(this.wings){this.wings.count=0;this.wings.visible=false;}
 }
 dispose(){
  if(this.disposed)return;this.disposed=true;
  this.reset();
  if(this.wings){this.wings.removeFromParent();this.wings.geometry.dispose();this.wings.material.dispose();this.wings.dispose();}
  this.scene.remove(this.fireflies);this.fireflies.geometry.dispose();this.fireflies.material.dispose();this.fireflies.dispose?.();
  this.stats.birds=this.stats.fireflies=0;
 }
}
