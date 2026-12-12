import * as THREE from 'three/webgpu';
import {puddleAt} from './mud-puddles.mjs';
import {uniform,positionLocal,smoothstep,float,materialColor,materialRoughness,mix,color,mx_noise_float,texture} from 'three/tsl';

const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,Number.isFinite(v)?v:0));
const approach=(value,target,rate,dt)=>target+(value-target)*Math.exp(-rate*dt);
// Separate coats keep a river crossing below the windows while rain wets the roof.
export class WetnessState {
 constructor(){this.rain=0;this.water=0;this.splashHeight=1;this.draining=0;this.amount=0;}
 update(dt,{rain=0,contact=0,depth=0,speed=0}={}){
  if(!Number.isFinite(dt)||dt<=0)return this;
  rain=clamp(rain);contact=clamp(contact);depth=clamp(depth,0,2);speed=Math.abs(Number.isFinite(speed)?speed:0);
  this.rain=rain>.02?approach(this.rain,Math.max(this.rain,rain),.28,dt):this.rain*Math.exp(-dt/75);
  const soaking=contact*clamp(depth*2.2+speed*.045+.18);
  this.water=soaking>.01?approach(this.water,Math.max(this.water,soaking),2.8,dt):this.water*Math.exp(-dt/65);
  if(contact>.01){this.splashHeight=approach(this.splashHeight,clamp(.78+depth*.65+speed*.025,.78,1.70),3,dt);this.draining=Math.max(this.draining,soaking);}
  else this.draining*=Math.exp(-dt/8);
  this.amount=Math.max(this.rain,this.water);
  return this;
 }
 reset(){this.rain=this.water=this.draining=this.amount=0;this.splashHeight=1;}
}

// Four wheel arch lips, front/rear bumper ends, then both ends of each
// sill. The low two bits of each socket select its closest wheel.
const lowerEdges=[[-1.04,.67,-1.08],[1.04,.67,-1.08],[-1.04,.72,1.80],[1.04,.72,1.80],
 [-.73,.54,-2.34],[.73,.54,-2.34],[-.72,.53,2.36],[.72,.53,2.36],
 [-1.01,.40,-.45],[1.01,.40,-.45],[-1.01,.40,.53],[1.01,.40,.53]];
const roofEdges=[[-.82,1.98,-.72],[.82,1.98,-.72],[-.86,1.99,1.27],[.86,1.99,1.27]];

// Two crossed strips per stream keep the water visible from the low wheel
// camera as well as the chase view. All outlets share one bounded draw.
function drainGeometry(segments){
 const normals=[],indices=[],vertices=lowerEdges.length*(segments+1)*4;
 for(let i=0;i<lowerEdges.length;i++)for(let j=0;j<=segments;j++){
  const v=normals.length/3;
  normals.push(0,0,-1,0,0,-1,1,0,0,1,0,0);
  if(j<segments)for(const a of [v,v+2])indices.push(a,a+1,a+4,a+4,a+1,a+5,a+4,a+1,a,a+5,a+1,a+4);
 }
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(vertices*3),3).setUsage(THREE.DynamicDrawUsage));
 geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
 geometry.setIndex(indices);geometry.setDrawRange(0,0);
 return geometry;
}

// Mud sticks to the painted panel in its undamaged, truck-local frame.
// Mesh batching deliberately preserves those coordinates for hinged doors
// and intact coachwork. These bands follow the LC100's GLB panel seams.
function panelMask(left,right,ends){
 const p=positionLocal;
 const side=mix(left,right,smoothstep(-.38,.38,p.x));
 const front=mix(side.x,side.y,smoothstep(-.76,-.69,p.z));
 const rear=mix(side.z,side.w,smoothstep(1.21,1.32,p.z));
 const doors=mix(front,rear,smoothstep(.32,.36,p.z));
 const bonnet=smoothstep(1.13,1.22,p.y).mul(float(1).sub(smoothstep(-1,-.91,p.z))).mul(float(1).sub(smoothstep(.78,.85,p.x.abs())));
 return mix(mix(doors,ends.x,bonnet),ends.y,smoothstep(2.34,2.42,p.z));
}

