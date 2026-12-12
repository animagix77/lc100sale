import {groundSurface,groundNormal,groundDetailFade} from './ground-materials.mjs';
import {canyonProfile} from './canyon.mjs';
import * as THREE from 'three/webgpu';
import {attribute,texture,int,uniform,positionWorld,vec2,sin,float,smoothstep,mix,vec3,mx_noise_float,cameraPosition,normalWorldGeometry} from 'three/tsl';
import {RAPIER} from './physics.mjs';
import {terrainStreamPriority} from './stream-lookahead.mjs';
import {baseHeight,shore,smooth,noise,surfaceAt} from './terrain.mjs';
const SIZE=32,N=64;
const meadow=new THREE.Color('#697c48'),snowColor=new THREE.Color('#dce7ef'),mudColor=new THREE.Color('#594b3b'),stone=new THREE.Color('#777f80');
const canyonStone=new THREE.Color('#827a70'),canyonLayer=new THREE.Color('#565d5b');
const riverSoil=new THREE.Color('#66503a'),riverGravel=new THREE.Color('#8b8070');
const basalt=new THREE.Color('#39363b'),trailStone=new THREE.Color('#75646a');
const wet=new THREE.Color('#655f51'),dry=new THREE.Color('#b8a07c'),shadeColor=new THREE.Color('#82765f'),crest=new THREE.Color('#cabb97');
// Rut walls catch the sunset; compressed troughs stay visibly darker than untouched sand.
function rutShade(offset){return offset<0?1-Math.min(.44,-offset*1.6):1+Math.min(.13,offset*.85)}
// The heightfield keeps the deep, persistent ruts. Fine tread is a local
// 64 m square of 8 m pages projected onto that same moving surface. Only
// touched pages upload. Absolute page coordinates survive physics rebases.
const PAGE=8, PAGES=8, PITCH=.205;
// Water and clay vary over metres. Keep them on a coarser grid than the
// tread blocks, sharing the same world-aligned page slots.
const FILM_SCALE=4,FILM_PAGE=PAGE*FILM_SCALE,FILM_SIZE=FILM_PAGE*PAGES;
class TyreContacts {
 constructor(mobile){
  this.size=mobile?192:256;
  this.scale=this.size/PAGE;
  this.pages=Array(PAGES*PAGES).fill(null);
  this.previous=Array(4).fill(null);
  this.map=new THREE.DataArrayTexture(new Uint8Array(this.size**2*this.pages.length),this.size,this.size,this.pages.length);
  this.map.format=THREE.RedFormat;
  this.map.minFilter=this.map.magFilter=THREE.LinearFilter;
  this.map.needsUpdate=true;
  this.film=new THREE.DataTexture(new Uint8Array(FILM_SIZE**2*2),FILM_SIZE,FILM_SIZE,THREE.RGFormat);
  this.film.minFilter=this.film.magFilter=THREE.LinearFilter;
  this.film.wrapS=this.film.wrapT=THREE.RepeatWrapping;
  this.film.needsUpdate=true;
  this.water=new Float32Array(4);this.clay=new Float32Array(4);
  this.lastDry=0;
  this.body=uniform(new THREE.Vector3(0,-1000,0));
  this.front=uniform(new THREE.Vector2(0,-1));
  this.contacts=this.previous.map(()=>uniform(new THREE.Vector3(0,-1000,0)));
 }
 // Fade before the same texture layer can repeat. Release stale layers even
 // on grass, in the air or during teleports where there are no new prints.
 update(local,forward,physics){
  const {vehicle,origin}=physics;
  this.body.value.copy(local);
  this.front.value.set(forward.x,forward.z).normalize();
  for(let i=0;i<4;i++){
   const hit=vehicle.wheelIsInContact(i)&&physics.wheelPoint(i);
   if(hit)this.contacts[i].value.copy(hit);
   else{this.contacts[i].value.set(0,-1000,0);this.release(i);}
  }
  const x=Math.floor((local.x+origin.x)/PAGE),z=Math.floor((local.z+origin.z)/PAGE);
  if(x===this.x&&z===this.z)return;
  this.x=x;this.z=z;
  for(let i=0;i<this.pages.length;i++){
   const page=this.pages[i];
   if(page&&(Math.abs(page.x-x)>=PAGES/2||Math.abs(page.z-z)>=PAGES/2)){
    if(page.damp)this.dryPage(page,0,0);
    page.data.fill(0);this.pages[i]=null;
    this.map.addLayerUpdate(i);this.map.needsUpdate=true;
   }
  }
 }
 page(x,z){
  const slot=(x&(PAGES-1))+(z&(PAGES-1))*PAGES;
  let page=this.pages[slot];
  if(!page||page.x!==x||page.z!==z){
   const n=this.size**2,data=this.map.image.data.subarray(slot*n,(slot+1)*n);
   if(page?.damp)this.dryPage(page,0,0);
   if(page)data.fill(0);
   page=this.pages[slot]={x,z,data,damp:false};
  }
  this.map.addLayerUpdate(slot);
  return page;
 }
 release(wheel){
  if(wheel===undefined){this.previous.fill(null);this.water.fill(0);this.clay.fill(0)}
  else this.previous[wheel]=null;
 }
 soak(wheel,depth){
  const immersion=smooth(.02,.20,depth);
  this.water[wheel]=Math.max(this.water[wheel],.34+.66*immersion);
  this.clay[wheel]=Math.min(this.clay[wheel],1-immersion);
  this.release(wheel);
 }
 dryPage(page,evaporation,erosion){
  const start=((page.z&(PAGES-1))*FILM_SIZE+(page.x&(PAGES-1)))*FILM_PAGE*2;
  const data=this.film.image.data;
  let live=0;
  for(let y=0;y<FILM_PAGE;y++){
   const row=start+y*FILM_SIZE*2;
   for(let i=row;i<row+FILM_PAGE*2;i+=2){
    data[i]*=evaporation;data[i+1]*=erosion;
    live|=data[i]|data[i+1];
   }
  }
  page.damp=live!==0;this.film.needsUpdate=true;
 }
 dry(time,rain){
  const dt=time-this.lastDry;
  if(dt<.25)return;
  this.lastDry=time;
  const water=Math.exp(-dt*(.115-.075*rain)),clay=Math.exp(-dt*(.012+.10*rain));
  for(const page of this.pages)if(page?.damp)this.dryPage(page,water,clay);
  for(let w=0;w<4;w++)this.water[w]*=water;
 }
 transfer(page,x,z,water,clay){
  const data=this.film.image.data;
  const u=(x-page.x*PAGE)*FILM_SCALE,v=(z-page.z*PAGE)*FILM_SCALE;
  const px=(page.x&(PAGES-1))*FILM_PAGE,pz=(page.z&(PAGES-1))*FILM_PAGE;
  for(let j=Math.max(0,Math.floor(v-2));j<Math.min(FILM_PAGE,v+2);j++){
   for(let i=Math.max(0,Math.floor(u-2));i<Math.min(FILM_PAGE,u+2);i++){
    const k=((j+pz)*FILM_SIZE+i+px)*2;
    const coverage=255*(1-smooth(.8,4,(i+.5-u)**2+(j+.5-v)**2));
    data[k]=Math.max(data[k],water*coverage);data[k+1]=Math.max(data[k+1],clay*coverage);
   }
  }
  page.damp=true;this.film.needsUpdate=true;
 }
 stamp({wheel,x,z,load,slip,dir},heading,surface){
  const prev=this.previous[wheel],len=prev?Math.hypot(x-prev.x,z-prev.z):0;
  const join=len>.001&&len<.52,ax=join?prev.x:x,az=join?prev.z:z;
  const dx=join?(x-ax)/len:-Math.sin(heading)*dir,dz=join?(z-az)/len:-Math.cos(heading)*dir;
  const travel=join?len:0,phase=join?prev.phase:0;
  const scale=this.scale,n=this.size,scuff=Math.min(1,slip*.45);
  // A spinning tyre can shed material even when the truck is stationary.
  const worked=Math.max(.17,travel)*(1+scuff*.85);
  const mud=(surface?.mud||0)*(1-(surface?.snow||0));
  const clay=this.clay[wheel]=Math.max(mud*Math.min(1,.64+.36*load),this.clay[wheel]*Math.exp(-worked/7));
  // The puddle mask describes a low spot. Only a measured liquid contact
  // can load the tyre with water, even during a dry spell in the mud biome.
  const water=this.water[wheel]*=Math.exp(-worked/4);
  if(surface?.grass>.3){this.release(wheel);return}
  this.previous[wheel]={x,z,phase:(phase+travel)%PITCH};
  const radius=.173+scuff*.025,weight=Math.min(1,.45+.50*load);
  const left=Math.floor((Math.min(ax,x)-radius)*scale),right=Math.ceil((Math.max(ax,x)+radius)*scale);
  const top=Math.floor((Math.min(az,z)-radius)*scale),bottom=Math.ceil((Math.max(az,z)+radius)*scale);
  // A rounded sweep between physics samples, with staggered shoulder lugs
  // spaced by actual travel. Sliding scrubs out the sharp tread pattern.
  for(let j=Math.floor(top/n);j<=Math.floor(bottom/n);j++)for(let i=Math.floor(left/n);i<=Math.floor(right/n);i++){
   const page=this.page(i,j),data=page.data,endX=Math.min(right,(i+1)*n),endZ=Math.min(bottom,(j+1)*n);
   if(water>.015||clay>.015)this.transfer(page,(ax+x)*.5,(az+z)*.5,water,clay);
   for(let v=Math.max(top,j*n);v<endZ;v++)for(let u=Math.max(left,i*n);u<endX;u++){
    const rx=(u+.5)/scale-ax,rz=(v+.5)/scale-az;
    const along=rx*dx+rz*dz,side=rx*dz-rz*dx,cap=Math.max(0,-along,along-travel);
    const r2=(side*side+cap*cap*2.5)/(radius*radius);
    if(r2>=1)continue;
    const stagger=Math.abs(side)*.58+(side<0?.075:0);
    const lug=smooth(-.45,.42,Math.cos((along+phase+stagger)*(2*Math.PI/PITCH)));
    const ink=(.4+.57*lug*(1-scuff)+.38*scuff)*(1-smooth(.57,1,r2))*weight;
    const k=(v-j*n)*n+u-i*n;
    const packed=Math.max(data[k],255*ink);
    const smear=scuff*(1-smooth(.35,.94,r2));
    data[k]=Math.round(packed+smear*(255*ink-packed));
   }
  }
  this.map.needsUpdate=true;
 }
 tread(world){
  const cell=world.div(PAGE),slot=cell.div(PAGES).fract().mul(PAGES).floor();
  const ink=texture(this.map,cell.fract()).depth(int(slot.x.add(slot.y.mul(PAGES)))).r;
  return ink.mul(float(1).sub(smoothstep(15,23,positionWorld.xz.distance(this.body.xz))));
 }
 // Occlusion follows the chassis and individual tyre contacts. Vertical
 // separation suppresses the footprint on the canyon floor or after a jump.
 shade(){
  const delta=positionWorld.sub(this.body),front=this.front,right=vec2(front.y,front.x.negate());
  const body=vec2(delta.xz.dot(right),delta.xz.dot(front)).div(vec2(1.84,3.46)).abs();
  const field=body.mul(body).dot(body);
  const cover=float(1).sub(smoothstep(.015,1,field)).mul(float(1).sub(smoothstep(1.1,2.3,delta.y.abs())));
  let light=float(1).sub(cover.mul(.72));
  for(const contact of this.contacts){
   const d=positionWorld.sub(contact);
   const ellipse=vec3(d.xz.dot(right),d.y,d.xz.dot(front)).div(vec3(.48,.65,.65));
   light=light.mul(mix(float(.16),float(1),smoothstep(0,1,ellipse.dot(ellipse))));
  }
  return light;
 }
}
export class TerrainView{
 constructor(scene,physics,field,{groundTextures=null,coastalLight=null,streamSpawn=false}={}){this.streamSpawn=streamSpawn;this.groundTextures=groundTextures;this.scene=scene;this.p=physics;this.field=field;this.tiles=new Map();this.center='';this.tick=0;this.rutQueue=[];this.clock=uniform(0);this.origin=uniform(new THREE.Vector2());this.cache=new Map();this.pending=new Map();this.needed=new Set();this.farJob=null;this.farHidden=new Set();this.renderOrigin={...physics.origin};this.budget=3;this.focus={x:0,z:0};this.safetyGround=null;
 const world=positionWorld.xz.add(this.origin),z=world.y;
 const coast=float(-36).add(sin(z.mul(.006)).mul(8)).add(sin(z.mul(.019)).mul(3)),islandCoast=attribute('islandCoast','vec3'),d=mix(world.x.sub(coast),islandCoast.y.mul(25),islandCoast.x);
 // Same wash phase as the surf. Persistent damp sand remains after the water retreats.
 const front=sin(this.clock.mul(.8).sub(z.mul(.026)).add(sin(z.mul(.16)).mul(.22))).mul(4.8).add(1).add(sin(z.mul(.46).add(this.clock.mul(.35))).mul(.42));
 const fresh=float(1).sub(smoothstep(front.add(7),front.add(11),d));
 const damp=float(1).sub(smoothstep(12,22,d));
 const detail=attribute('terrainDetail','vec4'),surface=attribute('surface','vec3'),compacted=smoothstep(.025,.16,attribute('deformation','float').negate());
 const close=float(1).sub(smoothstep(55,140,cameraPosition.distance(positionWorld)));
 const islandSand=islandCoast.x.mul(float(1).sub(detail.x.max(detail.y).clamp(0,1)));
 // Granular wet sand darkens but does not become a polished sheet. The old
 // mainland dampness curve made the island banks/seabed ~0.28 roughness and
 // stretched a single specular highlight across long, low-detail shore faces.
 const islandSandRoughness=mix(float(.78),float(.96),islandCoast.y).add(float(1).sub(close).mul(.03)).min(.99);
 const broad=mx_noise_float(vec3(world.x.mul(.12),positionWorld.y.mul(.18),world.y.mul(.12)));
 const grain=mx_noise_float(vec3(world.x.mul(2.8),positionWorld.y.mul(1.3),world.y.mul(2.8)));
 // Packed shore sand and loose shoulders share the same firmness sample used
 // by the tires. Moisture collects in the low ground and rut bottoms. Break
 // the highlight with existing grain noise so a curved track still reads as sand.
 const lowBeach=float(1).sub(smoothstep(.65,2.4,positionWorld.y));
 const sandPacking=islandCoast.z.mul(float(1).sub(detail.y.max(detail.x).max(surface.y).clamp(0,1)));
 const pressed=sandPacking.mul(lowBeach).mul(compacted.mul(.34).add(.66));
 const dampPatches=smoothstep(-.44,.53,broad.add(grain.mul(.33)));
 const capillaryWet=pressed.mul(dampPatches.mul(.60).add(.40));
 const layers=sin(positionWorld.y.mul(.85).add(broad.mul(8))).mul(.5).add(.5);
 const fissure=float(1).sub(smoothstep(.025,.12,layers)).mul(detail.x).mul(float(1).sub(surface.y));
 const stratified=mix(float(1),layers.mul(.12).add(.88),detail.x).mul(mix(float(1),float(.79),fissure.mul(close)));
 // Centimetre grains and irregular soil aggregates share world coordinates
 // with the ruts. Distance fades suppress distant sparkle and aliasing.
 const soil=float(1).sub(surface.y).mul(float(1).sub(detail.x)).mul(float(1).sub(surface.z));
 const fineFade=float(1).sub(smoothstep(8,32,cameraPosition.distance(positionWorld)));
 const grainVisibility=fineFade.mul(groundDetailFade(world,32));
 const grit=mx_noise_float(vec3(world.x.mul(32),float(2.3),world.y.mul(32)));
 const clumps=mx_noise_float(vec3(world.x.mul(8),float(7.1),world.y.mul(8)));
 const soilShade=clumps.mul(.18).add(grit.mul(.20).mul(grainVisibility)).mul(soil).mul(close).add(1);
 const textureShade=mix(soilShade.mul(broad.mul(.09).add(1).mul(grain.mul(.11).mul(close).mul(float(1).sub(surface.y.mul(.65))).add(1))),float(1),compacted.mul(.65));
 const photographed=groundTextures?(()=>{
  // Reallocate two rotated soil blends to photographed sand. The full terrain
  // graph still uses 14 mobile / 20 desktop samples, with no extra draw pass.
  const forest=groundSurface(groundTextures,'forest',{scale:.38,rotated:!groundTextures.sand}),gravel=groundSurface(groundTextures,'gravel',{scale:.55,rotated:!groundTextures.sand}),rock=groundSurface(groundTextures,'stone',{scale:.30,triplanar:true});
  // Steep woodland shoulders expose bedrock while leaf litter gathers on flatter
  // ground. Height-aware blends retain individual stones across material seams.
  const noSnow=float(1).sub(surface.y),slopeRock=float(1).sub(smoothstep(.48,.82,normalWorldGeometry.y)).mul(detail.y).mul(float(1).sub(detail.w));
  const rockMask=detail.x.max(detail.z.mul(.65)).max(slopeRock.mul(.85)).mul(noSnow).clamp(0,1),gravelMask=surface.x.mul(.85).add(detail.z).add(detail.y.mul(detail.w).mul(.65)).mul(noSnow).clamp(0,1),forestMask=detail.y.mul(noSnow).mul(float(1).sub(detail.x));
  const blend=(weight,a,b)=>weight.add(b.sub(a).mul(weight).mul(weight.oneMinus()).mul(1.8)).clamp(0,1);
  const gravelWeight=blend(gravelMask,forest.data.r,gravel.data.r),rockWeight=blend(rockMask,mix(forest.data.r,gravel.data.r,gravelWeight),rock.data.r);
  const coverage=forestMask.max(gravelMask).max(rockMask).mul(float(1).sub(surface.z.mul(.8))).clamp(0,1);
  const tint=mix(vec3(1),attribute('color','vec3').mul(3.5).clamp(.16,1.15),detail.x);
  const albedo=mix(mix(forest.color,gravel.color,gravelWeight),rock.color.mul(tint),rockWeight);
  const data=mix(mix(forest.data,gravel.data,gravelWeight),rock.data,rockWeight);
  const moisture=surface.x.mul(.50).add(detail.z.mul(.65)).add(damp.mul(.25)).clamp(0,1);
  // Damp fines sit in hollows; raised pebbles remain dry and rough. Reuse
  // the photograph's height/AO rather than painting a uniform wet brown wash.
  const raised=smoothstep(.28,.72,data.r),cavity=float(1).sub(smoothstep(.24,.60,data.r));
  const wetness=moisture.mul(mix(float(.38),float(1),cavity)).mul(broad.mul(.18).add(.88)).clamp(0,1);
  const aggregates=mix(float(.86),float(1.07),raised).mul(mix(float(1),data.b,.22));
  const soilTint=mix(vec3(.88,.82,.72),vec3(1.06,1.04,.98),broad.mul(.5).add(.5)).mix(vec3(1),rockWeight);
  const worn=compacted.mul(float(1).sub(rockWeight)).mul(noSnow);
  return {coverage,albedo:albedo.mul(aggregates).mul(soilTint),data,wetness,raised,rockWeight,worn};
 })():null;
 const sand=groundTextures?.sand?(()=>{
  const scan=groundSurface(groundTextures,'sand',{scale:.55});
  const region=float(1).sub(smoothstep(110,160,d));
  const mask=region.mul(float(1).sub(smoothstep(.04,.25,detail.y))).mul(float(1).sub(detail.x.max(detail.z).max(surface.x).max(surface.y).max(surface.z).clamp(0,1)));
  const dry=float(1).sub(damp),loose=float(1).sub(compacted.max(sandPacking.mul(.74)));
  // Long, broken tidal deposits and small wind ripples live in the material.
  // Neither introduces suspension corrugations or changes a rut's geometry.
  const ripple=sin(world.x.mul(12).add(world.y.mul(3.4)).add(broad.mul(3)).add(sin(world.y.mul(.13)).mul(1.7))).mul(.5).add(.5).pow(3);
  const deposits=smoothstep(.60,.95,sin(d.mul(.95).add(broad.mul(2.2)).add(sin(z.mul(.07))))).mul(float(1).sub(smoothstep(8,27,d)));
  const grainColor=scan.color.mul(vec3(6.64,8.58,12.78)).clamp(.48,1.65);
  const relief=scan.data.r.mul(.025).add(ripple.mul(.009).mul(dry)).mul(loose.mul(.72).add(.28)).mul(close);
  return {mask,data:scan.data,grainColor,deposits,relief,dry};
 })():null;
 // The same two reservoirs used by the contact solver. Flat, pressed mud
 // catches standing water first. Steeper ground drains and porous sand
 // absorbs most of the film. Reuse grain and slope without extra fetches.
 this.saturation=uniform(0);this.runoff=uniform(0);
 const exposed=float(1).sub(surface.y.max(detail.z));
 const rainFilm=this.saturation.mul(exposed).mul(dampPatches.mul(.38).add(.62));
 const flatBed=smoothstep(.94,.995,normalWorldGeometry.y);
 const retention=surface.x.max(detail.y.mul(detail.w).mul(.68)).max(surface.z);
 const channel=attribute('deformation','float').negate().add(grain.mul(.009));
 const waterline=mix(float(.115),float(.011),this.runoff);
 const pooled=smoothstep(waterline,waterline.add(.04),channel).max(surface.z.mul(dampPatches));
 const standing=pooled.mul(this.runoff).mul(flatBed).mul(retention).mul(exposed).mul(close);
 this.tyres=new TyreContacts(groundTextures?.mobile);
 const make=(flat,near)=>{const mat=new THREE.MeshStandardNodeMaterial({roughness:1,metalness:0,flatShading:flat});mat.colorNode=attribute('color','vec3').mul(mix(float(1),float(.76),fresh)).mul(stratified).mul(textureShade);mat.roughnessNode=mix(mix(mix(float(.98),float(.30),damp.mul(.75).add(fresh.mul(.25))),float(.47),attribute('surface','vec3').x),float(.075),attribute('surface','vec3').z).mul(clumps.mul(.10).mul(soil).add(.95)).clamp(.06,1);if(photographed){
   const {coverage,albedo,data,wetness,raised,worn}=photographed;
   const photoColor=albedo.mul(textureShade).mul(stratified).mul(mix(float(1.02),float(.58),wetness)).mul(mix(float(1),float(.74),worn));
   mat.colorNode=mix(mat.colorNode,photoColor,coverage.mul(.94));
   const dryRoughness=data.g.mul(.42).add(.55),wetRoughness=mix(float(.16),float(.32),raised);
   mat.roughnessNode=mix(mat.roughnessNode,mix(dryRoughness,wetRoughness,wetness).mul(mix(float(1),float(.84),worn)).clamp(.12,1),coverage);
   mat.aoNode=mix(float(1),data.b.mul(mix(float(.84),float(1),raised)),coverage.mul(.60));
  }
  if(sand){
   const color=attribute('color','vec3').mul(sand.grainColor).mul(mix(float(1),float(.70),fresh.mul(.8).add(damp.mul(.2)))).mul(float(1).sub(sand.deposits.mul(.075))).mul(mix(float(1),float(.88),compacted));
   mat.colorNode=mix(mat.colorNode,color,sand.mask);
   const rough=mix(float(.56),float(.94),sand.dry).add(sand.data.g.sub(.5).mul(.08)).sub(compacted.mul(.08)).clamp(.40,.98);
   mat.roughnessNode=mix(mat.roughnessNode,rough,sand.mask);
   mat.aoNode=mix(mat.aoNode||float(1),mix(float(1),sand.data.b,.25),sand.mask);
  }
  mat.roughnessNode=mat.roughnessNode.max(islandSandRoughness.mul(islandSand));
  // A darker, cooler trough and a broken satin highlight are visible in low
  // sunlight. Apply after both the photographic and procedural ground paths.
  mat.colorNode=mat.colorNode.mul(mix(vec3(1),vec3(.76,.81,.87),capillaryWet));
  mat.roughnessNode=mix(mat.roughnessNode,float(.56),capillaryWet);
  mat.colorNode=mat.colorNode.mul(mix(vec3(1),vec3(.61,.66,.72),rainFilm));
  mat.roughnessNode=mix(mat.roughnessNode,mat.roughnessNode.mul(.49).max(.16),rainFilm);
  if(coastalLight){
   const shade=coastalLight.shade(world);
   // High ridges catch sky fill while the moving bands cool valley floors.
   const skylight=smoothstep(30,155,positionWorld.y).mul(close.oneMinus()).mul(.12);
   mat.colorNode=mat.colorNode.mul(mix(vec3(1),vec3(.61,.72,.88),shade))
    .add(vec3(.06,.10,.16).mul(skylight));
   if(near){
    // The tidal sheen follows wet elevation contours and breaks at each rut.
    const film=smoothstep(-.38,-.04,positionWorld.y).mul(float(1).sub(smoothstep(.06,.68,positionWorld.y)))
     .mul(damp).mul(normalWorldGeometry.y.max(0).pow(8));
    const mirror=coastalLight.sample(vec2(grain,broad).mul(.013),positionWorld.y.add(.18).mul(2));
    mat.colorNode=mix(mat.colorNode,mirror.rgb,film.mul(mirror.a).mul(.55));
    mat.roughnessNode=mix(mat.roughnessNode,float(.27),film.mul(.72));
   }
  }
  if(!flat){
   let relief=grain.mul(.022).add(clumps.mul(.012).add(grit.mul(.0025).mul(fineFade)).mul(soil)).add(layers.mul(detail.x).mul(.02)).mul(close).mul(float(1).sub(surface.z)).mul(mix(float(1),float(.25),compacted));
   if(photographed){
    const {data,coverage,rockWeight,worn}=photographed;
    const photoRelief=data.r.mul(mix(float(.095),float(.14),rockWeight)).sub(fissure.mul(.022)).mul(close).mul(mix(float(1),float(.28),worn));
    // Retain physical rut edges while compressing only shading-scale grains.
    relief=mix(relief,photoRelief,coverage).mul(float(1).sub(surface.z.mul(.92)));
   }
   if(sand)relief=mix(relief,sand.relief,sand.mask);
   if(near){
    // Wind-scoured ridges use the existing noise bands. Short lee edges
    // catch light, then disappear into a blue, polished bed under load.
    const looseSnow=surface.y.mul(close).mul(compacted.oneMinus());
    const windLine=world.x.mul(3.8).add(world.y.mul(1.7)).add(broad.mul(5)).add(grain.mul(.42));
    const drift=sin(windLine).mul(.5).add(.5).pow(4).mul(dampPatches);
    const crust=drift.mul(.025).add(clumps.mul(.007)).add(grit.mul(grainVisibility).mul(.002));
    const hollow=smoothstep(-.3,.6,broad.add(grain.mul(.34))).oneMinus();
    const snowShade=drift.mul(.16).sub(hollow.mul(.13)).add(clumps.mul(.09)).add(grit.mul(grainVisibility).mul(.15));
    const glazed=compacted.mul(surface.y);
    relief=relief.add(crust.mul(looseSnow));
    mat.colorNode=mat.colorNode.mul(snowShade.mul(looseSnow).add(1)).mul(mix(vec3(1),vec3(.72,.84,.98),glazed));
    mat.roughnessNode=mix(mat.roughnessNode,float(.46),glazed);
    const tread=this.tyres.tread(world);
    const residue=texture(this.tyres.film,world.div(PAGE*PAGES)).rg.mul(tread);
    const water=residue.x,clay=residue.y;
    // The same lugs press cool hollows into snow, barely scuff bedrock,
    // or transfer a wet, gradually drying trail out of a ford.
    const powder=surface.y.clamp(0,1),rock=detail.x.max(detail.z).mul(powder.oneMinus()).clamp(0,1);
    const impression=tread.mul(rock.mul(.78).oneMinus());
    const pressedTint=mix(vec3(.52,.49,.46),vec3(.52,.67,.81),powder);
    mat.colorNode=mat.colorNode.mul(this.tyres.shade()).mul(mix(vec3(1),pressedTint,impression));
    mat.colorNode=mix(mat.colorNode,mat.colorNode.mul(vec3(.42,.32,.23)).add(vec3(.034,.017,.008)),clay)
     .mul(mix(vec3(1),vec3(.35,.42,.48),water));
    mat.roughnessNode=mat.roughnessNode.sub(impression.mul(powder.mul(.18).add(.065))).max(.12);
    mat.roughnessNode=mix(mat.roughnessNode,mat.roughnessNode.min(.21),water.max(clay.mul(.52)));
    relief=relief.sub(impression.mul(powder.mul(.007).add(.008)));
   }
   // The rising meniscus covers fine grain and tread but keeps the actual
   // contact surface and the raised berms intact.
   mat.roughnessNode=mix(mat.roughnessNode,float(.095),standing);
   mat.colorNode=mat.colorNode.mul(mix(vec3(1),vec3(.56,.64,.69),standing));
   relief=relief.mul(float(1).sub(standing.mul(.94)));
   mat.normalNode=groundNormal(relief,groundDetailFade(world,groundTextures?3:8));
  }return mat};
 this.material=make(false,true);this.farMaterial=make(false,false);this.far=null}
 // Row-sized work units keep procedural terrain off the critical render frame.
 // Only the initial load and explicit teleports drain these synchronously.
 *geometryRows(tx,tz,n=N,size=SIZE,far=false){
  // The horizon never deforms. Avoid ~1.8MB of short-lived rut scratch buffers
  // on every recenter; all rendered attributes remain identical.
  const count=(n+1)**2,ps=new Float32Array(count*3),colors=new Float32Array(count*3),idx=new Uint32Array(n*n*6),heights=far?null:new Float32Array(count),deformations=new Float32Array(count),oldRuts=far?null:new Float32Array(count),baseColors=far?null:new Float32Array(count*3),surfaces=new Float32Array(count*3),details=new Float32Array(count*4),islandCoasts=new Float32Array(count*3),normals=far?new Float32Array(count*3):null,offset={...this.p.origin},c=new THREE.Color();
  // Near geometry used to evaluate the same procedural height five times per
  // vertex for slope tinting. Cache the padded half-metre grid once, yielding
  // each row, so collision-bearing tiles keep up with a 50-mph drive.
  const stride=n+5,gridHeights=!far&&size/n===.5?new Float64Array(stride*stride):null;
  if(gridHeights)for(let j=-2;j<=n+2;j++){for(let i=-2;i<=n+2;i++)gridHeights[(j+2)*stride+i+2]=baseHeight(tx+i*.5,tz+j*.5);yield;}
  for(let j=0;j<=n;j++){
   for(let i=0;i<=n;i++){
    const k=j*(n+1)+i,k3=k*3,k4=k*4,x=tx+i*size/n,z=tz+j*size/n,base=gridHeights?gridHeights[(j+2)*stride+i+2]:baseHeight(x,z),deformation=far?0:this.field.gridOffset(Math.round(x*2),Math.round(z*2)),y=base+deformation;
    const surface=surfaceAt(x,z),worn=far?0:(surface.wornRut||0);if(oldRuts)oldRuts[k]=worn;
    ps[k3]=x-offset.x;ps[k3+1]=y;ps[k3+2]=z-offset.z;if(heights)heights[k]=base;deformations[k]=deformation+worn;
    const island=surface.island??0,beachDry=surface.beachDry??0,d=(x-shore(z))*(1-island)+25*beachDry*island;c.lerpColors(wet,dry,smooth(12,24,d));
    islandCoasts[k3]=island;islandCoasts[k3+1]=beachDry;islandCoasts[k3+2]=surface.compaction||0;
    const sx=gridHeights?(gridHeights[(j+2)*stride+i+4]-gridHeights[(j+2)*stride+i])*.5:(baseHeight(x+1,z)-baseHeight(x-1,z))*.5,sz=gridHeights?(gridHeights[(j+4)*stride+i+2]-gridHeights[j*stride+i+2])*.5:(baseHeight(x,z+1)-baseHeight(x,z-1))*.5;
    c.lerp(shadeColor,smooth(-.2,.6,sx*.75+sz*.65)*.65);
    c.lerp(crest,Math.min(.14,Math.max(0,y)*.008));c.lerp(meadow,surface.grass*.92).lerp(mudColor,surface.mud*.95).lerp(snowColor,surface.snow*.99).lerp(stone,surface.river*.60).lerp(wet,surface.puddle*.6).lerp(basalt,surface.volcanic*.97).lerp(trailStone,surface.volcanic*surface.trail*.45);// Brown alluvial soil and exposed gravel continue up both banks; no green carpet in the ford.
    c.lerp(mudColor,surface.grass*surface.trail*.30);
    c.lerp(riverSoil,surface.riverApproach*(1-surface.river)*.88).lerp(riverGravel,surface.riverApproach*(.14+.22*noise(x*1.3,z*1.3)));
    const gorge=canyonProfile(x,z),cliff=Math.max(surface.coastalRock??0,surface.canyonRock*.62,gorge.length*gorge.influence*smooth(.45,1.5,Math.hypot(sx,sz)));
    c.lerp(canyonStone,cliff*.96).lerp(canyonLayer,cliff*(.16+.25*smooth(-.3,.5,Math.sin(y*.6+noise(x*.06,z*.06)*3))));
    c.multiplyScalar(.97+noise(x*.28,z*.28)*.06);
    surfaces[k3]=surface.mud;surfaces[k3+1]=surface.snow;surfaces[k3+2]=surface.puddle;details[k4]=Math.max(surface.volcanic,cliff);details[k4+1]=surface.grass;details[k4+2]=surface.river;details[k4+3]=surface.trail;
    c.multiplyScalar(rutShade(worn));if(baseColors){baseColors[k3]=c.r;baseColors[k3+1]=c.g;baseColors[k3+2]=c.b;}c.multiplyScalar(rutShade(deformation));colors[k3]=c.r;colors[k3+1]=c.g;colors[k3+2]=c.b;
    // Far shading uses face derivatives; an analytic normal avoids a whole-mesh
    // normal pass when the completed far buffer is swapped in.
    if(far){const inverse=1/Math.hypot(sx,1,sz);normals[k3]=-sx*inverse;normals[k3+1]=inverse;normals[k3+2]=-sz*inverse;}
    if(i<n&&j<n){const a=k,b=a+1,c=a+n+1,e=c+1,o=(j*n+i)*6;idx[o]=a;idx[o+1]=c;idx[o+2]=b;idx[o+3]=b;idx[o+4]=c;idx[o+5]=e;}
   }
   yield;
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(ps,3));g.setAttribute('color',new THREE.BufferAttribute(colors,3));g.setAttribute('surface',new THREE.BufferAttribute(surfaces,3));g.setAttribute('terrainDetail',new THREE.BufferAttribute(details,4));g.setAttribute('islandCoast',new THREE.BufferAttribute(islandCoasts,3));g.setAttribute('deformation',new THREE.BufferAttribute(deformations,1));g.setIndex(new THREE.BufferAttribute(idx,1));
  if(far)g.setAttribute('normal',new THREE.BufferAttribute(normals,3));else{g.computeVertexNormals();g.userData.baseHeights=heights;g.userData.baseColors=baseColors;g.userData.oldRuts=oldRuts;}
  g.userData.origin=offset;g.userData.grid={tx,tz,n,size};g.computeBoundingSphere();return g;
 }
 geometry(tx,tz,n=N,size=SIZE,far=false){const rows=this.geometryRows(tx,tz,n,size,far);let result;do{result=rows.next()}while(!result.done);return result.value;}
 placeGeometry(g){const old=g.userData.origin??this.p.origin,now=this.p.origin;if(old.x!==now.x||old.z!==now.z){g.translate(old.x-now.x,0,old.z-now.z);g.userData.origin={...now};}}
 tile(tx,tz,g){this.placeGeometry(g);const mesh=new THREE.Mesh(g,this.material);mesh.receiveShadow=true;return {tx,tz,mesh};}
 collider(tile){if(tile.collider)this.p.world.removeCollider(tile.collider,false);tile.collider=this.p.world.createCollider(RAPIER.ColliderDesc.trimesh(tile.mesh.geometry.attributes.position.array,tile.mesh.geometry.index.array).setTranslation(tile.mesh.position.x,0,tile.mesh.position.z).setFriction(.9));}
 activate(k,t){this.placeGeometry(t.mesh.geometry);t.mesh.position.set(0,0,0);this.applyRuts(t);this.collider(t);this.scene.add(t.mesh);this.tiles.set(k,t);this.cache.delete(k);}
 replaceFar(g,cx,cz){this.placeGeometry(g);if(this.far){this.scene.remove(this.far);this.far.geometry.dispose();}this.far=new THREE.Mesh(g,this.farMaterial);this.far.receiveShadow=true;this.scene.add(this.far);this.farCenter={x:cx,z:cz};this.farHidden.clear();this.syncFarHole();}
 syncFarHole(){
  if(!this.far?.geometry.userData.grid)return;const g=this.far.geometry,{tx,tz,n,size}=g.userData.grid,step=size/n,index=g.index,arr=index.array,next=new Set(this.tiles.keys());let changed=false;
  const paint=(key,hide)=>{const [x,z]=key.split(',').map(Number),i0=Math.round((x*SIZE-tx)/step),j0=Math.round((z*SIZE-tz)/step),cells=SIZE/step;
   for(let j=Math.max(0,j0);j<Math.min(n,j0+cells);j++){const from=Math.max(0,i0),to=Math.min(n,i0+cells);if(to<=from)continue;for(let i=from;i<to;i++){const a=j*(n+1)+i,b=a+1,c=a+n+1,e=c+1,o=(j*n+i)*6;arr[o]=a;arr[o+1]=hide?a:c;arr[o+2]=hide?a:b;arr[o+3]=hide?a:b;arr[o+4]=hide?a:c;arr[o+5]=hide?a:e;}index.addUpdateRange((j*n+from)*6,(to-from)*6);changed=true;}
  };
  for(const k of this.farHidden)if(!next.has(k))paint(k,false);for(const k of next)if(!this.farHidden.has(k))paint(k,true);if(changed)index.needsUpdate=true;this.farHidden=next;
 }
 schedule(cx,cz){
  this.needed.clear();const retained=new Set();for(let b=-3;b<=3;b++)for(let a=-3;a<=3;a++){const tx=cx+a,tz=cz+b,k=`${tx},${tz}`;retained.add(k);if(Math.abs(a)<=2&&Math.abs(b)<=2)this.needed.add(k);if(!this.tiles.has(k)&&!this.cache.has(k)&&!this.pending.has(k))this.pending.set(k,{tx,tz,rows:null});}
  for(const [k,t] of this.cache)if(!retained.has(k)){t.mesh.geometry.dispose();this.cache.delete(k);}for(const [k,j] of this.pending)if(!retained.has(k)){j.rows?.return();this.pending.delete(k);}
 }
 settle(){
  // Retire behind the truck independently: waiting for all 25 replacement tiles
  // let a fast, low-FPS drive retain hundreds of obsolete collision meshes.
  for(const [k,t] of this.tiles)if(!this.needed.has(k)){this.scene.remove(t.mesh);this.p.world.removeCollider(t.collider,false);t.collider=null;this.tiles.delete(k);this.cache.set(k,t);}
 }
 // Rendering can be delayed by a slow frame, but the physical driving surface
 // cannot. A small, matching half-metre patch covers ONLY missing terrain tiles
 // under the chassis and its next physics steps, then disappears when streaming
 // catches up. This has no visual/material work and never duplicates active ground.
 ensureGround(x,z,force=false){
  const missing=new Set();for(const dx of [-5,5])for(const dz of [-5,5]){const k=`${Math.floor((x+dx)/SIZE)},${Math.floor((z+dz)/SIZE)}`;if(!this.tiles.has(k))missing.add(k);}
  if(!missing.size){if(this.safetyGround){this.p.world.removeCollider(this.safetyGround.collider,false);this.safetyGround=null;}return;}
  const cx=Math.round(x/4)*4,cz=Math.round(z/4)*4,signature=`${cx},${cz}:${[...missing].sort().join(';')}`;
  if(!force&&this.safetyGround?.signature===signature)return;
  const n=32,ps=new Float32Array((n+1)**2*3),indices=[];
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
   const wx=cx-8+i*.5,wz=cz-8+j*.5,k=j*(n+1)+i;ps[k*3]=wx-this.p.origin.x;ps[k*3+1]=this.field.atGrid(Math.round(wx*2),Math.round(wz*2));ps[k*3+2]=wz-this.p.origin.z;
   if(i<n&&j<n&&missing.has(`${Math.floor((wx+.25)/SIZE)},${Math.floor((wz+.25)/SIZE)}`)){const b=k+1,c=k+n+1,e=c+1;indices.push(k,c,b,b,c,e);}
  }
  const collider=this.p.world.createCollider(RAPIER.ColliderDesc.trimesh(ps,new Uint32Array(indices)).setFriction(.9));
  if(this.safetyGround)this.p.world.removeCollider(this.safetyGround.collider,false);
  this.safetyGround={collider,signature};
 }
 // A nearby recovery can reuse resident ground. Only a missing wheel/body
 // footprint requires the synchronous teleport build before physics resumes.
 prepareSpawn(x,z){
  let ready=true;
  for(const dx of [-4,4])for(const dz of [-4,4])if(!this.tiles.has(`${Math.floor((x+dx)/SIZE)},${Math.floor((z+dz)/SIZE)}`))ready=false;
  this.update(x,z,!ready);
 }
 update(x,z,force=false,{lookahead=null,budgetMs=this.budget}={}){
  this.focus={x,z};
  const cx=Math.floor(x/SIZE),cz=Math.floor(z/SIZE),key=`${cx},${cz}`,previous=this.center.split(',').map(Number),teleport=this.center&&(Math.abs(cx-previous[0])>2||Math.abs(cz-previous[1])>2);
  if(!this.center||force||teleport){
   // At spawn, cover the entire driving and opening-camera footprint first.
   // A 4 m grid fills every other cell until its detailed replacement arrives.
   const radius=this.streamSpawn?1:2,span=this.streamSpawn&&x>-20&&x<120&&z>-135?8:18;
   this.clearTiles();this.center=key;
   for(let b=-radius;b<=radius;b++)for(let a=-radius;a<=radius;a++){
    const tx=cx+a,tz=cz+b,k=tx+','+tz,t=this.tile(tx,tz,this.geometry(tx*SIZE,tz*SIZE));
    this.scene.add(t.mesh);this.tiles.set(k,t);this.collider(t);
   }
   const metres=(span*2+1)*SIZE;
   this.replaceFar(this.geometry((cx-span)*SIZE,(cz-span)*SIZE,metres/4,metres,true),cx,cz);
   this.schedule(cx,cz);
   if(span<18)this.farJob={cx,cz,rows:this.geometryRows((cx-18)*SIZE,(cz-18)*SIZE,296,1184,true)};
   return;
  }
  if(key!==this.center){this.center=key;this.schedule(cx,cz);}
  const priority=(tx,tz)=>terrainStreamPriority(tx,tz,x,z,lookahead);
  const stop=performance.now()+Math.max(0,budgetMs);let changed=false;
  // Promote one prebuilt tile at a time; even collider installation stays bounded.
  let cached=null;for(const k of this.needed){const t=this.cache.get(k);if(t&&!this.tiles.has(k)&&(!cached||priority(t.tx,t.tz)<priority(cached[1].tx,cached[1].tz)))cached=[k,t];}if(cached){this.activate(...cached);changed=true;}
  if(this.far.geometry.userData.grid&&!this.farJob&&(Math.abs(cx-this.farCenter.x)>=4||Math.abs(cz-this.farCenter.z)>=4))this.farJob={cx,cz,rows:this.geometryRows((cx-18)*SIZE,(cz-18)*SIZE,296,1184,true)};
  // The selected job cannot change inside this frame: completing one tile
  // already ends the slice. Score the queue once instead of rescanning it for
  // every row of that tile.
  let selected=null,selectedPriority=Infinity;for(const entry of this.pending){const job=entry[1],rank=priority(job.tx,job.tz);if(rank<selectedPriority){selected=entry;selectedPriority=rank;}}
  const selectedDistance=selected?Math.hypot((selected[1].tx+.5)*SIZE-x,(selected[1].tz+.5)*SIZE-z):Infinity;
  let firstRow=true;
  while(performance.now()<stop){
   // A fast crossing can keep a nearby tile pending indefinitely. Give
   // nearby work first use of alternating slices, then one horizon row
   // on the next budgeted update. Never borrow time from a later frame.
   const far=this.farJob,advanceFar=far&&(!selected||firstRow&&(selectedDistance>SIZE*1.5||far.deferred));
   if(far&&firstRow)far.deferred=!advanceFar;
   firstRow=false;
   if(advanceFar){
    const result=far.rows.next();
    if(result.done){this.replaceFar(result.value,far.cx,far.cz);this.farJob=null;break;}
   }
   else if(selected){
    const [k,job]=selected;job.rows??=this.geometryRows(job.tx*SIZE,job.tz*SIZE);
    const result=job.rows.next();if(result.done){this.pending.delete(k);this.cache.set(k,this.tile(job.tx,job.tz,result.value));break;}
   }
   else break;
  }
  const size=this.tiles.size;this.settle();if(changed||size!==this.tiles.size)this.syncFarHole();this.ensureGround(x,z);
 }
 clearTiles(){this.rutQueue.length=0;this.tick=0;if(this.safetyGround){this.p.world.removeCollider(this.safetyGround.collider,false);this.safetyGround=null;}for(const t of this.tiles.values()){this.scene.remove(t.mesh);t.mesh.geometry.dispose();this.p.world.removeCollider(t.collider,false);}for(const t of this.cache.values())t.mesh.geometry.dispose();this.tiles.clear();this.cache.clear();for(const j of this.pending.values())j.rows?.return();this.pending.clear();this.farJob?.rows.return();this.farJob=null;}
 animate(time){this.saturation.value=this.field.saturation||0;this.runoff.value=this.field.runoff||0;this.tyres.dry(time,this.saturation.value);this.groundTextures?.origin.value.set(this.p.origin.x,0,this.p.origin.z);this.clock.value=time;this.origin.value.set(this.p.origin.x,this.p.origin.z);}
 applyRuts(t){
  const g=t.mesh.geometry,a=g.attributes.position,c=g.attributes.color,{baseHeights,baseColors}=g.userData;let changed=false;
  for(let j=0;j<=N;j++)for(let i=0;i<=N;i++){
   const k=j*(N+1)+i,offset=this.field.gridOffset(t.tx*N+i,t.tz*N+j),height=baseHeights[k]+offset;
   if(Math.abs(a.getY(k)-height)<1e-6)continue;const shade=rutShade(offset);a.setY(k,height);g.attributes.deformation.setX(k,offset+(g.userData.oldRuts?.[k]||0));c.setXYZ(k,baseColors[k*3]*shade,baseColors[k*3+1]*shade,baseColors[k*3+2]*shade);changed=true;
  }
  if(changed){a.needsUpdate=true;c.needsUpdate=true;g.attributes.deformation.needsUpdate=true;g.computeVertexNormals();g.computeBoundingSphere();}return changed;
 }
 refresh({budgeted=false}={}){
  // Keep the existing eight-frame rut cadence, but distribute a batch across
  // frames instead of rebuilding up to four 8k-triangle colliders together at
  // tile corners. A tile's visible ruts and its solid surface always change in
  // the same call. Explicit refreshes (tests/recovery) can still drain at once.
  const begin=!budgeted||this.tick++%8===0;
  if(begin){
   if(this.safetyGround&&this.field.dirty.size)this.ensureGround(this.focus.x,this.focus.z,true);
   const queued=new Set(this.rutQueue);for(const key of this.field.dirty)if(!queued.has(key))this.rutQueue.push(key);
   this.field.dirty.clear();
  }
  while(this.rutQueue.length){
   const key=this.rutQueue.shift(),t=this.tiles.get(key);
   this.field.dirty.delete(key); // applyRuts reads the latest field, including new stamps since enqueueing.
   if(t){if(this.applyRuts(t))this.collider(t);if(budgeted)break;}
  }
 }
 dispose(){this.clearTiles();if(this.far){this.scene.remove(this.far);this.far.geometry.dispose();this.far=null;}this.tyres.map.dispose();this.tyres.film.dispose();this.material.dispose();this.farMaterial.dispose();this.farHidden.clear();this.needed.clear();}
 rebase(){
  const dx=this.renderOrigin.x-this.p.origin.x,dz=this.renderOrigin.z-this.p.origin.z;
  for(const t of this.tiles.values()){t.mesh.position.x+=dx;t.mesh.position.z+=dz;const p=t.collider.translation();t.collider.setTranslation({x:p.x+dx,y:p.y,z:p.z+dz});}
  if(this.safetyGround){const p=this.safetyGround.collider.translation();this.safetyGround.collider.setTranslation({x:p.x+dx,y:p.y,z:p.z+dz});}
  if(this.far){this.far.position.x+=dx;this.far.position.z+=dz;}this.renderOrigin={...this.p.origin};
 }
}
