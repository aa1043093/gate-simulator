const cabinetNames={main:"主機",secondary:"従機",aux:"補機",center:"主機センター機"};
const layoutMachineNames={entry:"入場専用",exit:"出場専用",dual:"入出場兼用"};
const laneSides=["tx","rx"];
const maxLayoutCabinets=24;
const oppositeSide=side=>side==="tx"?"rx":"tx";
const defaultLaneMode=machine=>machine==="dual"?"both":machine;
const layoutDirectionLabels={entry:"入場",exit:"出場",both:"入出場",stop:"中止"};
const formatClearance=width=>String(Math.round(width*10000)/100);
const layoutFormat="eg40-layout-v3";
const cabinetWidth=model.extras.cabinet_width;
const standardClearance=model.extras.clear_passage_width;
// Provisional dimensions, in cabinet-length units (not measured millimetres).
const wideClearance=.50;
const laneWidthKind=lane=>Math.abs(lane.width-wideClearance)<geometryTolerance?"wide":"standard";
function hasPhysicalFlap(lane,pair){
  if(model.extras.station_shinkansen && !lane.entranceFilled)return true;
  return (lane.machine!=="entry" || pair!=="tx-end") && (lane.machine!=="exit" || pair!=="rx-end");
}
const frontWideRoles=model.extras.station_shinkansen?["main","secondary","aux","center"]:["main","secondary"];
const supportsWideFace=face=>!!face && !face.rear && frontWideRoles.includes(face.cabinet.role) && !!model.extras.wide_housing;
const faceUsesWideHousing=(lane,face)=>!!lane.nativeWide && supportsWideFace(face);
const laneFlapScale=(lane,face=lane.faceData.tx)=>laneWidthKind(lane)==="wide" && !faceUsesWideHousing(lane,face) && !face?.rear?
  (wideClearance/2-.0035)/(standardClearance/2-.0035):1;
const legacyJointClearance=.10;
// The layout is a single row of parallel cabinets. These dimensions and sensor
// profiles describe the existing EG40 simulation, whose real dimensions are provisional.
const minimumWalkway=.16;
const geometryTolerance=1e-6;
let nextLayoutId=0;
const newCabinet=(role,front,offset)=>({id:"item-"+(++nextLayoutId),role,front,offset});
const layoutLanes=[], physicalCabinets=[], detachedFaces=[];
const emptyLane={id:null,offset:0,machine:"dual",mode:"stop",valid:false,issues:[],faceData:{}};
let activeLaneIndex=-1;
let stationLaneContext=null;
const laneNumber=(lane,lanes=layoutLanes)=>lanes.length-lanes.indexOf(lane);
const selectedLane=()=>layoutLanes[activeLaneIndex]??emptyLane;
const activeLane=()=>stationLaneContext?.lane??selectedLane();
const lanePose=[1,0,0,0];
const gateX=item=>item?.x??0;
const gatePose=lane=>[1,0,gateX(lane),lane.offset];
const defaultLayoutFrame=Object.freeze({yaw:0,x:0,z:0});
const layoutFrame=project=>project.frame??defaultLayoutFrame;
const layoutFrameMatches=(a,b)=>a.yaw===b.yaw && Math.hypot(a.x-b.x,a.z-b.z)<geometryTolerance;
function layoutFramePoint(frame,x,z,inverse=false){
  const radians=(inverse?-frame.yaw:frame.yaw)*Math.PI/180;
  const c=Math.cos(radians),s=Math.sin(radians);
  if(inverse){x-=frame.x;z-=frame.z;}
  return {x:c*x+s*z+(inverse?0:frame.x),z:-s*x+c*z+(inverse?0:frame.z)};
}
const cabinetYaw=cabinet=>cabinet?.yaw??0;
function gateStationPoint(gate,x,z,inverse=false){
  return gate?.setFrame?layoutFramePoint(gate.setFrame,x,z,inverse):{x,z};
}
function gateStationVector(gate,x,z,inverse=false){
  const angle=(gate?.setFrame?.yaw??0)*Math.PI/180*(inverse?-1:1);
  return {x:Math.cos(angle)*x+Math.sin(angle)*z,z:-Math.sin(angle)*x+Math.cos(angle)*z};
}
function gateStationPoint3(gate,[x,y,z]){
  const point=gateStationPoint(gate,x,z);
  return [point.x,y,point.z];
}
function gateRenderPose(gate,[c,s,x,z]){
  if(!gate?.setFrame)return [c,s,x,z];
  const vector=gateStationVector(gate,c,-s);
  const point=gateStationPoint(gate,x,z);
  return [vector.x,-vector.z,point.x,point.z];
}
const gateLocalPoint=(lane,x,z)=>gateStationPoint(lane,x+gateX(lane),z+lane.offset);
function gateRelativePoint(lane,x,z){
  const point=gateStationPoint(lane,x,z,true);
  return {x:point.x-gateX(lane),z:point.z-lane.offset};
}
function cabinetSetFrames(cabinets){
  const frames=new Map();
  for(let start=0;start<cabinets.length;){
    let end=start+1;
    while(end<cabinets.length && !cabinetSetBoundary(cabinets[end-1],cabinets[end]))end++;
    const first=cabinets[start],last=cabinets[end-1];
    const yaw=cabinetYaw(first);
    if(yaw){
      const x=(gateX(first)+gateX(last))/2,z=(first.offset+last.offset)/2;
      const rotated=layoutFramePoint({yaw,x:0,z:0},x,z);
      const frame={yaw,x:x-rotated.x,z:z-rotated.z};
      for(let i=start;i<end;i++)frames.set(cabinets[i].id,frame);
    }
    start=end;
  }
  return frames;
}
const faceRayTemplates=model.extras.beams.filter(beam=>beam.receiver);
const faceProfiles={
  main:{front:{through:"receive",reader:true,flaps:true},rear:null},
  secondary:{front:{through:"emit",reader:true,flaps:true},rear:null},
  aux:{front:{through:"emit",reader:false,flaps:true},rear:null},
  center:{front:{through:"receive",reader:true,flaps:true},rear:{through:"emit",reader:false,flaps:true}},
};
function layoutBounds(cabinets=physicalCabinets,lanes=layoutLanes){
  const positions=cabinets.map(cabinet=>gateLocalPoint(cabinet,0,0).z);
  return [
    Math.min((lanes[0]?.offset??0)-.72,...positions.map(z=>z-.40)),
    Math.max((lanes.at(-1)?.offset??0)+.72,...positions.map(z=>z+.40)),
  ];
}
const nominalFaceDepth=(cabinetWidth+standardClearance)/2;
function facePose(face){
  return [1,0,gateX(face.cabinet),face.cabinet.offset+(face.side==="tx"?nominalFaceDepth:-nominalFaceDepth)];
}
function oppositeCabinetFaces(a,b){
  return [faceProfiles[a.role][a.front==="tx"?"front":"rear"],
    faceProfiles[b.role][b.front==="rx"?"front":"rear"]];
}
function cabinetSetBoundary(a,b){
  return !oppositeCabinetFaces(a,b).some(Boolean);
}
function clearanceBetween(a,b){
  return b.offset-a.offset-cabinetWidth;
}
function arrangeCabinets(cabinets,previous=cabinets,migrate=false,preferredAnchor=null){
  if(cabinets.length<2)return cabinets;
  const prior=new Map();
  for(let index=1;index<previous.length;index++){
    const a=previous[index-1],b=previous[index];
    prior.set(a.id+":"+a.front+"_"+b.id+":"+b.front,clearanceBetween(a,b));
  }
  const result=[cabinets[0]];
  for(let index=1;index<cabinets.length;index++){
    const a=cabinets[index-1],b=cabinets[index];
    const saved=prior.get(a.id+":"+a.front+"_"+b.id+":"+b.front);
    const [first,second]=oppositeCabinetFaces(a,b);
    const repair=migrate && saved<minimumWalkway && first && second && first.through!==second.through;
    // The station editor can separate complete sets at a back-to-back interface.
    const clearance=cabinetSetBoundary(a,b)?(migrate?0:Math.max(0,saved??0)):
      saved===undefined || repair?standardClearance:Math.max(0,saved);
    const offset=result.at(-1).offset+cabinetWidth+clearance;
    const x=cabinetSetBoundary(a,b)?gateX(b):gateX(result.at(-1));
    result.push({...b,offset,...(b.x!==undefined || x?{x}:{})});
  }
  // Keep the first cabinet that existed before the edit anchored in the scene.
  const anchor=preferredAnchor??previous.find(cabinet=>result.some(item=>item.id===cabinet.id));
  const delta=anchor?anchor.offset-result.find(item=>item.id===anchor.id).offset:0;
  return result.map((item,index)=>{
    const offset=item.offset+delta;
    return Math.abs(cabinets[index].offset-offset)<geometryTolerance && gateX(cabinets[index])===gateX(item)?
      cabinets[index]:{...item,offset};
  });
}
function cabinetFace(cabinet,side,wide=false){
  const rear=cabinet.front!==side;
  const name=rear?"rear":"front";
  const id=cabinet.id+"."+name;
  const profile=faceProfiles[cabinet.role][name];
  const direction=side==="tx"?1:-1;
  const wideHousing=wide?model.extras.wide_housing:null;
  const ports=profile?[...faceRayTemplates,...(wideHousing?.sensors??[])].map(beam=>{
    const [x,y,z]=side==="tx"?beam.start:beam.end;
    const zWorld=rear?cabinet.offset+direction*(cabinetWidth/2+.002):z+facePose({cabinet,side})[3];
    return {id:beam.id,faceId:id,row:beam.row,point:[x+gateX(cabinet),y,zWorld],direction,channel:profile.through};
  }):[];
  return {id,cabinet,side,rear,profile,ports,
    emitting:profile?.through==="emit",readerEnd:profile?.reader?(cabinet.front==="tx"?"entry":"exit"):null};
}
const boundaryKey=faces=>faces.tx.id+"__"+faces.rx.id;
function throughPairs(faces){
  const first=faces.tx.ports, second=new Map(faces.rx.ports.map(port=>[port.id,port]));
  return first.flatMap(port=>{
    const mate=second.get(port.id);
    if(!mate || port.row!==mate.row || port.channel===mate.channel || port.direction===mate.direction ||
        Math.abs(port.point[0]-mate.point[0])>geometryTolerance ||
        Math.abs(port.point[1]-mate.point[1])>geometryTolerance || port.point[2]>=mate.point[2])return [];
    return [{id:port.id,row:port.row,tx:port,rx:mate}];
  });
}
const layoutStateLabel={valid:"成立",error:"不成立"};
const laneLayoutIssue=lane=>lane.id?lane.issues.map(issue=>issue.text).join(" ／ "):"通路候補はありません。";
function evaluateLane(faces,width,settings){
  const issues=[];
  const add=(code,status,text,sides=laneSides)=>issues.push({
    code,status,text,sides,cabinets:sides.map(side=>faces[side].cabinet.id),
  });
  for(const side of laneSides){
    if(!faces[side].profile){
      add("face-profile","error",faceLabel(faces[side])+"には通路用のセンサ・フラップがありません。",[side]);
    }
  }
  const belowMinimum=width+geometryTolerance<minimumWalkway;
  if(belowMinimum)add("clearance-too-narrow","error","筐体間隔 "+formatClearance(width)+"% は通路の下限 "+
    formatClearance(minimumWalkway)+"% 未満です。標準通路幅は "+formatClearance(standardClearance)+"% です。");
  const readerSides=Object.fromEntries(laneSides.flatMap(side=>{
    const end=faces[side].readerEnd;
    return end?[[end,side]]:[];
  }));
  const allowed=Object.keys(readerSides);
  const machine=settings?.machine??(allowed.length===1?allowed[0]:"dual");
  const mode=settings?.mode??defaultLaneMode(machine);
  if(laneSides.every(side=>faces[side].profile)){
    const tx=faces.tx.profile.through;
    const rx=faces.rx.profile.through;
    if(tx===rx)add("optical-pair","error",(tx==="emit"?"投光":"受光")+"側同士です。");
    for(const end of machine==="dual"?["entry","exit"]:[machine]){
      if(!readerSides[end])add("missing-reader","error",(end==="entry"?"入場":"出場")+"端に券・IC読取部がありません。");
    }
  }
  const pairs=throughPairs(faces);
  if(laneSides.every(side=>faces[side].profile) && faces.tx.profile.through!==faces.rx.profile.through){
    if(faceRayTemplates.some(beam=>!pairs.some(pair=>pair.id===beam.id)))add("unmatched-ports","error","対向しない透過形センサがあります。");
    if(!belowMinimum && ((Math.abs(width-standardClearance)>geometryTolerance && Math.abs(width-wideClearance)>geometryTolerance) || laneSides.some(side=>!faces[side].profile.flaps))){
      const spacing="筐体間隔 "+formatClearance(width)+"%（標準 "+formatClearance(standardClearance)+"%）";
      add("equipment-span","error",spacing+"は対応する通路幅ではありません。標準またはワイドを選んでください。");
    }
  }
  const status=issues.length?"error":"valid";
  return {machine,mode,humanDetectionEnabled:settings?.humanDetectionEnabled!==false,entranceFilled:!!(model.extras.entrance_fill && machine!=="dual" && settings?.entranceFilled),
    returnTicketGate:!!(model.extras.entrance_fill && settings?.returnTicketGate),
    admissionShutterEntry:!!model.extras.entrance_fill && settings?.admissionShutterEntry!==false,
    admissionShutterExit:!!(model.extras.entrance_fill && settings?.admissionShutterExit),
    outletLamp:settings?.outletLamp??(model.extras.shinkansen_operator==="central"?"green":"blue"),
    touchHz:settings?.touchHz??null,readerSides,issues,status,valid:status==="valid",pairs};
}
function deriveLayout(project){
  const ordered=[...project.cabinets].sort((a,b)=>a.offset-b.offset);
  const frames=cabinetSetFrames(ordered);
  const cabinets=ordered.map(cabinet=>frames.has(cabinet.id)?{...cabinet,setFrame:frames.get(cabinet.id)}:cabinet);
  const lanes=[];
  for(let index=1;index<cabinets.length;index++){
    const a=cabinets[index-1], b=cabinets[index];
    const width=Math.max(0,clearanceBetween(a,b));
    if(cabinetSetBoundary(a,b))continue;
    const nativeWide=laneWidthKind({width})==="wide" && supportsWideFace({cabinet:a,rear:a.front!=="tx"}) &&
      supportsWideFace({cabinet:b,rear:b.front!=="rx"});
    const faces={tx:cabinetFace(a,"tx",nativeWide),rx:cabinetFace(b,"rx",nativeWide)};
    const id=boundaryKey(faces);
    const evaluated=evaluateLane(faces,width,project.settings[id]);
    const signature=laneConfiguration(evaluated.machine,faces,width,evaluated.entranceFilled);
    lanes.push({id,nativeWide,x:gateX(a),offset:(a.offset+b.offset)/2,setFrame:a.setFrame,width,faceData:faces,signature,...evaluated});
  }
  return {cabinets,lanes};
}
function standardPair(machine,offset){
  return [
    newCabinet(machine==="exit"?"aux":"main","tx",offset),
    newCabinet(machine==="entry"?"aux":machine==="exit"?"main":"secondary","rx",offset+cabinetWidth+standardClearance),
  ];
}
function initialLayout(){
  const [a,b]=standardPair("exit",0);
  const c=newCabinet("main","tx",b.offset+cabinetWidth);
  const d=newCabinet("center","tx",c.offset+cabinetWidth+standardClearance);
  const e=newCabinet("secondary","rx",d.offset+cabinetWidth+standardClearance);
  const origin=(d.offset+e.offset)/2;
  return {cabinets:[a,b,c,d,e].map(cabinet=>({...cabinet,offset:cabinet.offset-origin})),settings:{}};
}
let layoutProject=initialLayout();

