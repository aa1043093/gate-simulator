let stationParty=null, stationPartyDue=null, stationPublicWitness=null;
let stationPartyRequest=null,lastStationPartyDoor=null;
const stationPartyClearances=new Map();
let stationExtrasSeed=typeof crypto!=="undefined" && crypto.getRandomValues?
  crypto.getRandomValues(new Uint32Array(1))[0]:Date.now()>>>0;

function stationExtrasRandom(){
  stationExtrasSeed=Math.imul(stationExtrasSeed^0x9e3779b9,1664525)+1013904223>>>0;
  return stationExtrasSeed/4294967296;
}

function* stationPartyRoutes(side){
  const direction=side==="tx"?1:-1;
  const sets=stationPartyDoorSets(stationFixtures).filter(stationPartyRouteEnabled);
  const probe={height:1.73*stationMeters},obstacles=stationCabinetObstacles(probe);
  // Alternate equally suitable routes. A waiting or closing group retains
  // ownership of every leaf of the same crossing, in either direction.
  const previous=sets.findIndex(line=>line.doors[0].id===lastStationPartyDoor);
  if(previous>=0)sets.push(...sets.splice(0,previous+1));
  for(const line of sets){
    const {c,s,lo,hi}=line;
    if(Math.abs(c)<.60)continue;
    const sign=direction*Math.sign(c),key=line.doors[0].id;
    const doors=line.doors.map(({id,door,along})=>{
      const gate=stationFenceDoorState(id);
      const from=direction*Math.sign(stationFixturePose(door)[0]);
      const openAngle=stationFenceOpenAngle(id,door,from);
      return {id,door,along,from,gate,openAngle};
    }).sort((a,b)=>(b.along-a.along)*sign);
    if(doors.some(({gate,openAngle})=>!openAngle || gate.remote ||
      gate.motion && gate.motion.actor!==stationPartyClearances.get(key)?.operator))continue;
    const {id,door}=doors[0];
    const mid=(doors[0].along+doors.at(-1).along)/2,u=(lo+hi)/2;
    const x=c*mid+s*u,z=-s*mid+c*u;
    const point=(a,b)=>({x:x+c*sign*a+s*b,z:z-s*sign*a+c*b});
    const axis=[c,s,x,z];
    const half=(hi-lo)/2;
    const extent=Math.max(...doors.map(entry=>Math.abs(entry.along-mid)+(entry.door.length+.06)*stationMeters));
    for(const offset of [0,half*.32,-half*.32]){
      const approach=point(extent+.20,offset),exit=point(-extent-.24,offset);
      if(stationZoneAt(approach.x,approach.z)!==side || stationZoneAt(exit.x,exit.z)!==oppositeSide(side) ||
        !stationClearSegment(approach.x,approach.z,exit.x,exit.z,obstacles))continue;
      yield {id,key,door,doors,axis,point:(x,z)=>point(x,z+offset),routeOffset:offset,half,extent};
    }
  }
  // Rank physical ends in each bank, including neighbouring gates facing
  // the other way. A rotated bank need not follow the lane numbering.
  const stations=[...stationTraffic.values()];
  const centers=stations.map(({lane})=>gateLocalPoint(lane,0,0));
  const eligible=[];
  for(const station of stations){
    const {lane,actors}=station;
    if(!stationLaneDirection(lane,side) || lane.pendingMode!=null)continue;
    let left=0,right=0;
    for(const center of centers){
      const {x,z}=gateRelativePoint(lane,center.x,center.z);
      if(Math.abs(x)>.5)continue;
      if(z<-.01)left++;
      if(z>.01)right++;
    }
    eligible.push({station,depth:Math.min(left,right),busy:laneDetectionChangeBusy(lane) || actors.length>0});
  }
  eligible.sort((a,b)=>Number(a.busy)-Number(b.busy) || a.depth-b.depth ||
    a.station.actors.length-b.station.actors.length || b.station.lane.width-a.station.lane.width);
  for(const {station} of eligible){
    const {lane}=station;
    yield {lane,station,point:(x,z)=>gateLocalPoint(lane,x*direction,z),half:lane.width/2,extent:.70};
  }
}

const stationPartyRouteKey=group=>group.key??group.lane;

function planStationPartyRoute(side,total,excluded=null,minimum=1){
  const dir=side==="tx"?1:-1;
  for(const route of stationPartyRoutes(side)){
    if(stationPartyRouteKey(route)===excluded)continue;
    const plan={...route,side,total,dir};
    if(!stationPartyChannels(plan,true).length)continue;
    const queuePath=stationPartyQueuePath(plan);
    if(queuePath.length>=Math.max(1,minimum))return {...plan,queuePath};
  }
  return null;
}

const stationPartyProfiles={
  school:{label:"修学旅行",member:"生徒",leader:"引率",figures:["schoolChild","schoolChild"],bags:["pack","pack","pack",""],clothes:["blazer","blazer","polo"]},
  sightseeing:{label:"観光ツアー",member:"参加者",leader:"案内役",figures:["man","woman","olderMan","olderWoman"],bags:["pack","suitcase","shoulder",""],clothes:["fieldJacket","cardigan","shirt","nylon","coat"]},
  preschool:{label:"園児の遠足",member:"園児",leader:"引率",figures:["preschool"],bags:["pack","pack",""],clothes:["tee","sweatshirt","hoodie","polo"]},
  sports:{label:"スポーツ遠征",member:"選手",leader:"引率",figures:["man","woman","schoolChild"],bags:["duffel","pack","duffel","suitcase"],clothes:["nylon","hoodie","sweatshirt","polo"]},
};

function readStationPartySize(type,random){
  if(random){
    const typical={school:120,sightseeing:34,preschool:26,sports:45}[type]??34;
    const scale=Math.exp((stationExtrasRandom()+stationExtrasRandom()+stationExtrasRandom()-1.5)*1.55);
    const members=clamp(Math.round(typical*scale),3,500);
    const leaders=Math.max(1,Math.ceil(members/(type==="preschool"?9:type==="school"?24:35)));
    return {members,leaders};
  }
  const fields=["count","leaders"].map(key=>byId("station-group-"+key));
  if(fields.some(field=>!field.checkValidity() || !Number.isInteger(field.valueAsNumber)))return null;
  return {members:fields[0].valueAsNumber,leaders:fields[1].valueAsNumber};
}

