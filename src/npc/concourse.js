// A consultation can be handled on the concourse or at a window. In
// either case the traveller still has an intended onward destination.
function resumeStationApproach(item,now){
  const incident=item.p.stationIncident;
  if(incident?.kind==="question")incident.resolvedAt=now;
  Object.assign(item,{state:"arrival",target:item.resumeArrival,resumeArrival:null,
    counterId:null,queuedForStaffAt:null,windowStaff:null,queuePredecessor:null});
}

function stepStationConcourse(now,elapsed){
  const contacts=new Map(), next=new Map(), checking=new Map(), crossing=new Map(), queues=new Map();
  // Group by the actual lane being approached, not by every traveler
  // still in the hall. A companion stops reserving the leader's place
  // as soon as that leader joins the queue or leaves the approach.
  const destinations=new Map(),approaches=new Map(),outbound=new Map();
  for(const item of stationDestinations){
    if(item.done)continue;
    if(item.p.stationGesture?.presentation)item.p.stationGesture=null;
    destinations.set(item.p,item);
    if(item.boothExit){
      const {id}=item.boothExit;
      if(!outbound.has(id))outbound.set(id,[]);
      outbound.get(id).push(item);
    }
    if(item.portalTrip || item.state!=="arrival" && item.state!=="transfer")continue;
    if(!approaches.has(item.target))approaches.set(item.target,[]);
    approaches.get(item.target).push(item);
  }
  const approachLeader=p=>{
    const leader=p.familyParent??p.assists;
    if(!leader || leader.queuedIn || leader.passed || leader.clearedGate)return p;
    const entry=destinations.get(leader);
    return entry && !entry.done && (entry.state==="arrival" || entry.state==="transfer")?leader:p;
  };
  const queueOrder=(a,b)=>Number(!!b.approachingWindow)-Number(!!a.approachingWindow) ||
    Number(b.state==="queue")-Number(a.state==="queue") ||
    a.queuedForStaffAt-b.queuedForStaffAt || a.p.number-b.p.number;
  for(const item of stationDestinations){
    if(item.done || item.portalTrip || item.clearPortal || item.staffTask || !["service","staffed-cross","queue","walk"].includes(item.state))continue;
    const contact=stationAssistanceTarget(item.p.side,{p:item.p,preferred:item.counterId,staffedOnly:item.staffedHelp || item.staffedPass});
    if(!contact)continue;
    if(item.state==="service" && (item.counterId!==contact.id || !stationStaff.has(item.windowStaff?.id))){
      item.state="walk";
      item.windowStaff=null;
    }
    if(item.counterId!==contact.id)item.approachingWindow=false;
    item.counterId=contact.id;
    contacts.set(item,contact);
    if(item.state==="service"){
      checking.set(contact.id,item);
      continue;
    }
    if(item.state==="staffed-cross"){
      crossing.set(contact.id,item);
      continue;
    }
    const head=next.get(contact.id);
    item.queuedForStaffAt??=now;
    if(!head || queueOrder(item,head)<0)next.set(contact.id,item);
    const key=contact.id+":"+item.p.side;
    if(!queues.has(key))queues.set(key,[]);
    queues.get(key).push(item);
  }
  for(const queue of queues.values()){
    queue.sort(queueOrder);
    queue.forEach((item,index)=>{item.queuePredecessor=queue[index-1]??null;});
  }
  for(const item of stationDestinations){
    if(item.done)continue;
    if(item.portalTrip){placeStationPortalTraveler(item,now,elapsed);continue;}
    if(item.staffTask || item.p.fenceMotion || item.p.stationWitnessDuty || item.p.stationHeldBy && item.p.stationHeldBy===stationPublicWitness?.person)continue;
    const {p}=item, side=p.side==="tx"?1:-1;
    if(item.clearPortal){
      const {choices,from,fixture}=item.clearPortal;
      const [c,s]=stationFixturePose(fixture);
      if((p.x-from.x)*c-(p.z-from.z)*s<.43*stationMeters &&
         Math.abs((p.x-from.x)*s+(p.z-from.z)*c)<.58*stationMeters){
        const people=stationPeopleInBounds(p,p.x,p.z,p.x,p.z,1.1*stationMeters);
        const destination=choices.find(({x,z})=>!stationWalkingBlocked(p,p.x,p.z,x,z,people))??choices[0];
        walkStationHall(p,destination.x,destination.z,elapsed);
        continue;
      }
      item.clearPortal=null;
    }
    if(item.party){stepStationPartyMember(item,now,elapsed);continue;}
    if(stepStationBalance(p,now,elapsed))continue;
    if(item.state==="settlement"){stepStationSettlement(item,now,elapsed);continue;}
    if(item.boothExit){
      const {x,z,direction}=item.boothExit;
      const depth=(x-p.x)*direction;
      const radius=stationWalkingRadius(p);
      // Once outside the jamb, turning toward the gates can put the
      // traveller level with the door again. Keep observing the motion,
      // but do not make the door a waypoint a second time.
      if(depth<=-radius)item.boothExit.cleared=true;
      if(item.boothExit.cleared){
        if(Math.hypot(depth,p.z-z)>radius+1.4*stationMeters)item.boothExit=null;
      }else{
        const lane=stationTraffic.get(item.target)?.lane;
        const goal=lane?gateLocalPoint(lane,side*1.04,p.queueOffset):item;
        if(goal.x==null || !stationClearSegment(p.x,p.z,goal.x,goal.z,stationHallObstacles(p))){
          walkStationHall(p,x+direction*(radius+.22*stationMeters),z,elapsed);
          continue;
        }
      }
    }
    if(item.state==="depart"){
      const childEntry=p.familyChild && stationPeopleGrid?.entries.get(p.familyChild);
      const childReturning=childEntry?.item && ["depart","staffed-return","exit"].includes(childEntry.item.state);
      if(childEntry && !childEntry.item?.done && !childReturning && !p.familyChild.passed && !p.familyChild.clearedGate){
        const child=p.familyChild;
        const position=stationPassengerScenePoint(child);
        item.familyWait??={x:stationApronX(-side,1.14),z:p.z+(p.exitZ>=p.z?.24:-.24)};
        const waiting=item.familyWait;
        if(walkStationHall(p,waiting.x,waiting.z,elapsed))stationStaffFace(p,position.x,position.z,elapsed);
        continue;
      }
      if(walkStationToExit(item,item.x,item.z,elapsed))item.done=true;
      else waveToStationCompanion(p,now);
      continue;
    }
    if(item.state==="staffed-return"){
      if(walkStationToExit(item,item.x,item.z,elapsed))item.done=true;
      continue;
    }
    if(item.state==="arrival" || item.state==="transfer"){
      const leader=p.familyParent??p.assists;
      const leaderArrival=destinations.get(leader);
      if(leaderArrival && !leaderArrival.done && !leaderArrival.target && !leader.queuedIn && !leader.passed && !leader.clearedGate){
        Object.assign(item,{state:"walk",target:null,approachProgress:null});
        continue;
      }
      const leaderLane=leader?.queuedIn?.lane.id??(approachLeader(p)!==p?leaderArrival?.target:null);
      if(leaderLane && leaderLane!==item.target && stationTraffic.has(leaderLane) &&
        stationLaneSupports(stationTraffic.get(leaderLane).lane,p)){
        item.target=leaderLane;
        item.state="transfer";
        item.approachProgress=null;
      }
      const target=stationTraffic.get(item.target);
      if(!target || stationLaneReserved(target.lane) || !stationLaneSupports(target.lane,p) || target.lane.pendingMode!=null){
        const alternate=stationAlternateRoute(target,p,p.z,now);
        if(alternate){item.target=alternate.station.lane.id;continue;}
        if(target?.lane.reset || target?.lane.stationGroupReserved)continue;
        item.target=null;
        item.state="walk";
        continue;
      }
      const decision=stationGateDecision(target,p,now,{unreachable:item.unreachableLanes});
      if(decision.action==="transfer"){
        item.target=decision.station.lane.id;
        item.state="transfer";
        p.lastTransferAt=now;
        stationSceneEvent(decision.blocked?"通路の詰まりを避けて別の改札へ移動":"列の進み具合を見て通路を変更",decision.station,p);
        continue;
      }
      const queue=target.queues[p.side];
      const tail=queue.at(-1);
      const lane=target.lane,gateDepth=gateX(lane);
      const local=gateRelativePoint(lane,p.x,p.z);
      updateStationPassagePosture(target,p,side,elapsed,local.x);
      const approachRank=lead=>{
        if(lead.approachOrder?.lane!==target.lane.id){
          const point=gateRelativePoint(lane,lead.x,lead.z);
          const remaining=Math.hypot(side*point.x-1.04,point.z);
          lead.approachOrder={lane:target.lane.id,at:now+1000*remaining/Math.max(.25,lead.speed)};
        }
        return lead.approachOrder.at;
      };
      const groupLead=approachLeader(p),rank=approachRank(groupLead);
      const ahead=(approaches.get(item.target)??[]).filter(other=>{
        if(other===item || other.done || other.target!==item.target || other.p.side!==p.side)return false;
        const otherLeader=approachLeader(other.p);
        if(otherLeader===groupLead)return other.p===groupLead;
        const otherRank=approachRank(otherLeader);
        return otherRank<rank || (otherRank===rank && otherLeader.number<groupLead.number);
      });
      const head=tail?Math.max(1.04,tail.x*side+stationFollowingClearance(p,tail)+.02):1.04;
      const distance=head+ahead.reduce((length,other)=>length+stationFollowingClearance(p,other.p)+.02,0);
      const apron=item.state==="transfer"?Math.max(1.27,distance):distance;
      if(!ahead.length && queue.length<3 && groupLead===p){
        const remaining=Math.hypot(local.x-side*apron,local.z-p.queueOffset);
        const progress=item.approachProgress;
        if(!progress || progress.target!==item.target || progress.distance-remaining>.045){
          item.approachProgress={target:item.target,distance:remaining,at:now};
        }else if(now-progress.at>6200+(p.reactionMs??400)*2 && remaining>.05){
          (item.unreachableLanes??=new Set()).add(item.target);
          const alternate=stationAlternateRoute(target,p,p.z,now,item.unreachableLanes);
          item.target=alternate?.station.lane.id??null;
          item.state=alternate?"transfer":"walk";
          item.approachProgress=null;
          if(alternate)stationSceneEvent("進めない列を避けて別の改札へ移動",alternate.station,p);
          continue;
        }
      }else item.approachProgress=null;
      const clearApron=side*local.x>=1.20;
      if(clearApron)item.apronReachedFor=target.lane.id;
      if(item.state==="transfer" && item.apronReachedFor!==target.lane.id){
        const point=gateLocalPoint(lane,side*apron,local.z);
        // The traveler's current lateral line can run through equipment,
        // especially when returning from a fare adjustment machine.
        const approach=stationClearSegment(point.x,point.z,point.x,point.z,stationNavigationObstacles(p))
          ?point:gateLocalPoint(lane,side*apron,p.queueOffset);
        walkStationHall(p,approach.x,approach.z,elapsed);
      }else{
        // At the end of an approach, use the queue's spacing. Two people
        // walking side by side must be able to finish merging into the line.
        const apronX=gateDepth+side*apron;
        const detour=lane.setFrame?null:stationApronDetour(target,p,apronX,p.queueOffset,lane.offset,true);
        const queuePoint=gateLocalPoint(lane,side*apron,p.queueOffset);
        const ready=detour
          ? walkStationActor(p,detour.x,detour.z+lane.offset,elapsed) && Math.abs(p.x-apronX)<.025
          : Math.abs(local.x-side*apron)<.10
            ? walkStationActor(p,queuePoint.x,queuePoint.z,elapsed)
            : walkStationHall(p,queuePoint.x,queuePoint.z,elapsed);
        if(ready && !ahead.length && queue.length<3 && groupLead===p){
          Object.assign(p,gateRelativePoint(lane,p.x,p.z));
          const yaw=(lane.setFrame?.yaw??0)*Math.PI/180;
          p.facing-=yaw;
          if(p.bodyHeading!=null)p.bodyHeading-=yaw;
          if(p.steeringTurn!=null)p.steeringTurn-=yaw;
          if(p.baggageFacing!=null)p.baggageFacing-=yaw;
          if(p.hallMotion)Object.assign(p.hallMotion,gateStationVector(lane,p.hallMotion.x,p.hallMotion.z,true));
          enqueueStationActor(target,p,true);
          item.done=true;
        }
      }
      continue;
    }
    const contact=contacts.get(item);
    const booth=contact?.counter.style==="glass"?glassBoothSize(contact.counter):null;
    if(item.state==="staffed-cross" && contact?.staffed){
      const gate=stationGateState(contact.id);
      if(!item.enteredStaffedGate && stationHasSwingGate(contact) && Math.abs(gate.angle)<.90){
        const wait=staffedWaitPoint(contact.edge,p,side);
        if(Math.hypot(p.x-wait.x,p.z-wait.z)>.025)walkStationHall(p,wait.x,wait.z,elapsed,false);
        else{
          stationStaffFace(p,contact.gateX,contact.z,elapsed);
          advancePassengerGait(p,0,elapsed);
        }
        continue;
      }
      const clearance=stationHasSwingGate(contact)?stationGateLeaf.length*stationMeters+stationGateContactRadius(p):
        stationWalkingRadius(p);
      const goal=contact.gateX-side*(clearance+.10*stationMeters);
      walkStationHall(p,goal,contact.z,elapsed,false);
      item.enteredStaffedGate ||= (p.x-contact.gateX)*side<0;
      if((p.x-contact.gateX)*-side>=clearance){
        if(booth)item.boothExit={id:contact.id,direction:-side,x:contact.edge.x-side*booth.half*stationMeters,z:contact.z};
        p.passed=true;
        stationTotals[p.side]++;
        if(crossing.get(contact.id)===item)crossing.delete(contact.id);
        logEvent("有人改札","駅員の案内で通過",{traveler:p.number,side:p.side});
        Object.assign(item,{state:"depart",x:stationApronX(-side,stationDepth-.08),z:p.exitZ});
      }
      continue;
    }
    if(!contact || item.state==="exit" || item.state==="staffed-cross"){
      if(item.resumeArrival){resumeStationApproach(item,now);continue;}
      if(walkStationToExit(item,stationApronX(side,stationDepth-.08),p.originZ,elapsed))item.done=true;
      continue;
    }
    if(item.state==="service"){
      if(stationStaffPausedAt!=null || !stationCounterAtPost(item.windowStaff)){
        item.until+=elapsed*1000;
        continue;
      }
      p.lookTarget=0;
      const target=contact.staffed?staffedWaitPoint(contact.edge,p,side):contact;
      if(Math.hypot(p.x-target.x,p.z-target.z)>.08*stationMeters)
        walkStationHall(p,target.x,target.z,elapsed);
      else{
        advancePassengerGait(p,0,elapsed);
        stationStaffFace(p,item.windowStaff.x,item.windowStaff.z,elapsed);
      }
      presentStationFare(item,now);
      const nextPassage=contact.staffed && (item.staffedHelp?stationFareForStaffedGate(p):item.staffedPass);
      if(now>=item.until && (!nextPassage || !crossing.has(contact.id))){
        stationTotals.served++;
        logEvent(contact.atGate?"有人改札":stationFacilities.counter,"案内が終了",{traveler:p.number,side:p.side});
        checking.delete(contact.id);
        if(booth && !nextPassage)item.boothExit={id:contact.id,direction:side,x:contact.edge.x+side*booth.half*stationMeters,z:contact.z};
        if(item.resumeArrival){
          resumeStationApproach(item,now);
        }else if(nextPassage){
          item.state="staffed-cross";
          crossing.set(contact.id,item);
          if(!stationHasSwingGate(contact))sayStationDialogue(item.windowStaff,p,"staffedOpen",now);
        }else if(contact.staffed){
          const preferredSide=Math.sign(p.originZ-contact.z) || Math.sign(contact.z-stationCenter()) || 1;
          const returnZ=contact.z+preferredSide*Math.max(.64*stationMeters,Math.abs(p.originZ-contact.z));
          const [left,right]=layoutBounds();
          Object.assign(item,{state:"staffed-return",x:stationApronX(side,stationDepth-.08),
            z:clamp(returnZ,left-stationSpread+.16,right+stationSpread-.16)});
          sayStationDialogue(item.windowStaff,p,"staffedReturn",now);
          logEvent("有人改札","案内を受けて引き返す",{traveler:p.number,side:p.side,window:contact.id});
        }else item.state="exit";
      }
      continue;
    }
    item.queuedForStaffAt??=now;
    const passer=crossing.get(contact.id),person=passer?.p;
    const safeToCheck=!passer || person.side===p.side &&
      (person.x-contact.gateX)*side<-.12*stationMeters;
    const flow=booth && stationWindowFlow(item,contact,booth,side,outbound.get(contact.id),
      [passer,checking.get(contact.id),next.get(contact.id),queues.get(contact.id+":"+(side>0?"rx":"tx"))?.[0]]);

    const clerk=safeToCheck && !flow?.meeting && !checking.has(contact.id) && item===next.get(contact.id)?
      stationCounterOfficer(contact.id,!!passer):null;
    if(clerk){
      const target=contact.staffed?staffedWaitPoint(contact.edge,p,side):contact;
      item.queueWait=null;
      // A visitor already called forward keeps their turn even while walking.
      item.approachingWindow=true;
      walkStationHall(p,target.x,target.z,elapsed);
      const greetingDistance=(passer?.enteredStaffedGate ? .32 : .08)*stationMeters;
      if(Math.hypot(p.x-target.x,p.z-target.z)<greetingDistance){
        item.state="service";
        item.approachingWindow=false;
        // A quick inspection and a consultation do not occupy the window
        // for the same time. Keep this independent of the arrival generator.
        item.serviceDuration=(item.staffedPass?2120:3210)+p.reactionMs*.57+stationStaffSample(clerk,"visit")*780;
        item.until=now+item.serviceDuration;
        item.offer=item.resumeArrival?null:prepareStationFare(item,now);
        item.greeted=false;
        item.windowStaff=clerk;
        clerk.returning=false;
        checking.set(contact.id,item);
      }
    }else{
      const waiting=contact.staffed?staffedWaitPoint(contact.edge,p,side):contact;
      const margin=passer && passer.p.side!==p.side?stationGateLeaf.length*stationMeters+.34*stationMeters:0;
      const front=contact.staffed?Math.max(side*waiting.x,side*contact.gateX+margin):Math.max(.67,side*waiting.x);
      const point=stationCounterQueuePoint(item,contact,front,item.queuePredecessor,now,flow);
      if(point && walkStationHall(p,point.x,point.z,elapsed)){
        item.state="queue";
        const leader=item.queuePredecessor?.p;
        stationStaffFace(p,leader?.x??waiting.x,leader?.z??waiting.z,elapsed);
      }else if(!point){
        p.moveSpeed=Math.max(0,(p.moveSpeed??0)-1.95*elapsed);
        advancePassengerGait(p,0,elapsed);
      }
    }
    if(!contact.staffed && now-item.queuedForStaffAt>20000 && item.state!=="service")item.state="exit";
  }
  for(let index=stationDestinations.length-1;index>=0;index--)if(stationDestinations[index].done)stationDestinations.splice(index,1);
}