function positionLanes(){
  stationNavigationCache.clear();
  const previous=new Map(layoutLanes.map(lane=>[lane.id,lane]));
  const {cabinets,lanes}=deriveLayout(layoutProject);
  layoutLanes.length=physicalCabinets.length=detachedFaces.length=0;
  physicalCabinets.push(...cabinets);
  const attached=new Set();
  for(const geometry of lanes){
    const former=previous.get(geometry.id);
    // Audio and ticket callbacks retain this lane while its layout is edited.
    const lane=former?.signature===geometry.signature?Object.assign(former,geometry):geometry;
    if(lane===former){
      previous.delete(lane.id);
      relocateGateAudio(lane);
    }
    // Every usable lane has a reader state before the first selection.
    // Station operation snapshots and restores it for all lanes together.
    if(lane.valid)lane.fare??=newFareState();
    lane.flapMotion??=newLaneFlaps(lane);
    layoutLanes.push(lane);
    for(const side of laneSides)attached.add(lane.faceData[side].id);
  }
  for(const lane of previous.values())if(lane.audio)stopGateAudio(lane);
  for(const cabinet of cabinets){
    for(const side of cabinet.role==="center"?laneSides:[cabinet.front]){
      const face=cabinetFace(cabinet,side);
      if(attached.has(face.id))continue;
      detachedFaces.push({x:gateX(cabinet),offset:facePose(face)[3],setFrame:cabinet.setFrame,faceData:{[side]:face},valid:false,mode:"stop"});
    }
  }
  rebuildCabinetMeshes();
  pruneBackgroundOptics();
}
function laneTransmitter(lane){
  return laneSides.find(side=>lane.faceData[side]?.emitting);
}
function canChangeLaneMachine(lane,machine){
  return !!lane.id && evaluateLane(lane.faceData,lane.width,{machine}).valid;
}
const laneConfiguration=(machine,faces,width,entranceFilled)=>JSON.stringify([machine,!!entranceFilled,...laneSides.map(side=>{
  const {role,icOnly}=faces[side].cabinet;
  return icOnly?role+"-ic":role;
}),Math.round(width*1e6)]);
function updateLayoutLane(lane,{soundOnly=false}={}){
  if(!lane.id)return;
  const existing=layoutProject.settings[lane.id];
  const setting={...existing,machine:lane.machine,mode:lane.mode,entranceFilled:!!lane.entranceFilled,
    touchHz:lane.touchHz,humanDetectionEnabled:lane.humanDetectionEnabled!==false,
    ...(model.extras.entrance_fill?{returnTicketGate:lane.returnTicketGate,admissionShutterEntry:lane.admissionShutterEntry,
      admissionShutterExit:lane.admissionShutterExit,outletLamp:lane.outletLamp}:{})};
  if(!existing || Object.keys(setting).some(key=>existing[key]!==setting[key])){
    layoutProject.settings[lane.id]=setting;
    // Preserve outside edits to a lane's operation while layout geometry is drafted.
    for(const project of [draftProject,...layoutUndo.map(state=>state.project),...layoutRedo.map(state=>state.project)]){
      if(project && project.settings[lane.id]===existing &&
        laneSides.every(side=>project.cabinets.some(cabinet=>cabinet.id===lane.faceData[side].cabinet.id))){
        project.settings[lane.id]=setting;
      }
    }
  }
  if(soundOnly){storeLayout();return;}
  Object.assign(lane,evaluateLane(lane.faceData,lane.width,setting));
  lane.signature=laneConfiguration(lane.machine,lane.faceData,lane.width,lane.entranceFilled);
  rebuildCabinetMeshes();
  pruneBackgroundOptics();
  storeLayout();
}
function hasLaneReader(lane,side){
  return !!lane.faceData[side]?.readerEnd;
}
function hasLaneMagneticReader(lane,side){
  return hasLaneReader(lane,side) && !lane.faceData[side].cabinet.icOnly;
}
// The roof lamp and end display belong to the standard front assembly.
// Sensor-window lamps are independent of those two parts.
function hasCabinetSignals(face){
  return !!face?.profile && !face.rear && face.cabinet.role!=="aux";
}
function laneModeLabel(lane,mode=lane.mode){
  if(!lane.valid)return layoutStateLabel[lane.status];
  return laneOptions(lane.machine).find(([key])=>key===mode)?.[1] ?? mode;
}
function faceLabel(face){
  if(!face)return "—";
  const type=cabinetNames[face.cabinet.role]+(face.rear?" 裏面":" 表面");
  const channel=face.profile?.through;
  return (face.cabinet.icOnly?"IC専用 ":"")+(channel?type+"・"+(channel==="emit"?"投光":"受光"):type);
}
function configureActiveLane(keepOperation=false){
  const lane=activeLane();
  lanePose[2]=gateX(lane);
  lanePose[3]=lane.offset;
  const machine=byId("lane-machine");
  machine.value=lane.machine;
  buildLaneOptions();
  byId("lane-status").value=(keepOperation?pendingLaneMode:lane.pendingMode)??lane.mode;
  if(!keepOperation){
    pendingLaneMode=lane.valid?lane.pendingMode??null:null;
    laneMode=lane.valid?lane.mode:"stop";
    fare=lane.fare??newFareState();
    if(lane.id)lane.fare=fare;
    const runtime=stationTraffic.get(lane.id);
    passage=runtime?.passage??newPassage();
    blockedThrough=runtime?.blocked??new Set();
    flapPositions=runtime?.flaps??lane.flapMotion??newLaneFlaps(lane);
    if(!stationTraffic.size)applyStandby();
  }
  applyOpticalDirection();
  byId("through-direction").textContent=lane.id?"通路"+laneNumber(lane)+"　"+
    laneSides.map(side=>faceLabel(lane.faceData[side])).join(" ／ "):laneLayoutIssue(lane);
  byId("layout-active").value=String(activeLaneIndex);
  updateLayoutLabels();
  updateLaneHelp();
  syncControlAvailability();
  updateCreditDisplay();
  updateSimulation();
}
function chooseLane(index,keepTraveler=false){
  const next=layoutLanes[index];
  if(!Number.isInteger(index) || !next)return false;
  if(!keepTraveler && stationPlayer)stationPlayer.followLaneSelection=next===stationPlayer.station.lane;
  if(index===activeLaneIndex){
    if(!keepTraveler && focusedCabinetId){
      frameLayout();
      schedule();
    }
    return true;
  }
  if(!stationTraffic.size && (fare.read || passenger?.cardHeld ||
      keepTraveler && (pendingUnfinished(fare) || passenger && passage.side))){
    byId("lane-message").textContent="IC処理または通過が終わってから通路を切り替えられます。";
    return false;
  }
  if(activeLane().id)activeLane().fare=fare;
  if(!stationTraffic.size){
    if(activeLane().valid)activeLane().mode=laneMode;
    activeLane().pendingMode=pendingLaneMode;
  }
  if(!keepTraveler && focusedCabinetId)frameLayout();
  if(keepTraveler && passenger && !stationPlayer)rebaseTravelerLane(activeLane(),next);
  else if(!stationPlayer)stopCurrentTraveler();
  activeLaneIndex=index;
  if(!keepTraveler)try{localStorage.setItem(layoutSelectedLaneKey,next.id);}catch{}
  configureActiveLane();
  if(activeLane().machine!=="dual")byId("passenger-entry").value=activeLane().machine==="exit"?"rx":"tx";
  byId("lane-message").textContent="";
  if(keepTraveler && passenger && !stationPlayer)passengerMessage(allows(passenger.x>0?"tx":"rx")
    ?"読取部へ歩き、Eを長押ししてください。":"この側からは進入できません。");
  return true;
}
function rebaseTravelerLane(old,next){
  const shiftPose=(x,z)=>{
    const point=gateLocalPoint(old,x,z);
    return gateRelativePoint(next,point.x,point.z);
  };
  const turn=((old.setFrame?.yaw??0)-(next.setFrame?.yaw??0))*Math.PI/180;
  for(const traveler of [passenger,...followingPassengers]){
    Object.assign(traveler,shiftPose(traveler.x,traveler.z));
    traveler.facing+=turn;
    if(traveler.bodyHeading!=null)traveler.bodyHeading+=turn;
    if(traveler.baggageFacing!=null)traveler.baggageFacing+=turn;
    if(traveler.travelHeading!=null)traveler.travelHeading+=turn;
  }
  firstView.azimuth+=turn;
  followView.azimuth+=turn;
  const reader=shiftPose(passenger.reader[0],passenger.reader[2]);
  passenger.reader=[reader.x,passenger.reader[1],reader.z];
  passenger.flapContact=null;
  passenger.pushedFlap=null;
  passenger.completed=false;
  passenger.verdict=null;
  passenger.noTicket=false;
  passenger.directionError=null;
  passenger.blockSide=next.fare?.errorSide??null;
  rainbow=null;
}

