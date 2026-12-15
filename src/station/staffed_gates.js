function stationCounterFootprint(counter){
  if(counter.style==="glass"){
    const {back,front,half}=glassBoothSize(counter);
    return [[back,front,-half,half]];
  }
  const half=stationCounterStyles[counter.style], width=.24;
  const boxes=[[-width,width,-half,half]];
  if(counter.style==="office")boxes.push([-2,-width,-half,half]);
  if(counter.style==="corner" || counter.style==="u")boxes.push([-.74,-width,half-.28,half]);
  if(counter.style==="u")boxes.push([-.74,-width,-half,-half+.28]);
  return boxes;
}

function stationCounterEdge(counter,cabinets=physicalCabinets){
  if(!counter)return null;
  if(counter.style==="glass"){
    const dimensions=glassBoothSize(counter);
    const [x,,z]=stationFixturePoint(counter,[dimensions.aisle*stationMeters,0,0]);
    const sign=Math.sign(counter.z-z),gap=dimensions.gap*stationMeters;
    return {x,z,gap,rowEdge:z-sign*gap/2,counterEdge:z+sign*gap/2};
  }
  if(!cabinets.length)return null;
  const left=counter.z>=stationCenter(cabinets);
  const cabinet=left?cabinets.at(-1):cabinets[0];
  const sign=left?1:-1;
  const cached=cabinets===physicalCabinets?stationCounterEdges.get(counter):null;
  if(cached?.cabinet===cabinet && cached.offset===cabinet.offset)return cached.edge;
  const corners=stationCounterFootprint(counter).flatMap(([x0,x1,z0,z1])=>
    [x0,x1].flatMap(x=>[z0,z1].map(z=>stationFixturePoint(counter,[x*stationMeters,0,z*stationMeters]))));
  const rowEdge=cabinet.offset+sign*cabinetWidth/2;
  const counterEdge=left?Math.min(...corners.map(point=>point[2])):Math.max(...corners.map(point=>point[2]));
  const gap=(counterEdge-rowEdge)*sign;
  const nearX=Math.min(...corners.map(point=>point[0])),farX=Math.max(...corners.map(point=>point[0]));
  const cabinetX=gateX(cabinet);
  const nextToRow=nearX<cabinetX+.26 && farX>cabinetX-.26 && gap<2.5*stationMeters &&
    (counter.z-cabinet.offset)*sign>0;
  const x=clamp(counter.x,Math.max(cabinetX-.23,nearX),Math.min(cabinetX+.23,farX));
  const edge=nextToRow?{gap,x,z:(rowEdge+counterEdge)/2,rowEdge,counterEdge,cabinet}:null;
  if(cabinets===physicalCabinets)stationCounterEdges.set(counter,{cabinet,offset:cabinet.offset,edge});
  return edge;
}

function stationPassages(fixtures=stationFixtures,cabinets=physicalCabinets){
  const live=fixtures===stationFixtures && cabinets===physicalCabinets;
  if(live && stationNavigationCache.has("staffed-passages"))return stationNavigationCache.get("staffed-passages");
  const passages=[];
  for(const [id,counter] of stationCounters(fixtures)){
    const edge=counter.staffed?stationCounterEdge(counter,cabinets):null;
    if(stationHasStaffedWidth(edge))passages.push({id,counter,edge});
  }
  // Two counters on the same end can share one cabinet edge. Only the nearest
  // counter with a usable opening defines the physical passage on that end.
  const ends=new Map();
  for(const passage of passages.sort((a,b)=>a.edge.gap-b.edge.gap)){
    const end=passage.counter.style==="glass"?passage.id:passage.edge.z>passage.edge.rowEdge?"left":"right";
    if(!ends.has(end))ends.set(end,passage);
  }
  const result=[...ends.values()];
  if(live)stationNavigationCache.set("staffed-passages",result);
  return result;
}

function stationGateState(id){
  if(!stationGates.has(id))stationGates.set(id,newStationGate());
  return stationGates.get(id);
}

function stationGateLeafPose(edge,hand,gate){
  const swing=clamp(gate.angle+(gate.flex?.[hand]??0),-1,1)*Math.PI*.49;
  const angle=hand<0?swing:Math.PI-swing;
  return [Math.cos(angle),Math.sin(angle),edge.x,stationHingeZ(edge,hand)];
}

