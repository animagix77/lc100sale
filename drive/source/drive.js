import {AdaptiveQuality,StreamingBudget,readGraphicsMode} from './adaptive-quality.mjs';
import {createDrivingPreferences,createTrailAdviceReader} from './driving-preferences.mjs';
import {createEnvironmentLighting} from './environment-lighting.mjs';
import {createSunScattering} from './sun-scattering.mjs';
import {streamLookahead} from './stream-lookahead.mjs';
import {routeWarmup,primeRouteShadows} from './scene-warmup.mjs';
import {MobileCameraFrame,observeMobileCameraWindow} from './mobile-camera-frame.mjs';
import {contactShading} from './contact-shading.mjs';
import {loadGroundTextures,applyStoneSurface} from './ground-materials.mjs';
import {syncVehicleTransform} from './vehicle-transform.mjs';
import {canyonAmbience} from './canyon-rapids.mjs';
import {CanyonBridgeView} from './canyon-bridge-view.mjs';
import {OpeningCinematic} from './opening-cinematic.mjs';
import {RearAxleView,FordDepthMarkers} from './expedition-details.mjs';
import {CampState,campPlacement} from './camp.mjs';
import {CampView} from './camp-view.mjs';
import {CampCamera} from './camp-camera.mjs';
import {JourneyRoutePrompts,createJourneyUI,readJourney,saveJourney,campReadiness} from './journey-ui.mjs';
import {LavaRecovery} from './lava-recovery.mjs';
import {VehicleFire} from './vehicle-fire.mjs';
import {VehicleDamage,DAMAGE_PANELS} from './vehicle-damage.mjs';
import {VehicleDamageView} from './vehicle-damage-view.mjs';
import {DrivingMessages,setMessageText} from './driving-messages.mjs';
import {TrailHintDisplay} from './trail-hint-display.mjs';
import {LoosePebbles} from './loose-pebbles.mjs';
import {puddleAt,puddleHeight} from './mud-puddles.mjs';
import {MudPuddles} from './puddle-view.mjs';
import {OceanRecovery,expeditionRecoveryPose} from './ocean-recovery.mjs';
import {TrailNarrator} from './trail-narrator.mjs';
import {TrailCoach} from './trail-coach.mjs';
import {lavaCrossingProfile} from './lava-crossing.mjs';
import {VehicleWetness} from './vehicle-wetness.mjs';
import {RoadsideStories} from './roadside-view.mjs';
import {StuckRecovery} from './unstuck.mjs';
import {RolloverRecovery,checkpointPose} from './rollover.mjs';
import {LavaAtmosphere} from './lava-atmosphere.mjs';
import {bloom} from 'three/addons/tsl/display/BloomNode.js';
import {LavaCrossingView} from './lava-crossing-view.mjs';
import {MeadowWildlife} from './meadow-wildlife.mjs';
import {VolcanoHazards} from './volcano-hazards.mjs';
import {LANDMARKS,BIOMES,LOOP_LENGTH,VOLCANO,routeSample,biomeWeather,riverZ,waterExists} from './expedition.mjs';
import {ExpeditionMap} from './expedition-map.mjs';
import {MountainDetails} from './mountain-details.mjs';
import {VolcanoView} from './volcano-view.mjs';
import {RiverView} from './river-view.mjs';
import {CoastalAtmosphere} from './coastal-atmosphere.mjs';
import {VehicleSnow} from './vehicle-snow.mjs';
import {VehicleLights} from './vehicle-lights.mjs';
import {WeatherView} from './weather-view.mjs';
import {createWeatherUI} from './weather-ui.mjs';
import {createDriveIntro} from './drive-intro.mjs';
import {createPauseMenu} from './pause-menu.mjs';
import {createHudMenu,createInstruments} from './hud-menu.mjs';
import {PanelPause} from './panel-pause.mjs';
import {PowerAntenna} from './antenna.mjs';
import {createMusic} from './music.mjs';
import {createKeyboardControls,drivingInput} from './keyboard.mjs';
import {CameraOrbit} from './camera-orbit.mjs';
import {ChaseCamera,createTrailCamera} from './chase-camera.mjs';
import {createTouchCamera} from './touch-camera.mjs';
import {ImpactShake} from './impact-shake.mjs';
import {createTouchControls} from './touch-controls.mjs';
import {createSound} from './sound.mjs';
import * as THREE from 'three/webgpu';
import {positionLocal,mix,color,smoothstep,pass,renderOutput} from 'three/tsl';
import {fxaa} from 'three/addons/tsl/display/FXAANode.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {mergeRigid} from './vehicle-batching.mjs';
import {Recovery} from './recovery.mjs';
import {RecoveryView} from './recovery-view.mjs';
import {RANGES} from './drivetrain.mjs';
import {fitTyreVisual} from './tyre-fit.mjs';
import {DrivePhysics,wheelLayout,RAPIER} from './physics.mjs';
import {SandField,baseHeight,shore,smooth,clamp,surfaceAt} from './terrain.mjs';
import {TerrainView} from './terrain-view.mjs';
import {Ocean} from './ocean.mjs';
import {WaterFlow} from './water-flow.mjs';
import {WaypointRoute} from './waypoints.mjs';
import {WaypointView} from './waypoint-view.mjs';
import {BeachObstacles} from './obstacles.mjs';
import {SunsetClouds} from './clouds.mjs';
import {BeachLife} from './beach-life.mjs';
import {IslandScenery} from './island-scenery.mjs';
import {SurfaceEffects} from './surface-effects.mjs';
import {createWheelWaterState,sampleWheelWater} from './wheel-water.mjs';
const previewMode=new URLSearchParams(location.search).get('preview')==='1';
if(previewMode)document.documentElement.classList.add('preview-mode');
let previewActive=false;
const embedded=parent!==window&&new URLSearchParams(location.search).get('showcase')==='1';
let showcase=embedded&&!window.frameElement?.closest('dialog')?.open,showcaseVisible=false,previewAt=-Infinity;
if(showcase)document.documentElement.classList.add('showcase');
const $=id=>document.getElementById(id),canvas=$('view'),mobile=matchMedia('(pointer:coarse)').matches||(embedded&&window.frameElement?parent.innerWidth:innerWidth)<700,reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
if(parent!==window)$('exit').hidden=true;
const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(48,innerWidth/innerHeight,.1,1500),field=new SandField();
let materialQueue,environmentLighting,sunScattering,contactShade,groundTextures,renderer,scenePass,renderPipeline,plainPipeline,glowPipeline,lavaBloom,plainOutput,glowOutput,bloomActive=false,physics,bridgeView,terrain,obstacles,hazards,pebbles,truck,antenna,vehicleLights,vehicleSnow,vehicleWetness,recovery,recoveryView,wheels=[],paused=false,loaded=false,dead=false,last=0,accumulator=0,elapsed=0,frameCount=0,cruise=false,started=false,waterCenter=Infinity;
const messages=new DrivingMessages();
let graphicsStorage;try{graphicsStorage=localStorage;}catch{}
const quality=new AdaptiveQuality({mobile,pixelRatio:devicePixelRatio,storage:graphicsStorage,mode:readGraphicsMode(graphicsStorage),onChange:ratio=>{if(!renderer)return;renderer.setPixelRatio(previewMode?1:ratio);renderer.setSize(innerWidth,innerHeight);canvas.dataset.renderScale=ratio.toFixed(2);if(loaded&&paused)drawScene();}});
const streamBudget=new StreamingBudget({milliseconds:mobile?4.2:4.8});
const mobileFrame=new MobileCameraFrame();
let mobileWindow;
const cameraOrbit=new CameraOrbit(),chaseCamera=new ChaseCamera(),impactShake=new ImpactShake({reduced:reduced||previewMode});
const keys=new Set(),q=new THREE.Quaternion();
// Each open utility panel owns the pause it acquired. Explicit pause, blur and
// visibility changes revoke that intent before closing panels silently.
const drivingPanelClosers=new Map();
const panelPause=new PanelPause({isPaused:()=>paused,onPause:()=>setPaused(true,{menu:false,panel:true}),onResume:()=>setPaused(false,{menu:false,panel:true}),onHold:()=>setPaused(true,{panel:true})});
function setPanelOpen(id,open){
 if(open){panelPause.open(id);for(const [other,close] of drivingPanelClosers)if(other!==id)close({focus:false});}
 else panelPause.close(id);
}
function closeDrivingPanels(){panelPause.clear();for(const close of drivingPanelClosers.values())close({focus:false,notify:false});}
const soundtrack=previewMode?{pause(){},dispose(){}}:createMusic($('music'),()=>canvas.focus({preventScroll:true}),{onPanelChange:open=>setPanelOpen('radio',open),onPower:on=>{antenna?.power(on,{speed:physics?.speed??0,recovering:!!recovery?.pending||recovery?.state!=='roof'});if(on)say('Rusty: Raising the antenna. A three-second flex from 2004.',{mobile:'quiet'})}});
drivingPanelClosers.set('radio',options=>soundtrack.closePanel?.(options));
const audio=previewMode?{pause(){},update(){},mechanical(){},dispose(){}}:createSound($('sound'),()=>canvas.focus({preventScroll:true}),(on,load)=>soundtrack.setEffectsMix(on,load));
if(!previewMode)audio.pause(true);
function openingFinished(){keys.clear();touchControls.reset();touchCamera.reset();respawnBrake=.55;accumulator=0;cameraOrbit.reset();weatherView.resetMotion(camera);last=performance.now();canvas.focus({preventScroll:true});say(continuingJourney?route.complete?`Welcome back to ${route.camp.name}. Your shelter and route choices are saved.`:'Welcome back. Continuing from '+route.checkpoint().name+'.':$('quip').textContent,{mobile:'quiet'});showRouteChoice(true);if(route.complete&&campNear())journeyUI?.open();}
const opening=previewMode?null:new OpeningCinematic({camera,onFinish:openingFinished});
let continuingJourney=false;
function playOpening(resumed=false){
 mobileFrame.restore(camera);
 continuingJourney=resumed;started=true;setPaused(false);
 // The film suspends sync(): apply a reset before freezing its subject in place.
 const origin={...physics.origin},{local}=syncVehiclePose();
 if(!resumed)camera.lookAt(local.x,local.y+.65,local.z);
 recoveryView?.update();
 expeditionWeather(physics.position());weatherView.update(10,camera,local,renderer);environmentLighting?.update(weatherView.state,10);sunScattering?.update(weatherView.state,10);vehicleSnow?.update(10,weatherView.state);vehicleLights?.update(1,weatherView.state.altitude,physics.lighting,weatherView.state);
 if(!opening?.start({anchor:local,forward:physics.forward(),resumed,reduced,heightAt:(x,z)=>field.height(x+origin.x,z+origin.z),waterAt:(x,z)=>sampleWaterHeight(x+origin.x,z+origin.z,elapsed)}))openingFinished();
}
const pauseMenu=createPauseMenu($('paused'),{onResume:()=>setPaused(false),onRestart:startNewExpedition});
const oceanRecovery=new OceanRecovery(),trailNarrator=new TrailNarrator();
const trailCoach=new TrailCoach(),trailHintDisplay=new TrailHintDisplay({onExpire:id=>trailCoach.dismiss(id)});let trailHint=null,trailHintKey='',trailSampleAt=-Infinity;
let roadsideBrakeNotice=-Infinity;
let trailReading={gradeAhead:0,gradeCurrent:0,rocky:0};
const unstuck=new StuckRecovery();let unstuckResets=0;
const lavaRecovery=new LavaRecovery(),vehicleFire=new VehicleFire(scene,{mobile,reduced});
const rollover=new RolloverRecovery();let respawnBrake=0,rolloverResets=0;
const routePrompts=new JourneyRoutePrompts();
function showRouteChoice(opening=false){if(previewMode)return;const fork=routePrompts.take(route,{opening});if(fork)journeyUI?.open({forkId:fork.id});}
const route=new WaypointRoute(),waypointView=new WaypointView(scene,route,field,{reduced});
let rearAxle;const fordMarkers=new FordDepthMarkers(scene);
const camp=new CampState(),campView=new CampView(scene,field,{reduced}),campCamera=new CampCamera();let campCollider=null,hintExpanded=null,hintSince=0,campArrivalPending=false;
const candidateJourney=previewMode?null:readJourney();
const savedJourney=candidateJourney&&route.restore(candidateJourney.route)?candidateJourney:null;
const damage=new VehicleDamage();
let damageView;
damage.restore(savedJourney?.damage);
const panelNames={
 hood:'Hood',tailgate:'Lower tailgate',leftFrontDoor:'Left front door',rightFrontDoor:'Right front door',
 leftRearDoor:'Left rear door',rightRearDoor:'Right rear door'
};
function applyPanelImpacts(){
 if(!physics.damageEvents.length)return;
 let changed=false,notice,crushImpact;
 if(!previewMode)for(const event of physics.damageEvents){
  const hit=damage.hit(event);
  if(!hit)continue;
  changed=true;
  if(hit.crushed){
   notice=hit;
   if(!crushImpact||event.severity>crushImpact.energy)crushImpact={crash:true,crushed:true,energy:event.severity,pan:clamp(event.point.x*.65,-.7,.7)};
   continue;
  }
  if(!notice?.crushed&&hit.changedStage&&notice?.stage!=='unlatched')notice=hit;
 }
 physics.damageEvents.length=0;
 if(changed)persistJourney();
 if(notice?.crushed){
  say(damage.peakCrush>=65?'Rusty: Body shop says totaled. Land Cruiser says what’s next?':'Rusty: That panel used to be straight. Still drives.');
 }else if(notice){
  const condition=notice.stage==='loose'?'latch is loose':'came unlatched';
  say(`${panelNames[notice.panel]} ${condition}. Stop and secure it in Pause.`);
 }
 return crushImpact;
}
function parkedForPanelRepair(){
 const velocity=physics.rb.linvel();
 return Math.hypot(velocity.x,velocity.z)<.8 && physics.tyres.filter(t=>t.contact).length>=2;
}
function showPanelRepair(){
 const affected=DAMAGE_PANELS.filter(id=>damage.stage(id)!=='secure');
 $('panel-repair').hidden=!affected.length&&!damage.peakCrush;
 if(!affected.length&&!damage.peakCrush)return;
 $('secure-panels').textContent=damage.peakCrush?'Straighten body and secure panels':'Secure panels';
 const parked=parkedForPanelRepair();
 const summary=(damage.peakCrush?'Crushed bodywork. Engine still running. ':'')+affected.map(id=>`${panelNames[id]} (${damage.stage(id)})`).join(', ');
 $('panel-condition').textContent=parked?summary:summary+'. Stop the truck on the ground to secure the panels.';
 $('secure-panels').disabled=!parked;
}
$('secure-panels').addEventListener('click',()=>{
 if(!$('paused').open||!damage.hasDamage||!parkedForPanelRepair())return;
 const hadCrush=damage.peakCrush>0;
 damage.reset();damageView.reset();vehicleFire.clear();persistJourney();showPanelRepair();
 drawScene();$('resume').focus({preventScroll:true});
 say(hadCrush?'Body straightened. Doors latched. Back on the trail.':'Panels secured. Back on the trail.');
});
camp.setSite(route.camp);if(savedJourney)camp.restore(savedJourney.camp);
const intro=previewMode?null:createDriveIntro($('drive-intro'),$('intro-start'),{savedCheckpoint:savedJourney?route.checkpoint().name:null,onStart:startNewExpedition,onContinue:()=>playOpening(true),onExit:exit});
function startNewExpedition(){
 // A new driver already has the settled truck and the beach colliders
 // prepared by init(). A restart or a different save still needs a reset.
 if(!started&&!savedJourney){
  physics.marks.length=0;persistJourney();playOpening(false);return;
 }
 field.resetWeather();damage.reset();routePrompts.reset();route.next=route.passed=0;
 route.choices={};route.resetTracking();route.revision++;
 camp.tent=null;camp.fire=false;camp.cancel();campCamera.leave();campArrivalPending=false;
 updateCampCollider();persistJourney();reset(false);
 for(let i=0;i<240;i++)physics.step(1/120,{turn:0,brake:true});
 physics.rb.setLinvel({x:0,y:0,z:0},true);physics.rb.setAngvel({x:0,y:0,z:0},true);
 physics.speed=0;physics.marks.length=0;physics.soundEvents.length=0;physics.damageEvents.length=0;
 playOpening(false);
}
function persistJourney(){if(!previewMode&&!saveJourney(route,camp,damage))say('This browser could not save your expedition for your next visit.');}
function campNear(){const p=physics.position();return route.complete&&Math.hypot(p.x-route.camp.x,p.z-route.camp.z)<30;}
function enterCampView(){if(!campNear())return;cancelCruise();keys.clear();touchControls.reset();touchCamera.reset();cameraOrbit.reset();trailCamera?.select("chase");campCamera.enter(camera,physics.origin);$('game').classList.add('camp-resting');}
function campBlocked(x,y,z){let hit=false;physics.world.intersectionsWithShape({x:x-physics.origin.x,y:y+1,z:z-physics.origin.z},{x:0,y:0,z:0,w:1},new RAPIER.Cuboid(2.3,.9,2.3),c=>{if(obstacles?.has(c))hit=true;return !hit});return hit;}
function updateCampCollider(){if(campCollider){physics.world.removeCollider(campCollider,true);campCollider=null}if(camp.tent){const p=camp.tent;campCollider=physics.world.createCollider(RAPIER.ColliderDesc.cuboid(1.8,.95,1.8).setTranslation(p.x-physics.origin.x,p.y+.95,p.z-physics.origin.z).setRotation({x:0,y:Math.sin(p.yaw/2),z:0,w:Math.cos(p.yaw/2)}).setFriction(.6));}}
function refreshCampScene(){campView.update(camp,physics.origin,elapsed);journeyUI?.update(physics);drawScene();}
function reopenCampMenu(){campCamera.leave();$('game').classList.remove('camp-placing');refreshCampScene();journeyUI?.open();}
function beginCampPlacement(){if(!campNear()||Math.abs(physics.speed)>1){say(`Park in the ${route.camp.name} clearing before pitching your shelter.`);return}cancelCruise();keys.clear();touchControls.reset();camp.begin(camp.tent?{...camp.tent}:{x:route.camp.x+7,z:route.camp.z+3,yaw:0});}
const journeyUI=previewMode?null:createJourneyUI({route,camp,onCampView:enterCampView,onDrive:()=>{campCamera.leave();canvas.focus({preventScroll:true});},onPause:()=>setPaused(true,{menu:false}),onResume:resume=>setPaused(!resume),context:()=>({paused:panelPause.underlyingPaused,camp:campReadiness({name:route.camp.name,complete:route.complete,distance:Math.hypot(physics.position().x-route.camp.x,physics.position().z-route.camp.z),speed:physics.speed,tent:!!camp.tent,fire:camp.fire})}),onSave:()=>{camp.setSite(route.camp);persistJourney();waypointView.key='';if(loaded)mapDraw(physics.position(),true)},onPlace:beginCampPlacement,onConfirm:()=>{camp.result=campPlacement(camp.candidate,{site:route.camp,heightAt:(x,z)=>field.height(x,z),waterAt:(x,z)=>sampleWaterHeight(x,z,elapsed),vehicle:physics.position(),obstructed:campBlocked});if(campNear()&&camp.confirm()){updateCampCollider();persistJourney();say('Shelter pitched. The fire ring is ready when you are.');reopenCampMenu();}},onCancel:()=>{camp.cancel();reopenCampMenu();},onRotate:()=>{if(camp.candidate)camp.candidate.yaw+=Math.PI/6;},onFire:()=>{if(!campNear()){say(`Return to ${route.camp.name} to tend the fire.`);return}camp.fire=!camp.fire;persistJourney();refreshCampScene();},onCamera:()=>trailCamera?.open(),onRestart:startNewExpedition});
const campRay=new THREE.Raycaster();
canvas.addEventListener('pointerdown',event=>{if(!camp.placing||paused)return;const rect=canvas.getBoundingClientRect();campRay.setFromCamera(new THREE.Vector2((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1),camera);for(let d=1;d<100;d+=.25){const point=campRay.ray.at(d,new THREE.Vector3());const x=point.x+physics.origin.x,z=point.z+physics.origin.z;if(point.y<=field.height(x,z)){camp.candidate={x,z,yaw:camp.candidate.yaw};break}}});
const expeditionMap=new ExpeditionMap($('map'),{overviewCanvas:$('route-map'),storage:graphicsStorage}),mapDialog=$('route-dialog');let resumeAfterMap=false;
const touchControls=createTouchControls({joystick:$('joystick'),knob:$('joystick-knob'),ebrake:$('ebrake'),accelerator:$('accelerator'),serviceBrake:$('service-brake'),enabled:()=>loaded&&started&&!paused&&!previewMode&&!mapDialog.open&&!camp.placing,onChange:state=>{if(state.gas||state.reverse||state.brake||state.handbrake)cancelCruise()}}),touch=touchControls.state;
const touchCamera=createTouchCamera({canvas,orbit:cameraOrbit,enabled:()=>loaded&&started&&!paused&&!previewMode&&!mapDialog.open&&!camp.placing,onDrag:()=>{if(trailCamera?.wheel)trailCamera.select('chase');canvas.focus({preventScroll:true});if(antenna)antenna.shot=false;}});
const trailCamera=previewMode?null:createTrailCamera({
 canvas,camera,field,
 ready:()=>loaded&&started&&!paused&&!opening?.active&&!mapDialog.open&&!camp.placing&&!journeyUI?.dialog.open,
 pause:value=>setPaused(value,{menu:false}),
 beforePhoto:()=>{mobileFrame.restore(camera);antenna?.restore(camera);},
 sceneInfo:()=>({physics,sky,sun,vista:expeditionMap.vista(physics.position(),route)}),
 draw:()=>drawScene(),
 change:()=>{campCamera.leave();cameraOrbit.reset();if(antenna){antenna.shot=false;antenna.blend=0;}}
});
const instruments=previewMode?null:createInstruments();
const hudMenu=createHudMenu($('hud-menu'),$('hud-options'),{onOpen:()=>setPanelOpen('hud',true),onClose:()=>setPanelOpen('hud',false)});
drivingPanelClosers.set('hud',options=>hudMenu.close(options));
const drivingPreferences=previewMode?null:createDrivingPreferences({controls:touchControls,qualityMode:quality.mode,onQuality:mode=>quality.setMode(mode),onOpen:()=>setPanelOpen('settings',true),onClose:()=>setPanelOpen('settings',false)});
const adviceReader=previewMode?null:createTrailAdviceReader({onOpen:()=>setPanelOpen('advice',true),onClose:()=>setPanelOpen('advice',false)});
drivingPanelClosers.set('settings',options=>drivingPreferences?.close(options));
drivingPanelClosers.set('advice',options=>adviceReader?.close(options));
const drivingMessage = $('quip');
function showDrivingMessage() {
 const changed=setMessageText(drivingMessage,messages.text);
 drivingMessage.hidden=false;
 if(changed&&!reduced)drivingMessage.animate([{opacity:.2,transform:'translateY(5px)'},{opacity:1,transform:'translateY(0)'}],{duration:240,easing:'ease-out'});
 drivingMessage.dataset.mobile = messages.mobile;
}
function say(text, options) {
 if (messages.say(text, elapsed, options)) showDrivingMessage();
}
function updateDrivingMessage() {
 if (messages.update(elapsed)) showDrivingMessage();
 else if (elapsed >= messages.until && !drivingMessage.hidden && document.activeElement!==drivingMessage) {
  drivingMessage.hidden=true;
  drivingMessage.dataset.mobile = 'quiet';
 }
}
const tipChip = $('trail-tip-chip');
const tipLabels = {
 'low-range':'4LO tip',
 'center-lock':'Diff lock tip',
 'traction-boards':'Recovery tip',
 'boards-ready':'Boards tip',
 'difficult-ground':'Steep trail tip'
};
tipChip.addEventListener('click', () => {
 if (!trailHint || !adviceReader) return;
 const hint = trailHint;
 adviceReader.open(hint);
 trailCoach.dismiss(hint.id);
 trailHintDisplay.clear();
 showTrailHint(null);
});
function shiftInput(){const {gas,reverse,cruise:cruising}=drivingInput(keys,touch,cruise);return {gas,reverse,cruise:cruising}}
function showTrailHint(hint){
 const changed=trailHint?.id!==hint?.id,key=hint?`${hint.id}|${hint.title}|${hint.body}|${hint.targets.join(",")}`:'';trailHint=hint;
 if(key===trailHintKey)return;trailHintKey=key;if(changed){hintSince=elapsed;hintExpanded=null;}
 const panel=$('trail-tip');if(!hint&&(panel.contains(document.activeElement)||document.activeElement===tipChip))canvas.focus({preventScroll:true});panel.hidden=!hint;$('game').classList.toggle('has-trail-tip',!!hint);
 tipChip.hidden = !hint;
 if (hint && changed) tipChip.textContent = tipLabels[hint.id] || 'Trail tip';
 canvas.dataset.trailHint=hint?.id||'';
 if(hint){const titleChanged=setMessageText($('trail-tip-title'),hint.title,{resetScroll:false}),bodyChanged=setMessageText($('trail-tip-body'),hint.body,{resetScroll:false});if(changed||titleChanged||bodyChanged)panel.scrollTop=0;}
 const targets=new Set(hint?.targets||[]);
 document.querySelector('button[data-range="LO"]').classList.toggle('suggested-control',targets.has('range'));
 $('center-lock').classList.toggle('suggested-control',targets.has('lock'));
 $('recover').classList.toggle('suggested-control',targets.has('boards'));
}
$('trail-tip-title').setAttribute('tabindex','0');$('trail-tip-title').setAttribute('role','button');
let hintActionKey='';
function syncHintAction(){const title=$('trail-tip-title'),reader=!!mobileWindow?.current.enabled,key=`${reader}|${$('trail-tip').classList.contains('hint-compact')}|${title.textContent}`;if(key===hintActionKey)return;hintActionKey=key;title.setAttribute('aria-label',reader?`${title.textContent}. Read full advice`:`${title.textContent}. Expand or collapse driving advice`);if(reader){title.setAttribute('aria-haspopup','dialog');title.setAttribute('aria-controls','advice-dialog');title.removeAttribute('aria-expanded');}else{title.removeAttribute('aria-haspopup');title.removeAttribute('aria-controls');title.setAttribute('aria-expanded',String(!$('trail-tip').classList.contains('hint-compact')));}}
function toggleHint(){if(mobileWindow?.current.enabled&&adviceReader){adviceReader.open({title:$('trail-tip-title').textContent,body:$('trail-tip-body').textContent});return;}hintExpanded=$('trail-tip').classList.contains('hint-compact');if(hintExpanded)$('trail-tip').scrollTop=0;}
$('trail-tip-title').addEventListener('click',toggleHint);$('trail-tip-title').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggleHint();}});
$('trail-tip-dismiss').addEventListener('click',()=>{trailCoach.dismiss(trailHintDisplay.hint?.id);trailHintDisplay.clear();showTrailHint(null);canvas.focus({preventScroll:true})});
function updateTrailHint(dt,p,f,contacts,maxSlip,region){
 const blocked=previewMode||!started||paused||lavaRecovery.burning||physics.roadsideSafety.active||antenna?.holding||!$('radio-panel').hidden||!$('weather-panel').hidden;
 if(!blocked&&elapsed>=trailSampleAt){
  // Sample a short approach, not every frame or the whole route. Local bumps
  // are filtered by the coach's sustained-grade threshold and hysteresis.
  trailSampleAt=elapsed+.25;const length=Math.hypot(f.x,f.z)||1,dx=f.x/length,dz=f.z/length;
  const near={x:p.x+dx*2,z:p.z+dz*2},ahead={x:p.x+dx*8,z:p.z+dz*8};
  const h0=field.height(p.x,p.z),h2=field.height(near.x,near.z),h8=field.height(ahead.x,ahead.z);
  const approach=surfaceAt(ahead.x,ahead.z),lava=lavaCrossingProfile(ahead.x,ahead.z);
  trailReading={gradeCurrent:(h2-h0)/2,gradeAhead:(h8-h2)/6,
   rocky:Math.max(region.river*region.trail,approach.river*approach.trail,(lava?.causeway||0)*(lava?.influence||0))};
 }
 const candidate=trailCoach.update(dt,{...trailReading,...shiftInput(),speed:physics.speed,range:physics.range,
  centerLocked:physics.centerLocked,slip:maxSlip,stuck:physics.stuck||unstuck.visible,
  recoveryState:recovery?.state,grounded:contacts>0||(unstuck.visible&&Math.abs(physics.rb.linvel().y)<.3),blocked});
 showTrailHint(trailHintDisplay.update(candidate,dt,{blocked,range:physics.range,centerLocked:physics.centerLocked,recoveryState:recovery?.pending?'deploying':recovery?.state}));
}