function beginStationParty(side,manual=false,random=!manual){
  const status=byId("station-group-status");
  if(stationPartyRequest || (stationParty && !manual)){
    if(manual)status.textContent="次の団体は到着待ちです。";
    return false;
  }
  const type=byId("station-group-type").value;
  const profile=stationPartyProfiles[type]??stationPartyProfiles.school;
  const size=readStationPartySize(type,random);
  if(!size){status.textContent="参加者は1〜500人、引率・案内役は0〜50人の整数を指定してください。";return false;}
  const request={side,profile,size,manual};
  if(stationParty){
    stationPartyRequest=request;
    status.textContent=profile.label+"の団体を次の到着に追加しました。";
    return true;
  }
  return startStationPartyRequest(request);
}

function startStationPartyRequest({side,profile,size,manual}){
  const status=byId("station-group-status");
  if(!stationTraffic.size){
    if(!manual || !ensureStationRuntime())return false;
    stationOperating=true;
    startStationSoundscape();
  }
  const {members}=size;
  const total=members+size.leaders;
  const preferred=side==="either"?(stationExtrasRandom()<.5?"tx":"rx"):side;
  const route=planStationPartyRoute(preferred,total)??(side==="either"?planStationPartyRoute(oppositeSide(preferred),total):null);
  if(!route){if(manual)status.textContent="団体が並んで通れる扉・通路がありません。";return false;}
  side=route.side;
  const leaderOrder=new Set(Array.from({length:size.leaders},(_,i)=>
    Math.round(i*(total-1)/Math.max(1,size.leaders-1))));
  const intruderAt=total>=5 && stationExtrasRandom()<.075?Math.floor(total*.5):null;
  const now=stationTime??performance.now();
  const group={...route,profile,leaderOrder,spawned:0,crossed:0,intruderAt,live:new Set(),waitingAt:now,
    open:false,next:now,queue:[],cohortLeft:0};
  stationParty=group;
  reserveStationPartyRoute(group);
  const guides=size.leaders?"、"+profile.leader+size.leaders+"人":"";
  status.textContent=profile.label+"の団体が到着します（"+profile.member+members+"人"+guides+"）。";
  logEvent("団体通行","団体が到着",{side,type:profile.label,members,leaders:size.leaders});
  schedule();
  return true;
}

function clearStationPartyRoute(group){
  if(group.lane)delete group.lane.stationGroupReserved;
  if(group.lane)delete group.lane.stationGroupOpening;
  releasePartyHandles(group);
  const operator=group.operator;
  if(operator?.partyDoorDuty===group){
    operator.partyDoorDuty=null;
    operator.returning=true;
    operator.returnSince=stationTime;
  }
}

function cancelStationParty(){
  lastStationPartyDoor=null;
  if(stationParty)clearStationPartyRoute(stationParty);
  for(const group of stationPartyClearances.values())clearStationPartyRoute(group);
  stationPartyClearances.clear();
  stationParty=null;
  stationPartyRequest=null;
}

function reserveStationPartyRoute(group){
  const key=stationPartyRouteKey(group);
  if(group.key)lastStationPartyDoor=group.key;
  const previous=stationPartyClearances.get(key);
  if(previous){
    stationPartyClearances.delete(key);
    previous.clearing=false;
    if(group.doors && previous.doors){
      group.operator=previous.operator;
      group.openedDoor=previous.openedDoor;
      if(group.operator?.partyDoorDuty===previous)group.operator.partyDoorDuty=group;
      const operator=stationDestinations.find(item=>item.party===previous && item.p===previous.operator);
      if(operator)operator.party=group;
      releasePartyHandles(previous);
    }else if(group.lane){
      group.open=!!group.lane.stationGroupOpening;
    }
  }
  if(group.lane)group.lane.stationGroupReserved=true;
}

function partyRouteRemoved(group){
  return group.doors?.some(({id,door})=>stationFixtures[id]!==door) ||
    group.lane && stationTraffic.get(group.lane.id)!==group.station;
}
function releasePartyHandles(group){
  for(const {gate} of group.doors??[]){
    if(gate.motion && gate.motion.actor===group.operator)releaseStationFenceMotion(gate);
  }
}
function retireStationPartyRoute(group){
  if(group.lane){
    delete group.lane.stationGroupReserved;
    if(!group.lane.stationGroupOpening)return;
  }else{
    releasePartyHandles(group);
    if(!group.operator || !group.doors.some(({gate})=>gate.angle && gate.authorized))return;
    // Close the far leaf first and come back to the operator's side.
    const {x,z}=group.operator;
    const entrySide=stationPartyLocal(group,x,z).along>0;
    group.closeOrder=entrySide?[...group.doors].reverse():group.doors;
    group.openedDoor=true;
  }
  group.clearing=true;
  stationPartyClearances.set(stationPartyRouteKey(group),group);
}

function stepStationPartyClearances(){
  for(const [key,group] of stationPartyClearances){
    const discard=()=>{
      clearStationPartyRoute(group);
      group.clearing=false;
      stationPartyClearances.delete(key);
    };
    if(partyRouteRemoved(group)){discard();continue;}
    if(group.doors?.some(({gate})=>gate.motion || gate.remote))continue;
    const next=group.closeOrder?.find(({gate})=>gate.angle && gate.authorized);
    if(group.doors && !next){discard();continue;}
    if(stationPartyOccupiesAperture(group,group.operator))continue;
    if(!next){discard();continue;}
    const operator=group.operator;
    if(operator && !operator.stationHeldBy && (!operator.stationRole || stationStaffPausedAt==null))
      setStationFenceDoor(next.id,false,operator,true);
  }
}

function finishStationParty(group,complete){
  stationParty=null;
  retireStationPartyRoute(group);
  byId("station-group-status").textContent=complete?"団体の通行が完了しました。":
    "団体の通行を見合わせました。";
  logEvent("団体通行",complete?"団体が通過":"通行を見合わせ",{side:group.side,crossed:group.crossed});
}

// A change in detection or a shut fence must wait for the aperture to clear.
function stationPartyOccupiesAperture(group,except=null){
  const center=group.point(0,0);
  return stationPeopleInBounds(null,center.x,center.z,center.x,center.z,group.extent+group.half+.18)
    .some(entry=>{
      if((entry.person??entry)===except)return false;
      const {along,lateral}=stationPartyLocal(group,entry.x,entry.z);
      return Math.abs(along)<group.extent+.08 && Math.abs(lateral)<group.half+.025;
    });
}
function stationPartyLocal(group,x,z){
  if(group.lane){
    const point=gateRelativePoint(group.lane,x,z);
    return {along:point.x*group.dir,lateral:point.z};
  }
  const [c,s,dx,dz]=group.axis;
  return {along:(c*(x-dx)-s*(z-dz))*group.dir*Math.sign(c),lateral:s*(x-dx)+c*(z-dz)};
}

