function dispatchStationStaff(item,now,active=null){
  if(stationStaffPausedAt!=null)return;
  const p=item?.p??active;
  if(stationPublicWitness && stationPublicWitness.suspect===p && !stationPublicWitness.handingOff)return;
  const pursuit=p?.stationPursuit;
  const incident=pursuit?.pursuitUntil>now?pursuit:p?.stationIncident;
  const remembered=incident?.pursuitUntil>now;
  if(item?.staffedHelp && incident?.kind==="ticket")return;
  if(!incident || incident.handled || incident.resolvedAt!=null || incident.backedOut || (!remembered && now-incident.at>14500))return;
  const reference=stationPassengerScenePoint(p),worldZ=reference.z;
  if(incident.staffedGate && !incident.warning){
    const caller=[...stationStaff.values()].filter(staff=>Math.hypot(staff.x-reference.x,staff.z-worldZ)<3.5*stationMeters)
      .sort((a,b)=>(b.fixtureId===incident.staffedGate)-(a.fixtureId===incident.staffedGate) ||
        Math.hypot(a.x-reference.x,a.z-worldZ)-Math.hypot(b.x-reference.x,b.z-worldZ))[0];
    if(caller){
      stationStaffCall(caller,{p,incident,response:"check"},now,worldZ);
      caller.observation={...reference,until:now+1800};
    }
  }
  if(item?.staffTask || [...stationStaff.values()].some(staff=>staff.job?.p===p))return;
  const manual=active===stationPlayer && !!active;
  const awaitingExit=!!active && !manual;
  const needsHelp=incident.kind==="ticket" || incident.kind==="no-ticket";
  const gateSide=Math.sign(gateRelativePoint(incident.lane,reference.x,reference.z).x) || (incident.side==="tx"?1:-1);
  const localResponse=["tampering","obstruction","rainbow"].includes(incident.kind) && !incident.crossed;
  const available=[...stationStaff.values()].filter(staff=>stationStaffAvailable(staff) &&
    (!awaitingExit || staff.stationRole==="attendant" || localResponse || incident.staffedGate ||
      incident.observer===staff)).map(staff=>
    ({staff,distance:Math.hypot(staff.x-reference.x,staff.z-reference.z),
      across:gateRelativePoint(incident.lane,staff.x,staff.z).x*gateSide<0}))
    .sort((a,b)=>(b.staff===incident.observer)-(a.staff===incident.observer) ||
      (localResponse || incident.confirmedPassage?a.across-b.across:0) ||
      (needsHelp?(a.staff.stationRole!=="attendant")-(b.staff.stationRole!=="attendant"):0) ||
      a.distance-b.distance);
  if(!available.length)return;
  for(const {staff,distance} of available){
    if(remembered && now<(incident.retryAt??0) && !stationCanReachTraveler(staff,reference,1.4))continue;
    const response=stationStaffResponse(staff,p,incident,distance,now);
    if(!response)continue;
    if(response==="escort" && !stationPublicWitness?.handingOff && stationCrowdOcclusion(staff,p,worldZ)>=(staff.home.strictness==="very-strict"?4:2))continue;
    incident.handled=true;
    if(response==="call-from-post"){
      stationStaffCall(staff,{p,incident,response,awaitingExit},now,worldZ);
      staff.observation={x:reference.x,z:worldZ,until:now+2500};
      return;
    }
    if(response==="observe"){
      staff.observation={x:reference.x,z:worldZ,until:now+1400};
      logEvent("駅員","改札の様子を見守る",{role:staff.stationRole,lane:laneNumber(incident.lane),traveler:p.number,reason:incident.reason});
      return;
    }
    const lane=incident.lane,local=gateRelativePoint(lane,reference.x,reference.z);
    const direction=awaitingExit?(incident.side==="tx"?1:-1):Math.sign(local.x) || (incident.side==="tx"?1:-1);
    const atPost=incident.kind==="question" && staff.stationRole==="guard";
    const meeting=atPost?{x:staff.x+(Math.sign(staff.x)||1)*.65*stationMeters,z:staff.z}:
      incident.fence || incident.staffedGate?reference:
      awaitingExit?gateLocalPoint(lane,direction*.94,-.15):
      gateLocalPoint(lane,direction*Math.max(Math.abs(local.x),.70),local.z);
    const side=Math.sign(gateRelativePoint(lane,staff.x,staff.z).x) || (staff.home.side==="tx"?1:-1);
    const serviceBoundary=incident.kind==="question" || incident.fence || incident.staffedGate?null:
      stationObstacle(0,gateRenderPose(lane,gatePose(lane)),side>0?[-100,.015,-100,100]:[-.015,100,-100,100]);
    const validPaper=item && incident.kind==="ticket" && incident.requestedHelp && p.magneticTicket &&
      !magneticBatchError(p.magneticTicket,p.side,p.transfer);
    const validatedCard=!!(item && incident.kind==="ticket" && incident.requestedHelp && p.stationCard && p.readResult==="accepted");
    const canRelease=(validPaper || validatedCard) && staff.stationRole==="attendant" && stationStaffMayReset() &&
      stationResetTarget(lane,staff,direction)?.direction===direction;
    staff.job={p,item,incident,awaitingExit,response,meeting,phase:"approach",
      action:item?.staffAction??(canRelease?"staff-release":null),validatedCard,
      serviceSide:side,serviceBoundary,resumed:remembered,
      calledAt:incident.staffedGate?incident.warning?.at:null,
      point:atPost?{x:staff.x,z:staff.z}:null,
      deadline:now+Math.max(12000,6000+distance/stationMeters*1500)};
    if(item && (response!=="escort" || !stationInterceptsNpc(staff.job) && distance<1.65*stationMeters))item.staffTask=staff;
    logEvent("駅員",incident.kind==="question"?"旅客から行き先を聞かれる":
      incident.fence?"柵の扉を操作した旅客に対応":
      remembered?"旅客を再び見つけて追跡を再開":needsHelp?"きっぷの確認に向かう":"警報を受けて声をかける",
      {role:staff.stationRole,lane:laneNumber(incident.lane),traveler:p.number});
    return;
  }
}

function stationStaffCall(staff,job,now,worldZ){
  const {p,incident}=job;
  if(job.calledAt!=null && (incident.kind!=="no-ticket" || job.askedForTicket))return;
  const followup=incident.warning!=null || p.stationClearRequest?.lane===incident.lane;
  job.dialogueFollowup=followup;
  job.calledAt=now;
  if(incident.kind==="question")return;
  if(["obstruction","tampering"].includes(incident.kind)){
    const lane=incident.lane,position=stationPassengerScenePoint(p);
    const local=gateRelativePoint(lane,position.x,position.z);
    const tampering=incident.kind==="tampering";
    const child=p.kind==="child" || p.manual && p.height*cabinetLengthCm<136;
    const group=tampering?(child?"childPlay":"adultPlay"):"obstruction";
    const eligible=(_line,index)=>{
      if(group==="childPlay")return (index<17 || p.familyParent) && (index!==14 || followup);
      if(group==="adultPlay")return followup || index<11;
      return followup || index<16;
    };
    p.stationClearRequest={lane,x:local.x};
    job.explained=true;
    sayStationDialogue(staff,p,group,now,job,eligible);
    stationStaffAnnouncement(tampering?"改札の操作をやめるよう注意":"通路を空けるよう声をかける",staff,job);
    return;
  }
  if(incident.kind==="fare-misuse"){
    incident.warning??={at:now,...stationPassengerScenePoint(p),staffX:staff.x,staffZ:staff.z};
    const group=incident.reason==="wallet"?"wallet":incident.reason==="follow"?"tailgate":"unpaid";
    sayStationDialogue(staff,p,group,now,job);
    stationStaffAnnouncement("目視した通行の異常を確認する",staff,job);
    job.explained=true;
    return;
  }
  if(incident.staffedGate){
    const group=job.response==="escort"?"staffedPursuit":incident.forcedFlap?"staffedFlap":"staffedUnauthorized";
    incident.warning??={at:now,...stationPassengerScenePoint(p),staffX:staff.x,staffZ:staff.z};
    sayStationDialogue(staff,p,group,now,job);
    stationStaffAnnouncement("有人改札を無断で通った旅客に声をかける",staff,job);
    job.explained=true;
    return;
  }
  if(incident.fence){
    sayStationDialogue(staff,p,incident.kind==="fence-crossing"?"fenceCross":"fenceOpen",now,job);
    job.explained=true;
    stationStaffAnnouncement(incident.kind==="fence-crossing"?"無許可で通った旅客に制止を求める":"扉を操作した旅客に注意",staff,job);
    return;
  }
  if(incident.kind==="no-ticket")job.askedForTicket=job.explained=true;
  incident.warning??={at:now,...stationPassengerScenePoint(p),staffX:staff.x,staffZ:staff.z};
  const group=stationCallGroup(job);
  const isPhone=p.phoneTap;
  const eligible=group==="unfinished"?(line=>isPhone?!line.includes("カード"):!line.includes("スマートフォン") && !line.includes("画面")):
    group==="shinkansenReservation" && shinkansenOperator!=="central"?(line=>!line.includes("スマートEX")):
    group==="unpaid" && !followup && !incident.crossed?(_line,index)=>index<13:
    group==="automaticBreach" && !incident.forcedFlap?(line=>!line.includes("押")):null;
  sayStationDialogue(staff,p,group,now,job,eligible);
  if(job.awaitingExit && p.phase==="confused"){
    p.hesitateUntil=Math.max(now+420+(p.reactionMs??400)*.55,Math.min(p.hesitateUntil,now+1200));
    p.stationAssistanceLook={until:p.hesitateUntil,
      angle:clamp(angleDifference(Math.atan2(stationWorldX(p)-staff.x,worldZ-staff.z),p.facing)*.45,-.63,.63)};
  }
  stationStaffAnnouncement(incident.kind==="no-ticket"?"無札検知を受けてきっぷの有無を確認":
    incident.kind==="ticket"?"改札前で困っている旅客に声をかける":"警報のあと、旅客に声をかけて事情を確認",staff,job);
}

const stationFareDialogue={
  unfinished:"unfinished",balance:"balance","multiple-cards":"multipleCards","magnetic-jam":"ticketJam",
  sequence:"icSequence",declined:"icSequence","magnetic-unsupported":"unsupportedTicket",
  "magnetic-sequence":"paperSequence","magnetic-blank":"paperSequence","magnetic-invalid":"paperSequence",
  "magnetic-combine":"paperCombination","magnetic-batch":"paperCombination","magnetic-incomplete":"paperCombination",
  "magnetic-shortfall":"shortfall","missing-shinkansen":"shinkansenReservation",
};

function stationCallGroup({incident,response,resumed,acrossFlap}){
  if(incident.admissionEvading)return "admissionDeparture";
  if(resumed && response==="escort")return "rediscovered";
  if(incident.reason==="admission-retreat")return "admissionRetreat";
  if(incident.reason==="direction")return "wrongWay";
  if(incident.reason==="reset-crossing")return "unpaid";
  if(incident.kind==="rainbow" || incident.kind==="breach" && incident.rainbowObserved){
    if(response==="escort")return "rainbowPursuit";
    return acrossFlap?"rainbowAcross":"rainbowCall";
  }
  if(incident.kind==="breach")return "automaticBreach";
  if(incident.kind==="no-ticket")return "unpaid";
  if(incident.kind==="ticket" && stationFareDialogue[incident.fareError])return stationFareDialogue[incident.fareError];
  if(acrossFlap)return "across";
  return incident.fareError?"ticketHelp":"unknown";
}

const stationDialogues=__STATION_DIALOGUE__;
const stationDialogueHistory=new Map();
function stationDialogue({p,incident},source,salt=0,eligible=null){
  const lines=typeof source==="string"?stationDialogues[source]:source;
  const key=typeof source==="string"?source:lines[0];
  const history=stationDialogueHistory.get(key)??{used:new Set(),last:-1};
  const pool=lines.map((_,index)=>index).filter(index=>!eligible || eligible(lines[index],index));
  if(!pool.length)return "すみません、お客様。少しよろしいですか？";
  let available=pool.filter(index=>!history.used.has(index));
  if(!available.length){
    for(const index of pool)history.used.delete(index);
    available=pool.length>1?pool.filter(index=>index!==history.last):pool;
  }
  const variant=(p?.number??0)*31+(incident.lane?laneNumber(incident.lane):0)*17+Math.floor((incident.at??0)/170)+salt;
  const index=available[((variant%available.length)+available.length)%available.length];
  history.used.add(index);
  history.last=index;
  stationDialogueHistory.set(key,history);
  return lines[index];
}

