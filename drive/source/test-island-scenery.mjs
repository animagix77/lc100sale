// Judge Dean LLC — coastline placement, exact collision, wind and bounded GPU work.
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import {IslandScenery,islandBargeGeometry,islandPalmCrownGeometry} from './island-scenery.mjs';
import {SCENIC_STOPS} from './expedition-details.mjs';
import {baseHeight} from './terrain.mjs';
import {inRoadsideClearing} from './roadside-spots.mjs';
import {ISLANDS,COASTAL_CAMP,BARGE_SITE,islandProfile,coastalRouteDistance} from './coastal-islands.mjs';

const scene=new THREE.Scene(),scenery=new IslandScenery(scene,{mobile:true}),matrix=new THREE.Matrix4(),vertex=new THREE.Vector3();
assert(scenery.stats.palms>=90&&scenery.stats.palms<=108,'All three islands retain substantial palm groves within the mobile budget');
assert(scenery.stats.shrubs>=250&&scenery.stats.grass>=600,'Shoreline understory mixes broadleaf shrubs and dune sedges');
for(const island of ISLANDS)assert(scenery.placements.filter(p=>p.kind==='palm'&&Math.hypot(p.x-island.x,p.z-island.z)<65).length>=18,`${island.name} has its own planted grove`);
const shorelineRocks=scenery.placements.filter(p=>p.kind==='rock'),wrack=scenery.placements.filter(p=>p.kind==='wrack');
assert.equal(wrack.length,150,'A fixed mobile budget fills the broken tide-line accents');
for(const island of ISLANDS)assert(wrack.filter(p=>Math.hypot(p.x-island.x,p.z-island.z)<75).length>=20,`${island.name} has washed-up shoreline detail`);
assert(shorelineRocks.filter(p=>p.sx<1).length>20,'Small satellite stones break up the larger reef shoulders');
assert(shorelineRocks.filter(p=>p.sx>2.2).length>10,'Larger buried shoulders give the beach a distinct silhouette');
assert(shorelineRocks.filter(p=>p.y<.4).length>10,'Dark partly submerged rocks connect the shore to the shallow water');
for(const p of wrack){assert(baseHeight(p.x,p.z)>=.18&&baseHeight(p.x,p.z)<=.82,'Wrack belongs to the tide line, not inland dunes');assert(coastalRouteDistance(p.x,p.z)>6.1,'Washed-up sticks do not obstruct old tyre trails');}
for(const p of scenery.placements)assert(!inRoadsideClearing(p.x,p.z),'Scenery leaves the stranded vehicles and their occupants clear');
assert.equal(scenery.obstacleMeshes.length,4);assert.equal(scenery.stats.wrecks,1);
for(const stop of SCENIC_STOPS.filter(p=>p.coast)){
 for(const plant of scenery.placements)assert(Math.hypot(plant.x-stop.x,plant.z-stop.z)>5,'Photos have a clear pullout');
}
const trunks=scenery.placements.filter(p=>p.kind==='palm');
assert(Math.max(...trunks.map(p=>p.sy))-Math.min(...trunks.map(p=>p.sy))>.50,'Mature and young palm crowns have genuinely varied heights');
assert(Math.max(...trunks.map(p=>p.crownSpread))-Math.min(...trunks.map(p=>p.crownSpread))>.30,'Crown fullness varies independently from trunk height');
assert(trunks.some(t=>t.sy<.65)&&trunks.some(t=>t.sy>1.4),'Juveniles and high mature growth share the same instanced geometry');
let leaning=0;
for(const p of trunks){
 scenery.trunks.getMatrixAt(p.index,matrix);const attachment=new THREE.Vector3(.85,7.18,.19).applyMatrix4(matrix);
 scenery.crowns.getMatrixAt(p.index,matrix);vertex.set(.85,7.18,.19).applyMatrix4(matrix);
 if(Math.hypot(attachment.x-p.x,attachment.z-p.z)>1.5)leaning++;
 assert(vertex.distanceTo(attachment)<.00005,'A wider crown stays attached to its curved trunk');
}
assert(leaning>5,'Sea wind bends a subset of mature palms');
scenery.group.updateMatrixWorld(true);
const rootRay=new THREE.Raycaster(),down=new THREE.Vector3(0,-1,0);
for(const p of scenery.placements){
 if(!['palm','grass','shrub'].includes(p.kind))continue;
 rootRay.set(new THREE.Vector3(p.x,p.y+15,p.z),down);rootRay.far=30;
 assert.equal(rootRay.intersectObject(scenery.rocks).length,0,`${p.kind} roots must not emerge through the exact visible boulder mesh`);
 if(p.kind==='palm')assert.equal(rootRay.intersectObject(scenery.logs).length,0,'Driftwood cannot bisect a palm root');
}