function stationPartyFlowClear(group,p,x=p.x,z=p.z){
  const scale=stationMeters;
  const clearance=stationWalkingRadius(p)+.27*scale;
  const head=group.queuePath[0];
  const awayFrom=(a,b)=>{
    const dx=b.x-a.x,dz=b.z-a.z;
    const t=clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz),0,1);
    return Math.hypot(x-a.x-t*dx,z-a.z-t*dz)>clearance;
  };
  const channels=group.channels??stationPartyChannels(group);
  return channels.every(channel=>awayFrom(channel.exit,channel.waiting) && (!head || awayFrom(channel.entry,head)));
}

function stepStationPartySupervisor(group,p,now,elapsed){
  if(p.partyPost?.group!==group)p.partyPost={group,point:null,reviewAt:now};
  const post=p.partyPost;
  const position=stationPartyLocal(group,p.x,p.z);
  const side=position.along>=0?1:-1;
  const zone=side>0?group.side:oppositeSide(group.side);
  const scale=stationMeters;
  const flowClear=stationPartyFlowClear(group,p);
  if(!flowClear)post.settled=false;
  if(!post.settled && now>=post.reviewAt){
    const obstacles=stationFencePathObstacles(p);
    const mouths=stationQueuePortalMouths({side,height:p.height});
    const {depth,lateral:[low,high]}=liveStationWorldBounds();
    const choices=[];
    for(const ahead of [.32,.69,1.15,1.75]){
      for(const across of [.34,.65,1.05,1.50]){
        for(const sign of [-1,1]){
          choices.push(group.point(side*(group.extent+ahead*scale),sign*(group.half+across*scale)));
        }
      }
    }
    const people=stationPeopleInBounds(p,p.x,p.z,p.x,p.z,2.5*scale);
    choices.sort((a,b)=>Math.hypot(a.x-p.x,a.z-p.z)-Math.hypot(b.x-p.x,b.z-p.z));
    for(const across of [0,-.55,.55])
      choices.push(group.point(side*(group.extent+1.62*scale),across*scale));
    const usable=point=>Math.abs(point.x)<depth-.14*scale && point.z>low+.14*scale && point.z<high-.14*scale &&
      stationZoneAt(point.x,point.z)===zone && stationPartyFlowClear(group,p,point.x,point.z) &&
      stationClearSegment(point.x,point.z,point.x,point.z,mouths) &&
      people.every(({x,z,person})=>Math.hypot(x-point.x,z-point.z)>stationBodyClearance(p,person??p)) &&
      stationHallWaypoint({x:p.x,z:p.z},point.x,point.z,obstacles);
    if(p.stationRole && p.home)choices.push(p.home);
    post.point=choices.find(usable)??null;
    post.reviewAt=now+1600;
  }
  const point=post.point;
  if(point && Math.hypot(point.x-p.x,point.z-p.z)>.09*scale
     && !post.settled){
    stationPartyWalk(group,p,point,elapsed);
  }else{
    post.settled=flowClear;
    const door=group.point(0,0);
    stationStaffFace(p,door.x,door.z,elapsed);
    advancePassengerGait(p,0,elapsed);
  }
}

function stationPartyQueuePath(group){
  const scale=stationMeters,{depth,lateral:[low,high]}=liveStationWorldBounds();
  const probe={side:group.side,height:1.73*scale};
  const obstacles=[...stationNavigationObstacles(probe),...stationQueuePortalMouths(probe)];
  const entry=group.point(group.extent+.16,0);
  const clear=(from,to)=>Math.abs(to.x)<depth-.21 && to.z>low+.20 && to.z<high-.20 &&
    stationPartyLocal(group,to.x,to.z).along>group.extent+.12 &&
    stationZoneAt(to.x,to.z)===group.side && stationClearSegment(from.x,from.z,to.x,to.z,obstacles);
  let head=null;
  for(const distance of [1.04,.84,.65]){
    const options=[0,-.33,.33,-.61,.61]
      .map(lateral=>group.point(group.extent+.16+distance*scale,lateral*scale));
    head=options.find(point=>clear(entry,point));
    if(head)break;
  }
  if(!head)return [];
  let bearing=Math.atan2(head.z-entry.z,head.x-entry.x);
  const points=[{...head,bearing}];
  const preferredTurn=stationExtrasRandom()<.5?-1:1;
  while(points.length<Math.min(group.total+1,45)){
    const tail=points.at(-1);
    const distance=(.53+stationExtrasRandom()*.23)*scale;
    const bend=(stationExtrasRandom()-.5)*.34;
    let next=null,cost=Infinity;
    for(const turn of [bend,0,.30,-.30,.60,-.60,.95,-.95,1.29,-1.29]){
      const direction=bearing+turn;
      const point={x:tail.x+Math.cos(direction)*distance,z:tail.z+Math.sin(direction)*distance};
      if(!clear(tail,point) || points.slice(0,-1).some(p=>Math.hypot(p.x-point.x,p.z-point.z)<.66*scale))continue;
      const ahead={x:point.x+Math.cos(direction)*.66*scale,z:point.z+Math.sin(direction)*.66*scale};
      const score=Math.abs(turn-bend)+(clear(point,ahead)?0:.44)+Math.abs(turn)*.10-
        Math.sign(turn)*preferredTurn*.027;
      if(score<cost){cost=score;next={...point,bearing:direction};}
    }
    if(!next)break;
    bearing=next.bearing;
    points.push(next);
  }
  return points;
}

function stationPartyChannels(group,planned=false){
  const scale=stationMeters;
  const obstacles=stationCabinetObstacles({height:1.73*scale});
  const leaves=(group.doors??[]).map(part=>stationFenceLeafObstacle(part.id,part.door,.28*scale,
    planned?part.openAngle:part.gate.angle));
  const clear=lateral=>{
    const a=group.point(group.extent+.16,lateral),b=group.point(-group.extent-.25,lateral);
    return Math.abs(lateral+(group.routeOffset??0))+.23*scale<group.half &&
      stationClearSegment(a.x,a.z,b.x,b.z,obstacles) &&
      stationClearSegment(a.x,a.z,b.x,b.z,leaves);
  };
  const wide=group.half>.56*scale && [[-.25,.25],[-.17,.33],[-.33,.17]]
    .map(pair=>pair.map(offset=>offset*scale)).find(pair=>pair.every(clear));
  const center=[0,.12,-.12,.24,-.24].map(offset=>offset*scale).find(clear);
  return (wide||(center===undefined?[]:[center])).map(lateral=>({lateral,entrants:[],
    entry:group.point(group.extent+.16,lateral),
    waiting:group.point(group.extent+.16+.62*scale,lateral),
    exit:group.point(-group.extent-.25,lateral)}));
}