function sayStationDialogue(speaker,listener,group,now,job={p:listener,incident:{at:now}},eligible=null){
  if(stationStaffPausedAt!=null && speaker?.stationRole)return;
  const role=group==="wayfindingAsk"?"旅客":"駅員";
  const strict=["strict","very-strict"].includes(speaker?.home?.strictness);
  const resisted=job.resumed || job.dialogueFollowup &&
    (listener?.jogging || listener?.running || listener?.dash || job.incident.forcedFlap);
  const hostile=/こら|何やって|何してん|いい加減|なさい|でしょ|誰が.+(?:言い|言った)|何回言|触っちゃダメでしょ|ダメだよ！/;
  const incident=job.incident;
  const paper=incident.reason==="admission-retreat" || incident.fareError?.startsWith("magnetic-") ||
    listener?.usedMedium==="磁気券" || listener?.magnetic===true;
  const ic=!paper && (listener?.usedMedium==="ICカード" || listener?.magnetic===false && !listener?.manual ||
    incident.fareError && !incident.fareError.startsWith("magnetic-"));
  const crossing=incident.crossed || incident.confirmedPassage || listener?.passed || listener?.completed;
  const running=listener?.jogging || listener?.running || listener?.dash && listener?.moving;
  const specific=["unpaid","unknown","ticketHelp","counterGreeting","rainbowPursuit","rainbowCall","rediscovered",
    "admissionRetreat","staffedOpen"].includes(group);
  const matches=(line,index)=>{
    if(eligible && !eligible(line,index) || role!=="旅客" && hostile.test(line) && !(strict && resisted))return false;
    if(!specific)return true;
    if(!paper && /きっぷ(?:を)?(?:入れ|戻っ|お預かり)|きっぷ[、を]?.*全部/.test(line))return false;
    if(!ic && /カード[、を]?.*(タッチ|お預かり|お借り|見せ)/.test(line))return false;
    if(!crossing && /今(?:の改札で)?通った|どこから乗|どちらから乗|どうやって入った|何で通られ/.test(line))return false;
    if(!running && /走る|走ら/.test(line))return false;
    if(!stationGroupMember(listener??{}) && line.includes("お連れ様"))return false;
    if(group==="staffedOpen" && /開けます/.test(line) && Math.abs(stationGates.get(speaker?.fixtureId)?.angle??0)>=.90)return false;
    return true;
  };
  return showStationSpeech(role+"「"+stationDialogue(job,group,0,matches)+"」",now,speaker,listener);
}

function noteStationResetButtonUse(lane,p,now){
  if(!p || p.station?.lane!==lane || Math.abs(p.x)>.90 || Math.abs(p.z)>lane.width/2+.22)return;
  const {x,z}=stationPassengerScenePoint(p);
  const candidates=[...stationStaff.values()].map(staff=>({staff,distance:Math.hypot(staff.x-x,staff.z-z)}))
    .sort((a,b)=>a.distance-b.distance);
  const witness=candidates.find(({staff,distance})=>distance<2.65*stationMeters &&
    !staff.job && stationCrowdOcclusion(staff,p,z)<1)?.staff;
  if(!witness)return;
  sayStationDialogue(witness,p,"resetTamper",now);
  witness.observation={x,z,until:now+1600};
}

function stationLaneMouth(x,z){
  return layoutLanes.some(lane=>{
    if(!lane.valid || lane.mode==="stop")return false;
    const local=gateRelativePoint(lane,x,z);
    return Math.abs(local.x)<1.13 && Math.abs(local.z)<lane.width/2-.06*stationMeters;
  });
}

function stationStandBesideLane(staff,lane,direction,meeting,maxDistance=Infinity){
  const clearance=.30*stationMeters;
  const points=laneSides.flatMap(side=>{
    const cabinet=lane.faceData[side].cabinet;
    const mark=side==="tx"?-1:1;
    const center=gateLocalPoint(cabinet,0,0);
    const local=gateRelativePoint(lane,center.x,center.z);
    return [
      gateLocalPoint(lane,direction*.25,local.z+mark*(cabinetWidth/2+clearance)),
      gateLocalPoint(lane,direction*(.52+clearance),local.z),
      gateLocalPoint(lane,direction*(.61+clearance),local.z),
    ];
  });
  const obstacles=stationHallObstacles(staff);
  const people=stationWalkingPeople(staff).filter(other=>other!==staff);
  return points.filter(point=>!stationLaneMouth(point.x,point.z) &&
    Math.hypot(point.x-meeting.x,point.z-meeting.z)>.40*stationMeters &&
    Math.hypot(point.x-meeting.x,point.z-meeting.z)<maxDistance &&
    stationClearSegment(point.x,point.z,point.x,point.z,obstacles) &&
    stationHallWaypoint(staff,point.x,point.z,obstacles))
    .map(point=>({point,cost:Math.hypot(point.x-staff.x,point.z-staff.z)*.43+
      Math.hypot(point.x-meeting.x,point.z-meeting.z)+Number(people.some(other=>
        Math.hypot(point.x-other.x,point.z-other.z)<stationBodyClearance(staff,other.person??other)))*.55}))
    .sort((a,b)=>a.cost-b.cost)[0]?.point??null;
}

function stationResponsePoint(staff,meeting,lane=null,direction=null,acrossFlap=false){
  if(lane){
    const beside=stationStandBesideLane(staff,lane,direction,meeting,acrossFlap?Infinity:.75*stationMeters);
    if(beside)return beside;
  }
  const spacing=.59*stationMeters;
  const candidates=[{x:meeting.x,z:meeting.z+(staff.z<meeting.z?-1:1)*spacing},
    {x:meeting.x,z:meeting.z+(staff.z<meeting.z?1:-1)*spacing},
    {x:meeting.x+Math.sign(meeting.x)*spacing,z:meeting.z}];
  const obstacles=stationHallObstacles(staff);
  const people=stationWalkingPeople(staff).filter(other=>other!==staff);
  return candidates.filter(point=>(!lane || !stationLaneMouth(point.x,point.z)) &&
    stationClearSegment(point.x,point.z,point.x,point.z,obstacles) &&
    stationHallWaypoint({x:staff.x,z:staff.z},point.x,point.z,obstacles))
    .map(point=>({point,cost:Math.hypot(point.x-staff.x,point.z-staff.z)+Number(people.some(other=>
      Math.hypot(point.x-other.x,point.z-other.z)<stationBodyClearance(staff,other.person??other)))*.6}))
    .sort((a,b)=>a.cost-b.cost)[0]?.point??(lane?{x:staff.x,z:staff.z}:candidates[2]);
}

function stepStationAcrossFlap(staff,job,worldZ,now,elapsed){
  const {incident,p,serviceSide:side}=job;
  const lane=incident.lane;
  const local=gateRelativePoint(lane,stationWorldX(p),worldZ),dx=local.x;
  if(job.response!=="check" || !job.serviceBoundary || dx*side>=-.035)return false;
  if(Math.abs(local.z)>lane.width/2+.34 || Math.abs(dx)>1.35){
    finishStationStaffJob(staff,false);
    return true;
  }
  if(!job.acrossFlap)job.point=null;
  job.acrossFlap=true;
  const stand=job.point??=stationResponsePoint(staff,{x:stationWorldX(p),z:worldZ},lane,side,true);
  const distance=Math.hypot(staff.x-stand.x,staff.z-stand.z);
  const closeEnoughToCall=Math.hypot(staff.x-stationWorldX(p),staff.z-worldZ)<2.3*stationMeters;
  if(closeEnoughToCall && ["obstruction","tampering"].includes(incident.kind))stationStaffCall(staff,job,now,worldZ);
  if(distance>.07)walkStationHall(staff,stand.x,stand.z,elapsed);
  else advancePassengerGait(staff,0,elapsed);
  stationStaffFace(staff,stationWorldX(p),worldZ,elapsed);
  if(distance<.28*stationMeters){
    if(job.acrossSince==null){
      job.acrossSince=now;
      stationStaffCall(staff,job,now,worldZ);
      stationStaffAnnouncement("持ち場側からフラップ越しに応対",staff,job);
    }
    const age=now-job.acrossSince;
    const gesture=smoothWalletStep(clamp((age-220)/500,0,1))*
      smoothWalletStep(clamp((2100-age)/450,0,1));
    stationGesture(staff,gateStationPoint3(lane,[gateX(lane)+side*.58,staff.height*.72,lane.offset]),gesture,true);
    if(age>2700)finishStationStaffJob(staff,true);
  }
  return true;
}

function stationInterceptsNpc(job){
  const incident=job.incident;
  return !!job.item && !job.action && (incident.confirmedPassage || incident.repeatedAlarm || incident.admissionEvading ||
    job.response==="escort" && incident.kind==="fare-misuse" ||
    incident.kind==="fence-crossing" || incident.staffedGate);
}

function stepStationTravelerGrip(staff,job,now,elapsed,lane=null){
  const p=job.p,position=stationPassengerScenePoint(p);
  const traveler={...p,...position,facing:p.facing+(p.station?.lane.setFrame?.yaw??0)*Math.PI/180};
  const placement=passengerPlacement(traveler);
  const pointOnForearm=({elbow,wrist})=>placement.point(elbow.map((v,i)=>v+(wrist[i]-v)*.52));
  const arms=passengerLimbs(p,now).flatMap(limb=>limb.armJoints?[limb.armJoints]:[]);
  const distanceTo=arm=>{
    const [x,,z]=pointOnForearm(arm);
    return Math.hypot(x-staff.x,z-staff.z);
  };
  const near=arms.find(arm=>arm.side===job.armSide)??arms.sort((a,b)=>distanceTo(a)-distanceTo(b))[0];
  job.armSide=near.side;
  const point=pointOnForearm(near);
  const distance=Math.hypot(staff.x-point[0],staff.z-point[2]);
  if(distance>.245*stationMeters){
    const fraction=.23*stationMeters/distance;
    walkStationPursuit(staff,{x:point[0]+(staff.x-point[0])*fraction,z:point[2]+(staff.z-point[2])*fraction},elapsed,lane);
  }else advancePassengerGait(staff,0,elapsed);
  stationStaffFace(staff,point[0],point[2],elapsed);
  const weight=smoothWalletStep(clamp((now-job.reachAt)/430,0,1));
  staff.stationGesture={point,weight,grip:true,gripClosed:0};
  const hand=passengerLimbs(staff,now).find(limb=>limb.armJoints?.side===1).armJoints;
  const staffPlacement=passengerPlacement(staff);
  const elbow=placement.point(near.elbow),span=sub(placement.point(near.wrist),elbow);
  const spanSquared=dot(span,span);
  const touches=[[hand.wrist,.56],[hand.palm,.71],[hand.tip,.19]].some(([joint,radius])=>{
    const local=sub(staffPlacement.point(joint),elbow);
    const along=clamp(dot(local,span)/spanSquared,0,1);
    const gap=Math.hypot(...local.map((value,index)=>value-span[index]*along));
    return gap<=near.radius*(.93-.31*along)+hand.radius*radius+.012*stationMeters;
  });
  if(weight<.65 || !touches)return;
  // Once the hand contacts the arm, hold the pose and stop movement. A
  // subsequent frame of animation cannot cancel an established grip.
  job.phase="hold";
  job.touchAt=now;
  job.contactWeight=weight;
  p.stationHeldBy=staff;
  p.moving=false;
  if(p===stationPlayer)heldKeys.clear();
  else job.item.staffTask=staff;
}

function stationPursuitLane(position){
  return layoutLanes.find(lane=>{
    const local=gateRelativePoint(lane,position.x,position.z);
    return lane.valid && Math.abs(local.x)<stationGateMouth && inLane(local.z,lane);
  });
}

function stationPursuitTarget(staff,job,position,lane=stationPursuitLane(position)){
  if(!lane){
    job.approachLane=null;
    job.chaseZone=stationZoneAt(position.x,position.z);
    return position;
  }
  if(job.approachLane?.lane!==lane){
    const local=gateRelativePoint(lane,staff.x,staff.z);
    const side=job.chaseZone==="tx"?1:job.chaseZone==="rx"?-1:Math.sign(local.x)||1;
    job.approachLane={lane,point:gateLocalPoint(lane,side*(stationGateMouth+.09),0)};
  }
  const approach=job.approachLane.point;
  const local=gateRelativePoint(lane,staff.x,staff.z);
  const aligned=inLane(local.z,lane) && Math.abs(local.z)<lane.width/2-.045;
  if(aligned && Math.abs(local.x)<stationGateMouth+.14){
    const target=gateRelativePoint(lane,position.x,position.z);
    return gateLocalPoint(lane,target.x,clamp(target.z,-lane.width/2+.09,lane.width/2-.09));
  }
  return approach;
}

function walkStationPursuit(staff,destination,elapsed,lane=null){
  const runtime=lane && stationTraffic.get(lane.id);
  if(runtime){
    const from=gateRelativePoint(lane,staff.x,staff.z),to=gateRelativePoint(lane,destination.x,destination.z);
    if(Math.abs(from.x)<stationGateMouth+.29 && Math.abs(to.x)<stationGateMouth+.15 &&
      inLane(from.z,lane) && inLane(to.z,lane)){
      const edge=lane.width/2-.07;
      return walkStationServiceLane(runtime,staff,to.x,elapsed,clamp(to.z,-edge,edge));
    }
  }
  return walkStationHall(staff,destination.x,destination.z,elapsed);
}

