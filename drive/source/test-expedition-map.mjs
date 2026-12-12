import assert from 'node:assert/strict';
import {LANDMARKS} from './expedition.mjs';
import {COASTAL_LANDMARKS,ISLANDS,SANDBARS,COASTAL_CAMP} from './coastal-islands.mjs';
import {WaypointRoute,WAYPOINT_COUNT} from './waypoints.mjs';
import {ExpeditionMap,createMapViewport,projectMapPoint,clampMapMarker,mapHeadingVector,getMapProgress,layoutOverviewGates} from './expedition-map.mjs';

const close=(actual,expected,message)=>assert(Math.abs(actual-expected)<1e-7,message||`${actual} != ${expected}`);
const position={x:-14,z:0},target={x:-18,z:-60};
const view=createMapViewport(position,target,220,180);
const player=projectMapPoint(position,view),goal=projectMapPoint(target,view);
assert(goal.y<player.y,'North is up');
assert(goal.x<player.x,'West is left');
assert(Math.hypot(player.x-goal.x,player.y-goal.y)>60,'Nearby targets are legible, not reduced to full-route size');
assert(player.x>20&&player.x<200&&player.y>20&&player.y<160,'Player remains visible');
const translatedView=createMapViewport({x:position.x+1e7,z:position.z-1e7},{x:target.x+1e7,z:target.z-1e7},220,180);
const translatedPlayer=projectMapPoint({x:position.x+1e7,z:position.z-1e7},translatedView);
close(translatedPlayer.x,player.x);close(translatedPlayer.y,player.y);

for(const [heading,x,y] of [[0,0,-1],[Math.PI/2,-1,0],[Math.PI,0,1],[-Math.PI/2,1,0]]){
 const vector=mapHeadingVector(heading);close(vector.x,x);close(vector.y,y);
 const rotated=mapHeadingVector(heading,{rotation:Math.PI/2});close(rotated.x,-y);close(rotated.y,x);
}
const remote={x:10000,z:-6000},remoteView=createMapViewport(position,remote,150,145);
const distantPoint=projectMapPoint(remote,remoteView),edge=clampMapMarker(distantPoint,remoteView,24);
assert(edge.clipped);assert(edge.x>=24&&edge.x<=126&&edge.y>=24&&edge.y<=121);
close((edge.x-75)/(edge.y-72.5),(distantPoint.x-75)/(distantPoint.y-72.5),'Edge cue preserves target bearing');
assert(!clampMapMarker({x:75,y:72.5},remoteView).clipped);
const farPlayer=projectMapPoint(position,remoteView);assert(farPlayer.x>=17&&farPlayer.x<=133&&farPlayer.y>=17&&farPlayer.y<=128,'Far targets cannot zoom the truck out of the local map');

for(const [width,height] of [[640,500],[350,642],[320,410],[760,220]]){
 const overview=createMapViewport(position,target,width,height,{overview:true});
 for(const point of LANDMARKS){const p=projectMapPoint(point,overview);assert(p.x>20&&p.x<width-20&&p.y>20&&p.y<height-20,'All route gates fit the overview')}
 const other=createMapViewport(remote,position,width,height,{overview:true});assert.deepEqual(other,overview,'Overview remains stable during off-route exploration');
 assert.equal(overview.rotation,width/height>2.1?Math.PI/4:0,'Only wide overview maps rotate');
 const origin=projectMapPoint(position,overview),north=projectMapPoint({x:position.x,z:position.z-10},overview);
 if(overview.rotation){assert(north.x>origin.x&&north.y<origin.y,'North points diagonally up-right in the wide overview');const base=projectMapPoint(LANDMARKS[0],overview),summit=projectMapPoint(LANDMARKS[15],overview);assert(summit.x-base.x>width*.45,'Wide maps use the available width for the ascent')}else{close(north.x,origin.x);assert(north.y<origin.y)}
 if(width===350){const xs=LANDMARKS.map(point=>projectMapPoint(point,overview).x);assert(Math.max(...xs)-Math.min(...xs)>width*.78,'Phone overview uses the available width for the expanded route');}
 for(let completed=0;completed<WAYPOINT_COUNT;completed++){
  const progress={completed,nextLeg:completed+1},goal=projectMapPoint(LANDMARKS[progress.nextLeg],overview),layout=layoutOverviewGates(overview,progress,goal);
  const circles=[{...goal,r:14},...layout.map(gate=>gate.spot)];assert.equal(circles.length,WAYPOINT_COUNT,'Every gate gets a readable badge');
  for(let i=0;i<circles.length;i++)for(let j=i+1;j<circles.length;j++)assert(Math.hypot(circles[i].x-circles[j].x,circles[i].y-circles[j].y)>circles[i].r+circles[j].r,'Gate numbers do not overlap at any leg');
 }
}

