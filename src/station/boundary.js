function stationBoundaryX(z){
  const {inside,outside}=stationBoundaryAt(z);
  return (inside+outside)/2;
}
function stationZoneAt(x,z){
  const {inside,outside}=stationBoundaryAt(z);
  if(inside===outside){
    const lane=layoutLanes.find(lane=>{
      if(!lane.setFrame)return false;
      const local=gateRelativePoint(lane,x,z);
      return Math.abs(local.x)<1.12 && Math.abs(local.z)<lane.width/2+.20;
    });
    if(lane)return gateRelativePoint(lane,x,z).x<0?"rx":"tx";
  }
  return x<inside?"rx":x>=outside?"tx":"between";
}
function stationFenceDoorState(id){
  if(!stationFenceStates.has(id))stationFenceStates.set(id,{angle:0,target:0,authorized:false});
  return stationFenceStates.get(id);
}
function stationFenceDoorPose(id,fence,swing=stationFenceDoorState(id).angle){
  const half=fence.length*stationMeters/2;
  const [x,,z]=stationFixturePoint(fence,[0,0,-half]);
  const angle=stationFixtureAngle(fence)+swing;
  return [Math.cos(angle),Math.sin(angle),x,z];
}
function stationDoorEntries(){
  const key="fence-doors";
  if(!stationNavigationCache.has(key))stationNavigationCache.set(key,
    Object.entries(stationFixtures).filter(([id])=>stationFixtureKind(id)==="fenceDoor"));
  return stationNavigationCache.get(key);
}
function stationFenceLeafObstacle(id,door,radius,angle){
  const thickness=.021*stationMeters,length=door.length*stationMeters;
  return stationObstacle(radius,stationFenceDoorPose(id,door,angle),[-thickness,thickness,.03*stationMeters,length-.03*stationMeters]);
}
function stationFenceDoorBlocks(x,z,tx,tz,p,except){
  const radius=p?stationWalkingRadius(p):.185*stationMeters;
  for(const [id,door] of stationDoorEntries()){
    if(id===except)continue;
    const range=door.length*stationMeters+.30*stationMeters;
    if(Math.abs(door.x-x)>range && Math.abs(door.x-tx)>range ||
      Math.abs(door.z-z)>range && Math.abs(door.z-tz)>range)continue;
    const obstacle=stationFenceLeafObstacle(id,door,radius);
    if(!stationClearSegment(x,z,tx,tz,[obstacle]))return true;
  }
  return false;
}
function stationPassengerScenePoint(p){
  const lane=p.station?.lane??p.queuedIn?.lane??(p===passenger?activeLane():null);
  return lane?gateLocalPoint(lane,p.x,p.z):{x:p.x,z:p.z};
}
function stationFenceHandle(id,fixture,angle){
  const [c,s,x,z]=stationFenceDoorPose(id,fixture,angle);
  const reach=(fixture.length-.112)*stationMeters;
  return [x+s*reach,.824*stationMeters,z+c*reach];
}

function stationFenceSwingLimit(id,fixture,sign){
  const length=fixture.length*stationMeters;
  const margin=.027*stationMeters;
  const obstructions=[];
  for(const [otherId,other] of Object.entries(stationFixtures)){
    const kind=stationFixtureKind(otherId);
    if(otherId===id || !isStationFence(kind) ||
      Math.hypot(other.x-fixture.x,other.z-fixture.z)>length+other.length*stationMeters+.11)continue;
    const span=other.length*stationMeters;
    const pose=kind==="fenceDoor"?stationFenceDoorPose(otherId,other):stationFixturePose(other);
    const low=kind==="fenceDoor"?0:-span/2;
    obstructions.push(stationObstacle(margin,pose,[-margin,margin,low,low+span]));
  }
  const full=stationDoorRadians(fixture);
  if(!obstructions.length)return sign*full;
  let clear=0;
  for(let step=1;step<=32;step++){
    const angle=sign*full*step/32,[c,s,x,z]=stationFenceDoorPose(id,fixture,angle);
    const from=.035*stationMeters,to=length-.039*stationMeters;
    if(!stationClearSegment(x+s*from,z+c*from,x+s*to,z+c*to,obstructions))break;
    clear=angle;
  }
  return clear;
}