function stationPanelDistance(x,z,[c,s,px,pz],length){
  const normal=c*(x-px)-s*(z-pz),along=s*(x-px)+c*(z-pz);
  return Math.hypot(normal,along-clamp(along,0,length));
}
function stationGateLeafDistance(x,z,edge,hand,gate){
  return stationPanelDistance(x,z,stationGateLeafPose(edge,hand,gate),stationGateLeaf.length*stationMeters);
}
const stationGateContactRadius=p=>(p?stationWalkingRadius(p):.185*stationMeters)+stationGateLeaf.thickness/2*stationMeters;

// Project the step into the panel's frame. The closest point is either
// on the face, at a corner of the sweep, or at one of the two ends.
function stationPanelSweep(x,z,tx,tz,px,pz,c,s,length){
  const dx=tx-x,dz=tz-z;
  const normal=c*(x-px)-s*(z-pz),travel=c*dx-s*dz;
  const along=s*(x-px)+c*(z-pz),slide=s*dx+c*dz;
  const step=dx*dx+dz*dz;
  const reach=along-clamp(along,0,length),before=normal*normal+reach*reach;
  let best=before,t=0;
  const test=fraction=>{
    if(fraction<=0 || fraction>1)return;
    const u=along+fraction*slide,v=normal+fraction*travel;
    const distance=v*v+(u-clamp(u,0,length))**2;
    if(distance<best){best=distance;t=fraction;}
  };
  if(step>1e-16){
    test(1);
    if(Math.abs(travel)>1e-9)test(-normal/travel);
    const projection=normal*travel+along*slide;
    test(-projection/step);
    test((length*slide-projection)/step);
  }
  const arm=clamp(along+t*slide,0,length);
  return {before,distance:best,normal,travel,arm,
    ox:x+t*dx-px-s*arm,oz:z+t*dz-pz-c*arm};
}
function stationPanelClear(x,z,tx,tz,[c,s,px,pz],tip,radius){
  const hit=stationPanelSweep(x,z,tx,tz,px,pz,c,s,tip);
  return hit.distance>=Math.max(0,Math.min(Math.sqrt(hit.before),radius)-geometryTolerance)**2;
}
function stationGateLeafClear(x,z,tx,tz,p,edge,hand,gate){
  return stationPanelClear(x,z,tx,tz,stationGateLeafPose(edge,hand,gate),
    stationGateLeaf.length*stationMeters,stationGateContactRadius(p));
}
function stationGateLeafHit(x,z,tx,tz,p,passage){
  const {id,edge}=passage;
  if(!stationHasSwingGate(passage) || Math.min(z,tz)>edge.z+edge.gap/2+.30*stationMeters ||
    Math.max(z,tz)<edge.z-edge.gap/2-.30*stationMeters)return false;
  const gate=stationGateState(id);
  return [-1,1].some(hand=>!stationGateLeafClear(x,z,tx,tz,p,edge,hand,gate));
}

function stationGateBlocks(x,z,tx,tz,p){
  return stationPassages().some(passage=>stationGateLeafHit(x,z,tx,tz,p,passage)) ||
    stationFenceDoorBlocks(x,z,tx,tz,p) || stationRoomDoorBlocks(x,z,tx,tz,p);
}