let triangles=0,solidVertices=0,minimumRouteClearance=Infinity;
for(const mesh of scenery.meshes){
 const g=mesh.geometry;triangles+=(g.index?.count??g.attributes.position.count)/3*mesh.count;
 for(const a of Object.values(g.attributes))assert([...a.array].every(Number.isFinite),`${mesh.name} has no invalid shader attribute`);
 assert(g.boundingSphere.radius>0&&Number.isFinite(g.boundingSphere.radius));
 assert(mesh.userData.worldCoordinates,'All immutable instance transforms use the obstacle streamer’s world coordinate contract');
 assert(mesh.userData.detailKey.includes('coastal-islands-v1'),'A fixed scenery identity preserves streamed collider handles');
 if(!scenery.obstacleMeshes.includes(mesh))continue;
 for(let i=0;i<mesh.count;i++){
  mesh.getMatrixAt(i,matrix);
  for(let j=0;j<g.attributes.position.count;j++){
   vertex.fromBufferAttribute(g.attributes.position,j).applyMatrix4(matrix);solidVertices++;
   const distance=coastalRouteDistance(vertex.x,vertex.z);minimumRouteClearance=Math.min(minimumRouteClearance,distance);
   assert(distance>6.7,`${mesh.name} cannot project into the clear driving lane (${distance})`);
   assert(!inRoadsideClearing(vertex.x,vertex.z),'Exact solid geometry leaves roadside vehicles clear');
   assert(Math.hypot(vertex.x-COASTAL_CAMP.x,vertex.z-COASTAL_CAMP.z)>COASTAL_CAMP.radius+6,'Tent selection and truck arrival retain an open dry clearing');
  }
 }
}
assert(triangles<365000,`Mobile island geometry remains bounded (${triangles} triangles)`);
assert(scenery.meshes.length<=9,'Shared instancing keeps the whole archipelago to nine draw groups, including tide-line detail');
for(const p of scenery.placements){
 if(p.kind==='wreck')continue;
 const ground=baseHeight(p.x,p.z);
 assert(p.y<=ground+.001,'Scenery roots do not float above their actual collision terrain');
 if(p.kind==='palm'){assert(Math.abs(p.y-ground+.08)<.00001);assert(islandProfile(p.x,p.z).rock<=.32,'Palm roots belong to soil, not exposed headland stone');}
 if(p.kind==='grass'||p.kind==='shrub'){
  const profile=islandProfile(p.x,p.z);
  assert(Math.abs(p.y-ground+.035)<.00001);assert(ground>.72);assert(profile.rock<=.28);
  assert(!(profile.looseCut>.12),'The Palm Cay shortcut stays clear of rooted vegetation');
 }
}

// Wind changes a uniform only: no instance buffers, cells or geometry regenerate
// while navigating, and a floating-origin shift preserves every world position.
const buffers=scenery.meshes.map(mesh=>({mesh,array:mesh.instanceMatrix.array.slice(),version:mesh.instanceMatrix.version})),first=scenery.placements.find(p=>p.kind==='palm');
scenery.update({x:-145,z:-220},{x:0,z:0},5,{wind:.8});assert(scenery.group.visible);
first.mesh.getMatrixAt(first.index,matrix);vertex.setFromMatrixPosition(matrix).applyMatrix4(first.mesh.matrixWorld);const before=vertex.clone();
scenery.update({x:-400,z:-250},{x:-512,z:256},20,{wind:.2});first.mesh.getMatrixAt(first.index,matrix);vertex.setFromMatrixPosition(matrix).applyMatrix4(first.mesh.matrixWorld);vertex.x-=512;vertex.z+=256;
assert(vertex.distanceTo(before)<.0001,'A rebase moves rendering without shifting the planted world');
for(const {mesh,array,version} of buffers){assert.equal(mesh.instanceMatrix.version,version,'Driving does not upload scenery instance transforms');assert.deepEqual(mesh.instanceMatrix.array,array);}
assert.equal(scenery.clock.value,20);scenery.update({x:500,z:-500},{x:0,z:0},21);assert(!scenery.group.visible,'Remote mainland driving does not draw island geometry');