const route=new WaypointRoute();
assert.deepEqual(getMapProgress(route),{passed:0,completed:0,lap:1,nextLeg:1});
route.passed=route.next=WAYPOINT_COUNT;assert.deepEqual(getMapProgress(route),{passed:WAYPOINT_COUNT,completed:WAYPOINT_COUNT,lap:1,nextLeg:WAYPOINT_COUNT});
assert.equal(route.target().leg,getMapProgress(route).nextLeg,'Map retains camp at completion');

function fakeCanvas(width,height){
 const calls=[],context=new Proxy({measureText:text=>({width:String(text).length*6})},{get:(object,key)=>key in object?object[key]:(...args)=>calls.push([key,...args])});
 let pixelWidth=300,pixelHeight=150,writes=0;
 return {clientWidth:width,clientHeight:height,calls,getContext:()=>context,get width(){return pixelWidth},set width(value){pixelWidth=value;writes++},get height(){return pixelHeight},set height(value){pixelHeight=value;writes++},get writes(){return writes}};
}
const previousDpr=Object.getOwnPropertyDescriptor(globalThis,'devicePixelRatio');
try{
 Object.defineProperty(globalThis,'devicePixelRatio',{value:2,configurable:true});
 const mini=fakeCanvas(220,180),overview=fakeCanvas(640,500),map=new ExpeditionMap(mini,{overviewCanvas:overview});
 assert(map.draw(position,Math.PI/2,route,{force:true}));assert.equal(mini.width,440);assert.equal(mini.height,360);
 assert(mini.calls.some(([name,angle])=>name==='rotate'&&Math.abs(angle+Math.PI/2)<1e-7),'Rendered truck arrow uses actual vehicle heading');
 assert.equal(mini.writes,2);map.draw(position,0,route,{force:true});assert.equal(mini.writes,2,'Stable CSS size does not reset the canvas backing store');
 mini.clientWidth=260;map.draw(position,0,route,{force:true});assert.equal(mini.width,520);assert.equal(mini.height,360);assert.equal(mini.writes,3);
 Object.defineProperty(globalThis,'devicePixelRatio',{value:3,configurable:true});map.draw(position,0,route,{force:true});assert.equal(mini.width,780);assert.equal(mini.height,540);
 map.lastDraw=performance.now();assert.equal(map.draw(position,0,route),false,'Retained map respects its 12 Hz budget');
 assert(map.draw(position,0,route,{overview:true}),'Opening the overview draws immediately');assert.equal(overview.width,1920);assert.equal(overview.height,1500);
 const fullWrites=overview.writes;map.draw(position,0,route,{overview:true,force:true});assert.equal(overview.writes,fullWrites);
 for(const [width,height] of [[350,642],[320,410],[640,500],[760,220]]){
  overview.clientWidth=width;overview.clientHeight=height;
  for(let completed=0;completed<WAYPOINT_COUNT;completed++){
   route.passed=route.next=completed;overview.calls.length=0;map.draw(position,0,route,{overview:true,force:true});
   const labels=overview.calls.filter(([name,text])=>name==='fillText'&&['BEACH','DUNES','GRASS','RIVER','MUD','SNOW','VOLCANIC RIDGE','CANYON'].includes(text));
   const numbers=overview.calls.filter(([name,text])=>name==='fillText'&&/^\d+$/.test(text));
   assert.equal(labels.length,8);assert.equal(numbers.length,WAYPOINT_COUNT);
   if(width===760)assert(overview.calls.filter(([name,angle])=>name==='rotate'&&Math.abs(angle-Math.PI/4)<1e-7).length>=2,'Both north arrow and truck heading follow the wide overview rotation');
   for(let i=0;i<numbers.length;i++)for(let j=i+1;j<numbers.length;j++){
    const [,a,ax,ay]=numbers[i],[,b,bx,by]=numbers[j],radiusA=Number(a)===completed+1?14:9.5,radiusB=Number(b)===completed+1?14:9.5;
    assert(Math.hypot(ax-bx,ay-by)>radiusA+radiusB,`${width}px: numbered gates ${a} and ${b} remain distinct beside region labels`);
   }
   for(const [,number,x,y] of numbers)for(const [,name,lx,ly] of labels){
    const halfWidth=name.length*3+4,nearX=Math.max(lx-halfWidth,Math.min(lx+halfWidth,x)),nearY=Math.max(ly-8,Math.min(ly+8,y));
    assert(Math.hypot(x-nearX,y-nearY)>(Number(number)===completed+1?14:9.5),`${width}px: gate ${number} clears ${name}`);
   }
  }
 }
 assert.equal(map.draw({x:NaN,z:0},0,route,{force:true}),false,'Invalid world coordinates do not reach the canvas');
 const hidden=fakeCanvas(0,0);assert.equal(new ExpeditionMap(hidden).draw(position,0,route,{force:true}),false);assert.equal(hidden.writes,0,'Hidden canvases retain their backing store');
}finally{
 if(previousDpr)Object.defineProperty(globalThis,'devicePixelRatio',previousDpr);else delete globalThis.devicePixelRatio;
}
console.log('Expedition map: local and overview coordinates, actual heading, edge bearings, floating origin, finite camp destination, DPR resize and retained 12 Hz rendering passed.');

