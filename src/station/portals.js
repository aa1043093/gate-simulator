// Keep a full car's next passengers at the other floor until it departs.
// Usable floor of the 1.82 m x 1.60 m car. A wheelchair or stroller
// needs a clear row, a large case needs the neighbouring space too.
const stationLiftCapacity=9;
const stationLiftSpaces=p=>p.seated || p.baggage==="stroller"?3:p.largeCase?2:1;
function stationLiftSlot(car,spaces){
  const taken=car?.occupied??0;
  return taken%3+spaces<=3?taken:taken+3-taken%3;
}
const stationLiftFits=(car,spaces)=>stationLiftSlot(car,spaces)+spaces<=stationLiftCapacity;

function stationLiftArrivalFits(id,now,spaces=1,companions=0){
  const trips=stationPortalTrips.get(id);
  const boarding=trips?.find(t=>t.arriving && now<t.moveAt);
  return !boarding || (boarding===trips.at(-1) && stationLiftSlot(boarding,spaces)+spaces+companions<=stationLiftCapacity && now<=boarding.moveAt-700);
}

function stationLiftReservation(portal,arriving,now,spaces){
  let trips=stationPortalTrips.get(portal.id);
  if(!trips){trips=[];stationPortalTrips.set(portal.id,trips);}
  while(trips.length && now>trips[0].endsAt)trips.shift();
  const previous=trips.at(-1);
  if(previous?.arriving===arriving && stationLiftFits(previous,spaces) && now<=previous.moveAt-700){
    // A late boarder still needs a full walk through the doorway.
    const start=Math.max(previous.boardAt+previous.hold+previous.riders*720,now);
    previous.moveAt=Math.max(previous.moveAt,start+2300);
    previous.closeLimit=null;
    previous.exitAt=previous.moveAt+3700;
    previous.endsAt=previous.exitAt+1800+previous.riders*720;
    previous.occupied=stationLiftSlot(previous,spaces)+spaces;
    previous.riders++;
    return previous;
  }
  const reposition=previous && previous.arriving===arriving?3300:0;
  const boardAt=Math.max(now+1100,(previous?.endsAt??now)+reposition);
  const moveAt=boardAt+2400,exitAt=moveAt+3700;
  const trip={arriving,boardAt,moveAt,exitAt,endsAt:exitAt+1800,riders:1,occupied:spaces,hold:0};
  trips.push(trip);
  return trip;
}

// Back pressure at the landing holds the doors and shifts subsequent rides.
// A shared car's clock must only be delayed once per simulation step.
function holdStationLift(trip,now,elapsed){
  const {lift,portal}=trip;
  if(lift.heldAt===now)return;
  lift.heldAt=now;
  const delay=elapsed*1000;
  lift.hold+=delay;
  if(!lift.arriving){lift.moveAt+=delay;lift.exitAt+=delay;}
  lift.endsAt+=delay;
  const trips=stationPortalTrips.get(portal.id);
  for(let i=trips.indexOf(lift)+1;i<trips.length;i++){
    const next=trips[i];
    next.boardAt+=delay;next.moveAt+=delay;next.exitAt+=delay;next.endsAt+=delay;
  }
}