function followTravelerLane(){
  if(Math.abs(passenger.x)<.543 && inLane(passenger.z,activeLane()) || passage.side || fare.read || passenger.cardHeld)return;
  const world=gateLocalPoint(activeLane(),passenger.x,passenger.z);
  let closest=activeLaneIndex;
  for(const [index,lane] of layoutLanes.entries()){
    if(laneProximity(lane,world)<laneProximity(layoutLanes[closest],world))closest=index;
  }
  if(closest!==activeLaneIndex)chooseLane(closest,true);
}
function laneProximity(lane,world){
  const local=gateRelativePoint(lane,world.x,world.z);
  return Math.abs(local.z)+Math.max(0,Math.abs(local.x)-.75)*.28;
}
function stopCurrentTraveler(){
  passenger=null;
  followingPassengers.length=0;
  heldKeys.clear();
  lastMotionTime=null;
  rainbow=null;
  byId("passenger-start").textContent="旅客を配置";
  passengerMessage("この通路で旅客を開始できます。");
}
function layoutLocked(lanes){
  if(stationTraffic.size)return true;
  const live=activeLane();
  if(layoutLanes.some(lane=>lane!==live && lane.fare?.read))return true;
  if(!passenger && !fare.read)return false;
  const proposed=lanes.find(lane=>lane.id===live.id);
  return !proposed || proposed.mode!==live.mode || proposed.signature!==live.signature || gateX(live)!==gateX(proposed) ||
    !layoutFrameMatches(live.setFrame??defaultLayoutFrame,proposed.setFrame??defaultLayoutFrame);
}
function syncLayoutSize(){
  const picker=byId("layout-active");
  picker.replaceChildren();
  picker.disabled=layoutLanes.length===0;
  if(picker.disabled){
    const option=layoutElement("option","","通路候補なし");
    option.value="-1";
    picker.append(option);
  }
  for(const index of [...layoutLanes.keys()].reverse()){
    const option=document.createElement("option");
    option.value=String(index);
    option.textContent=laneNumber(layoutLanes[index])+"号機";
    picker.append(option);

  }
}
function advanceIdleLanes(now){
  for(const [index,lane] of layoutLanes.entries()){
    if(lane===activeLane() || !lane.fare || lane.reset)continue;
    const before=lane.fare.credits.length;
    const events=advanceLaneFare(lane,lane.fare,now,false);
    const sounded=serviceFareErrorSound(lane);
    if(lane.unpaidAlarm?.breached)advancePassageWarning(lane,now);
    if(events.includes("expired"))logEvent("正券",`通路が空いて${lane.fare.surplusDelayMs/1000}秒経過`,{
      lane:laneNumber(lane),creditsBefore:before,creditsAfter:0,
    });
    if(events.length || sounded)refreshGateMonitor();
    if(lane.fare.closeAt!==null||lane.fare.surplusAt!==null||lane.fare.errorMinimumUntil!==null)schedule();
  }
}


