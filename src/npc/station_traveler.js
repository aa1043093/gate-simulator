// Passenger perception, route preferences, and steering. The gate's hardware state
// is exposed here through the same external indicators as in the station scene.

function stationSeenVelocity(person,now){
  return stationSeenMotion(person,now)?.x??0;
}

function stationSeenMotion(person,now){
  const motion=person.hallMotion;
  return motion && (motion.at==null || now-motion.at<200)?motion:null;
}

function stationCueVisible(p,from,to,people=null,target=null){
  const dx=to.x-from.x,dz=to.z-from.z,span=dx*dx+dz*dz;
  if(span<(.55*stationMeters)**2)return true;
  const eye=(p.height??1.65*stationMeters)*.91;
  const heightAt=part=>eye+(to.height-eye)*part;
  const nearby=people??stationPeopleInBounds(p,from.x,from.z,to.x,to.z,.19*stationMeters);
  for(const entry of nearby){
    const {x,z}=entry,person=entry.person??entry,height=entry.height??person.height??1.65*stationMeters;
    if(person===p || person===target)continue;
    const ox=x-from.x,oz=z-from.z,part=(ox*dx+oz*dz)/span;
    if(part>.08 && part<.94 && heightAt(part)<height &&
      Math.hypot(ox-part*dx,oz-part*dz)<.19*stationMeters)return false;
  }
  for(const {shape,height} of stationSightObstacles()){
    if(Math.min(eye,to.height)>=height)continue;
    const cut=clamp((height-eye)/(to.height-eye),0,1);
    const start=eye>height?cut:0,end=to.height>height?cut:1;
    if(!stationClearSegment(from.x+dx*start,from.z+dz*start,from.x+dx*end,from.z+dz*end,[shape]))return false;
  }
  return true;
}

function observeCounterQueueTraffic(item,now){
  const {p}=item;
  const range=(p.phoneBrowsing && (p.phoneLook??1)>.45?2.1:3.6)*stationMeters;
  const facing=(p.facing??0)+(p.headTurn??0);
  const nearby=stationPeopleInBounds(p,p.x,p.z,p.x,p.z,range);
  const candidates=[];
  for(const neighbor of nearby){
    const person=neighbor.person??neighbor;
    if(person===p || neighbor.item && neighbor.item.counterId===item.counterId && person.side===p.side &&
      ["walk","queue","service"].includes(neighbor.item.state))continue;
    const dx=neighbor.x-p.x,dz=neighbor.z-p.z,distance=Math.hypot(dx,dz);
    if(distance>range || distance>.84*stationMeters &&
      -dx*Math.sin(facing)-dz*Math.cos(facing)<-.36*distance)continue;
    candidates.push({neighbor,person,distance});
  }
  candidates.sort((a,b)=>a.distance-b.distance);
  const memory=item.queueTraffic??=new Map();
  for(const {neighbor,person} of candidates.slice(0,12)){
    const {x,z}=neighbor;
    if(!stationCueVisible(p,p,{x,z,height:(person.height??1.65*stationMeters)*.79},nearby,person))continue;
    const motion=stationSeenMotion(person,now);
    const {x:vx,z:vz}=motion?gateStationVector(person.station?.lane??person.queuedIn?.lane,motion.x,motion.z):{x:0,z:0};
    memory.set(person,{x,z,vx,vz,at:now,gap:stationBodyClearance(p,person)});
  }
  for(const [person,path] of memory)if(now-path.at>1200)memory.delete(person);
  return [...memory.values()];
}

function counterQueueTrafficCost(point,traffic,now){
  let cost=0;
  for(const {x,z,vx,vz,at,gap} of traffic){
    const age=(now-at)/1000,dx=point.x-x,dz=point.z-z,speedSq=vx*vx+vz*vz;
    const moving=speedSq>(.20*stationMeters)**2;
    const along=moving?clamp((dx*vx+dz*vz)/speedSq,age,age+1.55):0;
    const clear=gap+(moving?.24:.07)*stationMeters;
    const intrusion=1-Math.hypot(dx-along*vx,dz-along*vz)/clear;
    if(intrusion>0)cost+=(moving?1.8:1.1)*stationMeters*intrusion*(1-age/1.4);
  }
  return cost;
}