function placeStationPortalTraveler(item,now,elapsed){
  const {p,portalTrip:trip}=item,{portal,arriving,lift}=trip;
  const {fixture,kind,lateral}=portal;
  const near=portal.near;
  const depth=stationPortalSize(kind,fixture.level)[0];
  const rise=stationElevationKind(kind)?(fixture.level==="below"?-1:1)*stationPortalRise:0;
  let along,y,done,moving=true,across=lateral;
  if(lift){
    const {boardAt,moveAt,exitAt,hold}=lift;
    const seat=trip.seat;
    // Board the back row first. At the destination the front row
    // leaves first. Centre each rider in their allocated floor area.
    const row=Math.floor(trip.slot/3);
    const cabin=-.34-(arriving?row:2-row)*.48;
    const side=(trip.slot%3+(trip.spaces-1)/2-1)*.51;
    const remote=-depth-.35-Math.floor(trip.slot/3)*.68;
    const boardStart=Math.max(trip.at-trip.holdAtStart,boardAt+seat*720);
    const queue=clamp((now-boardStart-(arriving?0:hold))/1850,0,1);
    const ride=smoothWalletStep(clamp((now-moveAt)/(exitAt-moveAt),0,1));
    const leave=clamp((now-exitAt-330-seat*720-(arriving?hold:0))/1080,0,1);
    along=arriving?remote+(cabin-remote)*queue+(near-cabin)*leave:
      trip.fromAlong+(cabin-trip.fromAlong)*queue+(remote-cabin)*leave;
    y=rise*(arriving?1-ride:ride);
    // Funnel through the door before spreading out in the wider cabin.
    const threshold=arriving?-.14:.14;
    const outside=arriving?lateral:trip.fromAcross;
    across=along>0?threshold+(outside-threshold)*clamp(along/(arriving?near:trip.fromAlong),0,1):
      threshold+(side-threshold)*clamp(along/cabin,0,1);
    moving=queue>0 && queue<1 || leave>0 && leave<1;
    done=leave===1;
  }else{
    const escalator=trip.escalator,stairs=trip.stairs;
    const duration=kind==="stairs"?Math.hypot(depth,rise)/clamp(p.speed/stationMeters*.72,.55,1.15):depth/1.15;
    let progress=clamp((now-trip.at)/(duration*1000),0,1);
    if(escalator){
      const leader=escalator.leader?.portalTrip?.escalator;
      const length=Math.hypot(depth+near,rise);
      const free=escalator.distance+Math.max(0,now-escalator.at)/1000*(escalator.walks?1.24:.57);
      const next=Math.max(escalator.distance,Math.min(free,leader?leader.distance-.57:length));
      moving=escalator.walks && next-escalator.distance>Math.max(0,now-escalator.at)*.00069;
      escalator.distance=next;
      escalator.at=now;
      progress=clamp(next/length,0,1);
      across=escalator.lateral;
    }else if(stairs){
      const leader=stairs.leader?.portalTrip?.stairs;
      const length=Math.hypot(depth+near,rise);
      const unblocked=stairs.distance+Math.max(0,now-stairs.at)/1000*length/duration;
      let limit=leader?leader.distance-.54:length;
      // A landing is shared by the stair flight and the hall. Feed a
      // blocked landing back into the following distances up the flight.
      if(arriving && !leader && length-unblocked<.85){
        const [c,s]=stationFixturePose(fixture);
        for(const other of stationDestinations){
          if(other===item || other.done || other.portalTrip)continue;
          const dx=(other.p.x-portal.x)/stationMeters,dz=(other.p.z-portal.z)/stationMeters;
          const ahead=dx*c-dz*s,side=dx*s+dz*c;
          if(ahead<-.65 || ahead>.6 || Math.abs(side)>.52)continue;
          const gap=stationBodyClearance(p,other.p)/stationMeters;
          if(Math.abs(side)<gap)limit=Math.min(limit,length+(ahead-Math.sqrt(gap*gap-side*side))*length/(depth+near));
        }
      }
      stairs.distance=Math.max(stairs.distance,Math.min(unblocked,length,limit));
      stairs.at=now;
      progress=stairs.distance/length;
      if(portal.entryLateral!=null)across+=(portal.entryLateral-lateral)*Math.max(0,1-stairs.distance/.9);
    }
    const fromFar=arriving?1-progress:progress;
    along=near-(depth+near)*fromFar;
    y=rise*clamp(-along/depth,0,1);
    done=progress===1;
  }
  const [x,height,z]=stationFixturePoint(fixture,[along*stationMeters,y*stationMeters,across*stationMeters]);
  if(lift){
    const landing=y===0 && along>-.30;
    if(elapsed && moving && (landing || p.liftPosition==="landing")){
      const people=stationPeopleInBounds(p,p.x,p.z,x,z,.65*stationMeters);
      if(stationFirstBodyContact(p,p.x,p.z,x,z,people)){
        holdStationLift(trip,now,elapsed);
        advancePassengerGait(p,0,elapsed);
        return;
      }
    }
    const previous=p.liftPosition;
    p.liftPosition=landing?"landing":"car";
    if(stationPeopleGrid){
      if(previous && previous!==p.liftPosition)refreshStationPeople();
      if(landing)indexStationMovement(p,x,z);
    }
    if(done)delete p.liftPosition;
  }
  const distance=moving?Math.hypot(x-p.x,z-p.z):0;
  Object.assign(p,{x,z,sceneLift:height,facing:(fixture.yaw+(arriving?-90:90))*Math.PI/180});
  p.baggageFacing=p.facing;
  if(p.baggage==="suitcase")p.caseOffset=(p.caseOffset??0)*Math.exp(-elapsed*11);
  advancePassengerGait(p,elapsed?distance:0,elapsed);
  if(done){
    item.portalTrip=null;
    p.sceneLift=0;
    p.hallMotion=null;
    p.moveSpeed=arriving?p.speed*.72:0;
    if(arriving && !p.stationRole && !item.party){
      const obstacles=stationNavigationObstacles(p);
      const choices=[];
      for(const [ahead,side] of [[1.34,0],[1.03,.52],[1.03,-.52],[.85,0]]){
        const [x,,z]=stationFixturePoint(fixture,[ahead*stationMeters,0,(lateral+side)*stationMeters]);
        if(stationZoneAt(x,z)===fixture.side && stationClearSegment(p.x,p.z,x,z,obstacles))choices.push({x,z});
      }
      if(choices.length)item.clearPortal={choices,from:{x:p.x,z:p.z},fixture};
    }else if(!arriving)item.done=true;
    if(stationPeopleGrid)stationPeopleGrid.dirty=true;
  }
}