const layoutStorageKey="eg40-applied-layout-v3";
const layoutSelectedLaneKey="eg40-selected-lane-v1";
const layoutHistoryLimit=60;
const layoutUndo=[], layoutRedo=[];
let draftProject, layoutSelection=null, layoutDrag=null, layoutDirty=false, layoutPalette=null;
let layoutSelectedCabinets=new Set(), layoutMultiSelect=false;
let layoutSaved=true;
const cabinetIdPattern=/^item-[1-9]\d{0,8}$/;
const pairIdPattern=/^item-[1-9]\d{0,8}\.(front|rear)__item-[1-9]\d{0,8}\.(front|rear)$/;
const cloneLayout=project=>({cabinets:project.cabinets.map(({setFrame,...cabinet})=>cabinet),settings:{...project.settings},
  ...(project.frame?{frame:{...project.frame}}:{})});
const encodeLayout=project=>JSON.stringify({format:layoutFormat,
  ...(model.extras.legacy_cabinet_width?{cabinetWidth}:{}),cabinets:project.cabinets,settings:project.settings,
  ...(project.frame?{frame:project.frame}:{})},null,2);
function isLaneSetting(value){
  return value && Object.hasOwn(layoutMachineNames,value.machine) &&
    laneOptions(value.machine).some(([mode])=>mode===value.mode) &&
    (value.entranceFilled==null || typeof value.entranceFilled==="boolean") &&
    ["returnTicketGate","admissionShutterEntry","admissionShutterExit","humanDetectionEnabled"].every(key=>value[key]==null || typeof value[key]==="boolean") &&
    (value.outletLamp==null || ["green","blue"].includes(value.outletLamp)) &&
    (value.touchHz==null || (Number.isFinite(value.touchHz) && value.touchHz>=300 && value.touchHz<=4500));
}
function migrateLayout(items){
  if(!Array.isArray(items))throw new Error("旧形式の配置が正しくありません。");
  const cabinets=[], settings={};
  let edge=0, origin=0;
  for(const [index,item] of items.entries()){
    if(item?.kind==="cabinet"){
      if(items[index-1]?.kind==="cabinet")edge+=legacyJointClearance;
      cabinets.push({id:item.id,role:item.role,front:item.front,offset:edge+cabinetWidth/2});
      edge+=cabinetWidth;
    }else if(item?.kind==="lane" && isLaneSetting(item)){
      const left=items[index-1], right=items[index+1];
      if(left?.kind==="cabinet" && right?.kind==="cabinet"){
        const tx=left.id+(left.front==="tx"?".front":".rear");
        const rx=right.id+(right.front==="rx"?".front":".rear");
        settings[tx+"__"+rx]={machine:item.machine,mode:item.mode};
      }
      origin=edge+standardClearance/2;
      edge+=standardClearance;
    }else throw new Error("旧形式の筐体または通路設定が正しくありません。");
  }
  return {cabinets:cabinets.map(item=>({...item,offset:item.offset-origin})),settings};
}
function decodeLayout(json,registerIds=true){
  const source=JSON.parse(json);
  const legacy=source?.format==="eg40-layout-v1" || source?.format==="eg40-layout-v2";
  const project=source?.format==="eg40-layout-v1"?migrateLayout(source.items):source;
  if(!project || (source.format!==layoutFormat && !legacy) ||
     !Array.isArray(project.cabinets) || !project.settings || Array.isArray(project.settings) || typeof project.settings!=="object"){
    throw new Error("対応するEG40配置JSONを選んでください。");
  }
  if(project.cabinets.length>maxLayoutCabinets)throw new Error("筐体は"+maxLayoutCabinets+"台まで配置できます。");
  const ids=new Set();
  let cabinets=project.cabinets.map(cabinet=>{
    if(!cabinet || typeof cabinet.id!=="string" || !cabinetIdPattern.test(cabinet.id) || ids.has(cabinet.id) ||
        !Object.hasOwn(cabinetNames,cabinet.role) || !laneSides.includes(cabinet.front) || !Number.isFinite(cabinet.offset) ||
        Math.abs(cabinet.offset)>120 || cabinet.x!=null && (!Number.isFinite(cabinet.x) || Math.abs(cabinet.x)>1.8) ||
        cabinet.yaw!=null && (!Number.isFinite(cabinet.yaw) || cabinet.yaw<0 || cabinet.yaw>=360)){
      throw new Error("筐体の番号・種類・向き・位置に不正な値があります。");
    }
    ids.add(cabinet.id);
    const {id,role,front,offset}=cabinet;
    return {id,role,front,offset,...(cabinet.x!=null?{x:cabinet.x}:{}),...(cabinet.yaw?{yaw:cabinet.yaw}:{}),
      ...(model.extras.ic_only_cabinets && cabinet.icOnly===true?{icOnly:true}:{})};
  }).sort((a,b)=>a.offset-b.offset);
  const oldWidth=model.extras.legacy_cabinet_width;
  const sourceWidth=source.format==="eg40-layout-v1" || !oldWidth?cabinetWidth:source.cabinetWidth??oldWidth;
  if(sourceWidth!==cabinetWidth && sourceWidth!==oldWidth)throw new Error("筐体幅が配置データの仕様と一致しません。");
  if(cabinets.some((cabinet,index)=>index>0 && cabinet.offset-cabinets[index-1].offset<sourceWidth-geometryTolerance)){
    throw new Error("同じ列で筐体が物理的に重なる位置は指定できません。");
  }
  if(sourceWidth!==cabinetWidth){
    cabinets=cabinets.map((cabinet,index)=>({...cabinet,offset:cabinet.offset+index*(cabinetWidth-sourceWidth)}));
  }
  const settings={};
  for(const [key,value] of Object.entries(project.settings)){
    if(!pairIdPattern.test(key) || !isLaneSetting(value))throw new Error("対向面の運転設定が正しくありません。");
    if(key.split("__").every(face=>ids.has(face.split(".")[0]))){
      const keys=["machine","mode","entranceFilled","touchHz","humanDetectionEnabled",
        "returnTicketGate","admissionShutterEntry","admissionShutterExit","outletLamp"];
      settings[key]=Object.fromEntries(keys.filter(name=>value[name]!=null).map(name=>[name,value[name]]));
    }
  }
  if(registerIds)for(const id of ids)nextLayoutId=Math.max(nextLayoutId,Number(id.slice(5)));
  const frame=project.frame;
  if(frame!=null && (!Number.isFinite(frame.yaw) || frame.yaw<0 || frame.yaw>=360 ||
    !Number.isFinite(frame.x) || Math.abs(frame.x)>500 ||
    !Number.isFinite(frame.z) || Math.abs(frame.z)>500))throw new Error("改札列の向きが正しくありません。");
  return {cabinets:arrangeCabinets(cabinets,cabinets,legacy),settings,...(frame?{frame:{...frame}}:{})};
}
function storeLayout(){
  try{
    localStorage.setItem(layoutStorageKey,encodeLayout(layoutProject));
    layoutSaved=true;
  }catch{
    layoutSaved=false;
  }
}
function resetLayoutDraft(){
  draftProject=cloneLayout(layoutProject);
  layoutDirty=false;
  if(!draftProject.cabinets.some(cabinet=>cabinet.id===layoutSelection) &&
     !deriveLayout(draftProject).lanes.some(lane=>lane.id===layoutSelection))layoutSelection=null;
  layoutSelectedCabinets=new Set(draftProject.cabinets.map(({id})=>id).filter(id=>layoutSelectedCabinets.has(id)));
  layoutDrag=layoutPalette=null;
  layoutUndo.length=layoutRedo.length=0;
}
function selectLayoutCabinet(id,extend=false){
  const selected=extend?new Set(layoutSelectedCabinets):new Set();
  if(extend && selected.has(id))selected.delete(id);
  else selected.add(id);
  layoutSelectedCabinets=selected;
  layoutSelection=selected.has(id)?id:[...selected].at(-1)??null;
  layoutPalette=null;
  renderLayoutEditor();
  byId("layout-blocks").querySelector?.('[data-item="'+id+'"]')?.focus({preventScroll:true});
}
function selectLayoutLane(id){
  layoutSelection=id;
  layoutSelectedCabinets=new Set();
  layoutPalette=null;
  renderLayoutEditor();
  byId("layout-blocks").querySelector?.('[data-lane="'+id+'"]')?.focus();
}
function editLayoutDraft(project,selection=layoutSelection,selected=selection===layoutSelection?layoutSelectedCabinets:new Set([selection])){
  layoutUndo.push({project:draftProject,selection:layoutSelection,selected:layoutSelectedCabinets});
  if(layoutUndo.length>layoutHistoryLimit)layoutUndo.shift();
  layoutRedo.length=0;
  setLayoutDraft(project,selection,selected);
}
function setLayoutDraft(project,selection,selected){
  draftProject=project;
  layoutSelection=selection;
  layoutSelectedCabinets=new Set(project.cabinets.map(({id})=>id).filter(id=>selected.has(id)));
  layoutDrag=layoutPalette=null;
  layoutDirty=encodeLayout(draftProject)!==encodeLayout(layoutProject);
  renderLayoutEditor();
}
function stepLayoutHistory(from,to){
  if(!from.length)return;
  to.push({project:draftProject,selection:layoutSelection,selected:layoutSelectedCabinets});
  const {project,selection,selected}=from.pop();
  setLayoutDraft(project,selection,selected);
}
function commitLayoutDraft(){
  if(!layoutDirty)return false;
  const old=new Map(layoutProject.cabinets.map(item=>[item.id,item]));
  const moved=draftProject.cabinets.filter(item=>{
    const prior=old.get(item.id);
    return !prior || item.offset!==prior.offset || gateX(item)!==gateX(prior) || cabinetYaw(item)!==cabinetYaw(prior);
  });
  if(moved.length && !stationCabinetsClearPortals(draftProject.cabinets,stationFixtures,new Set(moved.map(item=>item.id)),draftProject)){
    byId("layout-message").textContent=byId("station-facility-status").textContent;
    return false;
  }
  return commitLayoutProject(draftProject);
}
function commitLayoutProject(project){
  const oldFrame=layoutFrame(layoutProject),newFrame=layoutFrame(project);
  const turned=!layoutFrameMatches(oldFrame,newFrame);
  if(layoutLocked(deriveLayout(project).lanes) || turned && (passenger || fare.read))return false;
  const preserveDraft=layoutDirty && project!==draftProject;
  const before=preserveDraft?deriveLayout(layoutProject).cabinets:null;
  const keepOperation=!!passenger || !!fare.read;
  const contactId=passenger?.flapContact?.lane.id;
  const selected=activeLane().id;
  const previousIndex=activeLaneIndex;
  layoutProject=cloneLayout(project);
  for(const cabinet of layoutProject.cabinets)nextLayoutId=Math.max(nextLayoutId,Number(cabinet.id.slice(5)));
  if(turned){
    reframeStationFixtures(oldFrame,newFrame);
    fixedView.azimuth-=(newFrame.yaw-oldFrame.yaw)*Math.PI/180;
  }
  positionLanes();
  const index=layoutLanes.findIndex(lane=>lane.id===selected);
  activeLaneIndex=index<0?Math.min(Math.max(0,previousIndex),layoutLanes.length-1):index;
  if(contactId){
    const contactLane=layoutLanes.find(lane=>lane.id===contactId);
    if(contactLane)passenger.flapContact.lane=contactLane;
    else passenger.flapContact=null;
  }
  if(preserveDraft){
    const rebase=edit=>({...rebaseLayoutPlacement(edit,before,physicalCabinets),...(project.frame?{frame:project.frame}:{frame:undefined})});
    draftProject=rebase(draftProject);
    for(const state of [...layoutUndo,...layoutRedo])state.project=rebase(state.project);
    layoutDirty=encodeLayout(draftProject)!==encodeLayout(layoutProject);
  }else resetLayoutDraft();
  storeLayout();
  syncLayoutSize();
  resizeLayoutFloor();
  if(!keepOperation)frameLayout();
  configureActiveLane(keepOperation);
  if(monitorReady){
    buildMonitorColumns();
    refreshGateMonitor();
  }
  if(turned)updateStationEquipment(false);
  const invalid=layoutLanes.filter(lane=>!lane.valid).length;
  byId("layout-message").textContent="配置を適用しました。"+
    (!layoutLanes.length?"通路候補はありません。":invalid?invalid+"通路が不成立です。":"")+
    (layoutSaved?"":"ブラウザに保存できませんでした。全体設定をJSONで保存できます。");
  logEvent("通路構成","配置を変更",{通路数:layoutLanes.length,筐体数:physicalCabinets.length,未成立:invalid});
  return true;
}
function rebaseLayoutPlacement(project,before,after){
  const original=new Map(before.map((cabinet,index)=>[cabinet.id,{index,offset:cabinet.offset,x:gateX(cabinet),yaw:cabinetYaw(cabinet)}]));
  const offsets=new Map(after.map(cabinet=>[cabinet.id,cabinet.offset]));
  const moved=new Map(after.map(cabinet=>[cabinet.id,gateX(cabinet)]));
  const turned=new Map(after.map(cabinet=>[cabinet.id,cabinetYaw(cabinet)]));
  const delta=id=>original.has(id) && offsets.has(id)?offsets.get(id)-original.get(id).offset:0;
  const cabinets=deriveLayout(project).cabinets;
  // Carry over the new position of each gap that the composition editor left
  // untouched. Keep its own order, new cabinets, and manually edited gaps.
  let shift=delta(cabinets.find(cabinet=>original.has(cabinet.id))?.id);
  const adjusted=cabinets.map(({setFrame,yaw,...cabinet},index)=>{
    const prior=cabinets[index-1];
    const a=original.get(prior?.id),b=original.get(cabinet.id);
    if(a && b && b.index===a.index+1 &&
      Math.abs(cabinet.offset-prior.offset-(b.offset-a.offset))<geometryTolerance)
      shift+=delta(cabinet.id)-delta(prior.id);
    const x=b && moved.has(cabinet.id)?gateX(cabinet)+moved.get(cabinet.id)-b.x:gateX(cabinet);
    const angle=b && turned.has(cabinet.id)?normalizeStationYaw((yaw??0)+turned.get(cabinet.id)-b.yaw):yaw;
    return {...cabinet,offset:cabinet.offset+shift,...(x || cabinet.x!==undefined?{x:clamp(x,-1.8,1.8)}:{}),
      ...(angle?{yaw:angle}:{})};
  });
  return {...project,cabinets:arrangeCabinets(adjusted,adjusted)};
}
function layoutElement(tag,className,text){
  const element=document.createElement(tag);
  element.className=className;
  if(text!==undefined)element.textContent=text;
  return element;
}
function layoutAction(title,action,disabled=false){
  const button=layoutElement("button","",title);
  button.type="button";
  button.disabled=disabled;
  button.addEventListener("click",action);
  return button;
}
function updateDraftCabinets(cabinets,selection,selected){
  const ids=new Set(cabinets.map(cabinet=>cabinet.id));
  const settings=Object.fromEntries(Object.entries(draftProject.settings).filter(([key])=>
    key.split("__").every(face=>ids.has(face.split(".")[0]))));
  editLayoutDraft({...draftProject,cabinets,settings},selection,selected);
}
function addLayoutLane(machine,icOnly=false,index=draftProject.cabinets.length){
  const cabinets=draftProject.cabinets;
  if(cabinets.length+2>maxLayoutCabinets)return;
  const last=cabinets.at(-1);
  const pair=standardPair(machine,last?last.offset+cabinetWidth:0);
  if(last && !cabinetSetBoundary(last,pair[0]))for(const cabinet of pair)cabinet.offset+=standardClearance;
  if(icOnly && model.extras.ic_only_cabinets)for(const cabinet of pair)cabinet.icOnly=true;
  const ordered=[...cabinets];
  ordered.splice(index,0,...pair);
  const id=boundaryKey({tx:cabinetFace(pair[0],"tx"),rx:cabinetFace(pair[1],"rx")});
  editLayoutDraft({...draftProject,cabinets:arrangeCabinets(ordered,[...cabinets,...pair]),
    settings:{...draftProject.settings,[id]:{machine,mode:defaultLaneMode(machine)}}},pair[0].id,new Set(pair.map(cabinet=>cabinet.id)));
}
function replaceDraftCabinet(id,changes){
  const previous=draftProject.cabinets;
  updateDraftCabinets(arrangeCabinets(previous.map(cabinet=>cabinet.id===id?{...cabinet,...changes}:cabinet),previous),id);
}
function setDraftGap(index,width,selection){
  const cabinets=draftProject.cabinets;
  if(cabinetSetBoundary(cabinets[index],cabinets[index+1]))return;
  const difference=clearanceBetween(cabinets[index],cabinets[index+1]);
  if(Math.abs(width-difference)<geometryTolerance)return;
  updateDraftCabinets(cabinets.map((cabinet,i)=>i>index?{...cabinet,offset:cabinet.offset+width-difference}:cabinet),selection);
}
function layoutCabinetMove(index,ids){
  const cabinets=draftProject.cabinets;
  const moving=cabinets.filter(cabinet=>ids.includes(cabinet.id));
  if(!moving.length)return null;
  const ordered=cabinets.filter(cabinet=>!ids.includes(cabinet.id));
  const removedBefore=cabinets.slice(0,index).filter(cabinet=>ids.includes(cabinet.id)).length;
  ordered.splice(index-removedBefore,0,...moving);
  return ordered.some((cabinet,i)=>cabinet!==cabinets[i])?ordered:null;
}
function insertCabinet(index,source){
  if(!source)return;
  if(source.machine){addLayoutLane(source.machine,source.icOnly,index);return;}
  const before=draftProject.cabinets;
  if(source.id){
    const ids=source.ids??[source.id];
    const ordered=layoutCabinetMove(index,ids);
    if(ordered){
      const anchor=before.find(cabinet=>!ids.includes(cabinet.id));
      updateDraftCabinets(arrangeCabinets(ordered,before,false,anchor),source.id,new Set(ids));
    }
  }else if(before.length<maxLayoutCabinets){
    const cabinet=newCabinet(source.role,index===0?"tx":"rx",0);
    const ordered=[...before];
    ordered.splice(index,0,cabinet);
    updateDraftCabinets(arrangeCabinets(ordered,before),cabinet.id);
  }
}
function showInsertionTargets(){
  const wrap=byId("layout-blocks");
  wrap.setAttribute("data-inserting",layoutDrag?"drag":layoutPalette?"palette":"none");
  for(const marker of wrap.querySelectorAll?.(".layout-insertion")??[]){
    const at=Number(marker.getAttribute("data-slot"));
    marker.disabled=!!layoutDrag?.id && !layoutCabinetMove(at,layoutDrag.ids??[layoutDrag.id]);
  }
}
let layoutPointer=null;
function bindLayoutDrag(button,source){
  button.addEventListener("pointerdown",event=>{
    if(!event.isPrimary || event.button!==0 || layoutPointer)return;
    const rect=button.getBoundingClientRect();
    const selected=source.id && layoutSelectedCabinets.has(source.id)?{...source,ids:[...layoutSelectedCabinets]}:source;
    layoutPointer={source:selected,button,id:event.pointerId,startX:event.clientX,startY:event.clientY,
      offsetX:event.clientX-rect.left,offsetY:event.clientY-rect.top,rect};
  });
}
function moveLayoutPointer(event){
  const pointer=layoutPointer;
  if(!pointer || event.pointerId!==pointer.id)return;
  if(!pointer.preview){
    if(Math.hypot(event.clientX-pointer.startX,event.clientY-pointer.startY)<5)return;
    layoutDrag=pointer.source;
    pointer.button.setPointerCapture(pointer.id);
    const preview=pointer.button.cloneNode(true);
    preview.classList.add("layout-drag-preview");
    preview.removeAttribute("id");
    preview.removeAttribute("data-item");
    preview.removeAttribute("aria-pressed");
    preview.tabIndex=-1;
    preview.setAttribute("aria-hidden","true");
    preview.querySelectorAll(".layout-flap").forEach(leaf=>leaf.remove());
    if(pointer.source.ids?.length>1)preview.append(layoutElement("span","layout-drag-count",pointer.source.ids.length+"台"));
    preview.style.width=pointer.rect.width+"px";
    preview.style.height=pointer.rect.height+"px";
    byId("layout-editor").append(preview);
    pointer.preview=preview;
    pointer.sources=pointer.source.ids?.length>1?
      [...byId("layout-blocks").querySelectorAll("[data-item]")].filter(item=>pointer.source.ids.includes(item.getAttribute("data-item"))):[pointer.button];
    for(const button of pointer.sources)button.setAttribute("data-drag-source","");
    showInsertionTargets();
  }
  pointer.preview.style.transform="translate3d("+
    (event.clientX-pointer.offsetX)+"px,"+(event.clientY-pointer.offsetY)+"px,0)";
  const target=document.elementFromPoint(event.clientX,event.clientY)?.closest(".layout-insertion");
  const next=target && !target.disabled && byId("layout-blocks").contains(target)?target:null;
  if(next!==pointer.target){
    pointer.target?.removeAttribute("data-drop");
    next?.setAttribute("data-drop","over");
    pointer.target=next;
  }
}
function clearInsertionCursor(){
  const pointer=layoutPointer;
  layoutPointer=null;
  layoutDrag=null;
  if(pointer?.preview){
    pointer.target?.removeAttribute("data-drop");
    pointer.preview.remove();
    for(const button of pointer.sources)button.removeAttribute("data-drag-source");
    if(pointer.button.hasPointerCapture(pointer.id))pointer.button.releasePointerCapture(pointer.id);
    pointer.button.setAttribute("data-skip-drag-click","");
    setTimeout(()=>pointer.button.removeAttribute("data-skip-drag-click"),0);
  }
  showInsertionTargets();
}
function finishLayoutPointer(event){
  if(event.pointerId!==layoutPointer?.id)return;
  if(layoutPointer.preview && event.type==="pointerup")moveLayoutPointer(event);
  const {target,source}=layoutPointer;
  clearInsertionCursor();
  if(event.type==="pointerup" && target)insertCabinet(Number(target.getAttribute("data-slot")),source);
}
function layoutInsertion(index,description){
  const marker=layoutAction("",()=>insertCabinet(index,layoutPalette));
  marker.className="layout-insertion";
  marker.setAttribute("data-slot",String(index));
  marker.setAttribute("aria-label",description+(layoutPalette?.machine?"に標準配置を追加":"に筐体を挿入"));
  return marker;
}

