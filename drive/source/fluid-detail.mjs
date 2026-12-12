// Judge Dean LLC — short waves, foam and suspended silt near the vehicle.
import {StorageTexture,HalfFloatType,Vector2} from 'three/webgpu';
import {Fn,uniform,texture,textureStore,vec2,vec4,ivec2,float,instanceIndex,smoothstep,sin,mix} from 'three/tsl';

// Two half-float grids alternate. Every pair ends in the same texture, so
// neither the water materials nor the renderer need new bindings mid-drive.
// The coarse, collision-coupled wave remains authoritative on every device.
export class FluidDetail{
 constructor(renderer,ocean,mobile){
  const n=this.size=mobile?128:256;
  this.renderer=renderer;
  this.span=24;this.pitch=this.span/n;
  this.period=1/(mobile?30:60);
  this.origin=uniform(new Vector2());this.shift=uniform(new Vector2());
  this.history=uniform(0);this.clock=uniform(0);this.amount=uniform(0);
  const make=()=>{
   const rt=new StorageTexture(n,n);
   rt.type=HalfFloatType;rt.generateMipmaps=rt.mipmapsAutoUpdate=false;
   return rt;
  };
  const a=this.map=make(),b=this.back=make();
  const dt=this.period*.5,inv=1/this.pitch;
  const kernel=(from,to,first)=>Fn(()=>{
   const ij=ivec2(instanceIndex.mod(n),instanceIndex.div(n));
   const uv=vec2(ij).add(.5).div(n),world=uv.mul(this.span).add(this.origin);
   const grid=world.sub(ocean.wakeOrigin).div(ocean.wakeSpan).mul((ocean.wake.size-1)/ocean.wake.size).add(.5/ocean.wake.size);
   const transport=texture(ocean.transportTexture,grid).level(0);
   const force=texture(ocean.wakeTexture,grid).level(0);
   const open=float(1).sub(transport.a);
   const foam=force.a;
   // Backtrace downstream, with a divergent component on breaking crests.
   const u=transport.rg.mul(255).sub(128).div(28).sub(force.gb.clamp(-1,1).mul(.54));
   const fromUV=(first?uv.add(this.shift):uv).sub(u.mul(dt/this.span));
   const edge=smoothstep(.002,.075,float(.5).sub(uv.x.sub(.5).abs().max(uv.y.sub(.5).abs())));
   const bounds=float(.5).sub(fromUV.x.sub(.5).abs().max(fromUV.y.sub(.5).abs()));
   const valid=smoothstep(0,.035,bounds).mul(first?this.history:1);
   const read=(dx,dz)=>texture(from,fromUV.add(vec2(dx/n,dz/n))).level(0);
   const old=read(0,0).mul(valid);
   const neighbours=read(1,0).add(read(-1,0)).add(read(0,1)).add(read(0,-1)).mul(valid);
   const lap=neighbours.r.sub(old.r.mul(4)).mul(inv*inv);
   // The Courant number stays below .23 on both grids. Move momentum
   // first, then height, so short ripples can propagate beyond foam.
   const phase=world.x.mul(9.71).add(world.y.mul(6.38)).add(this.clock.mul(11.6));
   const roll=sin(phase.add(sin(world.y.mul(11.4).sub(this.clock.mul(6))).mul(2.6)))
    .add(sin(world.x.mul(17.3).sub(world.y.mul(12.1)).sub(this.clock.mul(16.2))).mul(.53));
   const injection=roll.mul(foam).mul(6.2).add(force.r.mul(1.4));
   const damping=open.mul(edge);
   const velocity=old.g.add(lap.mul(4.84).add(injection).mul(dt)).mul(Math.exp(-dt*2.35)).clamp(-1.55,1.55).mul(damping);
   const rise=old.r.add(velocity.mul(dt)).mul(Math.exp(-dt*.78)).clamp(-.062,.062).mul(damping);
   const mud=mix(old.b,neighbours.b.mul(.25),.032).mul(Math.exp(-dt*.43))
    .max(transport.b.mul(roll.mul(.12).add(.95))).mul(damping).clamp(0,1);
   const air=old.a.mul(Math.exp(-dt*2.6)).max(foam.mul(roll.mul(.28).add(.56)))
    .add(velocity.abs().mul(dt*.21)).mul(damping).clamp(0,1);
   textureStore(to,ij,vec4(rise,velocity,mud,air)).toWriteOnly();
  })().compute(n*n).setName(first?'Water.Advect':'Water.Resolve');
  this.pair=[kernel(a,b,true),kernel(b,a,false)];
  this.reset();
  // Link before the driver reaches the surf. No GPU readback in gameplay.
  renderer.compute(this.pair);
 }
 reset(){this.history.value=this.amount.value=0;this.next=-Infinity;this.last=-Infinity;}
 tick(x,z,time,active,low=false){
  if(!active){this.reset();return;}
  if(time<this.last)this.reset();
  if(time+1e-6<this.next)return;
  const nx=Math.floor(x/3)*3-this.span/2,nz=Math.floor(z/3)*3-this.span/2;
  const o=this.origin.value;
  this.shift.value.set((nx-o.x)/this.span,(nz-o.y)/this.span);
  o.set(nx,nz);this.clock.value=time;
  this.renderer.compute(this.pair);
  this.history.value=this.amount.value=1;this.last=time;
  this.next=time+this.period*(low?1.5:1)-.002;
 }
 coordinates(p){return p.sub(this.origin).div(this.span);}
 fade(uv){return smoothstep(0,.12,float(.5).sub(uv.x.sub(.5).abs().max(uv.y.sub(.5).abs()))).mul(this.amount);}
 sample(p,background){
  const uv=this.coordinates(p),r=texture(this.map,uv).level(0);
  return mix(background,vec4(r.r,r.b,r.a,0),this.fade(uv));
 }
 slopes(p){
  const uv=this.coordinates(p);
  const h=(x,y)=>texture(this.map,uv.add(vec2(x/this.size,y/this.size))).level(0).r;
  return vec2(h(1,0).sub(h(-1,0)),h(0,1).sub(h(0,-1))).mul(this.fade(uv).div(2*this.pitch));
 }
 dispose(){for(const pass of this.pair)pass.dispose();this.map.dispose();this.back.dispose();}
}
