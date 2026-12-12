import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import {loadGroundTextures} from './ground-materials.mjs';
import {BeachLife} from './beach-life.mjs';
import {TerrainView} from './terrain-view.mjs';
import {SandField} from './terrain.mjs';
import {riverStoneGeometry} from './river-stone-geometry.mjs';
function loader(fail=''){
 const loaded=[],disposed=[];
 return {loaded,disposed,async loadAsync(path){if(path.includes(fail)&&fail)throw Error('offline');const map=new THREE.Texture();map.name=path;map.addEventListener('dispose',()=>disposed.push(path));loaded.push(map);return map;}};
}
for(const mobile of [false,true]){
 const source=loader(),maps=await loadGroundTextures({mobile,loader:source});
 assert.equal(source.loaded.length,11);assert.equal(maps.canopy.colorSpace,THREE.SRGBColorSpace);
 for(const name of ['forest','gravel','stone','sand']){
  assert.equal(maps[name].color.colorSpace,THREE.SRGBColorSpace);assert.equal(maps[name].surface.colorSpace,THREE.NoColorSpace);
  assert.equal(maps[name].surface.wrapS,THREE.RepeatWrapping);
  assert.equal(maps[name].color.name.includes('-512'),mobile,'Device tier selects the intended texture size');
 }
 // Material detail has a fixed sampling budget and cannot displace physical
 // terrain. Exercise real deformed geometry with/without photographed shading.
 const field=new SandField();field.stamp(0,-30,1,.3,1);const physics={origin:{x:0,z:0}},photo=new TerrainView(new THREE.Scene(),physics,field,{groundTextures:maps}),plain=new TerrainView(new THREE.Scene(),physics,field);
 const nodes=new Set(),visit=node=>{if(!node?.isNode||nodes.has(node))return;nodes.add(node);for(const child of node.getChildren())visit(child)};
 for(const channel of ['colorNode','normalNode','roughnessNode','aoNode'])visit(photo.material[channel]);
 const samples=[...nodes].filter(n=>n.isTextureNode&&n.value!==photo.tyres.map&&n.value!==photo.tyres.film);
 assert.equal([...nodes].filter(n=>n.isTextureNode&&n.value===photo.tyres.film).length,1,'Water and clay share one lookup');
 assert.equal(photo.tyres.film.image.data.byteLength,128*1024,'The residue field costs 128 KiB on both tiers');
 assert.equal(samples.length,mobile?14:20,'Photographic materials retain the original texture-fetch budget');
 // TextureNode.depth() keeps a reference to its unsampled base node.
 assert.equal([...nodes].filter(n=>n.isTextureNode&&n.depthNode&&n.value===photo.tyres.map).length,1,'One extra sample for the local tread mask, shared by colour, roughness and relief');
 assert.equal(photo.tyres.map.image.data.byteLength,(mobile?192:256)**2*64,'Single-channel tread cache stays within its tier budget');
 assert.equal(new Set(samples.map(n=>n.value)).size,8,'Sand joins the startup-loaded maps without increasing texture samples');
 assert.equal(photo.material.positionNode,null,'Shading relief never changes the route silhouette or wheel support');
 const a=photo.geometry(-2,-32,8,4),b=plain.geometry(-2,-32,8,4);
 assert.deepEqual(a.index.array,b.index.array);for(const key of Object.keys(a.attributes))assert.deepEqual(a.attributes[key].array,b.attributes[key].array,`Material quality leaves ${key} geometry unchanged`);
 const versions=samples.map(n=>n.value.version),normal=photo.material.normalNode;physics.origin={x:512,z:-512};photo.animate(12);assert.deepEqual(maps.origin.value.toArray(),[512,0,-512]);assert.equal(photo.material.normalNode,normal);assert.deepEqual(samples.map(n=>n.value.version),versions,'Rebasing updates uniforms without re-uploading textures or replacing shader graphs');
 a.dispose();b.dispose();photo.dispose();plain.dispose();
 const scene=new THREE.Scene(),life=new BeachLife(scene,{mobile});
 const birth=life.crowns.geometry.attributes.sceneryBirth;
 life.setCanopyTexture(maps.canopy);life.setBarkTextures(maps);assert(maps.bark&&life.trunks.material.normalNode);assert(life.trunks.userData.sceneryGhost.material.normalNode);life.refresh({x:248,z:-336},{x:0,z:0});
 assert.strictEqual(life.crowns.geometry.attributes.sceneryBirth,birth,'Arrival fades retain their instance storage');
 assert.strictEqual(life.crowns.geometry,life.crowns.userData.sceneryGhost.geometry,'Fading and solid crowns share the cutout geometry');
 assert.strictEqual(life.crowns.material.map,maps.canopy);
 assert.strictEqual(life.crowns.userData.sceneryGhost.material.map,maps.canopy);
 const g=life.crowns.geometry;
 assert.equal(g.index.count/3,mobile?30:120,'Mobile keeps its leaf budget while desktop gains smaller folded sprays');
 for(const a of Object.values(g.attributes))assert([...a.array].every(Number.isFinite));
 assert(g.boundingBox.min.y>2&&g.boundingBox.min.y<3&&g.boundingBox.max.y<9,'Foliage stays attached above the tree trunk');
 life.refresh({x:255,z:-365},{x:512,z:-512});assert(life.crowns.count>20);
 const shape=life.crowns.geometry.attributes.crownShape,variants=new Set();
 for(let i=0;i<life.crowns.count;i++){variants.add(shape.getW(i));assert(shape.getX(i)>0&&shape.getY(i)>0&&shape.getZ(i)>0);}
 assert.equal(variants.size,3,'Rebased foliage retains broad, narrow and wind-shaped crowns within one instanced mesh');
 assert(life.crowns.material.positionNode&&life.crowns.userData.sceneryGhost.material.positionNode,'Both arrival and solid foliage use the same silhouette variation');
 life.dispose();assert.equal(scene.children.length,0);maps.dispose();assert.equal(source.disposed.length,11);
}
const failure=loader('gravel-surface');assert.equal(await loadGroundTextures({loader:failure}),null);assert.equal(failure.disposed.length,5,'Partial ground load releases all successful textures');
const optional=loader('canopy'),fallback=await loadGroundTextures({loader:optional});assert(fallback);assert.equal(fallback.canopy,null,'A failed foliage image retains photographed ground and procedural trees');fallback.dispose();assert.equal(optional.disposed.length,10);
const missingSand=loader('sand-surface'),sandFallback=await loadGroundTextures({loader:missingSand});assert(sandFallback&&!sandFallback.sand,'Sand asset failure preserves all existing ground materials');assert(missingSand.disposed.includes('textures/terrain/sand-color.jpg'));sandFallback.dispose();assert.equal(missingSand.disposed.length,10,'An incomplete sand pair is fully released');
const rock=riverStoneGeometry(),p=rock.attributes.position,n=rock.attributes.normal;
for(let i=0;i<p.count;i++){
 assert(Math.abs(p.getX(i))<=.56&&Math.abs(p.getZ(i))<=.4&&p.getY(i)>=-.10&&p.getY(i)<=.46,'Stone stays within the existing collider envelope');
 assert(Math.abs(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))-1)<1e-5,'Worn stones have normalized shading normals');
}
rock.dispose();console.log('Ground assets: device sizes, linear surface data, failure cleanup, cutout streaming and bounded stone colliders passed.');

const missingBark=loader('bark-surface'),groundOnly=await loadGroundTextures({loader:missingBark});assert(groundOnly&&!groundOnly.bark,'Bark load failure leaves existing terrain and canopy usable');assert(missingBark.disposed.includes('textures/terrain/bark-color.jpg'));groundOnly.dispose();assert.equal(missingBark.disposed.length,10);