function releaseStationFenceMotion(gate){
  const motion=gate.motion;
  if(!motion)return;
  if(motion.actor.fenceMotion===motion){
    motion.actor.fenceMotion=null;
    motion.actor.stationGesture=null;
    if(motion.actor.manual){
      motion.actor.controlSpeed=0;
      motion.actor.moveSpeed=0;
      if(motion.actor===passenger || motion.actor===stationPlayer)lastMotionTime=null;
    }
  }
  gate.motion=null;
  gate.target=gate.angle;
  if(!gate.angle){
    gate.authorized=false;
    gate.openedBy=null;
  }
}
function cancelManualFenceMotion(actor){
  if(!actor?.manual || !actor.fenceMotion)return false;
  const gate=stationFenceStates.get(actor.fenceMotion.id);
  if(gate?.motion!==actor.fenceMotion)return false;
  releaseStationFenceMotion(gate);
  schedule();
  return true;
}
// Positive X is down on the plan. A vertical hinge line uses positive
// screen X instead. Reversing the hinge must not reverse the chosen side.
function stationFenceSwingSign(fixture,from){
  const direction=stationDoorOpening(fixture.opening);
  if(direction==="both")return from>0?-1:1;
  const [c,s]=stationFixturePose(fixture);
  return Math.sign(Math.abs(c)>.0001?c:s)*(direction==="backward"?-1:1);
}
function setStationFenceDoor(id,opening,actor,authorized=!!actor?.stationRole,standFrom=null){
  const fixture=stationFixtures[id];
  if(!actor || !fixture || stationFixtureKind(id)!=="fenceDoor" || actor.fenceMotion)return false;
  const gate=stationFenceDoorState(id);
  if(gate.motion || gate.remote || !opening && !gate.angle)return false;
  const position=stationPassengerScenePoint(actor);
  const [hx,,hz]=stationFenceHandle(id,fixture,gate.angle);
  const [c,s]=stationFenceDoorPose(id,fixture,gate.angle);
  const from=standFrom??(Math.sign(c*(position.x-hx)-s*(position.z-hz))||1);
  const sign=stationFenceSwingSign(fixture,from);
  const target=opening?stationFenceSwingLimit(id,fixture,sign):0;
  if(Math.abs(target-gate.angle)<.015)return false;
  gate.target=target;
  gate.motion={id,actor,fixture,authorized,from,opening,started:null,reached:null,moved:null};
  actor.fenceMotion=gate.motion;
  schedule();
  return true;
}

function toggleStationFenceDoor(id,actor=null){
  const fixture=stationFixtures[id];
  if(!fixture)return false;
  const gate=stationFenceDoorState(id);
  if(actor && gate.motion?.actor===actor && cancelManualFenceMotion(actor))return true;
  if(!actor){
    if(gate.motion || stationFixtureKind(id)!=="fenceDoor")return false;
    const target=gate.target?0:stationFenceSwingLimit(id,fixture,stationFenceSwingSign(fixture,1));
    if(!target && !gate.target)return false;
    Object.assign(gate,{target,remote:true,authorized:true,openedBy:null});
    schedule();
    return true;
  }
  const position=stationPassengerScenePoint(actor),[x,,z]=stationFenceHandle(id,fixture,gate.angle);
  if(actor.manual && Math.hypot(position.x-x,position.z-z)>.76*stationMeters)return false;
  return setStationFenceDoor(id,!gate.angle,actor);
}

function stationFencePathObstacles(p){
  const obstacles=stationNavigationObstacles(p);
  const radius=stationWalkingRadius(p);
  return [...obstacles,...stationDoorEntries().map(([id,door])=>stationFenceLeafObstacle(id,door,radius))];
}

function stationFenceOperatorStep(actor,x,z,elapsed){
  const lane=actor.station?.lane??(actor===passenger?activeLane():null);
  if(!lane){walkStationHallDirect(actor,x,z,elapsed,true,stationFencePathObstacles(actor));return;}
  const yaw=(lane.setFrame?.yaw??0)*Math.PI/180;
  Object.assign(actor,gateLocalPoint(lane,actor.x,actor.z));
  actor.facing+=yaw;
  actor.steeringTurn=null;
  walkStationHallDirect(actor,x,z,elapsed,true,stationFencePathObstacles(actor));
  Object.assign(actor,gateRelativePoint(lane,actor.x,actor.z));
  actor.facing-=yaw;
  actor.steeringTurn=null;
}