function stationPartyEntry(group,now){
  if(group.doors?.some(({gate,openAngle})=>gate.remote || gate.motion || gate.angle!==openAngle)){
    group.open=false;
    group.waitingAt=now;
    group.channels=null;
    return;
  }
  const operator=group.operator;
  if(operator && !group.queue.some(item=>item.p===operator) &&
    (operator.stationRole || stationDestinations.some(item=>item.party===group && item.stage==="supervise" && item.p===operator)) &&
    !stationPartyFlowClear(group,operator))return;
  for(const channel of group.channels){
    if(channel.entrants.length>=2)continue;
    const [front]=channel.entrants;
    // Approaching the waiting point must not cut in front of someone who
    // still has to cross the concourse to reach the entrance.
    if(front?.stage==="merge" && Math.hypot(front.p.x-channel.entry.x,front.p.z-channel.entry.z)>.26*stationMeters)continue;
    const candidate=group.queue[0];
    if(!candidate || candidate.readySince==null || now<candidate.readySince+candidate.entryReaction ||
      candidate.p.fenceMotion || candidate.p.stationHeldBy)continue;
    group.queue.shift();
    for(const [index,item] of group.queue.entries()){
      item.queueIndex=index;
      item.readySince=null;
    }
    channel.entrants.push(candidate);
    candidate.channel=channel;
    // A leader who has just opened the second leaf is already in
    // the passage. Never send them back through it to the waiting line.
    const inside=candidate.p===operator && stationPartyLocal(group,operator.x,operator.z).along<group.extent &&
      stationClearSegment(operator.x,operator.z,channel.exit.x,channel.exit.z,stationFencePathObstacles(operator));
    candidate.stage=inside?"cross":"merge";
  }
}

function stationPartyWalk(group,p,point,elapsed,pace=1){
  if(!group.id || !group.open)return walkStationHall(p,point.x,point.z,elapsed,true,pace);
  const obstacles=stationNavigationObstacles(p);
  group.approachObstacles??=new Map();
  if(!group.approachObstacles.has(obstacles))group.approachObstacles.set(obstacles,
    [...obstacles,...group.doors.map(({id,door})=>stationFenceLeafObstacle(id,door,stationWalkingRadius(p)))]);
  return walkStationHallDirect(p,point.x,point.z,elapsed,true,group.approachObstacles.get(obstacles),pace);
}

function nextStationPartyArrival(group){
  const {depth,lateral:[low,high]}=liveStationWorldBounds();
  if(!group.cohortLeft){
    group.cohortLeft=2+Math.floor(stationExtrasRandom()*3);
    group.cohortLateral=(stationExtrasRandom()-.5)*.94*stationMeters;
  }
  const spot=group.queuePath[group.queue.length];
  if(!spot)return null;
  const probe={side:group.side,height:1.68*stationMeters};
  const navigation=stationNavigationObstacles(probe);
  const portals=stationPortalPoints(probe,group.side,true).filter(portal=>
    stationHallWaypoint({x:portal.x,z:portal.z},spot.x,spot.z,navigation));
  if(portals.length){
    const stairs=portals.filter(portal=>portal.kind==="stairs");
    const usable=stairs.length?stairs:portals;
    usable.sort((a,b)=>Math.hypot(a.x-spot.x,a.z-spot.z)-Math.hypot(b.x-spot.x,b.z-spot.z));
    const portal=usable.find(point=>(point.kind!=="elevator" || stationLiftArrivalFits(point.id,stationTime)) &&
      !(point.kind==="stairs" &&
      stationStairAhead(null,point,true)?.portalTrip.stairs.distance<.54) && !stationDestinations.some(item=>!item.done && (
      item.portalTrip?item.portalTrip.arriving && item.portalTrip.portal.id===point.id &&
        stationTime-item.portalTrip.at<850:
        Math.hypot(item.p.x-point.x,item.p.z-point.z)<.43*stationMeters)));
    return portal?{x:portal.x,z:portal.z,portal}:null;
  }
  const x=group.dir*(depth-.19);
  for(const shift of [0,-.44,.44,-.84,.84]){
    const z=clamp(spot.z+group.cohortLateral+(shift+(stationExtrasRandom()-.5)*.28)*stationMeters,low+.18,high-.18);
    if(stationZoneAt(x,z)!==group.side || !stationClearSegment(x,z,x,z,navigation) ||
      stationPeopleInBounds(null,x,z,x,z,.32).some(entry=>Math.hypot(entry.x-x,entry.z-z)<.25))continue;
    if(!stationHallWaypoint({x,z},spot.x,spot.z,navigation))continue;
    return {x,z};
  }
  return null;
}

function replanWaitingStationParty(group,now){
  if(now<(group.reviewRouteAt??0))return;
  group.reviewRouteAt=now+4000;
  const route=planStationPartyRoute(group.side,group.total,stationPartyRouteKey(group),group.queue.length);
  if(!route){
    byId("station-group-status").textContent="通路が空くまで団体が待機しています。";
    return;
  }
  const previous={...group};
  // An operator who is also at the head of the group moves with the queue.
  if(group.queue.some(item=>item.p===group.operator))previous.operator=null;
  else{
    const guide=stationDestinations.find(item=>item.party===group && item.p===group.operator);
    if(guide)guide.party=previous;
  }
  if(previous.operator?.partyDoorDuty===group)previous.operator.partyDoorDuty=previous;
  releasePartyHandles(group);
  retireStationPartyRoute(previous);
  if(!previous.clearing)clearStationPartyRoute(previous);
  for(const field of ["id","door","lane","station","routeOffset","operator","openedDoor","channels",
    "approachObstacles","key","doors","axis","closeOrder","pendingDoor"])delete group[field];
  Object.assign(group,route,{open:false,waitingAt:now,reviewRouteAt:now+4000});
  for(const item of group.queue){
    item.readySince=null;
    item.queueTarget=null;
    item.queueTargetIndex=null;
  }
  reserveStationPartyRoute(group);
  byId("station-group-status").textContent="団体が通れる別の入口へ列を移しています。";
}