function observeStationGate(station,p,now,origin=null){
  const {lane}=station,side=p.side,direction=side==="tx"?1:-1;
  const memory=p.gateObservations??=new Map();
  const previous=memory.get(lane.id);
  const position=origin??stationPassengerScenePoint(p);
  const local=gateRelativePoint(lane,position.x,position.z);
  const lateral=Math.abs(local.z);
  const looking=now<(p.routeLookUntil??0);
  const scanning=p.routeStrategy==="inspect" || looking;
  const distracted=p.phoneBrowsing && (p.phoneLook??1)>.45 && !p.cardHeld && !p.magneticReach;
  const range=(Math.max(.48,local.x*direction-.48)*.92+(scanning?.68:.29))*(distracted?.71:1);
  const remembered=previous && now-previous.at<2200?previous:null;
  // After an unsuccessful glance, look farther along the bank on each
  // review. A distant lane still needs an unobstructed view of its sign.
  const wider=lateral>range;
  if(wider){
    if(!looking || !memory.get(p.gateIntent?.laneId)?.fault)return remembered;
    const waited=now-(p.gateIntent?.blockedSince??now);
    if(lateral>range+Math.min(10,waited*.0014)*stationMeters)return remembered;
  }
  const notice=(p.reactionMs??400)*(distracted?1.55:1);
  if(previous && now-previous.at<notice)return previous;

  // Observe the route sign and the motion of bodies in the approach. The
  // sign adapter is also used to draw the cabinet's external indicators.
  const visible=other=>stationCueVisible(p,position,{...gateLocalPoint(lane,other.x,other.z),
    height:(other.height??1.65*stationMeters)*.83},null,other);
  const seesSign=[-1,1].some(hand=>stationCueVisible(p,position,
    {...gateLocalPoint(lane,direction*.55,hand*(lane.width/2+.05*stationMeters)),height:.76*stationMeters}));
  if(wider && !seesSign)return remembered;
  const sign=seesSign?gateIndicatorState(now,lane,side,"led"):now-(previous?.signAt??-Infinity)<2200?previous.sign:null;
  const stopSince=sign==="stop"?(previous?.stopSince??now):null;
  const readerLight=seesSign?gateIndicatorState(now,lane,side,"ic"):null;
  const people=[...station.queues[side],...station.actors].filter(other=>other!==p &&
    other.x*direction>-.12 && other.x*direction<1.48 && Math.abs(other.z-local.z)<range && visible(other));
  const atReader=people.find(other=>other.x*direction>.02 && other.x*direction<.69);
  const stopped=atReader && Math.abs(stationSeenVelocity(atReader,now))<.035;
  const heldSince=stopped?(previous?.stoppedPerson===atReader?previous.heldSince:now):null;
  const player=stationaryStationPlayer(station,now);
  const playerBlocking=player && player.x*direction>=0 && player.x*direction<stationApronClearance && inLane(player.z,lane) && visible(player);
  if(!seesSign && !people.length && !playerBlocking)return remembered;
  // Estimate headway from successive observations, not ticket types or
  // hidden service times. A line that just started takes time to recover.
  let speedSum=0,approaching=0,returning=false;
  for(const person of people){
    const speed=-stationSeenVelocity(person,now)*direction;
    if(speed<-.08)returning=true;
    if(speed>.08)approaching++;
    speedSum+=Math.max(0,speed);
  }
  const speed=speedSum/Math.max(1,people.length);
  const interval=clamp(.72*stationMeters/Math.max(.24*stationMeters,speed),.62,2.65);
  const memoryWeight=remembered?.headway && people.length?Math.exp(-(now-previous.at)/900):0;
  const headway=interval+memoryWeight*((previous?.headway??interval)-interval);
  // A brief stop sign while a passenger reaches for their ticket is
  // common. Compare it with observed flow before abandoning the line.
  const lastFlow=approaching?now:remembered?.lastFlow;
  const movingLine=lastFlow!=null && now-lastFlow<2200;
  const fault=sign==="stop" && (readerLight==="red" || now-stopSince>=(movingLine?2100:550));
  const cue={at:now,sign,stopSince,fault,lastFlow,signAt:seesSign?now:previous?.signAt,count:people.length,
    headway,flow:approaching>0,
    stoppedPerson:stopped?atReader:null,heldSince,playerBlocking:!!playerBlocking,
    returning,
    blocked:sign==="stop" || !!playerBlocking || heldSince!=null && now-heldSince>=900};
  memory.set(lane.id,cue);
  return cue;
}

