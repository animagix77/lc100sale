import {SCENIC_STOPS} from './expedition-details.mjs';
import {LANDMARKS,BRANCH_PATHS,ROUTE_FORKS,riverZ,VOLCANO} from './expedition.mjs';
import {lavaCrossingPoint} from './lava-crossing.mjs';
import {ISLANDS,SANDBARS,BARGE_SITE,COASTAL_CAMP} from './coastal-islands.mjs';
import {baseHeight,shore} from './terrain.mjs';

const GATES=LANDMARKS.length-1,TAU=Math.PI*2;
// Match the two molten reaches, leaving the solid causeway beneath the trail.
const LAVA_PATHS=[-1,1].map(side=>Array.from({length:25},(_,i)=>lavaCrossingPoint(side*(4.35+i/24*78.4))));
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const finitePoint=p=>Number.isFinite(p?.x)&&Number.isFinite(p?.z);
const SPOTS_KEY='com.judgedeanllc.lc100.viewpoints.v1';
const viewsFor=coast=>SCENIC_STOPS.filter(s=>s.coast===coast);
const VIEWPOINTS=[viewsFor(false),viewsFor(true)];
const stopsFor=route=>VIEWPOINTS[Number(!!route.coastal)];
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
function visibleViewpoints(viewport,position,route,discovered,goal,player){
 const views=[];

 for(const spot of stopsFor(route)){
  const found=discovered.has(spot.id);
  if(!found&&distance(position,spot)>78)continue;
  const {x,y}=projectMapPoint(spot,viewport);
  if(x<7||x>viewport.width-7||y<7||y>viewport.height-7)continue;
  if(viewport.round&&Math.hypot(x-player.x,y-player.y)>Math.min(viewport.width,viewport.height)/2-22)continue;
  if(Math.hypot(x-player.x,y-player.y)<16||Math.hypot(x-goal.x,y-goal.y)<20)continue;
  views.push({x,y,found});
 }
 return views;
}
function viewpointMarks(ctx,views){
 for(const {x,y,found} of views){
  ctx.save();ctx.translate(x,y);ctx.rotate(Math.PI/4);
  ctx.fillStyle='#142b30';ctx.fillRect(-5,-5,10,10);
  ctx.lineWidth=1.5;ctx.strokeStyle='#fff2dc';ctx.strokeRect(-4,-4,8,8);
  if(found){ctx.fillStyle='#fff2dc';ctx.fillRect(-2.6,-2.6,5.2,5.2)}
  ctx.restore();
 }
}
const REGIONS=[
 ['BEACH',20,104],['DUNES',110,-93],['GRASS',229,-217],
 ['RIVER',361,-338],['MUD',447,-177],['SNOW',246,-661],['VOLCANIC RIDGE',592,-762],['CANYON',712,-472]
];

// Coordinates stay in world space, including after the physics origin rebases.
export function createMapViewport(position,target,width,height,{overview=false,compact=false,points=LANDMARKS,coastal=false}={}){
 width=Math.max(1,width);height=Math.max(1,height);
 if(coastal&&(overview||compact)){
  // Fit the chosen expedition and its shores. Mainland volcano bounds would
  // otherwise reduce the islands to unreadable dots on a phone's round map.
  const extent=[...points,...ISLANDS.flatMap(p=>[{x:p.x-p.rx*1.08,z:p.z-p.rz*1.08},{x:p.x+p.rx*1.08,z:p.z+p.rz*1.08}]),...SANDBARS.flatMap(b=>b.points)];
  const minX=Math.min(...extent.map(p=>p.x))-20,maxX=Math.max(...extent.map(p=>p.x))+20,minZ=Math.min(...extent.map(p=>p.z))-20,maxZ=Math.max(...extent.map(p=>p.z))+20;
  const centerX=(minX+maxX)/2,centerZ=(minZ+maxZ)/2;
  if(compact){const radius=Math.max(...extent.map(p=>Math.hypot(p.x-centerX,p.z-centerZ)));return {width,height,centerX,centerZ,round:true,scale:Math.max(1,Math.min(width,height)/2-16)/radius};}
  const padding=Math.min(27,Math.max(18,width*.055),Math.max(18,height*.055));
  return {width,height,rotation:0,centerX,centerZ,scale:Math.min((width-padding*2)/(maxX-minX),(height-padding*2)/(maxZ-minZ))};
 }
 if(compact){
  // Fit the entire expedition inside the circular map, not its square bounds.
  // A stable world overview does not jump around when the truck leaves the trail.
  const points=[...LANDMARKS,VOLCANO],centerX=311,centerZ=-340;
  const radius=Math.max(...points.map(p=>Math.hypot(p.x-centerX,p.z-centerZ)));
  return {width,height,centerX,centerZ,round:true,scale:Math.max(1,Math.min(width,height)/2-16)/radius};
 }
 if(overview){
  const padding=Math.min(27,Math.max(18,width*.055),Math.max(18,height*.055)),minX=-41,maxX=Math.max(663,...LANDMARKS.map(p=>p.x+40)),minZ=-785,maxZ=104,rotation=width/height>2.1?Math.PI/4:0;
  if(rotation){
   // Fit the actual diagonal ascent, not the corners of its old bounding box.
   const cos=Math.cos(rotation),sin=Math.sin(rotation),points=[...LANDMARKS,VOLCANO].map(p=>({u:p.x*cos-p.z*sin,v:p.x*sin+p.z*cos}));
   const minU=Math.min(...points.map(p=>p.u))-30,maxU=Math.max(...points.map(p=>p.u))+30,minV=Math.min(...points.map(p=>p.v))-25,maxV=Math.max(...points.map(p=>p.v))+25,u=(minU+maxU)/2,v=(minV+maxV)/2;
   return {width,height,rotation,centerX:u*cos+v*sin,centerZ:-u*sin+v*cos,scale:Math.min((width-padding*2)/(maxU-minU),(height-padding*2)/(maxV-minV))};
  }
  return {width,height,rotation,centerX:(minX+maxX)/2,centerZ:(minZ+maxZ)/2,scale:Math.min((width-padding*2)/(maxX-minX),(height-padding*2)/(maxZ-minZ))};
 }
 // A bearing to a distant target must pass through the player's actual
 // position. Keep the truck at the pivot, including on narrow touch screens.
 const range=clamp(distance(position,target)*1.35,88,126);
 return {width,height,centerX:position.x,centerZ:position.z,round:true,scale:Math.min(width,height)/(2*range)};
}