// Portrait's global route must fit the circle, including corners that a square
// overview would clip. Off-route markers stay on its rim with the right bearing.
for(const size of [96,108,120]){
 const globe=createMapViewport(position,target,size,size,{compact:true});
 for(const point of LANDMARKS){const p=projectMapPoint(point,globe);assert(Math.hypot(p.x-size/2,p.y-size/2)<=size/2-15,'Entire route fits inside round portrait map')}
 const off=clampMapMarker({x:900,y:-800},globe,10);
 close(Math.hypot(off.x-size/2,off.y-size/2),size/2-10);
 close((off.x-size/2)/(off.y-size/2),(900-size/2)/(-800-size/2));
 assert.deepEqual(createMapViewport(remote,position,size,size,{compact:true}),globe);
}
const roundCanvas=fakeCanvas(108,108),fullCanvas=fakeCanvas(350,642);
const roundMap=new ExpeditionMap(roundCanvas,{overviewCanvas:fullCanvas,compact:()=>true});
assert(roundMap.draw(position,0,new WaypointRoute(),{overview:true,force:true}));
assert(roundCanvas.calls.some(([name])=>name==='clip'),'Round dial clips scenery to its circle');
assert.equal(roundCanvas.calls.filter(([name])=>name==='fillText').length,1,'Tiny map avoids cluttered gate and region labels');
assert(fullCanvas.calls.filter(([name,text])=>name==='fillText'&&/^\d+$/.test(text)).length===WAYPOINT_COUNT,'Expanded map retains all numbered gates');
console.log('Portrait map: full-route circular fit, off-route bearing, restrained labels and detailed expanded map passed.');

// The driving dial now keeps the truck as its pivot on every screen. Leave
// the full route in the overview and preserve true bearings beyond the rim.
for(const size of [76,96,128,176,216]){
 const dial=fakeCanvas(size,size),map=new ExpeditionMap(dial,{compact:()=>false});
 const local=createMapViewport(position,target,size,size);
 assert(local.round);
 assert.deepEqual(projectMapPoint(position,local),{x:size/2,y:size/2});
 const remoteDial=createMapViewport(position,remote,size,size);
 assert(local.scale>remoteDial.scale,'Nearby targets reveal more terrain detail');
 const clipped=clampMapMarker(projectMapPoint(remote,remoteDial),remoteDial,size<136?16:28);
 assert(clipped.clipped);
 close((clipped.x-size/2)/(clipped.y-size/2),(remote.x-position.x)/(remote.z-position.z));
 assert(map.draw(position,Math.PI/2,new WaypointRoute(),{force:true}));
 assert(dial.calls.some(([name,x,y,r])=>name==='arc'&&x===size/2&&y===size/2&&r===size/2));
 assert(dial.calls.some(([name,angle])=>name==='rotate'&&Math.abs(angle+Math.PI/2)<1e-7));
 const labels=dial.calls.filter(([name])=>name==='fillText').map(([,text])=>text);
 if(size<136)assert.deepEqual(labels,['N'],'Small dial avoids overprinting waypoints');
 else assert.deepEqual(labels,['1','N','E','S','W'],'Desktop dial numbers the active gate and marks the cardinal bearings');
 for(const call of dial.calls)for(const value of call.slice(1))if(typeof value==='number')assert(Number.isFinite(value));
}