function chooseRange(range){if(!loaded||paused||previewMode)return;const previous=physics.range;if(!physics.setRange(range,shiftInput())){say('Rusty: Lift off the gas and turn off cruise to change range. Gravity can keep doing its thing.');return}if(range!==previous)audio.mechanical('range',{rate:range==='LO'?.88:1.10});cancelCruise();document.querySelectorAll('button[data-range]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.range===range)));$('range-note').textContent=range==='LO'?'LOW SPEED · MORE TORQUE':'HIGH RANGE · CRUISING';$('cruise').title=range==='LO'?'Gentle crawl at about 3 mph':'Gentle cruise at about 8 mph';say(range==='LO'?'Rusty: Low range. More grunt. Less hurry. Soft sand still gets a vote.':'Rusty: High range. Back to beach speed.',{mobile:'quiet'});canvas.focus({preventScroll:true})}
for(const b of document.querySelectorAll('button[data-range]'))b.addEventListener('click',()=>chooseRange(b.dataset.range));
function toggleCenterLock(){
 if(!loaded||paused||previewMode)return;
 const locked=!physics.centerLocked;
 if(!physics.setCenterLock(locked,shiftInput())){say('Rusty: Lift off the gas and turn off cruise to switch the center lock. Rolling is fine.');canvas.focus({preventScroll:true});return;}
 audio.mechanical('lock',{rate:locked?.92:1.12});
 cancelCruise();$('center-lock').setAttribute('aria-pressed',String(locked));
 say(locked?'Rusty: Front and rear now working together. Someone in this vehicle should.':'Rusty: Center unlocked. A little less argument in the corners.',{mobile:'quiet'});canvas.focus({preventScroll:true});
}
$('center-lock').addEventListener('click',toggleCenterLock);
let recoveryNoticeUntil=0,recoveryNoticeKey='';
function syncRecoveryNotice(){
 const key=recovery?.result||'',panel=$('recovery-status');
 const text={bridge:'Boards need firm ground. Cross to a bank, or return to the last checkpoint.',braking:'Braking to place boards…',ok:'Placing four boards…',placing:'Placing four boards…',ready:physics.range==='LO'?'Boards down. Ease forward in 4LO.':'Boards down. Select 4LO and ease forward.',tilted:'Truck too tilted. Return to your checkpoint.',unsettled:'Couldn’t settle. Brake or reposition, then tap Boards.',packing:'Packing the boards…',packed:'Boards back on the roof.',already:'Boards are being placed or packed.'}[key]||'';
 if(key!==recoveryNoticeKey){
  if(key==='ready')audio.mechanical('boardsDown');
  if(key==='packed')audio.mechanical('boardsPacked');
  recoveryNoticeKey=key;recoveryNoticeUntil=elapsed+30;}
 if(panel.textContent!==text)setMessageText(panel,text);
 panel.hidden=!text||(!recovery?.pending&&recovery?.state!=='deploying'&&elapsed>=recoveryNoticeUntil);
}
function deployBoards(){
 if(!loaded||paused||lavaRecovery.burning)return;
 cancelCruise();keys.clear();touchControls.reset();
 const result=recovery.request();recoveryNoticeKey='';
 if(result==='ok'||result==='braking'){unstuck.dismiss();showUnstuck(false);say(result==='braking'?'Rusty: Braking for the boards. We’ll place them as soon as the truck slows.':'Rusty: Placing four boards. Select 4LO, lock the center and ease forward once they’re down.');}
 else if(result==='bridge')say('Boards need firm ground. Cross to a bank, or return to the last checkpoint.');
 else if(result==='tilted')say('Rusty: The truck is too tilted for boards. Return to the last checkpoint.');
 syncRecoveryNotice();canvas.focus({preventScroll:true});
}
$('recover').addEventListener('click',deployBoards);
function showUnstuck(visible){
 const panel=$('unstuck-help');
 if(panel.hidden===!visible)return;
 const focused=panel.contains(document.activeElement);
 panel.hidden=!visible;
 if(!visible&&focused)canvas.focus({preventScroll:true});
 canvas.dataset.unstuck=String(visible);
}
$('unstuck-reset').addEventListener('click',()=>{
 if(!loaded||paused||previewMode||!unstuck.visible)return;
 unstuckResets++;reset(false);sync(1/60);mapDraw(physics.position(),true);
 canvas.dataset.unstuckResets=String(unstuckResets);
 say('Rusty: Back at '+route.checkpoint().name+'. The rock has agreed not to press charges.');
 canvas.focus({preventScroll:true});
});
$('unstuck-dismiss').addEventListener('click',()=>{unstuck.dismiss();showUnstuck(false);canvas.focus({preventScroll:true})});

function cancelCruise(){cruise=false;$('cruise').setAttribute('aria-pressed','false');$('cruise').textContent='Cruise'}
$('cruise').addEventListener('click',()=>{cruise=!cruise;$('cruise').setAttribute('aria-pressed',String(cruise));$('cruise').textContent=cruise?'Cruise on':'Cruise';canvas.focus({preventScroll:true})});
// Graphic sunset palette: dark violet overhead, coral horizon, amber dunes and blue surf.
const skyMat=new THREE.MeshBasicNodeMaterial({side:THREE.BackSide,depthWrite:false,fog:false,toneMapped:false});const sy=positionLocal.y.div(1200);skyMat.colorNode=mix(mix(color('#ed8a75'),color('#f2ad79'),smoothstep(-.03,.025,sy)),color('#49355e'),smoothstep(.015,.30,sy));const sky=new THREE.Mesh(new THREE.SphereGeometry(1200,32,20),skyMat);sky.renderOrder=-20;scene.add(sky);scene.fog=new THREE.Fog('#d59388',180,520);
// The celestial disc is background: it must not depth-occlude more distant cloud cards.
// Keep cloud depth testing enabled so terrain still hides the entire sky.
const sun=new THREE.Mesh(new THREE.SphereGeometry(7,32,20),new THREE.MeshBasicMaterial({color:'#ffe3a0',fog:false,depthWrite:false}));sun.renderOrder=-10;scene.add(sun);
const hemi=new THREE.HemisphereLight('#a498ca','#855063',1.7);scene.add(hemi);const light=new THREE.DirectionalLight('#ffd39d',2.1);light.castShadow=true;light.shadow.mapSize.set(mobile?1024:2048,mobile?1024:2048);Object.assign(light.shadow.camera,{left:-32,right:32,top:32,bottom:-32,near:1,far:220});light.shadow.radius=mobile?3:6;light.shadow.intensity=.70;light.shadow.bias=-.0002;light.shadow.normalBias=.035;scene.add(light,light.target);
const ocean=new Ocean(scene,{mobile}),waterFlow=new WaterFlow({mobile});
const river=new RiverView(scene,ocean);
const puddles=new MudPuddles(scene,{ocean,mobile,reduced});
const volcano=new VolcanoView(scene,{mobile,reduced});
const lavaCrossing=new LavaCrossingView(scene,{mobile,reduced});
const lavaAtmosphere=new LavaAtmosphere(scene,volcano.flowPoints,{mobile,reduced});
const wildlife=new MeadowWildlife(scene,field,{mobile,reduced});
const clouds=new SunsetClouds(scene,{reduced,mobile});
const weatherView=new WeatherView({scene,skyMat,sun,hemi,light,ocean,clouds,mobile,reduced});
const weatherUI=previewMode?null:createWeatherUI(state=>weatherView.set(state),{onPanelChange:open=>setPanelOpen('weather',open)});
drivingPanelClosers.set('weather',options=>weatherUI?.closePanel(options));
function waterUpdate(p,t,budgeted=false){islands.update(p,physics.origin,t,weatherView.state);const waterStart=performance.now();ocean.update(p,t,physics.origin,{budgetMs:budgeted?streamBudget.remaining(1.2):Infinity});if(budgeted)streamBudget.total+=performance.now()-waterStart;river.update(physics.origin);volcano.update(t,physics.origin,camera);
 const inRange=Math.hypot(p.x-VOLCANO.x,p.z-VOLCANO.z)<680;
 lavaCrossing.group.visible=inRange;
 if(inRange)lavaCrossing.update(t,physics.origin);
 lavaAtmosphere.update(t,physics.origin,camera);
 river.mesh.visible=Math.abs(p.z+340)<245&&p.x>-250&&p.x<730;
 if(lavaBloom){const strength=1-smooth(260,340,Math.hypot(p.x-VOLCANO.x,p.z-VOLCANO.z));lavaBloom.strength.value=strength*.34;const active=strength>.001&&!previewMode;if(active!==bloomActive){bloomActive=active;renderPipeline=active?glowPipeline:plainPipeline;}}puddles.update(p,physics.origin,t,weatherView.state.rain,field.runoff)}
let weatherTick=-1;
function expeditionWeather(p){if(!previewMode&&weatherUI?.expedition&&elapsed>=weatherTick){weatherView.set(biomeWeather(p.x,p.z));weatherTick=elapsed+.35;}}
// Recent tread prints add fine detail on top of the physically displaced terrain.
const sampleWaterHeight=(x,z,t)=>{const level=ocean.height(x,z,t);return puddleAt(x,z)?Math.max(level,puddleHeight(x,z,field.height(x,z),field.runoff)):level;};
const effects=new SurfaceEffects(scene,field,{mobile,waterHeight:sampleWaterHeight});
const waterContactState=createWheelWaterState();
const beachLife=new BeachLife(scene,{mobile,reduced});
const islands=new IslandScenery(scene,{mobile,reduced});beachLife.extraObstacles=islands.obstacleMeshes;
const roadside=new RoadsideStories(scene,{mobile,reduced});
const mountainDetails=new MountainDetails(scene,{mobile,reduced});beachLife.ridgeRocks=mountainDetails.rocks;beachLife.ridgeScree=mountainDetails.scree;beachLife.lavaRocks=lavaCrossing.rocks;
const atmosphere=new CoastalAtmosphere(scene,field,{mobile,reduced});

function reset(announce=true,customPose=null){
 camp.setSite(route.camp);damageView?.reset();
 camp.cancel();campCamera.leave();campArrivalPending=false;trailCamera?.select('chase');touchCamera.reset();impactShake.reset(camera);oceanRecovery.reset();lavaRecovery.reset();vehicleFire.clear();$('lava-warning').hidden=true;trailNarrator.resetContext();trailCoach.resetContext();trailHintDisplay.clear();trailSampleAt=-Infinity;showTrailHint(null);vehicleWetness?.reset();unstuck.reset();showUnstuck(false);hazards?.reset();wildlife.reset();recovery?.clear();cancelCruise();rollover.reset();respawnBrake=.55;accumulator=0;
 antenna?.restore(camera);if(antenna){antenna.shot=false;antenna.blend=0;}
 const pose=customPose??checkpointPose(route,(x,z)=>field.height(x,z)),z=previewMode?0:pose.z,x=previewMode?shore(z)+18:pose.x;
 terrain.prepareSpawn(x,z);beachLife.refresh({x,z},physics.origin);mountainDetails.refresh({x,z},physics.origin);lavaCrossing.update(elapsed,physics.origin);
 physics.reset(x,z,previewMode?field.height(x,z):pose.height);obstacles.refresh(beachLife);waterFlow.update(obstacles,physics.position(),elapsed);const yaw=pose.yaw;
 physics.rb.setRotation({x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)},true);
 route.resetTracking();instruments?.reset();messages.clear();drivingMessage.hidden=true;drivingMessage.dataset.mobile='quiet';cameraOrbit.reset();keys.clear();touchControls.reset();terrain.tyres.release();effects.clear();ocean.clear();chaseCamera.reset(yaw);weatherTick=-1;
 camera.position.set(x-physics.origin.x+Math.sin(yaw)*11+Math.cos(yaw)*4,(previewMode?field.height(x,z):pose.height)+4,z-physics.origin.z+Math.cos(yaw)*11-Math.sin(yaw)*4);camera.lookAt(x-physics.origin.x,(previewMode?field.height(x,z):pose.height)+1.69,z-physics.origin.z);weatherView.resetMotion(camera);
 if(announce)say('Rusty: Back at the last checkpoint. Rubber side down this time.');
}

function maybeRebase(){const p=physics.rb.translation();if(Math.abs(p.x)<512&&Math.abs(p.z)<512)return;const x=Math.round(p.x/32)*32,z=Math.round(p.z/32)*32;physics.rebase(x,z);camera.position.x-=x;camera.position.z-=z;weatherView.rebase(x,z);terrain.rebase();updateCampCollider();beachLife.rebase(physics.origin);mountainDetails.rebase(physics.origin);lavaCrossing.update(elapsed,physics.origin);obstacles.refresh(beachLife,{budgeted:true});}
function syncVehiclePose(){const local=physics.rb.translation(),rot=physics.rb.rotation();q.set(rot.x,rot.y,rot.z,rot.w);syncVehicleTransform(truck,local,rot);terrain.tyres.update(local,physics.forward(),physics);const rearCamber=rearAxle?.update(physics.vehicle.wheelSuspensionLength(2)??.5,physics.vehicle.wheelSuspensionLength(3)??.5)||0;wheels.forEach((w,i)=>{if(i>=2)w.steer.rotation.z=rearCamber;const length=physics.vehicle.wheelSuspensionLength(i)??.50;w.susp.position.y=.70+.06-length;w.steer.rotation.y=wheelLayout[i].front?physics.steer:0;w.roll.rotation.x=-physics.tyres[i].angle;});return {local,rot};}
function sync(dt){mobileFrame.restore(camera);bridgeView?.update(elapsed,camera);if(frameCount%30===0&&physics.bridge){const poses=physics.bridge.poses();canvas.dataset.bridgeMaxTilt=String(Math.max(...poses.map(p=>Math.acos(Math.min(1,Math.max(-1,1-2*(p.rotation.x*p.rotation.x+p.rotation.z*p.rotation.z)))))));canvas.dataset.bridgeDeckY=poses.map(p=>p.position.y.toFixed(2)).join(',');}impactShake.restore(camera);antenna?.restore(camera);const p=physics.position(),{local,rot}=syncVehiclePose(),f=physics.forward(),heading=Math.atan2(-f.x,-f.z);
 const stop=damageView?.update(dt,damage,physics.rb.linvel());
 if(stop)audio.mechanical('panelStop',{pan:stop.side*.6,strength:clamp(stop.speed/4,.35,1)});
 expeditionWeather(p);if(loaded)vehicleSnow?.update(dt,weatherView.state);vehicleLights?.update(dt,weatherView.state.altitude,physics.lighting,weatherView.state);ocean.updateVehicleLights(vehicleLights);if(vehicleLights)Object.assign(canvas.dataset,{headlights:String(vehicleLights.state.dark),brakeLights:String(vehicleLights.state.braking),reverseLights:String(vehicleLights.state.reversing)});
 recoveryView?.update();syncRecoveryNotice();
 // Keep the button and its label stable between pointer-down and pointer-up.
 // Rebuilding text on every animation frame can cancel clicks over the glyphs.
 const recoveryLabel=recovery?.pending?'Braking…':recovery?.state==='roof'?'Boards':recovery?.state==='stowing'?'Packing…':recovery?.state==='ground'?'Reposition boards':'Placing boards…';
 const recoveryLabelNode=$('recovery-label');if(recoveryLabelNode.textContent!==recoveryLabel)recoveryLabelNode.textContent=recoveryLabel;
 const recoveryBusy=String(!!recovery?.pending||recovery?.state==='deploying'||recovery?.state==='stowing');
 if($('recover').getAttribute('aria-disabled')!==recoveryBusy)$('recover').setAttribute('aria-disabled',recoveryBusy);
 for(const mark of physics.marks.splice(0)){
  const level=sampleWaterHeight(mark.x,mark.z,elapsed);
  mark.y=effects.groundAt(mark.x,mark.z);
  if(level>mark.y+.025){terrain.tyres.soak(mark.wheel,level-mark.y);continue;}
  const surface=surfaceAt(mark.x,mark.z);
  effects.emit(mark,heading,physics.speed,elapsed,weatherView.state.rain,surface,level);
  terrain.tyres.stamp(mark,heading,surface);
 }
 sampleWheelWater(physics,sampleWaterHeight,elapsed,waterContactState);
 vehicleWetness?.soilUpdate(dt,physics.tyres,waterContactState);
 if(frameCount%15===0){
  canvas.dataset.groundWetness=field.saturation.toFixed(2);
  canvas.dataset.panelMud=vehicleWetness?.panelMud.map(n=>n.toFixed(2)).join(',');
 }
 vehicleWetness?.update(dt,weatherView.state,waterContactState,physics.origin,physics.rb.linvel(),elapsed);
 Object.assign(canvas.dataset,{vehicleWetness:(vehicleWetness?.state.amount??0).toFixed(2),vehicleDrips:String(vehicleWetness?.stats.drips??0)});
 for(const mark of waterContactState.marks)if(mark.active){
  terrain.tyres.soak(mark.wheel,mark.depth);
  effects.emit(mark,heading,physics.speed,elapsed,0,null,mark.y+mark.depth);
  if(!waterExists(mark.x,mark.z))continue;
  const tyre=physics.tyres[mark.wheel];
  mark.erodibility=tyre.contact?Math.min(1,.37+.62*mark.soft+.38*(tyre.audioSurface?.mud||0))*(tyre.rock ? .16 : 1):0;
  ocean.disturb(mark,physics.speed,heading,elapsed);
 }
 const reverse=physics.speed<-.15,probes=physics.fording.probes;
 for(let j=0;j<2;j++){
  const probe=probes[(reverse?4:0)+j],side=j===0?-1:1;
  if(!probe.active||!waterExists(probe.x,probe.z))continue;
  ocean.bow(probe,side,heading,reverse,elapsed);
  effects.emitBow(probe,side,heading,reverse?-Math.abs(physics.speed):Math.abs(physics.speed),elapsed);
 }

 // Board deployment/packing never takes ownership of the driving camera.
 chaseCamera.update(camera,trailCamera?.takeCut()?30:dt,{world:p,local,forward:f,heading,origin:physics.origin,field,orbit:cameraOrbit,narrow:innerWidth<1050&&innerHeight>innerWidth,preview:previewMode,mobile:!!mobileWindow?.current.enabled,reduced});
 Object.assign(canvas.dataset,{cameraYaw:cameraOrbit.yaw.toFixed(3),cameraPitch:cameraOrbit.pitch.toFixed(3),cameraManual:String(cameraOrbit.active)});antenna?.camera(camera,field,physics.origin);if(trailCamera?.mode==="hood"&&!camp.placing){const eye=new THREE.Vector3(0,.85,-1.25).applyQuaternion(q).add(new THREE.Vector3(local.x,local.y,local.z));camera.position.copy(eye);const look=new THREE.Vector3(f.x,f.y,f.z).applyAxisAngle(new THREE.Vector3(0,1,0),cameraOrbit.yaw*cameraOrbit.blend);camera.lookAt(eye.x+look.x*20,eye.y+look.y*20+Math.sin(cameraOrbit.pitch*cameraOrbit.blend)*20-.25,eye.z+look.z*20);}
 if(camp.placing){camera.fov=Math.max(48,2*Math.atan((route.camp.radius+3)/(34*camera.aspect))*180/Math.PI);camera.updateProjectionMatrix();const fitHeight=34;camera.position.set(route.camp.x-physics.origin.x,field.height(route.camp.x,route.camp.z)+fitHeight,route.camp.z-physics.origin.z+fitHeight*.25);camera.lookAt(route.camp.x-physics.origin.x,field.height(route.camp.x,route.camp.z),route.camp.z-physics.origin.z+(innerWidth<700?8:0));camp.result=campPlacement(camp.candidate,{site:route.camp,heightAt:(x,z)=>field.height(x,z),waterAt:(x,z)=>sampleWaterHeight(x,z,elapsed),vehicle:p,obstructed:campBlocked});}
 campCamera.update(camera,dt,{site:route.camp,origin:physics.origin,height:field.height(route.camp.x,route.camp.z),complete:route.complete,distance:Math.hypot(p.x-route.camp.x,p.z-route.camp.z),manual:!!trailCamera?.manual||cameraOrbit.active,placing:camp.placing,reduced});
 $('game').classList.toggle('camp-placing',camp.placing);$('game').classList.toggle('camp-resting',campCamera.active&&!camp.placing);canvas.dataset.campCamera=camp.placing?'placement':campCamera.active?'camp':'drive';
 campView.root.visible=camp.placing||Math.hypot(p.x-route.camp.x,p.z-route.camp.z)<100;campView.update(camp,physics.origin,elapsed);fordMarkers.update(physics.origin);journeyUI?.update(physics);$('trail-tip').classList.toggle('hint-compact',!!trailHint&&(mobileWindow?.current.enabled||hintExpanded===false||(hintExpanded===null&&elapsed-hintSince>20)));syncHintAction();
 Object.assign(canvas.dataset,{campPlacing:String(camp.placing),campTent:String(!!camp.tent),campFire:String(camp.fire),engineRpm:physics.powertrain.rpm.toFixed(0),autoGear:String(physics.powertrain.gear),routeComplete:String(route.complete),routeChoices:JSON.stringify(route.choices),fordingDepth:physics.fording.depth.toFixed(2)});
 if(trailCamera?.wheel&&!camp.placing)trailCamera.spot(local,q,physics.origin,mobileWindow?.current);
 if(!previewMode&&mobileWindow?.current.enabled&&!trailCamera?.manual&&!camp.placing&&!campCamera.active){mobileFrame.apply(camera,truck,mobileWindow.current,dt);}
 sky.position.copy(camera.position);sun.position.copy(camera.position).add(new THREE.Vector3(-430,105,-650));light.position.set(local.x-60,local.y+75,local.z-65);light.target.position.set(local.x,local.y,local.z);
 $('game').classList.toggle('driving',physics.travel>8);const maxSlip=Math.max(...physics.tyres.map(w=>w.slip)),contacts=[0,1,2,3].filter(i=>physics.vehicle.wheelIsInContact(i)).length;Object.assign(canvas.dataset,{renderer:renderer.backend.isWebGPUBackend?'webgpu':'webgl2',speed:physics.speed.toFixed(2),distance:physics.travel.toFixed(1),ruts:String(field.stamps),depth:field.deepest.toFixed(3),contacts:String(contacts),worldZ:p.z.toFixed(1),fps:String(Math.round(1/Math.max(.001,dt))),height:p.y.toFixed(2),tiles:String(terrain.tiles.size),terrain:groundTextures?'photographed-ground-2':'procedural-fallback',groundTextureSize:groundTextures?String(mobile?512:1024):'0',canopy:groundTextures?.canopy?'leaf-cutout-1':'procedural',water:'coastal-clean-1',waterImpulses:String(ocean.wake.impulses),waterDisplacement:ocean.wake.peak.toFixed(3),physics:'rapier-rigid-body',bumpSupport:String(Math.round(physics.bumpSupport||0)),bodyRoll:(Math.atan2(2*(rot.w*rot.z+rot.x*rot.y),1-2*(rot.x*rot.x+rot.z*rot.z))*180/Math.PI).toFixed(1),model:'meshy-radio-1',radio:String(soundtrack.powered??false),antenna:(antenna?.extension??0).toFixed(2),radioCamera:(antenna?.blend??0).toFixed(2),range:physics.range,centerLocked:String(physics.centerLocked),centerTransfer:physics.centerTransfer.toFixed(1),axleSlip:physics.axleSlip.toFixed(3),slip:maxSlip.toFixed(2),wheelRpm:(Math.max(...physics.tyres.map(w=>Math.abs(w.omega)))*60/(Math.PI*2)).toFixed(1),stuck:String(physics.stuck),spray:String(effects.stats.sand),dust:String(effects.stats.dust),powder:String(effects.stats.powder),splashes:String(effects.stats.splash),spraySheets:String(effects.stats.sheet),waterContact:waterContactState.contact.toFixed(2),waterDepth:waterContactState.depth.toFixed(2),rain:weatherView.state.rain.toFixed(2),snow:weatherView.state.snow.toFixed(2),precipitation:'weather-motion-1',checkpoint:route.checkpoint().name,rolloverResets:String(rolloverResets),rolloverTilt:rollover.tippedFor.toFixed(2),wake:String(effects.stats.wake),effects:'tire-spray-1',scenery:'coastal-physics-1',colliders:String(obstacles.colliders.length),clouds:String(clouds.parts.length),cloudTexture:String(!!clouds.texture),environmentLighting:environmentLighting?.probeCount===2?'hdr-weather-dual':'hdr-sky-single',sunScattering:sunScattering?.enabled?'shadow-raymarch-24':'off',contactShading:previewMode?'off':mobile?'gtao-low':'gtao-half',grass:String(beachLife.stats.grass),driftwood:String(beachLife.stats.logs),rocks:String(beachLife.stats.rocks),debris:String(beachLife.stats.wrack),boats:String(beachLife.stats.boats),recovery:recovery?.state||'roof',recoveryPending:String(!!recovery?.pending),recoveries:String(recovery?.recoveries||0),suspension:[0,1,2,3].map(i=>physics.vehicle.wheelSuspensionLength(i).toFixed(3)).join(',')});
 const target=route.target();if(!previewMode&&!lavaRecovery.burning&&route.update(p,{grounded:contacts>0,groundHeight:field.height(target.x,target.z)})){say(target.name==='Canyon bridge'?'Suspension bridge. Use 4LO, line up with the deck and keep a steady pace.':target.biome==='volcanic'&&target.name==='Definitely not Home Depot'?'Rusty: Active volcano. Still less heated than the conversation about keeping this truck.':route.complete?`Rusty: ${route.camp.name}. Expedition complete. Park up, choose your tent spot and light the fire.`:`Checkpoint ${String(target.leg).padStart(2,'0')} of ${route.count} reached · ${target.name}. Next: ${route.target().name}.`,{defer:!route.complete&&target.name!=='Canyon bridge',mobile:route.complete||target.name==='Canyon bridge'?'notice':'quiet'});persistJourney();if(route.complete){campArrivalPending=true;cancelCruise();keys.clear();touchControls.reset();}}
 if(started&&!previewMode&&!lavaRecovery.burning)showRouteChoice();if(campArrivalPending&&campNear()&&Math.abs(physics.speed)<.5){campArrivalPending=false;journeyUI?.open();}
 const guidance=route.guidance(p,heading),next=route.target(),region=surfaceAt(p.x,p.z),biome=BIOMES[region.biome];
 updateTrailHint(dt,p,f,contacts,maxSlip,region);
 if(started&&!previewMode&&!paused&&contacts>0&&!camp.placing&&!lavaRecovery.burning){
  const found=expeditionMap.discover(p,route);
  if(found)journeyUI?.discover(found.name);
 }
 setMessageText($('waypoint-name'),next.name);
 setMessageText($('waypoint-distance'),route.complete?'Camp':Math.round(guidance.distance)+' m');
 $('waypoint-arrow').style.transform='rotate('+(-guidance.angle)+'rad)';
 setMessageText($('mission'),route.complete?'Expedition complete':next.leg+' / '+route.count+' · '+biome.name);
 const terrainLabel=physics.roadsideSafety.active?'Auto brake':physics.stuck?'Bogged':!contacts?'Airborne':
  waterContactState.contact>.1?'Shallows':region.biome!=='beach'&&region.biome!=='dunes'?biome.name:
  route.coastal&&p.x<-25?'Island beach':region.soft>.55?'Soft sand':'Firm sand';
 setMessageText($('surface'),terrainLabel);
 const suggested=trailHint?.targets.length>0;
 instruments?.update(physics,elapsed,physics.stuck||unstuck.visible||suggested||recovery?.pending||!!recovery&&recovery.state!=='roof',cruise);
 Object.assign(canvas.dataset,{biome:region.biome,expedition:route.coastal?'coastal-islands-1':'volcano-ascent-1',waypoint:String(next.leg),waypointsPassed:String(route.passed),waypointDistance:guidance.distance.toFixed(1)});

 waypointView.refresh(physics.origin,elapsed);
 const tuft=beachLife.update(p,elapsed,physics.origin,weatherView.state,heading,false);
 mountainDetails.update(p,physics.origin,elapsed);const roadsideQuip=roadside.update(p,physics.origin,elapsed,!previewMode&&!trailHint&&elapsed>messages.until);if(roadsideQuip)say(roadsideQuip,{mobile:'quiet'});canvas.dataset.roadsideStories=String(roadside.stats.visible);pebbles?.update(p);Object.assign(canvas.dataset,{pebbles:String(pebbles?.stats.visible||0),pebblesMoving:String(pebbles?.stats.moving||0),pebblesDisplaced:String(pebbles?.stats.displaced||0)});atmosphere.update(p,elapsed,physics.origin,camera,weatherView.state);
 const brushed=contacts>0&&!waterContactState.contact&&!previewMode&&!opening?.active?tuft:null;
 wildlife.update(p,elapsed,physics.origin,camera,weatherView.state,brushed,physics.speed);
 hazards?.update(p,elapsed,physics.origin,camera,weatherView.state);Object.assign(canvas.dataset,{grassBirds:String(wildlife.stats.birds),butterflies:String(wildlife.stats.butterflies),fireflies:String(wildlife.stats.fireflies),volcanicRocks:String(hazards?.stats.rocks||0),volcanicEmbers:String(hazards?.stats.embers||0),volcanicSmoke:String(hazards?.stats.smoke||0),volcanicImpacts:String(hazards?.stats.impacts||0),volcanicImpactSmoke:String(hazards?.stats.impactSmoke||0),volcanicEffects:'volcanic-impact-1',lavaCrossing:'basalt-crawl-1',visibility:scene.fog.far.toFixed(0),lighting:'dramatic-expedition-2'});Object.assign(canvas.dataset,{gulls:String(atmosphere.stats.gulls),windSand:String(atmosphere.stats.sand),atmosphere:"dramatic-air-1"});return p;
}
function mapDraw(p,force=false){
 if(previewMode)return;const f=physics.forward(),heading=Math.atan2(-f.x,-f.z);
 if(mapDialog.open)$('scenic-summary').textContent=expeditionMap.summary(p,route);
 if(!expeditionMap.draw(p,heading,route,{overview:mapDialog.open,force}))return;
 const target=route.target(),distance=Math.hypot(target.x-p.x,target.z-p.z),label=distance>=1000?(distance/1000).toFixed(1)+' km':Math.round(distance)+' m';
 $('map-leg').textContent=String(target.leg).padStart(2,'0')+' / '+route.count;
 $('map-next-name').textContent=target.name;$('map-next-distance').textContent=label;
 $('route-summary').textContent=route.complete?'Expedition complete · '+route.camp.name+' · Free exploration':'Next: '+target.name+' · '+label+' · Stop '+target.leg+' of '+route.count+(route.complete?' · Expedition complete':' · '+route.camp.name+' awaits');
}
function openMap(){if(!loaded||!started||previewMode||mapDialog.open)return;resumeAfterMap=!panelPause.underlyingPaused;setPaused(true,{menu:false});mapDialog.showModal();mapDraw(physics.position(),true);}
$('map-open').addEventListener('click',openMap);$('map').addEventListener('click',openMap);
$('map-close').addEventListener('click',()=>mapDialog.close());
mapDialog.addEventListener('close',()=>{if(resumeAfterMap&&!document.hidden){setPaused(false);$('map-open').focus({preventScroll:true})}else setPaused(true);resumeAfterMap=false;});
function setPaused(value,{menu=true,panel=false}={}){if(value&&menu)trailCamera?.suspend();if(!panel)closeDrivingPanels();if(value&&opening?.active)opening.finish();if(journeyUI?.dialog.open){if(value&&menu)journeyUI.suspendResume();value=true;menu=false;}if(!loaded||(!previewMode&&!started))return;if(previewMode){paused=value;canvas.dataset.previewPaused=String(value);last=performance.now();accumulator=0;return}if(value&&mapDialog.open)resumeAfterMap=false;paused=value;if(value){quality.reset();impactShake.reset(camera);trailCoach.suppress();showTrailHint(null)}showUnstuck(!value&&unstuck.visible);if(value)cancelCruise();if(value&&menu&&!mapDialog.open){showPanelRepair();pauseMenu.open();}else pauseMenu.close();keys.clear();touchControls.reset();touchCamera.reset();document.querySelectorAll('.pressed').forEach(b=>b.classList.remove('pressed'));last=performance.now();accumulator=0;if(!value)canvas.focus({preventScroll:true});audio.pause(value)}
function resize(){mobileFrame.restore(camera);touchControls.reset();camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();mobileWindow?.refresh();renderer?.setSize(innerWidth,innerHeight);if(loaded)mapDraw(physics.position(),true)}
function exit(){if(parent!==window)parent.postMessage({type:'lc100:drive-close'},location.origin);else location.href='../#test-drive'}
$('exit').addEventListener('click',exit);$('pause').addEventListener('click',()=>setPaused(true));$('resume').addEventListener('click',()=>setPaused(false));$('reset').addEventListener('click',()=>{reset();setPaused(false)});
const keyboard=createKeyboardControls({keys,state:()=>({loaded:loaded&&(previewMode||started),paused,preview:previewMode||!!opening?.active||mapDialog.open||camp.placing||journeyUI?.dialog.open||drivingPreferences?.dialog.open||adviceReader?.dialog.open}),focus:()=>canvas.focus({preventScroll:true}),cancelCruise,pause:setPaused,range:()=>chooseRange(physics.range==='HI'?'LO':'HI'),recover:deployBoards,lock:toggleCenterLock,look:code=>{cameraOrbit.nudge(code);if(antenna)antenna.shot=false;},recenter:()=>{trailCamera?.select('chase');cameraOrbit.recenter();if(antenna)antenna.shot=false;}});
addEventListener('keydown',keyboard.keydown);addEventListener('keyup',keyboard.keyup);addEventListener('blur',()=>{keys.clear();touchControls.reset();if(loaded&&!previewMode)setPaused(true)});document.addEventListener('visibilitychange',()=>{if(document.hidden)setPaused(true)});addEventListener('resize',resize);

function drawScene(){
 ocean.coastalLight.update(renderer,camera,physics.position(),physics.origin,quality,elapsed,paused&&!showcase);
 scenePass.updateBefore({renderer});
 renderPipeline.render();
}
async function init(){try{
 // Start independent transfers before the renderer, physics and PMREM setup.
 const assets=Promise.all([
  new GLTFLoader().loadAsync('lc100.glb?v=panel-damage-20261121-1'),
  new GLTFLoader().loadAsync('traction-board.glb?v=recovery-1'),
  loadGroundTextures({mobile}),clouds.loadTexture(),audio.prepare?.()
 ]);
 assets.catch(()=>{}); // handled below, even if renderer initialization is still pending

 mobileWindow=observeMobileCameraWindow();
 // Single-sample scene depth permits volume occlusion; output FXAA keeps edges smooth.
 renderer=new THREE.WebGPURenderer({canvas,antialias:false,powerPreference:'high-performance'});renderer.setPixelRatio(previewMode?1:quality.ratio);renderer.setSize(innerWidth,innerHeight);renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.95;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;await renderer.init();ocean.initFluid(renderer,waterFlow,quality);canvas.dataset.fluidGrid=String(ocean.detail?.size??ocean.wake.size);scenePass=pass(scene,camera,{samples:0});
 // Run the scene at the same render depth as compileAsync. Nesting it inside
 // the fullscreen quad creates a different Three render context and can cause
 // redundant shader compilation on first use, especially on WebGL2.
 scenePass.updateBeforeType=THREE.NodeUpdateType.NONE;
 scenePass.setup({renderer});
 sunScattering=createSunScattering(scenePass,camera,light,{enabled:renderer.backend.isWebGPUBackend&&!mobile&&!previewMode});contactShade=contactShading(scenePass,camera,{mobile,enabled:!previewMode&&(!mobile||!!renderer.backend.isWebGPUBackend),colorNode:sunScattering.output});const sceneColor=contactShade.output;lavaBloom=bloom(sceneColor,.34,.45,2.5);lavaBloom.setResolutionScale(mobile?.25:.4);plainOutput=fxaa(renderOutput(sceneColor));glowOutput=fxaa(renderOutput(sceneColor.add(lavaBloom)));plainPipeline=new THREE.RenderPipeline(renderer,plainOutput);glowPipeline=new THREE.RenderPipeline(renderer,glowOutput);plainPipeline.outputColorTransform=glowPipeline.outputColorTransform=false;renderPipeline=plainPipeline;intro?.progress(5,'Found the keys. Giving gravity a job.','Starting the drive…');physics=await DrivePhysics.create(field);bridgeView=new CanyonBridgeView(scene,physics,{mobile,reduced});beachLife.canyonRocks=bridgeView.riverView.rockMesh;physics.waterFlow=waterFlow;physics.waterHeight=(x,z)=>sampleWaterHeight(x,z,elapsed);intro?.progress(10,'Getting the truck off the driveway…','Loading the truck…');intro?.busy('Loading the landscape…','Preparing photographed rock, gravel and woodland surfaces.');const [gltf,boards,maps]=await assets;groundTextures=maps;if(!groundTextures)console.warn('Photographed ground unavailable; using procedural terrain.');islands.setGroundTextures?.(groundTextures);beachLife.setCanopyTexture(groundTextures?.canopy);beachLife.setBarkTextures(groundTextures);bridgeView.riverView.setGroundTextures(groundTextures);terrain=new TerrainView(scene,physics,field,{groundTextures,coastalLight:ocean.coastalLight,streamSpawn:true});applyStoneSurface(beachLife.rocks.material,groundTextures);applyStoneSurface(mountainDetails.rocks.material,groundTextures,{scale:.30,strength:.042,weathered:true});obstacles=new BeachObstacles(physics);pebbles=new LoosePebbles(scene,physics,field,{mobile});hazards=new VolcanoHazards(scene,physics,field,{mobile,reduced});$('load-status').textContent='Shaping dunes. Reconsidering the driveway.';
 environmentLighting=createEnvironmentLighting(renderer,scene,{highQuality:!mobile&&!previewMode});scene.environmentIntensity=.6;
 intro?.progress(15,'Getting the truck off the driveway…','Loading the truck…');intro?.progress(35,'Packing the recovery boards. Optimism only gets you so far.','Packing the boards…');truck=gltf.scene;scene.add(truck);antenna=new PowerAntenna(truck,{reduced});for(const w of wheelLayout){const susp=truck.getObjectByName('Susp_'+w.name),st=truck.getObjectByName('Steer_'+w.name),roll=truck.getObjectByName('Roll_'+w.name);wheels.push({susp,steer:st,roll});fitTyreVisual(roll);mergeRigid(roll)}damageView=new VehicleDamageView(truck,{reduced});mergeRigid(truck.getObjectByName('Body'));mobileFrame.setSubject(truck);rearAxle=new RearAxleView(truck);vehicleLights=new VehicleLights(truck,{mobile,reduced});vehicleWetness=new VehicleWetness(scene,truck,{mobile,reduced,groundHeight:(x,z)=>field.height(x,z),waterHeight:sampleWaterHeight});vehicleSnow=new VehicleSnow(truck);recovery=new Recovery(physics);intro?.progress(38,'Shaping dunes. Reconsidering your confidence.','Building the route…');recoveryView=new RecoveryView(scene,truck,boards.scene,recovery);reset(false);updateCampCollider();for(let i=0;i<240;i++)physics.step(1/120,{turn:0,brake:true});if(!previewMode){physics.rb.setLinvel({x:0,y:0,z:0},true);physics.rb.setAngvel({x:0,y:0,z:0},true);physics.speed=0;}physics.soundEvents.length=0;physics.damageEvents.length=0;sync(1);waterUpdate(physics.position(),0);terrain.animate(0);clouds.update(camera,0);mapDraw(physics.position());if(!previewMode)weatherView.update(10,camera,physics.rb.translation(),renderer);sunScattering?.update(weatherView.state,10);environmentLighting?.update(weatherView.state,10);intro?.progress(40,'Downloads done. Getting the scene ready.','Preparing the expedition…');await new Promise(requestAnimationFrame);ocean.coastalLight.attach(truck,islands,beachLife);
 ocean.coastalLight.update(renderer,camera,physics.position(),physics.origin,quality,elapsed,true);
 const pos=physics.position(),volcanoDistance=Math.hypot(pos.x-VOLCANO.x,pos.z-VOLCANO.z),outOfRange=volcanoDistance>650;
 const distant=[!islands.group.visible&&islands.group,!bridgeView.group.visible&&bridgeView.group,
  !river.mesh.visible&&river.mesh,outOfRange&&volcano.group,outOfRange&&lavaCrossing.group,
  outOfRange&&lavaAtmosphere.root,!campView.root.visible&&campView.root].filter(Boolean);
 const nearIslands=pos.x<95&&pos.z>-560;
 // WebKit can otherwise link these empty/hidden pools on consecutive
 // frames as the truck leaves the ford and enters the meadow.
 const critical=[...effects.pools.map(p=>p.mesh),vehicleWetness.drops,vehicleWetness.streams,
  atmosphere.inlandMist,atmosphere.haze,roadside.smoke,wildlife.fireflies,wildlife.wings];
 // The river mouth is visible from the opening beach, well before
 // the truck reaches the ford. Its water shader is expensive on WebKit.
 if(nearIslands)critical.push(islands.group,river.mesh);
 // The mountain first enters the render list 680 m out, partway across
 // the meadow. Allow a short approach from a saved grassland start.
 if(!previewMode&&volcanoDistance<840)critical.push(volcano.group,lavaCrossing.group);
 // A saved inland start may reach the gorge before the idle queue drains.
 const nearGorge=!previewMode&&(!outOfRange||bridgeView.group.visible);
 if(nearGorge)critical.push(bridgeView.group,lavaAtmosphere.haze);
 // Impact smoke is an empty pool until the first boulder lands. Warm it
 // alongside the steady plume when continuing a mountain checkpoint.
 if(!outOfRange)critical.push(hazards.rocks,hazards.embers,hazards.smoke,hazards.impactSmoke);
 materialQueue=routeWarmup(renderer,scene,camera,scenePass,{distant,critical});
 await materialQueue.start(event=>{
  if(event.total>0)intro?.progress(40+55*event.loaded/event.total,`${event.loaded} of ${event.total} scene pieces ready.`,'Preparing the expedition…');
 });
 if(nearIslands)primeRouteShadows(renderer,scenePass,islands.group);
 if(nearGorge)primeRouteShadows(renderer,scenePass,bridgeView.group);
 // A saved descent can start inside the glow radius and leave it on the
 // approach to the ford. Compile the regular pass behind the loading screen.
 if(bloomActive)plainPipeline.render();
 intro?.busy('Drawing the first frame…','One last look before we give you the keys.');await new Promise(requestAnimationFrame);if(!previewMode)await new Promise(requestAnimationFrame);loaded=true;$('loading').hidden=true;if(previewMode){paused=!previewActive;drawScene();parent.postMessage({type:'lc100:preview-ready'},location.origin)}else{paused=true;weatherView.update(10,camera,physics.rb.translation(),renderer);sunScattering?.update(weatherView.state,10);environmentLighting?.update(weatherView.state,10);drawScene();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));intro.ready();if(embedded)parent.postMessage({type:'lc100:showcase-ready'},location.origin);}last=performance.now();renderer.setAnimationLoop(frame);
 }catch(e){intro?.fail();console.error('Beach drive initialization failed',e);$('load-status').textContent='This browser couldn’t start the 3D drive. Try a recent browser with graphics acceleration enabled.';document.querySelector('.loadline').hidden=true;const b=document.createElement('button');b.className='primary';b.textContent='Back to the truck';b.addEventListener('click',exit);$('loading').append(b)}}