function stationFenceSweepClear(id,fixture,next,actor={}){
  const scale=stationMeters;
  const across=stationFenceDoorPose(id,fixture,next);
  const [,,hingeX,hingeZ]=across,length=fixture.length*scale;
  const people=stationPeopleInBounds(actor,hingeX,hingeZ,hingeX,hingeZ,length+.22*scale);
  return people.every(entry=>{
    const person=entry.person??entry;
    if(person===actor || Math.hypot(entry.x-hingeX,entry.z-hingeZ)>length+.18*scale)return true;
    const leaf=stationObstacle(stationWalkingRadius(person),across,[-.017*scale,.017*scale,.04*scale,length-.03*scale]);
    return stationClearSegment(entry.x,entry.z,entry.x,entry.z,[leaf]);
  });
}

function stepStationFenceMotion(id,gate,now,elapsed){
  const motion=gate.motion,{actor,fixture,from}=motion;
  if(stationFixtures[id]!==fixture || actor.stationHeldBy || actor.manual && actor!==stationPlayer && actor!==passenger){
    releaseStationFenceMotion(gate);
    return;
  }
  if(actor.stationRole && stationStaffPausedAt!=null){motion.started=null;return;}
  motion.started??=now;
  if(now-motion.started>18000 || motion.settledAt!=null && now-motion.settledAt>=135){
    releaseStationFenceMotion(gate);
    return;
  }
  const angle=gate.angle,delta=clamp(gate.target-angle,-elapsed*1.72,elapsed*1.72);
  const handle=stationFenceHandle(id,fixture,angle);
  const [c,s]=stationFenceDoorPose(id,fixture,angle);
  const point=stationPassengerScenePoint(actor),distance=Math.hypot(point.x-handle[0],point.z-handle[2]);
  const scale=stationMeters;
  if(actor.manual){
    const remaining=Math.abs(gate.target-angle)*fixture.length*scale+Math.max(0,distance-.48*scale);
    if(motion.progress==null || remaining<motion.progress.remaining-.025*scale){
      motion.progress={remaining,at:now};
    }else if(now-motion.progress.at>1150){
      releaseStationFenceMotion(gate);
      return;
    }
  }
  const offset=motion.reached==null?.34:.32,along=.30;
  const target={x:handle[0]+(from*c*offset-s*along)*scale,z:handle[2]-(from*s*offset+c*along)*scale};
  const lane=actor.station?.lane??(actor===passenger?activeLane():null);
  const local=lane?gateRelativePoint(lane,handle[0],handle[2]):{x:handle[0],z:handle[2]};
  if(distance>.48*scale || !actor.manual && motion.reached==null && Math.hypot(target.x-point.x,target.z-point.z)>.12*scale){
    stationFenceOperatorStep(actor,target.x,target.z,elapsed);
    if(motion.reached==null){schedule();return;}
  }else{
    stationStaffFace(actor,local.x,local.z,elapsed);
    advancePassengerGait(actor,0,elapsed);
  }
  motion.reached??=now;
  const hand=lane?[local.x,handle[1],local.z]:handle;
  const reach=smoothWalletStep(clamp((now-motion.reached)/330,0,1));
  stationGesture(actor,hand,reach);
  actor.stationGesture.grip=true;
  actor.stationGesture.gripClosed=.72;
  if(motion.settledAt!=null){schedule();return;}
  if(distance<=.60*scale && now-motion.reached>=285){
    const next=angle+delta;
    if(stationFenceSweepClear(id,fixture,next,actor)){
      if(!motion.moved && delta){
        motion.moved=true;
        if(motion.opening){
          gate.authorized=motion.authorized;
          gate.openedBy=actor.stationRole?actor:null;
        }
        logEvent("柵の扉",motion.opening?"取っ手を押して開扉":"取っ手を引いて閉扉",
          {fixture:id,source:actor.stationRole?"駅員":motion.authorized?"案内役":"旅客"});
        if(!motion.authorized && motion.opening)reportStationFenceIncident(actor,id,"fence-opening",now);
      }
      gate.angle=next;
      const gripping=stationFenceHandle(id,fixture,next);
      if(lane){
        const point=gateRelativePoint(lane,gripping[0],gripping[2]);
        actor.stationGesture.point=[point.x,gripping[1],point.z];
      }else actor.stationGesture.point=gripping;
      if(Math.abs(gate.target-gate.angle)<1e-5){
        gate.angle=gate.target;
        motion.settledAt=now;
      }
    }
  }
  schedule();
}