function stepStationParty(now){
  stepStationPartyClearances();
  if(!stationParty && stationPartyRequest){
    const request=stationPartyRequest;
    stationPartyRequest=null;
    startStationPartyRequest(request);
  }
  if(stationAccepting && byId("station-group-enabled").checked){
    stationPartyDue??=now+(520+stationExtrasRandom()*900)*1000;
    if(now>=stationPartyDue){
      if(!stationParty)beginStationParty(byId("station-group-side").value);
      stationPartyDue=now+(620+stationExtrasRandom()*1100)*1000;
    }
  }
  const group=stationParty;
  if(!group)return;
  if(partyRouteRemoved(group)){
    finishStationParty(group,false);
    return;
  }
  if(!group.open){
    if(group.id){
      const pending=group.doors.find(({gate,openAngle})=>gate.motion || gate.remote || gate.angle!==openAngle);
      if(!pending){
        group.approachObstacles=null;
        const gate=group.doors[0].gate;
        group.open=true;
        group.openedAt=now;
        if(!group.operator){
          const opener=gate.openedBy;
          const staff=opener && [...stationStaff.values()].includes(opener) && stationStaffAvailable(opener)?opener:
            [...stationStaff.values()].find(person=>stationStaffAvailable(person) && !stationPartyFlowClear(group,person));
          if(staff){
            group.operator=staff;
            staff.partyDoorDuty=group;
          }
        }
        group.openedDoor=gate.authorized && !!group.operator;
        logEvent("団体通行","扉を開けて団体を通す",{fixture:group.id});
      }else if(!pending.gate.motion && !pending.gate.remote && group.live.size){
        const first=group.queue[0]?.readySince!=null?group.queue[0].p:null;
        if(first){
          const nearby=[...stationStaff.values()].filter(staff=>stationStaffAvailable(staff) &&
            stationZoneAt(staff.x,staff.z)===group.side &&
            Math.hypot(staff.x-group.door.x,staff.z-group.door.z)<2.8*stationMeters);
          const operator=(group.operator?.partyDoorDuty===group?group.operator:null)??
            nearby.sort((a,b)=>Math.hypot(a.x-group.door.x,a.z-group.door.z)-
            Math.hypot(b.x-group.door.x,b.z-group.door.z))[0]??
            (first.kind==="adult"?first:group.operator??makeStationPartyDoorGuide(group,first));
          if(setStationFenceDoor(pending.id,true,operator,true,pending.from)){
            if(group.pendingDoor!==pending.id)group.waitingAt=now;
            group.pendingDoor=pending.id;
            group.operator=operator;
            if(operator.stationRole)operator.partyDoorDuty=group;
          }
        }
      }
    }else if(!stationPartyOccupiesAperture(group) && stationLaneDirection(group.lane,group.side) &&
      !laneDetectionChangeBusy(group.lane) && !group.station.actors.length){
      group.lane.stationGroupOpening=true;
      group.open=true;
      logEvent("団体通行","団体通行のため一時的に人間検知を切る",{lane:laneNumber(group.lane)});
    }
    if(!group.open && now-group.waitingAt>20000)replanWaitingStationParty(group,now);
  }
  if(group.open){
    group.channels??=stationPartyChannels(group);
    if(group.channels.length){
      stationPartyEntry(group,now);
      const operator=group.operator;
      if(operator && !group.crossed && !group.channels.some(channel=>channel.entrants.length) &&
        !group.queue.some(item=>item.p===operator) && !stationPartyFlowClear(group,operator) &&
        now-(group.openedAt??group.waitingAt)>22000)replanWaitingStationParty(group,now);
    }
    else{
      group.channels=null;
      replanWaitingStationParty(group,now);
    }
  }
  if(group.spawned<group.total && now>=group.next && !group.cancelSpawning){
    const arrival=nextStationPartyArrival(group);
    if(arrival){
      const {x,z,portal}=arrival;
      const intruder=group.spawned===group.intruderAt;
      const leader=!intruder && group.leaderOrder.has(group.spawned);
      const {profile}=group;
      const pick=choices=>choices[Math.floor(stationExtrasRandom()*choices.length)];
      const figure=leader?pick(["woman","man"]):intruder?"man":pick(profile.figures);
      const p=makeStationActor(group.side,{figure,phone:false,bad:false,magnetic:false,
        baggage:leader?"shoulder":pick(profile.bags),hurry:false});
      Object.assign(p,{x,z,originZ:z,stationPartyPermit:intruder?null:group,stationPartyLeader:leader});
      if(leader)p.clothing=group.spawned===0?"cardigan":"blazer";
      else if(!intruder){
        p.clothing=pick(profile.clothes);
        if(profile===stationPartyProfiles.school)p.outfit=0;
      }
      const item={p,state:"group-visit",party:group,stage:"queue",queueIndex:group.queue.length,
        lateralBias:(stationExtrasRandom()-.5)*.27*stationMeters,
        gap:(.40+stationExtrasRandom()*.20)*stationMeters,entryReaction:90+stationExtrasRandom()*420};
      group.queue.push(item);
      group.live.add(item);
      stationDestinations.push(item);
      if(portal)startStationPortalTrip(item,portal,true,now);
      if(stationPeopleGrid)stationPeopleGrid.dirty=true;
      group.cohortLeft--;
      group.next=now+155+stationExtrasRandom()*225+(group.cohortLeft?0:210+stationExtrasRandom()*360);
      if(intruder)group.intruderAt=null;
      else group.spawned++;
      group.lastArrival=now;
    }else group.next=now+150;
  }
  if(group.spawned<group.total && !group.live.size && now-(group.lastArrival??group.waitingAt)>45000)group.cancelSpawning=true;
  if((group.spawned===group.total || group.cancelSpawning) && !group.live.size){
    finishStationParty(group,group.crossed===group.total);
  }
}

function makeStationPartyDoorGuide(group,first){
  const p=makeStationActor(group.side,{figure:"woman",phone:false,magnetic:false,baggage:"",bad:false});
  const origin=group.point(group.extent+.46,group.half+.48);
  origin.x=group.dir*(liveStationWorldBounds().depth-.21);
  Object.assign(p,origin,{originZ:first.originZ,stationPartyLeader:true,stationPartyPermit:group});
  stationDestinations.push({p,state:"group-visit",party:group,stage:"supervise"});
  if(stationPeopleGrid)stationPeopleGrid.dirty=true;
  return p;
}

