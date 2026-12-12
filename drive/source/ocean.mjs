import {buildOceanWaveProfile,oceanWavePhase} from './ocean-wave-profile.mjs';
import {OceanGridStream} from './ocean-grid-stream.mjs';
import {waterExists,COASTAL_WATER_EXTENT} from './expedition.mjs';
import * as THREE from 'three/webgpu';
import {Fn,uniform,positionGeometry,positionWorld,cameraPosition,vec2,vec3,vec4,float,color,mix,sin,cos,pow,abs,max,normalize,dot,reflect,smoothstep,length,fract,mx_noise_float,texture,attribute} from 'three/tsl';
import {shore,baseHeight} from './terrain.mjs';
import {FluidDetail} from './fluid-detail.mjs';
import {WakeField} from './wake-field.mjs';
import {waterSurfaceHeight,COASTAL_WAKE_LIMITS} from './ocean-height.mjs';
import {archipelagoRegion,islandOceanBed,preloadIslandBathymetry,islandBathymetryGrid} from './coastal-islands.mjs';
// A single small planar pass for the foreshore. Reflect geometry about mean
// sea level instead of rendering the entire expedition a second time. Store
// its original projection so frames between captures stay world-anchored.
export class CoastalLight{
 constructor(mobile){
  this.mobile=mobile;
  this.target=new THREE.RenderTarget(mobile?288:544,mobile?176:336,{generateMipmaps:false});
  this.target.texture.name='Tidal mirror';
  this.scene=new THREE.Scene();
  this.flip=new THREE.Matrix4().makeScale(1,-1,1).setPosition(0,-.36,0);
  this.project=uniform(new THREE.Matrix4());
  this.strength=uniform(0);
  this.cloud=uniform(new THREE.Vector2());
  this.matrix=new THREE.Matrix4();this.last=-Infinity;this.parts=[];this.tint=new THREE.Color();
  this.clearColor=new THREE.Color();
 }
 // The same moving light field crosses the terrain, truck and water.
 shade(world){
  const x=world.x.sub(this.cloud.x),z=world.y.sub(this.cloud.x.mul(.19));
  const bands=sin(x.mul(.055).add(z.mul(.031)).add(sin(z.mul(.127)).mul(.57)))
   .add(sin(z.mul(.102).sub(x.mul(.024))).mul(.61))
   .add(sin(x.mul(.24).add(z.mul(.17))).mul(.15));
  return smoothstep(-.54,1.14,bands).mul(this.cloud.y);
 }
 sample(distortion,heightOffset=0){
  const pos=vec4(positionWorld.x,positionWorld.y.sub(heightOffset),positionWorld.z,1);
  const clip=this.project.mul(pos);
  const uv=clip.xy.div(clip.w.max(.01)).mul(vec2(.5,-.5)).add(.5).add(distortion);
  const fade=smoothstep(0,.055,uv.min(float(1).sub(uv)).x.min(uv.y.min(float(1).sub(uv.y))))
   .mul(smoothstep(.1,1,clip.w)).mul(float(1).sub(smoothstep(45,115,clip.w)));
  const texel=texture(this.target.texture,uv.clamp(.001,.999));
  return vec4(texel.rgb,texel.a.mul(fade).mul(this.strength));
 }
 attach(truck,islands,shoreLife){
  this.truck=truck;this.islands=islands;
  const add=(source,hex,owner=source)=>{
   if(!source?.geometry)return;
   const mat=new THREE.MeshBasicMaterial({color:hex,side:THREE.DoubleSide,fog:false,toneMapped:false});
   const copy=source.isInstancedMesh?new THREE.InstancedMesh(source.geometry,mat,source.instanceMatrix.count):new THREE.Mesh(source.geometry,mat);
   copy.matrixAutoUpdate=false;copy.frustumCulled=false;
   this.scene.add(copy);
   this.parts.push({source,copy,owner,base:mat.color.clone()});
  };
  for(const [source,hex] of [[islands.trunks,0x643e33],[islands.crowns,0x334633],[islands.rocks,0x997b64],
   [islands.wreckCollision,0x823d2a],[islands.wreckDetail,0xb2794e]])add(source,hex,islands.group);
  if(!this.mobile){add(shoreLife.trunks,0x634533);add(shoreLife.crowns,0x424935);}
  // Keep the actual body silhouette and moving wheels. Skip tiny accessories,
  // transparent overlays and lighting helpers which cannot resolve at this scale.
  const parts=[];
  truck.traverseVisible(part=>{
   if(!part.isMesh||part.isInstancedMesh||part.material.transparent||!part.material.color)return;
   const g=part.geometry;if(!g.boundingBox)g.computeBoundingBox();
   const v=g.boundingBox.getSize(new THREE.Vector3()).multiply(part.getWorldScale(new THREE.Vector3()));
   const area=v.x*v.y+v.x*v.z+v.y*v.z;
   if(area>.17)parts.push({part,area});
  });
  for(const {part} of parts.sort((a,b)=>b.area-a.area).slice(0,this.mobile?14:28)){
   add(part,part.material.color.clone().multiplyScalar(.82).addScalar(.019),truck);
  }
 }
 update(renderer,camera,position,origin,quality,time,force=false){
  const d=position.x-shore(position.z);
  const prime=!this.initialized;
  const available=d<65&&position.y<13&&camera.position.y>-.12;
  const low=quality.mode==='smooth'||(quality.mode==='auto'&&quality.level<2);
  if((!available&&!prime)||!this.truck){
   this.strength.value=0;
   if(!this.initialized){renderer.initRenderTarget(this.target);this.initialized=true;}
   return;
  }
  const interval=1/(this.mobile?(low?10:18):(low?18:30));
  const shifted=this.ox!==origin.x||this.oz!==origin.z;
  if(!force&&!shifted&&this.strength.value>0&&time>=this.last&&time-this.last<interval)return;
  this.initialized=true;this.ox=origin.x;this.oz=origin.z;this.last=time;
  camera.updateMatrixWorld();this.truck.updateWorldMatrix(true,true);
  this.project.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  this.strength.value=available?1-THREE.MathUtils.smoothstep(d,32,65):0;
  const radius=low?52:this.mobile?74:114;
  const transform=this.matrix;
  for(const {source,copy,owner,base} of this.parts){
   copy.visible=prime||(source.visible&&owner.visible&&(!low||owner===this.truck||owner===this.islands.group));
   if(!copy.visible)continue;
   if(source.isInstancedMesh){
    let n=0;
    for(let i=0;i<source.count;i++){
     source.getMatrixAt(i,transform);transform.premultiply(source.matrixWorld);
     const v=transform.elements;
     if((v[12]-camera.position.x)**2+(v[14]-camera.position.z)**2>radius*radius)continue;
     copy.setMatrixAt(n++,transform);
    }
    // Prime even offscreen instancing layouts once. Otherwise the first
    // view of a palm grove links several programs in the middle of a drive.
    if(!n&&prime)copy.setMatrixAt(n++,transform.makeTranslation(0,-5000,0));
    copy.count=n;if(!n)continue;
    copy.instanceMatrix.clearUpdateRanges();copy.instanceMatrix.addUpdateRange(0,n*16);
    copy.instanceMatrix.needsUpdate=true;
    copy.matrix.copy(this.flip);
   }else copy.matrix.multiplyMatrices(this.flip,source.matrixWorld);
   copy.matrixWorldNeedsUpdate=true;copy.material.color.copy(base).multiply(this.tint);
  }
  const target=renderer.getRenderTarget(),alpha=renderer.getClearAlpha(),mrt=renderer.getMRT();
  renderer.getClearColor(this.clearColor);
  try{
   renderer.setMRT(null);renderer.setRenderTarget(this.target);renderer.setClearColor(0,0);
   renderer.render(this.scene,camera);
  }finally{
   renderer.setRenderTarget(target);renderer.setMRT(mrt);renderer.setClearColor(this.clearColor,alpha);
  }
 }
 dispose(){
  this.target.dispose();
  for(const {copy} of this.parts){copy.material.dispose();if(copy.isInstancedMesh)copy.dispose();}
  this.scene.clear();this.parts.length=0;
 }
}