function stepStationPursuit(staff,job,position,now,elapsed,visible=true){
  const p=job.p, level=Math.max(0,stationStaffStrictness.indexOf(staff.home.strictness));
  const distance=Math.hypot(staff.x-position.x,staff.z-position.z);
  const lane=stationPursuitLane(position);
  const nearby=visible && stationCanReachTraveler(staff,position,.96,lane);
  if(job.calledAt==null && distance<1.8*stationMeters)stationStaffCall(staff,job,now,position.z);
  if(nearby){
    if(job.phase!=="grab"){
      job.phase="grab";
      job.reachAt=now;
      job.armSide=null;
    }
    staff.running=false;
    stepStationTravelerGrip(staff,job,now,elapsed,lane);
    return;
  }
  if(job.phase==="grab"){
    job.phase="approach";
    staff.stationGesture=null;
  }
  const target=stationPursuitTarget(staff,job,position,lane);
  const previous=job.chaseGoal;
  if(!previous || previous.lane!==lane || now>=previous.reviewAt &&
    Math.hypot(target.x-previous.x,target.z-previous.z)>.12*stationMeters){
    job.chaseGoal={...target,lane,reviewAt:now+155};
  }
  const speed=staff.speed;
  staff.speed=speed*[1.22,1.4,1.65,1.96,2.27][level];
  staff.running=distance>.80*stationMeters && level>=2;
  walkStationPursuit(staff,job.chaseGoal,elapsed,lane);
  staff.speed=speed;
}

function stationGesture(p,point,weight=1,pointing=false,side=p?.staffPaper && p.phone?-(p.phoneHand??1):1){
  if(!p)return;
  p.stationGesture={point,weight,pointing,side};
}

function stationResetTarget(lane,staff,preferredDirection=null){
  const candidates=[];
  const add=(mesh,face,key)=>{
    const data=meshVertices.get(mesh.buffer);
    if(!data?.length)return;
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    for(let i=0;i<data.length;i+=6)for(let axis=0;axis<3;axis++){
      min[axis]=Math.min(min[axis],data[i+axis]);
      max[axis]=Math.max(max[axis],data[i+axis]);
    }
    const point=min.map((low,axis)=>(low+max[axis])/2);
    point[2]+=facePose(face)[3];
    const depth=gateX(lane),direction=Math.sign(point[0])||1;
    point[0]+=depth;
    const stand=gateLocalPoint(lane,direction*Math.max(.51+.22*stationMeters+.025,
      Math.abs(point[0]-depth)+.19*stationMeters),point[2]-lane.offset);
    const clear=stationNavigationObstacles(staff);
    if(!stationClearSegment(stand.x,stand.z,stand.x,stand.z,clear))return;
    const score=Math.hypot(staff.x-stand.x,staff.z-stand.z)+Number(gateRelativePoint(lane,staff.x,staff.z).x*direction<0)*1.2+
      Number(preferredDirection!==null && preferredDirection!==direction)*100;
    candidates.push({point:gateStationPoint3(lane,point),stand,direction,score,key,lane});
  };
  if(typeof resetButtonMeshes!=="undefined"){
    for(const face of Object.values(lane.faceData)){
      const cabinet=face.cabinet;
      for(const {side,end,mesh} of resetButtonMeshes){
        if(side!==cabinet.front || resetLaneForCabinet(cabinet,end)!==lane)continue;
        add(mesh,{cabinet,side:cabinet.front},null);
      }
    }
  }else if(typeof eg40Buttons!=="undefined"){
    for(const {side,type,position,end,mesh} of eg40Buttons){
      const face=lane.faceData[side];
      if(type==="reset" && position==="rest" && hasEg40ResetSwitch(face))
        add(mesh,face,face.cabinet.id+"-reset"+(end?"-"+end:""));
    }
  }
  return candidates.sort((a,b)=>a.score-b.score)[0]??null;
}

function stationStaffCrossingRoute(staff,destination){
  const policy=byId("station-crossing-policy").value||"auto";
  const initial=stationZoneAt(staff.x,staff.z),goal=stationZoneAt(destination.x,destination.z);
  if(initial===goal || policy==="stay")return null;
  const routes=[];
  const add=(route,start,end)=>{
    const from=stationZoneAt(start.x,start.z),to=stationZoneAt(end.x,end.z);
    if(from!==to)routes.push({...route,from,to});
  };
  if(policy==="auto" || policy==="door"){
    for(const [id,door] of stationDoorEntries()){
      const point=distance=>{
        const [x,,z]=stationFixturePoint(door,[distance,0,0]);
        return {x,z};
      };
      for(const direction of [-1,1]){
        const side=point(direction*.012),farSide=point(-direction*.012);
        const landing=sign=>{
          const close=point(sign*.012),zone=stationZoneAt(close.x,close.z);
          return [.26,.19,.15,.38,.52].map(distance=>point(sign*distance))
            .find(({x,z})=>stationZoneAt(x,z)===zone && !stationFenceDoorBlocks(x,z,x,z,staff,id));
        };
        const approach=landing(direction),exit=landing(-direction);
        if(!approach || !exit)continue;
        const gate=stationFenceDoorState(id);
        const swing=gate.target || stationFenceSwingLimit(id,door,stationFenceSwingSign(door,direction));
        const leaf=stationFenceLeafObstacle(id,door,stationWalkingRadius(staff),swing);
        if(stationClearSegment(approach.x,approach.z,exit.x,exit.z,[leaf]))add({method:"door",id,door,approach,exit,cost:0},side,farSide);
      }
    }
  }
  if(policy==="auto")for(const passage of stationPassages()){
    const {id,edge}=passage,gate=stationGateState(id);
    const swing=stationHasSwingGate(passage);
    const urgent=staff.job?.response==="escort" && staff.job.phase!=="escort";
    if(swing && !gate.target && !urgent && ![...stationStaff.values()].some(person=>person.fixtureId===id &&
      (person===staff || stationStaffAvailable(person))))continue;
    const clearance=(stationGateLeaf.length+.22)*stationMeters+stationGateContactRadius(staff);
    for(const direction of [-1,1]){
      const approach={x:edge.x+direction*clearance,z:edge.z},exit={x:edge.x-direction*clearance,z:edge.z};
      add({method:"staffed",id,passage,approach,exit,forceStaffed:urgent,cost:swing?.30:0},approach,exit);
    }
  }
  for(const {lane} of stationTraffic.values()){
    if(!lane.valid || lane.reset || lane.stationService || lane.stationServicePending || lane.pendingMode!=null)continue;
    if(staff.crossingRetry?.key===lane.id && staff.crossingRetry.until>stationTime)continue;
    for(const direction of [-1,1]){
      const approach=gateLocalPoint(lane,direction*.76,0),exit=gateLocalPoint(lane,-direction*.78,0);
      const reset=stationStaffMayReset() && (policy==="auto" || policy==="reset")?
        stationResetTarget(lane,staff,direction):null;
      if(reset?.direction===direction && stationZoneAt(reset.stand.x,reset.stand.z)===stationZoneAt(approach.x,approach.z))
        add({method:"reset",lane,reset,approach,exit,cost:1.2},approach,exit);
      if(policy==="auto" || policy==="push")add({method:"push",lane,approach,exit,cost:2.0},approach,exit);
    }
  }
  const obstacles=stationNavigationObstacles(staff);
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
  let best=null;
  function search(position,zone,visited,first,cost){
    if(zone===goal){
      const total=cost+distance(position,destination);
      if(!best || total<best.cost)best={first,cost:total};
      return;
    }
    for(const route of routes){
      if(route.from!==zone || visited.includes(route.to) ||
        staff.crossingRetry?.key===(route.id??route.lane?.id) && staff.crossingRetry?.until>stationTime)continue;
      const target=route.reset?.stand??route.approach;
      if(!stationHallWaypoint({x:position.x,z:position.z},target.x,target.z,obstacles))continue;
      search(route.exit,route.to,[...visited,route.to],first??route,
        cost+distance(position,target)+distance(route.approach,route.exit)+route.cost);
    }
  }
  search(staff,initial,[initial],null,0);
  return best?.first??null;
}

function endStationStaffCrossing(staff){
  const route=staff.crossing;
  if(!route)return;
  if(route.lane?.stationService===staff)route.lane.stationService=null;
  if(route.lane?.stationServicePending===staff)route.lane.stationServicePending=null;
  if(route.method==="staffed"){
    const gate=stationGateState(route.id);
    if(gate.staffTraversal===route)gate.staffTraversal=null;
    if(gate.consoleApproach?.visitor===route)gate.consoleApproach=null;
  }
  if(route.opened && route.to!=="between" && stationFixtures[route.id]===route.door &&
    !stationWalkingPeople(staff,true).some(person=>person!==staff &&
      Math.hypot(person.x-route.door.x,person.z-route.door.z)<.30*stationMeters)){
    const [c,s]=stationFixturePose(route.door);
    const side=Math.sign(c*(route.exit.x-route.door.x)-s*(route.exit.z-route.door.z))||1;
    setStationFenceDoor(route.id,false,staff,true,side);
  }
  staff.crossing=null;
  staff.flapContact=null;
  staff.pushedFlap=null;
  if(!staff.fenceMotion)staff.stationGesture=null;
  staff.serviceBend=null;
}

function pressStationResetButton(staff,reset,now,progress){
  const {point,lane,key}=reset;
  const pose=smoothWalletStep(clamp(progress,0,1));
  const lower=clamp(staff.height*.52-point[1],0,staff.height*.25);
  const pitch=.18+.56*lower/(staff.height*.25);
  staff.serviceBend={drop:lower*pose,pitch:pitch*pose};
  stationGesture(staff,point,pose,true);
  if(progress<1)return;
  if(key)eg40Pressed.set(key,now+190);
  beginLaneReset(lane,now,"駅員");
}

function stepStationStaffCrossing(staff,x,z,elapsed){
  const now=stationTime;
  let route=staff.crossing;
  if(!route && byId("station-crossing-policy").value==="auto" && staff.job?.action!=="policy-cross" &&
    !stationPassages().length && !Object.keys(stationFixtures).some(id=>isStationFence(stationFixtureKind(id))))return false;
  if(!["traverse","door-opening"].includes(route?.phase) && stationZoneAt(staff.x,staff.z)===stationZoneAt(x,z)){
    endStationStaffCrossing(staff);
    return false;
  }
  if(!route){
    if(now<(staff.crossingCheckAt??0)){advancePassengerGait(staff,0,elapsed);return true;}
    route=stationStaffCrossingRoute(staff,{x,z});
    if(!route){
      staff.crossingCheckAt=now+550;
      advancePassengerGait(staff,0,elapsed);
      return true;
    }
    staff.crossing=route={...route,staff,phase:"approach",until:now+16000};
  }
  const {lane,method,reset,approach,exit}=route;
  const runtime=lane && stationTraffic.get(lane.id);
  if(now>route.until || lane && !runtime || method==="door" && stationFixtures[route.id]!==route.door ||
    method==="staffed" && stationFixtures[route.id]!==route.passage.counter ||
    reset && route.phase!=="traverse" && !stationStaffMayReset()){
    staff.crossingRetry={key:route.id??lane?.id,until:now+3800};
    endStationStaffCrossing(staff);
    return true;
  }
  if(route.phase==="approach"){
    const target=reset?.stand??approach;
    const obstacles=method==="door"?stationFencePathObstacles(staff):stationHallObstacles(staff);
    if(!walkStationHallDirect(staff,target.x,target.z,elapsed,true,obstacles))return true;
    if(method==="door"){
      route.opened=setStationFenceDoor(route.id,true,staff);
      route.phase="door-opening";
    }else if(method==="staffed"){
      if(!stationHasSwingGate(route.passage))route.phase="traverse";
      else{
        const gate=stationGateState(route.id);
        if(Math.abs(gate.angle)>=.90 || route.forceStaffed && !gate.target){
          route.phase="traverse";
        }else{
          if(gate.staffTraversal && gate.staffTraversal!==route || stationDestinations.some(item=>
            !item.done && item.counterId===route.id && item.state==="staffed-cross"))return true;
          gate.staffTraversal=route;
          route.phase="staffed-opening";
        }
      }
    }else{
      if(lane.stationService || lane.stationServicePending && lane.stationServicePending!==staff || lane.reset)return true;
      lane.stationServicePending=staff;
      const player=stationPlayer?.station===runtime?stationPlayer:null;
      if(runtime.actors.length || runtime.passage.side || lane.fare.read || lane.fare.credits.length ||
        ticketTransportBusy(lane) || player && Math.abs(player.x)<.68)return true;
      route.phase=reset?"press":"traverse";
      route.pressAt=now;
    }
  }
  if(route.phase==="staffed-opening"){
    const gate=stationGateState(route.id),direction=Math.sign(exit.x-approach.x);
    if(!gate.target && Math.abs(gate.angle)<.90){
      const operator=stationConsoleOperator(route.passage,gate,direction,route,null,elapsed);
      if(!operator)return true;
      gate.automatic={p:staff};
      gate.autoClosing=null;
      gate.manual=false;
      gate.clerk=operator;
      operateStationGate(route.id,direction,"station-staff",operator);
    }
    if(Math.abs(gate.angle)<.90)return true;
    if(!walkStationHallDirect(staff,approach.x,approach.z,elapsed))return true;
    route.phase="traverse";
  }
  if(route.phase==="door-opening"){
    const door=stationFenceDoorState(route.id);
    if(door.motion || stationFenceDoorBlocks(approach.x,approach.z,exit.x,exit.z,staff)){
      advancePassengerGait(staff,0,elapsed);return true;
    }
    if(stationZoneAt(staff.x,staff.z)!==route.to &&
      !walkStationHallDirect(staff,approach.x,approach.z,elapsed,true,stationFencePathObstacles(staff)))return true;
    route.phase="traverse";
  }
  if(route.phase==="press"){
    stationStaffFace(staff,reset.point[0],reset.point[2],elapsed);
    const progress=(now-route.pressAt)/620;
    pressStationResetButton(staff,reset,now,progress);
    if(progress<1)return true;
    lane.stationServicePending=null;
    lane.stationService=staff;
    route.phase="lineup";
  }
  if(route.phase==="lineup"){
    staff.stationGesture=staff.serviceBend=null;
    if(!walkStationHallDirect(staff,approach.x,approach.z,elapsed))return true;
    route.phase="traverse";
  }
  if(route.phase==="traverse"){
    let arrived;
    if(runtime){
      arrived=walkStationServiceLane(runtime,staff,gateRelativePoint(lane,exit.x,exit.z).x,elapsed);
    }else if(method==="door"){
      arrived=walkStationHallDirect(staff,exit.x,exit.z,elapsed,true,stationFencePathObstacles(staff));
    }else arrived=walkStationActor(staff,exit.x,exit.z,elapsed,false,1,stationCabinetObstacles(staff),0,true,
      stationWalkingPeople(staff,true));
    if(arrived){
      logEvent("駅員","反対側へ移動",{role:staff.stationRole,method,lane:lane?laneNumber(lane):undefined,fixture:route.id});
      endStationStaffCrossing(staff);
    }
  }
  return true;
}