function startStationPortalTrip(item,portal,arriving,now){
  const spaces=portal.kind==="elevator"?stationLiftSpaces(item.p):0;
  const lift=spaces?stationLiftReservation(portal,arriving,now,spaces):null;
  // A returning officer may hold the outbound portal, and families may
  // have a side offset. Everyone alights through the same clear doorway.
  if(lift && arriving)portal=stationPortalPoints(item.p,portal.fixture.side,true)
    .find(point=>point.id===portal.id)??portal;
  item.portalTrip={portal,arriving,lift,at:now,seat:(lift?.riders??1)-1};
  if(lift)Object.assign(item.portalTrip,{holdAtStart:lift.hold,slot:lift.occupied-spaces,spaces});
  if(lift && !arriving){
    // Do not snap a passenger from their real waiting position to a shared point.
    const [c,s]=stationFixturePose(portal.fixture);
    const dx=item.p.x-portal.fixture.x,dz=item.p.z-portal.fixture.z;
    item.portalTrip.fromAlong=(c*dx-s*dz)/stationMeters;
    item.portalTrip.fromAcross=(s*dx+c*dz)/stationMeters;
  }
  if(portal.kind==="escalator"){
    const ride=stationEscalatorRide(item.p,portal.fixture,arriving);
    if(item.p.stationRole && !item.returning)ride.walks=true;
    const leader=stationEscalatorAhead(item,portal,arriving,ride.left);
    item.portalTrip.escalator={...ride,leader,at:now,distance:0};
  }else if(portal.kind==="stairs"){
    const leader=stationStairAhead(item,portal,arriving);
    const distance=arriving && leader?Math.min(0,leader.portalTrip.stairs.distance-.54):0;
    item.portalTrip.stairs={leader,at:now,distance};
  }
  placeStationPortalTraveler(item,now,0);
  return item;
}

