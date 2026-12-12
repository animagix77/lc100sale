import * as THREE from 'three/webgpu';
import {positionLocal,normalLocal,texture,uniform,float,smoothstep,cameraPosition,modelWorldMatrixInverse,vec4,sin,viewportDepthTexture,perspectiveDepthToViewZ,cameraNear,cameraFar,cameraViewMatrix,modelWorldMatrix} from 'three/tsl';

export function lampState(altitude,wasDark,{braking=false,reversing=false}={}){
 const dark=Number.isFinite(altitude)?(wasDark?altitude<16:altitude<12):wasDark;
 return {dark,braking:!!braking,reversing:!!reversing};
}
// Illuminate the original painted lenses: no floating replacement lamp geometry.
export class VehicleLights{
 constructor(truck,{mobile=false,reduced=false}={}){
  this.truck=truck;this.reduced=reduced;this.dark=false;this.volumeTime=uniform(0);this.volumeDensity=uniform(.065);this.group=new THREE.Group();this.group.name='Automatic vehicle lamps';truck.add(this.group);
  this.head=uniform(0);this.tail=uniform(0);this.stop=uniform(0);this.reverse=uniform(0);this.materials=[];
  const p=positionLocal,x=p.x.abs(),y=p.y,z=p.z;
  const band=(v,lo,hi)=>smoothstep(lo,lo+.025,v).mul(float(1).sub(smoothstep(hi-.025,hi,v)));
  const surfaces=[];
  truck.getObjectByName('Body')?.traverse(mesh=>{if(mesh.isMesh)surfaces.push(mesh)});
  const molded=surfaces.some(mesh=>mesh.material.name==='Rear lamps / ruby reflector cells');
  const beamColor=uniform(new THREE.Color('#ffe3ac')),redColor=uniform(new THREE.Color('#ff0000')),reverseColor=uniform(new THREE.Color('#ecf4ff'));
  for(const mesh of surfaces){
   const original=mesh.material;
   let emission;
   if(molded){
    // Clear indicator and reversing strips share an optical material. Their
    // individual mesh names identify the actual circuit on the molded housing.
    if(original.name==='Astra • faceted headlight reflector'){
     const facets=normalLocal.z.abs().pow(4).mul(.62).add(.18);
     emission=beamColor.mul(facets).mul(this.head);
    }else if(original.name==='Rear lamps / ruby reflector cells'){
     const prisms=texture(original.map).r.mul(.75).add(.25);
     emission=redColor.mul(prisms).mul(this.tail);
    }else if(original.name==='Rear lamps / clear reflector cells' && /reverse/i.test(mesh.name)){
     const prisms=texture(original.map).r.mul(.70).add(.30);
     emission=reverseColor.mul(prisms).mul(this.reverse);
    }else if(original.name==='V5 / rear detail v6 / red prism edges'){
     // This material also appears on the two passive bumper reflectors.
     emission=redColor.mul(smoothstep(1.85,1.91,y)).mul(this.stop);
    }
   }else if(original.map){
    const tex=texture(original.map),red=smoothstep(.04,.15,tex.r.sub(tex.g.mul(1.4)).sub(tex.b.mul(.15))),white=smoothstep(.24,.52,tex.r.min(tex.g).min(tex.b));
    const front=band(x,.49,.94).mul(band(y,.94,1.19)).mul(float(1).sub(smoothstep(-2.02,-1.95,z))).mul(white);
    const rear=band(x,.64,1.04).mul(band(y,.89,1.32)).mul(smoothstep(2.05,2.16,z));
    const high=band(x,0,.48).mul(band(y,1.76,1.96)).mul(smoothstep(1.90,2.05,z)).mul(red);
    emission=beamColor.mul(front).mul(this.head)
     .add(redColor.mul(rear.mul(red)).mul(this.tail))
     .add(redColor.mul(high).mul(this.stop))
     .add(reverseColor.mul(rear.mul(white)).mul(this.reverse));
   }
   if(!emission)continue;
   const mat=new THREE.MeshStandardNodeMaterial();mat.copy(original);mat.emissiveNode=emission;
   mesh.material=mat;this.materials.push({mesh,original,mat});
  }
  const spot=(color,position,target,distance,angle,decay)=>{
   const light=new THREE.SpotLight(color,0,distance,angle,.72,decay);light.position.set(...position);light.target.position.set(...target);this.group.add(light,light.target);return light;
  };
  this.beams=[-1,1].map(side=>spot('#ffe3ac',[side*.73,1.08,-2.27],[side*1.5,-.25,-23],48,.40,1.45));
  // Short ray-marched light volumes: integrate a soft cone through coastal air.
  // Fixed 8/12 samples keep the mobile ray-march cost bounded.
  const slope=Math.tan(.31),k=slope*slope;
  const vg=new THREE.ConeGeometry(slope*26,26,20,1,false).translate(0,-13,0);
  this.volumeMaterial=new THREE.MeshBasicNodeMaterial({color:'#ffe6c4',transparent:true,depthWrite:false,depthTest:false,fog:false,side:THREE.BackSide});
  const eye=modelWorldMatrixInverse.mul(vec4(cameraPosition,1)).xyz,ray=positionLocal.sub(eye),length=ray.length().max(.001),dir=ray.div(length);
  // March just the visible section of the beam. Sampling from the lens
  // all the way to the far wall produces vertical bands in side views.
  const a=dir.xz.dot(dir.xz).sub(dir.y.mul(dir.y).mul(k));
  const b=eye.xz.dot(dir.xz).sub(eye.y.mul(dir.y).mul(k));
  const c=eye.xz.dot(eye.xz).sub(eye.y.mul(eye.y).mul(k));
  const root=b.mul(b).sub(a.mul(c)).max(0).sqrt();
  // A chase camera looking down the beam can start behind the cone's apex.
  // Skip that empty interval too, preserving the short near-lamp gradients.
  const lens=eye.y.div(dir.y.negate().max(.0001)).max(0);
  const near=a.greaterThan(.0001).select(b.negate().sub(root).div(a.max(.0001)),float(0)).max(lens);
  const sceneDepth=perspectiveDepthToViewZ(viewportDepthTexture(),cameraNear,cameraFar);
  const viewCos=cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(dir,0))).z.negate().max(.001);
  const far=length.min(sceneDepth.negate().div(viewCos)),steps=mobile?8:12;
  const step=far.sub(near).max(0).min(32).div(steps);
  let optical=float(0);
  for(let i=0;i<steps;i++){
   const sample=eye.add(dir.mul(far.sub(step.mul(i+.5)))),axial=sample.y.negate(),radius=axial.mul(slope).max(.001);
   // Lamp-local +Z points down. Flatten each fan, with a soft cutoff just
   // above its axis and a finite source radius for inverse-square falloff.
   const uv=sample.xz.div(radius),r2=uv.x.mul(uv.x).mul(1.6).add(uv.y.mul(uv.y).mul(3.4));
   const radial=smoothstep(.01,1,r2).oneMinus().mul(smoothstep(-.39,-.04,uv.y));
   const ends=smoothstep(.1,.65,axial).mul(smoothstep(16,26,axial).oneMinus());
   const irradiance=float(1).div(axial.mul(axial).mul(.018).add(1));
   const wisps=sin(sample.x.mul(.7).add(sample.y.mul(.4)).add(sample.z).add(this.volumeTime.mul(.22))).mul(.12).add(.88);
   optical=optical.add(radial.mul(ends).mul(wisps).mul(irradiance));
  }
  const scatter=this.volumeDensity.mul(smoothstep(.06,.16,this.volumeDensity).mul(.37).add(.27));
  // Keep overlapping shafts translucent without a flat opacity plateau.
  this.volumeMaterial.opacityNode=optical.mul(step).mul(scatter).mul(this.head.div(3.8)).mul(-3).exp().oneMinus().mul(.30);
  this.volumes=this.beams.map(light=>{const mesh=new THREE.Mesh(vg,this.volumeMaterial);mesh.name='Coastal headlight scattering';mesh.renderOrder=3;mesh.position.copy(light.position);mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,-1,0),light.target.position.clone().sub(light.position).normalize());this.group.add(mesh);return mesh});
  // One economical shadow map keeps logs and dune ridges grounded in the beams.
  if(!mobile){const light=this.beams[0];light.castShadow=true;light.shadow.mapSize.set(512,512);light.shadow.camera.near=.1;light.shadow.bias=-.0002;light.shadow.normalBias=.035;}
  this.rearGlow=spot('#ff2310',[0,1.05,2.55],[0,.05,5.7],7,1.02,1.8);
  this.backup=spot('#e4efff',[0,1.16,2.55],[0,-.15,10],15,.78,1.5);
 }
 update(dt,altitude,signals={},weather={}){
  if(!this.reduced)this.volumeTime.value+=Math.min(dt,.1);
  const density=weather.fog?.16:.065+Math.max(weather.rain||0,weather.snow||0)*.065;this.volumeDensity.value+=(density-this.volumeDensity.value)*(1-Math.exp(-dt*.8));
  const state=lampState(altitude,this.dark,signals);this.dark=state.dark;this.state=state;
  const k=1-Math.exp(-Math.min(dt,1)*14),approach=(u,target)=>{u.value+=(target-u.value)*k};
  approach(this.head,state.dark?3.8:0);approach(this.tail,state.braking?.9:state.dark?.20:0);approach(this.stop,state.braking?.9:0);approach(this.reverse,state.reversing?4:0);
  for(const beam of this.beams)beam.intensity=95*this.head.value/3.8;
  this.rearGlow.intensity=this.tail.value*12;this.backup.intensity=this.reverse.value*10;
 }
 dispose(){this.volumes[0].geometry.dispose();this.volumeMaterial.dispose();this.group.removeFromParent();for(const light of [...this.beams,this.rearGlow,this.backup]){light.shadow?.map?.dispose();light.dispose();}for(const {mesh,original,mat} of this.materials){mesh.material=original;mat.dispose();}}
}