function walkStationServiceLane(station,p,destination,elapsed,lateral=0){
  const lane=station.lane,angle=(lane.setFrame?.yaw??0)*Math.PI/180;
  Object.assign(p,gateRelativePoint(lane,p.x,p.z));
  p.facing-=angle;
  if(p.steeringTurn!=null)p.steeringTurn-=angle;
  try{return withStationLane(station,()=>walkStationActor(p,destination,lateral,elapsed,true),p);}
  finally{
    Object.assign(p,gateLocalPoint(lane,p.x,p.z));
    p.facing+=angle;
    if(p.steeringTurn!=null)p.steeringTurn+=angle;
  }
}

function stationStaffAnnouncement(message,staff,job){
  const role=stationFacilities[staff.stationRole];
  byId("station-scenario-status").textContent=role+"　"+message;
  logEvent("駅員",message,{role:staff.stationRole,lane:job.incident?.lane?laneNumber(job.incident.lane):undefined,
    traveler:job.p?.number});
}

function showStationSpeech(text,now,speaker,listener){
  const output=byId("station-speech");
  const addressed=!!stationPlayer && (speaker===stationPlayer || listener===stationPlayer);
  if(addressed || !stationSpeechAddressed || now>=stationSpeechUntil){
    const match=/^([^「：]+)[「：](.*)$/.exec(text);
    const name=layoutElement("span","station-speaker",match?match[1]+"：":"");
    output.replaceChildren(name,layoutElement("span","",match?match[2].replace(/」$/,""):text));
    output.setAttribute("data-addressed",String(addressed));
    output.setAttribute("data-speaker",speaker?.stationRole?"staff":match?.[1]==="駅員"?"staff":"traveler");
    output.hidden=false;
    stationSpeechAddressed=addressed;
    stationSpeechUntil=now+Math.max(2300,text.length*64);
  }
  const syllables=Math.max(1,Array.from(text.replace(/^.*?「|[」。、！？\s]/g,"")).length);
  const duration=clamp(360+syllables*53,650,2800);
  if(speaker)speaker.stationUtterance={at:now,until:now+duration,syllables};
  if(listener)listener.stationNod={at:now+duration*.58,duration:540};
  return now+duration;
}

function stationStartResetDuty(staff,lane,action,now,job=staff.job){
  if(!stationStaffMayReset())return false;
  const traveler=job?.p && stationPassengerScenePoint(job.p);
  const side=traveler?Math.sign(gateRelativePoint(lane,traveler.x,traveler.z).x):null;
  const reset=stationResetTarget(lane,staff,side);
  if(!reset)return false;
  const incident=job?.incident??{lane};
  staff.job={...job,action,incident,reset,phase:"reset-approach",pointAt:null,deadline:now+26000};
  return true;
}

function stepStationResetDuty(staff,job,now,elapsed){
  const {reset,p,action}=job;
  const {lane,stand,point,direction}=reset;
  const station=stationTraffic.get(lane.id);
  const beforePress=job.phase==="reset-approach" || job.phase==="reset-press";
  if(!station || now>=job.deadline || beforePress && !stationStaffMayReset() ||
    action==="alarm-reset" && !lane.unpaidAlarm?.breached && job.phase!=="reset-rise"){
    if(p && job.item)finishStationStaffJob(staff,false);
    else releaseStationStaff(staff);
    return;
  }
  if(job.phase==="reset-approach"){
    if(p){
      const local=gateRelativePoint(lane,p.x,p.z),apron=Math.sign(local.x)||direction;
      const waiting=gateLocalPoint(lane,apron*Math.max(Math.abs(local.x),.83+.56*stationMeters),local.z);
      walkStationHall(p,waiting.x,waiting.z,elapsed,false);
    }
    if(!walkStationHall(staff,stand.x,stand.z,elapsed))return;
    stationStaffFace(staff,point[0],point[2],elapsed);
    if(lane.stationServicePending && lane.stationServicePending!==staff)return;
    lane.stationServicePending=staff;
    if(station.actors.length || stationPlayer?.station===station && Math.abs(stationPlayer.x)<.7 || lane.reset) return;
    job.pointAt=now;
    job.phase="reset-press";
    return;
  }
  if(job.phase==="reset-press"){
    stationStaffFace(staff,point[0],point[2],elapsed);
    const progress=(now-job.pointAt)/620;
    pressStationResetButton(staff,reset,now,progress);
    if(progress<1)return;
    stationStaffAnnouncement(action==="alarm-reset"?"突破警報を停止するためリセット":"筐体のリセットボタンを押す",staff,job);
    job.pressPose=staff.serviceBend;
    job.until=now+420;
    job.phase="reset-rise";
    return;
  }
  if(job.phase==="reset-rise"){
    const easing=smoothWalletStep(clamp((job.until-now)/420,0,1));
    staff.serviceBend={drop:job.pressPose.drop*easing,pitch:job.pressPose.pitch*easing};
    stationGesture(staff,point,easing,true);
    if(now<job.until)return;
    staff.serviceBend=staff.stationGesture=null;
    if(action==="alarm-reset"){releaseStationStaff(staff);return;}
    lane.stationServicePending=null;
    lane.stationService=staff;
    job.phase="reset-lineup";
    return;
  }
  const traveler=action==="staff-release"?p:staff;
  const start=gateLocalPoint(lane,direction*.76,0);
  if(job.phase==="reset-lineup"){
    if(!walkStationHall(traveler,start.x,start.z,elapsed))return;
    job.phase="reset-crossing";
    if(job.heldTicket)sayStationDialogue(staff,p,"retainTicket",now,job,(_line,index)=>[2,6,7,9,10].includes(index));
    stationStaffAnnouncement(job.heldTicket?"きっぷを預かったまま、通路を案内する":
      p?"ICの処理を確認して、通路を案内する":"駅員が反対側へ渡る",staff,job);
  }
  if(job.phase==="reset-crossing"){
    const reached=walkStationServiceLane(station,traveler,-direction*(p?.98:.82),elapsed);
    if(!reached)return;
    if(!p){releaseStationStaff(staff);return;}
    p.passed=true;
    stationTotals[direction>0?"tx":"rx"]++;
    stationStaffAnnouncement("駅員の案内で旅客が通過",staff,job);
    if(!job.heldTicket){finishStationStaffJob(staff,true);return;}
    job.phase="reset-follow";
  }
  if(job.phase==="reset-follow"){
    const local=gateRelativePoint(lane,staff.x,staff.z);
    if(Math.abs(local.x)>.54 && Math.sign(local.x)===direction && Math.abs(local.z)>.035){
      walkStationHall(staff,start.x,start.z,elapsed);
      return;
    }
    const reached=walkStationServiceLane(station,staff,-direction*.68,elapsed);
    if(!reached)return;
    job.phase="reset-return";
    job.until=now+850;
  }
  if(job.phase==="reset-return"){
    stationStaffFace(staff,p.x,p.z,elapsed);
    stationStaffFace(p,staff.x,staff.z,elapsed);
    const hand=staffHandoffPoint(staff,p);
    stationGesture(staff,hand,.78);
    stationGesture(p,hand,.78);
    if(now>=job.until){
      p.magneticTicket=job.heldTicket;
      job.heldTicket=null;
      sayStationDialogue(staff,p,"returnTicket",now,job);
      stationStaffAnnouncement("通過した旅客にきっぷを返す",staff,job);
      finishStationStaffJob(staff,true);
    }
  }
}

function staffHandoffPoint(staff,p){
  return [(staff.x+p.x)/2,Math.min(staff.height,p.height)*.64,(staff.z+p.z)/2];
}

function stepStationStaffConversation(staff,job,now,elapsed){
  const {p,item,incident,meeting}=job;
  stationStaffFace(staff,meeting.x,meeting.z,elapsed);
  staff.lookTarget=0;
  advancePassengerGait(staff,0,elapsed);
  if(item){stationStaffFace(p,staff.x,staff.z,elapsed);advancePassengerGait(p,0,elapsed);}
  const age=now-job.checkAt;
  if(incident.kind==="question"){
    const target=job.item?.resumeArrival;
    const lane=target?stationTraffic.get(target)?.lane:incident.lane;
    const z=lane?.offset??stationCenter();
    if(item && job.questionUntil==null){
      job.questionUntil=sayStationDialogue(p,staff,"wayfindingAsk",now,job);
      job.until=Math.max(job.until,job.questionUntil+1700);
    }
    const answerAt=job.questionUntil??job.checkAt+700;
    if(now>=answerAt){
      const weight=smoothWalletStep(clamp((now-answerAt)/420,0,1));
      stationGesture(staff,[Math.sign(meeting.x)*.26,staff.height*.73,z],weight,true);
    }
    if(now>=answerAt && !job.explained){
      job.explained=true;
      sayStationDialogue(staff,p,"wayfindingAnswer",now,job);
      stationStaffAnnouncement("行き先を説明し、通路を指さす",staff,job);
    }
    return;
  }
  if(incident.kind==="ticket" && item && job.hasPaper){
    const point=staffHandoffPoint(staff,p);
    p.staffPaper=age<670 || age>=2250 && job.action!=="staff-release";
    staff.staffPaper=!p.staffPaper;
    if(age<900 || age>=2050 && job.action!=="staff-release"){
      const weight=age<900?smoothWalletStep(clamp(age/480,0,1)):
        smoothWalletStep(clamp((age-2050)/410,0,1));
      stationGesture(staff,point,weight);
      stationGesture(p,point,weight);
    }else{
      stationGesture(staff,[staff.x*.78+p.x*.22,staff.height*.68,staff.z*.78+p.z*.22],.92);
      p.stationGesture=null;
    }
    if(age>=670 && !job.heldTicket && !job.paperReturned){
      job.heldTicket=p.magneticTicket;
      p.magneticTicket=null;
      stationStaffAnnouncement("旅客からきっぷを受け取る",staff,job);
    }
    if(age>=1150 && !job.explained){
      job.explained=true;
      if(job.action==="staff-release")
        sayStationDialogue(staff,p,"retainTicket",now,job,(_line,index)=>[0,1,3,4,5,8,11].includes(index));
      else sayStationDialogue(staff,p,"returnTicket",now,job);
      stationStaffAnnouncement("きっぷを確認して説明する",staff,job);
    }
    if(age>=2250 && job.heldTicket && job.action!=="staff-release"){
      p.magneticTicket=job.heldTicket;
      job.heldTicket=null;
      job.paperReturned=true;
      stationStaffAnnouncement("旅客にきっぷを返す",staff,job);
    }
  }else if(job.validatedCard && job.action==="staff-release"){
    if(age>=900 && !job.explained){
      job.explained=true;
      showStationSpeech("駅員「"+stationDialogue(job,[
        "タッチできていますね。扉を開けますので、少しお待ちください。",
        "はい、記録は入っています。こちらからお通りいただけるようにしますね。",
      ],2)+"」",now,staff,p);
    }
  }else if(age>=550 && !job.explained){
    job.explained=true;
    sayStationDialogue(staff,p,"interview",now,job);
    stationStaffAnnouncement("旅客に事情を聞き、次の操作を説明する",staff,job);
  }
}