function stepStationPartyQueue(item,group,now,elapsed){
  const {p,queueIndex}=item;
  const slot=group.queuePath[queueIndex],scale=stationMeters;
  if(item.queueTargetIndex!==queueIndex){
    const offset={x:slot.x-Math.sin(slot.bearing)*item.lateralBias,z:slot.z+Math.cos(slot.bearing)*item.lateralBias};
    const outside=stationZoneAt(offset.x,offset.z)!==group.side;
    const fits=!outside && stationClearSegment(slot.x,slot.z,offset.x,offset.z,stationNavigationObstacles(p)) &&
      stationClearSegment(slot.x,slot.z,offset.x,offset.z,stationQueuePortalMouths(p));
    item.queueTarget=fits?offset:slot;
    item.queueTargetIndex=queueIndex;
  }
  const target=item.queueTarget;
  const leader=group.queue[queueIndex-1]?.p;
  const remaining=Math.hypot(target.x-p.x,target.z-p.z);
  let destination=target,pace=1;
  if(leader){
    const aligned=remaining<.18*scale;
    const ux=aligned?-Math.cos(slot.bearing):(target.x-p.x)/remaining;
    const uz=aligned?-Math.sin(slot.bearing):(target.z-p.z)/remaining;
    const dx=leader.x-p.x,dz=leader.z-p.z;
    const ahead=dx*ux+dz*uz,lateral=dz*ux-dx*uz;
    const clearance=stationBodyClearance(p,leader);
    if(ahead>0 && Math.abs(lateral)<clearance+.10*scale && ahead<remaining+1.05*scale){
      const along=person=>{
        const velocity=stationSeenMotion(person,now);
        return velocity?Math.max(0,velocity.x*ux+velocity.z*uz):0;
      };
      const gap=ahead-clearance;
      const compression=aligned?Math.min(.15*scale,(item.gap-.27*scale)*.65):0;
      const free=(target.x-p.x)*ux+(target.z-p.z)*uz+compression;
      const stride=Math.max(0,Math.min(free,gap-.025*scale));
      destination={x:p.x+ux*stride,z:p.z+uz*stride};
      pace=stationFollowingPace(p,leader,gap,along(leader),along(p),clearance,now,"partyFollow");
    }
  }
  stationPartyWalk(group,p,destination,elapsed,pace);
  if(Math.hypot(target.x-p.x,target.z-p.z)<.19*scale)item.readySince??=now;
}

function stepStationPartyMember(item,now,elapsed){
  const {p,party:group}=item;
  if(group!==stationParty && !(group.clearing && p===group.operator)){
    const exit=item.stage==="supervise" && (p===group.supervisor || stationPartyLocal(group,p.x,p.z).along<0)?-group.dir:group.dir;
    Object.assign(item,{party:null,state:"depart",preferStairs:true,x:stationApronX(exit,stationDepth-.08),z:p.originZ});
    return;
  }
  if(item.stage==="queue"){
    stepStationPartyQueue(item,group,now,elapsed);
    return;
  }
  if(item.stage==="merge"){
    const {channel}=item,first=channel.entrants[0]===item;
    const target=first?channel.entry:channel.waiting;
    stationPartyWalk(group,p,target,elapsed);
    if(first && Math.hypot(target.x-p.x,target.z-p.z)<.065){
      item.stage="cross";
    }
    return;
  }
  if(item.stage==="cross"){
    const {channel}=item,across=channel.exit;
    const current=stationPartyLocal(group,p.x,p.z);
    if(channel.entrants[0]===item && current.along<group.extent+.16-stationBodyClearance(p,p)*1.25)channel.entrants.shift();
    const nearby=stationPeopleInBounds(p,p.x,p.z,across.x,across.z,.32);
    const obstacles=stationCabinetObstacles(p);
    if(group.doors && (!stationClearSegment(p.x,p.z,across.x,across.z,obstacles) ||
      stationFenceDoorBlocks(p.x,p.z,across.x,across.z,p)))stationPartyWalk(group,p,across,elapsed);
    else if(current.along<-.16*stationMeters)
      walkStationHallDirect(p,across.x,across.z,elapsed,true,obstacles);
    else walkStationActor(p,across.x,across.z,elapsed,false,1,obstacles,0,false,nearby);
    const outside=stationPartyLocal(group,p.x,p.z);
    if(outside.along<=-group.extent-.10*stationMeters){
      if(channel.entrants[0]===item)channel.entrants.shift();
      group.live.delete(item);
      if(p.stationPartyPermit===group)group.crossed++;
      if(p===group.operator || p.stationPartyLeader && !group.supervisor){
        group.supervisor=p;
        item.stage="supervise";
        return;
      }
      item.party=null;
      item.state="depart";
      item.preferStairs=true;
      item.x=stationApronX(-group.dir,stationDepth-.08);
      const [low,high]=liveStationWorldBounds().lateral;
      item.z=clamp(across.z+(p.number%5-2)*.23,low+.12,high-.12);
    }
    return;
  }
  if(item.stage==="supervise"){
    if(!group.id || group.open)stepStationPartySupervisor(group,p,now,elapsed);
    return;
  }

}
function trackStationPartyCrossing(p,x,z,tx,tz,now){
  const group=stationParty;
  if(!group?.open)return false;
  if(p.stationPartyPermit===group)return true;
  const from=stationPartyLocal(group,x,z),to=stationPartyLocal(group,tx,tz);
  const near=Math.abs(to.lateral)<group.half && Math.abs(to.along)<group.extent+.16;
  if(!near)return false;
  const unauthorized=from.along>0 && to.along<=0 && !p.gateTransit?.approved;
  if(unauthorized && stationStaffPausedAt==null){
    const target={x:tx,z:tz};
    const adults=[...stationStaff.values(),...Array.from(group.live,({p})=>p).filter(p=>p.stationPartyLeader)];
    if(group.supervisor)adults.push(group.supervisor);
    const observer=adults.find(person=>stationWitnessView(person,p,target,3.4,.30));
    if(observer){
      const lane=group.lane??activeLane(),incident=noteStationIncident(p,"breach",lane,group.side,now,
        {reason:"group-intrusion",confirmedPassage:true,fence:group.id});
      incident.observer=observer.stationRole?observer:null;
      incident.pursuitUntil=now+30000;
      p.stationPursuit=incident;
      if(!observer.stationRole)showStationSpeech(group.profile.leader+"「そちらの方、うちの団体の方ですか？」",now,observer,p);
      logEvent("団体通行","団体に同行していない旅客の通行を目撃",{traveler:p.number});
    }
  }
  return true;
}

function stationWitnessView(person,suspect,target,range,minimumDot){
  const dx=target.x-person.x,dz=target.z-person.z,distance=Math.hypot(dx,dz);
  const heading=person.facing+(person.headTurn??0);
  return distance<range*stationMeters && -dx*Math.sin(heading)-dz*Math.cos(heading)>distance*minimumDot &&
    stationCrowdOcclusion(person,suspect,target.z,target.x)<2 &&
    stationSightObstacles().every(({shape,height})=>height<person.height*.79 ||
      stationClearSegment(person.x,person.z,target.x,target.z,[shape]));
}