function resistStationGate(p,x,z,tx,tz,elapsed){
  const direction=Math.sign(tx-x),previous=p.staffedGatePush;
  p.staffedGatePush=null;
  if(!direction)return [tx,tz];
  for(const passage of stationPassages()){
    if(!stationHasSwingGate(passage))continue;
    const {id,edge}=passage,gate=stationGateState(id);
    if(gate.target || Math.abs(x-edge.x)>(stationGateLeaf.length+.32)*stationMeters ||
       Math.abs(z-edge.z)>edge.gap/2)continue;
    const now=stationGateTime??performance.now();
    const continuing=previous?.id===id && previous.direction===direction && now-previous.at<150;
    const contacts=[-1,1].filter(hand=>!stationGateLeafClear(x,z,tx,tz,p,edge,hand,gate));
    if(!contacts.length && !continuing)continue;
    if(!p.manual && !p.forcedPass && p.phase!=="push" && !p.crossing?.forceStaffed)continue;
    const leverage=clamp((edge.gap/2-Math.abs(z-edge.z))/(stationGateLeaf.length*stationMeters),.18,1);
    const hold=(continuing?previous.hold:0)+elapsed;
    const load=clamp(1-Math.abs(edge.x-x)/((stationGateLeaf.length+.32)*stationMeters),.18,1);
    const progress=clamp(hold/(p.crossing?.forceStaffed?.22:.26+.30*(1-leverage)),0,1);
    const swing=direction*(.12+.88*progress);
    const hands=continuing?[...new Set([...previous.hands,...contacts])]:contacts;
    for(const hand of hands){
      gate.flex[hand]+=clamp(swing-gate.flex[hand],-elapsed*2.9,elapsed*2.9);
      gate.lastPush[hand]=now;
    }
    p.staffedGatePush={id,direction,hold,at:now,hands};
    const flex=Math.max(...hands.map(hand=>Math.abs(gate.flex[hand])));
    const pace=1-(1-(.34+.33*leverage))*load*(1-flex*.64);
    return [x+(tx-x)*pace,z+(tz-z)*pace];
  }
  return [tx,tz];
}

function trackStaffedGateCrossing(p,x,z,tx,tz,now){
  for(const passage of stationPassages()){
    const {id,edge}=passage;
    if(!stationHasSwingGate(passage))continue;
    const from=x-edge.x,to=tx-edge.x;
    const inPassage=value=>Math.abs(value-edge.z)<edge.gap/2;
    let crossing=p.staffedTraversal?.id===id?p.staffedTraversal:null;
    if(crossing){
      if(to*crossing.direction<=0 || !inPassage(tz)){
        if(crossing.incident && to*crossing.direction<=0)crossing.incident.backedOut=true;
        p.staffedTraversal=null;
        continue;
      }
    }else if((from>=0 && to<0 || from<=0 && to>0) && Math.abs(tx-x)>geometryTolerance &&
      inPassage(z+(tz-z)*from/(from-to))){
      const gate=stationGateState(id);
      const direction=Math.sign(to);
      const push=p.staffedGatePush;
      const forced=push?.id===id && direction===push.direction;
      const beingServed=stationDestinations.some(item=>item.p===p && item.counterId===id && item.state==="staffed-cross");
      crossing=p.staffedTraversal={id,direction,authorized:beingServed || gate.automatic?.p===p,
        forced,pressTime:forced?push.hold??0:0,advance:0};
    }
    if(!crossing)continue;
    const advance=to*crossing.direction/stationMeters;
    if(crossing.authorized){
      if(advance>1.04)p.staffedTraversal=null;
      continue;
    }
    const goingOn=(to-from)*crossing.direction>geometryTolerance;
    crossing.advance=Math.max(crossing.advance,advance);
    // The gate position locates the encounter. Continued motion, haste and
    // having to push the leaf tell staff how urgently they need to intervene.
    const rushing=!!(p.jogging || p.running || p.manual && p.dash);
    const pressure=crossing.forced?.11+.18*clamp(crossing.pressTime/.46,0,1):0;
    const concern=clamp(advance/.68,0,1)+pressure+Number(rushing)*.17;
    if(crossing.incident){
      crossing.incident.progress=advance;
      crossing.incident.backingAway=!goingOn && crossing.advance-advance>.11;
      if(advance>1.04)p.staffedTraversal=null;
      continue;
    }
    if(!goingOn || concern<.68)continue;
    const lane=p.station?.lane??p.queuedIn?.lane??activeLane();
    const side=crossing.direction>0?"rx":"tx";
    crossing.incident=noteStationIncident(p,"staffed-breach",lane,side,now,{
      staffedGate:id,forcedFlap:crossing.forced,
    });
    crossing.incident.progress=advance;
    logEvent("係員操作ゲート",crossing.forced?"フラップを押して進む":"許可を受けずに進む",{counter:id,side,traveler:p.number});
  }
}