// Simultaneous deposition and rinsing approach a bounded equilibrium at
// the same rate across refresh rates, even while crossing muddy water.
function coat(value,deposition,wash,dt){
 const rate=deposition+wash;
 return rate>0?approach(value,deposition/rate,rate,dt):value;
}

export class VehicleWetness {
 constructor(scene,truck,{mobile=false,reduced=false,groundHeight=()=>-Infinity,waterHeight=()=>-Infinity}={}){
  this.scene=scene;this.truck=truck;this.reduced=reduced;this.groundHeight=groundHeight;this.waterHeight=waterHeight;
  // Four panels on each side (front fender, two doors, rear quarter),
  // then bonnet and tailgate. Per-wheel contact rates are reused each frame.
  this.panelMud=Array(10).fill(0);
  this.leftMud=uniform(new THREE.Vector4(0,0,0,0));this.rightMud=uniform(new THREE.Vector4(0,0,0,0));
  this.endMud=uniform(new THREE.Vector2());
  this.wheelMud=Array.from({length:4},()=>uniform(0));
  this.wheelWater=Array.from({length:4},()=>uniform(0));
  this.pickup=new Float32Array(4);this.wash=new Float32Array(4);
  this.state=new WetnessState();this.rain=uniform(0);this.splashHeight=uniform(1);this.materials=[];
  this.max=mobile?8:16;this.pool=Array.from({length:this.max},()=>({alive:false,x:0,y:0,z:0,vx:0,vy:0,vz:0,life:0,age:0}));
  this.dummy=new THREE.Object3D();this.point=new THREE.Vector3();this.emitCredit=0;this.serial=0;this.stats={wetness:0,drips:0};
  // Wrap only the original truck surfaces. Snow, lamps and recovery boards keep their own materials.
  const surfaces=[];const body=truck.getObjectByName('Body');body?.traverse(mesh=>{if(mesh.isMesh)surfaces.push({mesh,body:true})});
  for(const [wheel,name] of ['FL','FR','RL','RR'].entries())truck.getObjectByName('Roll_'+name)?.traverse(mesh=>{if(mesh.isMesh)surfaces.push({mesh,body:false,wheel})});
  // Share a single tire material graph across all four corners. The
  // per-draw uniforms avoid warming four copies of every rim, tread and hub.
  const wheelIndex=new WeakMap();
  const tireDirt=uniform(0).onObjectUpdate(({object})=>this.wheelMud[wheelIndex.get(object)]?.value??0);
  const tireWater=uniform(0).onObjectUpdate(({object})=>this.wheelWater[wheelIndex.get(object)]?.value??0);
  const bodyMud=panelMask(this.leftMud,this.rightMud,this.endMud);
  const side=smoothstep(-.42,.42,positionLocal.x);
  const frontWater=mix(this.wheelWater[0],this.wheelWater[1],side);
  const rearWater=mix(this.wheelWater[2],this.wheelWater[3],side);
  const splash=mix(frontWater,rearWater,smoothstep(-.1,1.06,positionLocal.z));
  const converted=new Map();
  for(const {mesh,body:isBody,wheel} of surfaces){
   if(!isBody)wheelIndex.set(mesh,wheel);
   const previous=mesh.material,originals=Array.isArray(previous)?previous:[previous];
   const mapped=originals.map(original=>{
    if(!original?.isMeshStandardMaterial&&!original?.isMeshStandardNodeMaterial)return original;
    if(isBody&&original.name?.startsWith('V5 / cabin /'))return original;
    const key=original.uuid+':'+isBody;if(converted.has(key))return converted.get(key);
    const mat=new THREE.MeshStandardNodeMaterial();mat.copy(original);
    // Preserve the head/tail light emission graph created by VehicleLights.
    if(original.isNodeMaterial){mat.emissiveNode=original.emissiveNode;mat.colorNode=original.colorNode;mat.roughnessNode=original.roughnessNode;}
    const lower=isBody?float(1).sub(smoothstep(this.splashHeight.sub(.28),this.splashHeight.add(.35),positionLocal.y)):float(1);
    const amount=this.rain.max((isBody?splash:tireWater).mul(lower));
    const dirt=isBody?bodyMud:tireDirt;
    const height=isBody?float(1).sub(smoothstep(.54,1.51,positionLocal.y)):float(1);
    const flecks=mx_noise_float(positionLocal.mul(21)).mul(.48).add(.50);
    const crust=smoothstep(.27,.82,flecks.add(dirt.mul(.4))).mul(.77).add(.20);
    const dirtMask=height.mul(dirt).mul(crust);
    const soil=mix(color('#a68258'),color('#704b32'),amount);
    // Keep each textured panel's sampler and UV channel attached to its
    // own map while the renderer builds multiple materials concurrently.
    const paint=mat.colorNode||(mat.map?uniform(mat.color).mul(texture(mat.map)):materialColor);
    mat.colorNode=mix(paint,soil,dirtMask);
    mat.colorNode=mat.colorNode.mul(float(1).sub(amount.mul(isBody?.105:.16)));
    const rough=mat.roughnessNode||materialRoughness;
    mat.roughnessNode=mix(mix(rough,float(.98),dirtMask),rough.mul(.48).max(.12),amount);
    mat.name=(original.name||'Vehicle surface')+' / wet coat';converted.set(key,mat);return mat;
   });
   mesh.material=Array.isArray(mesh.material)?mapped:mapped[0];this.materials.push({mesh,original:previous,mapped});
  }
  this.ownedMaterials=[...converted.values()];
  this.geometry=new THREE.OctahedronGeometry(1,0);
  this.material=new THREE.MeshStandardNodeMaterial({color:'#abcbd0',roughness:.12,metalness:.05,transparent:true,opacity:.62,depthWrite:false});
  this.drops=new THREE.InstancedMesh(this.geometry,this.material,this.max);this.drops.name='Water draining from the LC100';this.drops.frustumCulled=false;this.drops.count=0;this.drops.visible=false;this.drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);scene.add(this.drops);
  this.drainLoad=new Float32Array(4);this.exitAge=new Float32Array(4);
  this.segments=mobile?4:6;
  this.streams=new THREE.Mesh(drainGeometry(this.segments),this.material);
  this.streams.name='Water shedding from bumpers, wheel wells and sills';
  this.streams.frustumCulled=false;this.streams.visible=false;scene.add(this.streams);this.stats.streams=0;
 }
 drain(dt,water,origin,velocity,time,speed){
  // Each corner fills separately. The leading axle starts draining while
  // the rear can still be underwater, including in reverse.
  let live=false;
  for(let i=0;i<4;i++){
   const mark=water.marks?.[i],wet=mark?mark.active:water.contact>0;
   if(wet){
    const incident=clamp((mark?.relativeSpeed??speed)+(mark?.churn||0)*.5,0,18);
    const load=clamp((mark?.depth??water.depth)*1.65)*(.58+incident*.045);
    this.drainLoad[i]=approach(this.drainLoad[i],clamp(load),8,dt);
    this.exitAge[i]=0;
   }else{
    this.exitAge[i]+=dt;
    this.drainLoad[i]*=Math.exp(-dt*(1.15+speed*.035));
    if(this.drainLoad[i]>.055)live=true;
   }
  }
  const geometry=this.streams.geometry,position=geometry.attributes.position;
  let count=0;
  if(live&&!this.reduced){
   this.truck.updateWorldMatrix(true,false);
   for(let i=0;i<lowerEdges.length;i++){
    const w=i%4,load=this.drainLoad[w],age=this.exitAge[w];
    if(!age||load<=.055)continue;
    const socket=lowerEdges[i],p=this.point.set(...socket).applyMatrix4(this.truck.matrixWorld);
    const x=p.x+origin.x,z=p.z+origin.z;
    const floor=Math.max(this.groundHeight(x,z),this.waterHeight(x,z,time));
    const head=Math.min(1.3,p.y-floor-.01);
    if(!(head>.035))continue;
    const radius=(i<4?.039:i<8?.030:.024)*Math.sqrt(load-.055);
    // Solve y = y0 - v*t - g*t²/2. Drag slows a falling packet relative
    // to the moving body, bending the sheet behind that particular corner.
    const initial=.25+.96*load,fall=(Math.sqrt(initial*initial+19.62*head)-initial)/9.81;
    const duration=Math.min(age,fall);
    const vx=velocity.x||0,vz=velocity.z||0;
    for(let j=0;j<=this.segments;j++){
     const f=j/this.segments,t=f*duration,lag=t-(1-Math.exp(-1.55*t))/1.55;
     const phase=(time-t)*27+i*2.1;
     const width=radius*(1-.55*f)*(.92+.24*Math.sin(phase));
     const px=p.x-vx*lag+t*.08*Math.sin(phase),py=p.y-initial*t-4.905*t*t,pz=p.z-vz*lag;
     position.setXYZ(count++,px-width,py,pz);position.setXYZ(count++,px+width,py,pz);
     position.setXYZ(count++,px,py,pz-width);position.setXYZ(count++,px,py,pz+width);
    }
   }
  }
  this.stats.streams=count/(4*(this.segments+1));
  this.streams.visible=count>0;geometry.setDrawRange(0,this.stats.streams*this.segments*24);
  if(count){position.clearUpdateRanges();position.addUpdateRange(0,count*3);position.needsUpdate=true;}
 }
 soilUpdate(dt,tyres,water={}){
  if(!(dt>0&&Number.isFinite(dt)))return;
  const dirt=this.panelMud,throwRate=this.pickup,wash=this.wash;
  for(let i=0;i<4;i++){
   const w=tyres[i],surface=w?.audioSurface,mark=water.marks?.[i];
   const active=mark?Number(mark.active):clamp(water.contact);
   const depth=active?clamp(mark?.depth??water.depth,0,1.5):0;
   const spin=clamp(Math.abs(w?.omega||0)*.092+(w?.slip||0)*.09,0,2.5);
   // The return ford crosses the edge of the mud biome. The water source
   // determines whether the tires are rinsed, not the bank's material tag.
   const clearWater=mark?.active&&Number.isFinite(mark.x)&&Number.isFinite(mark.z)&&!puddleAt(mark.x,mark.z);
   const mud=clearWater?0:clamp(surface?.mud),wet=clearWater?1:clamp(surface?.wet);
   // A muddy depression throws slurry. A clear ford washes the side that
   // actually went through water, with faster removal at the wheel arches.
   const rinse=active*(.11+depth*1.55+spin*.24)*(1-mud*.92);
   const dust=clamp(w?.soft)*.021*(1-clamp(surface?.snow))*(1-wet);
   throwRate[i]=w?.contact?spin*(mud*(.15+.28*wet)+dust)*clamp((w.audioLoad||6000)/6000,.3,1.5):0;
   wash[i]=rinse;
   this.wheelMud[i].value=coat(this.wheelMud[i].value,throwRate[i]*2,rinse*2,dt);
  }
  for(let side=0;side<2;side++){
   const i=side*4,a=side,b=side+2;
   const forward=(tyres[a]?.omega??0)>=0;
   dirt[i]=coat(dirt[i],throwRate[a],wash[a],dt);
   dirt[i+1]=coat(dirt[i+1],throwRate[a]*(forward?.83:.30)+throwRate[b]*.09,wash[a]*.74,dt);
   dirt[i+2]=coat(dirt[i+2],throwRate[a]*.18+throwRate[b]*(forward?.31:.79),wash[b]*.66,dt);
   dirt[i+3]=coat(dirt[i+3],throwRate[b],wash[b],dt);
  }
  dirt[8]=coat(dirt[8],(throwRate[0]+throwRate[1])*.075,(wash[0]+wash[1])*.065,dt);
  dirt[9]=coat(dirt[9],(throwRate[2]+throwRate[3])*.30,(wash[2]+wash[3])*.22,dt);
  this.leftMud.value.fromArray(dirt,0);this.rightMud.value.fromArray(dirt,4);this.endMud.value.fromArray(dirt,8);
 }
 update(dt,weather={},water={},origin={x:0,z:0},velocity={x:0,y:0,z:0},time=0){
  if(!Number.isFinite(dt)||dt<=0)return;
  const speed=Math.hypot(velocity.x||0,velocity.z||0);
  this.state.update(dt,{rain:weather.rain,contact:water.contact,depth:water.depth,speed});
  this.rain.value=this.state.rain;this.splashHeight.value=this.state.splashHeight;this.stats.wetness=this.state.amount;
  for(let i=0;i<4;i++){
   const mark=water.marks?.[i],coat=this.wheelWater[i];
   if(!mark){coat.value=this.state.water;continue;}
   const load=mark.active?clamp((mark.depth??water.depth)*2.2+speed*.045+.18):0;
   coat.value=load>0?approach(coat.value,Math.max(coat.value,load),2.8,dt):coat.value*Math.exp(-dt/65);
  }
  let count=0;const step=Math.min(dt,.1);
  this.drain(step,water,origin,velocity,time,speed);
  for(const d of this.pool){
   if(!d.alive)continue;d.age+=step;d.vy-=9.81*step;d.x+=d.vx*step;d.y+=d.vy*step;d.z+=d.vz*step;
   const floor=Math.max(this.groundHeight(d.x,d.z),this.waterHeight(d.x,d.z,time));
   if(d.age>=d.life||d.y<=floor+.025){d.alive=false;continue;}
  }
  // The short stream breaks up into free droplets. These retain their own
  // world-space position and velocity even if the truck turns or stops.
  const rain=clamp(weather.rain),rate=this.reduced?0:(this.state.draining*10+this.stats.streams*1.9+rain*this.state.rain*5)*(this.max/16);
  this.emitCredit=Math.min(this.emitCredit+rate*step,2);
  if(rate>.02){this.truck.updateWorldMatrix(true,false);while(this.emitCredit>=1){this.emitCredit--;const d=this.pool.find(drop=>!drop.alive);if(!d)break;
   const n=this.serial++,roof=rain>.25&&(n%3===0||this.state.draining<.02),edges=roof?roofEdges:lowerEdges;
   let index=n%edges.length;
   if(!roof)for(let j=0;j<4&&this.wheelWater[index%4].value<.02;j++)index=(index+1)%edges.length;
   this.point.set(...edges[index]).applyMatrix4(this.truck.matrixWorld);
   const x=this.point.x+origin.x,z=this.point.z+origin.z;
   if(this.point.y<=this.waterHeight(x,z,time)+.025)continue;
   const carry=roof?.48:.68+.14*Math.cos(n*3.4);
   Object.assign(d,{alive:true,x,y:this.point.y,z,vx:(velocity.x||0)*carry,vy:-.4,vz:(velocity.z||0)*carry,life:roof?.62:.41,age:0});
  }}else this.emitCredit=0;
  for(const d of this.pool){if(!d.alive)continue;
   this.dummy.position.set(d.x-origin.x,d.y,d.z-origin.z);this.dummy.rotation.set(0,0,0);
   const taper=1-d.age/d.life;this.dummy.scale.set(.012*taper,.024+Math.min(.042,Math.abs(d.vy)*.010),.012*taper);this.dummy.updateMatrix();this.drops.setMatrixAt(count++,this.dummy.matrix);
  }
  this.drops.count=count;this.drops.visible=count>0;if(count)this.drops.instanceMatrix.needsUpdate=true;this.stats.drips=count;
 }
 reset(){
  this.drainLoad.fill(0);this.exitAge.fill(0);this.streams.visible=false;this.streams.geometry.setDrawRange(0,0);this.stats.streams=0;
  this.panelMud.fill(0);this.leftMud.value.setScalar(0);this.rightMud.value.setScalar(0);this.endMud.value.setScalar(0);
  for(let i=0;i<4;i++)this.wheelMud[i].value=this.wheelWater[i].value=0;
  this.state.reset();this.rain.value=0;this.emitCredit=0;for(const d of this.pool)d.alive=false;this.drops.count=0;this.drops.visible=false;this.stats.wetness=this.stats.drips=0;}
 dispose(){this.streams.removeFromParent();this.streams.geometry.dispose();this.drops.removeFromParent();this.geometry.dispose();this.material.dispose();for(const {mesh,original} of this.materials)mesh.material=original;for(const mat of this.ownedMaterials)mat.dispose();this.materials.length=0;}
}