export function projectMapPoint(point,viewport){
 const dx=point.x-viewport.centerX,dz=point.z-viewport.centerZ,cos=Math.cos(viewport.rotation||0),sin=Math.sin(viewport.rotation||0);
 return {x:viewport.width/2+(dx*cos-dz*sin)*viewport.scale,y:viewport.height/2+(dx*sin+dz*cos)*viewport.scale};
}

// Intersect a ray with the inset canvas edge rather than independently clamping
// axes, so a remote waypoint still indicates its correct bearing.
export function clampMapMarker(point,viewport,padding=22){
 const cx=viewport.width/2,cy=viewport.height/2,dx=point.x-cx,dy=point.y-cy;
 const rx=Math.max(1,cx-padding),ry=Math.max(1,cy-padding);
 const fraction=viewport.round?Math.min(1,Math.min(rx,ry)/(Math.hypot(dx,dy)||1)):Math.min(1,dx?rx/Math.abs(dx):Infinity,dy?ry/Math.abs(dy):Infinity);
 return {x:cx+dx*fraction,y:cy+dy*fraction,clipped:fraction<1,angle:Math.atan2(dy,dx)};
}

// Vehicle yaw is positive toward -x; north on the map is world -z.
export const mapHeadingVector=(heading,{rotation=0}={})=>({x:Math.sin(rotation-heading),y:-Math.cos(rotation-heading)});

export function getMapProgress(route){
 const passed=Math.max(0,Math.floor(Number(route?.passed)||0)),count=Number.isInteger(route?.count)?route.count:GATES;
 return {passed,completed:Math.min(passed,count),lap:1,nextLeg:Math.min(passed+1,count)};
}

