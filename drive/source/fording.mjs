// Judge Dean LLC — current and intake exposure follow actual water, not biome labels.
import {riverProfile,riverMouthBlend,riverDistance,riverWidth,riverBounds} from './expedition.mjs';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
// Six equal displaced volumes. Their combined buoyancy cannot exceed
// 24 kN, just below the loaded truck's weight. Only the sealed fraction
// of the chassis contributes as the cabin can flood.
const columnHeight=.8,centreDrop=.14,fullLift=24000/6;
const halfSpan=.70,bumperOffset=1.96;
// Blend low-speed damping and pressure drag. Smooth limits keep a single
// sharp wave crest from producing an impulse large enough to flip the car.
const resist=(speed,depth,quadratic,limit)=>
 -limit*Math.tanh(speed*depth*(160+quadratic*Math.abs(speed))/limit);
export class Fording{
 constructor(){
  this.probes=Array.from({length:6},(_,i)=>({
   across:i%2?halfSpan:-halfSpan,along:i<2?bumperOffset:i>=4?-bumperOffset:0,
   x:0,y:0,z:0,surface:-Infinity,vx:0,vy:0,vz:0,flowX:0,flowZ:0,depth:0,active:false
  }));
  this.point={x:0,y:0,z:0};this.velocity={x:0,y:0,z:0};
  this.force={x:0,y:0,z:0};this.flow={x:0,z:0};
  this.reset();
 }
 reset(){
  this.exposure=0;this.stalled=false;this.depth=0;this.power=1;this.rescueAge=0;
  this.clearProbes();
 }
 clearProbes(){
  for(const q of this.probes){
   q.active=false;q.surface=-Infinity;q.depth=q.vx=q.vy=q.vz=q.flowX=q.flowZ=0;
  }
  this.wetProbes=0;
 }
 // Use the existing centre and tyre water queries as a broad phase. The
 // leading bumper can cross a riverbank before either tyre reaches water.
 applyHull(physics,p,forward,right,highestWater){
  const nearBank=p.x>=riverBounds.minX-2.3&&p.x<=riverBounds.maxX+2.3&&
   Math.abs(p.z+340)<21&&riverDistance(p.x,p.z)<riverWidth(p.x)+2.3;
  const low=p.y-centreDrop-columnHeight*.5-bumperOffset*Math.abs(forward.y)-halfSpan*Math.abs(right.y);
  if(!nearBank&&highestWater<low-.24){
   if(this.wetProbes)this.clearProbes();
   return;
  }
  const {origin,rb}=physics,{point,force}=this;
  const ux=right.y*forward.z-right.z*forward.y;
  const uy=right.z*forward.x-right.x*forward.z;
  const uz=right.x*forward.y-right.y*forward.x;
  this.wetProbes=0;
  for(const q of this.probes){
   // Rotate the column centres with the chassis, then sample a vertical
   // water column so the lower side displaces more as the vehicle rolls.
   q.x=p.x+right.x*q.across+forward.x*q.along-ux*centreDrop;
   q.z=p.z+right.z*q.across+forward.z*q.along-uz*centreDrop;
   q.y=p.y+right.y*q.across+forward.y*q.along-uy*centreDrop-columnHeight*.5;
   const level=physics.waterHeight(q.x,q.z,physics.time);
   q.surface=Number.isFinite(level)?level:-Infinity;
   q.depth=clamp(q.surface-q.y,0,columnHeight);
   q.active=q.depth>0;
   if(!q.active){q.vx=q.vy=q.vz=q.flowX=q.flowZ=0;continue;}
   this.wetProbes++;
   // Apply pressure at the submerged centroid in Rapier-local coordinates.
   // Its velocity includes angular motion so damping also settles pitch,
   // yaw and roll. Water queries remain in world space across rebases.
   point.x=q.x-origin.x;point.y=q.y+q.depth*.5;point.z=q.z-origin.z;
   const v=rb.velocityAtPoint(point,this.velocity);
   const flow=physics.waterFlow?.sample(q.x,q.z,this.flow)??waterVelocity(q.x,q.z,this.flow);
   // Hydrodynamic forces use relative velocity. Keep the sampled current
   // alongside it so thrown water can return to the world frame.
   q.flowX=flow.x;q.flowZ=flow.z;
   q.vx=v.x-q.flowX;q.vy=v.y;q.vz=v.z-q.flowZ;
   const along=q.vx*forward.x+q.vz*forward.z;
   const across=q.vx*right.x+q.vz*right.z;
   // Projected wet area grows with immersion. The leading bumper takes
   // the pressure head in either direction.
   const leading=q.along*along>0;
   const drag=resist(along,q.depth,leading?315:45,leading?5400:1600);
   const lateral=resist(across,q.depth,248,2200);
   force.x=forward.x*drag+right.x*lateral;
   force.z=forward.z*drag+right.z*lateral;
   const fraction=q.depth/columnHeight;
   force.y=fullLift*fraction-clamp(q.vy*1750,-3300,2400)*Math.sqrt(fraction);
   rb.addForceAtPoint(force,point,true);
  }
 }
 update(dt,{water=-Infinity,ground=0,bodyY=0}={}){
  this.depth=Number.isFinite(water)?Math.max(0,water-ground):0;
  const intakeWet=Number.isFinite(water)&&water>bodyY+.75;
  this.exposure=clamp(this.exposure+(intakeWet?dt:-dt*.7),0,3);
  this.stalled=this.exposure>=2||this.stalled;
  this.power=this.stalled?0:1-clamp(this.exposure/2,0,1)*.65;
  this.rescueAge=this.stalled?this.rescueAge+dt:0;
  return this.rescueAge>=3;
 }
}
// Metres per second. Follow the derivative of riverZ toward decreasing X.
// Match the river shader's 1.25 m/s foam and fade into the tidal ocean.
export function waterVelocity(x,z,out={}){
 const channel=riverProfile(x,z);
 const speed=channel.wet*riverMouthBlend(x)*1.25;
 out.x=speed?-speed:0;
 out.z=speed?out.x*.25*Math.cos((x-140)*.025):0;
 return out;
}
export function riverCurrent(x,z,immersion){
 if(!(immersion>0))return {x:0,z:0};
 const v=waterVelocity(x,z),scale=Math.min(1300,immersion*1500)/1.25;
 v.x*=scale;v.z*=scale;return v;
}