function routeStationArrivals(now,elapsed){
  releaseStationWaves(now);
  for(const side of laneSides){
    if(stationAccepting){
      stationArrival[side]+=stationProfile.rates[side]*elapsed/60;
      const arrivals=Math.floor(stationArrival[side]);
      stationArrival[side]-=arrivals;
      for(let i=0;i<arrivals && stationBacklog[side].length<64;i++){
        stationBacklog[side].push(stationNextArrival(side,stationProfile));
      }
    }
    const available=[...stationTraffic.values()].filter(station=>stationLaneDirection(station.lane,side) &&
      !stationLaneReserved(station.lane) && station.lane.pendingMode==null);

    for(const station of stationTraffic.values()){
      const queue=station.queues[side];
      for(let index=0;index<queue.length;){
        const waiting=queue[index];
        const usable=!stationLaneReserved(station.lane) && stationLaneSupports(station.lane,waiting) && station.lane.pendingMode==null;
        const decision=usable?stationGateDecision(station,waiting,now,{settled:true}):null;
        const other=decision?.station??(!usable?stationAlternateRoute(station,waiting,stationPassengerScenePoint(waiting).z,now)?.station:null);
        const unsupported=!usable && !station.lane.reset && station.lane.pendingMode==null &&
          ![...stationTraffic.values()].some(item=>stationLaneSupports(item.lane,waiting));
        if(other || unsupported){
          queue.splice(index,1);
          if(other)transferStationActor(station,other,waiting,now,"空いている改札へ移動");
          else{
            leaveStationLane(station,waiting);
            stationDestinations.push({p:waiting,state:"walk"});
          }
        }else index++;
      }
    }
    const pending=stationBacklog[side];
    const direction=side==="tx"?1:-1;
    let visible=stationDestinations.filter(({p,done})=>!done && p.x*direction>.54).length;
    if(!pending.length)continue;
    const waveActive=side==="rx" && pending.some(p=>p.waveArrival);
    const room=new Map(),approaching=new Map(),stairs=new Set(),blockedStarts=new Set();
    for(const {lane,queues} of available){
      const run=stationFloorDepth()-direction*gateX(lane)-1.04;
      room.set(lane.id,Math.max(3,1+Math.floor(run/(.54*stationMeters)))-queues[side].length);
    }
    // A person still on the stairs is future demand, but doesn't yet
    // occupy standing room on the concourse.
    const countApproach=item=>{
      if(item.p.side!==side || !room.has(item.target))return;
      if(!item.portalTrip)room.set(item.target,room.get(item.target)-1);
      approaching.set(item.target,(approaching.get(item.target)??0)+1);
    };
    for(const item of stationDestinations){
      if(item.done)continue;
      countApproach(item);
      if(!item.portalTrip && item.p.hallExit?.kind==="stairs")stairs.add(item.p.hallExit.id);
    }
    for(let index=0;index<pending.length;){
      const p=pending[index];
      if(!p.waveArrival && visible>=6+available.length*4){
        if(!waveActive)break;
        index++;continue;
      }
      const portals=stationSameFloorRoutes(stationPortalPoints(p,side,true),point=>Math.abs(point.z-p.originZ));
      const exitsToFloor=portals.some(portal=>portal.kind==="elevator") && portals.some(portal=>portal.kind!=="elevator");
      const arrivalCost=portal=>{
        const walk=Math.abs(portal.z-p.originZ)/Math.max(.2,p.speed);
        return stationPortalEffort(p,portal,walk,true,now);
      };
      const entry=portals.filter(portal=>{
        const {id,x,z,kind}=portal;
        // A stair trip starts at the other floor. The usable spacing is
        // set by its last walker and opposing trips, not by a second timer.
        if(kind==="stairs"){
          // No walker can advance during this arrival pass.
          if(blockedStarts.has(portal) || portal.lateral>0 && stairs.has(id))return false;
          if(stationStairClear(portal,true))return true;
          blockedStarts.add(portal);
          return false;
        }
        if(kind==="elevator" && !stationLiftArrivalFits(id,now,stationLiftSpaces(p),p.purpose==="family" || p.seated?1:0))return false;
        return !stationDestinations.some(({p:other,done,portalTrip})=>!done && (portalTrip?
          portalTrip.arriving && portalTrip.portal.id===id &&
            now-portalTrip.at<(kind==="elevator"?550:900):
          Math.hypot(other.x-x,other.z-z)<stationBodyClearance(p,other)+.14*stationMeters));
      }).sort((a,b)=>exitsToFloor?arrivalCost(a)-arrivalCost(b):Math.abs(a.z-p.originZ)-Math.abs(b.z-p.originZ));
      // A brief gap between stair users is not a reason to queue for a
      // slower lift. Account for how long this traveller has already waited.
      if(exitsToFloor && entry[0]?.kind==="elevator"){
        p.portalWaitSince??=now;
        const liftCost=arrivalCost(entry[0]);
        const waited=(now-p.portalWaitSince)/1000;
        if(portals.some(q=>q.kind!=="elevator" && arrivalCost(q)+.55+waited<liftCost)){index++;continue;}
      }
      if(portals.length && !entry.length){index++;continue;}
      const origin=entry[0]??{x:direction*(stationFloorDepth()-.24),z:p.originZ};
      const spawnX=origin.x;
      const compatible=available.filter(station=>stationLaneSupports(station.lane,p));
      const wide=(p.seated || p.baggage==="stroller") && compatible.filter(({lane})=>laneWidthKind(lane)==="wide");
      const preferred=wide?.length?wide:compatible;
      const choices=preferred.filter(station=>p.waveArrival?
        origin.kind==="stairs" || room.get(station.lane.id)>0:
        station.queues[side].length+(approaching.get(station.lane.id)??0)<3);
      const station=chooseStationApproach(choices,p,origin,now,approaching);
      const staffed=stationAssistanceTarget(side,{p,staffedOnly:true});
      const staffedLoad=staffed?stationDestinations.filter(item=>!item.done && item.counterId===staffed.id &&
        ["walk","queue","service","staffed-cross"].includes(item.state)).length:0;
      const staffedCost=staffed?2.7+staffedLoad*3+Math.abs(staffed.z-origin.z)/Math.max(.25,p.speed):Infinity;
      const useStaffed=staffed && !p.forcedPass && !p.fareMisuse && !wide?.length &&
        (!station && staffedLoad<3 || station && staffedCost<stationRouteCost(station,p,origin.z,now,origin));
      if(!station && !useStaffed && (compatible.length || [...stationTraffic.values()].some(item=>item.lane.reset || item.lane.pendingMode!=null))){
        index++;
        continue;
      }
      const obstacles=stationEquipmentObstacles(p);
      const border=stationWorldLateralBounds();
      const spawnZ=entry.length?origin.z:[0,.16,-.16,.32,-.32].map(offset=>p.originZ+offset).find(z=>
        z>=border[0]+.07 && z<=border[1]-.07 &&
        stationClearSegment(spawnX,z,spawnX,z,obstacles) &&
        !stationDestinations.some(({p:other,done})=>!done &&
          Math.hypot(other.x-spawnX,other.z-z)<stationBodyClearance(p,other)+.035));
      if(spawnZ==null){
        index++;
        continue;
      }
      p.x=spawnX;
      p.z=spawnZ;
      if(entry.length)p.originZ=spawnZ;
      const added=(item,lateral=0)=>{
        if(entry.length)startStationPortalTrip(item,{...origin,lateral:origin.lateral+lateral},true,now);
        stationDestinations.push(item);
        countApproach(item);
        if(item.p.waveArrival)item.p.waveArrival.entered++;
      };
      const bringChild=(destination)=>{
        const child=makeStationChild(p);
        child.x=spawnX+direction*.085;
        child.z=spawnZ+(spawnZ<stationCenter()?.12:-.12);
        child.queueOffset=p.queueOffset+.055;
        const lateral=origin.kind==="stairs" ? 0 : .39;
        added({...destination,p:child},lateral);
        visible++;
      };
      if(useStaffed){
        const destination=staffedStationDestination(p,staffed);
        added(destination);
        if(p.purpose==="family")bringChild({state:"walk",counterId:staffed.id,staffedHelp:true,staffedPass:destination.staffedPass});
        visible++;
        logEvent("駅運用","有人改札へ向かう",{traveler:p.number,side,window:staffed.id});
      }else if(station){
        if(stationStaff.size && stationStaffPausedAt==null && p.asksDirections && !p.seated && !p.forcedPass && p.purpose!=="family"){
          noteStationIncident(p,"question",station.lane,side,now);
          added({p,state:"walk",resumeArrival:station.lane.id});
          visible++;
          pending.splice(index,1);
          continue;
        }
        added({p,target:station.lane.id,state:"arrival"});
        visible++;
        if(p.seated && p.number%4!==0){
          const companion=makeStationCompanion(p);
          companion.x=p.x+direction*.035;
          companion.z=spawnZ+(spawnZ<stationCenter()?.16:-.16);
          added({p:companion,target:station.lane.id,state:"arrival"},.43);
          visible++;
        }else if(p.purpose==="family" || (!p.purpose && !p.seated && !p.forcedPass && p.kind==="adult" &&
          !p.shortTap && !p.stationCard?.invalid && stationQueueLoad(station,side)<3 && stationRandom()<stationProfile.children*.90)){
          bringChild({target:station.lane.id,state:"arrival"});
        }
      }else if((p.magnetic || p.seated) && (available.length || stationAssistanceTarget(side))){
        const passage=!p.forcedPass && !p.fareMisuse?staffed:null;
        const contact=passage??stationAssistanceTarget(side,{p});
        const staffedPass=!!passage;
        const destination=passage?staffedStationDestination(p,passage):{p,state:"walk",counterId:contact?.id};
        added(destination);
        if(p.purpose==="family")bringChild({state:"walk",counterId:contact?.id,staffedHelp:!!passage,staffedPass:destination.staffedPass});
        visible++;
        logEvent("駅運用",staffedPass?"対応する自動改札がなく、有人改札へ移動":
          p.seated?"車椅子で通れる通路がなく、改札列から離れる":"きっぷ対応の通路がなく、改札列から離れる",{traveler:p.number,side});
      }else{
        if(p.waveArrival)index++;
        else pending.splice(index,1);
        continue;
      }
      pending.splice(index,1);
    }
  }
}