function path(ctx,points,viewport){
 ctx.beginPath();points.forEach((point,index)=>{const p=projectMapPoint(point,viewport);index?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y)});
}
function circle(ctx,x,y,radius,fill,stroke){
 ctx.beginPath();ctx.arc(x,y,radius,0,TAU);ctx.fillStyle=fill;ctx.fill();
 if(stroke){ctx.strokeStyle=stroke;ctx.stroke()}
}
// Survey the same world-space elevation field the truck rides. A 12 m
// lattice covers the maximum 126 m radius. Scroll one row/column at a
// time, caching both the samples and the traced lines between crossings.
const HALF=11,SIDE=2*HALF+1;
const LEVELS=[-12,-6,-2,0,1.5,3,4.5,6,8,10,13,16,20,25,30,35,40,50,60,70,80,90,100,110,120,135,150,165,180,195,210,225,240];
class Contours{
 constructor(){
  this.samples=new Float32Array(SIDE*SIDE);
  this.lines=[];this.crossings=new Float64Array(8);
 }
 survey(x,z,step){
  const cx=Math.round(x/step),cz=Math.round(z/step),sameScale=this.step===step;
  if(sameScale&&this.x===cx&&this.z===cz)return;
  const samples=this.samples,lines=this.lines,edges=this.crossings;
  lines.length=0;
  // The ring buffer is addressed by absolute cell. A teleport has no
  // overlap, whereas an adjacent patch needs only the newly exposed edge.
  for(let j=cz-HALF;j<=cz+HALF;j++)for(let i=cx-HALF;i<=cx+HALF;i++){
   if(sameScale&&Math.abs(i-this.x)<=HALF&&Math.abs(j-this.z)<=HALF)continue;
   samples[((j%SIDE+SIDE)%SIDE)*SIDE+(i%SIDE+SIDE)%SIDE]=baseHeight(i*step,j*step);
  }
  this.x=cx;this.z=cz;this.step=step;
  for(let j=cz-HALF;j<cz+HALF;j++)for(let i=cx-HALF;i<cx+HALF;i++){
   const u=(i%SIDE+SIDE)%SIDE,v=(j%SIDE+SIDE)%SIDE,south=(v+1)%SIDE*SIDE,east=(u+1)%SIDE;
   const a=samples[v*SIDE+u],b=samples[v*SIDE+east],c=samples[south+east],d=samples[south+u];
   const low=Math.min(a,b,c,d),high=Math.max(a,b,c,d);
   for(const h of LEVELS){
    if(h<=low)continue;
    if(h>high)break;
    let n=0;
    if((a<h)!==(b<h)){edges[n++]=i+(h-a)/(b-a);edges[n++]=j}
    if((b<h)!==(c<h)){edges[n++]=i+1;edges[n++]=j+(h-b)/(c-b)}
    if((c<h)!==(d<h)){edges[n++]=i+(h-d)/(c-d);edges[n++]=j+1}
    if((d<h)!==(a<h)){edges[n++]=i;edges[n++]=j+(h-a)/(d-a)}
    // Resolve diagonal saddle points without crossing the contour lines.
    const offset=n===8&&((a+b+c+d<4*h)!==(a<h))?2:0;
    for(let k=0;k<n;k++)lines.push(edges[(k+offset)%n]*step);
   }
  }
 }
 draw(ctx,{centerX,centerZ,width,height,scale,rotation=0,round}){
  // Survey the full route once when opened. The larger step fits the
  // entire rotated view in the same bounded number of samples.
  const wide=Math.max(width,height),narrow=Math.min(width,height);
  const step=round?12:Math.ceil((wide*Math.cos(rotation)+narrow*Math.sin(rotation))/(scale*(SIDE-2)));
  this.survey(centerX,centerZ,step);
  ctx.save();ctx.translate(width/2,height/2);
  if(rotation)ctx.rotate(rotation);
  const x=-centerX*scale,y=-centerZ*scale,lines=this.lines;
  ctx.beginPath();
  for(let i=0;i<lines.length;i+=4){
   ctx.moveTo(x+lines[i]*scale,y+lines[i+1]*scale);
   ctx.lineTo(x+lines[i+2]*scale,y+lines[i+3]*scale);
  }
  ctx.strokeStyle=round?'#d1e4ca47':'#d1e4ca28';ctx.lineWidth=.8;ctx.stroke();ctx.restore();
 }
}

// The compass is north-up. Its outer scale stays clear of all markers, even
// when a missed gate is many kilometres away and has to sit on the rim.
function dialScale(ctx,{width,height},small){
 const x=width/2,y=height/2,r=Math.min(x,y),rim=small?9:14;
 ctx.save();ctx.translate(x,y);
 ctx.beginPath();ctx.arc(0,0,r-rim/2,0,TAU);
 ctx.lineWidth=rim;ctx.strokeStyle='#10252af5';ctx.stroke();
 ctx.beginPath();ctx.arc(0,0,r-.5,0,TAU);ctx.moveTo(r-rim,0);ctx.arc(0,0,r-rim,0,TAU);
 ctx.lineWidth=.8;ctx.strokeStyle='#c4d3ce70';ctx.stroke();
 const ticks=small?36:72;
 for(const major of [false,true]){
  ctx.beginPath();
  const inner=r-(major?(small?7:10):(small?4:6));
  for(let i=1;i<ticks;i++){
   if((i%(ticks/12)===0)!==major||(!small&&i%(ticks/4)===0))continue;
   const angle=i*TAU/ticks,s=Math.sin(angle),c=-Math.cos(angle);
   ctx.moveTo(s*(r-2),c*(r-2));ctx.lineTo(s*inner,c*inner);
  }
  ctx.lineWidth=major?1.25:.8;ctx.strokeStyle=major?'#c4d3ce':'#c4d3ce88';ctx.stroke();
 }
 ctx.textAlign='center';ctx.textBaseline='middle';
 ctx.font=small?'800 9px monospace':'800 11px monospace';ctx.fillStyle='#f2a45f';
 ctx.fillText('N',0,-r+rim/2+1);
 if(!small){
  const label=r-rim/2;
  ctx.font='700 9px monospace';ctx.fillStyle='#c4d3ce';
  ctx.fillText('E',label,.5);ctx.fillText('S',0,label+.5);ctx.fillText('W',-label,.5);
 }
 ctx.restore();
}

