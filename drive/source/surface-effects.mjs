import * as THREE from 'three/webgpu';
import {attribute,texture,positionWorld,uv,length,smoothstep,float,mx_noise_float,vec3} from 'three/tsl';
import {surfaceAt} from './terrain.mjs';
import {surfaceProfile,waterSurfaceHeight} from './ocean-height.mjs';
import {coastalWind} from './coastal-wind.mjs';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
// A curved fan connects the flying droplets into a brief sheet of thrown water.
// One shared low-poly mesh serves every pooled burst, including on tablets.
function sprayFanGeometry(){
 const positions=[],uvs=[],indices=[],rows=6,cols=6;
 for(let z=0;z<=rows;z++)for(let x=0;x<=cols;x++){
  const u=z/rows,v=x/cols*2-1;
  positions.push(v*(.035+u*.5),Math.sin(u*Math.PI)*(.70-v*v*.19),u);uvs.push(x/cols,u);
  if(z<rows&&x<cols){const a=z*(cols+1)+x,b=a+cols+1;indices.push(a,b,a+1,a+1,b,b+1)}
 }
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));g.setIndex(indices);g.computeVertexNormals();return g;
}
function uploadPrefix(attribute,count){
 attribute.clearUpdateRanges();
 attribute.addUpdateRange(0,count*attribute.itemSize);
 attribute.needsUpdate=true;
}
export class SurfaceEffects{
 constructor(scene,field,{mobile=false,random=Math.random,waterHeight=waterSurfaceHeight}={}){
  this.scene=scene;this.field=field;this.waterHeight=waterHeight;this.random=random;this.dummy=new THREE.Object3D();this.stats={sand:0,dust:0,powder:0,splash:0,sheet:0,wake:0};this.wakeStep=[0,0,0,0];this.nextDustAt=[0,0,0,0];this.powderStep=[0,0,0,0];this.lastEmission=[-Infinity,-Infinity,-Infinity,-Infinity];this.emissionInterval=1/(mobile?20:28);this.looseEmissionInterval=1/(mobile?16:22);this.looseBurstLimit=mobile?8:10;
  const pixels=new Uint8Array(64*64*4);
  // Bake soft turbulent edges once, keeping the sprite shader a single texture read.
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
   const u=(x-31.5)/31.5,v=(y-31.5)/31.5,i=(y*64+x)*4;
   const grain=.84+.10*Math.sin(.6*x+.3*y)*Math.cos(.49*y)+.06*Math.sin(2*x+1.3*y);
   pixels[i]=pixels[i+1]=pixels[i+2]=255;
   pixels[i+3]=Math.round(Math.pow(Math.max(0,1-u*u-v*v),2.2)*grain*255);
  }
  this.sprite=new THREE.DataTexture(pixels,64,64,THREE.RGBAFormat);this.sprite.needsUpdate=true;this.sprite.magFilter=this.sprite.minFilter=THREE.LinearFilter;
  const make=(kind,count,geometry,color,opacity,sprite=false)=>{
   const alpha=new THREE.InstancedBufferAttribute(new Float32Array(count),1);geometry.setAttribute('effectAlpha',alpha);
   const Material=kind==='sheet'?THREE.MeshStandardNodeMaterial:THREE.MeshBasicNodeMaterial;
   const material=new Material({color,transparent:true,depthWrite:false,side:THREE.DoubleSide,...(kind==='sheet'?{roughness:.28,metalness:.04}:{})});
   material.forceSinglePass=true;
   material.opacityNode=sprite?texture(this.sprite).a.mul(attribute('effectAlpha','float')):attribute('effectAlpha','float');
   if(kind==='wake'){const radius=length(uv().sub(.5)).mul(2),edge=smoothstep(.70,.85,radius).mul(float(1).sub(smoothstep(.85,1,radius))),broken=smoothstep(-.35,.55,mx_noise_float(vec3(uv().mul(12),float(4))));material.opacityNode=attribute('effectAlpha','float').mul(edge).mul(broken)}
   if(kind==='sheet'){
    const edge=float(1).sub(smoothstep(.30,.5,uv().x.sub(.5).abs())),ends=smoothstep(0,.12,uv().y).mul(float(1).sub(smoothstep(.72,1,uv().y)));
    const torn=smoothstep(-.36,.34,mx_noise_float(vec3(uv().x.mul(12),uv().y.mul(8),float(9))));
    material.opacityNode=attribute('effectAlpha','float').mul(edge).mul(ends).mul(torn.mul(.72).add(.28));
   }
   const mesh=new THREE.InstancedMesh(geometry,material,count);mesh.count=0;mesh.frustumCulled=false;mesh.renderOrder=kind==='wake'?2:3;scene.add(mesh);
   return {kind,mesh,alpha,opacity,cursor:0,particles:Array.from({length:count},()=>({life:0}))};
  };
  // Asymmetric flakes and clods tumble edge-on. Bake the variation into one
  // shared shape so distant white fragments don't read as little squares.
  const chip=new THREE.IcosahedronGeometry(.028,0);
  const vertices=chip.attributes.position,colors=new Float32Array(vertices.count*3);
  for(let i=0;i<vertices.count;i++){
   const x=vertices.getX(i),y=vertices.getY(i),z=vertices.getZ(i);
   const scale=.86+.22*Math.sin(111*x+174*y+75*z);
   vertices.setXYZ(i,(x+.18*y)*scale,y*.57*scale,z*.80*scale);
   const shade=.85+y*5;
   colors.set([shade,shade,shade],i*3);
  }
  chip.setAttribute('color',new THREE.BufferAttribute(colors,3));
  this.sand=make('sand',mobile?384:640,chip,'#ffffff',.72);
  this.sand.mesh.material.vertexColors=true;
  // Allocate tint before the preload compile, so the GPU includes instance color.
  this.sand.mesh.setColorAt(0,new THREE.Color('#e2af7b'));
  this.dust=make('dust',mobile?28:48,new THREE.PlaneGeometry(1,1),'#f0d8b5',.48,true);
  // Bake a few overlapping, soft lobes once. Rotating the wisps breaks up the twin tire trails.
  const dustPixels=pixels.slice();
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
   const u=(x-31.5)/31.5,v=(y-31.5)/31.5;
   const lobe=(dx,dy,rx,ry)=>Math.max(0,1-((u-dx)/rx)**2-((v-dy)/ry)**2)**2;
   dustPixels[(y*64+x)*4+3]=255*Math.min(1,.78*lobe(-.15,.08,.85,.65)+.60*lobe(.35,-.15,.64,.55)+.35*lobe(-.38,-.32,.46,.48));
  }
  this.dustSprite=new THREE.DataTexture(dustPixels,64,64,THREE.RGBAFormat);
  this.dustSprite.magFilter=this.dustSprite.minFilter=THREE.LinearFilter;this.dustSprite.needsUpdate=true;
  this.dust.mesh.material.opacityNode=texture(this.dustSprite).a.mul(attribute('effectAlpha','float'));
  this.powder=make('powder',mobile?48:64,new THREE.PlaneGeometry(1,1),'#edf5fc',.44,true);
  this.powder.mesh.material.opacityNode=texture(this.dustSprite).a.mul(attribute('effectAlpha','float'));
  // Fade into the height sampled under each wisp, so the terrain does
  // not slice a hard horizontal edge through the dust or snow.
  for(const pool of [this.dust,this.powder]){
   pool.floor=new THREE.InstancedBufferAttribute(new Float32Array(pool.particles.length),1);
   pool.mesh.geometry.setAttribute('effectFloor',pool.floor);
   const height=positionWorld.y.sub(attribute('effectFloor','float'));
   const material=pool.mesh.material;
   material.opacityNode=material.opacityNode.mul(smoothstep(.015,.34,height));
  }
  this.wake=make('wake',mobile?64:110,new THREE.RingGeometry(.70,1,32),'#d9eee6',.18);
  this.splash=make('splash',mobile?360:576,new THREE.SphereGeometry(1,6,4),'#d6eee8',.56);
  this.sheet=make('sheet',mobile?24:40,sprayFanGeometry(),'#c3dad8',.42);
  // Process drops before the rings they release, in the same frame.
  this.pools=[this.sand,this.dust,this.powder,this.splash,this.wake,this.sheet];
  this.nextRipple=-Infinity;this.rippleInterval=1/(mobile?8:12);
  this.splashStep=[0,0,0,0];this.up=new THREE.Vector3(0,1,0);this.dropDirection=new THREE.Vector3();this.tints=Object.create(null);
  this.bowAt=[-Infinity,-Infinity];this.bowInterval=1/(mobile?10:16);this.waterPhase=0;
  // Cache only the immutable half-metre lattice. Nearby drops share its
  // grid points but must always see the current rut deformation.
  this.cachedGround=!!(field.atGrid&&field.gridOffset);
  if(this.cachedGround){
   this.cellX=new Int32Array(4096).fill(-2147483648);
   this.cellZ=new Int32Array(4096);this.cellGround=new Float64Array(4096);
  }
 }
 lattice(i,j){
  const k=(i&63)+((j&63)<<6),offset=this.field.gridOffset(i,j);
  if(this.cellX[k]!==i||this.cellZ[k]!==j){
   this.cellX[k]=i;this.cellZ[k]=j;this.cellGround[k]=this.field.atGrid(i,j)-offset;
  }
  return this.cellGround[k]+offset;
 }
 groundAt(x,z){
  if(!this.cachedGround)return this.field.height(x,z);
  const i=Math.floor(2*x),j=Math.floor(2*z),u=2*x-i,v=2*z-j;
  return (this.lattice(i,j)*(1-u)+this.lattice(i+1,j)*u)*(1-v)+
   (this.lattice(i,j+1)*(1-u)+this.lattice(i+1,j+1)*u)*v;
 }
 spawn(pool,values){const p=pool.particles[pool.cursor++%pool.particles.length];Object.assign(p,values);p.life=p.ttl;p.landed=false;p.bounced=false;this.stats[pool.kind]++;return p}
 // Contact at either end of the chassis splits the incoming flow. Keep
 // both sides independent so a dipping corner throws the first curtain.
 emitBow(probe,side,heading,speed,time){
  if(!(probe.depth>.015&&Number.isFinite(probe.surface)))return false;
  const i=side>0?1:0,since=time-this.bowAt[i];if(since>=0&&since<this.bowInterval)return false;
  const dir=speed<0?-1:1,rx=Math.cos(heading),rz=-Math.sin(heading),fx=rz*dir,fz=-rx*dir;
  const vx=probe.vx||0,vz=probe.vz||0,closing=clamp(fx*vx+fz*vz,0,22.352);
  const cross=clamp((rx*vx+rz*vz)*side,-6,6),down=clamp(-(probe.vy||0),0,7);
  const wet=Math.sqrt(clamp(probe.depth/.35,0,1)),impact=clamp((closing+cross*.45+down*1.8)*wet,0,22);
  if(impact<1.35)return false;
  this.bowAt[i]=time;
  const strength=impact/22,out=.8+impact*.4,carry=closing*.58;
  const x=probe.x+rx*side*.12,z=probe.z+rz*side*.12;
  const dx=fx*carry+rx*side*out,dz=fz*carry+rz*side*out;
  // The fan itself opens relative to the river. Its base, launched drops
  // and the rings left when they land all inherit the local current.
  const flowX=probe.flowX??0,flowZ=probe.flowZ??0;
  const lift=.18+impact*.105,count=1+Math.floor(4*strength);
  if(impact>3)this.spawn(this.sheet,{x,z,y:probe.surface+.05,
   vx:flowX+dx*.28,vz:flowZ+dz*.28,vy:0,size:.37+strength*1.55,height:lift,length:.55+strength*2.9,
   ttl:.28+strength*.24,angle:Math.atan2(dx,dz),opacity:.78+strength*.5});
  for(let j=0;j<count;j++){
   const fan=side*out*(.7+this.random()*.65),forward=carry*(.72+this.random()*.56);
   this.spawn(this.splash,{x,z,y:probe.surface+.055,water:probe.surface,
    vx:flowX+fx*forward+rx*fan,vz:flowZ+fz*forward+rz*fan,
    vy:Math.sqrt(2*9.81*lift)*(.54+.48*this.random()),size:j%3===1?.008:.012+strength*.018,ttl:.32+strength*.6,angle:0,flowX,flowZ});
  }
  return true;
 }
 emit(mark,heading,speed,time,rain=0,surface=null,level=this.waterHeight(mark.x,mark.z,time)){
  const ground=Number.isFinite(mark.y)?mark.y:this.groundAt(mark.x,mark.z),profile=surfaceProfile(mark,speed,ground,time,level);
  // Wheel samples include puddles, which are outside the ocean/river mask.
  if(mark.active&&mark.depth>.025&&profile.water>ground+.025)profile.wet=true;
  const churn=clamp(mark.churn??mark.slip??0,0,20),entry=clamp(-(mark.vy||0),0,7);
  if(!profile.emit&&!(profile.wet&&(churn>.5||entry>.55||Math.hypot(mark.vx||0,mark.vz||0)>.55)))return profile.wet;
  // Physics can stamp the same wheel several times in one rendered frame.
  // Gate each tire by elapsed time so high road speed cannot flood the pools.
  const since=time-this.lastEmission[mark.wheel];
  if(!profile.wet)surface??=surfaceAt(mark.x,mark.z);
  const loose=!profile.wet&&Math.max(surface.snow,surface.mud)>.25;
  if(since>=0&&since<(loose?this.looseEmissionInterval:this.emissionInterval))return profile.wet;
  this.lastEmission[mark.wheel]=time;
  if(profile.wet&&Number.isFinite(mark.heading))heading=mark.heading;
  const rand=this.random,fx=-Math.sin(heading),fz=-Math.cos(heading),dir=mark.dir||Math.sign(speed)||1;
  const slip=Math.min(6,mark.slip),pace=Math.min(7,Math.abs(speed)),sideSign=mark.wheel%2===0?-1:1;
  if(profile.wet){
   // Project the local inflow into the steered tire frame. A spinning tire
   // pumps a short, high plume, distinct from a fast rolling wheel's wake.
   const flowX=mark.flowX||0,flowZ=mark.flowZ||0,rx=-fz,rz=fx;
   const relativeX=(mark.vx??fx*speed)-flowX,relativeZ=(mark.vz??fz*speed)-flowZ;
   const waterPace=Math.min(22.352,mark.relativeSpeed??Math.abs(speed));
   const cross=clamp(rx*relativeX+rz*relativeZ,-10,10),spin=clamp(churn-.35,0,17);
   const energy=clamp(waterPace+spin*.73+entry*1.8,0,22.352);
   const depth=clamp((profile.water-ground-.025)/.55,0,1),wetStrength=.20+.80*Math.sqrt(depth),fast=clamp((energy-3)/16,0,1);
   const back=.65+waterPace*.42+spin*.32,side=sideSign*(.10+energy*.14+entry*.35)*wetStrength-cross*.26;
   const jetX=flowX*.8-fx*dir*back+rx*side,jetZ=flowZ*.8-fz*dir*back+rz*side;
   const pulse=++this.splashStep[mark.wheel];
   if(energy>.45&&pulse%(energy<2?2:1)===0){
    const count=energy>12?5:energy>5?4:energy>2?2:1;
    const x=mark.x-fx*dir*.36+rx*sideSign*.06,z=mark.z-fz*dir*.36+rz*sideSign*.06;
    const water=this.waterHeight(x,z,time);
    if(Number.isFinite(water)&&water>this.groundAt(x,z)+.015)for(let j=0;j<count;j++){
     const outward=side*(.70+rand()*.6),trailing=back*(.6+.4*wetStrength)*(.78+rand()*.45);
     this.spawn(this.splash,{x,z,y:water+.06,water,
      vx:flowX*.8-fx*dir*trailing+rx*outward,vz:flowZ*.8-fz*dir*trailing+rz*outward,
      // Outer fingers of the jet re-enter below the crest.
      vy:(Math.min(7.4,.42+energy*.29+entry*.28)*(.45+.55*wetStrength)+rand()*.42)*(j<2?1:j===2?.36+rand()*.18:.52+rand()*.42),
      size:(.010+rand()*.009+fast*.018*wetStrength)*(j%3===1?.35:1),ttl:.25+energy*.044+rand()*.10,angle:0,flowX,flowZ});
    }
   }
   if(energy>5&&depth>.08&&pulse%2===0){
    this.spawn(this.sheet,{x:mark.x-fx*dir*.28,z:mark.z-fz*dir*.28,y:profile.water+.05,vx:flowX*.55,vz:flowZ*.55,vy:0,
     size:.38+fast*1.65*wetStrength,height:.24+fast*2.05*wetStrength,length:.70+waterPace*.15+spin*.055,
     ttl:.36+fast*.27,angle:Math.atan2(jetX,jetZ),opacity:1});
   }
   // Foam released by the trailing axle drifts with the current downstream.
   const trailingAxle=dir<0?mark.wheel<2:mark.wheel>=2;
   if(energy>.45&&(trailingAxle||spin>3)&&pulse%2===0)this.spawn(this.wake,{x:mark.x,z:mark.z,y:profile.water+.045,vx:flowX,vz:flowZ,vy:0,size:.22+energy*.042*wetStrength,spread:.65+fast*.8,ttl:1.0+fast*.55+rand()*.35,angle:heading,ripple:false});
  }else{
   const snow=clamp(surface.snow,0,1),mud=clamp(surface.mud,0,1),heavy=Math.max(snow,mud),loosePace=Math.min(11.2,Math.abs(speed));
   const rocky=Math.max(surface.canyonRock,surface.coastalRock||0,surface.volcanic)>.32;
   const coastal=surface.biome==='beach'||surface.biome==='dunes'||surface.island>0;
   const medium=snow>.35?'snow':mud>.3?'mud':rocky?'gravel':!coastal||surface.grass>.22?'soil':'sand',solid=medium==='snow'||medium==='mud';
   const load=Math.sqrt(clamp(mark.load??1,.25,1.7));
   const count=Math.min(solid?this.looseBurstLimit:8,Math.ceil((.7+pace*.16+slip*(.65+mark.soft*1.05)+heavy*(4.2+loosePace*.28))*load));
   for(let j=0;j<count;j++){
    // Wet soil leaves in heavy clods; powder snow lifts in a broader bright fan.
    // A stronger arc is more readable than adding hundreds of tiny grains.
    const back=.6+pace*.12+slip*(.35+rand()*.35)+heavy*(.7+loosePace*.20),side=(rand()-.5)*(1.4+heavy*1.5)+sideSign*heavy*(.25+loosePace*.025);
    const launch=solid?.85+loosePace*.095+slip*.20+rand()*.85+snow*.40:.35+rand()*.65+slip*.16;
    // A few heavy chunks define the arc. Finer grains break up the fan
    // between them and dissolve into the windblown powder underneath.
    const fragment=medium==='snow'&&j%3!==0?.42+.39*rand():1;
    this.spawn(this.sand,{
     medium,tint:medium==='snow'?(j%4===0?'#ccdfea':'#f4f9ff'):medium==='mud'?(j%4===0?'#86634a':'#493529'):
      medium==='gravel'?(j%3?'#5d5651':'#938674'):medium==='soil'?'#735539':(j%3?'#e2af7b':'#bc915b'),
     x:mark.x-fx*dir*(solid?.32:.23)+(rand()-.5)*.20,z:mark.z-fz*dir*(solid?.32:.23)+(rand()-.5)*.20,y:ground+(solid?.22:.16),
     vx:-fx*dir*back+Math.cos(heading)*side,vz:-fz*dir*back-Math.sin(heading)*side,
     vy:launch*(.84+.16*load),size:solid?fragment*((medium==='snow'?2.1:1.8)+rand()*.9+loosePace*.025+slip*.08):.5+rand(),
     ttl:solid?.64+rand()*.17+snow*.10:.40+rand()*.28,angle:rand()*6.28,
     stretch:medium==='mud'?1.45:1,retention:solid?.86:.62,opacity:solid?1.32*fragment:1
    });
   }
   // Separate pacing prevents all four tires recycling the powder pool before
   // its fan opens. White puffs stay behind the wheels and below the rear glass.
   const powderPulse=snow>.25?++this.powderStep[mark.wheel]:0;
   if(powderPulse&&powderPulse%(mark.wheel<2?3:2)===0){
    const backward=1.05+loosePace*.19+slip*.17;
    this.spawn(this.powder,{x:mark.x-fx*dir*.38,z:mark.z-fz*dir*.38,y:ground+.25,
     vx:-fx*dir*backward+Math.cos(heading)*sideSign*.32,vz:-fz*dir*backward-Math.sin(heading)*sideSign*.32,
     vy:.60+snow*.24+loosePace*.055+slip*.055,size:(.56+loosePace*.042+slip*.025)*(.6+snow*.4),
     width:1.32,height:.82,ttl:.83+rand()*.17,angle:rand()*6.28});
   }
   const travelDir=Math.sign(speed),trailingAxle=travelDir<0?mark.wheel<2:mark.wheel>=2;
   const speedMix=clamp((Math.abs(speed)-1.6)/7,0,1);
   const dustLift=speedMix*(mark.drySand??0)*(1-clamp(rain,0,1))*(1-.35*(surface.compaction||0));
   if(medium==='sand'&&profile.dust&&trailingAxle&&dustLift>.025&&time>=this.nextDustAt[mark.wheel]){
    this.nextDustAt[mark.wheel]=time+1/(4+6*dustLift);
    const back=(.45+1.7*dustLift)*travelDir,outward=sideSign*(.24+rand()*.42+dustLift*.5);
    this.spawn(this.dust,{x:mark.x-fx*travelDir*.28,z:mark.z-fz*travelDir*.28,y:ground+.16,
     vx:-fx*back+Math.cos(heading)*outward,vz:-fz*back-Math.sin(heading)*outward,
     vy:.18+dustLift*(.91+rand()*.38),size:(.45+dustLift*1.65)*(.9+rand()*.2),
     width:1.25,height:.92,opacity:.13+.87*dustLift,ttl:.62+dustLift*.62+rand()*.14,angle:rand()*Math.PI*2});
   }
  }
  return profile.wet;
 }
 // A stone can skip once along the slope. Sand, mud and snow absorb the
 // impact, flatten and sink in place even while the rut beneath them moves.
 land(p,ground){
  p.y=ground+.006;
  if(p.medium==='gravel'&&!p.bounced&&p.vy<-.9){
   const nx=(ground-this.groundAt(p.x+.2,p.z))*5,nz=(ground-this.groundAt(p.x,p.z+.2))*5;
   const vn=(nx*p.vx+p.vy+nz*p.vz)/(nx*nx+1+nz*nz);
   if(vn<-.5){
    const impulse=-(.64+.31)*vn;
    p.vx=p.vx*.64+nx*impulse;p.vy=p.vy*.64+impulse;p.vz=p.vz*.64+nz*impulse;
    p.bounced=true;return;
   }
  }
  p.landed=true;p.vx=p.vz=p.vy=0;p.life=Math.min(.15,p.life);
 }
 update(dt,camera,origin,time,wind=0){
  this.waterPhase=(this.waterPhase+1)&7;
  const d=this.dummy,breeze=Math.min(3,coastalWind(time,wind)*1.55);
  for(const pool of this.pools){
   // Keep the simulation ring intact, but submit only live particles.
   const airborne=!!pool.floor,drop=pool===this.splash;
   let count=0;
   for(let i=0;i<pool.particles.length;i++){
    const p=pool.particles[i];
    if(p.life>0){
     p.life=Math.max(0,p.life-dt);if(!p.life)continue;
     if(pool.kind==='wake'||pool.kind==='sheet'){p.x+=p.vx*dt;p.z+=p.vz*dt;const water=this.waterHeight(p.x,p.z,time);if(!Number.isFinite(water)||water<=this.groundAt(p.x,p.z)+.015)p.life=0;else p.y=water+.045;}
     else{
      // Exact linear drag in the moving air. Fine mist follows gusts
      // much sooner than the large water beads or heavy pieces of soil.
      const drag=airborne?(pool===this.dust?2.1:1.55):drop?clamp(.009/p.size,.26,2.6):p.medium==='snow'?.68:0;
      const g=airborne?(pool===this.dust?0:.85):9.81;
      if(drag){
       // Dust rises in the tire wake as the horizontal slip decays.
       const settle=pool===this.dust?p.vy:-g/drag,decay=Math.exp(-dt*drag),step=(1-decay)/drag;
       p.x+=breeze*dt+(p.vx-breeze)*step;p.z+=p.vz*step;
       p.y+=settle*dt+(p.vy-settle)*step;
       p.vx=breeze+(p.vx-breeze)*decay;p.vz*=decay;p.vy=settle+(p.vy-settle)*decay;
      }else{
       p.x+=p.vx*dt;p.z+=p.vz*dt;p.y+=dt*(p.vy-.5*g*dt);p.vy-=g*dt;
      }
      const ground=this.groundAt(p.x,p.z);
      // Keep airborne droplets ballistic. Resample the live surface near
      // impact, with staggered updates aloft to catch incoming crests.
      let floor=ground;
      if(drop&&(p.y<=p.water+.22||((i+this.waterPhase)&7)===0)){
       const level=this.waterHeight(p.x,p.z,time);
       if(Number.isFinite(level)){p.water=level;floor=Math.max(ground,level);}
      }
      if(pool.floor)pool.floor.setX(count,ground);
      if(p.landed){p.y=ground+.006;p.vy=0}
      else if(p.y<floor){
       if(airborne)p.y=floor+.12;
       else if(!drop)this.land(p,ground);
       else{
        // Sample a few energetic returns per second, regardless of how
        // many wheels are in the water. Never ripple an exposed bank.
        if(floor>ground+.015&&p.vy< -1.1&&p.size>=.013&&time>=this.nextRipple){
         this.nextRipple=time+this.rippleInterval;
         this.spawn(this.wake,{x:p.x,z:p.z,y:floor+.045,vx:p.flowX,vz:p.flowZ,vy:0,size:.045,spread:.22-.03*p.vy,ttl:.34,angle:0,ripple:true});
        }
        p.life=0;
       }
      }
     }
     if(p.life<=0)continue;
     d.position.set(p.x-origin.x,p.y,p.z-origin.z);
     const age=1-p.life/p.ttl,solid=pool===this.sand;
     const fade=solid?1-Math.pow(clamp((age-.35)/.65,0,1),2):Math.pow(Math.max(0,1-age),pool.kind==='powder'?.85:airborne?1.3:1);
     if(airborne){
      d.quaternion.copy(camera.quaternion);d.rotateZ(p.angle+age*.45);
      const size=p.size*(1+age*.85);d.scale.set(size*(p.width??1),size*(p.height??1),1);
     }else if(pool.kind==='wake'){
      d.rotation.set(-Math.PI/2,0,p.angle);const size=p.size+age*(p.spread??.65);
      if(p.ripple)d.scale.set(size,size,1);else d.scale.set(size*.8,size*1.45,1);
     }else if(pool.kind==='sheet'){
      d.rotation.set(0,p.angle,0);const growth=Math.min(1,age*8);d.scale.set(p.size*growth,p.height*growth*(1-age*.7),p.length*growth);
     }else if(pool.kind==='splash'){
      this.dropDirection.set(p.vx,p.vy,p.vz).normalize();d.quaternion.setFromUnitVectors(this.up,this.dropDirection);
      d.scale.set(p.size,p.size*(1.1+Math.min(1.8,Math.abs(p.vy)*.46)),p.size);
     }else{
      const size=p.size*Math.max(p.retention,1-age*.18);
      if(p.landed){d.rotation.set(0,p.angle,0);d.scale.set(size,size*.24,size)}
      else{d.rotation.set(age*5,p.angle,age*3);d.scale.set(size,size/p.stretch,size)}
     }
     pool.alpha.setX(count,Math.min(1,pool.opacity*(p.opacity??1))*fade*(airborne?Math.min(1,age*12):1));
     d.updateMatrix();pool.mesh.setMatrixAt(count,d.matrix);
     if(pool.kind==='sand'){
      const tint=p.tint||'#e2af7b';
      pool.mesh.setColorAt(count,this.tints[tint]??=new THREE.Color(tint));
     }
     count++;
    }
   }
   pool.mesh.count=count;
   if(count){
    uploadPrefix(pool.mesh.instanceMatrix,count);
    uploadPrefix(pool.alpha,count);
    if(pool.mesh.instanceColor)uploadPrefix(pool.mesh.instanceColor,count);
    if(pool.floor)uploadPrefix(pool.floor,count);
   }
  }
 }
 clear(){for(const pool of this.pools){pool.mesh.count=0;for(const p of pool.particles)p.life=0;}this.nextRipple=-Infinity;this.lastEmission.fill(-Infinity);this.bowAt.fill(-Infinity);this.wakeStep.fill(0);this.nextDustAt.fill(0);this.powderStep.fill(0);this.splashStep.fill(0)}
 dispose(){for(const pool of this.pools){this.scene.remove(pool.mesh);pool.mesh.dispose();pool.mesh.geometry.dispose();pool.mesh.material.dispose()}this.sprite.dispose();this.dustSprite.dispose()}
}
