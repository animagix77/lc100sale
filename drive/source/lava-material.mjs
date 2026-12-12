// Judge Dean LLC — directional molten transport shared by the river and volcano.
import {groundNormal} from './ground-materials.mjs';
import * as THREE from 'three/webgpu';
import {positionLocal,uv,vec3,float,mx_noise_float,smoothstep,mix,color,abs,sin} from 'three/tsl';
export function moltenMaterial(clock,{mode='stream'}={}){
 const mat=new THREE.MeshStandardNodeMaterial({side:THREE.DoubleSide,roughness:.8});
 const across=uv().x,along=mode==='crossing'?abs(uv().y.sub(.5)).mul(170):uv().y.mul(170);
 // Independently phased, downstream flow on each bank. A slow viscous
 // boundary layer leaves almost-solid plates on the cooler channel margins.
 const fork=mode==='crossing'?smoothstep(.49,.51,uv().y):float(0);
 const center=float(1).sub(abs(across.sub(.5)).mul(2));
 const advect=clock.mul(.33).mul(mix(float(.72),float(1.12),fork));
 const p=mode==='lake'?vec3(positionLocal.x.mul(.26).add(clock.mul(.05)),positionLocal.y.mul(.26).sub(clock.mul(.07)),float(7)):
  vec3(across.mul(7.4),along.mul(.39).sub(advect).add(fork.mul(13.4)),float(7));
 const bend=mx_noise_float(p.mul(.51)),shear=mode==='lake'?float(0):sin(advect.add(along.mul(.12))).mul(center).mul(.55);
 const stream=p.add(vec3(bend.mul(.98),shear.add(bend.mul(.23)),0));
 const plate=mx_noise_float(stream).mul(.5).add(.5);
 const grain=mx_noise_float(stream.mul(3.6)).mul(.5).add(.5);
 const area=mode==='lake'?float(.87):smoothstep(.02,.76,center.add(bend.mul(.17)));
 const border=mode==='lake'?float(1):smoothstep(0,.16,center);
 const cooling=plate.add(grain.sub(.5).mul(.32)).add(float(1).sub(area).mul(.26));
 const crust=smoothstep(.39,.55,cooling);
 const seams=float(1).sub(smoothstep(.009,.065,abs(cooling.sub(.60))));
 const heat=float(1).sub(crust).mul(grain.mul(.50).add(.61)).add(seams.mul(.59)).clamp(0,1).mul(border);
 const orange=mix(color('#e22304'),color('#ff9b18'),smoothstep(.35,.80,heat));
 const incandescent=mix(orange,color('#fff2b4'),smoothstep(.79,1,heat));
 const char=mix(color('#180f17'),color('#453336'),grain);
 mat.colorNode=mix(char,color('#a33012'),heat);
 mat.emissiveNode=incandescent.mul(heat.pow(1.6)).mul(5.5).add(color('#ed2204').mul(border).mul(.045));
 mat.roughnessNode=mix(float(.95),float(.32),heat);
 // Only shading relief changes. The tire contact and ignition mesh stays put.
 mat.normalNode=groundNormal(crust.mul(.045).add(grain.mul(.027)));
 if(mode==='lake')mat.positionNode=positionLocal.add(vec3(0,0,sin(positionLocal.x.mul(.25).add(clock.mul(.7))).mul(sin(positionLocal.y.mul(.18).sub(clock.mul(.48)))).mul(.28)));
 mat.userData.flowMode=mode;
 return mat;
}