const layoutCabinetPixels=48;
const cabinetNumber=cabinet=>"筐体 "+cabinet.id.slice(5);
function updateLayoutScrollNote(){
  const scroll=byId("layout-blocks").closest?.(".layout-scroll");
  if(scroll?.clientWidth)byId("layout-scroll-note").hidden=scroll.scrollWidth<=scroll.clientWidth+1;
}
function renderLayoutEditor(){
  const wrap=byId("layout-blocks");
  wrap.replaceChildren();
  const {cabinets,lanes}=deriveLayout(draftProject);
  const laneNumbers=new Map(lanes.map(lane=>[lane.id,laneNumber(lane,lanes)]));
  const adjacent=lanes.filter(lane=>laneSides.some(side=>lane.faceData[side].cabinet.id===layoutSelection));
  const issues=lanes.flatMap(lane=>lane.issues.map(issue=>({...issue,number:laneNumbers.get(lane.id),laneId:lane.id})));
  const related=new Set(issues.filter(issue=>issue.cabinets.includes(layoutSelection)).flatMap(issue=>issue.cabinets));
  const list=byId("layout-errors");
  list.replaceChildren(...issues.map(issue=>{
    const entry=layoutElement("li","layout-error-detail");
    entry.setAttribute("data-status",issue.status);
    entry.append(layoutAction(issue.number+"号機　"+issue.text,()=>selectLayoutLane(issue.laneId)));
    return entry;
  }));
  list.hidden=!issues.length;
  const invalid=lanes.filter(lane=>!lane.valid).length;
  const locked=layoutDirty && layoutLocked(lanes);
  byId("layout-close").textContent=layoutDirty?"閉じる（編集を保持）":"閉じる";
  byId("layout-apply").disabled=!layoutDirty || locked;
  byId("layout-revert").disabled=!layoutDirty;
  byId("layout-undo").disabled=!layoutUndo.length;
  byId("layout-redo").disabled=!layoutRedo.length;
  byId("layout-message").textContent=layoutPalette?"平面図の挿入位置を選んでください。":
    locked?"操作中の通路を変更するには、旅客操作またはIC処理を終了してください。":
    layoutSelectedCabinets.size>1?layoutSelectedCabinets.size+"台を選択中。選んだ筐体をドラッグしてまとめて移動できます。":
    !lanes.length?"通路候補なし。筐体の間隔を広げるか、標準配置を追加できます。":
    invalid?invalid+"通路が不成立です。配置は保持され、有効な通路のみ稼働します。":
    layoutDirty?"編集した配置を3Dに反映できます。":"適用中の配置を表示しています。";
  for(const machine of Object.keys(layoutMachineNames)){
    const button=byId("layout-add-"+machine);
    button.disabled=cabinets.length+2>maxLayoutCabinets;
    button.setAttribute("aria-pressed",String(layoutPalette?.machine===machine && !layoutPalette.icOnly));
  }
  byId("layout-add-ic").disabled=cabinets.length+2>maxLayoutCabinets;
  byId("layout-add-ic").setAttribute("aria-pressed",String(!!layoutPalette?.icOnly));
  for(const role of Object.keys(cabinetNames)){
    const button=byId("layout-cabinet-"+role);
    button.disabled=cabinets.length>=maxLayoutCabinets;
    button.setAttribute("aria-pressed",String(layoutPalette?.role===role));
  }

  const laneAt=new Map(lanes.map(lane=>[lane.faceData.rx.cabinet.id,lane]));
  // Viewed from the fare-unpaid area. Positive Z appears on the left.
  const edgeSlot=(index,name)=>{
    const edge=layoutElement("div","layout-edge-slot");
    edge.append(layoutInsertion(index,name));
    return edge;
  };
  wrap.append(edgeSlot(cabinets.length,cabinets.length?"左端":"平面図"));
  for(let index=cabinets.length-1;index>=0;index--){
    const item=cabinets[index];
    const button=layoutAction("",event=>selectLayoutCabinet(item.id,layoutMultiSelect || event.shiftKey || event.ctrlKey || event.metaKey));
    button.setAttribute("data-item",item.id);
    button.setAttribute("data-front",item.front);
    button.setAttribute("aria-pressed",String(layoutSelectedCabinets.has(item.id)));
    button.setAttribute("data-related",String(related.has(item.id)));
    button.className="layout-cabinet"+(item.role==="center"?" layout-center":"");
    button.style.width=layoutCabinetPixels+"px";
    bindLayoutDrag(button,{id:item.id});
    const wideFace=lanes.find(lane=>laneSides.some(side=>lane.faceData[side].cabinet===item &&
      faceUsesWideHousing(lane,lane.faceData[side])));
    button.append(layoutElement("span","layout-cabinet-id",cabinetNumber(item)),
      layoutElement("span","layout-housing",cabinetNames[item.role]),
      ...(wideFace?[layoutElement("span","layout-face","ワイド")]:[]),
      ...(item.icOnly?[layoutElement("span","layout-face","IC専用")]:[]));
    const facing=item.front==="tx"?"左":"右";
    button.setAttribute("aria-label",cabinetNumber(item)+" "+cabinetNames[item.role]+(item.icOnly?" IC専用":"")+"、表面は"+facing+"向き");
    const face=layoutElement("span","layout-face",item.front==="tx"?"◀ 表":"表 ▶");
    face.setAttribute("aria-hidden","true");
    button.append(face);
    if(cabinetFace(item,item.front).readerEnd){
      const reader=layoutElement("span","layout-reader");
      reader.setAttribute("data-end",item.front==="tx"?"outside":"inside");
      reader.setAttribute("aria-hidden","true");
      button.append(reader);
    }
    if(item.role==="center" && laneAt.has(item.id) && laneAt.has(cabinets[index+1]?.id)){
      button.append(layoutElement("span","layout-shared","共用"));
    }
    // Draw equipment on the actual face, including the center cabinet's rear.
    for(const side of laneSides){
      const face=cabinetFace(item,side);
      if(!face.profile?.flaps)continue;
      const adjoining=lanes.find(lane=>lane.faceData[side].id===face.id);
      for(const pair of ["tx-end","rx-end"]){
        if(adjoining && !hasPhysicalFlap(adjoining,pair))continue;
        const leaf=layoutElement("span","layout-flap");
        if(adjoining && faceUsesWideHousing(adjoining,face))leaf.setAttribute("data-wide","");
        leaf.setAttribute("data-side",side);
        leaf.setAttribute("data-end",pair);
        leaf.setAttribute("data-open",String(!adjoining || !restingFlapClosed(adjoining,pair)));
        leaf.setAttribute("aria-hidden","true");
        button.append(leaf);
      }
    }
    wrap.append(button);

    if(index>0){
      const right=cabinets[index-1];
      const lane=laneAt.get(item.id);
      const gap=layoutElement("div","layout-gap");
      const betweenSets=cabinetSetBoundary(right,item);
      gap.style.flexBasis=(betweenSets?Math.min(24,Math.max(0,clearanceBetween(right,item))*80):lane && laneWidthKind(lane)==="wide"?112:86)+"px";
      if(lane){
        const label=layoutAction("",()=>selectLayoutLane(lane.id));
        label.className="layout-lane-label";
        label.setAttribute("data-lane",lane.id);
        label.setAttribute("aria-pressed",String(layoutSelection===lane.id));
        label.setAttribute("aria-label",laneNumbers.get(lane.id)+"号機の設定");
        label.setAttribute("data-status",lane.status);
        label.append(layoutElement("strong","",laneNumbers.get(lane.id)+"号機"),
          layoutElement("span","",layoutDirectionLabels[lane.mode]));
        if(laneWidthKind(lane)==="wide")label.append(layoutElement("small","layout-wide","ワイド"));
        if(!lane.valid)label.append(layoutElement("small","",layoutStateLabel[lane.status]));
        gap.append(label);
      }
      gap.append(layoutInsertion(index,cabinetNumber(item)+"と"+cabinetNumber(right)+"の間"));
      wrap.append(gap);
    }
  }
  if(cabinets.length)wrap.append(edgeSlot(0,"右端"));
  showInsertionTargets();
  const selectedLane=lanes.find(lane=>lane.id===layoutSelection);
  if(selectedLane){
    const panel=byId("layout-properties");
    panel.replaceChildren();
    panel.setAttribute("data-cabinet",layoutSelection);
    panel.append(layoutElement("h3","",laneNumbers.get(selectedLane.id)+"号機の設定"));
    renderLaneControls(panel,selectedLane,laneNumbers.get(selectedLane.id),cabinets);
  }else renderLayoutProperties(cabinets,adjacent,laneNumbers);
  updateLayoutScrollNote();
}