function stationRouteCost(station,p,worldZ,now,origin=null,cue=observeStationGate(station,p,now,origin)){
  const {lane}=station;
  const from=origin??stationPassengerScenePoint(p);
  const mouth=gateLocalPoint(lane,p.side==="tx"?.63:-.63,0);
  const distance=Math.hypot(mouth.x-from.x,mouth.z-worldZ)/Math.max(.25,p.speed);
  // Only the queue that is still likely to be there on arrival matters.
  const headway=cue?.headway??1.15;
  const delay=Math.max(0,(cue?.count??0)*headway-(cue?.flow?distance*.75:0))+
    (cue?.returning?.8:0)+(cue?.heldSince!=null?Math.min(3,(now-cue.heldSince)/1000):0);
  const luggage=p.seated?20:p.baggage==="stroller"?10:p.largeCase?3:p.baggage==="suitcase"?.7:0;
  const base=(cue?.fault?15:cue?.blocked?6.5:0)+(laneWidthKind(lane)==="standard"?luggage:0);
  switch(p.routeStrategy){
    case "habit":return base+distance*.56+delay*.46+Math.abs(mouth.z-p.exitZ)*1.4;
    case "follow":return base+distance+Math.max(0,delay-2.3)*.92-(cue?.flow?1.45:0);
    case "inspect":return base+distance*.68+delay*1.26+(cue?0:1.2);
    default:return base+distance*1.4+delay*(p.hurry?.90:.54);
  }
}

function chooseStationApproach(choices,p,origin,now,approaching){
  const seen=choices.map(station=>({station,cue:observeStationGate(station,p,now,origin)}));
  const visible=seen.filter(({cue})=>cue);
  const moving=visible.filter(({cue})=>!cue.blocked);
  const unblocked=seen.filter(({cue})=>!cue?.blocked);
  // People heading for a reader can fill the approach well before
  // the first one actually joins its queue.
  const projected=({station,cue})=>(approaching?.get(station.lane.id)??0)+(cue?.count??station.queues[p.side].length);
  const open=moving.length?moving:unblocked.length?unblocked:seen;
  const options=approaching && unblocked.length && open.every(choice=>projected(choice)>1)?unblocked:open;
  if(!options.length)return null;
  if(p.routeStrategy==="habit"){
    p.habitualGate??=choices.reduce((best,station)=>
      Math.abs(station.lane.offset-p.exitZ)<Math.abs(best.lane.offset-p.exitZ)?station:best).lane.id;
    const familiar=visible.find(option=>option.station.lane.id===p.habitualGate && !option.cue.blocked && projected(option)<3);
    if(familiar)return familiar.station;
  }
  if(p.routeStrategy==="follow"){
    const moving=visible.filter(option=>option.cue.flow && !option.cue.blocked && projected(option)<=2);
    if(moving.length)return moving.reduce((best,option)=>
      Math.abs(option.station.lane.offset-origin.z)<Math.abs(best.station.lane.offset-origin.z)?option:best).station;
  }
  let best=null,minimum=Infinity;
  for(const {station,cue} of options){
    const demand=approaching?.get(station.lane.id)??0;
    const cost=stationRouteCost(station,p,origin.z,now,origin,cue)+demand*clamp(cue?.headway??1.3,.92,1.75);
    if(cost<minimum){minimum=cost;best=station;}
  }
  return best;
}

const stationLaneObstructed=(station,p,now)=>observeStationGate(station,p,now)?.blocked===true;
const stationRouteChangeCost=p=>p.routeStrategy==="habit"?3.6:p.routeStrategy==="follow"?2.5:p.routeStrategy==="inspect"?1.2:1.8;