// Periodic cells at three scales break up the foam. Its density still
// comes from the simulation. Mipmaps keep the flecks stable at a distance.
function foamTexture(){
 const n=192,raw=new Float32Array(n*n),pixels=new Uint8Array(n*n*4);
 let seed=8361;
 const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 for(const [size,gain] of [[15,.48],[34,.32],[75,.20]]){
  const cuts=new Float32Array(size*size*2);
  for(let i=0;i<cuts.length;i++)cuts[i]=.08+random()*.84;
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
   const x=i*size/n,y=j*size/n,X=Math.floor(x),Y=Math.floor(y);
   let d=9,e=9;
   for(let v=Y-1;v<=Y+1;v++)for(let u=X-1;u<=X+1;u++){
    const k=2*(((v+size)%size)*size+(u+size)%size);
    const q=(u+cuts[k]-x)**2+(v+cuts[k+1]-y)**2;
    if(q<d){e=d;d=q;}else if(q<e)e=q;
   }
   raw[j*n+i]+=gain*(1-Math.min(1,(Math.sqrt(e)-Math.sqrt(d))*2.65));
  }
 }
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){
  const k=j*n+i,x=raw[k];
  pixels[k*4]=Math.floor(x*255);
  pixels[k*4+1]=128+(raw[j*n+(i+1)%n]-x)*124;
  pixels[k*4+2]=128+(raw[(j+1)%n*n+i]-x)*124;
  pixels[k*4+3]=255;
 }
 const map=new THREE.DataTexture(pixels,n,n);
 map.wrapS=map.wrapT=THREE.RepeatWrapping;
 map.minFilter=THREE.LinearMipmapLinearFilter;map.magFilter=THREE.LinearFilter;
 map.generateMipmaps=map.needsUpdate=true;
 return map;
}