// Estimate where the two paths will intersect in the shared passage.
// People on a different route, or already moving away in the hall, need
// no reservation. A visitor farther back can start walking immediately.
function stationWindowFlow(item,contact,booth,side,outbound,visitors){
  const {p}=item;
  const mouth=contact.edge.x+side*booth.half*stationMeters;
  const approach=side*(p.x-mouth)<0?side*(p.x-mouth):Math.hypot(p.x-mouth,p.z-contact.z);
  const speed=actor=>{
    const motion=stationSeenMotion(actor,stationTime);
    const walking=motion?Math.hypot(motion.x,motion.z):actor.moveSpeed??0;
    return Math.max(walking,(actor.speed??stationMeters)*.65);
  };
  const width=actor=>stationWalkingRadius(actor)+(actor.largeCase?.09:actor.baggage==="suitcase"?.05:.02)*stationMeters;
  let meeting=false,clearance=0;
  for(const trip of outbound??[]){
    if(trip.boothExit?.direction!==side)continue;
    const other=trip.p;
    const space=width(p)+width(other)+.12*stationMeters;
    const depth=side*(mouth-other.x);
    if(depth < -space && Math.abs(other.z-contact.z)>space)continue;
    const pace=speed(other);
    const timeToMeet=Math.max(0,(approach+depth)/(speed(p)+pace));
    const crossingAt=depth-timeToMeet*pace;
    const motion=stationSeenMotion(other,stationTime);
    const lateral=other.z-contact.z+(motion?.z??0)*timeToMeet;
    const offset=depth>0?Math.min(Math.abs(lateral),booth.opening*stationMeters/2-width(other)):Math.abs(lateral);
    if(crossingAt>-space && offset<space && timeToMeet<1.6){
      meeting=true;
      clearance=Math.max(clearance,space);
    }
  }
  for(const other of visitors){
    if(!other || other===item)continue;
    const fromHere=other.p.side===p.side;
    if(fromHere===!!other.staffedPass)continue;
    if(other.state==="service" || other.state==="staffed-cross" || other.approachingWindow ||
      other.queuedForStaffAt<=item.queuedForStaffAt)
      clearance=Math.max(clearance,width(p)+width(other.p)+.12*stationMeters);
  }
  return {mouth,meeting,clearance,opening:booth.opening*stationMeters};
}