const stationConsoleSurface=x=>1.012+.47*(x+.237);
const stationConsoleButtonX=-.204,stationConsoleSpacing=.063;
function stationConsolePoint(counter,button=0){
  return stationFixturePoint(counter,[stationConsoleButtonX,stationConsoleSurface(stationConsoleButtonX)+.014,
    (counter.consoleOffset??0)+button*stationConsoleSpacing].map(value=>value*stationMeters));
}
function stationConsoleRight({counter,edge}){
  const direction=Math.sin(stationFixtureAngle(counter));
  return Math.abs(direction)>.05?Math.sign(direction):Math.sign(edge.z-edge.rowEdge);
}

function stationConsoleStances(passage,button){
  const {counter}=passage;
  const lateral=(counter.consoleOffset??0)+button*stationConsoleSpacing;
  const stances=[];
  // Sample reachable standing positions on the staff side of the counter.
  for(const radius of [.27,.38,.46,.52])for(const angle of [0,-.32,.32,-.64,.64,-.96,.96,-1.22,1.22]){
    const x=stationConsoleButtonX-radius*Math.cos(angle),z=lateral+radius*Math.sin(angle);
    const [worldX,,worldZ]=stationFixturePoint(counter,[x*stationMeters,0,z*stationMeters]);
    stances.push({x:worldX,z:worldZ});
  }
  return stances;
}

function stationConsoleOperator(passage,gate,target,visitor,preferred,elapsed){
  if(stationStaffPausedAt!=null)return null;
  const {id,counter}=passage;
  const button=target*stationConsoleRight(passage);
  const [x,,z]=stationConsolePoint(counter,button);
  const at=stationGateTime??performance.now();
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
  const reachable=staff=>distance(staff,{x,z})<=.53*stationMeters;
  const clerks=[...stationStaff.values()].filter(staff=>staff.stationRole==="counter" && staff.fixtureId===id &&
    (!staff.job && !staff.crossing || gate.staffTraversal?.staff===staff) &&
    !stationDestinations.some(item=>item.state==="service" && item.windowStaff===staff));
  const personAtButton=(clerks.includes(preferred) && reachable(preferred)?preferred:null)??clerks.find(reachable);
  if(personAtButton){gate.consoleApproach=null;return personAtButton;}

  let plan=gate.consoleApproach;
  if(plan?.visitor!==visitor || plan?.target!==target || !clerks.includes(plan?.staff))plan=null;
  if(plan && distance(plan.staff,plan.last)>.04*stationMeters){
    plan.last={x:plan.staff.x,z:plan.staff.z};
    plan.movedAt=at;
  }
  const stalled=plan && at-plan.movedAt>1200;
  if(!plan || stalled){
    const stances=stationConsoleStances(passage,button);
    const candidates=[];
    for(const staff of clerks){
      const fixtures=stationNavigationObstacles(staff);
      const people=stationWalkingPeople(staff,true).filter(entry=>(entry.person??entry)!==staff);
      for(const stance of stances){
        if(!stationClearSegment(stance.x,stance.z,stance.x,stance.z,fixtures) ||
          people.some(entry=>distance(stance,entry)<stationBodyClearance(staff,entry.person??entry)))continue;
        const direct=stationClearSegment(staff.x,staff.z,stance.x,stance.z,fixtures) &&
          !stationWalkingBlocked(staff,staff.x,staff.z,stance.x,stance.z,people);
        const repeat=stalled && staff===plan.staff && distance(plan.stance,stance)<.09*stationMeters;
        const cost=distance(staff,stance)+(direct?0:.85*stationMeters)+(repeat ? .8*stationMeters : 0);
        candidates.push({staff,stance,fixtures,direct,cost});
      }
    }
    const choice=candidates.sort((a,b)=>a.cost-b.cost).find(({staff,stance,fixtures,direct})=>
      direct || stationHallWaypoint({x:staff.x,z:staff.z},stance.x,stance.z,fixtures));
    plan=choice?{staff:choice.staff,stance:choice.stance,target,visitor,movedAt:at,
      last:{x:choice.staff.x,z:choice.staff.z}}:null;
    gate.consoleApproach=plan;
  }
  if(!plan)return null;
  walkStationHallDirect(plan.staff,plan.stance.x,plan.stance.z,elapsed);
  if(!reachable(plan.staff))return null;
  gate.consoleApproach=null;
  return plan.staff;
}