function stationGateDecision(station,p,now,{atMouth=false,settled=false,unreachable}={}){
  const {lane}=station;
  const origin=stationPassengerScenePoint(p);
  const direction=p.side==="tx"?1:-1;
  const local=gateRelativePoint(lane,origin.x,origin.z);
  if(p.gateIntent?.laneId!==lane.id)p.gateIntent={laneId:lane.id};
  const intent=p.gateIntent;
  if(stationFareCommitted(lane,p)){
    intent.blockedSince=null;
    return {action:"continue"};
  }
  if(atMouth && observedStationRetreat(p,station,now)){
    intent.blockedSince=null;
    return {action:"yield"};
  }
  const cue=observeStationGate(station,p,now,origin);
  // Someone walking back through the line is a reason to make room. A
  // stationary crowd or a red sign needs sustained evidence before switching.
  const recovering=cue?.returning || !cue?.playerBlocking && cue?.flow && !cue?.blocked && cue.headway<1.75;
  const blocked=cue?.fault || cue?.blocked && !cue.returning && (!atMouth || cue.playerBlocking);
  const crowded=!atMouth && cue?.count>=2 && !recovering;
  if(blocked || crowded)intent.blockedSince??=now;
  else intent.blockedSince=null;
  const action=blocked || crowded || cue?.returning?"wait":"continue";
  const decision={action,fault:cue?.fault};
  const leader=p.familyParent??p.assists;
  const boundToLeader=leader && !leader.passed && !leader.clearedGate;
  if(boundToLeader || recovering && !cue?.fault || now<(intent.reviewAt??0) ||
    !cue?.fault && local.x*direction>1.83)
    return decision;
  const reaction=p.reactionMs??400;
  const wait=(cue?.fault?170:blocked?540:2080)*(p.impatience??1)+reaction*.5;
  const sustained=intent.blockedSince!=null && now-intent.blockedSince>=wait;
  const surveying=!blocked && !atMouth && !settled && p.routeStrategy==="inspect" && !intent.surveyed;
  if((!sustained && !surveying) || now-(p.lastTransferAt??-Infinity)<950)return decision;

  intent.surveyed=true;
  intent.reviewAt=now+reaction+300;
  const alternative=stationAlternateRoute(station,p,origin.z,now,unreachable);
  const current=stationRouteCost(station,p,origin.z,now,origin);
  const lookingAt=alternative && gateLocalPoint(alternative.station.lane,0,0);
  const lookSide=lookingAt?Math.sign(gateRelativePoint(lane,lookingAt.x,lookingAt.z).z):p.idleSide??1;
  p.routeGlance={at:now,until:now+reaction+220,angle:-lookSide*direction*.47};
  if(alternative && alternative.cost+stationRouteChangeCost(p)<current)
    return {action:"transfer",station:alternative.station,blocked};
  return decision;
}

function stationBeginFareAttempt(p,now,expectPaper=false,count=0){
  p.readResult=null;
  p.stationMedia={expectPaper,count,waitUntil:Math.max(now,p.cardAt??0)+6800};
  p.loggedTicketWait=false;
  p.fareAdvice=null;
}

function stationFareFeedback(p,result,now,reason=null){
  p.readResult=result;
  const advice=reason==="unfinished"?"tap-again":
    reason==="balance" || reason==="magnetic-shortfall"?"settle":
    reason==="magnetic-jam"?"jam":result==="error" || result==="returned"?"ask":null;
  // The result belongs to the machine. The traveler acts on its own
  // display or announcement after allowing time to notice it.
  if(p.stationMedia)p.stationMedia.cue={result,advice,noticedAt:now+(p.reactionMs??400)*(result==="accepted"?.12:.19)};
  else p.fareAdvice=advice;
}

function stationPerceivedFare(p,now){
  const attempt=p.stationMedia;
  if(!attempt)return p.readResult?{result:p.readResult,advice:p.fareAdvice}:null;
  if(attempt.cue)return now>=attempt.cue.noticedAt?attempt.cue:null;
  if(now>=attempt.waitUntil)return {result:"error",advice:"unresponsive"};
  return null;
}

function stationFareRecoveryChoice(p,{atReader=false,settlement=false,assistance=false,alternate=false}={}){
  const {fareAdvice:advice}=p;
  if(atReader)return advice==="tap-again" && p.reaction!=="retry" && !p.retriedHere?"retap":"withdraw";
  if(advice==="settle" && settlement)return "settle";
  if(alternate && !p.retriedReader &&
    (advice==="unresponsive" || advice==="tap-again" && !p.retriedHere) &&
    !(advice==="unresponsive" && assistance && p.stationIncident?.requestedHelp))
    return "retry-other";
  return assistance?"ask":"leave";
}

function stationQueueMotion(p,leader,direction,now){
  const clearance=stationFollowingClearance(p,leader);
  const gap=(p.x-leader.x)*direction-clearance;
  const speed=Math.max(0,-stationSeenVelocity(leader,now)*direction);
  const ownSpeed=Math.max(0,-stationSeenVelocity(p,now)*direction);
  const pace=stationFollowingPace(p,leader,gap,speed,ownSpeed,clearance,now,"queueFollow");
  const advance=Math.max(0,Math.min(.48,gap-.014));
  const offset=p.queueOffset??0;
  const lateral=p.merging?Math.min(.19,p.queueFollow.z+.13):.58*p.queueFollow.z+.42*offset;
  return {x:p.x-direction*advance,z:lateral,pace};
}

