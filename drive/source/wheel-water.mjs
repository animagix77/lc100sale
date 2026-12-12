import {wheelLayout} from './physics.mjs';
import {VEHICLE_SETUP} from './vehicle-spec.mjs';
import {waterVelocity} from './fording.mjs';
const identity={x:0,y:0,z:0,w:1},zero={x:0,y:0,z:0};
// Reuse four records. Grounded tyres use the actual rock/terrain contact;
// ungrounded tyres can still displace water while the body bobs through it.
export function createWheelWaterState(){return {contact:0,depth:0,flow:{x:0,z:0},marks:Array.from({length:4},(_,wheel)=>({
 wheel,active:false,depth:0,x:0,y:0,z:0,slip:0,soft:0,dir:1,heading:0,
 vx:0,vy:0,vz:0,flowX:0,flowZ:0,relativeSpeed:0,treadSpeed:0,churn:0
}))}}
export function sampleWheelWater(physics,height,time,state){
 let count=0,total=0,body,center,rotation,velocity,angular;
 for(let i=0;i<4;i++){
  const mark=state.marks[i],tyre=physics.tyres[i],grounded=tyre?.contact&&physics.vehicle.wheelIsInContact(i);
  const c=grounded?(physics.wheelPoint?physics.wheelPoint(i):physics.vehicle.wheelContactPoint(i)):null;
  mark.active=false;mark.depth=0;let x,y,z;
  if(c){x=c.x+physics.origin.x;y=c.y;z=c.z+physics.origin.z;}
  else{
   body??=physics.rb?.translation();rotation??=physics.rb?.rotation();
   if(!body||!rotation)continue;
   const wheel=wheelLayout[i],suspension=physics.vehicle.wheelSuspensionLength?.(i),length=Number.isFinite(suspension)?Math.max(0,suspension):.5;
   const lx=wheel.x,ly=.06-length,lz=wheel.z,q=rotation;
   // Rotate the hub, then measure the tyre's lower extent in world space.
   // Rotating a local 'bottom' point would miss water when the truck is inverted.
   const tx=2*(q.y*lz-q.z*ly),ty=2*(q.z*lx-q.x*lz),tz=2*(q.x*ly-q.y*lx);
   x=body.x+lx+q.w*tx+q.y*tz-q.z*ty+physics.origin.x;
   y=body.y+ly+q.w*ty+q.z*tx-q.x*tz-VEHICLE_SETUP.wheelRadius;
   z=body.z+lz+q.w*tz+q.x*ty-q.y*tx+physics.origin.z;
  }
  const water=height(x,z,time),depth=water-y;
  if(!Number.isFinite(water)||!Number.isFinite(depth)||water<=y+.025)continue;
  // Sample the chassis twist at this wheel only once it's immersed. Steering
  // rotates the tread plane, while sideslip and the current change the flow
  // through it independently of the vehicle's speedometer.
  if(!angular){
   // Suspension geometry uses the body origin, but Rapier's angular
   // contribution to contact velocity is about the mass centre.
   center=physics.rb?.worldCom?.()??body??physics.rb?.translation?.();
   rotation??=physics.rb?.rotation?.()??identity;
   velocity=physics.rb?.linvel?.();angular=physics.rb?.angvel?.()??zero;
  }
  const q=rotation,steer=i<2?physics.steer||0:0,cs=Math.cos(steer),sn=Math.sin(steer);
  const fx=-2*(q.x*q.z+q.w*q.y)*cs-(1-2*(q.y*q.y+q.z*q.z))*sn;
  const fz=-(1-2*(q.x*q.x+q.y*q.y))*cs-2*(q.x*q.z-q.w*q.y)*sn;
  const heading=Math.atan2(-fx,-fz),dx=center?x-physics.origin.x-center.x:0,dy=center?y-center.y:0,dz=center?z-physics.origin.z-center.z:0;
  const vx=velocity?velocity.x+angular.y*dz-angular.z*dy:fx*(physics.speed||0);
  const vy=velocity?velocity.y+angular.z*dx-angular.x*dz:0;
  const vz=velocity?velocity.z+angular.x*dy-angular.y*dx:fz*(physics.speed||0);
  const flow=physics.waterFlow?.sample(x,z,state.flow)??waterVelocity(x,z,state.flow);
  const along=vx*fx+vz*fz,treadSpeed=Number.isFinite(tyre.omega)?tyre.omega*VEHICLE_SETUP.rollingRadius:along;
  Object.assign(mark,{active:true,depth:Math.min(1.5,depth),x,y,z,slip:Math.max(0,tyre.slip||0),soft:tyre.soft||0,
   dir:Math.sign(treadSpeed)||Math.sign(along)||Math.sign(physics.speed)||1,heading,vx,vy,vz,flowX:flow.x,flowZ:flow.z,
   relativeSpeed:Math.hypot(vx-flow.x,vz-flow.z),treadSpeed,churn:Math.abs(treadSpeed-along)});
  count++;total+=Math.min(1.5,depth);
 }
 state.contact=count/4;state.depth=count?total/count:0;return state;
}