function stationConsoleAssigned(staff){
  return staff.consolePress?.until>(stationGateTime??performance.now()) ||
    stationDestinations.some(item=>item.state==="staffed-cross" && item.windowStaff===staff) ||
    [...stationGates.values()].some(gate=>gate.consoleApproach?.staff===staff || gate.clerk===staff && gate.autoClosing!=null);
}

function stationCounterOfficer(id,canPrecheck=false){
  if(stationStaffPausedAt!=null)return null;
  const clerks=[...stationStaff.values()].filter(staff=>staff.stationRole==="counter" && staff.fixtureId===id &&
    !staff.job && !staff.crossing && !stationDestinations.some(item=>item.state==="service" && item.windowStaff===staff) &&
    (!stationConsoleAssigned(staff) || canPrecheck && !(staff.consolePress?.until>stationTime)));
  const ready=clerks.find(stationCounterAtPost);
  if(ready)return ready;
  const returning=clerks.find(staff=>staff.returning)??clerks.find(staff=>!stationConsoleAssigned(staff));
  if(returning && !returning.returning){
    returning.returning=true;
    returning.returnSince=stationTime;
  }
  return null;
}

function stationCounterAtPost(staff){
  const post=staff.homeObstruction?.point??staff.home;
  return Math.hypot(staff.x-post.x,staff.z-post.z)<=.16*stationMeters;
}

function staffedWaitPoint(edge,p,side){
  return {x:edge.x+side*((stationGateLeaf.length+.13)*stationMeters+stationGateContactRadius(p)),z:edge.z};
}

function operateStationGate(id,target,source="operator",staff=null){
  if(source==="station-staff" && stationStaffPausedAt!=null)return false;
  const passage=stationPassages().find(passage=>passage.id===id && stationHasSwingGate(passage));
  if(!passage || passage.counter.gate==="held")return false;
  const gate=stationGateState(id);
  gate.target=target;
  gate.consoleApproach=null;
  const button=target*stationConsoleRight(passage);
  gate.pressed={button,at:stationGateTime??performance.now()};
  if(source==="operator"){
    gate.automatic=null;
    gate.autoClosing=null;
    gate.emptyFor=0;
    gate.manual=true;
  }
  if(staff){
    staff.returning=false;
    staff.consolePress={point:stationConsolePoint(passage.counter,button),until:(stationGateTime??performance.now())+650};
  }
  logEvent("係員操作ゲート",target?"開扉指令":"閉扉指令",
    {counter:id,side:target>0?"tx":target<0?"rx":null,source});
  schedule();
  return true;
}