function stationFollowingPace(p,leader,gap,speed,ownSpeed,clearance,now,memory){
  const distracted=(p.phoneLook??0)>.35 && !p.cardHeld;
  const interval=(p.reactionMs??400)*(distracted?1.48:1);
  let seen=p[memory];
  if(seen?.person!==leader || now>=seen.until){
    seen=p[memory]={person:leader,speed,gap,z:leader.z,until:now+interval};
  }
  const followingGap=clearance*(p.familyParent===leader?.08:.19*(p.figure?.spacing??1))+Math.min(.12,seen.speed*interval/1000);
  const closing=ownSpeed-speed;
  // The observed pace drives following. Actual clearance caps the next step
  // when a person stops before the next look at the queue.
  const timeToContact=closing>.02?Math.max(0,gap)/closing:Infinity;
  const brake=timeToContact<.26?Math.max(0,closing):0;
  return clamp((seen.speed+(seen.gap-followingGap)*2.5-brake)/Math.max(.05,p.speed),0,1);
}

// Closest approach in the observer's forward / lateral frame.
function stationCrossingForecast(ahead,lateral,closing,cross,clearance,horizon){
  if(closing<=0 || Math.abs(cross)<.12*stationMeters && closing<1.35*stationMeters)return null;
  const time=(ahead*closing-lateral*cross)/(closing*closing+cross*cross);
  if(time<=0 || time>horizon)return null;
  const miss=lateral+cross*time;
  if(Math.hypot(ahead-closing*time,miss)>clearance*1.18)return null;
  return {time,miss,crossing:Math.abs(cross)>closing*.5};
}

function stationSteeringStep(p,dx,dz,distance,elapsed,pace,stopAtGoal,inHall,adjustingPost=false){
  const motion=p.hallMotion,backing=stationBackingUp(p);
  const target=Math.atan2(dx,dz);
  const moving=!backing && motion && !(p.passContact?.until>stationTime) && stationTime-motion.at<130 && Math.hypot(motion.x,motion.z)>.06;
  // A short sideways adjustment does not warrant turning the whole body.
  // Keep the torso facing the task and let the gait use the actual foot path.
  const lateral=Math.abs(dx*Math.cos(p.facing)-dz*Math.sin(p.facing));
  const sideStep=adjustingPost || (p.npcMotion && !p.seated && !p.running && !backing && stopAtGoal &&
    distance<.46*stationMeters && lateral>.74*distance && (p.moveSpeed??0)<.72*stationMeters);
  p.sideStep=sideStep;
  const turningBack=inHall && !backing && !moving && p.npcMotion && distance>.55*stationMeters &&
    Math.abs(angleDifference(target+Math.PI,p.facing))>1.65;
  const bearing=p.steeringTurn??(moving?Math.atan2(motion.x,motion.z):turningBack?p.facing+Math.PI:target);
  const turn=angleDifference(target,bearing);
  const turnRate=p.seated?3.8:p.stationRole?4.4:p.figure?.turnRate??5.8;
  // Backtracking calls for a planted turn. Small repositioning beside a reader
  // can use a side step, with the body following the original heading.
  const pivoting=!sideStep && (turningBack || p.steeringTurn!=null || moving && distance>.12 && Math.abs(turn)>1.30) && Math.abs(turn)>.42;
  const heading=sideStep?target:pivoting || distance>.12 && Math.abs(turn)<1.30?
    bearing+clamp(turn,-turnRate*elapsed,turnRate*elapsed):target;
  const acceleration=p.seated?1.12:p.forcedPass && p.phase==="push"?3.5:p.running?1.85:1.55;
  const braking=p.seated?1.46:1.95;
  const approach=stopAtGoal?Math.sqrt(2*braking*distance):Infinity;
  const precision=adjustingPost && p.fenceMotion?Math.min(.84*stationMeters,.26*stationMeters+distance*4):
    sideStep?Math.min(.50*stationMeters,.095*stationMeters+distance*2.35):Infinity;
  const desired=pivoting?0:Math.min(p.speed*pace,approach,precision);
  const previous=p.moveSpeed??0;
  p.moveSpeed=previous+clamp(desired-previous,-braking*elapsed,acceleration*elapsed);
  p.steeringTurn=pivoting?heading:null;
  if(pivoting){
    const step=Math.min(distance,p.moveSpeed*elapsed);
    p.lookTarget=clamp(turn*.5,-.7,.7);
    p.facing+=angleDifference(heading+Math.PI,p.facing)*Math.min(1,elapsed*12);
    return [p.x+Math.sin(bearing)*step,p.z+Math.cos(bearing)*step];
  }
  const step=Math.min(distance,p.moveSpeed*elapsed);
  p.lookTarget=backing || adjustingPost?0:clamp(angleDifference(target+Math.PI,p.facing)*.34,-.46,.46);
  return [p.x+Math.sin(heading)*step,p.z+Math.cos(heading)*step];
}