function finishStationStaffJob(staff,completed){
  const {item,p,meeting,incident,phase}=staff.job;
  if(completed && phase==="escort" && item && !p.manual && !item.done){
    const side=stationZoneAt(p.x,p.z)==="rx"?-1:1;
    Object.assign(item,{state:"depart",x:side*(stationFloorDepth()-.08),z:p.z,escortExit:true,resumeArrival:null});
    p.hallExit=null;
  }
  const retry=completed && phase!=="escort" && item && !p.passed && p.stationCard && !p.stationCard.invalid && !p.staffGuidedRetap &&
    incident.fareError==="unfinished" && Math.sign(p.x)===(p.side==="tx"?1:-1);
  if(retry){
    const previous=stationTraffic.get(incident.lane.id);
    const station=previous && stationLaneAccepts(previous.lane,p)?previous:
      stationAlternateRoute(previous,p,p.z,stationTime)?.station;
    if(station){
      Object.assign(p,{staffGuidedRetap:true,phase:"approach",readResult:null,readerProgress:null,
        waitingForReaderAt:null,stationIncident:null});
      item.resumeArrival=station.lane.id;
      stationStaffAnnouncement("再タッチの案内を受け、改札に戻る",staff,staff.job);
    }
  }
  if(item?.resumeArrival && completed){
    resumeStationApproach(item,stationTime);
  }else if(item && !item.done && completed && item.state!=="depart"){
    const direction=Math.sign(p.x) || Math.sign(meeting.x);
    Object.assign(item,{state:"depart",x:stationApronX(direction,stationDepth-.08),z:
      direction===(p.side==="tx"?1:-1)?p.originZ:p.exitZ});
    p.moveSpeed=0;
  }
  if(staff.job.response==="escort"){
    if(completed){
      incident.resolvedAt=stationTime;
      if(p.stationPursuit===incident)p.stationPursuit=null;
    }else if(incident.pursuitUntil>stationTime){
      incident.handled=false;
      incident.retryAt=stationTime+1600;
    }
  }
  logEvent("駅員",completed?(staff.job.phase==="escort"?"駅員が旅客を場外まで連行":"きっぷ・事情の確認を終了"):
    "旅客への応対を終了して定位置へ戻る",{role:staff.stationRole,lane:laneNumber(incident.lane),traveler:p.number});
  if(completed)stationTotals.served++;
  releaseStationStaff(staff);
}

function stepStaffPortalPursuit(staff,job,now,elapsed){
  const journey=staff.portalJourney;
  if(journey){
    if(journey.edgeReturnAt){
      if(now>=journey.edgeReturnAt){
        const [left,right]=stationWorldLateralBounds();
        const x=(journey.side==="tx"?1:-1)*(stationFloorDepth()-.09);
        const obstacles=stationNavigationObstacles(staff);
        const choices=[staff.home.z,right-.18,left+.18,(left+right)/2];
        staff.x=x;
        staff.z=choices.find(z=>stationClearSegment(x,z,x,z,obstacles))??staff.home.z;
        staff.portalJourney=null;
        if(stationPeopleGrid)stationPeopleGrid.dirty=true;
      }
      return true;
    }
    const trip=journey.portalTrip;
    placeStationPortalTraveler(journey,now,elapsed);
    const target=job?.item, sameTrip=target?.portalTrip?.portal.id===trip.portal.id;
    if(!journey.returning && job && sameTrip && !job.portalCaught &&
      Math.hypot(staff.x-job.p.x,staff.z-job.p.z,(staff.sceneLift??0)-(job.p.sceneLift??0))<.65*stationMeters){
      job.portalCaught=true;
      sayStationDialogue(staff,job.p,stationCallGroup(job),now,job);
      stationStaffAnnouncement("昇降設備で旅客に追いつき、そのまま付き添う",staff,job);
    }
    if(!journey.portalTrip){
      if(journey.returning)staff.portalJourney=null;
      else{
        if(job?.portalCaught){job.phase="escort";finishStationStaffJob(staff,true);}
        else if(job)finishStationStaffJob(staff,false);
        const {portal}=trip;
        const returnPortal=portal.kind==="escalator"?stationPortalPoints(staff,portal.fixture.side,true)
          .filter(point=>stationElevationKind(point.kind) && point.fixture.level===portal.fixture.level)
          .sort((a,b)=>Math.hypot(a.x-portal.x,a.z-portal.z)-Math.hypot(b.x-portal.x,b.z-portal.z))[0]:portal;
        staff.portalJourney=returnPortal?startStationPortalTrip({p:staff,returning:true},returnPortal,true,now):
          {edgeReturnAt:now+4300,side:portal.fixture.side};
      }
    }
    return true;
  }
  const target=job?.item?.portalTrip;
  if(job?.response!=="escort" || job.phase==="escort" || !target || target.arriving)return false;
  if(now>=job.deadline){finishStationStaffJob(staff,false);return true;}
  const portal=target.portal;
  const reached=walkStationHall(staff,portal.x,portal.z,elapsed);
  if(reached || Math.hypot(staff.x-portal.x,staff.z-portal.z)<.12*stationMeters){
    staff.portalJourney=startStationPortalTrip({p:staff},portal,false,now);
    job.deadline=Math.max(job.deadline,now+24000);
  }
  return true;
}

function dispatchStationForgottenTicket(now){
  for(const station of stationTraffic.values()){
    const {lane}=station;
    for(const ticket of outletTickets(lane)){
      if(ticket.ex || ticket.phase!=="ready" || !ticket.media ||
        [...stationStaff.values()].some(staff=>staff.job?.ticket===ticket))continue;
      const item=stationDestinations.find(entry=>entry.state==="depart" && entry.p.magneticOwner===ticket.owner);
      const approaching=station.actors.find(p=>p.magneticOwner===ticket.owner && p.leavePaperBehind &&
        p.phase==="cross" && -p.x*(p.side==="tx"?1:-1)>.18);
      const p=item?.p??approaching;
      if(!p || !ticket.unclaimed && !approaching)continue;
      const point=magneticTicketPose(lane,ticket,now).point;
      const depth=gateX(lane),direction=Math.sign(point[0]-depth)||-(p.side==="tx"?1:-1);
      const stand={x:depth+direction*Math.max(.51+.22*stationMeters+.025,Math.abs(point[0]-depth)+.17*stationMeters),z:point[2]};
      const ready=[...stationStaff.values()].filter(staff=>staff.stationRole!=="counter" && stationStaffAvailable(staff))
        .sort((a,b)=>Math.hypot(a.x-stand.x,a.z-stand.z)-Math.hypot(b.x-stand.x,b.z-stand.z));
      const staff=ready[0];
      if(!staff || Math.hypot(staff.x-stand.x,staff.z-stand.z)>1.65)continue;
      staff.job={p,item,ticket,incident:{lane},action:"forgotten-ticket",stand,point,
        phase:"outlet",deadline:now+9500};
      stationStaffAnnouncement("取り忘れに気づき、取出口へ向かう",staff,staff.job);
    }
  }
}

function stepStationForgottenTicket(staff,job,now,elapsed){
  const {ticket,p,stand,point,incident:{lane}}=job;
  job.item??=stationDestinations.find(item=>item.p===p);
  if(now>=job.deadline || job.item?.done){
    releaseStationStaff(staff);
    return;
  }
  if(job.phase==="outlet"){
    if(ticket.phase!=="ready"){releaseStationStaff(staff);return;}
    const traveler=stationPassengerScenePoint(p);
    if(!job.alerted && Math.hypot(staff.x-traveler.x,staff.z-traveler.z)<2.3*stationMeters){
      job.alerted=true;
      sayStationDialogue(staff,p,"forgottenTicket",now,job,(_line,index)=>
        ![2,4,12,13,14,15,16,18,19,22,23,24].includes(index));
    }
    if(!walkStationHall(staff,stand.x,stand.z,elapsed) || !ticket.unclaimed || lane.ticketPickup?.ticket===ticket)return;
    stationStaffFace(staff,point[0],point[2],elapsed);
    job.reachAt??=now;
    stationGesture(staff,point,smoothWalletStep(clamp((now-job.reachAt)/320,0,1)));
    if(now-job.reachAt<360)return;
    if(!removeReadyMagneticFromOutlet(lane,ticket)){releaseStationStaff(staff);return;}
    job.recoveredTicket=ticket.media;
    staff.staffPaper=true;
    staff.stationGesture=null;
    job.phase="chase";
    syncMagneticShutters([lane]);
    stationStaffAnnouncement("取出口のきっぷを回収して持ち主を追う",staff,job);
    return;
  }
  if(!job.item)return;
  const distance=Math.hypot(staff.x-p.x,staff.z-p.z);
  if(job.phase==="chase"){
    if(distance<2.3*stationMeters && !job.called){
      job.called=true;
      sayStationDialogue(staff,p,"forgottenTicket",now,job,(_line,index)=>[2,4,12,13,14,15,16,18,19,22,23,24].includes(index));
      job.item.staffTask=staff;
    }
    if(!job.called){
      const original=staff.speed;
      staff.speed=original*1.55;
      walkStationHall(staff,p.x,p.z,elapsed);
      staff.speed=original;
      return;
    }
    const meeting=job.meeting??={x:p.x,z:p.z};
    job.point=job.handoffStand??=stationResponsePoint(staff,meeting);
    if(distance>.81*stationMeters){
      walkStationHall(staff,job.point.x,job.point.z,elapsed,false);
      advancePassengerGait(p,0,elapsed);
      return;
    }
    job.phase="handoff";
    job.reachAt=now;
  }
  if(job.phase==="handoff"){
    stationStaffFace(staff,p.x,p.z,elapsed);
    stationStaffFace(p,staff.x,staff.z,elapsed);
    const hand=staffHandoffPoint(staff,p);
    const weight=smoothWalletStep(clamp((now-job.reachAt)/470,0,1));
    stationGesture(staff,hand,weight);
    stationGesture(p,hand,weight);
    if(now-job.reachAt<670)return;
    p.magneticTicket=job.recoveredTicket;
    job.recoveredTicket=null;
    stationStaffAnnouncement("追いついた旅客に取り忘れたきっぷを渡す",staff,job);
    finishStationStaffJob(staff,true);
  }
}

function walkStationStaffToPost(staff,point,elapsed){
  if(staff.stationRole==="counter" && !staff.crossing){
    const {home}=staff,[c,s]=stationFixturePose(home);
    const behind=position=>c*(position.x-home.x)-s*(position.z-home.z)<.17*stationMeters;
    if(behind(staff) && behind(point) &&
      stationHallWaypoint(staff,point.x,point.z,stationNavigationObstacles(staff)))
      return walkStationHallDirect(staff,point.x,point.z,elapsed);
  }
  return walkStationHall(staff,point.x,point.z,elapsed);
}

function stepStationStaffReturn(staff,now,elapsed){
  const home=staff.home;
  const counter=staff.stationRole==="counter";
  const people=stationWalkingPeople(staff,true).filter(entry=>(entry.person??entry)!==staff);
  const previous=staff.homeObstruction;
  const blocking=people.find(entry=>{
    const person=entry.person??entry;
    const clearance=person.stationRole?.31*stationMeters:stationBodyClearance(staff,person)+.10*stationMeters;
    return Math.hypot(entry.x-home.x,entry.z-home.z)<clearance;
  });
  const obstacles=stationNavigationObstacles(staff);
  const blockedHome=counter && !stationClearSegment(home.x,home.z,home.x,home.z,obstacles);
  if(!blocking && !blockedHome){
    if(previous && now-previous.lastSeen<480 && Math.hypot(staff.x-home.x,staff.z-home.z)<.65*stationMeters){
      advancePassengerGait(staff,0,elapsed);
      return true;
    }
    staff.homeObstruction=null;
    if(!staff.returning && (!counter || stationCounterAtPost(staff)))return false;
    if(!staff.returning)staff.returnSince=now;
    staff.returning=true;
    if(walkStationStaffToPost(staff,home,elapsed))staff.returning=false;
    return true;
  }
  const person=blocking?.person??blocking??null;
  const obstruction=previous && previous.person===person?previous:{person,since:now,point:null};
  obstruction.lastSeen=now;
  staff.homeObstruction=obstruction;
  const clear=(x,z)=>!people.some(entry=>Math.hypot(entry.x-x,entry.z-z)<stationBodyClearance(staff,entry.person??entry)+.045*stationMeters) &&
    stationClearSegment(x,z,x,z,obstacles);
  if(obstruction.point){
    const {x,z}=obstruction.point,distance=Math.hypot(staff.x-x,staff.z-z);
    if(obstruction.distance-distance>.04*stationMeters){
      obstruction.distance=distance;
      obstruction.progressAt=now;
    }
    if(!clear(x,z) || distance>.10*stationMeters && now-obstruction.progressAt>2800){
      obstruction.lastPoint=obstruction.point;
      obstruction.point=null;
      obstruction.retryAt=now;
    }
  }
  if(!obstruction.point && now>=(obstruction.retryAt??0)){
    const zone=stationZoneAt(home.x,home.z);
    const crossZone=stationZoneAt(staff.x,staff.z)!==zone;
    const options=[[-.18,-.50],[-.18,.50],[-.48,0],[-.25,-.75],[-.25,.75],[-.70,0]]
      .map(([x,z])=>stationFixturePoint(home,[x*stationMeters,0,z*stationMeters]))
      .filter(([x,,z])=>stationZoneAt(x,z)===zone && clear(x,z) &&
        (crossZone || stationHallWaypoint({x:staff.x,z:staff.z},x,z,obstacles)))
      .sort((a,b)=>Math.hypot(a[0]-staff.x,a[2]-staff.z)-Math.hypot(b[0]-staff.x,b[2]-staff.z));
    const last=obstruction.lastPoint;
    const point=(last && options.find(([x,,z])=>Math.hypot(x-last.x,z-last.z)>.12*stationMeters))??options[0];
    if(point){
      obstruction.point={x:point[0],z:point[2]};
      obstruction.distance=Math.hypot(point[0]-staff.x,point[2]-staff.z);
      obstruction.progressAt=now;
    }
    obstruction.retryAt=now+1400;
  }
  if(counter && person && !person.stationRole && now-obstruction.since>=350 && !obstruction.spoke){
    obstruction.spoke=true;
    sayStationDialogue(staff,person,"staffOnly",now);
  }
  const point=obstruction.point;
  if(point && Math.hypot(point.x-staff.x,point.z-staff.z)>.07*stationMeters){
    walkStationStaffToPost(staff,point,elapsed);
  }else{
    if(blocking)stationStaffFace(staff,blocking.x,blocking.z,elapsed);
    advancePassengerGait(staff,0,elapsed);
  }
  return true;
}