function advanceStationGate(elapsed){
  const active=new Set();
  for(const passage of stationPassages()){
    if(!stationHasSwingGate(passage))continue;
    const {id,edge}=passage;
    active.add(id);
    const gate=stationGateState(id);
    if(passage.counter.gate==="held"){
      Object.assign(gate,{angle:1,target:1,opening:1,manual:true,autoClosing:null});
      gate.automatic=stationDestinations.find(item=>!item.done && item.counterId===id && item.state==="staffed-cross")??null;
      continue;
    }
    const allowed=stationDestinations.find(item=>!item.done && item.counterId===id && item.state==="staffed-cross");
    const checking=stationDestinations.some(item=>!item.done && item.counterId===id && item.state==="service");
    if(gate.consoleApproach?.visitor && gate.consoleApproach.visitor!==allowed &&
      gate.consoleApproach.visitor!==gate.staffTraversal)gate.consoleApproach=null;
    const direction=allowed?.p.side==="tx"?-1:1;
    if(allowed && Math.abs(gate.angle)>=.90 && gate.automatic!==allowed){
      gate.automatic=allowed;
      if(!allowed.invited && allowed.windowStaff){
        allowed.invited=true;
        sayStationDialogue(allowed.windowStaff,allowed.p,"staffedOpen",stationTime??performance.now());
      }
    }
    if(!gate.staffTraversal && allowed && Math.abs(gate.angle)<.90 && allowed!==gate.automatic){
      const waiting=staffedWaitPoint(edge,allowed.p,-direction);
      const clearToOpen=allowed.enteredStaffedGate || (allowed.p.x-edge.x)*-direction>=
        Math.abs(waiting.x-edge.x)-.16*stationMeters && Math.abs(allowed.p.z-waiting.z)<.20*stationMeters;
      const operator=clearToOpen?stationConsoleOperator(passage,gate,direction,allowed,allowed.windowStaff,elapsed):null;
      if(operator){
        gate.automatic=allowed;
        gate.autoClosing=null;
        gate.emptyFor=0;
        gate.manual=false;
        gate.clerk=operator;
        operateStationGate(id,direction,"station-staff",gate.clerk);
        if(!allowed.invited){
          allowed.invited=true;
          sayStationDialogue(gate.clerk,allowed.p,"staffedOpen",stationTime??performance.now());
        }
      }
    }
    const nearLeaf=(p,x,z)=>{
      const beyondHinge=(x-edge.x)*(gate.autoClosing || gate.target)>0;
      const margin=beyondHinge?.62*stationMeters:.055*stationMeters+stationGateContactRadius(p);
      return Math.abs(x-edge.x)<stationGateLeaf.length*stationMeters+margin && Math.abs(z-edge.z)<edge.gap/2+.10*stationMeters;
    };
    const player=stationPlayer??passenger;
    const playerPosition=player?stationPassengerScenePoint(player):null;
    const nearby=[...stationDestinations.filter(({done})=>!done).map(({p})=>({p,x:p.x,z:p.z})),
      ...(playerPosition?[{p:player,...playerPosition}]:[]),
      ...[...stationStaff.values()].map(p=>({p,x:p.x,z:p.z}))].filter(({p,x,z})=>nearLeaf(p,x,z));
    const occupied=nearby.length>0;
    if(!gate.manual){
      if(occupied && gate.autoClosing && gate.angle!==0){
        operateStationGate(id,gate.autoClosing,"station-staff",gate.clerk);
        gate.autoClosing=null;
      }
      if(allowed || occupied || checking || gate.staffTraversal){
        gate.emptyFor=0;
        if(gate.consoleApproach?.target===0)gate.consoleApproach=null;
      }
      else if(gate.automatic){
        gate.emptyFor=(gate.emptyFor??0)+elapsed;
        const operator=gate.emptyFor>=.48 && gate.target?stationConsoleOperator(passage,gate,0,null,gate.clerk,elapsed):null;
        if(operator){
          gate.autoClosing=gate.target;
          gate.clerk=operator;
          operateStationGate(id,0,"station-staff",operator);
        }
      }
      if(gate.target===0 && gate.angle===0 && gate.autoClosing){
        gate.automatic=null;
        gate.autoClosing=null;
        if(gate.clerk){gate.clerk.returning=true;gate.clerk.returnSince=stationTime;}
        gate.clerk=null;
      }
    }
    const advance=clamp(gate.target-gate.angle,-elapsed*.78,elapsed*.78);
    const clear=(hand,next)=>nearby.every(({p,x,z})=>{
      const current=stationGateLeafDistance(x,z,edge,hand,gate);
      const future=stationGateLeafDistance(x,z,edge,hand,next);
      return future>=stationGateContactRadius(p)-geometryTolerance || future>=current-geometryTolerance;
    });
    const motor={...gate,angle:gate.angle+advance};
    if([-1,1].every(hand=>clear(hand,motor)))gate.angle=motor.angle;
    gate.opening=Math.abs(gate.angle);
    for(const hand of [-1,1]){
      if(stationGateTime===gate.lastPush[hand])continue;
      const settling={...gate,flex:{...gate.flex,[hand]:gate.flex[hand]*Math.exp(-elapsed*6.5)}};
      if(clear(hand,settling))gate.flex[hand]=settling.flex[hand];
    }
    if(Math.abs(gate.angle-gate.target)>.001 || Object.values(gate.flex).some(flex=>Math.abs(flex)>.001) ||
      allowed && allowed!==gate.automatic || gate.automatic && !allowed && !checking && gate.target)schedule();
  }
  for(const [id,gate] of stationGates){
    if(active.has(id))continue;
    Object.assign(gate,newStationGate(),{automatic:null,autoClosing:null,emptyFor:0});
    if(id!=="counter")stationGates.delete(id);
  }
}

