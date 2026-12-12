// Judge Dean LLC — horizontal current shared by the hull, tyres and wake grid.
import {waterVelocity} from './fording.mjs';
import {riverProfile,riverBounds,riverWidth,riverZ} from './expedition.mjs';
import {shore} from './terrain.mjs';
import {oceanWavePhase,OCEAN_MEAN_LEVEL} from './ocean-wave-profile.mjs';

const sat=x=>x<0?0:x>1?1:x;
const nearRiver=(x,z,reach=0)=>x>=riverBounds.minX-reach&&x<riverBounds.maxX+reach&&Math.abs(z+340)<18+reach;
const sea=(out,wave)=>{out.x=.085+.52*wave;out.z=-.14-.09*wave;return out};
function ambient(x,z,time,out){
 if(nearRiver(x,z)){
  waterVelocity(x,z,out);
  if(out.x||out.z)return out;
 }
 if(x< -22){const dist=x-shore(z);if(dist<2)return sea(out,Math.sin(oceanWavePhase(dist,z,time)));}
 out.x=out.z=0;return out;
}

// Depth-averaged potential flow past a cylinder, with a short separated
// recirculation zone. A staggered pair of counter-rotating eddies sheds
// downstream. Coordinates are local to the incident velocity and stone radius.
function deflect(o,x,z,out){
 const dx=(x-o.x)*o.inv,dz=(z-o.z)*o.inv,rr=dx*dx+dz*dz;
 if(rr>=25)return false;
 const u=dx*o.tx+dz*o.tz,v=dz*o.tx-dx*o.tz;
 const r2=Math.max(1,rr),weight=o.blockage*sat((25-rr)/16)/(r2*r2);
 let axial=(v*v-u*u)*weight,side=-2*u*v*weight;
 const obstruction=o.blockage*sat((1.32-rr)*2);
 let shear=Math.abs(side)*.34;
 if(u>.34&&Math.abs(v)<2.1){
  const tail=sat((4.9-u)*.36)*sat((u-.34)*1.65),offset=v-.28*o.osc*tail;
  const core=sat(1-offset*offset*.66);
  const drag=tail*o.blockage*core;
  axial-=drag*(1.13+.17*o.osc*offset);
  side+=drag*(.45*offset*(1.77-u)+.28*o.osc);
  shear+=tail*o.blockage*sat(1-Math.abs(Math.abs(offset)-.86)*1.35);
 }
 out.x=(o.vx*axial-o.vz*side);
 out.z=(o.vz*axial+o.vx*side);
 out.blocked=obstruction;
 out.turbulence=sat(shear*o.speed*.76)*(1-obstruction);
 return true;
}
function limit(x,z,blocked,out){
 const speed2=x*x+z*z;
 const k=(1-blocked)*(speed2>6.25?2.5/Math.sqrt(speed2):1);
 out.x=x*k;out.z=z*k;return out;
}