function showcaseFrame(now){
 if(!showcaseVisible||document.hidden||now-previewAt<(mobile?50:33))return;
 const dt=Math.min(.06,(now-previewAt)/1000);previewAt=now;
 elapsed+=dt;
 const p=physics.position(),body=physics.rb.translation(),f=physics.forward();
 const theta=Math.atan2(-f.x,-f.z)+.68+Math.sin(elapsed*.24)*.44;
 const x=body.x+Math.sin(theta)*8,z=body.z+Math.cos(theta)*8;
 camera.position.set(x,Math.max(body.y+1.65,field.height(x+physics.origin.x,z+physics.origin.z)+.9),z);
 camera.lookAt(body.x,body.y+.64,body.z);
 sky.position.copy(camera.position);waterUpdate(p,elapsed);terrain.animate(elapsed);clouds.update(camera,elapsed);
 weatherView.update(dt,camera,body,renderer);environmentLighting.update(weatherView.state,dt);
 drawScene();
}
addEventListener('message',event=>{
 if(!embedded||event.source!==parent||event.origin!==location.origin||event.data?.type!=='lc100:showcase')return;
 showcaseVisible=!!event.data.visible;
 if(event.data.playing&&showcase){
  showcase=false;document.documentElement.classList.remove('showcase');
  if(loaded){resize();weatherView.resetMotion(camera);drawScene();}
 }
});
function frame(now){if(dead)return;
 // A fast last frame does not guarantee an async shader link. In
 // particular WebKit can block for several frames on a single program.
 if(!document.hidden&&materialQueue?.remaining&&(paused||opening?.active||Math.abs(physics.speed)<.1))materialQueue.pump();
 if(showcase){last=now;showcaseFrame(now);return;}
 const rawInterval=(now-last)/1000,dt=Math.min(.06,rawInterval);last=now;if(paused){trailCamera?.renderPhoto(dt);return;}if(!previewMode&&!opening?.active){quality.sample(rawInterval);canvas.dataset.graphicsMode=quality.mode;canvas.dataset.renderScale=quality.ratio.toFixed(2);}if(opening?.active){elapsed+=dt;opening.update(dt);const p=physics.position();sky.position.copy(camera.position);sun.position.copy(camera.position).add(new THREE.Vector3(-430,105,-650));waterUpdate(p,elapsed);clouds.update(camera,elapsed);campView.update(camp,physics.origin,elapsed);atmosphere.update(p,elapsed,physics.origin,camera,weatherView.state);wildlife.update(p,elapsed,physics.origin,camera,weatherView.state);weatherView.update(dt,camera,physics.rb.translation(),renderer);sunScattering?.update(weatherView.state,dt);environmentLighting?.update(weatherView.state,dt);bridgeView?.update(elapsed,camera);audio.update({oceanTime:elapsed,worldZ:physics.position().z,waveScale:ocean.waveScale.value,surfDistance:ocean.surfDistance,surfPhase:ocean.surfPhase,canyonRiver:canyonAmbience(p),speed:0,engine:physics.powertrain,tyres:[],range:physics.range,input:{},shoreDistance:p.x-shore(p.z),rain:weatherView.state.rain,campfire:camp.fire?1-smooth(3,25,Math.hypot(p.x-(route.camp.x-10),p.z-route.camp.z)):0});drawScene();return;}impactShake.restore(camera);elapsed+=dt;updateDrivingMessage();frameCount++;cameraOrbit.update(dt,keys,{enabled:!previewMode});const input=drivingInput(keys,touch,cruise);if(input.gas||input.reverse||input.turn||input.cruise||cameraOrbit.active)campCamera.leave();if(campCamera.active){input.brake=true;input.cruise=false;}antenna?.update(dt,{driving:!!(input.gas||input.reverse||input.brake||input.handbrake||input.turn),recovering:!!recovery?.pending||recovery?.state!=='roof'});if(antenna?.holding){input.brake=true;input.cruise=false;}if(input.reverse||input.brake||input.handbrake){cancelCruise();input.cruise=false}if(lavaRecovery.burning||camp.placing||campArrivalPending||physics.fording.stalled){Object.assign(input,{gas:false,reverse:false,cruise:false,brake:true,turn:0,handbrake:false});}if(respawnBrake>0&&!previewMode){respawnBrake=Math.max(0,respawnBrake-dt);Object.assign(input,{gas:false,reverse:false,turn:0,cruise:false,handbrake:false,brake:true})}const p=physics.position();if(previewMode){const f=physics.forward(),heading=Math.atan2(-f.x,-f.z),desired=Math.atan2(-(shore(p.z-15)+18-p.x),15),error=Math.atan2(Math.sin(desired-heading),Math.cos(desired-heading));input.turn=clamp(error*2.4,-1,1);input.cruise=true;}const lookahead=streamLookahead(p,physics.rb.linvel());streamBudget.begin();streamBudget.run(3,budgetMs=>terrain.update(p.x,p.z,false,{lookahead,budgetMs}));
// Alternate the two scenery queues so one cannot starve the other at tile boundaries.
const streamPlants=()=>streamBudget.run(2,ms=>beachLife.stream(p,physics.origin,ms),{reserve:.9});
const streamRocks=()=>streamBudget.run(.9,ms=>mountainDetails.stream(p,physics.origin,ms),{reserve:.9});
if(frameCount%2){streamPlants();streamRocks();}else{streamRocks();streamPlants();}obstacles.refresh(beachLife,{budgeted:true,lookahead});waterFlow.update(obstacles,p,elapsed);pebbles.stream(p);field.weatherStep(dt,weatherView.state.rain);accumulator+=dt;let steps=0;while(accumulator>=1/120&&steps++<8){physics.step(1/120,input);accumulator-=1/120}const crushImpact=applyPanelImpacts();const safety=physics.roadsideSafety;canvas.dataset.proximityBrake=String(safety.active);canvas.dataset.proximityScene=safety.scene||'';if(safety.active){cancelCruise();input.gas=0;input.reverse=0;input.cruise=false;input.handbrake=false;input.brake=true;if(!previewMode&&elapsed>roadsideBrakeNotice){say('Rusty: Auto brake. They already have car trouble. They don’t need you. Reverse or steer around.');roadsideBrakeNotice=elapsed+18;}}const afterStep=physics.position();
 if(!previewMode&&Math.abs(afterStep.x-665)<28&&Math.abs(afterStep.z+470)<37&&afterStep.y<66){reset(false);say('Recovered to the last bank checkpoint. Use 4LO and hold a steady line across the bridge.');}
 if(!previewMode&&physics.fording.rescueAge>=3){reset(false);say('Engine flooded. Recovered to the last checkpoint. Follow the marked shallow ford.');}
 if(!previewMode){
  const event=lavaRecovery.update(dt,lavaRecovery.burning?false:lavaRecovery.touching(physics,[lavaCrossing.lava,volcano.lake,volcano.flows]));
  if(event==='ignite'){cancelCruise();keys.clear();touchControls.reset();recovery.clear();unstuck.dismiss();showUnstuck(false);$('lava-warning').hidden=false;say('Rusty: That was lava. Returning to the last checkpoint…');}
  if(event==='respawn'){reset(false);Object.assign(input,{gas:false,reverse:false,cruise:false,brake:true});say('Rusty: Fire out. Back at '+route.checkpoint().name+'. Let’s stay on the basalt this time.');}
 }
 if(!previewMode&&oceanRecovery.update(dt,{position:afterStep,waterHeight:ocean.height(afterStep.x,afterStep.z,elapsed),groundHeight:field.height(afterStep.x,afterStep.z)})){const pose=expeditionRecoveryPose(afterStep,(x,z)=>field.height(x,z),route),quip=oceanRecovery.message();reset(false,pose);Object.assign(input,{gas:false,reverse:false,turn:0,cruise:false,handbrake:false,brake:true});say(quip);canvas.dataset.oceanRescues=String(oceanRecovery.rescues);}if(!previewMode&&!lavaRecovery.burning&&rollover.update(dt,physics.rb.rotation())){rolloverResets++;reset(false);Object.assign(input,{gas:false,reverse:false,turn:0,cruise:false,handbrake:false,brake:true});say('Rusty: That was the roof. Back to '+route.checkpoint().name+'. Rubber side down.');}if(!previewMode)showUnstuck(unstuck.update(dt,{position:physics.position(),velocity:physics.rb.linvel(),input,blocked:lavaRecovery.burning||physics.roadsideSafety.active||recovery?.pending||recovery?.state==='deploying'||recovery?.state==='stowing'||antenna?.holding}));maybeRebase();const pos=sync(dt);streamBudget.measure(()=>terrain.refresh({budgeted:true}));waterUpdate(pos,elapsed,true);ocean.updateWheelFoam(dt,physics,elapsed);terrain.animate(elapsed);clouds.update(camera,elapsed);if(!previewMode)weatherView.update(dt,camera,physics.rb.translation(),renderer);sunScattering?.update(weatherView.state,dt);environmentLighting?.update(weatherView.state,dt);if(frameCount%5===0)mapDraw(pos);effects.update(dt,camera,physics.origin,elapsed,weatherView.state.wind);const impacts=[...physics.soundEvents.splice(0),...(hazards?.drainImpacts()||[])];if(!previewMode){const observation=trailNarrator.update(dt,{biome:surfaceAt(pos.x,pos.z).biome,stuck:physics.stuck||unstuck.visible,waterContact:waterContactState.contact,speed:physics.speed,rain:weatherView.state.rain,impacts,canSpeak:!trailHint&&elapsed>messages.until});if(observation)say(observation,{mobile:'quiet'});}audio.update({oceanTime:elapsed,worldZ:physics.position().z,waveScale:ocean.waveScale.value,surfDistance:ocean.surfDistance,surfPhase:ocean.surfPhase,canyonRiver:canyonAmbience(pos),campfire:camp.fire?1-smooth(3,25,Math.hypot(pos.x-(route.camp.x-10),pos.z-route.camp.z)):0,engine:physics.powertrain,impacts,speed:physics.speed,tyres:physics.tyres,range:physics.range,input,crushImpact,shoreDistance:pos.x-shore(pos.z),waterContact:waterContactState.contact,waterDepth:waterContactState.depth,rain:weatherView.state.rain});impactShake.update(dt,campCamera.active?[]:impacts);if(!campCamera.active)impactShake.apply(camera);canvas.dataset.cameraShake=impactShake.strength.toFixed(3);const crashSmoke=lavaRecovery.burning?0:damage.peakCrush/100;
 vehicleFire.update(lavaRecovery.burning?lavaRecovery.age:crashSmoke?elapsed:null,physics,camera,crashSmoke);canvas.dataset.lavaRecovery=lavaRecovery.burning?'burning':'ready';canvas.dataset.lavaRescues=String(lavaRecovery.rescues);drawScene()}