// GPU swells, fine surface normals and view-dependent sunset reflection. World-space
// phase stays continuous while the mesh streams along the infinite coastline.
export class Ocean{
 constructor(scene,{mobile=false}={}){
  this.coastalLight=new CoastalLight(mobile);
  preloadIslandBathymetry(baseHeight);
  const grid=islandBathymetryGrid(baseHeight),islandPixels=new Uint16Array(grid.data.length);
  for(let i=0;i<islandPixels.length;i++)islandPixels[i]=THREE.DataUtils.toHalfFloat(grid.data[i]);
  this.islandBedGrid={x:grid.x,z:grid.z,width:grid.width,height:grid.height,spacing:grid.spacing};
  this.islandBedTexture=new THREE.DataTexture(islandPixels,grid.width,grid.height,THREE.RedFormat,THREE.HalfFloatType);
  this.islandBedTexture.minFilter=this.islandBedTexture.magFilter=THREE.LinearFilter;this.islandBedTexture.generateMipmaps=false;this.islandBedTexture.needsUpdate=true;
  this.skyTop=uniform(new THREE.Color('#46576c'));this.skyHorizon=uniform(new THREE.Color('#b58073'));this.sunColor=uniform(new THREE.Color('#ffe2af'));this.sunDirection=uniform(new THREE.Vector3(-430,105,-650).normalize());this.brightness=uniform(1);this.waveScale=uniform(1);
  this.cloudColor=uniform(new THREE.Color('#d9c0aa'));this.cloudCover=uniform(.2);
  this.vehicleLights=Array.from({length:4},()=>({position:uniform(new THREE.Vector3()),direction:uniform(new THREE.Vector3(0,0,-1)),radiance:uniform(new THREE.Color(0,0,0)),cone:uniform(new THREE.Vector4(.9,.96,48,1.45))}));this.lightTarget=new THREE.Vector3();
  this.wheelFoam=Array.from({length:4},()=>uniform(new THREE.Vector4()));
  this.wheelImmersion=Array.from({length:4},()=>uniform(0));
  this.clock=uniform(0);this.origin=uniform(new THREE.Vector2());this.center=this.focus=Infinity;this.originKey='';this.bedRows=new Map();this.mobile=mobile;this.nx=mobile?96:128;this.nz=mobile?176:256;this.nearX=mobile?64:80;this.shoreColumns=mobile?8:12;this.focusStep=mobile?10:8;
  this.wake=new WakeField({size:mobile?97:129,spacing:mobile?2/3:.5});this.wakePixels=new Uint16Array(this.wake.count*4);this.wakeTexture=new THREE.DataTexture(this.wakePixels,this.wake.size,this.wake.size,THREE.RGBAFormat,THREE.HalfFloatType);this.wakeTexture.minFilter=this.wakeTexture.magFilter=THREE.LinearFilter;this.wakeTexture.generateMipmaps=false;this.wakeTexture.needsUpdate=true;
  this.wakeOrigin=uniform(new THREE.Vector2());this.wakeSpan=(this.wake.size-1)*this.wake.spacing;this.lastTime=0;this.lastDisturbance=[-Infinity,-Infinity,-Infinity,-Infinity];this.disturbanceInterval=1/(mobile?24:30);
  this.bowAt=[-Infinity,-Infinity];
  this.transportTexture=new THREE.DataTexture(this.wake.transport,this.wake.size,this.wake.size,THREE.RGBAFormat,THREE.UnsignedByteType);
  this.transportTexture.minFilter=this.transportTexture.magFilter=THREE.LinearFilter;
  this.transportTexture.generateMipmaps=false;this.transportTexture.needsUpdate=true;
  // Both shore and river sample the same world-space cloud. On WebGL the
  // base transport grid supplies sediment, foam and displacement directly.
  this.fluidAt=Fn(([p])=>{
   const uv=p.sub(this.wakeOrigin).div(this.wakeSpan).mul((this.wake.size-1)/this.wake.size).add(.5/this.wake.size);
   const base=vec4(0,texture(this.transportTexture,uv).level(0).b,0,0);
   return this.detail?this.detail.sample(p,base):base;
  });
  this.fluidNormal=Fn(([p])=>this.detail?this.detail.slopes(p):vec2(0));
  const wakeAt=Fn(([x,z])=>texture(this.wakeTexture,vec2(x,z).sub(this.wakeOrigin).div(this.wakeSpan).mul((this.wake.size-1)/this.wake.size).add(.5/this.wake.size)).level(0));
  const t=this.clock,origin=this.origin;
  this.film=foamTexture();
  this.foamAt=Fn(([p,drift])=>{
   const u=p.sub(drift.mul(t)).mul(.52);
   const broad=texture(this.film,u.mul(.52).add(t.mul(.038))).rgb;
   const cells=texture(this.film,u.add(broad.gb.mul(.094)).add(vec2(t.mul(-.057),t.mul(.048)))).rgb;
   return mix(cells,broad,.37);
  });
  const coast=Fn(([z])=>float(-36).add(sin(z.mul(.006)).mul(8)).add(sin(z.mul(.019)).mul(3)));
  const bed=attribute('oceanBed','float');
  const islandRegion=Fn(([x,z])=>float(1).sub(smoothstep(-32,-25,x)).mul(smoothstep(-535,-505,x)).mul(smoothstep(-420,-385,z)).mul(float(1).sub(smoothstep(-130,-105,z))));
  // Bed depth must be sampled per pixel, not interpolated across the very broad
  // horizon triangles. The latter stretched a narrow shoal into bright wedges
  // of foam and flooded portions of the distant sandbars.
  const bedAt=Fn(([x,z,fallback])=>{
   const uv=vec2(x.sub(grid.x).add(.5).div(grid.width),z.sub(grid.z).add(.5).div(grid.height));
   return islandRegion(x,z).greaterThan(0).select(texture(this.islandBedTexture,uv).level(0).r,fallback);
  });
  this.islandBedNode=bedAt;
  // One formula builds both CPU contact heights and these shader nodes.
  // Existing bed data also resolves the low, rutted mainland foreshore.
  const nodeMath={add:(a,b)=>float(a).add(b),sub:(a,b)=>float(a).sub(b),mul:(a,b)=>float(a).mul(b),sin,cos,smooth:smoothstep,max,min:(a,b)=>float(a).min(b)};
  const profileAt=(x,z,ground)=>buildOceanWaveProfile(nodeMath,{d:x.sub(coast(z)),z,time:t,depth:float(-.18).sub(bedAt(x,z,ground)),scale:this.waveScale});
  const surface=Fn(([x,z,ground])=>profileAt(x,z,ground).height);
  // The estuary reuses the swell function with its own riverBed attribute.
  // Pass the bed explicitly so shared shader nodes never require an attribute
  // that exists only on a different mesh's geometry.
  const height=(x,z)=>surface(x,z,bed);
  this.surfaceNode=surface;
  const limits=COASTAL_WAKE_LIMITS;
  const coastalGain=Fn(([depth,raw])=>{
   const d=max(depth,0),limit=raw.greaterThanEqual(0).select(d.mul(limits.crestDepth).min(limits.crest),d.mul(limits.troughDepth).min(limits.trough));
   return limit.div(limit.add(abs(raw)).max(.000001)).mul(smoothstep(0,limits.edgeDepth,d));
  });
  const coastalWake=Fn(([depth,raw])=>raw.mul(coastalGain(depth,raw)));
  this.coastalWakeNode=coastalWake;this.coastalWakeGainNode=coastalGain;
  const material=new THREE.MeshBasicNodeMaterial({transparent:true,depthWrite:false,side:THREE.FrontSide});
  material.positionNode=Fn(()=>{
   const p=positionGeometry.xz.add(origin),base=height(p.x,p.y);
   const depth=base.sub(bedAt(p.x,p.y,bed)).max(0);
   const small=this.fluidAt(p).r.mul(smoothstep(.055,.45,depth)).clamp(depth.mul(-.09),depth.mul(.16));
   return vec3(positionGeometry.x,base.add(coastalWake(depth,wakeAt(p.x,p.y).r)).add(small),positionGeometry.z);
  })();
  const world=positionWorld.xz.add(origin),x=world.x,z=world.y,d=x.sub(coast(z)),profile=profileAt(x,z,bed);
  const wake=wakeAt(x,z),base=height(x,z),depth=max(base.sub(bedAt(x,z,bed)),0),offset=coastalWake(depth,wake.r),h=base.add(offset),detail=float(1).sub(smoothstep(30,150,length(cameraPosition.sub(positionWorld)))),fineA=mx_noise_float(vec3(x.mul(.65).add(t.mul(.18)),z.mul(.65),t.mul(.12))).mul(detail),fineB=mx_noise_float(vec3(x.mul(.75),z.mul(.75).sub(t.mul(.2)),float(17))).mul(detail);
  // The derivative of the same soft saturation damps wake normals; the
  // existing analytic swells keep the distant sea smooth at every mesh LOD.
  const limit=wake.r.greaterThanEqual(0).select(depth.mul(limits.crestDepth).min(limits.crest),depth.mul(limits.troughDepth).min(limits.trough));
  const wakeGain=coastalGain(depth,wake.r),slopeGain=wakeGain.mul(limit.div(limit.add(abs(wake.r)).max(.000001)));
  const fluid=this.fluidAt(world),slope=this.fluidNormal(world).mul(smoothstep(.06,.39,depth));
  const textureFoam=this.foamAt(world,vec2(.33,-.07)),air=fluid.b.max(wake.a);
  const sprayNormal=textureFoam.gb.sub(.5).mul(air.mul(1.14).add(.088)).mul(detail);
  const n=normalize(vec3(height(x.sub(.14),z).sub(height(x.add(.14),z)).add(fineA.mul(.055)).sub(wake.g.mul(slopeGain).add(slope.x).add(sprayNormal.x).mul(.28)),float(.28),height(x,z.sub(.14)).sub(height(x,z.add(.14))).add(fineB.mul(.055)).sub(wake.b.mul(slopeGain).add(slope.y).add(sprayNormal.y).mul(.28))));
  const eye=normalize(cameraPosition.sub(positionWorld)),fresnel=pow(float(1).sub(max(dot(eye,n),0)),4).mul(.60).add(.04);
  const skyRay=reflect(eye.negate(),n);
  // Distant water receives the same sky and cloud palette as the atmosphere.
  // Analytic sky fills the gaps in the near-field mirrored silhouettes.
  const reflectedSky=mix(mix(this.skyHorizon,this.skyTop,smoothstep(.025,.60,skyRay.y)),this.cloudColor,this.cloudCover.mul(.32).mul(float(1).sub(smoothstep(.04,.72,skyRay.y))));
  const islands=islandRegion(x,z),lagoon=mix(mix(color('#75c9b2'),color('#216f82'),smoothstep(.2,4,depth)),color('#153b53'),smoothstep(4,28,depth));
  const deep=mix(mix(color('#327e79'),color('#153b53'),smoothstep(2,100,d.negate())),lagoon,islands);
  const scatter=color('#4b9d8d').mul(profile.crest).mul(profile.energy).mul(.16);
  const sunDirection=this.sunDirection;
  const alignment=max(dot(eye,reflect(sunDirection.negate(),n)),0);
  const glitter=pow(alignment,120).mul(.12).add(pow(alignment,550).mul(.75)).add(pow(alignment,18).mul(.055));
  const reflected=reflectedSky.add(this.sunColor.mul(glitter));
  // Water's body colour responds to available daylight as well as its depth.
  // Fixed turquoise formerly looked self-lit against the mauve coastal dusk.
  const ambient=mix(this.skyTop,this.skyHorizon,.62).mul(.60).add(this.sunColor.mul(.34)).add(.18).clamp(.18,1);
  const mirror=this.coastalLight.sample(n.xz.mul(.044).add(wake.gb.mul(.074)));
  const reflection=mix(reflected,mirror.rgb,mirror.a.mul(.94));
  const wetReflect=fresnel.add(mirror.a.mul(.37).mul(float(1).sub(smoothstep(.7,4,depth)))).min(.89);
  const load=smoothstep(.018,.5,fluid.g).mul(smoothstep(.018,.26,depth)).mul(.91);
  const filtered=mix(deep.add(scatter),mix(color('#aa895c'),color('#745c43'),smoothstep(.4,2,depth)),load);
  const waterColor=mix(filtered.mul(ambient),reflection,wetReflect)
   .mul(mix(vec3(1),vec3(.55,.68,.84),this.coastalLight.shade(world)));
  // Foam travels with the wave that produced it. Depth, not a straight
  // shoreline stripe, determines where a crest breaks around reefs and islands.
  const foamNoise=mx_noise_float(vec3(x.sub(t.mul(.72)).mul(.48),z.mul(.64),float(4))).mul(.5).add(.5);
  const bubbles=mx_noise_float(vec3(x.sub(t.mul(.58)).mul(2.3),z.mul(2.0),t.mul(.08))).mul(.5).add(.5);
  const ragged=smoothstep(.26,.63,foamNoise),holes=mix(float(.60),smoothstep(.24,.62,bubbles),detail);
  const crestFoam=profile.breaker.mul(mix(float(.55),float(1),ragged)).mul(holes).mul(.90);
  const trailingFoam=profile.foamTrail.mul(smoothstep(.38,.72,foamNoise)).mul(holes).mul(.47);
  const wetFront=float(1).sub(smoothstep(.05,.34,depth));
  const wash=profile.wash.mul(wetFront).mul(ragged).mul(.66);
  const lace=wetFront.mul(profile.foamTrail.add(profile.wash).min(1)).mul(smoothstep(.56,.78,bubbles)).mul(.24);
  const whitecaps=profile.crest.mul(smoothstep(1.05,1.5,this.waveScale)).mul(smoothstep(2.0,6.0,depth)).mul(smoothstep(.66,.82,foamNoise)).mul(.52);
  // Tire-scale foam lives on the displaced water itself, so it cannot float above waves.
  // Two broken expanding arcs per wheel stay small; the existing wake carries foam away.
  let tireFoam=float(0),occlusion=float(0);
  for(const [index,wheel] of this.wheelFoam.entries()){
   const offset=world.sub(wheel.xy),radius=length(offset),ragged=sin(offset.x.mul(19).add(offset.y.mul(13)).add(t.mul(2))).mul(.025);
   // The transparent surface receives no ground contact shadow. Keep the
   // narrow band of water next to each tyre shaded, even through white foam.
   occlusion=max(occlusion,float(1).sub(smoothstep(.16,.89,radius)).mul(this.wheelImmersion[index]));
   for(let j=0;j<2;j++){
    const phase=fract(wheel.w.add(j*.5)),ringRadius=phase.mul(1.05).add(.28);
    const ring=float(1).sub(smoothstep(.025,.10,abs(radius.add(ragged).sub(ringRadius))));
    const broken=smoothstep(.23,.52,foamNoise.add(sin(offset.x.mul(14).sub(offset.y.mul(17))).mul(.16)));
    tireFoam=max(tireFoam,ring.mul(broken).mul(float(1).sub(phase)).mul(wheel.z));
   }
  }
  this.tireFoamNode=tireFoam;
  this.waterContactLight=float(1).sub(occlusion.mul(.52));
// Foam marks turbulent water, independently of the shallow-depth geometry limiter.
  // Multiplying by wakeGain hid the wake precisely where tyres churn the shallows.
  const naturalFoam=max(max(crestFoam,trailingFoam),wash.add(lace)).max(whitecaps).mul(smoothstep(.008,.09,depth));
  const froth=fluid.b.mul(holes).mul(smoothstep(.015,.16,depth));
  const laceMask=smoothstep(.19,.67,textureFoam.r.add(bubbles.sub(.5).mul(.49)));
  const stirred=max(froth,wake.a.mul(smoothstep(.015,.12,depth)).mul(1.38).min(.94).mul(smoothstep(.12,.52,foamNoise)));
  const foam=max(naturalFoam.mul(mix(float(1),laceMask.mul(.54).add(.66),detail)),max(stirred,tireFoam).mul(laceMask.mul(.95).add(.21))).min(.96);
  // The custom water shader must explicitly receive the vehicle's local lights.
  // Wave/wake normals break the reflection into moving highlights (GGX specular).
  let vehicleSheen=vec3(0);
  for(const light of this.vehicleLights){
   const delta=light.position.sub(positionWorld),distance=length(delta).max(.15),L=delta.div(distance),H=normalize(L.add(eye)),nl=max(dot(n,L),0),nv=max(dot(n,eye),.03),nh=max(dot(n,H),0),vh=max(dot(eye,H),0);
   const cone=smoothstep(light.cone.x,light.cone.y,dot(L.negate(),light.direction)),range=float(1).sub(smoothstep(light.cone.z.mul(.65),light.cone.z,distance));
   const attenuation=cone.mul(range).div(float(1).add(pow(distance,light.cone.w)));
   const a2=float(.026),denom=nh.mul(nh).mul(a2.sub(1)).add(1),distribution=a2.div(denom.mul(denom).mul(Math.PI));
   const fres=float(.025).add(pow(float(1).sub(vh),5).mul(.975)),visibility=nl.div(nl.mul(.82).add(.18)).mul(nv.div(nv.mul(.82).add(.18)));
   const spec=distribution.mul(fres).mul(visibility).div(nl.mul(nv).mul(4).max(.02)).mul(nl);
   const response=spec.mul(2.6).add(nl.mul(.018).add(foam.mul(nl).mul(.10)));
   vehicleSheen=vehicleSheen.add(light.radiance.mul(attenuation).mul(response));
  }
  const foamColor=mix(color('#e8efed'),this.cloudColor,.22).mul(ambient.mul(.40).add(.60));
  material.colorNode=mix(waterColor,foamColor,foam).mul(this.brightness).mul(this.waterContactLight).add(vehicleSheen);

  // The old +12m cutoff crossed submerged sand. Let actual depth feather the
  // moving shoreline, suppressing nearly coplanar water/sand flicker. The mesh
  // ends well inside dry dunes; its outer safety fade is normally occluded.
  const shoreContact=smoothstep(.01,.12,depth);
  const mainlandOpacity=mix(float(.68),float(.94),smoothstep(.12,2,depth)).mul(shoreContact).mul(float(1).sub(smoothstep(COASTAL_WATER_EXTENT-4,COASTAL_WATER_EXTENT,d)));
  material.opacityNode=mix(mainlandOpacity,mix(float(.36),float(.94),smoothstep(.05,3,depth)).mul(smoothstep(.005,.10,depth)),islands).add(load.mul(.25)).min(.98);
  // One constant mesh covers the coast and horizon. Its dense patch follows
  // the truck offshore, so tyre wakes always reach actual surface vertices.
  // Reuse the buffers when the detail window moves; never add an overlay sheet.
  const count=(this.nx+1)*(this.nz+1),positions=new Float32Array(count*3),normals=new Float32Array(count*3),beds=new Float32Array(count),indices=new Uint32Array(this.nx*this.nz*6);
  this.columnOffsets=new Float64Array(this.nx+1);this.rowOffsets=new Float64Array(this.nz+1);
  const nearZ=mobile?128:192,outerZ=(this.nz-nearZ)/2,nearX=this.nearX;
  for(let i=0;i<=this.nx;i++)this.columnOffsets[i]=i<=nearX?12-i*40/nearX:-28-1172*Math.pow((i-nearX)/(this.nx-nearX),1.55);
  for(let j=0;j<=this.nz;j++)this.rowOffsets[j]=j<outerZ?-640+j*(592/outerZ):j<=outerZ+nearZ?-48+(j-outerZ)*96/nearZ:48+(j-outerZ-nearZ)*592/outerZ;
  let k=0;for(let j=0;j<=this.nz;j++)for(let i=0;i<=this.nx;i++){const a=j*(this.nx+1)+i;normals[a*3+1]=1;if(i<this.nx&&j<this.nz){const b=a+1,c=a+this.nx+1;indices.set([a,b,c,b,c+1,c],k);k+=6}}
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));geometry.setAttribute('normal',new THREE.BufferAttribute(normals,3));geometry.setAttribute('oceanBed',new THREE.BufferAttribute(beds,1).setUsage(THREE.DynamicDrawUsage));geometry.setIndex(new THREE.BufferAttribute(indices,1));
  this.surfDistance=1000;this.surfPhase=0;this.surfPoint={x:0,z:0};this.surfTarget={x:0,z:0};this.surfFrameTime=0;this.surfSample={time:-Infinity,x:Infinity,z:Infinity};
  this.material=material;this.mesh=new THREE.Mesh(geometry,material);this.mesh.renderOrder=1;this.mesh.frustumCulled=false;scene.add(this.mesh);
 }
 initFluid(renderer,flow,quality){
  this.flow=flow;this.quality=quality;
  if(renderer.backend.isWebGPUBackend)this.detail=new FluidDetail(renderer,this,this.mobile);
 }
 update(p,time,origin,{budgetMs=Infinity}={}){
  const x=p.x??shore(p.z),w=this.wake;
  w.move(x,p.z);w.currents(this.flow,time);w.step(Math.max(0,time-this.lastTime));this.lastTime=time;
  if(w.dirty){
   const values=w.pack();
   for(let i=0;i<values.length;i++)this.wakePixels[i]=THREE.DataUtils.toHalfFloat(values[i]);
   this.wakeTexture.needsUpdate=true;this.transportTexture.needsUpdate=true;
   this.wakeOrigin.value.set(w.x,w.z);
  }
  const low=this.quality?.mode==='smooth'||this.quality?.level<2;
  this.detail?.tick(x,p.z,time,w.life>0||w.nearEddies,low);
  this.clock.value=time;this.origin.value.set(origin.x,origin.z);this.updateSurf(p,time);
  this.gridStream??=new OceanGridStream(this);
  this.gridStream.update(p,origin,budgetMs);
 }

 // A nearby -1m contour is a useful surf source, including on island
 // shores. Sampling at 2.5Hz keeps terrain work out of the audio render path.
 updateSurf(p,time){
  const x=p.x??shore(p.z),z=p.z,last=this.surfSample,dt=Math.max(0,Math.min(.1,time-this.surfFrameTime)),snap=!Number.isFinite(last.time)||time<last.time||Math.hypot(x-last.x,z-last.z)>20;this.surfFrameTime=time;
  if(time-last.time>=.4||snap){
   const region=archipelagoRegion(x,z);
   if(region>.01){
    const sample=(a,b)=>islandOceanBed(a,b,baseHeight),bed=sample(x,z),gx=(sample(x+3,z)-sample(x-3,z))/6,gz=(sample(x,z+3)-sample(x,z-3))/6;
    const slope=Math.hypot(gx,gz),distance=Math.min(300,Math.abs(bed+1)/Math.max(.035,slope)),factor=Math.max(-60,Math.min(60,(-1-bed)/Math.max(.035,slope)));
    const islandDistance=distance,mainlandDistance=Math.abs(x-shore(z)+8);
    this.surfDistance=mainlandDistance*(1-region)+islandDistance*region;
    this.surfTarget.x=(shore(z)-8)*(1-region)+(x+gx/Math.max(.001,slope)*factor)*region;
    this.surfTarget.z=z+gz/Math.max(.001,slope)*factor*region;
   }else{this.surfDistance=Math.abs(x-shore(z)+8);this.surfTarget.x=shore(z)-8;this.surfTarget.z=z;}
   Object.assign(last,{time,x,z});
  }
  // Irregular shelves can move the estimated contour between samples. Ease
  // the sound source, so a new estimate cannot restart a breaking-wave cycle.
  if(snap){Object.assign(this.surfPoint,this.surfTarget);}else{
   const dx=this.surfTarget.x-this.surfPoint.x,dz=this.surfTarget.z-this.surfPoint.z,k=Math.min(1-Math.exp(-dt*2),4*dt/Math.max(.0001,Math.hypot(dx,dz)));
   this.surfPoint.x+=dx*k;this.surfPoint.z+=dz*k;
  }
  this.surfPhase=oceanWavePhase(this.surfPoint.x-shore(this.surfPoint.z),this.surfPoint.z,time);
 }
 updateWheelFoam(dt,physics,time){
  const velocity=physics.rb?.linvel(),speed=velocity?Math.hypot(velocity.x,velocity.z):Math.abs(physics.speed);
  const still=1-Math.min(1,Math.max(0,(speed-.06)/.14)),k=1-Math.exp(-Math.min(dt,.1)*(still<1?18:5));
  this.wheelFoam.forEach((slot,i)=>{
   const v=slot.value,contact=physics.vehicle.wheelIsInContact(i);
   const c=contact?(physics.wheelPoint?physics.wheelPoint(i):physics.vehicle.wheelContactPoint(i)):null;
   let wet=false;
   if(contact&&c){const x=c.x+physics.origin.x,z=c.z+physics.origin.z;
    wet=waterExists(x,z)&&this.height(x,z,time)>c.y+.025;
    if(wet){v.x=x;v.y=z;}
   }
   const immersion=this.wheelImmersion[i];
   immersion.value+=((wet?1:0)-immersion.value)*(1-Math.exp(-Math.min(dt,.1)*26));
   v.z+=((wet?.60*still:0)-v.z)*k;
   v.w=(v.w+Math.min(dt,.1)*.42)%1;
  });
 }
 updateVehicleLights(rig){
  if(!rig)return;rig.truck.updateWorldMatrix(true,true);
  [ ...rig.beams,rig.rearGlow,rig.backup ].forEach((light,i)=>{const slot=this.vehicleLights[i];light.getWorldPosition(slot.position.value);light.target.getWorldPosition(this.lightTarget);slot.direction.value.copy(this.lightTarget).sub(slot.position.value).normalize();slot.radiance.value.copy(light.color).multiplyScalar(light.intensity);slot.cone.value.set(Math.cos(light.angle),Math.cos(light.angle*(1-light.penumbra)),light.distance,light.decay)});
 }
 height(x,z,time){return waterSurfaceHeight(x,z,time,this.waveScale.value,this.wake.sample(x,z))}
 disturb(mark,speed,heading,time=this.lastTime){
  const wheel=mark.wheel??0,since=time-this.lastDisturbance[wheel];
  if(since>=0&&since+1e-9<this.disturbanceInterval)return false;
  const travel=mark.heading??heading,relative=mark.relativeSpeed??Math.abs(speed);
  const along=-(mark.vx-mark.flowX)*Math.sin(travel)-(mark.vz-mark.flowZ)*Math.cos(travel);
  const signed=relative*(Math.sign(along)||Math.sign(speed)||1);
  const turn=relative>.5&&Number.isFinite(along)?Math.atan2((mark.flowX-mark.vx)*Math.sign(signed),(mark.flowZ-mark.vz)*Math.sign(signed)):travel;
  const slip=Math.max(mark.slip||0,mark.churn||0);
  if(!this.wake.stamp(mark.x,mark.z,signed,slip,turn))return false;
  if(mark.depth>.025)this.wake.churn(mark,travel,signed,time,mark.erodibility??.45);
  this.lastDisturbance[wheel]=time;return true;
 }
 bow(probe,side,heading,reverse,time){
  const i=side===1?1:0,since=time-this.bowAt[i];
  if(since>=0&&since+1e-9<this.disturbanceInterval)return false;
  if(!this.wake.bow(probe,side,heading,reverse))return false;
  this.bowAt[i]=time;return true;
 }
 clear(){this.detail?.reset();this.bowAt.fill(-Infinity);this.wake.clear();this.lastDisturbance.fill(-Infinity);this.wheelFoam.forEach((slot,i)=>{slot.value.set(0,0,0,i*.21);this.wheelImmersion[i].value=0;})}
 dispose(){this.film.dispose();this.detail?.dispose();this.transportTexture.dispose();this.coastalLight.dispose();this.gridStream?.dispose();this.bedRows.clear();this.mesh.geometry.dispose();this.material.dispose();this.wakeTexture.dispose();this.islandBedTexture.dispose()}
}