function enqueueStationActor(station,p,arriving=false){
  if(stationPeopleGrid)stationPeopleGrid.dirty=true;
  const queue=station.queues[p.side];
  const direction=p.side==="tx"?1:-1;
  p.queuedAt=stationTime??performance.now();
  p.yieldReady=null;
  p.yielding=false;
  // Progress is relative to this queue's head. An earlier queue may
  // already have been abandoned several seconds and a walk ago.
  p.queueProgress=null;
  p.queueExit=false;
  p.queueFollow=null;
  p.hallFollow=null;
  p.passContact=null;
  p.queuedIn=station;
  if(!arriving){
    p.x=direction*(.99+queue.length*.19);
    p.z=p.queueOffset;
  }
  if(!arriving && p.hurry && queue.length>=2 && p.baggage!=="stroller"){
    queue.splice(queue.length-1,0,p);
    p.z=.13;
    p.merging=true;
    stationSceneEvent("列に割り込む旅客",station,p);
  }else queue.push(p);
  return p;
}

function transferStationActor(from,to,p,now,message){
  leaveStationLane(from,p);
  Object.assign(p,{phase:"approach",lastTransferAt:now,merging:false,
    cardAt:null,cardUpAt:null,cardHeld:false,readResult:null,stationMedia:null,fareAdvice:null,pushedFlap:null,flapContact:null});
  stationDestinations.push({p,target:to.lane.id,state:"transfer"});
  stationSceneEvent(message,to,p);
}