function arrow(ctx,x,y,heading,size=9,viewport={}){
 const forward=mapHeadingVector(heading,viewport);
 ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(forward.x,-forward.y));ctx.beginPath();
 ctx.moveTo(0,-size);ctx.lineTo(size*.68,size*.72);ctx.lineTo(0,size*.36);ctx.lineTo(-size*.68,size*.72);ctx.closePath();
 ctx.fillStyle='#fff2dc';ctx.strokeStyle='#142b30';ctx.lineWidth=2;ctx.lineJoin='round';ctx.stroke();ctx.fill();ctx.restore();
}
function targetMarker(ctx,point,leg,{overview=false}={}){
 const radius=overview?11:10;
 if(point.clipped){
  ctx.save();ctx.translate(point.x,point.y);ctx.rotate(point.angle);ctx.beginPath();ctx.moveTo(18,0);ctx.lineTo(11,-4);ctx.lineTo(11,4);ctx.closePath();ctx.fillStyle='#ffd397';ctx.fill();ctx.restore();
 }
 ctx.lineWidth=1.5;circle(ctx,point.x,point.y,radius+2.5,'#142b30');circle(ctx,point.x,point.y,radius,'#f2a45f','#fff2dc');
 ctx.fillStyle='#142b30';ctx.font=`800 ${overview?12:11}px system-ui,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(leg),point.x,point.y+.3);
}
function scaleDistance(maximum){
 const exponent=10**Math.floor(Math.log10(maximum));
 return [5,2,1].map(n=>n*exponent).find(n=>n<=maximum)||exponent/2;
}
function decorations(ctx,viewport){
 const {width,height,scale}=viewport;
 ctx.save();ctx.lineJoin='round';ctx.lineCap='round';
 // Only the wide overview rotates; the north arrow follows that projection.
 ctx.fillStyle='#102b25';ctx.fillRect(9,9,24,37);
 ctx.fillStyle='#fff1d2';ctx.font='800 10px system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('N',21,17);
 ctx.save();ctx.translate(21,32);ctx.rotate(viewport.rotation||0);ctx.beginPath();ctx.moveTo(0,-7);ctx.lineTo(-5,6);ctx.lineTo(0,3);ctx.lineTo(5,6);ctx.closePath();ctx.fill();ctx.restore();
 const metres=scaleDistance(80/scale),length=metres*scale,x=13,y=height-14;
 ctx.fillStyle='#102b25';ctx.fillRect(x-5,y-22,length+10,29);
 ctx.strokeStyle='#ede1c7';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(x,y-4);ctx.lineTo(x,y);ctx.lineTo(x+length,y);ctx.lineTo(x+length,y-4);ctx.stroke();
 ctx.fillStyle='#ede1c7';ctx.font='600 10px system-ui,sans-serif';ctx.textAlign='left';ctx.fillText(`${metres>=1000?`${metres/1000} km`:`${metres} m`}`,x,y-12);
 ctx.restore();
}

function islandOutline(island,index,factor=1){
 // Major headlands use the harmonics in islandProfile. The 12 m contours
 // supply the smaller differences from sandbar cuts and shoulder grading.
 return Array.from({length:49},(_,i)=>{
  const a=i/48*TAU,r=1+.105*Math.sin(a*3+index*1.7)+.06*Math.sin(a*5-index)+.024*Math.sin(a*9+index);
  return {x:island.x+Math.cos(a)*island.rx*factor*r,z:island.z+Math.sin(a)*island.rz*factor*r};
 });
}
const SHORE_BANDS=ISLANDS.map((island,i)=>[islandOutline(island,i,1.12),islandOutline(island,i,1.03),islandOutline(island,i,.62)]);
const RIVER=Array.from({length:73},(_,i)=>({x:i*8-60,z:riverZ(i*8-60)}));
function coastalLandscape(ctx,viewport,compact){
 const {width,height,scale,centerX,centerZ}=viewport;
 ctx.fillStyle='#163947';ctx.fillRect(0,0,width,height);ctx.lineCap='round';ctx.lineJoin='round';
 const halfX=width/(2*scale),halfZ=height/(2*scale),topZ=centerZ-halfZ,bottomZ=centerZ+halfZ,coast=[];
 for(let i=0;i<=40;i++){const z=topZ+(bottomZ-topZ)*i/40;coast.push({x:shore(z),z});}
 path(ctx,[{x:Math.max(0,centerX+halfX),z:topZ},...coast,{x:Math.max(0,centerX+halfX),z:bottomZ}],viewport);ctx.closePath();ctx.fillStyle='#49554a';ctx.fill();
 path(ctx,coast,viewport);ctx.strokeStyle='#ad9973';ctx.lineWidth=Math.max(2,scale*10);ctx.stroke();
 for(const bar of SANDBARS){
  path(ctx,bar.points,viewport);ctx.strokeStyle='#356569';ctx.lineWidth=Math.max(3,scale*(bar.width+10));ctx.stroke();
  ctx.strokeStyle='#928361';ctx.lineWidth=Math.max(2,scale*bar.width);ctx.stroke();
 }
 for(const [reef,beach,land] of SHORE_BANDS){
  path(ctx,reef,viewport);ctx.closePath();ctx.fillStyle='#356569';ctx.fill();
  path(ctx,beach,viewport);ctx.closePath();ctx.fillStyle='#837457';ctx.fill();
  path(ctx,land,viewport);ctx.closePath();ctx.fillStyle='#486457';ctx.fill();
 }
 // Authored geometric markers stay legible without platform-specific icons.
 const wreck=projectMapPoint(BARGE_SITE,viewport),camp=projectMapPoint(COASTAL_CAMP,viewport);
 ctx.save();ctx.translate(wreck.x,wreck.y);ctx.rotate(-BARGE_SITE.yaw);ctx.fillStyle='#684b3c';ctx.strokeStyle='#cfac82';ctx.lineWidth=1;
 const beam=Math.max(2,Math.min(5,BARGE_SITE.width*scale/2)),length=Math.max(4,Math.min(11,BARGE_SITE.length*scale/2));
 ctx.beginPath();ctx.moveTo(-beam,-length);ctx.lineTo(beam,-length);ctx.lineTo(beam,length*.7);ctx.lineTo(0,length);ctx.lineTo(-beam,length*.7);ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
 if(!compact){ctx.beginPath();ctx.moveTo(camp.x-5,camp.y+4);ctx.lineTo(camp.x,camp.y-5);ctx.lineTo(camp.x+5,camp.y+4);ctx.closePath();ctx.fillStyle='#ddc899';ctx.fill();}
}
function landscape(ctx,viewport,overview,compact=false,coastal=false){
 if(coastal){coastalLandscape(ctx,viewport,compact);return;}
 const {width,height,scale,centerX,centerZ}=viewport;
 ctx.fillStyle='#294748';ctx.fillRect(0,0,width,height);
 ctx.lineCap='round';ctx.lineJoin='round';
 // Broad region tints give context without sampling the terrain each frame.
 const colors={beach:'#766044',dunes:'#92794c',grass:'#466047',river:'#41695d',snow:'#899591',mud:'#665343',volcanic:'#6c5550'};
 ctx.globalAlpha=.32;
 for(let i=1;i<LANDMARKS.length;i++){
  const a=LANDMARKS[i-1],b=LANDMARKS[i];ctx.strokeStyle=colors[b.biome];ctx.lineWidth=Math.max(18,scale*90);path(ctx,[a,b],viewport);ctx.stroke();
 }
 ctx.globalAlpha=1;
 const cos=Math.abs(Math.cos(viewport.rotation||0)),sin=Math.abs(Math.sin(viewport.rotation||0)),halfX=(width*cos+height*sin)/(2*scale),halfZ=(width*sin+height*cos)/(2*scale);
 const topZ=centerZ-halfZ,bottomZ=centerZ+halfZ,coast=[];
 for(let i=0;i<=40;i++){const z=topZ+(bottomZ-topZ)*i/40;coast.push({x:shore(z),z})}
 path(ctx,[{x:Math.min(-60,centerX-halfX),z:topZ},...coast,{x:Math.min(-60,centerX-halfX),z:bottomZ}],viewport);ctx.closePath();ctx.fillStyle='#163947';ctx.fill();
 path(ctx,coast,viewport);ctx.strokeStyle='#397177';ctx.lineWidth=Math.max(4,Math.min(14,scale*24));ctx.stroke();
 path(ctx,coast,viewport);ctx.strokeStyle='#ad9973';ctx.lineWidth=Math.max(2,Math.min(7,scale*10));ctx.stroke();
 path(ctx,RIVER,viewport);ctx.strokeStyle='#192f2c';ctx.lineWidth=Math.max(5,scale*16);ctx.stroke();ctx.strokeStyle='#77aeb9';ctx.lineWidth=Math.max(2.5,scale*9);ctx.stroke();
 const bridge=[{x:665,z:-500},{x:665,z:-440}];path(ctx,[{x:575,z:-470},{x:790,z:-470}],viewport);ctx.strokeStyle='#365b66';ctx.lineWidth=Math.max(4,scale*20);ctx.stroke();path(ctx,bridge,viewport);ctx.strokeStyle='#f1dfbd';ctx.lineWidth=Math.max(2,scale*5);ctx.stroke();
 for(const channel of LAVA_PATHS){
  path(ctx,channel,viewport);ctx.strokeStyle='#463630';ctx.lineWidth=Math.max(4,Math.min(10,scale*13));ctx.stroke();ctx.strokeStyle='#bd6a49';ctx.lineWidth=Math.max(2,Math.min(6,scale*8));ctx.stroke();
 }
 if(overview){
  const p=projectMapPoint(VOLCANO,viewport);ctx.fillStyle='#b16d53';ctx.beginPath();ctx.moveTo(p.x,p.y-12);ctx.lineTo(p.x-12,p.y+9);ctx.lineTo(p.x+12,p.y+9);ctx.closePath();ctx.fill();
  ctx.strokeStyle='#efaa76';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(p.x-3,p.y-6);ctx.lineTo(p.x,p.y-12);ctx.lineTo(p.x+4,p.y-5);ctx.stroke();
 }
}

function routeLine(ctx,viewport,progress,points=LANDMARKS,{coastal=false,forks=ROUTE_FORKS,small=false}={}){
 const alternatives=coastal||viewport.round?[]:[...BRANCH_PATHS,...forks.flatMap(f=>{const indices=Object.keys(f.options[1]?.replacements||{}).map(Number);return indices.length?[LANDMARKS.slice(f.at,Math.max(...indices)+2)]:[];})];
 for(const branch of alternatives){path(ctx,branch,viewport);ctx.setLineDash([4,5]);ctx.lineWidth=2;ctx.strokeStyle="#a1b8a0";ctx.stroke();ctx.setLineDash([])}
 const weight=small?1.65:viewport.round?2.25:3;
 path(ctx,points,viewport);ctx.lineWidth=weight*2.35;ctx.strokeStyle='#142b30';ctx.stroke();ctx.lineWidth=weight;ctx.strokeStyle='#decfad';ctx.stroke();
 if(progress.completed){path(ctx,points.slice(0,progress.completed+1),viewport);ctx.strokeStyle='#84d2bc';ctx.lineWidth=weight+.25;ctx.stroke()}
 if(progress.completed>=points.length-1)return;path(ctx,[points[progress.completed],points[progress.completed+1]],viewport);ctx.strokeStyle='#f2a45f';ctx.lineWidth=weight+1;ctx.stroke();
}

function dial(ctx,viewport,position,heading,route,progress,points,target,discovered,small){
 const {width,height}=viewport,player={x:width/2,y:height/2},radius=Math.min(width,height)/2;
 const size=small?7:10;
 const goal=clampMapMarker(projectMapPoint(target,viewport),viewport,small?16:28);
 const separation=Math.hypot(goal.x-player.x,goal.y-player.y);
 routeLine(ctx,viewport,progress,points,{small});
 if(!small){
  for(let i=1;i<points.length;i++){
   if(i===progress.nextLeg)continue;
   const p=projectMapPoint(points[i],viewport);
   if(Math.hypot(p.x-player.x,p.y-player.y)>radius-19)continue;
   ctx.lineWidth=1.5;circle(ctx,p.x,p.y,2.5,i<=progress.completed?'#84d2bc':'#fff2dc','#142b30');
  }
 }
 viewpointMarks(ctx,visibleViewpoints(viewport,position,route,discovered,goal,player));
 // A fine bearing line rejoins the next stop when exploring off the trail.
 // Avoid laying another stroke directly on top of the active route.
 if(!route.complete&&separation>size*2){
  const a=projectMapPoint(points[progress.completed],viewport),b=projectMapPoint(target,viewport);
  const cross=Math.abs((player.x-a.x)*(b.y-a.y)-(player.y-a.y)*(b.x-a.x));
  if(cross>5*Math.hypot(b.x-a.x,b.y-a.y)){
   ctx.strokeStyle='#fff2dcb0';ctx.lineWidth=1.25;ctx.setLineDash([1,4]);
   ctx.beginPath();ctx.moveTo(player.x,player.y);ctx.lineTo(goal.x,goal.y);ctx.stroke();ctx.setLineDash([]);
  }
 }
 if(small||separation<24){
  ctx.lineWidth=2;circle(ctx,goal.x,goal.y,4.7,'#f2a45f','#142b30');
  ctx.lineWidth=1;circle(ctx,goal.x,goal.y,4.2,'#f2a45f','#fff2dc');
 }else targetMarker(ctx,goal,target.leg||progress.nextLeg);
 // Show the exact driving orientation independently of the bearing to the flag.
 ctx.lineWidth=1;circle(ctx,player.x,player.y,size+1.5,'#142b30df','#d6f0e466');
 arrow(ctx,player.x,player.y,heading,size,viewport);
 dialScale(ctx,viewport,small);
}

function regionLabels(ctx,viewport,points=LANDMARKS,coastal=false,views=[]){
 ctx.font=`700 ${viewport.width<380?10:11}px system-ui,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';
 const regions=coastal?[...ISLANDS.map(p=>[p.name.toUpperCase(),p.x,p.z]),['OLD BARGE',BARGE_SITE.x,BARGE_SITE.z]]:REGIONS;
 // Keep optional viewpoint diamonds clear of regional labels and numbered gates.
 const bounds=views.map(({x,y})=>({x:x-7,y:y-7,width:14,height:14})),gates=points.slice(1).map(p=>projectMapPoint(p,viewport));
 for(const [name,x,z] of regions){
  const p=projectMapPoint({x,z},viewport),width=ctx.measureText(name).width+8,offsets=[[0,0]];
  for(const distance of [16,28,42,60,82,110])for(const [dx,dy] of [[1,0],[-1,0],[0,-1],[0,1],[.707,-.707],[-.707,.707],[.707,.707],[-.707,-.707]])offsets.push([dx*distance,dy*distance]);
  const candidates=offsets.map(([dx,dy])=>({x:clamp(p.x+dx-width/2,8,viewport.width-width-8),y:clamp(p.y+dy-8,8,viewport.height-24),width,height:16}));
  const box=candidates.find(b=>gates.every(gate=>Math.hypot(gate.x-clamp(gate.x,b.x,b.x+b.width),gate.y-clamp(gate.y,b.y,b.y+b.height))>16)&&bounds.every(other=>b.x+b.width+5<other.x||b.x>other.x+other.width+5||b.y+b.height+5<other.y||b.y>other.y+other.height+5))||candidates[0];
  bounds.push(box);
  const cx=box.x+box.width/2,cy=box.y+box.height/2;
  if(Math.hypot(cx-p.x,cy-p.y)>22){ctx.strokeStyle='#78917b';ctx.lineWidth=.75;ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(cx,cy);ctx.stroke()}
  ctx.fillStyle='#172f27';ctx.fillRect(box.x,box.y,box.width,box.height);ctx.fillStyle='#e1d2b3';ctx.fillText(name,cx,cy);
 }
 return bounds;
}