function prepareStationFare({p,staffedHelp,until},now){
  const paper=!!p.magneticTicket;
  if(!staffedHelp && !paper && !p.fareAdvice || p.magnetic && !paper || p.withoutFare || p.staffPaper)return null;
  const phone=!paper && p.phoneTap;
  const side=phone?p.phoneHand:p.caseHand?-p.caseHand:p.phone?-p.phoneHand:p.preferredHand;
  if(!side || side===p.caseHand)return null;
  // A hand occupied by a suitcase cannot take a phone from the ticket hand.
  const ready=phone?now:freeMediaHand(p,side,now,until);
  return {side,presentation:paper?"paper":phone?"phone":"card",delay:Math.max(ready-now,p.reactionMs*.39)};
}

function presentStationFare({p,windowStaff:staff,until,serviceDuration,offer},now){
  if(!offer)return;
  const {side,presentation,delay}=offer;
  const up=smoothWalletStep(clamp((serviceDuration+now-until-delay)/440,0,1));
  const down=smoothWalletStep(clamp((until-now-250)/550,0,1));
  const weight=up*down;
  if(!weight)return;
  const h=p.height,range=Math.hypot(staff.x-p.x,staff.z-p.z);
  const lift=p.seated?.99*stationMeters:Math.max(.98*stationMeters,.68*h);
  const point=passengerPlacement(p).point([side*h*.084,lift,-Math.min(h*.24,range*.43)]);
  p.stationGesture={point,side,weight,presentation};
}

