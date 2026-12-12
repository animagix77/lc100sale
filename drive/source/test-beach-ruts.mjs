// Judge Dean LLC — pre-existing coastal tracks remain physical and deterministic.
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import {SandField,beachRuts,baseHeight,shore} from './terrain.mjs';
import {riverZ} from './expedition.mjs';
import {DrivePhysics,RAPIER} from './physics.mjs';
import {TerrainView} from './terrain-view.mjs';
let deepest=0,highest=0,maxGrade=0;
for(let z=-500;z<600;z+=3)for(let d=0;d<=50;d+=.25){
 const x=shore(z)+d,h=beachRuts(x,z);assert(Number.isFinite(h));deepest=Math.min(deepest,h);highest=Math.max(highest,h);
 maxGrade=Math.max(maxGrade,Math.abs(beachRuts(x+.025,z)-beachRuts(x-.025,z))/.05);
 if(d<=10||d>=40)assert.equal(h,0,'Wash zone and inland terrain remain free of old beach tracks');
}
assert(deepest<-.16&&deepest>-.26,'Pronounced but bounded worn channels');assert(highest>.035&&highest<.10,'Displaced sand makes low shoulders');assert(maxGrade<.8,'Soft sloping walls, not vertical slots');
for(let x=-40;x<10;x++)assert.equal(beachRuts(x,riverZ(x)),0,'Do not add tracks to the river mouth');
const z=128,profile=[];for(let x=shore(z)+12;x<shore(z)+38;x+=.125)profile.push({x,h:beachRuts(x,z)});
const troughs=profile.filter((p,i)=>i>0&&i<profile.length-1&&p.h<-.05&&p.h<profile[i-1].h&&p.h<profile[i+1].h);
assert(troughs.length>=6,'Several paired traffic lines, rather than a single rut');
const f=new SandField(),p=await DrivePhysics.create(f),view=new TerrainView(new THREE.Scene(),p,f),x=Math.round(troughs[0].x*2)/2;
assert.equal(f.ruts.size,0,'Old ruts do not prefill the mutable deformation map');view.update(x,z);p.world.step();
const tx=Math.floor(x/32),tz=Math.floor(z/32),tile=view.tiles.get(`${tx},${tz}`),k=Math.round((z-tz*32)*2)*65+Math.round((x-tx*32)*2),g=tile.mesh.geometry;
const sample=()=>{const y=f.height(x,z),hit=p.world.castRay(new RAPIER.Ray({x,y:y+2,z},{x:0,y:-1,z:0}),4,true);assert(hit&&Math.abs(hit.timeOfImpact-2)<.02,'Collision surface includes pre-existing ruts');return y;};
assert(Math.abs(g.attributes.position.getY(k)-baseHeight(x,z))<1e-5);assert(g.attributes.deformation.getX(k)<-.05,'Worn trough has compressed/darker surface shading');const original=sample();
for(let i=0;i<12;i++)f.stamp(x,z,1,.17,.1,0);view.refresh();p.world.step();assert(sample()<original-.04,'Fresh tyre contact can deepen an old channel');
assert(Math.abs(g.attributes.deformation.getX(k)-(beachRuts(x,z)+f.gridOffset(Math.round(x*2),z*2)))<1e-6,'Refreshing fresh tracks retains old compaction shading');
view.update(x,400);view.update(x,z);p.world.step();assert(Math.abs(sample()-f.height(x,z))<1e-5,'Physical ruts survive tile recycling');
assert.equal(new SandField().height(x,z),original,'Reload restores the same pre-existing beach');
// Fine tread joins consecutive samples across the negative-to-positive tile
// seam. No strokes on landing or across a gap, even on a recycled GPU layer.
const tyres=view.tyres;
const vehicle={wheelIsInContact:i=>i===0};
const pose=(x,origin=0)=>tyres.update({x:x-origin,y:.8,z:0},{x:0,z:-1},{vehicle,origin:{x:origin,z:0},wheelPoint:()=>({x:1-origin,y:0,z:0})});
const mark=(z,wheel=0)=>tyres.stamp({wheel,x:-.04,z,load:1,slip:0,dir:1},0);
pose(0);mark(.14);mark(-.18);
assert.equal(tyres.map.layerUpdates.size,4,'Only the touched pages around the origin are dirty');
const {scale,size}=tyres;
function ink(z){
 const px=Math.floor(z*scale),page=tyres.pages.find(p=>p?.x===-1&&p.z===Math.floor(px/size));
 return page?.data[((px%size+size)%size)*size+size-2]||0;
}
for(let i=-5;i<=4;i++)assert(ink(i/scale)>0,'No gaps between tread samples');
mark(-1.35);assert.equal(ink(-.74),0,'No line across unsupported ground');
const originalInk=ink(.08);tyres.map.clearLayerUpdates();
pose(0,512);assert.equal(tyres.contacts[0].value.x,-511,'Wheel shadow shifts with the chassis on rebase');assert.equal(ink(.08),originalInk);assert.equal(tyres.map.layerUpdates.size,0,'Origin rebases leave absolute tread in place');
pose(0);mark(.12,1);pose(0);
const beforeSpin=Array.from({length:7},(_,i)=>ink((i-3)/scale));
for(let i=-1;i<=1;i++)tyres.stamp({wheel:2,x:-.04,z:i*.07,load:1,slip:5,dir:1},0);
const afterSpin=Array.from({length:7},(_,i)=>ink((i-3)/scale));
assert(Math.max(...afterSpin)-Math.min(...afterSpin)<Math.max(...beforeSpin)-Math.min(...beforeSpin),'Wheelspin scuffs previously sharp lugs');
assert.equal(tyres.previous[1],null,'Airborne wheels release contact');
assert.equal(tyres.contacts[0].value.x,1);
// Carry water out of a ford on the submerged tyre alone. The coarse,
// two-channel field must join up across the 0/64 m texture wrap.
tyres.release();tyres.soak(0,.3);mark(.11);mark(-.06);
const residue=(x,z,channel=0)=>tyres.film.image.data[2*((Math.floor(z*4)&255)*256+(Math.floor(x*4)&255))+channel];
const wet=residue(-.04,.11);
assert(wet>220&&residue(.04,-.06)>220,'Both sides of the seam receive a wet footprint');
assert.equal(tyres.water[1],0);
for(let n=1;n<=26;n++)mark(-.06-.17*n);
assert(residue(-.04,-4.25)>25&&residue(-.04,-4.25)<wet*.5,'Water sheds with distance');
const mudMark=(x,mud)=>tyres.stamp({wheel:1,x,z:.12,load:1,slip:0,dir:1},0,{mud,puddle:1});
mudMark(2,1);for(let n=1;n<=12;n++)mudMark(2+.17*n,0);
assert(residue(4,.12,1)>155&&residue(4,.12,1)<residue(2,.12,1),'Clay carries onto clean ground');
assert.equal(residue(4,.12),0,'A dry depression cannot load a tyre with water');
const beforeDry=ink(.08);
pose(0,-512);assert.equal(residue(-.04,.11),wet);
tyres.dry(tyres.lastDry+10,0);
assert(residue(-.04,.11)<wet*.4&&residue(2,.12,1)>200,'Water evaporates faster than mud');
assert.equal(ink(.08),beforeDry,'Drying preserves the tread pattern');
tyres.soak(1,.32);assert.equal(tyres.clay[1],0,'The next crossing rinses the tread');
tyres.release();assert(!tyres.water.some(Boolean)&&!tyres.clay.some(Boolean),'Recovery clears pickup');
pose(64);assert(!tyres.map.image.data.some(v=>v),'A long teleport never repeats the previous tracks');
assert(!tyres.film.image.data.some(Boolean),'Eviction clears both residue channels');
console.log({deepest,highest,maxGrade,channels:troughs.length});view.dispose();p.dispose();
console.log('Pre-existing beach ruts: coastal bounds, paired grooves/berms, physical contacts, fresh deformation and recycling passed.');