function stepStationWindowService(staff,visitor,now,elapsed){
  const {p}=visitor;
  const side=staff.preferredHand??1;
  const sample=()=>stationStaffSample(staff,"window");
  if(!visitor.greeted){
    visitor.greeted=true;
    const kind=visitor.resumeArrival?"explain":p.magneticTicket || p.magnetic?"ticket":visitor.staffedHelp || sample()<.45?"explain":"listen";
    visitor.counterGesture={kind,start:420+sample()*490,duration:520+sample()*520};
    sayStationDialogue(staff,p,visitor.resumeArrival?"wayfindingAnswer":"counterGreeting",now);
    staff.stationNod={at:now+90+sample()*310,duration:360+sample()*235};
  }
  stationStaffFace(staff,p.x,p.z,elapsed);
  staff.stationGesture=null;
  const pose=visitor.counterGesture;
  if(!pose || pose.kind==="listen")return;
  const age=visitor.serviceDuration+now-visitor.until-pose.start;
  if(age<=0 || age>=pose.duration)return;
  const paper=pose.kind==="ticket",progress=age/pose.duration;
  const placement=passengerPlacement(staff),h=staff.height;
  const point=placement.point([side*h*.10,h*(paper?.65:.71),-h*(paper?.16:.22)]);
  const weight=Math.sin(progress*Math.PI)*(paper?.73:.62);
  stationGesture(staff,point,weight,false,side);
}

function stepStationStaff(now,elapsed){
  if(stationStaffPausedAt!=null)return;
  if(stationPlayer){
    observeAdmissionDeparture(stationPlayer,now);
    handOffStationPursuit(stationPlayer,now);
    dispatchStationStaff(null,now,stationPlayer);
  }
  if(stationStaff.size){
    for(const station of stationTraffic.values())for(const p of station.actors){
      observeAdmissionDeparture(p,now);
      if(p.stationIncident?.kind==="no-ticket" || p.stationIncident?.fence ||
        p.stationIncident?.reason==="admission-retreat" ||
        ["obstruction","tampering"].includes(p.stationIncident?.kind) || p.stationIncident?.staffedGate || p.stationIncident?.kind==="fare-misuse" ||
        (p.phase==="confused" || p.phase==="retreat") && p.stationIncident?.kind==="ticket")
        dispatchStationStaff(null,now,p);
    }
  }
  for(const item of stationDestinations){
    observeAdmissionDeparture(item.p,now);
    if(!item.done && !item.portalTrip && (["walk","depart"].includes(item.state) || item.p.stationIncident?.staffedGate))
      dispatchStationStaff(item,now);
  }
  if(stationStaff.size)dispatchStationForgottenTicket(now);
  for(const station of stationTraffic.values()){
    const {lane}=station;
    const alarm=lane.unpaidAlarm;
    const incident=alarm?.stationIncident;
    if(!stationStaffMayReset() || incident?.staffUnseen || !alarm?.breached || alarm.silentUntil!=null || !Number.isFinite(alarm.breakthroughAt) ||
      now-alarm.breakthroughAt<2500 || stationReportedAlarms.has(alarm) || station.actors.length || station.blocked.size ||
      lane.fare.read || ticketTransportBusy(lane))continue;
    const staff=[...stationStaff.values()].filter(person=>stationStaffAvailable(person) &&
      (person.stationRole==="attendant" || incident?.resetRequested && person.stationRole==="guard"));
    for(const person of staff){
      const reset=stationResetTarget(lane,person);
      if(!reset || Math.hypot(person.x-reset.stand.x,person.z-reset.stand.z)>2.0*stationMeters ||
         !stationHallWaypoint({x:person.x,z:person.z},reset.stand.x,reset.stand.z,stationNavigationObstacles(person)))continue;
      const signal=gateLocalPoint(lane,(alarm.side==="tx"?1:-1)*.50,0);
      const gaze=person.facing+(person.headTurn??0);
      const ahead=-(signal.x-person.x)*Math.sin(gaze)-(signal.z-person.z)*Math.cos(gaze);
      const observed=incident?.resetRequested || incident?.resolvedAt!=null ||
        ahead>.11*stationMeters && stationCrowdOcclusion(person,signal,signal.z)<1;
      if(!observed)continue;
      if(stationStartResetDuty(person,lane,"alarm-reset",now,null)){stationReportedAlarms.add(alarm);break;}
    }
  }
  for(const staff of stationStaff.values()){
    const job=staff.job;
    if(stationRespawn?.staff===staff || staff.fenceMotion)continue;
    const duty=staff.partyDoorDuty;
    if(duty){
      if(duty.open || duty.clearing)stepStationPartySupervisor(duty,staff,now,elapsed);
      continue;
    }
    if(stepStaffPortalPursuit(staff,job,now,elapsed))continue;
    stepStationIdleHand(staff,now,elapsed);
    const watching=staff.observation && now>=(staff.observation.at??-Infinity) && now<staff.observation.until;
    if(!job){
      const witness=staff.stationWitnessContact;
      staff.stationWitnessContact=null;
      if(witness && witness===stationPublicWitness && stationStaffAvailable(staff)){
        const point=stationPassengerScenePoint(witness.suspect);
        walkStationHall(staff,point.x,point.z,elapsed);
        continue;
      }
      if(stepStationBalance(staff,now,elapsed))continue;
      const visitor=staff.stationRole==="counter"?
        stationDestinations.find(item=>item.state==="service" && item.windowStaff===staff):null;
      if(visitor && !stationCounterAtPost(staff)){
        stepStationStaffReturn(staff,now,elapsed);
        continue;
      }
      if(staff.home.patrol && !watching){
        if(staff.observation?.until<=now)staff.observation=null;
        staff.returning=false;
        stepStationPatrol(staff,now,elapsed);
        continue;
      }
      if(!visitor && !stationConsoleAssigned(staff)){
        if(!watching && staff.stationRole!=="counter" && !staff.returning && !staff.homeObstruction){
          const point=patrolClearance(staff,staff.home,now);
          if(point.until>now){
            if(Math.hypot(staff.x-point.x,staff.z-point.z)>.055*stationMeters)
              walkStationActor(staff,point.x,point.z,elapsed,false,.75,stationNavigationObstacles(staff));
            else advancePassengerGait(staff,0,elapsed);
            continue;
          }
          if(Math.hypot(staff.x-staff.home.x,staff.z-staff.home.z)>.075*stationMeters){
            staff.returning=true;
            staff.returnSince=now;
          }
        }
        if((staff.returning || staff.homeObstruction || staff.stationRole==="counter") &&
          stepStationStaffReturn(staff,now,elapsed))continue;
      }
      if(!staff.returning){
        if(staff.consolePress?.until>now){
          const press=staff.consolePress;
          stationStaffFace(staff,press.point[0],press.point[2],elapsed);
          stationGesture(staff,press.point,Math.sin(Math.PI*clamp((press.until-now)/650,0,1)),true);
        }else if(visitor){
          stepStationWindowService(staff,visitor,now,elapsed);
        }else if(watching){
          staff.stationGesture=null;
          stationStaffFace(staff,staff.observation.x,staff.observation.z,elapsed);
        }else{
          if(staff.observation?.until<=now)staff.observation=null;
          staff.stationGesture=null;
          staff.facing+=angleDifference(stationFixtureAngle(staff.home)-Math.PI/2,staff.facing)*(1-Math.exp(-elapsed*8));
          stepStationStaffLook(staff,now);
        }
        advancePassengerGait(staff,0,elapsed);
      }
      continue;
    }
    if(job.action==="forgotten-ticket"){stepStationForgottenTicket(staff,job,now,elapsed);continue;}
    if(job.reset){stepStationResetDuty(staff,job,now,elapsed);continue;}
    if(job.action==="policy-cross"){
      if(now>=job.deadline || walkStationHall(staff,job.destination.x,job.destination.z,elapsed))releaseStationStaff(staff);
      continue;
    }
    if(job.phase==="hold"){
      const closure=clamp((now-job.touchAt)/160,0,1);
      const weight=job.contactWeight+(1-job.contactWeight)*smoothWalletStep(closure);
      staff.stationGesture={...staff.stationGesture,weight,gripClosed:closure};
      if(closure>=1){
        if(job.p===stationPlayer)catchStationPlayer(staff,now);
        else{
          Object.assign(job,{phase:"check",checkAt:now,until:now+2650,meeting:stationPassengerScenePoint(job.p),
            hasPaper:!!job.p.magneticTicket});
          job.p.jogging=false;
          logEvent("駅員","NPCの旅客の腕を取って制止",{role:staff.stationRole,lane:laneNumber(job.incident.lane),traveler:job.p.number});
        }
      }
      continue;
    }
    if(job.awaitingExit){
      const arrival=stationDestinations.find(item=>item.p===job.p && !item.done);
      if(arrival){
        job.item=arrival;
        if(job.response!=="escort")arrival.staffTask=staff;
        job.awaitingExit=false;
        // The traveler may have left on a different lateral path.
        job.meeting={x:arrival.p.x,z:arrival.p.z};
        job.point=null;
      }
    }
    const {p,item,meeting}=job;
    const manual=p===stationPlayer;
    if(job.incident.resolvedAt!=null){
      releaseStationStaff(staff);
      continue;
    }
    if(job.incident.backedOut){
      finishStationStaffJob(staff,true);
      continue;
    }
    if(now>=job.deadline || item?.done || (!item && !job.awaitingExit && !manual)){
      finishStationStaffJob(staff,false);
      continue;
    }
    const {x:worldX,z:worldZ}=stationPassengerScenePoint(p),lane=job.incident.lane;
    const local=gateRelativePoint(lane,worldX,worldZ),localX=local.x;
    const distance=Math.hypot(staff.x-worldX,staff.z-worldZ);
    if(job.response!=="escort" && p.stationIncident!==job.incident && p.stationIncident?.lane===job.incident.lane){
      job.incident=p.stationIncident;
      job.incident.handled=true;
      if(job.incident.staffedGate){
        job.serviceBoundary=null;
        job.meeting={x:worldX,z:worldZ};
        job.calledAt=job.incident.warning?.at??null;
        job.point=null;
        job.phase="approach";
      }else if(["obstruction","tampering"].includes(job.incident.kind)){
        job.calledAt=null;
        stationStaffCall(staff,job,now,worldZ);
      }
    }
    const response=stationStaffResponse(staff,p,job.incident,distance,now);
    if(response==="escort" && job.response!=="escort"){
      job.phase="approach";
      job.calledAt=null;
      if(item?.staffTask===staff && (job.incident.confirmedPassage || job.incident.admissionEvading))item.staffTask=null;
    }
    if(response && response!=="observe"){
      if(job.response==="escort" && response==="check" && (job.incident.staffedGate || job.incident.kind==="fare-misuse")){
        job.phase="approach";
        job.point=null;
        staff.stationGesture=null;
        staff.running=false;
      }
      job.response=response;
    }
    if(job.response==="check" && job.incident.kind==="fare-misuse" && (job.awaitingExit || manual)){
      const point=job.point??=stationStandBesideLane(staff,lane,job.serviceSide,{x:worldX,z:worldZ})??{x:staff.x,z:staff.z};
      staff.running=false;
      staff.stationGesture=null;
      if(distance<2.3*stationMeters)stationStaffCall(staff,job,now,worldZ);
      if(Math.hypot(staff.x-point.x,staff.z-point.z)>.07)walkStationHall(staff,point.x,point.z,elapsed);
      else{
        stationStaffFace(staff,worldX,worldZ,elapsed);
        advancePassengerGait(staff,0,elapsed);
      }
      continue;
    }
    if(stepStationAcrossFlap(staff,job,worldZ,now,elapsed))continue;
    if(job.acrossFlap){
      job.acrossFlap=false;
      job.acrossSince=null;
      job.point=null;
      job.phase="approach";
      job.meeting=gateLocalPoint(lane,(Math.sign(localX)||job.serviceSide)*Math.max(.63,Math.abs(localX)),local.z);
    }
    if(job.response==="escort" && !p.stationHeldBy){
      const level=stationStaffStrictness.indexOf(staff.home.strictness);
      if(job.incident.kind!=="fare-misuse"){
        job.incident.pursuitUntil??=now+[24000,36000,52000,76000,105000][level];
        p.stationPursuit=job.incident;
      }
      if(now>=(job.visibilityAt??0)){
        job.visibilityAt=now+180;
        const hidden=stationCrowdOcclusion(staff,p,worldZ)>=[1,2,2,3,4][level];
        job.obscuredAt=hidden?job.obscuredAt??now:null;
      }
      if(job.obscuredAt==null)job.lastSeen={x:worldX,z:worldZ};
      if(job.obscuredAt!=null && now-job.obscuredAt>[540,740,1020,1510,2180][level]){
        finishStationStaffJob(staff,false);
        continue;
      }
    }
    const intercept=stationInterceptsNpc(job) && (job.phase==="approach" || job.phase==="grab");
    if(job.response==="escort" && (manual || intercept)){
      const visible=job.obscuredAt==null;
      stepStationPursuit(staff,job,job.lastSeen??meeting,now,elapsed,visible);
      continue;
    }
    if(job.phase==="grab" && job.response!=="escort"){job.phase="approach";staff.stationGesture=null;}
    if(job.phase==="approach"){
      const apron=job.incident.fence || job.incident.staffedGate?{x:worldX,z:worldZ}:
        gateLocalPoint(lane,(Math.sign(localX)||(job.incident.side==="tx"?1:-1))*Math.max(Math.abs(localX),.63),local.z);
      if((manual || item && !item.staffTask || job.awaitingExit) &&
        Math.hypot(apron.x-meeting.x,apron.z-meeting.z)>.12){
        job.meeting=apron;
        job.point=null;
      }
      const callsIntoLane=["no-ticket","obstruction","tampering","fare-misuse"].includes(job.incident.kind) &&
        (job.awaitingExit || manual && p.station.lane===job.incident.lane) &&
        Math.abs(localX)<.58 && distance<2.25*stationMeters &&
        Math.abs(gateRelativePoint(lane,staff.x,staff.z).z)<1.15*stationMeters;
      if(callsIntoLane || distance<1.75*stationMeters &&
        (job.incident.fence || job.incident.staffedGate || Math.sign(gateRelativePoint(lane,staff.x,staff.z).x)===Math.sign(localX))){
        stationStaffCall(staff,job,now,worldZ);
        if(item && !item.staffTask)item.staffTask=staff;
      }
      if(item?.staffTask && Math.hypot(p.x-job.meeting.x,p.z-job.meeting.z)>.055)
        walkStationHall(p,job.meeting.x,job.meeting.z,elapsed);
      const acrossEquipment=!job.incident.fence && !job.incident.staffedGate &&
        ["ticket","obstruction","no-ticket","tampering"].includes(job.incident.kind) && job.response!=="escort";
      const point=job.point??=stationResponsePoint(staff,job.meeting,acrossEquipment?lane:null,Math.sign(localX)||job.serviceSide);
      const speed=staff.speed;
      if(job.response==="escort" && (p.moving || !item?.staffTask)){
        const level=stationStaffStrictness.indexOf(staff.home.strictness);
        staff.speed=speed*[1.25,1.45,1.70,2.03,2.34][level];
        staff.running=distance>.72*stationMeters && level>=2;
      }else staff.running=false;
      const atPoint=walkStationHall(staff,point.x,point.z,elapsed);
      staff.speed=speed;
      if(atPoint && job.calledAt!=null)stationStaffFace(staff,worldX,worldZ,elapsed);
      const alongside=Math.hypot(staff.x-job.meeting.x,staff.z-job.meeting.z)<.77*stationMeters;
      if(!job.awaitingExit && alongside && (!item || Math.hypot(p.x-job.meeting.x,p.z-job.meeting.z)<.12)){
        job.phase="check";
        job.checkAt=now;
        job.hasPaper=!!item && !!p.magneticTicket;
        job.until=now+(job.incident.kind==="ticket"?3100:2650);
      }
    }else if(job.phase==="check"){
      if(job.incident.kind==="no-ticket" && distance<2.25*stationMeters)stationStaffCall(staff,job,now,worldZ);
      stepStationStaffConversation(staff,job,now,elapsed);
      if(now>=job.until){
        if(job.action==="staff-release" && (job.heldTicket || job.validatedCard) &&
          stationStartResetDuty(staff,job.incident.lane,"staff-release",now))continue;
        if(job.response!=="escort"){finishStationStaffJob(staff,true);continue;}
        const direction=meeting.x>=stationBoundaryX(meeting.z)?1:-1;
        const [left,right]=stationWorldLateralBounds(),limit=stationFloorDepth()-.12;
        const obstacles=stationNavigationObstacles(staff);
        job.goal=[0,.50,-.50,1,-1].map(shift=>({x:direction*limit,z:clamp(p.z+shift,left+.23,right-.23)}))
          .find(goal=>stationClearSegment(goal.x,goal.z,goal.x,goal.z,obstacles) &&
            stationHallWaypoint(staff,goal.x,goal.z,obstacles))??{x:direction*limit,z:p.z};
        if(p.stationHeldBy===staff)p.stationHeldBy=null;
        job.phase="escort";
        job.deadline=now+Math.max(16000,10000+Math.abs(job.goal.x-staff.x)/Math.max(.18,staff.speed)*2000);
        logEvent("駅員","警報後の旅客に付き添い、場外へ移動",{role:staff.stationRole,traveler:p.number});
      }
    }else{
      const {goal}=job;
      const heading=Math.hypot(goal.x-staff.x,goal.z-staff.z);
      if(Math.hypot(p.x-staff.x,p.z-staff.z)<1.05){
        const reached=walkStationHall(staff,goal.x,goal.z,elapsed,false);
        const spacing=.63*stationMeters;
        const dx=heading>.015?(goal.x-staff.x)/heading:-Math.sin(staff.facing);
        const dz=heading>.015?(goal.z-staff.z)/heading:-Math.cos(staff.facing);
        const edge=Math.abs(staff.x-goal.x)<.15*stationMeters || reached;
        const [left,right]=stationWorldLateralBounds();
        const lateral=clamp(goal.z+(goal.z>(left+right)/2?-1:1)*.54*stationMeters,left+.10,right-.10);
        walkStationHall(p,edge?goal.x:staff.x-dx*spacing,edge?lateral:staff.z-dz*spacing,elapsed,false);
        if(edge && Math.hypot(p.x-goal.x,p.z-lateral)<.18*stationMeters)finishStationStaffJob(staff,true);
      }else{
        walkStationHall(p,staff.x-(Math.sign(staff.x)||1)*.4,staff.z,elapsed,false);
      }
    }
  }
}