function reportStationFenceIncident(p,id,kind,now){
  const door=stationFixtures[id],lane=p.station?.lane??p.queuedIn?.lane??activeLane();
  const position=stationPassengerScenePoint(p);
  const side=stationZoneAt(position.x,position.z)==="rx"?"rx":"tx";
  const previous=p.stationIncident;
  if(previous?.fence===id && previous.kind===kind && now-previous.at<2500)return;
  const incident=noteStationIncident(p,kind,lane,side,now,{fence:id});
  logEvent("柵の扉",kind==="fence-crossing"?"無許可で通過":"旅客が無断で扉を操作",{fixture:id,traveler:p.number});
  if(incident.staffUnseen)return;
  if(kind==="fence-crossing"){
    p.stationPursuit=incident;
    for(const staff of stationStaff.values()){
      const job=staff.job;
      if(job?.p!==p || job.incident.kind!=="fence-opening")continue;
      Object.assign(job,{incident,response:"escort",phase:"approach",meeting:position,point:null,calledAt:null,
        deadline:now+16000});
      incident.handled=true;
      return;
    }
  }else{
    const nearby=[...stationStaff.values()].filter(staff=>Math.hypot(staff.x-door.x,staff.z-door.z)<3.8*stationMeters)
      .sort((a,b)=>Math.hypot(a.x-door.x,a.z-door.z)-Math.hypot(b.x-door.x,b.z-door.z))[0];
    if(nearby){
      sayStationDialogue(nearby,p,"fenceOpenImmediate",now,{p,incident});
      nearby.observation={...position,until:now+1800};
      incident.handled=true;
    }
  }
}

function updateTravelerStationZone(p,x,z){
  const zone=stationZoneAt(x,z);
  const label=zone==="between"?"柵の間":stationSideLabel(zone);
  if(p.stationZone!==label){
    p.stationZone=label;
    const status=byId("traveler-station-zone");
    status.textContent=label;
    status.hidden=false;
  }
}
function trackStationFenceMovement(p,x,z,tx,tz,now){
  if(p.stationRole || Math.hypot(tx-x,tz-z)<geometryTolerance)return;
  const lane=p.station?.lane??p.queuedIn?.lane??stationLaneContext?.lane;
  if(trackStationPartyCrossing(p,x,z,tx,tz,now))return;
  if(lane && stationLaneContext && gateHumanDetectionEnabled(lane))trackStationGateTransit(p,lane,x,z,tx,tz,now);
  trackStaffedGateCrossing(p,x,z,tx,tz,now);
  if(p===stationPlayer || p.manual || p===passenger && !stationLaneContext)updateTravelerStationZone(p,tx,tz);
  for(const [id,door] of stationDoorEntries()){
    const gate=stationFenceStates.get(id);
    if(!gate || gate.authorized || Math.abs(gate.angle)<.12)continue;
    const [c,s,px,pz]=stationFixturePose(door);
    const a=c*(x-px)-s*(z-pz),b=c*(tx-px)-s*(tz-pz);
    if(!(a<0 && b>=0 || a>0 && b<=0))continue;
    const fraction=a/(a-b),across=s*(x+(tx-x)*fraction-px)+c*(z+(tz-z)*fraction-pz);
    if(Math.abs(across)<door.length*stationMeters/2-.035*stationMeters){
      reportStationFenceIncident(p,id,"fence-crossing",now);
    }
  }
}

const stationGateMouth=.60;
function stationGateEvidence(p,lane,side){
  if(!p || p.stationRole || !lane.valid)return null;
  const current=p.gateTransit;
  if(current?.lane===lane && current.side===side)return current;
  if(current?.entered && current.lane===lane)return null;
  const world=stationPassengerScenePoint(p),local=gateRelativePoint(lane,world.x,world.z);
  if(Math.abs(local.z)>=lane.width/2 || Math.abs(local.x)>.85 || local.x*(side==="tx"?1:-1)<-stationGateMouth)return null;
  if(p.manual){p.misuseRecognized=false;p.misuseAttention=null;}
  return p.gateTransit={lane,side,entered:false,approved:false,rainbow:false,rejected:null};
}

function approveStationGateTransit(p,lane,side,credit){
  if(!p)return;
  const transit=stationGateEvidence(p,lane,side);
  if(transit)transit.approved=credit;
  const incident=p.stationIncident;
  if(incident?.lane!==lane || incident.crossed || incident.fence || incident.staffedGate ||
    !["rainbow","ticket","no-ticket","obstruction","tampering","fare-misuse"].includes(incident.kind))return;
  incident.resolvedAt=stationTime??performance.now();
  incident.handled=true;
  if(p.stationPursuit===incident)p.stationPursuit=null;
}

