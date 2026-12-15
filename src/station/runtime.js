const stationTraffic=new Map();
const stationDestinations=[];
const stationFacilities={board:"監視盤",counter:"駅員カウンタ",guard:"立ち",attendant:"出し",fence:"柵",fenceDoor:"柵の扉",
  settlement:model.extras.station_shinkansen?"精算所":"精算機",
  entrance:"出入口",stairs:"階段",escalator:"エスカレーター",elevator:"エレベーター"};
// Depth behind the opening and half-width, in metres.
const stationPortalSizes={entrance:[1.15,.94],stairs:[5.04,.86],escalator:[5.55,.70],elevator:[1.60,.91]};
const isStationPortal=kind=>Object.hasOwn(stationPortalSizes,kind);
const stationPortalGuardThickness=.062;
const stationHasPortalRun=kind=>kind==="stairs" || kind==="escalator";
const stationPortalSize=(kind,level)=>level==="below" && stationHasPortalRun(kind)?
  [4.55,stationPortalSizes[kind][1]]:stationPortalSizes[kind];
const stationPortalLanding=(kind,level)=>stationHasPortalRun(kind)?(level==="below"?.38:.90):0;

const stationElevationKind=kind=>isStationPortal(kind) && kind!=="entrance";
const stationPortalLevel=value=>value==="below"?"below":"above";
const stationEscalatorDirection=value=>value==="down"?"down":"up";
const stationEscalatorStanding=value=>["left","right","both"].includes(value)?value:"left";
const stationPortalRise=3;
const stationPortalTrips=new Map();
const stationStorageKey="eg40-station-equipment-v1";
const stationResetPolicyKey="station-staff-reset-policy-v1";
const stationCrossingPolicyKey="station-staff-crossing-policy-v1";
const stationFixtures={};
const stationFacilityMeshes=new Map();
const stationNavigationCache=new Map();
const stationStaff=new Map();
const newStationGate=()=>({opening:0,angle:0,target:0,flex:{[-1]:0,1:0},lastPush:{},consoleApproach:null});
const stationGate=newStationGate();
const stationGates=new Map([["counter",stationGate]]);
const stationCounterEdges=new WeakMap();
const stationCounterHomes=new WeakMap();
const stationStaffStrictness=["lenient","relaxed","normal","strict","very-strict"];
const stationFixtureLimit=30;
const stationCounterHeight=1;
const stationConsoleHalfWidth=.104;
const stationDeskHalfWidth=(style,length)=>style==="glass"?
  stationCounterStyles.glass*glassRoomLength(length)/glassBooth.legacyLength:stationCounterStyles[style];
const stationConsoleLimit=(style,length)=>stationDeskHalfWidth(style,length)-stationConsoleHalfWidth-.018;
function stationConsoleOffset(style,value,length){
  const limit=stationConsoleLimit(style,length);
  return clamp(Number(value)||0,-limit,limit);
}
const stationDoorDegrees=value=>Number.isFinite(value)?clamp(value,5,180):90;
const stationDoorRadians=fixture=>stationDoorDegrees(fixture.swingDegrees)*Math.PI/180;
const stationDoorOpening=value=>["forward","backward","both"].includes(value)?value:"forward";
// The observer faces the service window. Positive local Z is their left.
const stationOfficeSides=["rear","left","right"];
function stationOfficeEntries(item){
  const sides=stationOfficeSides.filter(side=>Array.isArray(item.entries) && item.entries.includes(side));
  return sides.length?sides:["rear"];
}
function stationOfficeWalls(item){
  const entries=stationOfficeEntries(item);
  const shell=[[-.24,.24,-1.55,1.55]];
  for(const sign of [-1,1]){
    const z=1.50*sign;
    shell.push([-2,entries.includes(sign>0?"left":"right")?-1.84:-.24,z-.045,z+.045]);
    if(entries.includes(sign>0?"left":"right"))shell.push([-.80,-.24,z-.045,z+.045]);
  }
  if(entries.includes("rear"))shell.push([-2,-1.91,-1.5,-.52],[-2,-1.91,.52,1.5]);
  else shell.push([-2,-1.91,-1.5,1.5]);
  return shell;
}
const stationCounterStyles={standard:.64,compact:.46,long:1,corner:.68,u:.79,window:.70,office:1.55,glass:1.13};
const stationMeters=100/cabinetLengthCm;
const stationMinStaffedGap=.85*stationMeters;
const stationHasStaffedWidth=edge=>!!edge && edge.gap+geometryTolerance>=stationMinStaffedGap;
// Dimensions in metres from the Nihombashi entrance drawing.
const stationGateHousingDimensions={from:-.60,to:.60,depth:.100,height:.880};
const stationGateLeaf={length:.440,thickness:.034,top:.710,bottom:.441};
// Use the swept tip, including leaf thickness, and leave a small clearance
// between the leaves. Round up to a centimetre for the placement controls.
const stationGateSwingRadius=Math.hypot(stationGateLeaf.length,stationGateLeaf.thickness/2);
const stationGateMinimumGap=Math.ceil((2*(stationGateHousingDimensions.depth+stationGateSwingRadius)+.01)*100)/100;
const stationHasSwingGate=({counter,edge})=>counter.gate!=="open" &&
  edge.gap+1e-6>=stationGateMinimumGap*stationMeters;