export class WaterFlow{
 constructor({mobile=false}={}){
  this.obstacles=[];this.revision=0;this.time=0;this.hz=mobile?6:9;
  this.max=mobile?244:284;this.tick=-1;this.key=null;
  this.tmp={x:0,z:0,blocked:0,turbulence:0};this.base={x:0,z:0};
 }
 update(collisions,p,time){
  this.time=time;
  const changed=this.key!==collisions?.key||this.groups!==collisions?.groups;
  if(changed){
   this.key=collisions?.key;this.groups=collisions?.groups;this.obstacles.length=0;
   if(nearRiver(p.x,p.z,60)||p.x<shore(p.z)+65){
    // A streamed mesh may be ordered around a *previous* scenery cell.
    // Select against the fluid window, so a full pool never drops a stone
    // right beside a tyre when crossing a chunk boundary.
    const cx=Math.floor(p.x/8)*8,cz=Math.floor(p.z/8)*8;
    for(const [mesh,group] of collisions?.groups||[]){
     const g=mesh.geometry;
     if(!g||!group.entries.length)continue;
     if(!g.boundingBox)g.computeBoundingBox();
     for(const entry of group.entries){
      const reach=36+Math.min(12,entry.objectRadius||2);
      if(Math.abs(entry.x-cx)>reach||Math.abs(entry.z-cz)>reach)continue;
      this.register(entry,g.boundingBox);
     }
    }
   }
  }
  // The raster is shared across all substeps. Local physics samples retain
  // continuous incident wave motion between these background updates.
  const tick=Math.floor(time*this.hz);
  if(!changed&&tick===this.tick)return;
  this.tick=tick;
  if(changed||this.obstacles.length||p.x<shore(p.z)+48)this.revision++;
  for(const o of this.obstacles){
   const base=ambient(o.x,o.z,time,this.base);
   o.vx=base.x;o.vz=base.z;o.speed=Math.hypot(o.vx,o.vz);
   const s=1/Math.max(.001,o.speed);
   o.tx=o.vx*s;o.tz=o.vz*s;
   // Strouhal number ~.2 using the stone diameter as characteristic length.
   o.osc=Math.sin(o.phase+time*(o.coast?.55:o.speed)*.628*o.inv);
  }
 }
 register(entry,box){
  if(this.obstacles.length>=this.max)return;
  const {transform:m}=entry,{min,max}=box;
  const cx=(min.x+max.x)*.5,cy=(min.y+max.y)*.5,cz=(min.z+max.z)*.5;
  // Entries contain the world-space translation even while Rapier rebases.
  const x=entry.x+m[0]*cx+m[4]*cy+m[8]*cz,y=entry.y+m[1]*cx+m[5]*cy+m[9]*cz,z=entry.z+m[2]*cx+m[6]*cy+m[10]*cz;
  const hx=(max.x-min.x)*.5,hy=(max.y-min.y)*.5,hz=(max.z-min.z)*.5;
  const height=Math.abs(m[1])*hx+Math.abs(m[5])*hy+Math.abs(m[9])*hz;
  const profile=nearRiver(x,z)?riverProfile(x,z):null,coast=!profile?.wet;
  if(coast&&x>shore(z)+2)return;
  const level=coast?OCEAN_MEAN_LEVEL:profile.level,top=y+height,bottom=y-height;
  if(bottom>level+(coast?.14:.01))return;
  const depth=coast?Math.max(.18,level-bottom):profile.depth;
  // Fully submerged stones remain porous to flow above their crowns.
  const blockage=sat(1-(level-top)/Math.max(.06,depth))*sat(1-(bottom-level+.02)/(coast?.17:.03));
  if(blockage<.09)return;
  const a=hx*Math.hypot(m[0],m[2]),b=hz*Math.hypot(m[8],m[10]);
  if(a<.06||b<.06)return;
  // Represent long, yawed beams by a row of overlapping circular sections.
  const major=Math.max(a,b),minor=Math.min(a,b);
  const n=Math.min(12,Math.max(1,Math.ceil((major/minor-1.85)/1.55)+1));
  const radius=Math.min(2.7,Math.max(.13,n===1?Math.sqrt(a*b)*.9:minor));
  const k=a>b?0:8,scale=(a>b?hx:hz)/major;
  for(let j=0;j<n&&this.obstacles.length<this.max;j++){
   const offset=n===1?0:(j*2/(n-1)-1)*(major-radius)*scale;
   const px=x+offset*m[k],pz=z+offset*m[k+2];
   this.obstacles.push({x:px,z:pz,radius,inv:1/radius,blockage,coast,phase:px*2.71+pz*1.67,vx:0,vz:0,tx:0,tz:0,speed:0,osc:0});
  }
 }
 sample(x,z,out={}){
  ambient(x,z,this.time,out);
  if(!out.x&&!out.z)return out;
  let blocked=0;
  const d=this.tmp;
  for(const o of this.obstacles){
   if(Math.abs(o.x-x)>5*o.radius||!deflect(o,x,z,d))continue;
   out.x+=d.x;out.z+=d.z;blocked=Math.max(blocked,d.blocked);
  }
  return limit(out.x,out.z,blocked,out);
 }
 raster(x,z,size,spacing,flowX,flowZ,blocked,turbulence,time=this.time){
  flowX.fill(0);flowZ.fill(0);blocked.fill(0);turbulence?.fill(0);
  const base=this.base,d=this.tmp,side=(size-1)*spacing;
  if(x< -22){
   // Evaluate the wave phase once per row and advance it by recurrence.
   const c=Math.cos(spacing*.24),s=Math.sin(spacing*.24);
   for(let j=0;j<size;j++){
    const pz=z+j*spacing,dist=x-shore(pz),phase=oceanWavePhase(dist,pz,time);
    let sn=Math.sin(phase),cs=Math.cos(phase);
    for(let i=0,k=j*size;i<size&&dist+i*spacing<2;i++,k++){
     sea(base,sn);flowX[k]=base.x;flowZ[k]=base.z;
     const prev=sn;sn=sn*c+cs*s;cs=cs*c-prev*s;
    }
   }
  }
  if(nearRiver(x+side*.5,z+side*.5,side*.5)){
   for(let i=0;i<size;i++){
    const px=x+i*spacing,axis=riverZ(px),width=riverWidth(px);
    const start=Math.max(0,Math.ceil((axis-width-z)/spacing));
    const end=Math.min(size-1,Math.floor((axis+width-z)/spacing));
    if(start>end)continue;
    // The central 45% of the river profile is level across each section.
    // Reuse its tangent there, evaluate the narrowing bank skirts separately.
    waterVelocity(px,axis,base);
    const ux=base.x,uz=base.z;
    if(!ux&&!uz)continue;
    for(let j=start;j<=end;j++){
     const k=j*size+i,pz=z+j*spacing;
     if(Math.abs(axis-pz)<=width*.45){flowX[k]=ux;flowZ[k]=uz;continue}
     waterVelocity(px,pz,base);
     if(base.x||base.z){flowX[k]=base.x;flowZ[k]=base.z}
    }
   }
  }
  if(!this.obstacles.length)return;
  for(const o of this.obstacles){
   const r=o.radius*5;
   const l=Math.max(0,Math.ceil((o.x-r-x)/spacing)),h=Math.min(size-1,Math.floor((o.x+r-x)/spacing));
   const top=Math.max(0,Math.ceil((o.z-r-z)/spacing)),bottom=Math.min(size-1,Math.floor((o.z+r-z)/spacing));
   for(let j=top;j<=bottom;j++)for(let i=l,k=j*size+i;i<=h;i++,k++){
    if((!flowX[k]&&!flowZ[k])||!deflect(o,x+i*spacing,z+j*spacing,d))continue;
    flowX[k]+=d.x;flowZ[k]+=d.z;blocked[k]=Math.max(blocked[k],d.blocked);
    // The GPU clamps to the edge texel outside the wake patch. Let the
    // far-channel riffles replace local froth over its outer four cells.
    if(turbulence&&d.turbulence>turbulence[k]){
     const fade=Math.min(1,i*.25,j*.25,(size-1-i)*.25,(size-1-j)*.25);
     turbulence[k]=Math.max(turbulence[k],d.turbulence*fade);
    }
   }
  }
  for(let k=0;k<flowX.length;k++)if(flowX[k]||flowZ[k]){
   if(!blocked[k]&&flowX[k]*flowX[k]+flowZ[k]*flowZ[k]<=6.25)continue;
   limit(flowX[k],flowZ[k],blocked[k],base);flowX[k]=base.x;flowZ[k]=base.z;
  }
 }
}