function stepStationGateClock(now){
  const elapsed=stationGateTime===null?0:clamp((now-stationGateTime)/1000,0,.05);
  stationGateTime=now;
  advanceStationGate(elapsed);
  advanceStationRoomDoors(now,elapsed);
  for(const [id,door] of stationFenceStates){
    if(!stationFixtures[id]){
      releaseStationFenceMotion(door);
      stationFenceStates.delete(id);
      continue;
    }
    if(door.motion)stepStationFenceMotion(id,door,now,elapsed);
    else if(door.remote){
      const step=Math.min(elapsed*1.72,.20/stationFixtures[id].length),delta=door.target-door.angle;
      const next=door.angle+clamp(delta,-step,step);
      if(delta && !stationFenceSweepClear(id,stationFixtures[id],next)){
        // A pedestrian in the swing path suspends the drive, not the command.
        schedule();
        continue;
      }
      if(Math.abs(delta)<=step){
        door.angle=door.target;
        door.remote=false;
        door.authorized=!!door.angle;
      }else{
        door.angle=next;
        schedule();
      }
    }
  }
}

function stationCounterContact(side,id,counter,passages){
  if(!stationClerkCount(counter))return null;
  const direction=side==="tx"?1:-1, edge=stationCounterEdge(counter);
  const point={counter,id};
  if(edge){
    const staffed=passages.some(passage=>passage.id===id);
    if(staffed || !counter.staffed && stationHasStaffedWidth(edge))
      return {...point,x:edge.x+direction*(staffed?.86:.32)*stationMeters,z:edge.z,staffed,atGate:true,gateX:edge.x,edge};
    if(!stationHasStaffedWidth(edge)){
      // With the window against the row, stop short of the end cabinet.
      return {...point,x:gateX(edge.cabinet)+direction*(.55+.28*stationMeters),z:edge.cabinet.offset,atGate:false};
    }
  }
  if(counter.side!==side)return null;
  const [x,,z]=stationFixturePoint(counter,[.64*stationMeters,0,0]);
  return {...point,x:direction*Math.max(.54+.26*stationMeters,x*direction),z,atGate:false};
}

function stationAssistanceTarget(side,{p,preferred,staffedOnly=false}={}){
  const passages=stationPassages();
  const choices=stationCounters(stationFixtures).map(([id,counter])=>stationCounterContact(side,id,counter,passages))
    .filter(contact=>contact && (!staffedOnly || contact.staffed && (!p?.seated ||
      contact.edge.gap-(stationHasSwingGate(contact)?2*stationGateHousingDimensions.depth*stationMeters:0) >= .80*stationMeters)));
  if(preferred){
    const assigned=choices.find(contact=>contact.id===preferred);
    if(assigned)return assigned;
  }
  if(choices.length<2)return choices[0]??null;
  const cost=contact=>{
    const load=stationDestinations.filter(item=>item.p!==p && item.counterId===contact.id &&
      ["walk","queue","service","staffed-cross"].includes(item.state)).length;
    return load*.75*stationMeters+(p?Math.hypot(contact.x-p.x,contact.z-p.z):0);
  };
  return choices.reduce((best,contact)=>cost(contact)<cost(best)?contact:best);
}

const stationWalkingRadius=p=>(p.seated || p.baggage==="stroller"?.37:.185)*stationMeters;
const stationObstacle=(radius,[c,s,x,z],[left,right,low,high])=>
  ({x,z,c,s,left:left-radius,right:right+radius,low:low-radius,high:high+radius});
const stationHingeZ=(edge,side)=>edge.z+side*(edge.gap/2-stationGateHousingDimensions.depth*stationMeters);
const stationGateHousingZ=(hand,inner,outer)=>hand<0?[-outer,-inner]:[inner,outer];

function stationSegmentPose(a,b){
  const x=b.x-a.x,z=b.z-a.z,length=Math.hypot(x,z);
  return [[length?z/length:1,length?x/length:0,(a.x+b.x)/2,(a.z+b.z)/2],length];
}

function stationRowCenterX(cabinets=physicalCabinets){
  return (gateX(cabinets[0])+gateX(cabinets.at(-1)))/2;
}
function stationFenceEnds(fixture){
  const half=fixture.length*stationMeters/2;
  return [-half,half].map(lateral=>{
    const [x,,z]=stationFixturePoint(fixture,[0,0,lateral]);
    return {x,z};
  }).sort((a,b)=>a.z-b.z);
}