function stationSceneEvent(text,station,p){
  byId("station-scenario-status").textContent=text+"（"+laneNumber(station.lane)+"号機）";
  logEvent("駅運用",text,{lane:laneNumber(station.lane),traveler:p.number,side:p.side});
}

function changeStationLaneMode(lane,mode){
  lane.mode=mode;
  lane.pendingMode=null;
  updateLayoutLane(lane);
  updateLayoutLabels();
  if(lane===selectedLane()){
    laneMode=mode;
    pendingLaneMode=null;
    byId("lane-status").value=mode;
    updateLaneHelp();
  }
  logEvent("監視盤","通路設定を変更",{lane:laneNumber(lane),mode});
}
function requestStationLaneMode(lane,mode){
  const station=stationTraffic.get(lane.id);
  if(!station || !lane.valid || lane.reset)return;
  if((lane.stationGroupReserved || station.actors.length || station.passage.side || lane.fare.read || ticketTransportBusy(lane)) && mode!==lane.mode){
    lane.pendingMode=mode;
    if(lane===selectedLane()){
      pendingLaneMode=mode;
      updateLaneHelp();
    }
  }else changeStationLaneMode(lane,mode);
  refreshGateMonitor();
  schedule();
}

// A wheeled case follows the previous heading through a turn. Walking
// beside it in the hall leaves the heels clear. Draw it in behind the
// body before the cabinet starts, with enough room for its outer corner.
function advanceStationBaggage(p,moved,elapsed,lane){
  if(p.baggage!=="suitcase"){
    if(p.baggage)p.baggageFacing=p.facing;
    return;
  }
  const along=lane?Math.abs(p.x)-.5:Infinity;
  const free=smoothWalletStep(clamp(along/(.80*stationMeters),0,1));
  const lag=angleDifference(p.baggageFacing??p.facing,p.facing)*Math.exp(-moved/(.34*stationMeters)-elapsed*.75);
  p.baggageFacing=p.facing+clamp(lag,-.55,.55)*free;
  const side=p.caseHand;
  const relaxed=(p.largeCase?.108:.128)*stationMeters;
  const crowd=p.nearShoulder?.until>stationTime && p.nearShoulder.side===side;
  const wide=relaxed*(crowd?.12:1);
  let shift=wide*free;
  if(lane && free<1){
    const cross=-Math.sin(p.baggageFacing)*side;
    const back=Math.cos(p.baggageFacing);
    // In local lane coordinates, z is the transverse axis.
    const closest=lane.width/2-.014*stationMeters-Math.sign(cross)*(p.z+back*.29*stationMeters)-Math.abs(back)*.12*stationMeters;
    const space=closest/Math.max(.65,Math.abs(cross))-(p.largeCase?.32:.25)*stationMeters;
    const tuck=clamp(space,-.16*stationMeters,.02*stationMeters);
    shift+=tuck*(1-free);
    if(along<.08*stationMeters)shift=Math.min(shift,tuck);
  }
  const previous=(p.caseOffset??0)*side;
  const eased=shift+(previous-shift)*Math.exp(-elapsed*9);
  const offset=along<.08*stationMeters?Math.min(shift,eased):eased;
  p.caseOffset=side*(Math.abs(offset-shift)<.001*stationMeters?shift:offset);
}