// A few gates sit close together around the ford. Move their numbered badges
// with short leader lines so each gate remains readable on a phone overview.
export function layoutOverviewGates(viewport,progress,target,regions=[],player=null,points=LANDMARKS){
 const occupied=[{x:target.x,y:target.y,r:14},...(player?[{x:player.x,y:player.y,r:13}]:[])],radius=9.5;
 const gates=points.slice(1).map((p,index)=>({point:projectMapPoint(p,viewport),leg:index+1,complete:index<progress.completed}));
 const layout=[];
 for(const gate of gates){
  if(gate.leg===progress.nextLeg)continue;
  const p=gate.point,offsets=[[0,0]];
  for(const distance of [15,24,34,44,60,78])for(const [x,y] of [[1,0],[-1,0],[0,1],[0,-1],[.707,.707],[-.707,-.707],[-.707,.707],[.707,-.707]])offsets.push([x*distance,y*distance]);
  const spot=offsets.map(([x,y])=>({x:p.x+x,y:p.y+y,r:radius})).find(v=>v.x>radius+4&&v.x<viewport.width-radius-4&&v.y>radius+4&&v.y<viewport.height-radius-4&&occupied.every(o=>Math.hypot(v.x-o.x,v.y-o.y)>v.r+o.r+2)&&regions.every(box=>Math.hypot(v.x-clamp(v.x,box.x,box.x+box.width),v.y-clamp(v.y,box.y,box.y+box.height))>radius+3))||{...p,r:radius};
  occupied.push(spot);layout.push({...gate,spot});
 }
 return layout;
}
function overviewGates(ctx,viewport,progress,target,regions,player,points=LANDMARKS){
 ctx.font='700 10px system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
 for(const gate of layoutOverviewGates(viewport,progress,target,regions,player,points)){
  const p=gate.point,spot=gate.spot,radius=spot.r;
  if(spot.x!==p.x||spot.y!==p.y){ctx.strokeStyle='#e2d1ad';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(spot.x,spot.y);ctx.stroke();circle(ctx,p.x,p.y,2,'#f1e2c1')}
  ctx.lineWidth=1.5;circle(ctx,spot.x,spot.y,radius,gate.complete?'#82c7a0':'#20382e',gate.complete?'#a9e3bc':'#b7ad8f');ctx.fillStyle=gate.complete?'#18362a':'#eee5d0';ctx.fillText(String(gate.leg),spot.x,spot.y+.3);
 }
}

