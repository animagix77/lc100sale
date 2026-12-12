import * as THREE from 'three/webgpu';
import {uniform,attribute,texture,uv,mix,color} from 'three/tsl';
import {moltenMaterial} from './lava-material.mjs';
import {VOLCANO} from './expedition.mjs';
import {baseHeight} from './terrain.mjs';
const rand=n=>{const a=Math.sin(n*127.1+71.7)*43758.5453;return a-Math.floor(a)};
// Small ballistic arcs stay over the crater. No projectiles follow the player.
export function eruptionParticle(i,time){
 const duration=2.5+rand(i+5)*1.7,t=((time+rand(i+1)*duration)%duration+duration)%duration,a=rand(i+2)*Math.PI*2;
 const flight=t/duration,r=Math.sin(flight*Math.PI)*(8+rand(i+3)*18);
 return {x:VOLCANO.x+Math.cos(a)*r,z:VOLCANO.z+Math.sin(a)*r,y:204+Math.sin(flight*Math.PI)*(22+rand(i+4)*36),scale:.55+rand(i+6)*.85};
}
// Bake the billow density and its backlit edges once. A single filtered
// lookup per ash fragment keeps overlapping smoke economical on phones.
function ashTexture(size){
 const pixels=new Uint8Array(size*size*4);
 const lut=Float32Array.from({length:64*64},(_,i)=>rand(i+4902));
 const blend=(a,b,t)=>a+(b-a)*t*t*(3-2*t);
 const noise=(x,y)=>{
  const i=Math.floor(x),j=Math.floor(y),a=(j&63)*64,b=((j+1)&63)*64,u=i&63,v=(i+1)&63;
  return blend(blend(lut[a+u],lut[a+v],x-i),blend(lut[b+u],lut[b+v],x-i),y-j);
 };
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=(x+.5)/size,v=(y+.5)/size,r=Math.hypot(u-.5,v-.5)*2;
  const large=noise(u*6,v*6),fine=noise(u*14+large,v*14-large),dust=noise(u*34,v*34);
  const density=Math.max(0,Math.min(1,(.72-r+.43*(large-.5)+.23*(fine-.5)+.09*(dust-.5))*2.75));
  const k=4*(x+y*size);
  pixels[k]=255*density*Math.min(1,Math.max(0,(1-r)*6))*(.54+.34*fine+.12*dust);
  pixels[k+1]=255*(.48*large+.26*fine+.26*r*.70);
  pixels[k+2]=255*dust;pixels[k+3]=255;
 }
 const map=new THREE.DataTexture(pixels,size,size);
 map.minFilter=THREE.LinearMipmapLinearFilter;map.magFilter=THREE.LinearFilter;
 map.generateMipmaps=map.needsUpdate=true;
 return map;
}
export class VolcanoView{
 constructor(scene,{mobile=false,reduced=false}={}){
  this.scene=scene;this.reduced=reduced;this.clock=uniform(0);this.dummy=new THREE.Object3D();this.group=new THREE.Group();scene.add(this.group);this.flowPoints=[];this.rockPoints=[];this.color=new THREE.Color();this.emberColor=new THREE.Color('#ff8f32');this.vector=new THREE.Vector3();this.up=new THREE.Vector3(0,1,0);
  this.material=moltenMaterial(this.clock);this.lakeMaterial=moltenMaterial(this.clock,{mode:'lake'});
  const lake=new THREE.Mesh(new THREE.RingGeometry(0,VOLCANO.craterRadius,mobile?40:64,mobile?7:12),this.lakeMaterial);lake.rotation.x=-Math.PI/2;lake.position.set(VOLCANO.x,VOLCANO.lavaHeight,VOLCANO.z);this.group.add(lake);this.lake=lake;
  const positions=[],indices=[],uvs=[],rocks=[];
  // Streams are draped onto the mountain's remote northern and eastern flanks.
  for(const [stream,[angle,length,width]] of [[-2.85,140,3.5],[-1.8,175,4.5],[-.65,195,5],[.2,180,4]].entries()){
   const start=positions.length/3;
   for(let j=0;j<=90;j++){
    const t=j/90,r=32+t*length,a=angle+Math.sin(t*9+angle)*.07,x=VOLCANO.x+Math.cos(a)*r,z=VOLCANO.z+Math.sin(a)*r,w=width*(.55+.45*Math.sin(t*11)**2);
    this.flowPoints.push({x,z});
    for(const side of [-1,1]){const xx=x-Math.sin(a)*w*side,zz=z+Math.cos(a)*w*side;positions.push(xx,baseHeight(xx,zz)+.32,zz);uvs.push((side+1)/2,t)}
    if(j<90){const i=start+j*2;indices.push(i,i+1,i+2,i+1,i+3,i+2)}
    // Solid cooled chunks overlap the outer margins, breaking the ribbon silhouette.
    if(j% (mobile?9:5)===0)for(const side of [-1,1]){
     const seed=stream*300+j*2+side+8,xx=x-Math.sin(a)*w*side*(.86+rand(seed)*.35),zz=z+Math.cos(a)*w*side*(.86+rand(seed)*.35);
     rocks.push({x:xx,y:baseHeight(xx,zz)+.22,z:zz,s:.7+rand(seed+3)*1.5,a,seed});
    }
   }
  }
  // A narrow overflow descends the exposed southern face. Its shorter
  // branch splits around a spur and cools above the main trail. Subsample
  // the vapor anchors so the original atmospheric budget is unchanged.
  for(const fork of [false,true]){
   const rows=fork?20:41,start=positions.length/3;
   for(let j=0;j<=rows;j++){
    const t=j/rows,u=fork?.46+t*.43:t,r=38+u*61;
    const a=2.33-u*.25+Math.sin(u*11)*.025+(fork?t*.112:0);
    const x=VOLCANO.x+Math.cos(a)*r,z=VOLCANO.z+Math.sin(a)*r;
    const width=(fork?1.15:2.12)*(.92+.26*Math.sin(t*13))*(1-.93*t**8);
    if(j%3===0)this.flowPoints.push({x,z});
    for(let k=0;k<3;k++){
     const xx=x-Math.sin(a)*width*(k-1),zz=z+Math.cos(a)*width*(k-1);
     positions.push(xx,baseHeight(xx,zz)+.35,zz);uvs.push(k*.5,u*61/170);
     if(j<rows&&k<2){const i=start+j*3+k;indices.push(i,i+1,i+3,i+1,i+4,i+3);}
    }
   }
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));g.setIndex(indices);g.computeVertexNormals();this.flows=new THREE.Mesh(g,this.material);this.group.add(this.flows);
  // Broken angular rim catches the warm eruption light without spilling onto the route.
  for(let i=0,n=mobile?28:44;i<n;i++){
   const a=i/n*Math.PI*2,r=33+rand(i+600)*6,x=VOLCANO.x+Math.cos(a)*r,z=VOLCANO.z+Math.sin(a)*r;
   rocks.push({x,y:baseHeight(x,z)+.3,z,s:1.8+rand(i+620)*2.2,a,seed:i+600,rim:true});
  }
  this.crust=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),new THREE.MeshStandardMaterial({color:'#ffffff',roughness:1,flatShading:true}),rocks.length);this.crust.receiveShadow=true;this.crust.frustumCulled=false;this.group.add(this.crust);
  for(let i=0;i<rocks.length;i++){
   const r=rocks[i],d=this.dummy;this.rockPoints.push({x:r.x,z:r.z});
   // Longer basalt spurs cluster along one side of the fractured crater.
   const rim=r.rim,spur=rim?Math.max(0,Math.sin(r.a*3.3+.4))**2:0;
   d.position.set(r.x,r.y,r.z);d.rotation.set(rand(r.seed)*.7,r.a,rand(r.seed+1)*.65);
   d.scale.set(r.s*(1.1+spur*.72),r.s*(rim?.65+spur*1.45:.38+rand(r.seed+5)*.32),r.s*(.64+rand(r.seed+7)*.56));d.updateMatrix();this.crust.setMatrixAt(i,d.matrix);
   this.color.set('#26232d').lerp(new THREE.Color('#715047'),rand(r.seed+5)*.7);this.crust.setColorAt(i,this.color);
  }
  this.crust.instanceMatrix.needsUpdate=true;
  const count=mobile?40:70;
  this.ejecta=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),new THREE.MeshBasicMaterial({color:'#ffffff',toneMapped:false}),count);this.ejecta.frustumCulled=false;this.group.add(this.ejecta);
  const ashCount=mobile?22:34,ash=new THREE.PlaneGeometry(1,1);
  ash.setAttribute('ashDensity',new THREE.InstancedBufferAttribute(new Float32Array(ashCount),1));
  ash.setAttribute('ashHeat',new THREE.InstancedBufferAttribute(new Float32Array(ashCount),1));
  this.ashMap=ashTexture(mobile?64:128);
  const ashMat=new THREE.MeshBasicNodeMaterial({transparent:true,depthWrite:false,depthTest:true});
  const sample=texture(this.ashMap,uv()),hot=attribute('ashHeat','float');
  const cool=mix(color('#141320'),color('#786e82'),sample.g.mul(sample.g).mul(1.5));
  const incandescent=mix(color('#822a16'),color('#ff853d').mul(1.4),sample.g);
  ashMat.colorNode=mix(cool,incandescent,hot);
  ashMat.opacityNode=sample.r.mul(attribute('ashDensity','float'));
  this.plume=new THREE.InstancedMesh(ash,ashMat,ashCount);this.plume.frustumCulled=false;
  this.plume.renderOrder=2;this.group.add(this.plume);
  this.glow=new THREE.PointLight('#ff6928',80,100,1.7);this.glow.position.set(VOLCANO.x,205,VOLCANO.z);this.group.add(this.glow);
  this.update(0,{x:0,z:0});
 }
 update(time,origin,camera){
  const t=this.reduced?0:time,d=this.dummy;this.clock.value=t;this.group.position.set(-origin.x,0,-origin.z);
  // Leave the light in the scene to avoid changing pipeline variants.
  const visible=!camera||Math.hypot(camera.position.x+origin.x-VOLCANO.x,camera.position.z+origin.z-VOLCANO.z)<670;
  // Beyond the streamed mountain there is no rock to occlude the lava.
  // Keep those strips out of coastal photographs and the distant sky.
  this.flows.visible=this.lake.visible=this.ejecta.visible=this.plume.visible=this.crust.visible=visible;
  if(!visible)return;
  for(let i=0;i<this.ejecta.count;i++){
   const p=eruptionParticle(i,t),ahead=eruptionParticle(i,t+.012),ascending=ahead.y>=p.y;
   d.position.set(p.x,p.y,p.z);this.vector.set(ahead.x-p.x,ahead.y-p.y,ahead.z-p.z).normalize();d.quaternion.setFromUnitVectors(this.up,this.vector);d.scale.set(p.scale*.48,p.scale*(ascending?2.1:1.3),p.scale*.48);d.updateMatrix();this.ejecta.setMatrixAt(i,d.matrix);
   this.color.set(ascending?'#ffc466':'#e85c24').lerp(this.emberColor,rand(i+24)*.38);this.ejecta.setColorAt(i,this.color);
  }this.ejecta.instanceMatrix.needsUpdate=true;this.ejecta.instanceColor.needsUpdate=true;
  // The base of the column is fed by hot pulses. Higher puffs slow, expand
  // and curl into the crosswind, fading completely before recycling.
  const {ashHeat,ashDensity}=this.plume.geometry.attributes;
  for(let i=0;i<this.plume.count;i++){
   const age=((i+rand(i+134)*.48)/this.plume.count+t*.037)%1;
   const h=age*(1.54-.54*age),twist=age*6.6+rand(i+62)*6.28;
   const spread=(3+21*h)*(.45+.55*rand(i+87)),size=(23+57*h)*(.67+.58*rand(i+125));
   const drift=age*age*(59+rand(i+303)*39)+Math.sin(h*11)*4;
   d.position.set(VOLCANO.x+drift+spread*Math.cos(twist),202+h*116,VOLCANO.z-age*30+spread*Math.sin(twist));
   if(camera)d.quaternion.copy(camera.quaternion);else d.quaternion.identity();
   d.rotateZ(i*2.4+age*(i%2?2.4:-1.5));d.scale.set(size,size*(.83+.25*rand(i+633)),1);
   d.updateMatrix();this.plume.setMatrixAt(i,d.matrix);
   ashHeat.setX(i,Math.max(0,1-h*3.05)**2*(.66+.31*rand(i+44)));
   ashDensity.setX(i,Math.min(1,age*24,(1-age)*4.5)*(.70-.31*h));
  }
  ashHeat.needsUpdate=ashDensity.needsUpdate=this.plume.instanceMatrix.needsUpdate=true;
  this.glow.intensity=75+Math.sin(t*1.7)*8+Math.sin(t*.57)*3;
 }
 dispose(){const geometries=new Set(),materials=new Set();this.group.traverse(o=>{if(o.isMesh){geometries.add(o.geometry);materials.add(o.material);o.dispose?.()}});for(const g of geometries)g.dispose();for(const m of materials)m.dispose();this.ashMap.dispose();this.glow.dispose();this.group.removeFromParent()}
}