// At overlapping fences, the space between the outer and inner rails is a
// separate zone. Cabinet lines and isolated fence ends connect in the gaps.
function stationBoundarySections(cabinets=physicalCabinets,fixtures=stationFixtures,extent=null){
  const fenceLines=Object.entries(fixtures).filter(([id])=>isStationFence(stationFixtureKind(id)))
    .map(([,fixture])=>stationFenceEnds(fixture)).filter(([a,b])=>b.z-a.z>geometryTolerance);
  const anchors=cabinets.flatMap((cabinet,index)=>[
    ...(!index || gateX(cabinet)!==gateX(cabinets[index-1]) || cabinet.setFrame!==cabinets[index-1].setFrame?
      [gateLocalPoint(cabinet,0,-cabinetWidth/2)]:[]),
    ...(index===cabinets.length-1 || gateX(cabinet)!==gateX(cabinets[index+1]) || cabinet.setFrame!==cabinets[index+1].setFrame?
      [gateLocalPoint(cabinet,0,cabinetWidth/2)]:[]),
  ]).filter(point=>!fenceLines.some(([a,b])=>point.z>=a.z && point.z<=b.z));
  anchors.push(...fenceLines.flat());
  anchors.sort((a,b)=>a.z-b.z || a.x-b.x);
  const baseline=[];
  for(let index=0;index<anchors.length;){
    const z=anchors[index].z;
    let low=anchors[index].x,high=low;
    while(++index<anchors.length && Math.abs(anchors[index].z-z)<geometryTolerance){
      low=Math.min(low,anchors[index].x);
      high=Math.max(high,anchors[index].x);
    }
    baseline.push({z,x:(low+high)/2});
  }
  const [low,high]=extent??[baseline[0]?.z??-1,baseline.at(-1)?.z??1];
  const cuts=new Set([low,high,...baseline.map(point=>point.z).filter(z=>low<z && z<high)]);
  const at=(line,z)=>line[0].x+(line[1].x-line[0].x)*(z-line[0].z)/(line[1].z-line[0].z);
  for(const [index,a] of fenceLines.entries())for(const b of fenceLines.slice(index+1)){
    const start=Math.max(a[0].z,b[0].z,low),end=Math.min(a[1].z,b[1].z,high);
    if(end<=start)continue;
    const left=at(a,start)-at(b,start),right=at(a,end)-at(b,end);
    if(left*right<0)cuts.add(start+(end-start)*left/(left-right));
  }
  const sorted=[...cuts].sort((a,b)=>a-b),sections=[];
  for(let index=1;index<sorted.length;index++){
    const from=sorted[index-1],to=sorted[index];
    if(to-from<=geometryTolerance)continue;
    const mid=(from+to)/2;
    const active=fenceLines.filter(([a,b])=>a.z<=mid && b.z>=mid);
    const edge=z=>{
      const values=active.length?active.map(line=>at(line,z)):[stationInterpolateBoundary(z,baseline)];
      return {z,inside:Math.min(...values),outside:Math.max(...values)};
    };
    sections.push({from:edge(from),to:edge(to),fenced:active.length>0});
  }
  return sections;
}
function stationInterpolateBoundary(z,points){
  const at=points.findIndex(point=>point.z>=z);
  if(at<=0)return (at===0?points[0]:points.at(-1))?.x??0;
  const a=points[at-1],b=points[at];
  return b.z>a.z?a.x+(b.x-a.x)*(z-a.z)/(b.z-a.z):a.x;
}
function stationBoundaryEdges(sections,key){
  return sections.flatMap(({from,to})=>[{x:from[key],z:from.z},{x:to[key],z:to.z}]);
}
function stationLiveBoundary(){
  if(!stationNavigationCache.has("boundary")){
    stationNavigationCache.set("boundary",stationBoundarySections());
  }
  return stationNavigationCache.get("boundary");
}
function stationBoundaryAt(z){
  const sections=stationLiveBoundary();
  const section=sections.find(item=>item.to.z>=z)??sections.at(-1);
  if(!section)return {inside:0,outside:0};
  const {from,to}=section,weight=clamp((z-from.z)/(to.z-from.z),0,1);
  return {inside:from.inside+(to.inside-from.inside)*weight,
    outside:from.outside+(to.outside-from.outside)*weight};
}