function noteStationGateFareError(p,lane,side,now,kind){
  const transit=stationGateEvidence(p,lane,side);
  if(transit)transit.rejected=kind;
  noteStationIncident(p,"ticket",lane,side,now,{fareError:kind});
}

function trackStationGateTransit(p,lane,x,z,tx,tz,now){
  const from=gateRelativePoint(lane,x,z),to=gateRelativePoint(lane,tx,tz);
  let transit=p.gateTransit?.lane===lane?p.gateTransit:null;
  if(Math.abs(from.z)>=lane.width/2 || Math.abs(to.z)>=lane.width/2){
    if(transit && (transit.entered || Math.abs(to.x)>.85))p.gateTransit=null;
    return;
  }
  const side=from.x>=0?"tx":"rx";
  const entering=Math.abs(from.x)>=stationGateMouth && Math.abs(to.x)<stationGateMouth;
  if(entering){
    transit=stationGateEvidence(p,lane,side);
    if(transit)transit.breakthroughReturn=startBreakthroughReturn(lane,p,side);
  }
  if(!transit)return;
  const direction=transit.side==="tx"?1:-1;
  if(transit.entered && from.x*direction<stationGateMouth && to.x*direction>=stationGateMouth && transit.witness){
    transit.witness.backedOut=true;
    transit.witness.resolvedAt=now;
    p.gateTransit=null;
    return;
  }
  if(to.x*direction>=stationGateMouth+.18){p.gateTransit=null;return;}
  if(!transit.entered){
    if(to.x*direction>=stationGateMouth || to.x*direction>=from.x*direction)return;
    transit.entered=true;
    transit.approved||=lane.fare.credits.find(credit=>credit.magneticOwner===p.magneticOwner && credit.side===transit.side);
    transit.foreignSurplus=!!lane.fare.surplus && lane.fare.credits.some(credit=>credit.magneticOwner!==p.magneticOwner);
  }
  if(stationLaneContext?.lane===lane)observeUnpresentedPassage(stationLaneContext,p,transit,from,to,now);
  if((lane.reset || lane.stationService) && lane.stationService?.job?.p!==p)transit.reset=true;
  if(p.pushedFlap===farPair(transit.side))transit.forced=true;
  if(stationStaffPausedAt!=null && to.x*direction<=-Math.abs(barrierX[farPair(transit.side)]))
    transit.staffUnseen=true;
  if(to.x*direction> -stationGateMouth)return;
  p.gateTransit=null;
  if(transit.breakthroughReturn){
    completeBreakthroughReturn(transit.breakthroughReturn,oppositeSide(transit.side));
    return;
  }
  const accompanied=p.freeChild && stationGuardianCanCross(stationLaneContext,p);
  const witnessed=transit.witness?.resolvedAt==null?transit.witness:null;
  const suspicious=transit.rejected || transit.reset || !accompanied && (transit.rainbow || transit.unpaid || transit.forced || witnessed);
  if(!suspicious || transit.approved || lane.stationService?.job?.p===p)return;
  const reason=witnessed?.reason??(transit.rejected?"fare-error":transit.reset?"reset-crossing":transit.rainbow?"rainbow-crossing":"no-ticket");
  const incident=noteStationIncident(p,"breach",lane,transit.side,now,{reason,confirmedPassage:true,
    staffUnseen:transit.staffUnseen,fareError:transit.rejected,exitSide:oppositeSide(transit.side),forcedFlap:transit.forced,rainbowObserved:transit.rainbow});
  if(witnessed && !incident.staffUnseen)incident.observer=witnessed.observer;
  maybeRecruitStationWitness(p,incident,now);
  if(transit.rejected || transit.unpaid || transit.forced){
    if(model.extras.breakthrough_alarm)markBreakthroughTraveler(lane,p,transit.side);
    else recordSilentBreakthrough(lane,transit.side,now,transit.rejected?"fare-error":"no-ticket",lane.unpaidAlarm?.track,p,transit.rejected);
  }
  logEvent("駅運用","確認を受けずに自動改札を通過",{traveler:p.number,lane:laneNumber(lane),side:transit.side,reason});
  if(lane.unpaidAlarm?.breached)lane.unpaidAlarm.stationIncident=incident;
}