const stationCounterGate=value=>["open","held"].includes(value)?value:"swing";
const isStationStaff=kind=>kind==="guard" || kind==="attendant";
const isStationFence=kind=>kind==="fence" || kind==="fenceDoor";
const stationFenceStates=new Map();
const stationFixtureKind=id=>/^(board|counter|guard|attendant|fence|fenceDoor|settlement|entrance|stairs|escalator|elevator)(?:-([2-9]|[1-9]\d{1,2}))?$/.exec(id)?.[1];
const stationFixtureLabel=id=>{
  const kind=stationFixtureKind(id);
  return stationFacilities[kind]+(kind==="board"?"":" "+(id.split("-")[1]??"1"));
};
const stationCounters=fixtures=>Object.entries(fixtures).filter(([id])=>stationFixtureKind(id)==="counter");
const stationClerkCount=counter=>counter.clerk?clamp(Math.floor(counter.clerks)||1,1,counter.style==="compact"?2:3):0;
const staffIdForCounter=(id,index)=>index===0?id:id+"/clerk-"+(index+1);
const stationRateIds={tx:"station-entry-rate",rx:"station-exit-rate"};
const stationProfileControls=[...Object.values(stationRateIds),"station-ticket-rate","station-pass-rate","station-error-rate"];
const stationUseShinkansen=!!model.extras.station_shinkansen;
const observedEg7000Monitor=model.extras.shinkansen_operator==="central";
const stationBoardPitch=value=>Number.isFinite(value)?clamp(value,24,62):42;
const stationIsTransfer=()=>byId("station-gate-type").value==="transfer";
const stationSideLabel=(side,transfer=stationIsTransfer())=>!transfer?
  (side==="tx"?"改札外":"改札内"):stationUseShinkansen?
  (side==="tx"?"在来線側":"新幹線側"):(side==="tx"?"JR線側":"他社線側");
const stationDepth=2.8;
const stationApronX=(direction,clearance)=>direction*(clearance+
  Math.max(0,...physicalCabinets.map(cabinet=>direction*gateLocalPoint(cabinet,0,0).x)));