function waveToStationCompanion(p,now){
  if(!p.greets || p.hasWaved || p.running || p.jogging || (p.moveSpeed??0)<.12 || Math.abs(p.x)<.84)return;
  const companion=p.familyChild??p.familyParent??p.companion??p.assists;
  if(!companion || !stationDestinations.some(item=>item.p===companion && !item.done))return;
  const point=stationPassengerScenePoint(companion),dx=point.x-p.x,dz=point.z-p.z;
  const distance=Math.hypot(dx,dz);
  if(distance<.36*stationMeters || distance>3.0*stationMeters ||
    -dx*Math.sin(p.facing)-dz*Math.cos(p.facing)<distance*.28 ||
    !stationClearSegment(p.x,p.z,point.x,point.z,stationEquipmentObstacles(p)))return;
  const hand=[1,-1].find(side=>p.caseHand!==side && (!p.phone || (p.phoneHand??1)!==side));
  if(!hand || p.baggage==="stroller")return;
  p.hasWaved=true;
  const glance=clamp(angleDifference(Math.atan2(-dx,-dz),p.facing),-.53,.53);
  p.ambientCue={kind:"wave",side:hand,at:now,seconds:1.45,tempo:1.7,glance};
}

function noteStationIncident(p,kind,lane,side,now,evidence={}){
  if(!p)return null;
  const staffUnseen=!!(evidence.staffUnseen || stationStaffPausedAt!=null &&
    ["breach","no-ticket","fence-crossing","staffed-breach","fare-misuse"].includes(kind));
  if(staffUnseen)return {kind,lane,side,at:now,staffUnseen,handled:true};
  const order={question:0,ticket:1,rainbow:2,"no-ticket":3,obstruction:4,tampering:4,breach:5,
    "fence-opening":1,"fence-crossing":6,"staffed-breach":6,"fare-misuse":7};
  const previous=p.stationIncident;
  const same=previous?.lane===lane && previous.fence===evidence.fence &&
    previous.staffedGate===evidence.staffedGate && !previous.backedOut && now-previous.at<9500;
  const state=lane.fare;
  const read=state?.read;
  const parent=p.familyParent;
  const relevantRead=read && (read.stationActor===p || parent && read.stationActor===parent ||
    read.stationPlayer && p===stationPlayer);
  const handler=lane.ticketHandler;
  const processing=!!(relevantRead || handler &&
    (handler.owner===p.magneticOwner || parent && handler.owner===parent.magneticOwner));
  if(kind==="rainbow" && !processing && !evidence.credit && p.readResult!=="accepted" &&
    !p.passed && !p.stationRecovery){
    const station=stationTraffic.get(lane.id);
    const world=stationPassengerScenePoint(p),local=gateRelativePoint(lane,world.x,world.z);
    const direction=side==="tx"?1:-1;
    const blocksFollowing=station && Math.abs(local.x)<.82 && Math.abs(local.z)<lane.width/2 &&
      station.actors.some(other=>other!==p && other.side===side &&
        (other.phase==="approach" || other.phase==="cross") &&
        (other.x-local.x)*direction>0 && Math.abs(other.x-local.x)<.60 &&
        Math.abs(other.z-local.z)<.18);
    const request=p.stationClearRequest;
    const holdingWindow=p.walletContact?.to===1 && p.walletContact.target.laneOffset===lane.offset;
    if(request?.lane===lane && holdingWindow && evidence.reason==="height-check" &&
      Math.abs(local.x)<.82 && (blocksFollowing || Math.abs(local.x-request.x)<.20))kind="tampering";
    else if(blocksFollowing)kind="obstruction";
  }
  const clarifiedObstruction=previous?.kind==="obstruction" &&
    (kind==="tampering" || kind==="ticket" && evidence.reason==="accepted-but-blocked");
  const identifiedAdmission=previous?.kind==="rainbow" && previous.reason!=="admission-retreat" &&
    evidence.reason==="admission-retreat";
  if(same && order[previous.kind]>=order[kind] && !clarifiedObstruction && !evidence.confirmedPassage &&
    !identifiedAdmission && (!evidence.repeatedAlarm || previous.repeatedAlarm))return previous;
  const incident={kind,lane,side,at:now,handled:false,fence:evidence.fence,staffedGate:evidence.staffedGate,
    reason:evidence.reason??(kind==="ticket"?state?.errorKind:null),
    processing:processing || !!(same && previous.processing) || !!evidence.processing,
    fareError:evidence.fareError??(state?.errorSide===side?state.errorKind:same?previous.fareError:null),
    validFare:!!(evidence.credit || p.readResult==="accepted"),
    recovery:!!p.stationRecovery,forcedFlap:!!(evidence.forcedFlap??p.pushedFlap),
    rainbowObserved:kind==="rainbow" || !!evidence.rainbowObserved || !!(same && previous.rainbowObserved),
    confirmedPassage:!!evidence.confirmedPassage,repeatedAlarm:!!(evidence.repeatedAlarm || same && previous.repeatedAlarm),
    crossed:!!(evidence.crossed || kind==="breach"),exitSide:evidence.exitSide??oppositeSide(side),
    warning:same?previous.warning:null,requestedHelp:!!evidence.requestedHelp,resetRequested:!!p.stationResetScenario};
  p.stationIncident=incident;
  return incident;
}

