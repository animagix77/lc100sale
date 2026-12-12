// Judge Dean LLC — bounded, depth-tested illuminated vapor over actual molten channels.
import * as THREE from 'three/webgpu';
import {attribute,uniform,uv,vec3,float,mix,color,smoothstep,mx_noise_float} from 'three/tsl';
import {lavaCrossingPoint} from './lava-crossing.mjs';
import {lavaSurfaceHeight,baseHeight,smooth} from './terrain.mjs';
const rand=n=>{const v=Math.sin(n*127.1+89.2)*43758.5453;return v-Math.floor(v)};
export class LavaAtmosphere{
 constructor(scene,flowPoints,{mobile=false,reduced=false}={}){
  this.reduced=reduced;this.clock=uniform(0);this.root=new THREE.Group();scene.add(this.root);this.dummy=new THREE.Object3D();this.anchors=[];
  for(const side of [-1,1])for(let i=0;i<(mobile?7:11);i++){const p=lavaCrossingPoint(side*(9+i*(mobile?10:6.5)));this.anchors.push({...p,y:lavaSurfaceHeight(p.x,p.z),size:9+rand(i)*4});}
  for(let i=8;i<flowPoints.length;i+=mobile?26:17){const p=flowPoints[i];this.anchors.push({...p,y:baseHeight(p.x,p.z)+.4,size:10+rand(i)*6});}
  const count=this.anchors.length,g=new THREE.PlaneGeometry(1,1);
  g.setAttribute('lavaVaporOpacity',new THREE.InstancedBufferAttribute(new Float32Array(count),1));g.setAttribute('lavaVaporSeed',new THREE.InstancedBufferAttribute(Float32Array.from(this.anchors,(_,i)=>rand(i+8)*13),1));
  const mat=new THREE.MeshBasicNodeMaterial({transparent:true,depthWrite:false,depthTest:true,side:THREE.DoubleSide,fog:true});
  mat.forceSinglePass=true;
  const seed=attribute('lavaVaporSeed','float');
  const radius=uv().sub(.5).length().mul(2),soft=float(1).sub(smoothstep(.02,1,radius)).pow(1.3);
  const billow=smoothstep(-.49,.49,mx_noise_float(vec3(uv().x.mul(5.5),uv().y.mul(6).sub(this.clock.mul(.29)),seed)));
  mat.colorNode=mix(color('#eb6b25').mul(1.7),color('#685f70'),smoothstep(.28,.79,uv().y));
  mat.opacityNode=soft.mul(billow).mul(attribute('lavaVaporOpacity','float'));
  this.haze=new THREE.InstancedMesh(g,mat,count);this.haze.frustumCulled=false;this.haze.renderOrder=3;this.haze.castShadow=false;this.root.add(this.haze);
  // Stagger the light sources along opposite molten banks. Their highlights
  // sweep the doors and wheels as the truck passes between them. Reuse the
  // original point lights, including on the two-light phone path.
  this.lights=[];
  for(const [s,u] of (mobile?[[-6.1,-2.5],[7.4,2.0]]:[[-30,-1],[-6.1,-2.5],[7.4,2.0],[35,1]])){
   const p=lavaCrossingPoint(s,u),near=Math.abs(s)<10;
   const light=new THREE.PointLight(s<0?'#ff611d':'#ff8736',near?285:170,near?24:32,2);
   light.position.set(p.x,lavaSurfaceHeight(p.x,p.z)+(near?2.55:1.8),p.z);
   light.userData.radiance=light.intensity;this.root.add(light);this.lights.push(light);
  }
  this.update(0,{x:0,z:0});
 }
 update(time,origin,camera){
  const t=this.reduced?0:time;this.clock.value=t;this.root.position.set(-origin.x,0,-origin.z);const d=this.dummy,op=this.haze.geometry.attributes.lavaVaporOpacity;
  for(let i=0;i<this.anchors.length;i++){const a=this.anchors[i],age=(t*(.078+rand(i+37)*.042)+rand(i+90))%1,fade=smooth(0,.16,age)*(1-smooth(.65,1,age));
   d.position.set(a.x+age*3.8+Math.sin(age*7+i)*age,a.y+.23+age*3.4,a.z+Math.sin(i)*age*2.3);if(camera)d.quaternion.copy(camera.quaternion);else d.quaternion.identity();d.scale.set(a.size*(1.16+age*.4),a.size*(.49+age*.57),1);d.updateMatrix();this.haze.setMatrixAt(i,d.matrix);
   const distance=camera?Math.hypot(d.position.x-origin.x-camera.position.x,d.position.y-camera.position.y,d.position.z-origin.z-camera.position.z):50;op.setX(i,fade*.39*smooth(1.8,6,distance)*(1-smooth(180,270,distance)));
  }
  // A fully transparent bank still triggers a shader link on first use.
  this.haze.visible=op.array.some(alpha=>alpha>0);
  this.haze.instanceMatrix.needsUpdate=true;op.needsUpdate=true;
  this.lights.forEach((l,i)=>{l.intensity=l.userData.radiance*(1+Math.sin(t*1.13+i*2.7)*.09+Math.sin(t*2.25+i)*.035);});
 }
 dispose(){this.haze.geometry.dispose();this.haze.material.dispose();this.haze.dispose();for(const l of this.lights)l.dispose();this.root.removeFromParent();}
}