const stationSpread=1.15;
const stationWorldFields=["station-world-depth","station-world-margin"];
let stationWorldSize=Object.fromEntries(stationWorldFields.map(id=>[id,""]));
const stationWorldMargin=(size=stationWorldSize)=>Number(size["station-world-margin"])*stationMeters || stationSpread;
const stationWorldDepth=(size=stationWorldSize)=>Number(size["station-world-depth"])*stationMeters || stationDepth+.12;
function readStationWorldDraft(){
  const size={};
  for(const id of stationWorldFields){
    const field=byId(id);
    if(field.validity?.badInput)return null;
    try{size[id]=validateSettingsField(id,field.value??"");}catch{return null;}
  }
  return size;
}
function stationWorldBounds(cabinets,lanes,fixtures,size,portals=stationPortalFootprints(fixtures)){
  const apron=stationWorldDepth(size);
  const requestedMargin=Number(size["station-world-margin"])*stationMeters;
  const margin=stationWorldMargin(size);
  const [minimum,maximum]=layoutBounds(cabinets,lanes);
  const equipment=Object.values(fixtures);
  for(const item of Object.values(fixtures)){
    if(item.style!=="office" && item.style!=="glass")continue;
    const [back,front,low,high]=item.style==="glass"?stationCounterFootprint(item)[0]:[-2,.25,-1.55,1.55];
    for(const u of [back,front])for(const v of [low,high]){
      const [x,,z]=stationFixturePoint(item,[u*stationMeters,0,v*stationMeters]);
      equipment.push({x,z});
    }
  }
  const depth=Math.max(apron,...cabinets.map(cabinet=>Math.abs(gateLocalPoint(cabinet,0,0).x)+Math.max(1.05,apron)),
    ...equipment.map(item=>Math.abs(item.x)+.33+(item.length??0)*stationMeters/2),...portals.map(point=>Math.abs(point.x)+.24));
  const left=Math.min(requestedMargin?Infinity:-2.5,Math.floor((minimum-margin)*10)/10,
    ...equipment.map(item=>item.z-.52-(item.length??0)*stationMeters/2),...portals.map(point=>point.z-.24));
  const right=Math.max(requestedMargin?-Infinity:.8,Math.ceil((maximum+margin)*10)/10,
    ...equipment.map(item=>item.z+.52+(item.length??0)*stationMeters/2),...portals.map(point=>point.z+.24));
  return {depth,lateral:[left,right]};
}
function liveStationWorldBounds(portals){
  const key="world-bounds";
  if(!stationNavigationCache.has(key))stationNavigationCache.set(key,
    stationWorldBounds(physicalCabinets,layoutLanes,stationFixtures,stationWorldSize,portals));
  return stationNavigationCache.get(key);
}
const stationApronClearance=.80;
const stationDays=["日","月","火","水","木","金","土"];
const stationClockFormatter=new Intl.DateTimeFormat("ja-JP",{timeZone:"Asia/Tokyo",
  weekday:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
// Station profiles are simulation settings. Rates are per direction per minute;
// paper, commuter/EX among IC, and first attempts with a read issue are percentages.
const stationProfiles=stationUseShinkansen?{
  weekdayAM:["平日 朝の新幹線",28,16,38,90,1.6,.35,.025,.06],
  weekdayDay:["平日 昼の新幹線",21,20,46,88,2.0,.50,.065,.13],
  weekdayPM:["平日 夕方の新幹線",26,28,40,90,1.8,.46,.040,.09],
  weekend:["土日 観光・帰省",29,29,58,86,2.3,.72,.11,.16],
  quiet:["早朝・夜の新幹線",8,11,43,87,1.9,.49,.035,.12],
}:{
  weekdayAM:["平日 通勤・通学",42,27,3,78,1.1,.12,.055,.045],
  weekdayDay:["平日 昼間",17,17,7,49,1.8,.17,.095,.23],
  weekdayPM:["平日 帰宅時間帯",31,43,4,71,1.4,.16,.065,.08],
  weekend:["土日 買い物・外出",22,23,10,32,2.0,.21,.15,.16],
  quiet:["早朝・夜",8,10,6,50,1.5,.13,.035,.12],
};
const stationTransferProfiles={
  weekdayAM:["平日 朝の乗換",36,25,42,90,3.6,.39,.035,.07],
  weekdayDay:["平日 昼の乗換",27,25,50,88,4.0,.52,.075,.14],
  weekdayPM:["平日 夕方の乗換",31,36,44,90,3.8,.48,.050,.10],
  weekend:["土日 観光・帰省の乗換",37,37,62,86,6.3,.74,.12,.17],
  quiet:["早朝・夜の乗換",9,13,47,87,3.9,.50,.04,.13],
};
let stationProfile=null,stationProfileAt=null,stationCustomSettings=null;
const stationFigures={
  man:{label:"男性",min:163,max:187,width:1.05,depth:1.04,pace:[1.12,1.42],hairColor:[.095,.068,.051,1]},
  woman:{label:"女性",min:149,max:174,width:.92,depth:.91,pace:[1.08,1.39],longHair:true,
    hairColor:[.15,.081,.055,1],trousers:[.30,.25,.27,1],skinColor:[.95,.74,.61,1]},
  child:{label:"子供",min:109,max:141,width:.96,depth:.93,pace:[.95,1.22],hairColor:[.16,.092,.064,1],trousers:[.24,.35,.45,1]},
  schoolChild:{label:"子供",min:139,max:156,width:.94,depth:.92,pace:[1.03,1.27],hairColor:[.13,.08,.06,1],
    trousers:[.24,.34,.44,1]},
  preschool:{label:"幼児",min:101,max:113,width:.86,depth:.88,pace:[.75,.98],hairColor:[.13,.078,.061,1],trousers:[.41,.30,.45,1]},
  olderMan:{label:"高齢者",min:150,max:173,width:.99,depth:.99,pace:[.80,1.08],hairColor:[.47,.47,.46,1],stoop:true},
  olderWoman:{label:"高齢者",min:141,max:163,width:.93,depth:.98,pace:[.78,1.06],longHair:true,
    hairColor:[.56,.55,.53,1],trousers:[.36,.30,.26,1],stoop:true},
};
const stationBagLabels={pack:"リュック",shoulder:"ショルダーバッグ",suitcase:"スーツケース",shopping:"買い物袋",duffel:"ボストンバッグ",stroller:"ベビーカー",wheelchair:"車椅子"};
const stationBagMeshes=new Map();
const stationLuggageColors=[
  [.13,.17,.20,1],[.31,.37,.35,1],[.30,.18,.23,1],[.20,.26,.34,1],[.45,.36,.28,1],[.42,.45,.49,1],
];
let stationOperating=false,stationAccepting=false,stationTime=null,stationSerial=0,stationSeed=1,stationLastStatus=null;
let stationStaffPausedAt=null;
let stationBehaviorSeed=0;
let stationTotals={tx:0,rx:0,rejected:0,served:0,retaps:0,slips:0,forgottenSlips:0,free:0};
let stationPlayer=null;
let stationRespawn=null;
const stationCaughtPause=1700,stationCaughtFade=2800;
let stationSpeechUntil=0,stationSpeechAddressed=false,stationGateTime=null;
const stationReportedAlarms=new WeakSet();
const stationObservedActors=new WeakMap();
let stationBacklog={tx:[],rx:[]},stationArrival={tx:0,rx:0},stationTicketShare={tx:0,rx:0};
let stationArrivalMedia={ticket:0,ic:0};
const stationWaves=[];
let stationNextWaveAt=null,stationLastWave=null;
function stationWaveInterval(){
  return Math.max(15,byId("station-wave-interval").valueAsNumber||120)*1000;
}
function enqueueStationWave(now=stationTime??performance.now()){
  if(!stationAccepting)return;
  const count=Math.max(1,Math.floor(byId("station-wave-count").valueAsNumber)||28);
  stationWaves.push(stationLastWave={at:now,count,ready:0,released:0,entered:0});
  logEvent("駅運用","電車到着・出場旅客が流入",{人数:count});
  schedule();
}
function releaseStationWaves(now){
  if(!stationAccepting)return;
  if(byId("station-wave-enabled").checked){
    stationNextWaveAt??=now+stationWaveInterval();
    if(now>=stationNextWaveAt){
      enqueueStationWave(now);
      stationNextWaveAt=now+stationWaveInterval();
    }
  }else stationNextWaveAt=null;
  for(const wave of stationWaves){
    // The train unloads in a short surge, then a diminishing tail.
    // Keep the demand as a count, instantiating only the next batch of
    // people. A blocked entrance must not discard the rest of the train.
    const portion=clamp((now-wave.at)/6000,0,1);
    wave.ready=Math.ceil(wave.count*(1-(1-portion)**4));
    while(wave.released<wave.ready && stationBacklog.rx.length<64){
      const p=stationNextArrival("rx",stationProfile);
      p.waveArrival=wave;
      stationBacklog.rx.push(p);
      wave.released++;
    }
  }
  while(stationWaves.length && stationWaves[0].released===stationWaves[0].count)stationWaves.shift();
}

function decodeStationFixtures(saved,strict=false){
  const fixtures={};
  for(const [name,item] of Object.entries(saved??{})){
    const kind=stationFixtureKind(name);
    if(!kind || kind==="board" && name!=="board"){
      if(strict)throw new Error("配置設備の種類が正しくありません。");
      continue;
    }
    if(!item || !Number.isFinite(item.x) || Math.abs(item.x)>stationFixtureLimit*stationMeters ||
      !Number.isFinite(item.z) || Math.abs(item.z)>150){
      if(strict)throw new Error("配置設備の位置が正しくありません。");
      continue;
    }
    const yaw=Number.isFinite(item.yaw)?item.yaw:item.x<0?180:0;
    const side=laneSides.includes(item.side)?item.side:item.x<0?"rx":"tx";
    const position={x:item.x,z:item.z,yaw,side};
    if(kind==="board")fixtures[name]={...position,height:Number.isFinite(item.height)?clamp(item.height,0,5):stationCounterHeight,
      ...(observedEg7000Monitor?{pitch:stationBoardPitch(item.pitch)}:{})};
    else if(kind==="counter")fixtures[name]={...position,style:Object.hasOwn(stationCounterStyles,item.style)?item.style:"standard",
      ...(item.style==="office"?{entries:stationOfficeEntries(item),doors:item.doors===true}:{}),
      clerk:item.clerk!==false,...(item.clerks>1?{clerks:stationClerkCount({...item,clerk:true})}:{}),
      ...(item.style==="glass"?{yaw:glassDeskYaw(yaw),
        glassWidth:glassAisleWidth(item.glassWidth??glassBooth.legacyWidth),
        glassLength:glassRoomLength(item.glassLength??glassBooth.legacyLength)}:{}),
      staffed:item.style==="glass" || item.staffed===true,gate:stationCounterGate(item.gate),
      ...(item.consoleOffset?{consoleOffset:stationConsoleOffset(Object.hasOwn(stationCounterStyles,item.style)?item.style:"standard",item.consoleOffset,item.glassLength??glassBooth.legacyLength)}:{})};
    else if(isStationFence(kind))fixtures[name]={...position,
      length:clamp(Number(item.length)||1.15,.70,6),
      ...(kind==="fenceDoor" && Number.isFinite(item.swingDegrees)?{swingDegrees:stationDoorDegrees(item.swingDegrees)}:{}),
      ...(kind==="fenceDoor" && item.opening?{opening:stationDoorOpening(item.opening)}:{}),
      ...(kind==="fenceDoor" && item.partyAllowed===false?{partyAllowed:false}:{})};
    else if(kind==="settlement" || isStationPortal(kind))fixtures[name]={...position,
      ...(stationElevationKind(kind)?{level:stationPortalLevel(item.level)}:{}),
      ...(kind==="escalator"?{travel:stationEscalatorDirection(item.travel),
        ...(item.standing?{standing:stationEscalatorStanding(item.standing)}:{})}:{})};
    else fixtures[name]={...position,gaze:item.gaze==="scan"?"scan":"fixed",
      strictness:stationStaffStrictness.includes(item.strictness)?item.strictness:"normal",
      patrol:kind==="attendant" && item.patrol===true};
  }
  return fixtures;
}
try{Object.assign(stationFixtures,decodeStationFixtures(JSON.parse(localStorage.getItem(stationStorageKey))));}catch{}

// The gate routines use a current lane context. Run them synchronously with
// the lane's own state and restore the UI-selected passage on return.
function withStationLane(station,work,traveler=stationPlayer?.station===station?stationPlayer:station.actors[0]??null){
  const previous=[fare,passage,flapPositions,blockedThrough,throughBeams,passenger,laneMode,rainbow,stationLaneContext,logLaneNumber];
  stationLaneContext=station;
  logLaneNumber=laneNumber(station.lane);
  fare=station.lane.fare;
  passage=station.passage;
  flapPositions=station.flaps;
  blockedThrough=station.blocked;
  throughBeams=station.through;
  passenger=traveler;
  laneMode=station.lane.mode;
  rainbow=station.rainbow;
  try{return work();}
  finally{
    station.lane.fare=fare;
    Object.assign(station,{passage,blocked:blockedThrough,rainbow});
    [fare,passage,flapPositions,blockedThrough,throughBeams,passenger,laneMode,rainbow,stationLaneContext,logLaneNumber]=previous;
  }
}
const stationWorldX=p=>stationPassengerScenePoint(p).x;
function leaveStationLane(station,p){
  if(stationPeopleGrid)stationPeopleGrid.dirty=true;
  if(p.fareMisuse==="wallet"){
    p.walletSide=null;
    p.walletContact=null;
  }
  p.misuseLeader=null;
  Object.assign(p,gateLocalPoint(station.lane,p.x,p.z));
  const yaw=(station.lane.setFrame?.yaw??0)*Math.PI/180;
  p.facing+=yaw;
  if(p.bodyHeading!=null)p.bodyHeading+=yaw;
  if(p.steeringTurn!=null)p.steeringTurn+=yaw;
  if(p.baggageFacing!=null)p.baggageFacing+=yaw;
  if(p.hallMotion)Object.assign(p.hallMotion,gateStationVector(station.lane,p.hallMotion.x,p.hallMotion.z));
  p.queuedIn=null;
}
function withStationPlayer(work){
  return withStationLane(stationPlayer.station,work,stationPlayer);
}

function placeStationPlayer(keepTicket=false,startDistance){
  if(stationRespawn)return;
  if(!ensureStationRuntime())return;
  const previous=stationPlayer;
  if(previous)removeStationPlayer();
  const station=stationTraffic.get(selectedLane().id)??[...stationTraffic.values()][0];
  if(station.lane!==selectedLane())chooseLane(layoutLanes.indexOf(station.lane));
  const requested=byId("passenger-entry").value;
  const side=hasLaneReader(station.lane,requested)?requested:oppositeSide(requested);
  const distance=startDistance??previous?.startDistance??1.48;
  stationPlayer=withStationLane(station,()=>createManualTraveler(side,keepTicket?previous:null),null);
  Object.assign(stationPlayer,{number:0,station,x:(side==="tx"?1:-1)*distance,z:distance>.66?.06:0,startDistance:distance});
  passenger=stationPlayer;
  const point=stationPassengerScenePoint(stationPlayer);
  updateTravelerStationZone(stationPlayer,point.x,point.z);
  lastMotionTime=null;
  byId("view-mode").disabled=false;
  byId("view-mode").value="follow";
  resetFollowView();
  Object.assign(firstView,{azimuth:passenger.facing,elevation:0});
  passengerMessage(mobileLayout?"左のスティックで移動し、右のボタンでIC・きっぷを使えます。":"移動は矢印キー、ICはE長押し、きっぷはFで投入、Tで受け取ります。");
  logEvent("駅運用","操作する旅客を配置",{side,lane:laneNumber(station.lane)});
  syncControlAvailability();
  updateStationStatus();
  canvas.focus({preventScroll:true});
  schedule();
}

function removeStationPlayer(){
  if(!stationPlayer)return;
  cancelManualFenceMotion(stationPlayer);
  endPassengerTap();
  heldKeys.clear();
  passenger=stationPlayer=null;
  followingPassengers.length=0;
  lastMotionTime=null;
  byId("view-mode").value="fixed";
  byId("view-mode").disabled=stationTraffic.size>0;
  syncControlAvailability();
  updateStationStatus();
  schedule();
}

function catchStationPlayer(staff,now){
  if(!stationPlayer || stationRespawn)return;
  const p=stationPlayer;
  staff.job.incident.resolvedAt=now;
  p.stationPursuit=null;
  stationRespawn={lane:p.station.lane.id,side:p.side,readyAt:now+stationCaughtPause+stationCaughtFade,staff};
  logEvent("駅員","操作中の旅客の腕を取って制止",{role:staff.stationRole,lane:laneNumber(p.station.lane)});
  endPassengerTap();
  heldKeys.clear();
  p.moving=p.jogging=false;
  p.controlSpeed=0;
  if(document.pointerLockElement===canvas)document.exitPointerLock();
  byId("view-mode").value="follow";
  resetFollowView();
  const towardStaff=Math.atan2(staff.x-stationWorldX(p),staff.z-p.z-p.station.lane.offset);
  Object.assign(followView,{azimuth:towardStaff+.88,elevation:.28});
  const overlay=byId("station-caught");
  overlay.style.setProperty?.("--caught-pause",stationCaughtPause+"ms");
  overlay.style.setProperty?.("--caught-fade",stationCaughtFade+"ms");
  overlay.hidden=false;
  byId("station-respawn").hidden=true;
}

function resumeStationPlayer(){
  if(!stationRespawn || stationRespawn.staff)return;
  const {lane,side}=stationRespawn;
  stationRespawn=null;
  byId("station-caught").hidden=true;
  const index=layoutLanes.findIndex(item=>item.id===lane);
  if(index>=0)chooseLane(index);
  byId("passenger-entry").value=side;
  placeStationPlayer();
}

function stepStationPlayer(now){
  if(stationRespawn){
    if(stationRespawn.staff && now>=stationRespawn.readyAt){
      releaseStationStaff(stationRespawn.staff);
      stationRespawn.staff=null;
      removeStationPlayer();
      const button=byId("station-respawn");
      button.hidden=false;
      button.focus({preventScroll:true});
    }
    return;
  }
  if(!stationPlayer)return;
  if(stationPlayer.stationHeldBy || stationPlayer.fenceMotion)return;
  withStationPlayer(()=>advancePassengerMovement(now));
  const p=stationPlayer, lane=p.station.lane;
  p.stationarySince=p.moving?null:p.stationarySince??now;
  if(Math.abs(p.x)<.58 && inLane(p.z,lane) || p.cardHeld || p.magneticReach)return;
  const world=gateLocalPoint(lane,p.x,p.z);
  const nearest=[...stationTraffic.values()].reduce((best,item)=>
    laneProximity(item.lane,world)<laneProximity(best.lane,world)?item:best,p.station);
  if(nearest===p.station)return;
  const follow=p.followLaneSelection!==false && selectedLane()===lane;
  rebaseTravelerLane(lane,nearest.lane);
  p.station=nearest;
  if(follow)chooseLane(layoutLanes.indexOf(nearest.lane),true);
  else syncControlAvailability();
}

function stationCounterHome(counter,index){
  if(!stationCounterHomes.has(counter))stationCounterHomes.set(counter,[]);
  const homes=stationCounterHomes.get(counter);
  if(!homes[index]){
    const offset=(index-(stationClerkCount(counter)-1)/2)*.45*stationMeters;
    const [x,,z]=stationFixturePoint(counter,[-.49*stationMeters,0,offset]);
    homes[index]={x,z,yaw:counter.yaw,side:counter.side,gaze:"scan",strictness:"normal"};
  }
  return homes[index];
}

function stationSharingSpace(p,other){
  if(!p || p.liftPosition || other.liftPosition || (p.hallExit?.kind==="elevator" && p.hallExit.id===other.hallExit?.id))return false;
  return p.familyParent===other || other.familyParent===p || p.assists===other || other.assists===p;
}

function stationWalkingPeople(p,concourse=false){
  const people=[...stationStaff.values()].filter(person=>!person.portalJourney?.edgeReturnAt && person.liftPosition!=="car");
  if(concourse || p.stationRole){
    if(stationPlayer && p!==stationPlayer)people.push({...stationPassengerScenePoint(stationPlayer),person:stationPlayer});
    for(const {done,portalTrip,p:traveler} of stationDestinations){
      if(!done && traveler!==p && (!portalTrip || traveler.liftPosition==="landing") &&
        !stationSharingSpace(p,traveler))people.push(traveler);
    }
    for(const station of stationTraffic.values()){
      for(const other of [...station.actors,...station.queues.tx,...station.queues.rx])
        if(other!==p && (p.stationRole || p.manual || Math.abs(other.x)>.59))
          people.push({...gateLocalPoint(station.lane,other.x,other.z),person:other});
    }
  }
  return people;
}

// Indexed positions are in scene coordinates. Keep each actor in one bucket,
// updating it immediately after movement so the next traveler sees that move.
let stationPeopleGrid=null;
const stationPeopleCell=.70;
const stationPeopleBucket=(x,z)=>Math.floor(x/stationPeopleCell)+":"+Math.floor(z/stationPeopleCell);
function refreshStationPeople(){
  const buckets=new Map(),entries=new Map();
  stationPeopleGrid={buckets,entries};
  function add(person,kind,point,station=null,item=null){
    if(entries.has(person))return;
    const entry={person,kind,station,item,order:entries.size};
    entries.set(person,entry);
    indexStationMovement(person,point.x,point.z);
  }
  for(const person of stationStaff.values())if(!person.portalJourney?.edgeReturnAt && person.liftPosition!=="car")add(person,"staff",person);
  if(stationPlayer)add(stationPlayer,"player",stationPassengerScenePoint(stationPlayer));
  for(const item of stationDestinations)if(!item.done && (!item.portalTrip || item.p.liftPosition==="landing"))add(item.p,"hall",item.p,null,item);
  for(const station of stationTraffic.values())for(const group of [station.actors,station.queues.tx,station.queues.rx])
    for(const person of group)add(person,"lane",gateLocalPoint(station.lane,person.x,person.z),station);
}

function indexStationMovement(person,x,z){
  const entry=stationPeopleGrid?.entries.get(person);
  if(!entry)return;
  entry.x=x;entry.z=z;
  const key=stationPeopleBucket(x,z),{buckets}=stationPeopleGrid;
  if(entry.key===key)return;
  const old=buckets.get(entry.key);
  old?.delete(entry);
  if(old && !old.size)buckets.delete(entry.key);
  if(!buckets.has(key))buckets.set(key,new Set());
  buckets.get(key).add(entry);
  entry.key=key;
}

function stationPeopleInBounds(p,x,z,tx,tz,margin,concourse=true,lane=null){
  if(!stationPeopleGrid){
    const people=stationWalkingPeople(p,concourse);
    if(lane)for(const person of lane.actors)if(person!==p && Math.abs(person.x)<=.59)
      people.push({...gateLocalPoint(lane.lane,person.x,person.z),person});
    return people;
  }
  const left=Math.min(x,tx)-margin,right=Math.max(x,tx)+margin;
  const top=Math.min(z,tz)-margin,bottom=Math.max(z,tz)+margin;
  const result=[];
  for(let a=Math.floor(left/stationPeopleCell);a<=Math.floor(right/stationPeopleCell);a++){
    for(let b=Math.floor(top/stationPeopleCell);b<=Math.floor(bottom/stationPeopleCell);b++){
      const bucket=stationPeopleGrid.buckets.get(a+":"+b);
      if(!bucket)continue;
      for(const entry of bucket){
        const {person,kind,item}=entry;
        if(person===p || item?.done || entry.x<left || entry.x>right || entry.z<top || entry.z>bottom)continue;
        if(kind!=="staff" && !concourse && !p?.stationRole)continue;
        if(p && kind==="hall" && stationSharingSpace(p,person))continue;
        if(kind==="lane" && p && !p.stationRole && !p.manual && Math.abs(person.x)<=.59 &&
          !(entry.station===lane && lane.actors.includes(person)))continue;
        result.push(entry);
      }
    }
  }
  return result.sort((a,b)=>a.order-b.order);
}

function stationBodyClearance(p,other){
  return (p.seated || other.seated || p.baggage==="stroller" || other.baggage==="stroller" ||
    p.largeCase || other.largeCase?.49:.37)*stationMeters;
}

function stationBodyRadius(p,nx,nz,yaw=(p.station?.lane??p.queuedIn?.lane)?.setFrame?.yaw??0){
  if(p.seated || p.baggage==="stroller")return .28*stationMeters;
  const angle=(p.facing??0)+(p.twist??0)+yaw*Math.PI/180;
  const lateral=nx*Math.cos(angle)-nz*Math.sin(angle);
  const height=p.height??1.65*stationMeters;
  const width=(p.figure?.width??1)*height*.125;
  const depth=height*(p.baggage==="pack"?.102:.087);
  return Math.sqrt(width**2*lateral**2+depth**2*(1-lateral**2));
}

function stationMaxBodyRadius(p){
  if(p.seated || p.baggage==="stroller")return .28*stationMeters;
  return (p.height??1.65*stationMeters)*Math.max((p.figure?.width??1)*.125,p.baggage==="pack"?.102:.087);
}

function stationFirstBodyContact(p,x,z,tx,tz,people){
  const dx=tx-x,dz=tz-z,length=dx*dx+dz*dz;
  if(length<1e-12)return null;
  const reach=Math.sqrt(length),ownRadius=stationMaxBodyRadius(p);
  let hit=null;
  for(const entry of people){
    const other=entry.person??entry;
    if(other===p || other===p.stationHeldBy)continue;
    const px=x-entry.x,pz=z-entry.z;
    const approaching=px*dx+pz*dz;
    if(approaching>=-1e-8)continue;
    const furthest=reach+Math.max(.12*stationMeters,ownRadius+stationMaxBodyRadius(other));
    const distanceSquared=px*px+pz*pz;
    if(distanceSquared>furthest*furthest || distanceSquared<1e-12)continue;
    const distance=Math.sqrt(distanceSquared);
    const radius=Math.max(.12*stationMeters,
      stationBodyRadius(p,px/distance,pz/distance)+stationBodyRadius(other,px/distance,pz/distance)-.013*stationMeters);
    const gap=distance**2-radius**2;
    const discriminant=approaching**2-length*gap;
    if(discriminant<0)continue;
    const t=gap<=0?0:(-approaching-Math.sqrt(discriminant))/length;
    if(t>=1 || hit && hit.t<=t)continue;
    const qx=px+dx*t,qz=pz+dz*t,normalLength=Math.hypot(qx,qz);
    if(normalLength>1e-6)hit={other,x:entry.x,z:entry.z,t,nx:qx/normalLength,nz:qz/normalLength};
  }
  return hit;
}

function stationWalkingBlocked(p,x,z,tx,tz,people=stationWalkingPeople(p)){
  return stationGateBlocks(x,z,tx,tz,p) || !!stationFirstBodyContact(p,x,z,tx,tz,people);
}

function noteStationBodyImpact(p,nx,nz,now,strength){
  if(p.contactPose && now-p.contactPose.at<640)return false;
  const facing=p.facing??0;
  const lateral=nx*Math.cos(facing)-nz*Math.sin(facing);
  const forward=-nx*Math.sin(facing)-nz*Math.cos(facing);
  p.contactPose={at:now,side:-Math.sign(lateral)||1,roll:-.20*lateral*strength,pitch:.15*forward*strength,strength};
  p.lookTarget=clamp(angleDifference(Math.atan2(-nx,-nz)+Math.PI,facing)*.34,-.55,.55);
  return true;
}

function pushStationBody(p,other,x,z,dx,dz,people,elapsed,now){
  if(other.liftPosition || other.stationHeldBy || p.stationHeldBy || other.staffTask || other===stationRespawn?.staff)return 0;
  const length=Math.hypot(dx,dz);
  if(length<1e-6)return 0;
  const nearby=layoutLanes.find(lane=>{
    const point=gateRelativePoint(lane,x,z);
    return inLane(point.z,lane) && Math.abs(point.x)<.61;
  });
  const boxes=stationCabinetObstacles(other);
  const clear=(tx,tz)=>stationClearSegment(x,z,tx,tz,boxes) &&
    !stationGateBlocks(x,z,tx,tz,other) &&
    !stationFirstBodyContact(other,x,z,tx,tz,people) &&
    !(nearby && laneFlapBlocksSegment(nearby,gateRelativePoint(nearby,x,z),gateRelativePoint(nearby,tx,tz)));
  for(const share of [1,.50]){
    const tx=x+dx*share,tz=z+dz*share;
    if(!clear(tx,tz))continue;
    const step=gateStationVector(other.station?.lane??other.queuedIn?.lane,dx*share,dz*share,true);
    other.x+=step.x;
    other.z+=step.z;
    indexStationMovement(other,tx,tz);
    const moving=other.hallMotion && now-other.hallMotion.at<100 && Math.hypot(other.hallMotion.x,other.hallMotion.z)>.075;
    if(!other.manual && !moving)advancePassengerGait(other,length*share,elapsed);
    if(other.stationRole && !other.job && !other.home?.patrol){
      other.returning=true;
      other.returnSince=now;
    }
    return length*share;
  }
  return 0;
}

// Near contact, the straight segment to a bypass point can already be
// blocked. Solve just the next step along the shared contact plane. Opposite
// normals give the pair opposite tangents, including an exact head-on tie.
function stationPassingStep(p,hit,x,z,dx,dz,people,now,geometryClear){
  const {other,nx,nz}=hit;
  const length=Math.hypot(dx,dz);
  const before=p.passContact;
  const continuing=before?.other===other && before.until>now;
  const partner=other.passContact;
  const mutual=partner?.other===p && partner.until>now;
  const along=(dz*nx-dx*nz)/length;
  const preferred=mutual?partner.side:continuing?before.side:
    Math.abs(along)>.12?Math.sign(along):1;
  const reach=Math.max(length,.34*stationMeters);
  let best=null;
  for(const side of [preferred,-preferred]){
    // At a wall leave the free side to the other person. Never squeeze
    // through a third person, even when the long-range route is clear.
    if(mutual && side!==preferred)continue;
    for(const out of [0,.42,.80]){
      const tangent=side*Math.sqrt(1-out*out);
      const vx=nx*out-nz*tangent,vz=nz*out+nx*tangent;
      const tx=x+vx*length,tz=z+vz*length;
      if(!geometryClear(tx,tz) || stationFirstBodyContact(p,x,z,tx,tz,people))continue;
      const ax=x+vx*reach,az=z+vz*reach;
      const free=geometryClear(ax,az)?stationFirstBodyContact(p,x,z,ax,az,people)?.t??1:0;
      const score=(vx*dx+vz*dz)/length+.75*free+(side===preferred?(continuing?.48:.13):0);
      if(!best || score>best.score)best={score,tx,tz,side};
      if(free===1)break;
    }
  }
  if(!best)return [x,z];
  p.passContact={other,side:best.side,until:now+540};
  return [best.tx,best.tz];
}

function stationResolveBodyContact(p,x,z,tx,tz,people,elapsed,now,geometryClear,freeWalk=false){
  const hit=stationFirstBodyContact(p,x,z,tx,tz,people);
  if(p.passContact?.until<=now)p.passContact=null;
  if(!hit)return [tx,tz];
  const {other,nx,nz,t}=hit;
  const dx=tx-x,dz=tz-z;
  const inward=dx*nx+dz*nz;
  if(freeWalk && !p.manual && !p.forcedPass && !p.running && !p.hallFollow && !p.queuedIn){
    const cx=x+dx*t,cz=z+dz*t;
    return stationPassingStep(p,hit,cx,cz,dx*(1-t),dz*(1-t),people,now,geometryClear);
  }
  const impact=-inward/(Math.max(.001,elapsed)*stationMeters);
  if(impact>.24){
    const strength=clamp(impact*.58,.24,1);
    noteStationBodyImpact(p,nx,nz,now,strength);
    const reacts=noteStationBodyImpact(other,-nx,-nz,now,strength);
    const still=!other.hallMotion || Math.hypot(other.hallMotion.x,other.hallMotion.z)<.075;
    const fromBehind=other.side===p.side && nx*Math.sin(other.facing??0)+nz*Math.cos(other.facing??0)>.36;
    if(reacts && fromBehind && !other.stationRole){
      const turn=angleDifference(Math.atan2(hit.x-x,hit.z-z),other.facing??0);
      other.bumpGlance={angle:(Math.sign(turn)||other.idleSide||1)*.65,until:now+850};
    }else if(reacts && still && !other.manual && !other.job && Math.abs(hit.x)>.63 && impact>.66){
      const step=(.075+.055*strength)*stationMeters;
      other.balanceStep={x:hit.x-nx*step,z:hit.z-nz*step,until:now+370};
    }
  }
  const stopX=x+dx*t,stopZ=z+dz*t;
  const managed=p.manual || p.stationRecovery || p.phase==="push" || p.stationRole && (p.running || p.crossing?.phase==="traverse");
  const sameLane=p.queuedIn && p.queuedIn===(other.queuedIn??other.station);
  const force=(sameLane && !p.manual?0:Math.min(-inward*(1-t)*(managed?.72:.34),elapsed*stationMeters*(managed?.61:.22)))*
    (other.seated || other.baggage==="stroller"?.44:1);
  const pushX=stopX-nx*force,pushZ=stopZ-nz*force;
  const pushed=force>0 && geometryClear(pushX,pushZ)?pushStationBody(p,other,hit.x,hit.z,-nx*force,-nz*force,people,elapsed,now):0;
  const startX=stopX-nx*pushed,startZ=stopZ-nz*pushed;
  const adjusted=pushed?people.map(entry=>(entry.person??entry)===other?
    {x:hit.x-nx*pushed,z:hit.z-nz*pushed,person:other}:entry):people;
  const slideX=startX+(dx-inward*nx)*(1-t)*.82;
  const slideZ=startZ+(dz-inward*nz)*(1-t)*.82;
  if(geometryClear(slideX,slideZ) && !stationFirstBodyContact(p,startX,startZ,slideX,slideZ,adjusted))
    return [slideX,slideZ];
  return [startX,startZ];
}

function stepStationBalance(p,now,elapsed){
  const step=p.balanceStep;
  if(!step)return false;
  if(now>=step.until || walkStationHall(p,step.x,step.z,elapsed,false)){
    p.balanceStep=null;
    if(p.stationRole && !p.home.patrol){p.returning=true;p.returnSince=now;}
  }
  return true;
}

function stationLaneDirection(lane,side){
  return lane.valid &&
    (lane.mode==="both" || lane.mode===(side==="tx"?"entry":"exit")) && hasLaneReader(lane,side);
}
const stationLaneReserved=lane=>!gateHumanDetectionEnabled(lane) || lane.stationGroupReserved;

function stationLaneAvailable(lane){
  return !stationLaneReserved(lane) && !lane.reset && !lane.stationService && !lane.stationServicePending && !magneticPickupLocked(lane);
}
function stationLaneAllows(lane,side){
  return stationLaneDirection(lane,side) && stationLaneAvailable(lane);
}
function stationLaneSupports(lane,p){
  return stationLaneDirection(lane,p.side) && (p.withoutFare || !p.magnetic || hasLaneMagneticReader(lane,p.side)) &&
    (!p.seated || lane.width*cabinetLengthCm>=62);
}
function stationLaneAccepts(lane,p){
  return stationLaneSupports(lane,p) && stationLaneAvailable(lane);
}
function makeStationChild(parent,free=stationRandom()<.64){
  const child=makeStationActor(parent.side,{figure:free?"preschool":"child",withoutFare:free,
    magnetic:!free && parent.magnetic,bad:false,ex:!free && parent.ex,hurry:false,baggage:""});
  parent.familyChild=child;
  child.familyParent=parent;
  child.originZ=parent.originZ;
  child.exitZ=parent.exitZ+.10;
  parent.speed=Math.min(parent.speed,child.speed*1.09);
  return child;
}
function makeStationCompanion(rider){
  const companion=makeStationActor(rider.side,{figure:"woman",baggage:"shoulder",bad:false,magnetic:false,running:false});
  companion.assists=rider;
  rider.companion=companion;
  companion.speed=rider.speed*1.06;
  companion.originZ=rider.originZ+.07;
  companion.exitZ=rider.exitZ+.10;
  return companion;
}