// A retained contour lattice must scroll and rebase exactly like a fresh
// draw. Check a diagonal crossing, a negative-coordinate jump and a return.
{
 const map=new ExpeditionMap(fakeCanvas(176,176)),route=new WaypointRoute();
 const samples=map.contours.samples;
 for(const point of [position,{x:-28,z:-14},{x:665,z:-470},{x:-420,z:-247},position]){
  const fresh=new ExpeditionMap(fakeCanvas(176,176));
  assert(map.draw(point,0,route,{force:true})&&fresh.draw(point,0,route,{force:true}));
  assert.strictEqual(map.contours.samples,samples);
  assert(samples.byteLength<=2304,'Contour elevation cache stays under 2.25 KiB');
  assert(map.contours.lines.length>0&&map.contours.lines.length%4===0);
  assert.deepEqual(map.contours.lines,fresh.contours.lines,'Scrolled contour segments remain stable in world space');
 }
}

// The islands are a complete, shorter expedition. The map must neither keep
// the mainland's count nor fit its remote volcano into the coastal viewport.
const islandRoute=new WaypointRoute();assert(islandRoute.choose('dunes','islands'));
assert.equal(islandRoute.count,COASTAL_LANDMARKS.length-1);
const islandNames=[...ISLANDS.map(p=>p.name.toUpperCase()),'OLD BARGE'];
const mapExtents=[...COASTAL_LANDMARKS,...ISLANDS.flatMap(p=>[{x:p.x-p.rx,z:p.z-p.rz},{x:p.x+p.rx,z:p.z+p.rz}]),...SANDBARS.flatMap(b=>b.points)];
for(const [width,height] of [[350,642],[320,410],[640,500],[760,220]]){
 const full=fakeCanvas(width,height),mini=fakeCanvas(220,180),map=new ExpeditionMap(mini,{overviewCanvas:full,compact:()=>false});
 const opts={overview:true,coastal:true,points:islandRoute.points},viewport=createMapViewport(position,target,width,height,opts);
 assert.deepEqual(createMapViewport(remote,position,width,height,opts),viewport,'Island overview remains fixed during exploration');
 for(const point of mapExtents){const p=projectMapPoint(point,viewport);assert(p.x>18&&p.x<width-18&&p.y>18&&p.y<height-18,'Route, island shores and all sandbars fit the coastal overview');}
 const coastalStart=projectMapPoint(COASTAL_LANDMARKS[0],viewport),coastalEnd=projectMapPoint(COASTAL_CAMP,viewport);
 if(width===350)assert(Math.abs(coastalStart.x-coastalEnd.x)>width*.65,'Phone overview gives the selected coastal itinerary useful screen space');
 for(let completed=0;completed<=islandRoute.count;completed++){
  islandRoute.next=islandRoute.passed=completed;full.calls.length=mini.calls.length=0;
  const checkpoint=islandRoute.checkpoint();assert(map.draw(checkpoint,0,islandRoute,{overview:true,force:true}));
  const progress=getMapProgress(islandRoute);assert.equal(progress.completed,completed);assert.equal(progress.nextLeg,Math.min(completed+1,islandRoute.count));
  const numbers=full.calls.filter(([name,text])=>name==='fillText'&&/^\d+$/.test(text)),labels=full.calls.filter(([name,text])=>name==='fillText'&&islandNames.includes(text));
  assert.equal(numbers.length,islandRoute.count,'Every coastal gate appears exactly once, including the camp at completion');assert.equal(new Set(numbers.map(p=>p[1])).size,islandRoute.count);
  assert.equal(labels.length,islandNames.length,'Island and wreck names replace mountain regions');
  assert(!full.calls.some(([name,text])=>name==='fillText'&&['MUD','SNOW','VOLCANIC RIDGE','CANYON'].includes(text)),'Bypassed regions do not clutter the selected itinerary');
  assert(!full.calls.some(([name,pattern])=>name==='setLineDash'&&pattern?.length),'Coastal map does not imply a later mountain fork');
  for(const canvas of [mini,full])for(const call of canvas.calls)for(const value of call.slice(1))if(typeof value==='number')assert(Number.isFinite(value),'No shorter-route lookup passes undefined/NaN coordinates to the canvas');
  for(let i=0;i<numbers.length;i++)for(let j=i+1;j<numbers.length;j++){
   const [,a,ax,ay]=numbers[i],[,b,bx,by]=numbers[j],radiusA=Number(a)===progress.nextLeg?14:9.5,radiusB=Number(b)===progress.nextLeg?14:9.5;
   assert(Math.hypot(ax-bx,ay-by)>radiusA+radiusB,`${width}px coastal: gate ${a} clears gate ${b}`);
  }
  for(const [,number,x,y] of numbers)for(const [,name,lx,ly] of labels){
   const halfWidth=name.length*3+4,nearX=Math.max(lx-halfWidth,Math.min(lx+halfWidth,x)),nearY=Math.max(ly-8,Math.min(ly+8,y));
   assert(Math.hypot(x-nearX,y-nearY)>(Number(number)===progress.nextLeg?14:9.5),`${width}px coastal: gate ${number} clears ${name}`);
  }
 }
}
for(const size of [96,108,120]){
 const opts={compact:true,coastal:true,points:islandRoute.points},viewport=createMapViewport(position,target,size,size,opts);
 for(const point of mapExtents){const p=projectMapPoint(point,viewport);assert(Math.hypot(p.x-size/2,p.y-size/2)<=size/2-15,'Islands and sandbars fit inside the round mobile map');}
 const canvas=fakeCanvas(size,size),map=new ExpeditionMap(canvas,{compact:()=>true});
 assert(map.draw(COASTAL_CAMP,0,islandRoute,{force:true}));assert.equal(canvas.calls.filter(([name])=>name==='fillText').length,1,'Round coastal map keeps only north text');
}
assert.equal(islandRoute.target().name,COASTAL_CAMP.name);assert.equal(getMapProgress(islandRoute).nextLeg,islandRoute.count,'Completed island trip never advances to a nonexistent mainland gate');
console.log('Coastal map: route-specific bounds/counts, three islands, exposed sandbars, wreck, uncluttered region labels, all checkpoints and completed camp passed in phone/tablet/desktop layouts.');