let stationStatusAt=-Infinity;
function stepStation(now){
  // Keep overdue time for subsequent renders instead of truncating large gaps.
  // A small slice lets gate sensors see the intermediate positions.
  stationTime??=now;
  for(let slice=0;slice<8 && stationTraffic.size;slice++){
    const next=Math.min(now,stationTime+40);
    stepStationSlice(next);
    if(next>=now)break;
  }
  if(!stationTraffic.size)return;
  if(now-stationStatusAt>=100){updateStationStatus();stationStatusAt=now;}
  schedule();
}

function stepStationSlice(now){
  if(stationSpeechUntil && now>=stationSpeechUntil){
    byId("station-speech").hidden=true;
    stationSpeechUntil=0;
  }
  const elapsed=Math.max(0,(now-stationTime)/1000);
  stationTime=now;
  stepGateAudioClock(now);
  if(stationProfileAt===null || now-stationProfileAt>=300){
    updateStationProfile();
    stationProfileAt=now;
  }
  refreshStationPeople();
  try{
    stepStationGateClock(now);
    const arrivals=stationDestinations.length;
    stepStationParty(now);
    routeStationArrivals(now,elapsed);
    stepStationPlayer(now);
    if(stationPlayer || stationPeopleGrid.dirty || arrivals!==stationDestinations.length)refreshStationPeople();
    for(const station of stationTraffic.values())stepStationLane(station,now,elapsed);
    if(stationPeopleGrid.dirty)refreshStationPeople();
    stepStationPublicWitness(now,elapsed);
    stepStationStaff(now,elapsed);
    stepStationConcourse(now,elapsed);
  }finally{stationPeopleGrid=null;}
  if(!stationOperating && !stationParty && !stationPartyRequest && !stationPartyClearances.size &&
    !stationAccepting && !stationPlayer && !stationRespawn &&
    ![...stationFenceStates.values()].some(door=>door.motion) &&
    ![...stationStaff.values()].some(staff=>staff.job || staff.portalJourney ||
    staff.returning && now-(staff.returnSince??now)<15000) &&
    !stationDestinations.length && !stationBacklog.tx.length && !stationBacklog.rx.length &&
    [...stationTraffic.values()].every(station=>!station.actors.length && !station.queues.tx.length && !station.queues.rx.length &&
      !station.lane.unpaidAlarm && !ticketTransportBusy(station.lane) && !station.lane.exSlips?.length &&
      !outletTickets(station.lane).some(ticket=>ticket.ex || ticket.unclaimed)))finishStation();
}

function addStationScenario(){
  if(!ensureStationRuntime())return;
  const kind=byId("station-scenario").value;
  const status=byId("station-scenario-status");
  const lanes=[...stationTraffic.values()];
  const bySide=side=>lanes.filter(station=>stationLaneAllows(station.lane,side));
  let side=bySide("tx").length?"tx":"rx";
  if(kind.startsWith("staff-")){addStationStaffScenario(kind,lanes,side,status);return;}
  if(kind.startsWith("error-")){
    const [,medium,...parts]=kind.split("-"),fareFault=parts.join("-"),magnetic=medium==="paper";
    const directions=fareFault==="balance"?["rx"]:[side,oppositeSide(side)];
    const matches=(lane,entry)=>magnetic?hasLaneMagneticReader(lane,entry):hasLaneReader(lane,entry);
    const entry=directions.find(entry=>bySide(entry).some(({lane})=>matches(lane,entry)));
    if(!entry){status.textContent="この場面で使う券を受け付ける方向の通路を用意してください。";return;}
    const target=bySide(entry).find(({lane})=>matches(lane,entry));
    enqueueStationActor(target,makeStationActor(entry,{figure:"man",magnetic,fareFault}));
    status.textContent="エラーを起こす旅客を追加しました（"+laneNumber(target.lane)+"号機）。";
    updateStationStatus();
    schedule();
    return;
  }
  if(kind==="settle"){
    const station=lanes.find(({lane})=>stationLaneAllows(lane,"rx") && hasLaneMagneticReader(lane,"rx"));
    if(!station || !nearestSettlement(null)){
      status.textContent="改札内に"+settlementLabel()+"を配置し、きっぷを受け付ける出場通路を用意してください。";
      return;
    }
    enqueueStationActor(station,makeStationActor("rx",{figure:"woman",baggage:"shoulder",magnetic:true,bad:false,shortfall:300}));
    status.textContent="乗り越し精算が必要な旅客を追加しました。";
    schedule();
    return;
  }
  if(kind==="staffed" || kind==="staffed-return"){
    const contact=stationAssistanceTarget(side,{staffedOnly:true});
    if(!contact){status.textContent="駅員のいるカウンタを改札列の端に置き、有人改札を有効にしてください。";return;}
    const returning=kind==="staffed-return";
    const p=makeStationActor(side,{figure:"woman",magnetic:true,bad:returning});
    Object.assign(p,{x:stationApronX(side==="tx"?1:-1,2.24),z:p.originZ});
    stationDestinations.push(staffedStationDestination(p,contact));
    status.textContent=returning?"有人改札で確認を受ける旅客を追加しました。":"有人改札へ向かう旅客を追加しました。";
    updateStationStatus();
    schedule();
    return;
  }
  const accessible=direction=>bySide(direction).filter(item=>item.lane.width*cabinetLengthCm>=62)
    .sort((a,b)=>b.lane.width-a.lane.width);
  if(kind==="wheelchair" && !accessible(side).length)side=oppositeSide(side);
  if((["ex","ex-forgotten"].includes(kind) && shinkansenOperator!=="central") ||
     ["ex","ex-forgotten","four-tickets"].includes(kind) && (!stationUseShinkansen || !bySide("tx").length)){
    status.textContent="この場面には新幹線の入場通路が必要です。";
    return;
  }
  if(kind==="retry" && bySide(side).length<2 && bySide(oppositeSide(side)).length>=2)side=oppositeSide(side);
  if(kind==="retry" && bySide(side).length<2){
    status.textContent="再タッチの場面には、同じ方向に通れる改札が2通路必要です。";
    return;
  }
  const candidates=kind==="meet"?lanes.filter(station=>laneSides.every(side=>stationLaneAllows(station.lane,side))):bySide(side);
  const station=kind==="wheelchair"?accessible(side)[0]:candidates.find(item=>item.lane===selectedLane())??candidates[0];
  if(!station){
    status.textContent=kind==="meet"?"鉢合わせを試すには入出場兼用の通路が必要です。":
      kind==="wheelchair"?"車椅子が通れる幅の通路が必要です。":"通行できる改札通路が必要です。";
    return;
  }
  const queue=station.queues[side],opposed=station.queues[oppositeSide(side)];
  if(queue.length>=((kind==="family" || kind==="wheelchair")?2:3) || (kind==="meet" && opposed.length>=3)){
    status.textContent="列が進むと追加できます。";
    return;
  }
  const add=(direction,options)=>enqueueStationActor(station,makeStationActor(direction,{magnetic:false,bad:false,hurry:false,...options}));
  if(kind==="meet"){
    add(side,{figure:"woman",baggage:"shoulder"});
    add(oppositeSide(side),{figure:"olderMan",baggage:"shopping"});
  }else if(kind==="merge"){
    while(queue.length<2)add(side,{figure:queue.length?"olderMan":"woman",baggage:"pack"});
    add(side,{figure:"man",baggage:"shoulder",hurry:true});
  }else if(kind==="stroller"){
    add(side,{figure:"woman",baggage:"stroller"});
    if(queue.length<3)add(side,{figure:"man",baggage:"suitcase"});
  }else if(kind==="family"){
    const parent=add(side,{figure:"woman",baggage:"shoulder"});
    enqueueStationActor(station,makeStationChild(parent,true));
  }else if(kind==="four-tickets"){
    add("tx",{figure:"man",baggage:"suitcase",magnetic:true,count:4,stopAtReader:false});
  }else if(kind==="local-only"){
    add(side,{figure:"woman",baggage:"shoulder",magnetic:true,localTicketOnly:true});
  }else if(kind==="run"){
    add(side,{figure:"man",baggage:"",running:true});
  }else if(kind==="push"){
    add(side,{figure:"man",baggage:"",bad:true,continueOnError:true,stopAtReader:false});
  }else if(kind==="force-pass"){
    add(side,{figure:"man",baggage:"",forcedPass:true});
  }else if(kind==="stunt" || kind==="arch-back"){
    add(side,{figure:"man",baggage:"",magnetic:false,bad:false,stopAtReader:false,
      passagePosture:kind==="stunt"?"lean-diagonal":"arch-back"});
  }else if(kind==="wheelchair"){
    const rider=add(side,{figure:"man",wheelchair:true});
    enqueueStationActor(station,makeStationCompanion(rider));
  }else if(kind==="retap"){
    add(side,{figure:"woman",baggage:"pack",bad:true,shortTap:true,reaction:"back",stopAtReader:false});
  }else if(kind==="ex" || kind==="ex-forgotten"){
    add("tx",{figure:"woman",baggage:"suitcase",ex:true,forgetExSlip:kind==="ex-forgotten"});
  }else add(side,{figure:"woman",baggage:"shoulder",bad:true,continueOnError:false,reaction:kind==="retry"?"retry":"pause"});
  status.textContent="場面を追加しました（"+laneNumber(station.lane)+"号機）。";
  updateStationStatus();
  schedule();
}