scenery.update({x:-145,z:-220},{x:0,z:0},5,{wind:3});
const lightBreeze=scenery.wind.value;
scenery.update({x:-145,z:-220},{x:0,z:0},5,{wind:24});
assert(scenery.wind.value>lightBreeze,'Moderate island weather has stronger frond movement than a light breeze');
scenery.reduced=true;
scenery.update({x:-145,z:-220},{x:0,z:0},20,{wind:60});
assert.equal(scenery.wind.value,0,'Reduced motion disables displacement including the vertical flex component');
const mobileCrown=islandPalmCrownGeometry({mobile:true});
assert(mobileCrown.attributes.islandFlex.count===mobileCrown.attributes.position.count);
assert(mobileCrown.attributes.position.count/3<1400,'Individually folded palm leaflets remain economical on phones');
assert(mobileCrown.boundingBox.max.y-mobileCrown.boundingBox.min.y>2.8,'Fronds arch above and droop below their crown, rather than forming a flat fan');
assert([...mobileCrown.attributes.islandFlex.array].some(v=>v>.4),'Leaflet tips have flexible wind response');
const {position:crownPositions,islandFlex:crownFlex}=mobileCrown.attributes;
let highPinnae=0,lowPinnae=0;
for(let i=0;i<crownPositions.count;i++){
 vertex.fromBufferAttribute(crownPositions,i);
 if(crownFlex.getX(i)<.3||Math.hypot(vertex.x-.85,vertex.z-.19)<1.1)continue;
 if(vertex.y>7.18+.85)highPinnae++;
 if(vertex.y<7.18-.85)lowPinnae++;
}
assert(highPinnae>=12&&lowPinnae>=12,'Long flexible leaflets fill both the upright crown and the hanging skirt');
const scrub=scenery.shrubs.geometry,scrubSize=scrub.boundingBox.getSize(new THREE.Vector3()),leafSections=new Set();
for(let i=0;i<scrub.attributes.uv.count;i++){
 const v=scrub.attributes.uv.getY(i);
 if(v>0&&v<1&&scrub.attributes.islandFlex.getX(i)>0)leafSections.add(v);
}
assert(Math.min(scrubSize.x,scrubSize.z)>2*scrubSize.y,'Beach scrub sprawls over the sand');
assert(leafSections.size>=3,'Beach scrub blades have shoulders and a rounded taper along their silhouettes');
mobileCrown.dispose();

// The wheelhouse uses actual holes: a ray passes through an open side window,
// while the same ray aimed lower intersects a corroded cabin wall.
const barge=islandBargeGeometry(),material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),fittings=new THREE.Mesh(barge.detail,material),ray=new THREE.Raycaster();
fittings.updateMatrixWorld(true);ray.set(new THREE.Vector3(-10,4.02,-9.66),new THREE.Vector3(1,0,0));
assert.equal(ray.intersectObject(fittings).length,0,'Cabin window openings are geometry, not painted black rectangles');
ray.set(new THREE.Vector3(-10,3.04,-9.66),new THREE.Vector3(1,0,0));assert(ray.intersectObject(fittings).length>=2);
assert.equal(scenery.wreckPose.x,BARGE_SITE.x);assert.equal(scenery.wreckPose.z,BARGE_SITE.z);assert(scenery.wreckPose.bank!==0,'A grounded list distinguishes the abandoned wreck from a floating working boat');
assert(barge.hull.attributes.position.count<500,'The exact collision hull excludes thousands of tiny decorative metal fittings');
barge.hull.dispose();barge.detail.dispose();material.dispose();

const owned=scenery.geometries.length,removed=[];for(const g of scenery.geometries)g.addEventListener('dispose',()=>removed.push(g));scenery.dispose();assert.equal(removed.length,owned);assert.equal(scene.children.length,0);
console.log('Island scenery: grounded varied groves, reef clusters, wrack tide lines, bare headlands, lane/camp/roadside clearance, detailed open wreck, immutable rebasing and mobile resource limits passed.',{triangles,solidVertices,minimumRouteClearance});
