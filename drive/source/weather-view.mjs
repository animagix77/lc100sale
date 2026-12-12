import * as THREE from 'three/webgpu';
import {uniform,positionLocal,positionWorld,cameraPosition,fog,mix,smoothstep} from 'three/tsl';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t)};
const wrap=(v,min,size)=>((v-min)%size+size)%size+min;
export class WeatherView{
 constructor({scene,skyMat,sun,hemi,light,ocean,clouds,mobile=false,reduced=false}){
  Object.assign(this,{scene,sun,hemi,light,ocean,clouds,reduced});this.state={altitude:8,cloud:.2,wind:8,rain:0,snow:0,fog:false};this.time=0;
  this.top=uniform(new THREE.Color('#49355e'));this.horizon=uniform(new THREE.Color('#f2ad79'));this.low=uniform(new THREE.Color('#ed8a75'));
  this.haloDirection=uniform(new THREE.Vector3(-430,86,-650).normalize());this.haloStrength=uniform(0);this.haloColor=uniform(new THREE.Color('#ffc17a'));
  this.airRange=uniform(new THREE.Vector2(scene.fog.near,scene.fog.far));
  this.clearAir=uniform(0);this.lowSun=uniform(0);
  // The sunward air carries warm light. The opposite horizon grades into dusk.
  // Sample this same gradient for both the sky dome and the distant terrain.
  const cool=uniform(new THREE.Color('#a89aba')),warm=uniform(new THREE.Color('#ffad72'));
  const horizonAt=ray=>mix(this.horizon,mix(cool,warm,smoothstep(-.7,.88,ray.dot(this.haloDirection))),this.lowSun.mul(.7));
  const skyRay=positionLocal.normalize(),solarAngle=skyRay.dot(this.haloDirection).max(0);
  // A rose band bridges the apricot horizon and the cool upper sky, avoiding
  // a grey midpoint where opposing hues would otherwise cancel at sundown.
  const upper=smoothstep(.005,.35,skyRay.y);
  const bank=mix(this.low,horizonAt(skyRay),smoothstep(-.06,.01,skyRay.y));
  const blush=uniform(new THREE.Color('#e68279'));
  const sky=mix(mix(bank,this.top,upper),blush,upper.mul(upper.oneMinus()).mul(this.lowSun));
  const aureole=solarAngle.pow(520).mul(1.25).add(solarAngle.pow(26).mul(.22));
  skyMat.colorNode=sky.add(this.haloColor.mul(aureole).mul(this.lowSun.mul(.66).max(this.haloStrength)));
  // A shorter optical path above the valley veil preserves layers of distant
  // ridges. Fog and storms still fully obscure the original visibility cutoff.
  const delta=positionWorld.sub(cameraPosition),distance=delta.length(),ray=delta.div(distance.max(.01));
  const height=smoothstep(-.025,.22,ray.y).mul(this.clearAir);
  const airColor=mix(horizonAt(ray),this.top,height.mul(.75));
  const range=distance.sub(this.airRange.x).div(this.airRange.y.sub(this.airRange.x).max(1));
  const relief=height.mul(.43).add(this.clearAir.mul(.08)).mul(smoothstep(.45,2.5,range).oneMinus());
  this.previousFogNode=scene.fogNode;
  this.airNode=scene.fogNode=fog(airColor,smoothstep(0,1,range).mul(relief.oneMinus()));
  this.colors={top:new THREE.Color(),horizon:new THREE.Color(),low:new THREE.Color(),light:new THREE.Color(),cloud:new THREE.Color(),water:new THREE.Color(),fill:new THREE.Color(),ground:new THREE.Color()};this.tmp=new THREE.Color();this.stormShade=new THREE.Color();this.direction=new THREE.Vector3();
  this.count=mobile?700:1500;this.positions=new Float32Array(this.count*6);this.seeds=Array.from({length:this.count},()=>[Math.random(),Math.random(),Math.random()]);
  this.rainOffsets=new Float32Array(this.count*3);this.snowOffsets=new Float32Array(this.count*3);
  for(let i=0;i<this.count;i++){const r=this.seeds[i],j=i*3;this.rainOffsets.set([(r[0]-.5)*36,r[1]*24-8,(r[2]-.5)*36],j);this.snowOffsets.set([(r[2]-.5)*36,r[0]*24-8,(r[1]-.5)*36],j);}
  this.previousCamera=new THREE.Vector3();this.cameraDelta=new THREE.Vector3();this.cameraVelocity=new THREE.Vector3();this.velocityTarget=new THREE.Vector3();this.motionReady=false;this.precipTime=0;
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(this.positions,3));this.precip=new THREE.LineSegments(g,new THREE.LineBasicMaterial({color:'#cce1ea',transparent:true,opacity:.30,depthWrite:false}));this.precip.frustumCulled=false;scene.add(this.precip);this.flakeDummy=new THREE.Object3D();this.snowflakes=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.031,0),new THREE.MeshBasicMaterial({color:'#f5f8ff',transparent:true,opacity:.8,depthWrite:false}),this.count);this.snowflakes.frustumCulled=false;this.snowflakes.visible=false;scene.add(this.snowflakes);this.set(this.state);
 }
 set(state){
  this.state=state;
  const a=state.altitude??8,c=clamp(state.cloud??.2,0,1),night=1-smooth(-9,-3,a),day=smooth(10,26,a),wet=clamp(Math.max(state.rain||0,state.snow||0),0,1);
  this.nightMix=night;this.stormShade.set('#748e98').lerp(this.tmp.set('#2e3f56'),night);
  const sunset=['#4c688d','#edbb8b','#b88a82'],daylight=['#437fa5','#c2d8df','#97b8c4'],moon=['#101d37','#526680','#253c53'];
  ['top','horizon','low'].forEach((key,i)=>this.colors[key].set(sunset[i]).lerp(this.tmp.set(daylight[i]),day).lerp(this.tmp.set(moon[i]),night).lerp(this.stormShade,c*.52+wet*.18));
  this.colors.light.set('#ffca82').lerp(this.tmp.set('#fff1d3'),day).lerp(this.tmp.set('#b4ccef'),night);
  // Warm raking sunlight against cool sky fill keeps the meadow dimensional.
  this.colors.fill.set('#9dbdc9').lerp(this.tmp.set('#83aac9'),night).lerp(this.tmp.set('#b0c3cc'),wet*.5);
  this.colors.ground.set('#655245').lerp(this.tmp.set('#313e49'),night).lerp(this.tmp.set('#4d5651'),wet*.4);
  // Fresh snow returns cool diffuse light to the shaded side of the truck.
  this.colors.ground.lerp(this.tmp.set('#a0b5c8'),clamp(state.snow||0,0,1)*.68*(1-night*.78));
  this.colors.cloud.set('#ffe0b6').lerp(this.tmp.set('#e3edf0'),day).lerp(this.tmp.set('#536885'),night).lerp(this.tmp.set('#748895'),c*.48);
  this.day=.12*night+(1-night)*clamp((a+6)/25,.3,1);this.brightness=1-night*.50;
  // Visibility closes continuously as precipitation builds, never on its first drop.
  const weatherVeil=1-Math.pow(1-wet,1.35),fog=state.fog===true?1:clamp(Number(state.fog)||0,0,1);
  // Low sun catches a deeper veil; nearby ground stays clear for steering.
  const dusk=1-smooth(8,28,a);
  this.fogFar=(188-dusk*24-c*22-weatherVeil*65)*(1-fog)+76*fog;
  this.fogNear=(25-dusk*7-c*5-weatherVeil*6)*(1-fog)+9*fog;
  // Local lava vapor provides the near haze; retain the mountain's distant relief.
  const volcanic=clamp(state.volcanic||0,0,1);this.fogFar+=volcanic*210;this.fogNear+=volcanic*18;
  const canyon=clamp(state.canyon||0,0,1);this.fogFar+=canyon*390;this.fogNear+=canyon*18;
  // Sea air keeps the next island and its exposed crossing legible. The
  // existing weather haze still closes in if a manual storm is selected.
  const archipelago=clamp(state.archipelago||0,0,1);this.fogFar+=archipelago*260*(1-weatherVeil);this.fogNear+=archipelago*16*(1-weatherVeil);
  // Warm low coastal sun against cool shaded sand/water, with peach haze and
  // mauve upper sky. Storm and manual daylight states retain their own palette.
  const golden=archipelago*(1-day)*(1-night)*(1-weatherVeil)*(1-c*.45);
  this.airTarget=(1-weatherVeil)*(1-fog)*(1-c*.52);
  this.sunTarget=smooth(-6,3,a)*(1-smooth(10,29,a))*this.airTarget*(1-smooth(.56,.92,c));
  this.coastalSun=golden*(1-fog)*(1-smooth(.56,.92,c));
  for(const [key,color] of [['top','#635480'],['horizon','#f79966'],['low','#bb7488'],['light','#ffa85e'],['fill','#86a9d0'],['ground','#625257'],['cloud','#ffb482']])this.colors[key].lerp(this.tmp.set(color),golden);

  // Broad sky illumination lifts shaded rock without flattening its normals.
  this.lightTarget=(2.65-c*1.55-weatherVeil*.20)*(1-night)+.68*night+golden*.60;
  // Directional HDR sky now supplies the material fill; keep a softer diffuse floor.
  this.hemiTarget=(1.22+c*.32)*(1-night)+1.08*night-golden*.22;
  this.shadowTarget=(.78-c*.43-weatherVeil*.08)*(1-night)+.48*night;
  // PCF radius is in texels: scale with map resolution for equal world softness.
  this.shadowRadiusTarget=(6+c*4+weatherVeil*2)*(this.light.shadow.mapSize.x/2048);
  this.environmentTarget=(.47-c*.09+golden*.08)*(1-night)+.26*night;
 }
 update(dt,camera,p,renderer){
  const s=this.state,k=1-Math.exp(-dt*.6);this.time+=dt;
  for(const key of ['top','horizon','low'])this[key].value.lerp(this.colors[key],k);
  this.scene.fog.color.lerp(this.horizon.value,k);this.scene.fog.far+=(this.fogFar-this.scene.fog.far)*k;this.scene.fog.near+=(this.fogNear-this.scene.fog.near)*k;
  this.airRange.value.set(this.scene.fog.near,this.scene.fog.far);
  this.clearAir.value+=(this.airTarget-this.clearAir.value)*k;
  this.lowSun.value+=(this.sunTarget-this.lowSun.value)*k;
  this.hemi.color.lerp(this.colors.fill,k);this.hemi.groundColor.lerp(this.colors.ground,k);this.hemi.intensity+=(this.hemiTarget-this.hemi.intensity)*k;
  // A world-space sun break travels with wind rather than following the camera.
  const coast=this.ocean.coastalLight;
  let dim=0;
  if(coast){
   const wind=coast.cloud.value;
   if(!this.reduced)wind.x+=Math.min(.08,dt)*(.68+Math.min(40,s.wind||0)*.12);
   wind.y+=((.23+.65*(s.cloud||0))*(1-this.nightMix)-wind.y)*k;
   const x=p.x+this.ocean.origin.value.x-wind.x,z=p.z+this.ocean.origin.value.y-wind.x*.19;
   const band=Math.sin(x*.055+z*.031+Math.sin(z*.127)*.57)+Math.sin(z*.102-x*.024)*.61+Math.sin(x*.24+z*.17)*.15;
   dim=wind.y*smooth(-.54,1.14,band);
   coast.tint.copy(this.colors.light).lerp(this.colors.fill,.43).multiplyScalar(1.18-dim*.42);
  }
  this.light.color.lerp(this.colors.light,k);this.light.intensity+=(this.lightTarget*(1-.28*dim)-this.light.intensity)*k;
  this.light.shadow.intensity+=(this.shadowTarget-this.light.shadow.intensity)*k;
  this.light.shadow.radius+=(this.shadowRadiusTarget-this.light.shadow.radius)*k;
  this.scene.environmentIntensity+=(this.environmentTarget-this.scene.environmentIntensity)*k;
  const targetY=Math.max(-70,Math.sin((s.altitude??8)*Math.PI/180)*620)*(1-this.nightMix)+200*this.nightMix;
  this.solarHeight??=targetY;this.solarHeight+=(targetY-this.solarHeight)*k;
  this.direction.set(-430,this.solarHeight,-650);
  this.haloDirection.value.copy(this.direction).normalize();this.haloStrength.value+=(this.coastalSun-this.haloStrength.value)*k;
  // The sun disc must outshine its aureole after tone mapping. The night
  // phase keeps the existing much dimmer, smaller blue moon.
  const radiance=1+(1-this.nightMix)*(1.4+this.sunTarget*2.4+this.coastalSun*1.4);
  this.sun.position.copy(camera.position).add(this.direction);
  this.sun.material.color.lerp(this.tmp.copy(this.colors.light).multiplyScalar(radiance),k);
  this.sun.visible=s.cloud<.88&&!s.fog;this.sun.scale.setScalar(1-this.nightMix*.4);
  this.light.position.set(p.x+this.direction.x*.10,p.y+Math.max(20-Math.max(14*this.haloStrength.value,6*this.lowSun.value),this.solarHeight*.12),p.z+this.direction.z*.10);this.light.target.position.set(p.x,p.y,p.z);
  this.clouds.setSun?.(this.haloDirection.value,this.lowSun.value);
  this.clouds.mesh.material.color.lerp(this.colors.cloud,k);this.cloudCover??=s.cloud;this.cloudCover+=(s.cloud-this.cloudCover)*k;this.clouds.setCover(this.cloudCover);this.clouds.wind=1+s.wind/15;
  this.ocean.skyTop.value.copy(this.top.value);this.ocean.skyHorizon.value.copy(this.horizon.value);this.ocean.sunColor.value.copy(this.colors.light).multiplyScalar((1-s.cloud)*this.day);
  this.ocean.cloudColor.value.copy(this.clouds.mesh.material.color);this.ocean.cloudCover.value=this.cloudCover;
  this.ocean.sunDirection.value.copy(this.direction).normalize();this.ocean.brightness.value+=(this.brightness-this.ocean.brightness.value)*k;this.ocean.waveScale.value+=((.8+Math.min(s.wind,60)/60*.7)-this.ocean.waveScale.value)*k;
  this.precip.visible=s.rain>.01&&!this.reduced;this.snowflakes.visible=s.snow>.01&&!this.reduced;
  // The volume follows the camera, but its particles retain their world motion.
  // Subtract camera translation once; do not drag the weather along with the truck.
  const step=clamp(dt,0,.06),oldTime=this.precipTime;
  this.precipTime+=step;
  this.cameraDelta.subVectors(camera.position,this.previousCamera);
  if(!this.motionReady||dt>.25||this.cameraDelta.length()>Math.max(2,step*100))this.resetMotion(camera);
  else if(step>0)this.cameraVelocity.lerp(this.velocityTarget.copy(this.cameraDelta).divideScalar(step),1-Math.exp(-step*9));
  this.previousCamera.copy(camera.position);
  this.precip.position.copy(camera.position);this.snowflakes.position.copy(camera.position);
  const wind=clamp(s.wind||0,0,60)*.055,dx=this.cameraDelta.x,dy=this.cameraDelta.y,dz=this.cameraDelta.z;
  // Rain exposure follows the relative wind, making speed readable without a
  // camera-facing overlay. Pool size and draw calls stay fixed on mobile.
  if(this.precip.visible){
   const n=Math.round(this.count*clamp(s.rain,0,1));
   this.precip.geometry.setDrawRange(0,n*2);this.precip.material.opacity=.34+s.rain*.22;
   for(let i=0;i<n;i++){
    const r=this.seeds[i],j=i*3,v=i*6,fall=17+r[2]*7,offset=this.rainOffsets;
    const x=offset[j]=wrap(offset[j]+wind*step-dx,-18,36);
    const y=offset[j+1]=wrap(offset[j+1]-fall*step-dy,-8,24);
    const z=offset[j+2]=wrap(offset[j+2]+wind*.18*step-dz,-18,36);
    const vx=wind-this.cameraVelocity.x,vy=-fall-this.cameraVelocity.y,vz=wind*.18-this.cameraVelocity.z;
    const exposure=Math.min(.04+r[0]*.02,2.8/Math.max(1,Math.hypot(vx,vy,vz)))*smooth(.85,2.2,Math.hypot(x,y,z));
    this.positions[v]=x;this.positions[v+1]=y;this.positions[v+2]=z;
    this.positions[v+3]=x-vx*exposure;this.positions[v+4]=y-vy*exposure;this.positions[v+5]=z-vz*exposure;
   }
   this.precip.geometry.attributes.position.needsUpdate=true;
  }
  if(this.snowflakes.visible){
   const n=Math.round(this.count*.58*clamp(s.snow,0,1));
   for(let i=0;i<n;i++){
    const r=this.seeds[i],j=i*3,offset=this.snowOffsets,phase=r[1]*12,frequency=.65+r[0]*.35;
    // Incremental flutter preserves parallax instead of resetting to a seed each frame.
    const flutterX=(Math.sin(this.precipTime*frequency+phase)-Math.sin(oldTime*frequency+phase))*.9;
    const flutterZ=(Math.cos(this.precipTime*.53+phase)-Math.cos(oldTime*.53+phase))*.55;
    const x=offset[j]=wrap(offset[j]+wind*.22*step+flutterX-dx,-18,36);
    const y=offset[j+1]=wrap(offset[j+1]-(1.45+r[2]*.95)*step-dy,-8,24);
    const z=offset[j+2]=wrap(offset[j+2]+wind*.07*step+flutterZ-dz,-18,36);
    this.flakeDummy.position.set(x,y,z);
    this.flakeDummy.rotation.set(this.precipTime*(.8+r[0])+phase,this.precipTime*.3,phase);
    this.flakeDummy.scale.setScalar((.6+r[2]*1.2)*smooth(1,3.2,Math.hypot(x,y,z)));
    this.flakeDummy.updateMatrix();this.snowflakes.setMatrixAt(i,this.flakeDummy.matrix);
   }
   this.snowflakes.count=n;this.snowflakes.instanceMatrix.needsUpdate=true;
  }
 }
 // Coordinate shifts and camera cuts must never become a sudden weather gust.
 resetMotion(camera){this.previousCamera.copy(camera.position);this.cameraDelta.set(0,0,0);this.cameraVelocity.set(0,0,0);this.motionReady=true;}
 rebase(x,z){this.previousCamera.x-=x;this.previousCamera.z-=z;}
 dispose(){if(this.scene.fogNode===this.airNode)this.scene.fogNode=this.previousFogNode;this.snowflakes.removeFromParent();this.snowflakes.geometry.dispose();this.snowflakes.material.dispose();this.snowflakes.dispose();this.scene.remove(this.precip);this.precip.geometry.dispose();this.precip.material.dispose()}
}