function stationObservedActor(event){
  const station=stationLaneContext;
  if(!station)return null;
  const track=event.traveler;
  const prior=track && stationObservedActors.get(track);
  const players=[...station.actors,...(stationPlayer?.station===station?[stationPlayer]:[])];
  const owner=track?.credit?.stationOwner;
  const credited=owner!=null?players.find(p=>p.number===owner):null;
  if(credited)return credited;
  const position=track?.session.position;
  const beam=station.through.find(item=>item.id===event.beam);
  const x=position?(position.frontX+position.rearX)/2:beam?.start?.[0]??(event.exitSide==="tx"?.54:event.exitSide==="rx"?-.54:0);
  if(track?.contacts?.length && !event.exitSide)return null;
  if(prior && players.includes(prior) && Math.abs(prior.x-x)<.40)return prior;
  const candidates=players.filter(p=>inLane(p.z,station.lane) && Math.abs(p.x-x)<.38)
    .sort((a,b)=>Math.abs(a.x-x)-Math.abs(b.x-x));
  const [nearest,next]=candidates;
  if(!nearest || next && Math.abs(next.x-x)-Math.abs(nearest.x-x)<.065)return null;
  if(track)stationObservedActors.set(track,nearest);
  return nearest;
}

function stationObserveAlarm(event,kind,now,evidence){
  const p=stationObservedActor(event);
  if(p){
    const lane=activeLane(),transit=stationGateEvidence(p,lane,event.entrySide??event.side);
    if(transit && kind==="rainbow")transit.rainbow=true;
    if(stationStaffPausedAt!=null){
      if(transit && kind==="no-ticket")transit.unpaid=true;
      return {kind,lane,side:event.side,at:now,staffUnseen:true,handled:true};
    }
    if(kind==="rainbow"){
      const alarms=p.recentRainbows??=[];
      while(alarms.length && now-alarms[0]>240000)alarms.shift();
      if(!alarms.length || now-alarms.at(-1)>750)alarms.push(now);
      if(alarms.length>=10)evidence={...evidence,repeatedAlarm:true};
    }
    if(transit && kind==="no-ticket")transit.unpaid=true;
    return noteStationIncident(p,kind,lane,event.side,now,evidence);
  }
  if(stationStaffPausedAt!=null)return {kind,lane:activeLane(),side:event.side,at:now,staffUnseen:true,handled:true};
  // A merged track can leave the person ambiguous. Staff look toward the
  // gate without selecting someone from the crowd on the alarm alone.
  const lane=activeLane();
  const {x,z}=gateLocalPoint(lane,(event.side==="tx"?1:-1)*.48,0);
  for(const staff of stationStaff.values()){
    if(staff.job || Math.hypot(staff.x-x,staff.z-z)>2.6*stationMeters)continue;
    if(staff.observation?.lane===lane && now<staff.observation.until)continue;
    const delay=120+stationStaffSample(staff,"alarm")*430;
    staff.observation={lane,x,z,at:now+delay,until:now+delay+730+stationStaffSample(staff,"alarm")*710};
  }
  return null;
}

function stationStaffFace(staff,x,z,elapsed){
  const angle=Math.atan2(staff.x-x,staff.z-z);
  staff.facing+=angleDifference(angle,staff.facing)*(1-Math.exp(-elapsed*9));
  if(staff.stationRole)staff.lookTarget=0;
}

function releaseStationStaff(staff){
  endStationStaffCrossing(staff);
  const job=staff.job;
  if(job?.item?.staffTask===staff)job.item.staffTask=null;
  if(job?.heldTicket && job.p)job.p.magneticTicket=job.heldTicket;
  if(job?.recoveredTicket){
    staff.unclaimedMedia??=[];
    staff.unclaimedMedia.push(job.recoveredTicket);
    stationStaffAnnouncement("持ち主に追いつけなかったきっぷを駅員が預かる",staff,job);
  }
  if(job?.reset?.lane.stationService===staff)job.reset.lane.stationService=null;
  if(job?.reset?.lane.stationServicePending===staff)job.reset.lane.stationServicePending=null;
  staff.staffPaper=false;
  staff.running=false;
  staff.stationGesture=null;
  staff.serviceBend=null;
  if(job?.p){
    if(job.p.stationHeldBy===staff)job.p.stationHeldBy=null;
    job.p.staffPaper=false;
    job.p.stationGesture=null;
  }
  staff.job=null;
  staff.returning=true;
  staff.returnSince=stationTime;
}

function stationStaffSample(staff,activity){
  const samples=staff.activitySamples??=Object.create(null);
  let seed=samples[activity]??2166136261;
  if(samples[activity]===undefined){
    for(const char of `${staff.id??staff.stationRole}/${activity}`)seed=Math.imul(seed^char.charCodeAt(0),16777619);
  }
  samples[activity]=(seed+0x9e3779b9)>>>0;
  seed=Math.imul(samples[activity]^(samples[activity]>>>16),0x21f0aaad);
  seed=Math.imul(seed^(seed>>>15),0x735a2d97);
  return ((seed^(seed>>>15))>>>0)/4294967296;
}

// Stable across layout refreshes in one session. Keep portrait choices
// independent of crowd generation and of the clerk's activity samples.
const staffPortraitSeed=Math.floor(Math.random()*4294967296);
function createStationClerk(id,role,appearance,portraitSeed=staffPortraitSeed){
  const staff={...stationClerk,id,stationRole:role,npcMotion:true,...appearance};
  const portrait=()=>stationStaffSample(staff,"portrait-"+portraitSeed);
  // Company-wide shares (JR Central FY2024, JR East standalone), not a shift quota.
  const feminine=portrait()<(shinkansenOperator==="central"?.131:.194);
  const tone=portrait(),older=portrait()<.22,style=portrait();
  const hair=older && style<.52?[.292,.262,.247,1]:style<.28?[.19,.124,.086,1]:[.102,.075,.067,1];
  staff.figure={...stationFigures[feminine?"woman":"man"],longHair:false,stationFeminine:feminine,
    hairStyle:feminine && style<.74?"bun":style<.46?"part":"cropped",hairColor:hair,
    skullWidth:.94+.11*portrait(),jaw:(feminine?.98:.76)+.38*portrait(),
    eyeSpacing:.365+.055*portrait(),eyeHeight:.036+.012*portrait(),
    nose:(feminine?.78:.90)+.26*portrait(),browWidth:(feminine?.019:.028)+.014*portrait(),
    glasses:portrait()<(older?.52:.23),skinColor:[.845+tone*.12,.606+tone*.148,.45+tone*.154,1]};
  staff.height=(feminine?156+portrait()*11:164+portrait()*13)/cabinetLengthCm;
  staff.uniformStyle=stationStaffUniformFor(staff);
  const sample=()=>stationStaffSample(staff,"personal");
  staff.walk=sample()*Math.PI*2;
  staff.strideScale=.91+.18*sample();
  staff.speed=(1.15+.18*sample())*stationMeters;
  staff.idleWidth=({attendant:.90,guard:.66,counter:.38}[role])*(.80+.40*sample());
  staff.idleSide=sample()<.5?-1:1;
  staff.preferredHand=sample()<.82?1:-1;
  staff.attentionSpan=.76+.48*sample();
  return staff;
}