function maybeRecruitStationWitness(suspect,incident,now){
  if(incident.staffUnseen || stationStaffPausedAt!=null || stationPublicWitness || !stationStaff.size ||
    suspect.kind==="child" || stationExtrasRandom()>=.08)return;
  const crossing=stationPassengerScenePoint(suspect);
  const candidates=stationPeopleInBounds(null,crossing.x,crossing.z,crossing.x,crossing.z,2.3*stationMeters);
  const entry=candidates.find(({person,item})=>item && person!==suspect && !person.stationRole && !item.staffTask &&
    ["arrival","depart","exit","walk"].includes(item.state) && !person.seated && person.kind==="adult" &&
    !person.familyChild && !person.familyParent && (person.phoneLook??0)<.25 &&
    stationWitnessView(person,suspect,crossing,2.3,.60));
  if(!entry || stationExtrasRandom()>=.22)return;
  const person=entry.person;
  person.stationWitnessDuty=true;
  stationPublicWitness={person,suspect,incident,at:now,deadline:now+11500,phase:"react"};
}
function releaseStationWitness(){
  const job=stationPublicWitness;
  if(!job)return;
  if(job.suspect.stationHeldBy===job.person)job.suspect.stationHeldBy=null;
  job.person.stationGesture=null;
  job.person.stationWitnessDuty=false;
  stationPublicWitness=null;
}
function stepStationPublicWitness(now,elapsed){
  const job=stationPublicWitness;
  if(!job)return;
  const {person,suspect,incident}=job;
  const entry=stationPeopleGrid?.entries.get(suspect);
  const alreadyAssigned=[...stationStaff.values()].some(staff=>staff.job?.p===suspect);
  if(stationStaffPausedAt!=null || alreadyAssigned || !entry || now>=job.deadline ||
    suspect.stationHeldBy && suspect.stationHeldBy!==person){releaseStationWitness();return;}
  const target=stationPassengerScenePoint(suspect);
  const distance=Math.hypot(person.x-target.x,person.z-target.z);
  if(job.phase==="react"){
    if(now-job.at<620)return;
    showStationSpeech("旅客「すみません、ちょっと待ってください」",now,person,suspect);
    job.phase="approach";
  }
  if(job.phase==="approach"){
    if(distance>.52*stationMeters){
      walkStationHall(person,target.x,target.z,elapsed);
      return;
    }
    if(!stationCanReachTraveler(person,target,.56))return;
    suspect.stationHeldBy=person;
    suspect.moving=false;
    job.phase="waiting";
    showStationSpeech("旅客「駅員さん、すみません。この方の通行を見ていただけますか」",now,person,suspect);
    logEvent("旅客","通行を目撃した旅客が呼び止める",{traveler:suspect.number,witness:person.number});
    return;
  }
  stationStaffFace(person,target.x,target.z,elapsed);
  person.stationGesture={point:[target.x,suspect.height*.72,target.z],weight:.54,grip:false};
  if(!job.staff){
    job.staff=[...stationStaff.values()].filter(staff=>stationStaffAvailable(staff) &&
      Math.hypot(staff.x-target.x,staff.z-target.z)<4.8*stationMeters)
      .sort((a,b)=>Math.hypot(a.x-target.x,a.z-target.z)-Math.hypot(b.x-target.x,b.z-target.z))[0];
  }
  if(!job.staff || !stationStaffAvailable(job.staff)){job.staff=null;return;}
  if(!stationCanReachTraveler(job.staff,target,1.1)){
    job.staff.stationWitnessContact=job;
    return;
  }
  job.handingOff=true;
  incident.observer=job.staff;
  incident.handled=false;
  incident.pursuitUntil=now+24000;
  suspect.stationPursuit=incident;
  dispatchStationStaff(entry.item??null,now,entry.item?null:suspect);
  if([...stationStaff.values()].some(staff=>staff.job?.p===suspect)){
    logEvent("旅客","目撃した旅客を駅員に引き渡す",{traveler:suspect.number,witness:person.number});
    releaseStationWitness();
  }
}

const stationAudioTracks=new Map();
let stationAudioDb=null,stationAudioRunning=false,stationSoundContext=null;