function editLaneSetting(lane,machine){
  editLayoutDraft({...draftProject,settings:{...draftProject.settings,
    [lane.id]:{...draftProject.settings[lane.id],machine,mode:defaultLaneMode(machine)}}});
}

function renderLaneControls(panel,lane,number,cabinets){
  for(const side of ["rx","tx"]){
    const face=lane.faceData[side];
    panel.append(layoutElement("p","layout-meta",(side==="rx"?"左":"右")+"："+cabinetNumber(face.cabinet)+"　"+faceLabel(face)));
  }
  for(const issue of lane.issues)panel.append(layoutElement("p","layout-error-detail",issue.text));
  const direction=layoutElement("label","layout-replace","通路の種類");
  const options=document.createElement("select");
  options.setAttribute("data-control","lane-machine");
  for(const [value,name] of Object.entries(layoutMachineNames)){
    const option=layoutElement("option","",name);option.value=value;options.append(option);
  }
  options.value=lane.machine;
  options.addEventListener("change",()=>editLaneSetting(lane,options.value));
  direction.append(options);
  panel.append(direction);
  const widthLabel=layoutElement("label","layout-replace","通路幅");
  const widths=document.createElement("select");
  widths.setAttribute("data-control","lane-width");
  for(const [value,name] of [["standard","標準"],["wide","ワイド"]]){
    const option=layoutElement("option","",name);option.value=value;widths.append(option);
  }
  const supportedWidth=[standardClearance,wideClearance].some(width=>Math.abs(lane.width-width)<geometryTolerance);
  if(!supportedWidth){
    const unsupported=layoutElement("option","","未対応の幅（"+formatClearance(lane.width)+"%）");
    unsupported.value="unsupported";unsupported.disabled=true;widths.append(unsupported);
  }
  widths.value=supportedWidth?laneWidthKind(lane):"unsupported";
  widths.addEventListener("change",()=>setDraftGap(cabinets.findIndex(item=>item.id===lane.faceData.tx.cabinet.id),
    widths.value==="wide"?wideClearance:standardClearance,layoutSelection));
  widthLabel.append(widths);
  if(laneWidthKind(lane)==="wide")widthLabel.append(layoutElement("small","layout-meta",
    lane.nativeWide?"ワイドの実寸は暫定値です。":"この組み合わせでは標準筐体を使います。"));
  panel.append(widthLabel);
  if(model.extras.entrance_fill && lane.machine!=="dual"){
    const label=layoutElement("label","layout-replace","進入側のフラップ");
    const leaf=document.createElement("select");
    leaf.setAttribute("data-control","entrance-flap");
    for(const [value,name] of [["flap","フラップあり"],["plate","金属板で埋める"]]){
      const option=layoutElement("option","",name);option.value=value;leaf.append(option);
    }
    leaf.value=lane.entranceFilled?"plate":"flap";
    leaf.addEventListener("change",()=>editLayoutDraft({...draftProject,settings:{...draftProject.settings,
      [lane.id]:{...draftProject.settings[lane.id],machine:lane.machine,mode:lane.mode,entranceFilled:leaf.value==="plate"}}}));
    label.append(leaf);
    panel.append(label);
  }
  if(model.extras.entrance_fill){
    for(const [key,title,on,off] of [
      ["returnTicketGate","取出口のきっぷとフラップ","抜き取りまで閉扉・通過で即閉扉","通常"],
      ["admissionShutterEntry","入場券　入場側のシャッター","通過まで閉","通常"],
      ["admissionShutterExit","入場券　出場側のシャッター","通過まで閉","通常"],
      ["outletLamp","切符排出部のランプ","緑","青"],
    ]){
      const label=layoutElement("label","layout-replace",title),select=document.createElement("select");
      select.setAttribute("data-control",key);
      const colors=key==="outletLamp";
      for(const [value,name] of [[colors?"green":"on",on],[colors?"blue":"off",off]]){
        const option=layoutElement("option","",name);option.value=value;select.append(option);
      }
      select.value=colors?lane[key]:lane[key]?"on":"off";
      select.addEventListener("change",()=>editLayoutDraft({...draftProject,settings:{...draftProject.settings,
        [lane.id]:{...draftProject.settings[lane.id],machine:lane.machine,mode:lane.mode,
          [key]:colors?select.value:select.value==="on"}}}));
      label.append(select);panel.append(label);
    }
  }
  const activeIndex=layoutLanes.findIndex(candidate=>candidate.id===lane.id);
  panel.append(layoutAction(number+"号機を操作",()=>{
    if(chooseLane(activeIndex))byId("layout-editor").close();
  },activeIndex<0 || layoutDirty || !lane.valid));
}
function addGapControl(panel,cabinets,index,title){
  const a=cabinets[index], b=cabinets[index+1];
  if(cabinetSetBoundary(a,b)){
    panel.append(layoutElement("p","layout-meta",title+"　セット間隔は駅レイアウト編集で調整"));
    return;
  }
  const width=clearanceBetween(a,b);
  const label=layoutElement("label","layout-replace",title+"（筐体全長に対する％）");
  const field=document.createElement("input");
  field.type="number";
  field.min=0;
  field.max=200;
  field.step="any";
  field.value=formatClearance(width);
  field.addEventListener("change",()=>{
    if(field.value!=="" && field.validity?.valid!==false){
      setDraftGap(index,Number(field.value)/100,layoutSelection);
    }
  });
  label.append(field);
  const snaps=layoutElement("div","layout-move");
  snaps.append(layoutAction("標準通路幅",()=>setDraftGap(index,standardClearance,layoutSelection)));
  panel.append(label,snaps);
}
function renderLayoutProperties(cabinets,adjacent,laneNumbers){
  const panel=byId("layout-properties");
  const openSections=new Map();
  if(panel.getAttribute?.("data-cabinet")===layoutSelection){
    for(const section of panel.querySelectorAll("details[data-section]")){
      openSections.set(section.getAttribute("data-section"),section.open);
    }
  }
  panel.replaceChildren();
  panel.setAttribute("data-cabinet",layoutSelection??"");
  if(layoutSelectedCabinets.size>1){
    panel.append(layoutElement("h3","",layoutSelectedCabinets.size+"台を選択中"));
    return;
  }
  const section=(key,caption,defaultOpen=false)=>{
    const detail=layoutElement("details","layout-detail");
    detail.setAttribute("data-section",key);
    detail.open=openSections.get(key)??defaultOpen;
    detail.append(layoutElement("summary","",caption));
    return detail;
  };
  const index=cabinets.findIndex(item=>item.id===layoutSelection);
  const item=cabinets[index];
  if(!item){
    panel.append(layoutElement("p","layout-meta",cabinets.length?
      "筐体をクリックして種類・向きを、通路をクリックして通行方向・幅を設定できます。":"筐体を追加してください。"));
    return;
  }
  panel.append(layoutElement("h3","",cabinetNumber(item)+"　"+cabinetNames[item.role]));
  const label=layoutElement("label","layout-replace","筐体の種類");
  const picker=document.createElement("select");
  for(const [value,name] of Object.entries(cabinetNames)){
    const option=layoutElement("option","",name);
    option.value=value;
    picker.append(option);
  }
  picker.value=item.role;
  picker.addEventListener("change",()=>replaceDraftCabinet(item.id,{role:picker.value}));
  label.append(picker);
  panel.append(label);
  if(model.extras.ic_only_cabinets){
    const media=layoutElement("label","layout-replace","対応する媒体");
    const variants=document.createElement("select");
    for(const [value,name] of [["combined","磁気券・IC対応"],["ic","IC専用"]]){
      const option=layoutElement("option","",name);
      option.value=value;
      variants.append(option);
    }
    variants.value=item.icOnly?"ic":"combined";
    variants.addEventListener("change",()=>replaceDraftCabinet(item.id,{icOnly:variants.value==="ic"||undefined}));
    media.append(variants);
    panel.append(media);
  }
  panel.append(layoutAction("3Dで位置を確認",()=>{
    focusCabinetInView(item.id);
    byId("layout-editor").close();
  },layoutDirty || !!passenger));
  panel.append(layoutAction("筐体の向きを反転",()=>replaceDraftCabinet(item.id,{front:oppositeSide(item.front)})));
  const movement=layoutElement("div","layout-move");
  movement.append(layoutAction("← 左へ",()=>insertCabinet(index+2,{id:item.id}),index===cabinets.length-1),
    layoutAction("右へ →",()=>insertCabinet(index-1,{id:item.id}),index===0));
  panel.append(movement);
  const spacing=section("spacing","隣の筐体との間隔");
  if(index+1<cabinets.length)addGapControl(spacing,cabinets,index,"左側との間隔");
  if(index>0)addGapControl(spacing,cabinets,index-1,"右側との間隔");
  if(cabinets.length>1)panel.append(spacing);
  const detail=section("faces","筐体の面・機器");
  for(const side of laneSides){
    const face=cabinetFace(item,side);
    const lane=adjacent.find(candidate=>candidate.faceData[side].id===face.id);
    const destination=lane?laneNumbers.get(lane.id)+"号機側":"隣接する通路なし";
    const equipment=face.profile?(face.readerEnd?" ／ "+(face.readerEnd==="entry"?"入場":"出場")+"端に読取部":" ／ 読取部なし"):" ／ 通路用の機器なし";
    detail.append(layoutElement("p","layout-meta",faceLabel(face)+"　"+destination+equipment));
  }
  panel.append(detail);
  for(const lane of adjacent){
    panel.append(layoutAction(laneNumbers.get(lane.id)+"号機の設定を開く",()=>selectLayoutLane(lane.id)));
  }
  panel.append(layoutAction("この筐体を削除",()=>updateDraftCabinets(arrangeCabinets(cabinets.filter(candidate=>candidate!==item),cabinets),null)));
}
function setupLayout(){
  window.addEventListener("pointermove",moveLayoutPointer);
  window.addEventListener("pointerup",finishLayoutPointer);
  window.addEventListener("pointercancel",finishLayoutPointer);
  window.addEventListener("blur",clearInsertionCursor);
  const editor=byId("layout-editor");
  editor.addEventListener("dragstart",event=>event.preventDefault());
  // A canceled drag can still synthesize a click on its original button.
  editor.addEventListener("click",event=>{
    if(event.detail && event.target.closest("[data-skip-drag-click]")){
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },true);
  editor.addEventListener("keydown",event=>{
    if(event.key!=="Escape" || !layoutPointer?.preview && !layoutPalette)return;
    event.preventDefault();
    if(layoutPointer?.preview)clearInsertionCursor();
    else{layoutPalette=null;renderLayoutEditor();}
  });
  try{
    const stored=localStorage.getItem(layoutStorageKey)??localStorage.getItem("eg40-applied-layout-v2")??localStorage.getItem("eg40-applied-layout-v1");
    if(stored){
      layoutProject=decodeLayout(stored);
      fixedView.azimuth-=layoutFrame(layoutProject).yaw*Math.PI/180;
    }
  }catch{
    layoutSaved=false;
  }
  byId("layout-apply").addEventListener("click",commitLayoutDraft);
  new ResizeObserver(updateLayoutScrollNote).observe(byId("layout-blocks"));
  byId("layout-revert").addEventListener("click",()=>{
    editLayoutDraft(cloneLayout(layoutProject),layoutProject.cabinets.some(cabinet=>cabinet.id===layoutSelection)?layoutSelection:null);
  });
  byId("layout-undo").addEventListener("click",()=>stepLayoutHistory(layoutUndo,layoutRedo));
  byId("layout-redo").addEventListener("click",()=>stepLayoutHistory(layoutRedo,layoutUndo));
  const choosePlacement=(id,source)=>{
    byId(id).addEventListener("click",()=>{
      layoutPalette=layoutPalette?.control===id?null:{...source,control:id};
      renderLayoutEditor();
    });
  };
  for(const machine of Object.keys(layoutMachineNames))choosePlacement("layout-add-"+machine,{machine});
  byId("layout-add-ic").hidden=!model.extras.ic_only_cabinets;
  choosePlacement("layout-add-ic",{machine:"dual",icOnly:true});
  const multi=byId("layout-multi-select");
  multi.addEventListener("click",()=>{
    layoutMultiSelect=!layoutMultiSelect;
    multi.setAttribute("aria-pressed",String(layoutMultiSelect));
  });
  for(const role of Object.keys(cabinetNames)){
    const button=byId("layout-cabinet-"+role);
    choosePlacement(button.id,{role});
    bindLayoutDrag(button,{role});
  }
  positionLanes();
  activeLaneIndex=layoutLanes.length-1;
  try{
    const stored=localStorage.getItem(layoutSelectedLaneKey);
    const index=layoutLanes.findIndex(lane=>lane.id===stored);
    if(index>=0)activeLaneIndex=index;
  }catch{}
  syncLayoutSize();
  resizeLayoutFloor();
  frameLayout();
  resetLayoutDraft();
  renderLayoutEditor();
  const choice=byId("layout-active");
  choice.addEventListener("change",()=>{
    if(!chooseLane(Number(choice.value)))choice.value=String(activeLaneIndex);
  });
  configureActiveLane();
}
function updateLayoutLabels(){
  if(layoutDirty || !byId("layout-editor").open)return;
  draftProject=cloneLayout(layoutProject);
  renderLayoutEditor();
}