const stationStaffUniformFor=staff=>(byId("station-staff-uniform").value==="summer" ||
  byId("station-staff-uniform").value==="season" && stationSeason()==="summer")?
  staff.figure?.stationFeminine?"vest":"summer":"jacket";

function syncStationStaff(){
  stationNavigationCache.delete("staffed-passages");
  const assignments=new Map();
  for(const [fixtureId,fixture] of Object.entries(stationFixtures)){
    const role=stationFixtureKind(fixtureId);
    if(isStationStaff(role))assignments.set(fixtureId,{fixtureId,role,home:fixture});
    if(role==="counter"){
      for(let index=0;index<stationClerkCount(fixture);index++){
        assignments.set(staffIdForCounter(fixtureId,index),{fixtureId,role,home:stationCounterHome(fixture,index)});
      }
    }
  }
  for(const [id,staff] of stationStaff){
    if(!assignments.has(id)){releaseStationStaff(staff);stationStaff.delete(id);}
  }
  for(const [id,{fixtureId,role,home}] of assignments){
    const staff=stationStaff.get(id);
    if(staff)staff.uniformStyle=stationStaffUniformFor(staff);
    if(!staff){
      stationStaff.set(id,createStationClerk(id,role,{x:home.x,z:home.z,home,fixtureId,
        facing:stationFixtureAngle(home)-Math.PI/2,returning:false}));
    }else if(staff.home!==home){
      staff.home=home;
      if(!stationTraffic.size){
        Object.assign(staff,{x:home.x,z:home.z,facing:stationFixtureAngle(home)-Math.PI/2,returning:false});
      }else if(!staff.job){staff.returning=true;staff.returnSince=stationTime;}
    }
  }
}

function stationStaffResponse(staff,p,incident,distance,now=stationTime){
  const role=staff.stationRole;
  const level=Math.max(0,stationStaffStrictness.indexOf(staff.home.strictness));
  const range={attendant:4.8,guard:2.2,counter:3.5}[role]+(level-2)*.36;
  if(distance>range*stationMeters)return null;
  if(role==="counter" && !incident.confirmedPassage && !incident.repeatedAlarm && incident.reason!=="admission-retreat" &&
    !["staffed-breach","fence-crossing","obstruction","fare-misuse"].includes(incident.kind) &&
    !incident.resetRequested && !incident.requestedHelp)return null;
  if(incident.confirmedPassage || incident.repeatedAlarm || incident.admissionEvading)return "escort";
  if(incident.kind==="obstruction" && role==="counter")return "call-from-post";
  if(incident.kind==="question" || incident.kind==="fence-opening" || ["obstruction","tampering"].includes(incident.kind))return "check";
  if(incident.kind==="fence-crossing")return "escort";
  if(incident.kind==="fare-misuse"){
    if(incident.observer!==staff)return null;
    if(!incident.warning || level<3 || !(p.jogging || p.dash && p.moving))return "check";
    const direction=incident.side==="tx"?1:-1;
    const position=stationPassengerScenePoint(p),lane=incident.lane;
    const advance=-direction*gateRelativePoint(lane,position.x,position.z).x;
    const warnedAt=-direction*gateRelativePoint(lane,incident.warning.x,incident.warning.z).x;
    if(advance>stationGateMouth-.23*stationMeters && advance-warnedAt>.28*stationMeters &&
      now-incident.warning.at>280 && distance<1.65*stationMeters)return "escort";
    return "check";
  }
  if(incident.kind==="ticket")return role==="guard" && !incident.requestedHelp?"observe":"check";
  const child=p.kind==="child" || p.manual && p.height*cabinetLengthCm<136;
  if(incident.kind==="staffed-breach"){
    const warning=incident.warning;
    if(child || !warning || incident.backingAway || incident.backedOut)return "check";
    const position=stationPassengerScenePoint(p),outward=incident.exitSide==="tx"?1:-1;
    const advance=outward*(position.x-warning.x)/stationMeters;
    const running=p.jogging || p.running && !p.manual || p.dash && p.moving;
    const age=now-warning.at;
    const distance=Math.max(0,advance);
    const urgency=distance*(running?1.38:.74)+Number(incident.forcedFlap)*.14+
      Math.min(age/2500,.50)+(level-2)*.15;
    return incident.pursuitUntil>now || age>=420 && distance>.34 && urgency>=1.27?"escort":"check";
  }
  if(child && (incident.kind==="rainbow" || incident.processing))return "observe";
  if(child || incident.processing || incident.validFare || incident.recovery || incident.reason==="admission-retreat")return "check";
  const warning=incident.warning;
  const position=stationPassengerScenePoint(p);
  const outward=incident.exitSide==="tx"?1:-1;
  const delta=warning?gateRelativePoint(incident.lane,position.x,position.z).x-
    gateRelativePoint(incident.lane,warning.x,warning.z).x:0;
  const hasMoved=warning && Math.hypot(position.x-warning.x,position.z-warning.z)>[.68,.59,.49,.43,.37][level]*stationMeters;
  const ranAway=(p.jogging || p.dash && p.moving) && hasMoved &&
    Math.hypot(position.x-warning.staffX,position.z-warning.staffZ)>Math.hypot(warning.x-warning.staffX,warning.z-warning.staffZ);
  const ignored=warning && now-warning.at>430 && (ranAway || delta*outward>[.54,.43,.33,.26,.21][level]*stationMeters);
  const confused=!!incident.fareError || p.continueOnError;
  const force=incident.crossed && (p.forcedPass || incident.forcedFlap && !confused);
  if(incident.pursuitUntil>now || force || ignored && !confused && incident.crossed)return "escort";
  return role==="guard" && !incident.crossed?"observe":"check";
}

function stationStaffAvailable(staff){
  return stationStaffPausedAt==null && !staff.fenceMotion && !staff.partyDoorDuty && !staff.job && !staff.crossing && !staff.portalJourney && !stationConsoleAssigned(staff) && (staff.stationRole!=="counter" ||
    !stationDestinations.some(item=>!item.done && (item.windowStaff===staff &&
      (item.state==="service" || item.state==="staffed-cross") ||
      staff.returning && item.counterId===staff.fixtureId && item.state==="queue")));
}

