import {riverBounds,riverWidth,riverZ} from './expedition.mjs';
import {shore,clamp,smooth} from './terrain.mjs';
export const WAKE_LIMITS=Object.freeze({speed:22.352,crest:1.10,trough:.45,velocity:5.5});
// Bounded shallow-wave height field in absolute world coordinates. A moving window
// keeps old ripples in place; floating-origin rebases never alter this field.
export class WakeField{
 constructor({size=129,spacing=.5}={}){
  this.size=size;this.spacing=spacing;this.count=size*size;
  for(const key of ['height','velocity','mask','flowX','flowZ','blocked','turbulence','sediment','bubbles','scratch'])this[key]=new Float32Array(this.count);
  this.data=new Float32Array(this.count*4);
  this.transport=new Uint8Array(this.count*4);this.columns=new Float32Array(size*2);
  this.x=Infinity;this.z=Infinity;this.flow=null;this.clear();
 }
 shift(a,dx,dz){
  const n=this.size,temp=this.scratch;
  temp.fill(0);
  if(Math.abs(dx)<n&&Math.abs(dz)<n){
   const lo=Math.max(0,-dx),hi=n-Math.max(0,dx);
   for(let j=Math.max(0,-dz);j<n-Math.max(0,dz);j++){
    const row=(j+dz)*n+dx;
    temp.set(a.subarray(row+lo,row+hi),j*n+lo);
   }
  }
  a.set(temp);
 }
 move(x,z){
  const half=(this.size-1)*this.spacing/2,nx=Math.floor(x/8)*8-half,nz=Math.floor(z/8)*8-half;
  if(nx===this.x&&nz===this.z)return false;
  const dx=Math.round((nx-this.x)/this.spacing),dz=Math.round((nz-this.z)/this.spacing),n=this.size;
  if(this.life>0){
   for(const a of [this.height,this.velocity,this.sediment,this.bubbles])this.shift(a,dx,dz);
  }
  this.x=nx;this.z=nz;
  // Precompute the river centreline and width once per column instead of
  // running the full terrain profile thousands of times on a boundary.
  const rivers=nz+2*half>=-358&&nz<=-322;
  for(let i=0;i<n;i++){
   const X=nx+i*this.spacing;
   this.columns[i]=riverZ(X);
   this.columns[i+n]=rivers&&X>=riverBounds.minX&&X<riverBounds.maxX?riverWidth(X):0;
  }
  for(let j=0;j<n;j++){
   const Z=nz+j*this.spacing,coast=shore(Z);
   for(let i=0;i<n;i++){
    const edge=Math.min(i,j,n-1-i,n-1-j),d=nx+i*this.spacing-coast;
    const wet=rivers?smooth(0,.8,this.columns[i+n]-Math.abs(Z-this.columns[i])):0;
    this.mask[j*n+i]=smooth(0,7,edge)*Math.max(1-smooth(5,10,d),wet);
   }
  }
  this.flowTime=-Infinity;this.dirty=true;return true;
 }
 currents(flow,t){
  if(!flow)return;
  const period=flow.revision===this.revision ? .18 : .07;
  if(this.flow===flow&&t>=this.flowTime&&t-this.flowTime<period)return;
  this.flow=flow;this.flowTime=t;this.revision=flow.revision;
  flow.raster(this.x,this.z,this.size,this.spacing,this.flowX,this.flowZ,this.blocked,this.turbulence,t);
  // A scenery cell may contain hundreds of stones on a far bank. Only
  // wake the fine GPU pass if eddies reach its 24 m patch. Include the
  // offset between the 8 m coarse grid and the 3 m fine grid snaps.
  const hasRocks=!!flow.obstacles?.length;
  this.nearEddies=false;
  if(hasRocks){
   const n=this.size,c=(n-1)/2,lo=Math.max(0,c-Math.ceil(15/this.spacing)),hi=Math.min(n-1,c+Math.ceil(20/this.spacing));
   for(let j=lo;j<=hi&&!this.nearEddies;j++)for(let k=j*n+lo;k<=j*n+hi;k++){
    if(this.turbulence[k]>.001){this.nearEddies=true;break;}
   }
  }
  if(hasRocks||this.hadRocks||this.life>0)this.dirty=true;
  this.hadRocks=hasRocks;
 }
 // Couple the bow to the immersed leading edge rather than to the
 // wheels. A slant entry loads one shoulder before the other. The two
 // pressure ridges meet at the grille, then fan away along the flanks.
 bow(probe,side,heading,reverse=false){
  if(!probe?.active||!Number.isFinite(this.x)||probe.depth<=0)return false;
  const sign=reverse?-1:1,sn=Math.sin(heading),cs=Math.cos(heading);
  const vx=probe.vx,vz=probe.vz,into=clamp(-(vx*sn+vz*cs)*sign,0,WAKE_LIMITS.speed);
  const cross=clamp(vx*cs-vz*sn,-8,8),plunge=clamp(-probe.vy,0,4);
  if(into+.38*plunge<.22)return false;
  const wet=smooth(0,.28,probe.depth),pace=smooth(.2,13,into),amplitude=wet*clamp(.055*into+.045*plunge,0,.76);
  const n=this.size,s=this.spacing,gx=(probe.x-this.x)/s,gz=(probe.z-this.z)/s,r=Math.ceil(3.4/s);
  let touched=false;
  for(let j=Math.max(1,Math.floor(gz)-r);j<=Math.min(n-2,Math.ceil(gz)+r);j++)for(let i=Math.max(1,Math.floor(gx)-r);i<=Math.min(n-2,Math.ceil(gx)+r);i++){
   const k=j*n+i,mask=this.mask[k]*(1-this.blocked[k]);if(mask<=0)continue;
   const dx=(i-gx)*s,dz=(j-gz)*s;
   const u=-(dx*sn+dz*cs)*sign,lateral=(dx*cs-dz*sn-cross*.054)*side;
   const along=u-.60-.52*pace+Math.max(0,lateral+.25)*(.7+.42*pace);
   const shoulder=Math.exp(-(along*along/(.23+.35*pace)+lateral*lateral/(.96+1.55*pace)));
   const voidBehind=Math.exp(-((u+.25)**2/.47+lateral*lateral/.70));
   const rise=amplitude*mask*(shoulder-.58*voidBehind);
   if(Math.abs(rise)<.0001)continue;
   const delta=rise>0?Math.max(0,rise-this.height[k]):Math.min(0,rise-this.height[k]);
   this.height[k]+=delta*.76;
   this.velocity[k]=clamp(this.velocity[k]+delta*3,-WAKE_LIMITS.velocity,WAKE_LIMITS.velocity);
   this.bubbles[k]=Math.max(this.bubbles[k],clamp(shoulder*amplitude*1.9,0,1));touched=true;
  }
  if(touched){this.life=14;this.dirty=true;}
  return touched;
 }
 // The contact patch lifts bed material. Tread slip launches an opposing
 // pair of jets even if the chassis is stationary. Deep free-spinning
 // wheels aerate the surface but cannot excavate sediment from the bed.
 churn(mark,heading,speed,time,soil){
  const spin=clamp(mark.churn||0,0,25),pace=clamp(Math.abs(speed),0,22);
  if(!Number.isFinite(this.x)||spin+pace<.32||!(mark.depth>.025))return;
  const n=this.size,s=this.spacing,gx=(mark.x-this.x)/s,gz=(mark.z-this.z)/s;
  const wheel=mark.wheel||0,phase=time*19+wheel*2.43;
  const sn=Math.sin(heading),cs=Math.cos(heading),dir=Math.sign(mark.treadSpeed||speed)||1;
  const wet=smooth(.025,.17,mark.depth),power=wet*clamp(spin*.088+pace*.033,.02,1);
  const erosion=soil*(1-smooth(.48,1.27,mark.depth))*power;
  const r=Math.ceil(2.2/s);
  for(let j=Math.max(1,Math.floor(gz)-r);j<=Math.min(n-2,Math.ceil(gz)+r);j++)for(let i=Math.max(1,Math.floor(gx)-r);i<=Math.min(n-2,Math.ceil(gx)+r);i++){
   const k=j*n+i,mask=this.mask[k]*(1-this.blocked[k]);if(!mask)continue;
   const dx=(i-gx)*s,dz=(j-gz)*s;
   const u=(dx*sn+dz*cs)*dir,v=dx*cs-dz*sn-.11*Math.sin(phase);
   const jet=Math.exp(-((u-.38)**2/.72+v*v/.24))*mask;
   const edge=Math.exp(-((u-1.02)**2/.21+v*v/.6))*mask;
   this.sediment[k]+=erosion*jet*(1-this.sediment[k])*.66;
   this.bubbles[k]=Math.max(this.bubbles[k],power*(jet+.24*edge)*.92);
   if(spin>.4){
    const pulse=wet*clamp(spin/12,0,1)*(.74+.26*Math.sin(phase*1.67));
    this.velocity[k]=clamp(this.velocity[k]+(edge-jet)*pulse*.55,-3.8,3.8);
   }
  }
  this.life=14;this.dirty=true;
 }
 stamp(x,z,speed,slip=0,heading=0){
  const pace=Math.min(Math.abs(speed),WAKE_LIMITS.speed),spin=clamp(slip,0,6);
  if(!Number.isFinite(this.x)||pace+spin<.35)return false;
  const n=this.size,s=this.spacing,gx=(x-this.x)/s,gz=(z-this.z)/s;if(gx<3||gz<3||gx>n-4||gz>n-4)return false;
  const rush=smooth(4,WAKE_LIMITS.speed,pace),force=clamp(pace*.20+spin*.035,.08,1.15)+4.3*rush;
  const crest=.035+pace*.035+.90*rush,radius=Math.ceil((1.8+1.2*rush)/s),direction=Math.sign(speed)||1,fx=-Math.sin(heading)*direction,fz=-Math.cos(heading)*direction;
  let touched=false;
  for(let j=Math.max(1,Math.floor(gz)-radius);j<=Math.min(n-2,Math.ceil(gz)+radius);j++)for(let i=Math.max(1,Math.floor(gx)-radius);i<=Math.min(n-2,Math.ceil(gx)+radius);i++){
   const k=j*n+i,mask=this.mask[k]*(1-this.blocked[k]);if(mask<=0)continue;
   const dx=(i-gx)*s,dz=(j-gz)*s,along=dx*fx+dz*fz,side=dx*fz-dz*fx;
   // Speed adds a wider, swept bow and raised shoulders; reverse pushes it
   // toward the rear bumper. Crawling keeps the compact tyre-scale ripple.
   const bow=Math.exp(-((along-.70-.50*rush+Math.abs(side)*.55*rush)**2/(.34+.65*rush)+side*side/(.68+1.8*rush)));
   const trough=Math.exp(-((along+.28)**2/(.38+.70*rush)+side*side/(.40+.65*rush)));
   const shape=bow*.90-trough*.95,target=crest*shape*mask;
   // Approach a bounded displacement/momentum target. Repeated contacts in
   // one frame cannot stack unbounded energy into a stationary cell.
   this.velocity[k]=clamp(this.velocity[k]+(force*shape*mask-this.velocity[k])*.55,-WAKE_LIMITS.velocity,WAKE_LIMITS.velocity);
   const change=(target-this.height[k])*.65;
   this.height[k]=clamp(this.height[k]+(shape>0?Math.max(0,change):Math.min(0,change)),-WAKE_LIMITS.trough,WAKE_LIMITS.crest);
   touched=true;
  }
  if(touched){this.life=14;this.impulses++;this.dirty=true}return touched;
 }
 advect(a,decay,spread){
  const n=this.size,out=this.scratch,scale=1/(30*this.spacing),solid=this.blocked;
  // First-order upwind transport with a bounded diffusion term. Impermeable
  // faces reflect pressure and prevent mud leaking through boulders.
  for(let j=1;j<n-1;j++)for(let i=1;i<n-1;i++){
   const k=j*n+i,c=a[k],fluid=this.mask[k]*(1-solid[k]);
   if(!fluid){out[k]=0;continue;}
   const x=this.flowX[k]*scale,z=this.flowZ[k]*scale,ix=x>0?k-1:k+1,iz=z>0?k-n:k+n;
   const drift=(a[ix]-c)*Math.min(.35,Math.abs(x))*(1-solid[ix])+(a[iz]-c)*Math.min(.35,Math.abs(z))*(1-solid[iz]);
   const diffuse=(a[k-1]+a[k+1]+a[k-n]+a[k+n]-4*c)*spread;
   out[k]=(c+drift+diffuse)*decay*fluid;
  }
  for(let j=1;j<n-1;j++)for(let i=1;i<n-1;i++)a[j*n+i]=out[j*n+i];
 }
 step(dt){
  if(!Number.isFinite(this.x)||this.life<=0)return;
  const sec=clamp(dt,0,.08);
  this.life=Math.max(0,this.life-sec);
  if(!this.life){this.rest();return;}
  this.clock+=sec;const n=this.size,s2=this.spacing**2,h=this.height,v=this.velocity,step=1/60,b=this.blocked;
  while(this.clock>=step){
   this.clock-=step;this.tick++;
   for(let j=1;j<n-1;j++)for(let i=1;i<n-1;i++){
    const k=j*n+i,m=this.mask[k]*(1-b[k]);if(!m){h[k]=v[k]=0;continue;}
    const c=h[k],lap=((h[k-1]-c)*(1-b[k-1])+(h[k+1]-c)*(1-b[k+1])+(h[k-n]-c)*(1-b[k-n])+(h[k+n]-c)*(1-b[k+n]))/s2;
    v[k]=clamp((v[k]+lap*3.24*step)*(.985112-(1-m)*.146),-WAKE_LIMITS.velocity,WAKE_LIMITS.velocity);
   }
   for(let k=0;k<this.count;k++)h[k]=clamp((h[k]+v[k]*step)*.99634,-WAKE_LIMITS.trough,WAKE_LIMITS.crest);
   if(this.tick%2===0){
    if(this.flow){this.advect(h,1,0);this.advect(v,1,0);}
    this.advect(this.sediment,.991,.018);this.advect(this.bubbles,.943,.026);
   }
   this.dirty=true;
  }
 }
 pack(){
  const n=this.size,s=this.spacing,h=this.height,d=this.data,flow=this.transport;this.peak=0;
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
   const k=j*n+i,dx=i>0&&i<n-1?(h[k+1]-h[k-1])/(2*s):0,dz=j>0&&j<n-1?(h[k+n]-h[k-n])/(2*s):0;
   d[k*4]=h[k];d[k*4+1]=dx;d[k*4+2]=dz;
   d[k*4+3]=clamp(Math.sqrt(dx*dx+dz*dz)*1.7+Math.abs(this.velocity[k])*.18+Math.max(0,h[k])*.35+this.bubbles[k]+this.turbulence[k]*.52,0,.95);
   flow[k*4]=clamp(128+this.flowX[k]*28,0,255);flow[k*4+1]=clamp(128+this.flowZ[k]*28,0,255);
   flow[k*4+2]=clamp(this.sediment[k]*255,0,255);flow[k*4+3]=clamp(this.blocked[k]*255,0,255);
   this.peak=Math.max(this.peak,Math.abs(h[k]));
  }
  this.dirty=false;return d;
 }
 sample(x,z){const a=(x-this.x)/this.spacing,b=(z-this.z)/this.spacing,i=Math.floor(a),j=Math.floor(b),n=this.size;if(i<0||j<0||i>=n-1||j>=n-1)return 0;const u=a-i,v=b-j,k=j*n+i,h=this.height;return (h[k]*(1-u)+h[k+1]*u)*(1-v)+(h[k+n]*(1-u)+h[k+n+1]*u)*v}
 rest(){
  for(const a of [this.height,this.velocity,this.bubbles,this.sediment])a.fill(0);
  this.tick=this.clock=this.life=this.peak=0;this.dirty=true;
 }
 clear(){
  this.rest();this.impulses=0;this.flowTime=-Infinity;this.hadRocks=this.nearEddies=false;
  for(const a of [this.data,this.flowX,this.flowZ,this.blocked,this.turbulence,this.transport])a.fill(0);
 }
}