function addStationStaffScenario(kind,lanes,side,status){
  const runtime=lanes.find(station=>station.lane===selectedLane())??lanes[0];
  const now=performance.now();
  if(!runtime || !stationStaff.size){status.textContent="配置を編集で駅員を配置してください。";return;}
  const {lane}=runtime;
  const staffPriority={attendant:0,guard:1,counter:2};
  const staff=[...stationStaff.values()].filter(stationStaffAvailable).sort((a,b)=>
    staffPriority[a.stationRole]-staffPriority[b.stationRole] ||
    Math.abs(a.z-lane.offset)-Math.abs(b.z-lane.offset))[0];
  if(!staff){status.textContent="駅員の応対が終わると、この場面を追加できます。";return;}
  if(["staff-cross","staff-release","staff-alarm"].includes(kind) && !stationStaffMayReset()){
    status.textContent="駅の方針で駅員のリセット操作を許可すると、この場面を追加できます。";
    return;
  }
  if(kind==="staff-forgotten"){
    const choices=lanes.flatMap(station=>laneSides.flatMap(direction=>
      stationLaneAllows(station.lane,direction) && hasLaneMagneticReader(station.lane,direction) &&
      returnsMagneticTicket({type:"single",count:1,continuesLocally:true},direction,stationIsTransfer())?
        [{station,direction,point:magneticPoint(station.lane,direction,"return")}]:[]));
    choices.sort((a,b)=>Math.hypot(a.point[0]-staff.x,a.point[2]-staff.z)-Math.hypot(b.point[0]-staff.x,b.point[2]-staff.z));
    const choice=choices[0];
    if(!choice){status.textContent="きっぷが返却される向きの通路が必要です。";return;}
    const p=makeStationActor(choice.direction,{figure:"man",magnetic:true,bad:false,forgetTicket:true});
    p.magneticTicket.continuesLocally=stationIsTransfer() && choice.direction==="rx";
    enqueueStationActor(choice.station,p);
    status.textContent="きっぷを取り忘れる旅客を追加しました。";
    schedule();
    return;
  }
  if(kind==="staff-cross"){
    status.textContent=stationStartResetDuty(staff,lane,kind,now)?
      "駅員がリセットボタンに向かいます。":"選択中の通路に対応するリセットボタンがありません。";
    schedule();
    return;
  }
  if(kind==="staff-policy-cross"){
    const direction=stationZoneAt(staff.x,staff.z)==="rx"?1:-1;
    const laneSide=Math.sign(gateRelativePoint(lane,staff.x,staff.z).x)||-direction;
    const destination=lane.setFrame?gateLocalPoint(lane,-laneSide*.98,0):
      {x:stationApronX(direction,.98),z:lane.offset};
    if(!stationStaffCrossingRoute(staff,destination)){
      status.textContent="現在の配置と駅の方針で使える横断経路がありません。";
      return;
    }
    staff.job={action:"policy-cross",destination,deadline:now+42000};
    status.textContent="駅員が駅の方針に沿って反対側へ向かいます。";
    schedule();
    return;
  }
  if(kind==="staff-alarm"){
    if(!model.extras.breakthrough_alarm){status.textContent="この機種では突破警報の場面を設定できません。";return;}
    if(!stationLaneAllows(lane,side))side=oppositeSide(side);
    const actor=makeStationActor(side,{figure:"man",magnetic:false,bad:false,forcedPass:true});
    actor.stationResetScenario=true;
    enqueueStationActor(runtime,actor);
    status.textContent="突破検知後に駅員が対応する場面を追加しました。";
    schedule();
    return;
  }
  if(kind==="staff-release" && !stationResetTarget(lane,staff)){
    status.textContent="選択中の通路に対応するリセットボタンがありません。";
    return;
  }
  const requestedSide=staff.x>=0?"tx":"rx";
  const direction=requestedSide==="tx"?1:-1;
  const p=makeStationActor(requestedSide,{figure:"woman",baggage:"",magnetic:kind!=="staff-wayfinding",bad:false});
  const distance=kind==="staff-wayfinding"?.45:.82;
  p.x=direction*(kind==="staff-wayfinding"?Math.max(.82,Math.abs(staff.x)+distance*stationMeters):.90);
  p.z=kind==="staff-wayfinding"?staff.z+.38*stationMeters:lane.offset-.11;
  p.originZ=p.z+.2;
  noteStationIncident(p,kind==="staff-wayfinding"?"question":"ticket",lane,requestedSide,now,{requestedHelp:true});
  stationDestinations.push({p,state:"walk",staffAction:kind});
  status.textContent="駅員への応対場面を追加しました。";
  schedule();
}

function updateStationStatus(){
  byId("station-wave-now").disabled=!stationAccepting;
  const wave=stationLastWave;
  const progress=stationOperating && wave && (wave.entered<wave.count || stationTime-wave.at<20000)?
    "直近の列車　流入 "+wave.entered+" / "+wave.count+"人"+(wave.ready>wave.entered?"　入口待ち "+(wave.ready-wave.entered)+"人":""):"";
  if(byId("station-wave-progress").textContent!==progress)byId("station-wave-progress").textContent=progress;
  const guidance=byId("passenger-status");
  const hideGuidance=stationTraffic.size>0 && !stationPlayer;
  if(guidance.hidden!==hideGuidance)guidance.hidden=hideGuidance;
  const lanes=[...stationTraffic.values()];
  const counts={tx:stationBacklog.tx.length,rx:stationBacklog.rx.length};
  for(const station of lanes)for(const side of laneSides)counts[side]+=station.queues[side].length;
  for(const item of stationDestinations)if(item.state==="arrival" || item.state==="transfer")counts[item.p.side]++;
  const serving=stationDestinations.filter(item=>["walk","queue","service","staffed-cross"].includes(item.state)).length;
  const unavailable=laneSides.filter(side=>(stationProfile?.rates[side]??0)>0 &&
    !lanes.some(station=>stationLaneAllows(station.lane,side)));
  const totals={
    "station-passed":`入場 ${stationTotals.tx}／出場 ${stationTotals.rx}（無償 ${stationTotals.free}）`,
    "station-waiting":`入場 ${counts.tx}／出場 ${counts.rx}`,
    "station-media-counts":`磁気券 ${stationArrivalMedia.ticket}／IC ${stationArrivalMedia.ic}`,
    "station-retries":`再タッチ ${stationTotals.retaps}／引き返し ${stationTotals.rejected}`,
    "station-assistance":`窓口 ${serving}／案内済み ${stationTotals.served}`,
    "station-slips":`受取 ${stationTotals.slips}／取り忘れ ${stationTotals.forgottenSlips}`,
  };
  for(const [id,value] of Object.entries(totals)){
    const output=byId(id);
    if(output.textContent!==value)output.textContent=value;
  }
  const active=stationTraffic.size>0;
  if(active){
    const state=unavailable.length?"通れる通路がありません（"+unavailable.map(side=>side==="tx"?"入場":"出場").join("・")+"）":"";
    if(stationLastStatus!==state){byId("station-status").textContent=state;stationLastStatus=state;}
  }
  const badge=byId("station-operation-state"), status=stationAccepting?"流入中":stationPlayer?"旅客操作中":active?"流入停止中":"停止中";
  if(badge.textContent!==status){
    badge.setAttribute("data-state",stationAccepting?"running":"stopped");
    badge.textContent=status;
  }
  byId("station-start").disabled=byId("station-start").hidden=stationAccepting;
  byId("station-gate-type").disabled=active || !!passenger || !!fare.read;
  byId("station-start").textContent=active?"流入を開始":"駅運用を開始";
  byId("station-stop").disabled=byId("station-stop").hidden=!stationAccepting;
  byId("station-finish").disabled=byId("station-finish").hidden=!active;
  byId("station-player-hint").hidden=!stationPlayer;
}

function ensureStationRuntime(){
  if(stationTraffic.size)return true;
  const player=passenger;
  let playerLane=player?selectedLane():null;
  if(!isOperating() || layoutLanes.some(lane=>lane!==playerLane && (lane.fare?.read || lane.reset || ticketTransportBusy(lane)))){
    byId("station-status").textContent="点検や別の通路の処理が終わってから開始してください。";
    return false;
  }
  if(!layoutLanes.some(lane=>lane.valid && lane.mode!=="stop" && laneSides.some(side=>hasLaneReader(lane,side)))){
    byId("station-status").textContent="入場または出場できる改札通路を用意してください。";
    return false;
  }
  const fixedCenter=fixedCameraMode()?[...viewCenter()]:null;
  if(playerLane && !playerLane.valid){
    const z=playerLane.offset+player.z;
    const nearest=layoutLanes.filter(lane=>lane.valid).reduce((best,lane)=>
      !best || Math.abs(lane.offset-z)<Math.abs(best.offset-z)?lane:best,null);
    if(!chooseLane(layoutLanes.indexOf(nearest),true))return false;
    playerLane=nearest;
  }
  stationTotals={tx:0,rx:0,rejected:0,served:0,retaps:0,slips:0,forgottenSlips:0,free:0};
  stationBacklog={tx:[],rx:[]};
  stationArrival={tx:0,rx:0};
  stationSeed=Math.floor(Math.random()*4294967296);
  stationBehaviorSeed=stationSeed;
  stationTicketShare={tx:stationRandom(),rx:stationRandom()};
  stationArrivalMedia={ticket:0,ic:0};
  stationTime=null;
  stationGateTime=null;
  stationStatusAt=-Infinity;
  stationProfileAt=null;
  updateStationProfile();
  stationLastStatus=null;
  stationSerial=0;
  syncStationStaff();
  for(const lane of layoutLanes.filter(lane=>lane.valid)){
    const continuing=lane===playerLane;
    const idle={fare:newFareState(),unpaidAlarm:null,ticketHandler:null,ticketOutlets:{},ticketPickup:null,exSlips:[],
      ticketShutters:null,resetTickets:[],pendingMode:null};
    const manualState=continuing?idle:Object.fromEntries(Object.keys(idle).map(name=>[name,lane[name]]));
    if(!continuing){
      if(lane.audio)stopGateAudio(lane);
      Object.assign(lane,idle);
    }
    else lane.pendingMode=pendingLaneMode;
    const station={lane,manualState,flaps:continuing?flapPositions:newLaneFlaps(lane),actors:[],
      passage:continuing?passage:newPassage(),blocked:continuing?blockedThrough:new Set(),
      rainbow:continuing?rainbow:null,
      through:lane.pairs.map(pair=>throughForLane(lane,pair)),reflective:reflectiveBeams.map(beam=>reflectForLane(lane,beam)),
      housing:laneOpticalHousing(lane),reflection:continuing?previousReflection:new Map(),
      queues:{tx:[],rx:[]},lastSample:null,rays:[],meshes:null};
    stationTraffic.set(lane.id,station);
    if(continuing){
      stationPlayer=Object.assign(player,{number:0,station,manual:true,passed:player.completed});
      if(fare.read)fare.read.stationPlayer=true;
      const credit=passage.traveler?.credit??fare.repeatCredit;
      if(credit){credit.stationOwner=0;player.usedMedium=credit.cardId?"ICカード":"磁気券";}
      logEvent("駅運用","操作中の旅客を引き継ぎ",{side:player.side,lane:laneNumber(lane)});
    }
  }
  fare=selectedLane().fare??newFareState();
  prepareChime();
  byId("operation-mode").disabled=true;
  byId("lane-machine").disabled=true;
  byId("view-mode").disabled=!stationPlayer;
  resizeLayoutFloor();
  frameStation(false);
  if(fixedCenter)fixedView.center=fixedCenter;
  if(stationPlayer){
    canvas.focus({preventScroll:true});
  }
  syncControlAvailability();
  updateStationStatus();
  schedule();
  return true;
}