// A post is a viewing position, not a fixed target in the passenger stream.
function patrolClearance(staff,post,now){
  const previous=staff.yieldPost;
  if(previous?.post===post && now<previous.reviewAt)return previous;
  const m=stationMeters;
  const traffic=stationPeopleInBounds(staff,staff.x,staff.z,post.x,post.z,1.52*m);
  const displaced=Math.hypot(staff.x-post.x,staff.z-post.z)>.02*m;
  const hold=(x,z,delay)=>staff.yieldPost={post,x,z,reviewAt:now+delay};
  let collision=null,returnBlocked=false;
  for(const other of traffic){
    const person=other.person??other;
    if(person===staff)continue;
    if(displaced && Math.hypot(post.x-other.x,post.z-other.z)<stationBodyClearance(staff,person))returnBlocked=true;
    const motion=stationSeenMotion(person,now);
    if(!motion)continue;
    const {x:vx,z:vz}=gateStationVector(person.station?.lane??person.queuedIn?.lane,motion.x,motion.z);
    const speed=Math.hypot(vx,vz);
    if(speed<.26*m)continue;
    const nx=vz/speed,nz=-vx/speed;
    const dx=staff.x-other.x,dz=staff.z-other.z;
    const t=(dx*vx+dz*vz)/(speed*speed),miss=dx*nx+dz*nz;
    const radius=stationBodyRadius(staff,nx,nz)+stationBodyRadius(person,nx,nz);
    if(displaced){
      const px=post.x-other.x,pz=post.z-other.z;
      const arrival=(px*vx+pz*vz)/(speed*speed);
      if(arrival>0 && arrival<.85 && Math.abs(px*nx+pz*nz)<radius)returnBlocked=true;
    }
    // Ignore parallel traffic and people who are already turning away.
    if(t<=0 || t>.64 || Math.abs(miss)>=radius*.87 || t>=(collision?.t??Infinity))continue;
    collision={nx,nz,t,miss,radius};
  }
  if(collision){
    const {nx,nz,t,miss,radius}=collision;
    const obstacles=stationNavigationObstacles(staff);
    const {depth,lateral:[left,right]}=liveStationWorldBounds();
    const side=Math.abs(miss)<.04*m?-1:Math.sign(miss);
    for(const sign of [side,-side]){
      const shift=clamp(sign*(radius+.03*m)-miss,-.28*m,.28*m);
      const x=staff.x+nx*shift,z=staff.z+nz*shift;
      if(Math.abs(miss+shift)<=Math.abs(miss) || Math.hypot(x-post.x,z-post.z)>.32*m ||
         Math.abs(x)>depth || z<left || z>right || stationZoneAt(x,z)!==stationZoneAt(post.x,post.z) ||
         !stationClearSegment(staff.x,staff.z,x,z,obstacles) || stationWalkingBlocked(staff,staff.x,staff.z,x,z,traffic))continue;
      return hold(x,z,t*1000+480);
    }
  }
  if(displaced && (returnBlocked || stationWalkingBlocked(staff,staff.x,staff.z,post.x,post.z,traffic)))
    return hold(staff.x,staff.z,260);
  return hold(post.x,post.z,145);
}

function adjustStationPost(staff,post,now,elapsed){
  const target=patrolClearance(staff,post,now);
  if(Math.hypot(staff.x-target.x,staff.z-target.z)<.001*stationMeters)return false;
  walkStationActor(staff,target.x,target.z,elapsed,false,.66,stationNavigationObstacles(staff),0,true,undefined,true);
  return true;
}

function stepStationPatrol(staff,now,elapsed){
  const side=staff.home.side==="rx"?-1:1;
  const sample=()=>stationStaffSample(staff,"patrol");
  staff.patrolAt??=now+450+sample()*1450;
  if(now>=staff.patrolAt){
    staff.patrolAt=now+1700+sample()*2500;
    const obstacles=stationNavigationObstacles(staff);
    const current=staff.patrolPoint;
    const choices=[];
    for(const station of stationTraffic.values()){
      const {lane}=station;
      const watching=gateLocalPoint(lane,side*.46,0);
      const load=[...station.actors,...station.queues[staff.home.side]].filter(p=>
        side*p.x>-.16 && Math.hypot(staff.x-watching.x,staff.z-watching.z)<4.8*stationMeters).length;
      if(lane.mode==="stop" || !load)continue;
      const post=stationStandBesideLane(staff,lane,side,watching);
      if(!post)continue;
      const {x,z}=post;
      const distance=Math.hypot(staff.x-x,staff.z-z);
      const covered=[...stationStaff.values()].some(other=>other!==staff && other.stationRole!=="counter" &&
        stationStaffAvailable(other) && other.home.side===staff.home.side &&
        (other.patrolPoint?.lane===lane || Math.hypot(other.x-x,other.z-z)<1.15*stationMeters));
      if(covered || !stationHallWaypoint(staff,x,z,obstacles))continue;
      choices.push({lane,x,z,score:load-distance/stationMeters*.46+(lane===current?.lane?1.4:0)});
    }
    const best=choices.sort((a,b)=>b.score-a.score)[0];
    if(best?.score>.4 && best.lane!==current?.lane && now>=(staff.stayAtPostUntil??0)){
      staff.patrolPoint=best;
      staff.stayAtPostUntil=now+7800+sample()*6400;
    }else if(current && now>=staff.stayAtPostUntil && !choices.some(choice=>choice.lane===current.lane)){
      staff.patrolPoint=null;
    }
  }
  const point=staff.patrolPoint;
  const close=point && Math.hypot(point.x-staff.x,point.z-staff.z)<.34*stationMeters;
  if(close && adjustStationPost(staff,point,now,elapsed))return;
  if(point && !close){
    staff.lookTarget=0;
    walkStationHall(staff,point.x,point.z,elapsed);
  }else{
    if(point){
      const watching=gateLocalPoint(point.lane,side*.37,0);
      stationStaffFace(staff,watching.x,watching.z,elapsed);
    }
    stepStationStaffLook(staff,now);
    advancePassengerGait(staff,0,elapsed);
  }
}

function stepStationStaffLook(staff,now){
  if(staff.home.gaze==="fixed"){
    staff.attention=null;
    staff.lookTarget=0;
    return;
  }
  const sample=()=>stationStaffSample(staff,"look");
  staff.attention??={until:now+150+sample()*950,angle:0};
  if(now>=staff.attention.until){
    let best=null,bestScore=0;
    const obstacles=stationEquipmentObstacles(staff);
    for(const entry of stationPeopleInBounds(staff,staff.x,staff.z,staff.x,staff.z,4.2*stationMeters)){
      const person=entry.person??entry;
      if(person===staff || person.stationRole)continue;
      const distance=Math.hypot(entry.x-staff.x,entry.z-staff.z)/stationMeters;
      const angle=angleDifference(Math.atan2(staff.x-entry.x,staff.z-entry.z),staff.facing);
      if(distance<.30 || distance>4.2 || Math.abs(angle)>1.2)continue;
      const score=1.35-distance*.19-Math.abs(angle)*.31+(person.moving || person.moveSpeed>.25?.30:0)+sample()*.26;
      if(score<=bestScore || !stationClearSegment(staff.x,staff.z,entry.x,entry.z,obstacles))continue;
      best={angle,person};
      bestScore=score;
    }
    const angle=best?.angle??(sample()<.63?0:(sample()-.5)*1.18);
    const span=(staff.attentionSpan??1)*(best?1000+sample()*1950:1450+sample()*3700);
    staff.attention={angle:clamp(angle,-.73,.73),person:best?.person,until:now+span};
  }else if(staff.attention.person){
    const track=stationPeopleGrid?.entries.get(staff.attention.person);
    if(!track || track.item?.done)staff.attention.until=now;
    else{
      const angle=angleDifference(Math.atan2(staff.x-track.x,staff.z-track.z),staff.facing);
      if(Math.abs(angle)>1.32)staff.attention.until=now;
      else staff.attention.angle=clamp(angle,-.73,.73);
    }
  }
  staff.lookTarget=staff.attention.angle;
}