export class ExpeditionMap{
 constructor(canvas,{overviewCanvas=null,storage=null,compact=()=>globalThis.matchMedia?.('(max-width:1050px) and (orientation:portrait)').matches??false}={}){
  this.compact=compact;this.contours=new Contours();this.overviewContours=new Contours();
  this.storage=storage;this.discovered=new Set();
  try{
   const ids=JSON.parse(storage?.getItem(SPOTS_KEY)||'[]');
   if(Array.isArray(ids))for(const spot of SCENIC_STOPS)if(ids.includes(spot.id))this.discovered.add(spot.id);
  }catch{/* Private browsing and blocked storage still allow exploration. */}
  this.canvas=canvas;this.overviewCanvas=overviewCanvas;this.surfaces=new Map();this.lastDraw=-Infinity;this.overviewVisible=false;
 }
 discover(position,route){
  for(const spot of stopsFor(route)){
   if(this.discovered.has(spot.id)||distance(position,spot)>9)continue;
   this.discovered.add(spot.id);
   try{this.storage?.setItem(SPOTS_KEY,JSON.stringify([...this.discovered]))}catch{}
   return spot;
  }
  return null;
 }
 vista(position,route){return stopsFor(route).find(s=>this.discovered.has(s.id)&&distance(position,s)<=12)}
 summary(position,route){
  const spots=stopsFor(route),found=spots.filter(s=>this.discovered.has(s.id));
  const prefix='Viewpoints '+found.length+' / '+spots.length+' · ';
  const here=this.vista(position,route);
  if(here)return prefix+here.name+' · Open Camera for a photo';
  const next=spots.filter(s=>!this.discovered.has(s.id)).sort((a,b)=>distance(a,position)-distance(b,position))[0];
  if(!next)return prefix+found.map(s=>s.name).join(' · ');
  const d=distance(next,position);
  if(d>78)return prefix+next.hint;
  const bearing=Math.atan2(next.x-position.x,position.z-next.z);
  const direction=['N','NE','E','SE','S','SW','W','NW'][(Math.round(bearing*4/Math.PI)+8)%8];
  return prefix+'Hidden view '+Math.round(d)+' m '+direction+' · '+next.hint;
 }
 prepare(canvas){
  if(!canvas)return null;
  // Read CSS dimensions, never the backing dimensions: DPR must not compound.
  const width=canvas.clientWidth,height=canvas.clientHeight;if(Math.min(width,height)<44)return null;
  const dpr=Math.max(1,globalThis.devicePixelRatio||1),pixelWidth=Math.round(width*dpr),pixelHeight=Math.round(height*dpr);
  let surface=this.surfaces.get(canvas);
  if(!surface){const ctx=canvas.getContext('2d');if(!ctx)return null;surface={ctx};this.surfaces.set(canvas,surface)}
  if(canvas.width!==pixelWidth)canvas.width=pixelWidth;
  if(canvas.height!==pixelHeight)canvas.height=pixelHeight;
  surface.ctx.setTransform(pixelWidth/width,0,0,pixelHeight/height,0,0);
  return {...surface,width,height};
 }
 draw(position,heading,route,{overview=false,force=false}={}){
  if(!finitePoint(position))return false;
  const now=globalThis.performance?.now?.()??Date.now();
  if(!force&&overview===this.overviewVisible&&now-this.lastDraw<1000/12)return false;
  const target=route.target();if(!finitePoint(target))return false;
  const progress=getMapProgress(route);let rendered=false;
  for(const [canvas,full] of [[this.canvas,false],...(overview?[[this.overviewCanvas,true]]:[])]){
   const surface=this.prepare(canvas);if(!surface)continue;
   const points=route.points||LANDMARKS,coastal=!!route.coastal,{ctx,width,height}=surface,viewport=createMapViewport(position,target,width,height,{overview:full,points,coastal});
   ctx.save();ctx.clearRect(0,0,width,height);
   if(!full){
    const diameter=Math.min(width,height),small=diameter<136||this.compact();
    ctx.beginPath();ctx.arc(width/2,height/2,diameter/2,0,TAU);ctx.clip();
    landscape(ctx,viewport,false,small,coastal);
    this.contours.draw(ctx,viewport);
    dial(ctx,viewport,position,Number.isFinite(heading)?heading:0,route,progress,points,target,this.discovered,small);
    ctx.restore();rendered=true;continue;
   }
   landscape(ctx,viewport,true,false,coastal);
   this.overviewContours.draw(ctx,viewport);
   routeLine(ctx,viewport,progress,points,{coastal,forks:route.forks||ROUTE_FORKS});
   const goal=clampMapMarker(projectMapPoint(target,viewport),viewport,24),player=clampMapMarker(projectMapPoint(position,viewport),viewport,17);
   const views=visibleViewpoints(viewport,position,route,this.discovered,goal,player);
   const regions=regionLabels(ctx,viewport,points,coastal,views);overviewGates(ctx,viewport,progress,goal,regions,player,points);
   viewpointMarks(ctx,views);
   decorations(ctx,viewport);targetMarker(ctx,goal,target.leg||progress.nextLeg,{overview:true});
   circle(ctx,player.x,player.y,12,'#142b30df');arrow(ctx,player.x,player.y,Number.isFinite(heading)?heading:0,10,viewport);
   ctx.restore();rendered=true;
  }
  if(rendered){this.lastDraw=now;this.overviewVisible=overview}return rendered;
 }
}