async function openStationAudioLibrary(){
  if(typeof indexedDB==="undefined")return null;
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open("gate-simulator-station-audio",1);
    request.onupgradeneeded=()=>request.result.createObjectStore("tracks",{keyPath:"id"});
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
function stationAudioStorage(mode,action){
  return new Promise((resolve,reject)=>{
    const transaction=stationAudioDb.transaction("tracks",mode);
    const request=action(transaction.objectStore("tracks"));
    transaction.oncomplete=()=>resolve(request.result);
    transaction.onabort=()=>reject(transaction.error);
  });
}
async function saveStationAudio(track,remove=false){
  if(!stationAudioDb)return false;
  try{
    const {id,name,loop,interval,crossfade,volume,enabled,file}=track;
    await stationAudioStorage("readwrite",store=>remove?store.delete(id):store.put({id,name,loop,interval,crossfade,volume,enabled,file}));
    return true;
  }catch{return false;}
}
function stationAudioStatus(text){
  byId("station-audio-status").textContent=text;
}
function createStationAudio(record){
  const {kind,...track}=record;
  track.loop=record.loop??true;
  track.interval=record.interval??0;
  track.crossfade=record.crossfade??0;
  if(kind==="ambient")track.interval=0;
  stationAudioTracks.set(track.id,track);
  return track;
}

function stationAudioContext(){
  const AudioEngine=window.AudioContext??window.webkitAudioContext;
  if(!AudioEngine)return null;
  stationSoundContext??=new AudioEngine();
  if(stationSoundContext.state==="suspended")stationSoundContext.resume().catch(()=>{});
  return stationSoundContext;
}

function disposeStationPlayback(track,key){
  const playback=track[key];
  if(!playback)return;
  track[key]=null;
  clearTimeout(playback.timer);
  for(const source of playback.sources){
    try{source.stop();}catch{}
  }
  playback.output.disconnect();
}
function scheduleStationAudioClip(track,playback,buffer,start,first){
  const {context,output}=playback;
  const source=context.createBufferSource(), envelope=context.createGain();
  source.buffer=buffer;
  source.connect(envelope);
  envelope.connect(output);
  source.loop=track.loop && !track.interval && !track.crossfade;
  const fade=track.loop?Math.min(track.crossfade,buffer.duration*.45):0;
  const gain=envelope.gain;
  gain.setValueAtTime(fade && !first?0:1,start);
  if(fade && !first)gain.linearRampToValueAtTime(1,start+fade);
  if(fade){
    gain.setValueAtTime(1,start+buffer.duration-fade);
    gain.linearRampToValueAtTime(0,start+buffer.duration);
  }
  playback.sources.add(source);
  source.onended=()=>{
    playback.sources.delete(source);
    source.disconnect();
    envelope.disconnect();
  };
  source.start(start);
  if(!track.loop || source.loop)return;
  const following=start+buffer.duration+(track.interval||-fade);
  // The next buffer is queued ahead of its start, with both gain envelopes
  // driven by the audio clock instead of repaint or simulation callbacks.
  playback.timer=setTimeout(()=>{
    if(track[playback.key]!==playback)return;
    scheduleStationAudioClip(track,playback,buffer,Math.max(context.currentTime+.015,following),false);
  },Math.max(0,(following-context.currentTime-.12)*1000));
}

async function playStationAudio(track,key="playback"){
  disposeStationPlayback(track,key);
  const context=stationAudioContext();
  if(!context){stationAudioStatus("このブラウザでは音声を再生できません。");return;}
  const output=context.createGain();
  output.gain.value=track.volume/100;
  output.connect(context.destination);
  const playback={key,context,output,sources:new Set(),timer:null};
  track[key]=playback;
  try{
    track.buffer??=track.file.arrayBuffer().then(data=>context.decodeAudioData(data));
    const buffer=await track.buffer;
    if(track[key]!==playback)return;
    scheduleStationAudioClip(track,playback,buffer,context.currentTime+.035,true);
  }catch{
    if(track[key]!==playback)return;
    track.buffer=null;
    disposeStationPlayback(track,key);
    stationAudioStatus(track.name+"を再生できません。対応する音声形式を選んでください。");
  }
}
function syncStationAudioTrack(track){
  if(stationAudioRunning && track.enabled)playStationAudio(track);
  else disposeStationPlayback(track,"playback");
}
function startStationSoundscape(){
  if(stationAudioRunning)return;
  stationAudioRunning=true;
  for(const track of stationAudioTracks.values())syncStationAudioTrack(track);
}
function stopStationSoundscape(){
  stationAudioRunning=false;
  for(const track of stationAudioTracks.values()){
    disposeStationPlayback(track,"playback");
    disposeStationPlayback(track,"preview");
  }
}
async function editStationAudio(track,key,value){
  track[key]=value;
  if(key==="volume"){
    for(const playback of [track.playback,track.preview])if(playback)playback.output.gain.value=value/100;
  }else if(key!=="name"){
    if(track.preview)playStationAudio(track,"preview");
    syncStationAudioTrack(track);
  }
  if(!await saveStationAudio(track))stationAudioStatus("このブラウザでは音源を保存できません。現在の画面では利用できます。");
}
function renderStationAudio(){
  const list=byId("station-audio-list");
  list.replaceChildren();
  for(const track of stationAudioTracks.values()){
    const row=layoutElement("fieldset","full station-sound-source");
    row.append(layoutElement("legend","",track.file.name));
    function input(text,key,type,min,max,step=1){
      const label=layoutElement("label","",text),field=document.createElement("input");
      field.type=type;
      if(type==="checkbox")field.checked=track[key];
      else Object.assign(field,{min,max,value:track[key],step,required:true});
      field.addEventListener("change",()=>{
        if(type==="checkbox")editStationAudio(track,key,field.checked);
        else if(type==="text"){
          field.value=field.value.trim()||track.file.name;
          editStationAudio(track,key,field.value);
        }else{
          if(!Number.isFinite(field.valueAsNumber)){field.value=track[key];return;}
          field.value=clamp(field.valueAsNumber,min,max);
          editStationAudio(track,key,Number(field.value));
        }
      });
      label.append(field);
      row.append(label);
    }
    input("名前","name","text");
    input("再生する","enabled","checkbox");
    input("音量（%）","volume","number",0,100);
    input("ループ","loop","checkbox");
    input("ループ間隔（再生後の無音・秒）","interval","number",0,3600,.1);
    input("クロスフェード（秒）","crossfade","number",0,20,.1);
    const actions=layoutElement("div","station-equipment-actions");
    for(const [title,action] of [["試聴",()=>playStationAudio(track,"preview")],
      ["試聴を停止",()=>disposeStationPlayback(track,"preview")],["削除",async()=>{
      disposeStationPlayback(track,"playback");
      disposeStationPlayback(track,"preview");
      stationAudioTracks.delete(track.id);
      renderStationAudio();
      if(!await saveStationAudio(track,true))stationAudioStatus("保存済み音源の削除は反映できませんでした。");
      else stationAudioStatus("音源を削除しました。");
    }]]){
      const button=layoutElement("button","station-tool-button",title);
      button.type="button";
      button.addEventListener("click",action);
      actions.append(button);
    }
    row.append(actions);
    list.append(row);
  }
}
function setupStationExtras(){
  for(const [id,random] of [["station-group-now",false],["station-group-random",true]])
    byId(id).addEventListener("click",()=>beginStationParty(byId("station-group-side").value,true,random));
  const ready=(async()=>{
    try{
      stationAudioDb=await openStationAudioLibrary();
      if(!stationAudioDb)return;
      const tracks=await stationAudioStorage("readonly",store=>store.getAll());
      for(const record of tracks)syncStationAudioTrack(createStationAudio(record));
      renderStationAudio();
    }catch{stationAudioStatus("保存された音源を読み込めませんでした。");}
  })();
  byId("station-audio-add").addEventListener("click",async()=>{
    const input=byId("station-audio-file"),files=Array.from(input.files??[]);
    if(!files.length){stationAudioStatus("追加する音源ファイルを選択してください。");return;}
    if(stationAudioRunning)stationAudioContext();
    input.value="";
    await ready;
    const saved=await Promise.all(files.map(file=>{
      const track=createStationAudio({id:crypto.randomUUID(),file,name:file.name,enabled:true,volume:45,
        loop:false,interval:0,crossfade:0});
      syncStationAudioTrack(track);
      return saveStationAudio(track);
    }));
    renderStationAudio();
    stationAudioStatus(saved.every(Boolean)?files.length+"件の音源を追加しました。":
      "音源を追加しました。一部の音源は再読込後まで保存できません。");
  });
}