function stationCabinetHandhold(staff){
  const placement=passengerPlacement(staff),shape=passengerDimensions(staff);
  let best=.50*staff.height,hand=null;
  for(const cabinet of physicalCabinets){
    const {x,z}=gateRelativePoint(cabinet,staff.x,staff.z);
    if(Math.abs(x)>.76 || Math.abs(z)>cabinetWidth/2+.46*stationMeters)continue;
    const contactX=clamp(x,-.45,.45),contactZ=clamp(z,-cabinetWidth*.34,cabinetWidth*.34);
    const sign=cabinet.front==="rx"?-1:1;
    const top=profileTopOverSpan(model.extras.optical_housing.rim,contactX*sign-.01,contactX*sign+.01);
    if(!Number.isFinite(top))continue;
    const surface=gateLocalPoint(cabinet,contactX,contactZ);
    const point=[surface.x,top+.025*stationMeters,surface.z];
    const local=placement.local(point),side=local[0]<0?-1:1;
    const reach=Math.hypot(...sub(local,[side*shape.shoulder*.89,shape.collar-staff.height*.041,0]));
    if(reach>shape.upperArmLength+shape.forearmLength+.03 || reach>=best)continue;
    best=reach;
    hand={side,point};
  }
  return hand;
}

function stepStationIdleHand(staff,now,elapsed){
  if(staff.stationRole!=="attendant")return;
  const previous=staff.idleHand,sample=()=>stationStaffSample(staff,"handhold");
  const post=staff.patrolPoint;
  const resting=!staff.job && !staff.crossing && !staff.returning && !staff.stationGesture &&
    !(staff.observation?.until>now) && staff.stillFor>1 &&
    (!post || Math.hypot(post.x-staff.x,post.z-staff.z)<=.045);
  let hold=staff.handhold;
  if(hold && (!resting || now>=hold.until || Math.hypot(hold.x-staff.x,hold.z-staff.z)>.065*stationMeters ||
    Math.abs(angleDifference(hold.facing,staff.facing))>.45)){
    hold=staff.handhold=null;
    staff.handholdAt=now+3000+sample()*10300;
  }
  if(resting && !hold){
    staff.handholdAt??=now+280+sample()*2500;
    if(now>=staff.handholdAt){
      const hand=stationCabinetHandhold(staff);
      if(hand){
        hold=staff.handhold={...hand,x:staff.x,z:staff.z,facing:staff.facing,until:now+1800+sample()*5250};
        staff.ambientCue=null;
      }else staff.handholdAt=now+1050+sample()*1850;
    }
  }
  const target=Number(!!hold),blend=target?4.7:9;
  const next=(previous?.weight??0)+(target-(previous?.weight??0))*(1-Math.exp(-elapsed*blend));
  const weight=Math.abs(target-next)<.007?target:next;
  if(previous?.weight===weight)return;
  const hand=hold??previous;
  staff.idleHand=hand && weight?{side:hand.side,point:hand.point,weight}:null;
}

function stationCrowdOcclusion(staff,p,z,worldX=stationWorldX(p)){
  const dx=worldX-staff.x,dz=z-staff.z,length=dx*dx+dz*dz;
  if(length<(.75*stationMeters)**2)return 0;
  let count=0;
  for(const entry of stationPeopleInBounds(staff,staff.x,staff.z,worldX,z,.38*stationMeters)){
    const other=entry.person??entry;
    if(other===p || other===staff)continue;
    const x=entry.x-staff.x,z=entry.z-staff.z;
    const at=(x*dx+z*dz)/length;
    if(at>.07 && at<.93 && Math.hypot(x-dx*at,z-dz*at)<(other.largeCase?.38:.29)*stationMeters)count++;
  }
  return count;
}

function stationCanReachTraveler(staff,position,range,lane=null){
  if(Math.hypot(staff.x-position.x,staff.z-position.z)>range*stationMeters)return false;
  if(lane){
    const from=gateRelativePoint(lane,staff.x,staff.z),to=gateRelativePoint(lane,position.x,position.z);
    if([from,to].every(point=>inLane(point.z,lane) && Math.abs(point.x)<stationGateMouth+.24)){
      return !laneFlapBlocksSegment(lane,from,to) && stationClearSegment(staff.x,staff.z,position.x,position.z,stationCabinetObstacles(staff));
    }
  }
  return stationZoneAt(staff.x,staff.z)===stationZoneAt(position.x,position.z) &&
    stationClearSegment(staff.x,staff.z,position.x,position.z,stationNavigationObstacles(staff));
}

function handOffStationPursuit(p,now){
  const incident=p.stationPursuit;
  if(!(incident?.pursuitUntil>now))return;
  const position=stationPassengerScenePoint(p);
  const assigned=[...stationStaff.values()].find(staff=>staff.job?.p===p);
  if(!assigned || assigned.job.response!=="escort" || assigned.job.phase==="hold" ||
    Math.hypot(assigned.x-position.x,assigned.z-position.z)<2.15*stationMeters)return;
  const closer=[...stationStaff.values()].some(staff=>stationStaffAvailable(staff) &&
    stationCanReachTraveler(staff,position,1.25));
  if(closer)finishStationStaffJob(assigned,false);
}

function observeAdmissionDeparture(p,now){
  const incident=p.stationIncident;
  if(incident?.reason!=="admission-retreat" || incident.resolvedAt!=null || now-incident.at>20000 ||
    p.admissionPickup?.lane!==incident.lane || p.admissionPickup.at>incident.at+500)return;
  const point=stationPassengerScenePoint(p);
  const local=gateRelativePoint(incident.lane,point.x,point.z);
  const outside=(incident.side==="tx"?1:-1)*local.x;
  if(outside<.72 && Math.abs(local.z)<incident.lane.width/2+.12){
    incident.admissionAway=null;
    return;
  }
  const distance=Math.hypot(Math.max(0,outside-.58),Math.max(0,Math.abs(local.z)-incident.lane.width/2));
  if(!incident.admissionAway || distance<incident.admissionAway.distance-.12*stationMeters)
    incident.admissionAway={at:now,distance};
  const start=incident.admissionAway;
  if(incident.admissionEvading || now-start.at<740 || distance-start.distance<=.36*stationMeters)return;
  Object.assign(incident,{admissionEvading:true,pursuitUntil:now+28000,handled:false});
  p.stationPursuit=incident;
}