// Viewpoint progress is independent of expedition state and route selection.
import {SCENIC_STOPS} from './expedition-details.mjs';
import {baseHeight} from './terrain.mjs';
const store=new Map([['com.judgedeanllc.lc100.expedition.v1','keep this journey']]);
const storage={getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)};
const explored=new ExpeditionMap(fakeCanvas(224,180),{storage});
for(const stop of SCENIC_STOPS){
 const track={coastal:stop.coast};
 assert.equal(explored.discover(stop,{coastal:!stop.coast}),null);
 assert.equal(explored.discover({...stop,x:stop.x+10},track),null,'A drive-by stays optional');
 assert(explored.summary(stop,track).includes('Hidden view'));
 assert(Number.isFinite(baseHeight(stop.x,stop.z))&&baseHeight(stop.x,stop.z)>.8);
 assert.equal(explored.discover(stop,track),stop);
 assert.equal(explored.discover(stop,track),null,'No repeated notification');
 assert.equal(explored.vista(stop,track),stop);
 assert(explored.summary(stop,track).includes(stop.name));
 assert.equal(new ExpeditionMap(null,{storage}).discover(stop,track),null,'Discovery survives reload');
}
assert.equal(store.get('com.judgedeanllc.lc100.expedition.v1'),'keep this journey');
const offlineMap=new ExpeditionMap(null,{storage:{getItem(){throw Error('disabled')},setItem(){throw Error('disabled')}}});
assert.equal(offlineMap.discover(SCENIC_STOPS[0],{coastal:true}),SCENIC_STOPS[0],'Discovery works with storage blocked');
console.log('Six optional photo stops, hints, route separation, persistence and blocked storage passed.');