addEventListener('message',event=>{if(!previewMode||event.source!==parent||event.origin!==location.origin||event.data?.type!=='lc100:preview-active')return;previewActive=event.data.active===true&&!document.hidden;setPaused(!previewActive)});
addEventListener('pagehide',()=>{dead=true;instruments?.dispose();materialQueue?.dispose();opening?.dispose();trailCamera?.dispose();journeyUI?.dispose();drivingPreferences?.dispose();adviceReader?.dispose();campView.dispose();damageView?.dispose();rearAxle?.dispose();fordMarkers.dispose();hudMenu.dispose();touchControls.dispose();touchCamera.dispose();mobileWindow?.dispose();intro?.dispose();vehicleSnow?.dispose();vehicleWetness?.dispose();vehicleLights?.dispose();weatherUI?.dispose();weatherView.dispose();atmosphere.dispose();soundtrack.dispose();renderer?.setAnimationLoop(null);hazards?.dispose();vehicleFire.dispose();pebbles?.dispose();wildlife.dispose();obstacles?.dispose();terrain?.dispose();groundTextures?.dispose();bridgeView?.dispose();physics?.dispose();clouds.dispose();lavaAtmosphere.dispose();lavaBloom?.dispose();lavaCrossing.dispose();volcano.dispose();river.dispose();puddles.dispose();ocean.dispose();effects.dispose();roadside.dispose();mountainDetails.dispose();beachLife.dispose();islands.dispose();waypointView.dispose();environmentLighting?.dispose();sunScattering?.dispose();contactShade?.dispose();plainPipeline?.dispose();glowPipeline?.dispose();scenePass?.dispose();renderer?.dispose();audio.dispose()},{once:true});init();