// The person straightens after stopping, even while waiting in a queue.
function updateStationCaseReach(p,elapsed){
  const side=p.caseHand;
  const body=passengerDimensions(p);
  const [x,y,z]=upperBodyTransform(p).point([side*body.shoulder*.89,body.collar-.016*p.height,0]);
  const arm=body.upperArmLength+body.forearmLength+.39*.43*body.handLength;
  const lateral=(p.caseOffset??0)+side*.16*stationMeters-x,drop=y-p.caseGrip/cabinetLengthCm;
  const gap=lateral*lateral+drop*drop;
  const reachAt=fraction=>stationCaseHandleZ/cabinetLengthCm-z-Math.sqrt(Math.max(0,(arm*fraction)**2-gap));
  // The rolling case trails the wrist on a stride and coasts up to the
  // traveller when braking. Reserve a small bend at full extension.
  const stride=clamp((p.gaitStep??0)/(.24*p.height),0,1);
  const limit=reachAt(.995);
  const target=clamp(reachAt(.968),-.078*stationMeters*stride,0);
  const eased=target+((p.casePull??0)-target)*Math.exp(-elapsed*10);
  p.casePull=Math.max(limit,Math.abs(eased-target)<.001*stationMeters?target:eased);
}

function walkStationActor(p,x,z,elapsed,throughFlaps=false,pace=1,obstacles=null,worldOffset=throughFlaps?activeLane().offset:0,stopAtGoal=true,people,adjustingPost=false){
  const dx=x-p.x,dz=z-p.z,distance=Math.hypot(dx,dz);
  const lane=throughFlaps?activeLane():p.queuedIn?.lane,depth=gateX(lane);
  const toWorld=(x,z)=>gateStationPoint(lane,x+depth,z+worldOffset);
  const fromWorld=(x,z)=>{
    const point=gateStationPoint(lane,x,z,true);
    return {x:point.x-depth,z:point.z-worldOffset};
  };
  const {x:worldX,z:worldZ}=toWorld(p.x,p.z);
  if(distance<1e-6){
    p.lookTarget=0;
    p.steeringTurn=null;
    p.sideStep=false;
    if(stopAtGoal)p.moveSpeed=Math.max(0,(p.moveSpeed??0)-1.95*elapsed);
    p.hallMotion={x:0,z:0,at:stationTime};
    p.jogging=false;
    advancePassengerGait(p,0,elapsed);
    return true;
  }
  const inHall=!!obstacles && !throughFlaps;
  const [nextX,nextZ]=stationSteeringStep(p,dx,dz,distance,elapsed,pace,stopAtGoal,inHall,adjustingPost);
  const fraction=Math.min(1,p.moveSpeed*elapsed/distance);
  let walkX=nextX,walkZ=nextZ;
  if(throughFlaps && !canWalkAt(walkX,walkZ)){
    if(canWalkAt(walkX,p.z)){
      walkZ=p.z;
    }else{
      walkX=p.x;
      if(!canWalkAt(walkX,walkZ)){
        // Body avoidance can leave someone inside the cabinet's clearance.
        // Step inward even when forward speed has already fallen to zero.
        const overlapsClearance=Math.abs(p.z)<=lane.width/2 && !canWalkAt(p.x,p.z);
        walkZ=overlapsClearance?p.z-Math.sign(p.z)*Math.min(Math.abs(p.z),.22*elapsed):p.z;
      }
    }
  }
  if(obstacles && !stationClearSegment(p.x,p.z,walkX,walkZ,obstacles)){
    walkX=p.steeringTurn==null?p.x+dx*fraction:p.x;
    walkZ=p.steeringTurn==null?p.z+dz*fraction:p.z;
    if(!stationClearSegment(p.x,p.z,walkX,walkZ,obstacles)){walkX=p.x;walkZ=p.z;}
  }
  if(!p.stationRole || p.forcedPass || p.crossing?.forceStaffed){
    const next=toWorld(walkX,walkZ);
    ({x:walkX,z:walkZ}=fromWorld(...resistStationGate(p,worldX,worldZ,next.x,next.z,elapsed)));
  }
  const proposed=toWorld(walkX,walkZ);
  people??=stationPeopleInBounds(p,worldX,worldZ,proposed.x,proposed.z,1,false);
  const equipment=obstacles?null:stationEquipmentObstacles(p);
  const limit=obstacles && !p.stationRole?Math.max(stationDepth-.025,Math.abs(x),Math.abs(p.x)):Infinity;
  const open=(x,z)=>{
    const next=toWorld(x,z);
    return Math.abs(x)<=limit+.00001 && (!obstacles || stationClearSegment(p.x,p.z,x,z,obstacles)) &&
      (!equipment || stationClearSegment(worldX,worldZ,next.x,next.z,equipment)) &&
      !stationGateBlocks(worldX,worldZ,next.x,next.z,p);
  };
  if(!open(walkX,walkZ)){
    if(throughFlaps && open(walkX,p.z))walkZ=p.z;
    else if(throughFlaps && open(p.x,walkZ))walkX=p.x;
    else {walkX=p.x;walkZ=p.z;}
  }
  const next=toWorld(walkX,walkZ);
  let [bodyX,bodyZ]=stationResolveBodyContact(p,worldX,worldZ,next.x,next.z,people,elapsed,
    stationTime??performance.now(),(x,z)=>{const point=fromWorld(x,z);return open(point.x,point.z);},inHall && !adjustingPost);
  ({x:walkX,z:walkZ}=fromWorld(bodyX,bodyZ));
  if(throughFlaps){
    const allowed=flapStepFraction(p,walkX,walkZ,elapsed);
    if(allowed<1){
      walkX=p.x+(walkX-p.x)*allowed;
      walkZ=p.z+(walkZ-p.z)*allowed;
      ({x:bodyX,z:bodyZ}=toWorld(walkX,walkZ));
    }
  }
  const movedX=walkX-p.x,movedZ=walkZ-p.z,moved=Math.hypot(movedX,movedZ);
  if(elapsed && moved+geometryTolerance<Math.hypot(nextX-p.x,nextZ-p.z))p.moveSpeed=Math.min(p.moveSpeed,moved/elapsed);
  p.jogging=!!p.running && moved>elapsed*.57;
  if(moved>1e-6 && !p.sideStep){
    const heading=Math.atan2(p.x-walkX,p.z-walkZ);
    // When slipping past someone, retain the intended travel direction.
    // Feet can step laterally while the shoulders turn through the gap.
    const passing=p.passContact?.until>stationTime;
    const target=stationBackingUp(p)?Math.atan2(p.x-p.hallYield.other.x,p.z-p.hallYield.other.z):
      passing?Math.atan2(-dx,-dz):heading;
    const turn=angleDifference(target,p.facing)*(1-Math.exp(-elapsed*(passing?4:9)));
    const limit=elapsed*(p.stationRole?3.8:p.figure?.turnRate??5.8);
    p.facing+=clamp(turn,-limit,limit);
  }
  p.x=walkX;
  p.z=walkZ;
  indexStationMovement(p,bodyX,bodyZ);
  trackStationFenceMovement(p,worldX,worldZ,bodyX,bodyZ,stationTime??performance.now());
  p.hallMotion={x:elapsed?movedX/elapsed:0,z:elapsed?movedZ/elapsed:0,at:stationTime};
  if(p.baggage)advanceStationBaggage(p,moved,elapsed,lane);
  advancePassengerGait(p,moved,elapsed);
  return Math.hypot(x-walkX,z-walkZ)<1e-6;
}

