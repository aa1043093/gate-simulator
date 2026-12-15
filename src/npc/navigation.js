function stationEquipmentObstacles(p,enterOffice=!!p.stationRole){
  const radius=stationWalkingRadius(p);
  const board=stationFixtures.board;
  const boardInReach=board && board.height*stationMeters<p.height+.05*stationMeters;
  const key="equipment:"+radius+":"+Boolean(boardInReach)+":"+enterOffice;
  if(stationNavigationCache.has(key))return stationNavigationCache.get(key);
  const obstacles=[];
  for(const [,counter] of stationCounters(stationFixtures)){
    const pose=stationFixturePose(counter);
    const shell=counter.style==="glass"?glassBoothWalls():
      counter.style==="office" && enterOffice?stationOfficeWalls(counter):stationCounterFootprint(counter);
    for(const bounds of shell)
      obstacles.push(stationObstacle(radius,pose,bounds.map(value=>value*stationMeters)));
  }
  if(boardInReach){
    const {front,back,halfWidth}=stationBoardFootprint(board.pitch);
    obstacles.push(stationObstacle(radius,stationFixturePose(board),[back,front,-halfWidth,halfWidth]));
  }
  for(const [id,fence] of Object.entries(stationFixtures)){
    const kind=stationFixtureKind(id);
    if(!isStationFence(kind))continue;
    const half=stationMeters*fence.length/2,post=.028*stationMeters;
    const pose=stationFixturePose(fence);
    if(kind==="fence"){
      obstacles.push(stationObstacle(radius,pose,[-post,post,-half,half]));
    }else for(const sign of [-1,1]){
      obstacles.push(stationObstacle(radius,pose,[-post,post,sign*half-post,sign*half+post]));
    }
  }
  for(const [id,item] of Object.entries(stationFixtures)){
    const kind=stationFixtureKind(id);
    if(kind==="settlement"){
      const width=settlementHalfWidth();
      obstacles.push(stationObstacle(radius,stationFixturePose(item),[-settlementHalfDepth(),settlementHalfDepth(),-width,width].map(value=>value*stationMeters)));
    }else if(isStationPortal(kind)){
      const [depth,width]=stationPortalSize(kind,item.level);
      const opening=item.level==="below" && ["stairs","escalator"].includes(kind);
      obstacles.push(stationObstacle(radius,stationFixturePose(item),
        [-depth-(opening?stationPortalLanding(kind,item.level)+stationPortalGuardThickness:0),0,-width,width].map(value=>value*stationMeters)));
    }
  }
  for(const passage of stationPassages()){
    if(!stationHasSwingGate(passage))continue;
    const {edge}=passage;
    const {from,to,depth}=stationGateHousingDimensions;
    for(const side of [-1,1]){
      const z=stationHingeZ(edge,side);
      const bounds=[from,to,...stationGateHousingZ(side,0,depth)].map(value=>value*stationMeters);
      obstacles.push(stationObstacle(radius,[1,0,edge.x,z],bounds));
    }
  }
  stationNavigationCache.set(key,obstacles);
  return obstacles;
}

function stationCabinetObstacles(p){
  const radius=stationWalkingRadius(p);
  const equipment=stationEquipmentObstacles(p);
  const cached=stationNavigationCache.get(equipment);
  if(cached)return cached.cabinets;
  const half=cabinetWidth/2;
  const cabinets=[...physicalCabinets.map(cabinet=>stationObstacle(radius,gateRenderPose(cabinet,gatePose(cabinet)),
    [-.51,.51,-half,half])),...equipment];
  const housing=model.extras.wide_housing;
  if(housing)for(const lane of layoutLanes)for(const side of laneSides){
    const face=lane.faceData[side];
    if(!faceUsesWideHousing(lane,face))continue;
    const cabinet=face.cabinet,sign=side==="tx"?1:-1;
    const fit=gateRenderPose(cabinet,gatePose(cabinet));
    const z=side==="tx"?[half-housing.depth,half]:[-half,-half+housing.depth];
    const end=.50+housing.overhang;
    for(const [a,b] of [[-end,-.50],[.50,end]])cabinets.push(stationObstacle(radius,fit,[a,b,...z]));
  }
  stationNavigationCache.set(equipment,{cabinets});
  return cabinets;
}

function stationNavigationObstacles(p){
  const cabinets=stationCabinetObstacles(p),cache=stationNavigationCache.get(stationEquipmentObstacles(p));
  if(cache.navigation)return cache.navigation;
  const radius=stationWalkingRadius(p),half=cabinetWidth/2;
  const obstacles=[...cabinets];
  if(physicalCabinets.length>1){
    for(const {from,to,fenced} of stationLiveBoundary()){
      if(fenced || from.z<physicalCabinets[0].offset-half-geometryTolerance ||
          to.z>physicalCabinets.at(-1).offset+half+geometryTolerance)continue;
      const [pose,width]=stationSegmentPose({x:from.inside,z:from.z},{x:to.inside,z:to.z});
      if(width>geometryTolerance)obstacles.push(stationObstacle(radius,pose,[-.018,.018,-width/2,width/2]));
    }
    for(const lane of layoutLanes){
      if(lane.setFrame)obstacles.push(stationObstacle(radius,gateRenderPose(lane,gatePose(lane)),
        [-.018,.018,-lane.width/2,lane.width/2]));
    }
  }
  return cache.navigation=obstacles;
}

function stationSightObstacles(){
  if(stationNavigationCache.has("visibility"))return stationNavigationCache.get("visibility");
  const counters=stationCounters(stationFixtures).flatMap(([,counter])=>(counter.style==="glass"?glassBoothWalls():stationCounterFootprint(counter))
    .map(bounds=>({shape:stationObstacle(0,stationFixturePose(counter),bounds.map(value=>value*stationMeters)),
      height:stationCounterHeight*stationMeters})));
  const machines=settlementEntries().map(([,fixture])=>{
    const depth=settlementHalfDepth(),width=settlementHalfWidth();
    const shape=stationObstacle(0,stationFixturePose(fixture),[-depth,depth,-width,width].map(value=>value*stationMeters));
    return {shape,height:(stationUseShinkansen?1.026:1.71)*stationMeters};
  });
  const obstacles=[...counters,...machines];
  stationNavigationCache.set("visibility",obstacles);
  return obstacles;
}

function stationClearSegment(x,z,tx,tz,obstacles){
  for(const {x:cx,z:cz,c,s,left,right,low,high} of obstacles){
    const startX=c*(x-cx)-s*(z-cz),startZ=s*(x-cx)+c*(z-cz);
    const endX=c*(tx-cx)-s*(tz-cz),endZ=s*(tx-cx)+c*(tz-cz);
    const dx=endX-startX,dz=endZ-startZ;
    let entry=0,exit=1;
    if(Math.abs(dx)<1e-8){
      if(startX<=left || startX>=right)continue;
    }else{
      const a=(left-startX)/dx,b=(right-startX)/dx;
      entry=Math.max(entry,Math.min(a,b));
      exit=Math.min(exit,Math.max(a,b));
      if(entry>=exit)continue;
    }
    if(Math.abs(dz)<1e-8){
      if(startZ<=low || startZ>=high)continue;
    }else{
      const a=(low-startZ)/dz,b=(high-startZ)/dz;
      entry=Math.max(entry,Math.min(a,b));
      exit=Math.min(exit,Math.max(a,b));
      if(entry>=exit)continue;
    }
    if(entry>0)return false;
    // A traveler already inside may leave through the nearest face.
    const leftGap=startX-left,rightGap=right-startX,lowGap=startZ-low,highGap=high-startZ;
    const nearest=Math.min(leftGap,rightGap,lowGap,highGap)+1e-6;
    if(!(dx<0 && leftGap>=0 && leftGap<=nearest || dx>0 && rightGap>=0 && rightGap<=nearest ||
      dz<0 && lowGap>=0 && lowGap<=nearest || dz>0 && highGap>=0 && highGap<=nearest))return false;
  }
  return true;
}

// Layout changes replace the inflated obstacle array. Keep only directed
// corner-to-corner visibility in this cache, never people or endpoints.
const stationCornerGraphs=new WeakMap();
function stationCornerGraph(obstacles){
  let graph=stationCornerGraphs.get(obstacles);
  if(graph)return graph;
  const nodes=[];
  for(const {x,z,c,s,left,right,low,high} of obstacles){
    for(const px of [left-.012,right+.012])for(const pz of [low-.012,high+.012]){
      const corner={x:x+c*px+s*pz,z:z-s*px+c*pz};
      if(stationClearSegment(corner.x,corner.z,corner.x,corner.z,obstacles))nodes.push(corner);
    }
  }
  graph={nodes,edges:[]};
  stationCornerGraphs.set(obstacles,graph);
  return graph;
}

function stationHallWaypoint(p,x,z,obstacles){
  const clear=(a,b)=>stationClearSegment(a.x,a.z,b.x,b.z,obstacles);
  const goal={x,z};
  if(clear(p,goal)){p.hallWaypoint=null;return goal;}
  const cached=p.hallWaypoint;
  if(cached?.obstacles===obstacles && cached.x===x && cached.z===z &&
     Math.hypot(cached.point.x-p.x,cached.point.z-p.z)>.015 && clear(p,cached.point))return cached.point;
  const graph=stationCornerGraph(obstacles);
  const nodes=[p,goal,...graph.nodes];
  const distance=nodes.map((_,index)=>index?Infinity:0),first=[],closed=new Set();
  for(let count=0;count<nodes.length;count++){
    let current=-1;
    for(let i=0;i<nodes.length;i++)if(!closed.has(i) && Number.isFinite(distance[i]) &&
      (current===-1 || distance[i]<distance[current]))current=i;
    if(current===-1)return null;
    if(current===1){
      p.hallWaypoint={x,z,obstacles,point:first[current]};
      return first[current];
    }
    closed.add(current);
    for(let i=1;i<nodes.length;i++){
      if(closed.has(i))continue;
      const a=nodes[current],b=nodes[i];
      const edges=current>=2 && i>=2?(graph.edges[current]??=[]):null;
      let length=edges?.[i];
      if(length==null){
        length=Math.hypot(a.x-b.x,a.z-b.z);
        if(distance[current]+length>=distance[i])continue;
        if(!clear(a,b))length=Infinity;
        if(edges)edges[i]=length;
      }
      const total=distance[current]+length;
      if(total>=distance[i])continue;
      distance[i]=total;
      first[i]=first[current]??b;
    }
  }
  return null;
}

function walkStationHall(p,x,z,elapsed,avoidPeople=true,pace=1){
  if(p.stationRole && !p.job?.reset && !stationServiceBoundary(p) &&
     stepStationStaffCrossing(p,x,z,elapsed))return false;
  return walkStationHallDirect(p,x,z,elapsed,avoidPeople,undefined,pace);
}

function stationServiceBoundary(p){
  return p.job?.response==="check"?p.job.serviceBoundary:null;
}
function stationHallObstacles(p){
  const boundary=stationServiceBoundary(p);
  if(!boundary)return stationNavigationObstacles(p);
  return p.job.serviceObstacles??=[...stationNavigationObstacles(p),boundary];
}

// When a crowd blocks a full detour, choose a reachable step instead.
// Both directions prefer their own left, so two facing streams separate.
// Short commitments let the next walker use a gap as it opens.
function stationCrowdStep(p,ux,uz,people,obstacles,now){
  const scale=stationMeters,reach=.52*scale;
  const {depth,lateral:[left,right]}=liveStationWorldBounds();
  let best=null;
  for(const angle of [-.52,-1,-1.48,-1.98,.52,1,1.48,1.98,-2.47,2.47]){
    const c=Math.cos(angle),s=Math.sin(angle),vx=ux*c-uz*s,vz=uz*c+ux*s;
    const x=p.x+vx*reach,z=p.z+vz*reach;
    if(Math.abs(x)>Math.max(depth-.145,Math.abs(p.x)) || z<left || z>right ||
       !stationClearSegment(p.x,p.z,x,z,obstacles) || stationGateBlocks(p.x,p.z,x,z,p))continue;
    const available=stationFirstBodyContact(p,p.x,p.z,x,z,people)?.t??1;
    if(available<.17)continue;
    let congestion=0;
    for(const other of people){
      const motion=stationSeenMotion(other.person??other,now);
      const dx=x-other.x-(motion?.x??0)*.38,dz=z-other.z-(motion?.z??0)*.38;
      congestion+=Math.max(0,1-(dx*dx+dz*dz)/reach**2);
    }
    const score=available*(1.2+.74*c)-.46*congestion+(s<0?.33:0);
    if(!best || score>best.score)best={score,x:p.x+vx*reach*available,z:p.z+vz*reach*available,until:now+780};
  }
  return best;
}

// If two staff members meet in single file, a lateral step alone cannot
// release them. Find somewhere one can step back, then out of the other's
// path. A crossing in open space still uses normal predictive avoidance.
function stationPassingBay(p,other,people,obstacles,now){
  const goal=p.hallGoal,oncoming=other.hallGoal;
  if(!oncoming || now-oncoming.at>140 ||
    other.hallYield?.until>now || p.running && !other.running)return null;
  const vx=goal.x-oncoming.x,vz=goal.z-oncoming.z,length=Math.hypot(vx,vz);
  const m=stationMeters;
  if(length<.75*m)return null;
  const ux=vx/length,uz=vz/length;
  if((oncoming.x-other.x)*ux+(oncoming.z-other.z)*uz>-.26*m ||
     (goal.x-p.x)*ux+(goal.z-p.z)*uz<.26*m)return null;
  const {depth,lateral:[left,right]}=liveStationWorldBounds();
  const clear=(a,b)=>Math.abs(b.x)<=depth && b.z>left && b.z<right &&
    stationClearSegment(a.x,a.z,b.x,b.z,obstacles) &&
    !stationWalkingBlocked(p,a.x,a.z,b.x,b.z,people);
  const space=stationBodyClearance(p,other)+.16*m;
  for(let i=0;i<=16;i++){
    const retreat=i*.24*m;
    const back={x:p.x-ux*retreat,z:p.z-uz*retreat};
    if(i && !clear(p,back))break;
    for(const side of [-space,space]){
      const aside={x:back.x-uz*side,z:back.z+ux*side};
      if(!clear(back,aside))continue;
      // Do not opt into a long manoeuvre when there is room to pass here.
      if(!i)return null;
      const duration=(space+retreat)/Math.max(.36*m,p.speed*.64);
      return {back,aside,other,ux,uz,goal,backstep:retreat<=1.92*m,until:now+2300+1000*duration};
    }
  }
  return null;
}
function stationBackingUp(p){
  return p.hallYield?.backstep && p.hallYield.back && p.hallGoal?.at===stationTime;
}
function stepStationHallYield(p,x,z,people,obstacles,elapsed,now){
  const plan=p.hallYield;
  if(!plan)return false;
  const {other,ux,uz,goal,aside}=plan,m=stationMeters;
  const passed=(p.x-other.x)*ux+(p.z-other.z)*uz>.44*m;
  if(now>=plan.until || passed || Math.hypot(goal.x-x,goal.z-z)>.42*m ||
     !other.hallGoal || now-other.hallGoal.at>240){
    p.hallYield=null;
    p.hallProgress=null;
    return false;
  }
  if(plan.back && Math.hypot(plan.back.x-p.x,plan.back.z-p.z)<.026*m)plan.back=null;
  const point=plan.back??aside;
  if(stationBackingUp(p))p.steeringTurn=null;
  walkStationActor(p,point.x,point.z,elapsed,false,.72,obstacles,0,true,people);
  return true;
}

function walkStationHallDirect(p,x,z,elapsed,avoidPeople=true,obstacles=stationHallObstacles(p),paceLimit=1){
  const goal=stationHallWaypoint(p,x,z,obstacles);
  if(!goal){
    p.moveSpeed=Math.max(0,(p.moveSpeed??0)-1.95*elapsed);
    advancePassengerGait(p,0,elapsed);
    return false;
  }
  const reachedGoal=goal.x===x && goal.z===z;
  const dx=goal.x-p.x,dz=goal.z-p.z,remaining=Math.hypot(dx,dz);
  p.hallGoal={x,z,at:stationTime};
  const people=stationPeopleInBounds(p,p.x,p.z,p.x,p.z,1.65);
  let pace=paceLimit;
  // Urgent duties may close the distance to a traveler. A colleague is
  // still an obstacle when the destination is another person.
  const staff=p.stationRole;
  if(staff && stepStationHallYield(p,x,z,people,obstacles,elapsed,stationTime))return false;
  if((avoidPeople || staff && people.some(e=>(e.person??e).stationRole)) && remaining>.045){
    const ux=dx/remaining,uz=dz/remaining;
    const lookahead=clamp(.19+(p.moveSpeed??0)*.45,.27,.58);
    const clear=(x,z)=>stationClearSegment(p.x,p.z,x,z,obstacles) &&
      !stationWalkingBlocked(p,p.x,p.z,x,z,people);
    // Detect lack of progress along the path, including oscillation during
    // a bypass. Never use this for a standing queue or a deliberate stop.
    if(!p.queuedIn && !p.manual && !p.fenceMotion && paceLimit>.1 && remaining>.38*stationMeters){
      const watch=p.hallProgress;
      if(!watch || stationTime-watch.last>250 || Math.hypot(watch.x-x,watch.z-z)>.25*stationMeters){
        p.hallProgress={x,z,last:stationTime,at:stationTime,px:p.x,pz:p.z};
      }else{
        watch.last=stationTime;
        const progress=(p.x-watch.px)*ux+(p.z-watch.pz)*uz;
        if(progress>.16*stationMeters)Object.assign(watch,{at:stationTime,px:p.x,pz:p.z});
        if(stationTime-watch.at>550+(p.reactionMs??360) && people.length){
          watch.at=stationTime;watch.px=p.x;watch.pz=p.z;
          const hit=stationFirstBodyContact(p,p.x,p.z,p.x+ux*.59*stationMeters,p.z+uz*.59*stationMeters,people);
          if(hit){
            p.hallAvoid=null;
            p.hallFollow=null;
            if(staff && hit.other.stationRole){
              p.hallYield=stationPassingBay(p,hit.other,people,obstacles,stationTime);
              if(stepStationHallYield(p,x,z,people,obstacles,elapsed,stationTime))return false;
            }
            watch.step=stationCrowdStep(p,ux,uz,people,obstacles,stationTime);
          }
        }
        const step=watch.step;
        if(step && step.until>stationTime && Math.hypot(step.x-p.x,step.z-p.z)>.05*stationMeters){
          walkStationActor(p,step.x,step.z,elapsed,false,Math.min(.72,paceLimit),obstacles,0,true,people);
          return false;
        }
        watch.step=null;
      }
    }else p.hallProgress=null;
    const current=p.hallAvoid;
    const previousMeeting=p.meeting;
    if(current && (current.exit.x-p.x)*ux+(current.exit.z-p.z)*uz>-.015 && Math.hypot(current.goalX-x,current.goalZ-z)<(staff?.45:.20) && stationTime<current.until){
      if(!current.along && Math.hypot(current.x-p.x,current.z-p.z)<=.035)current.along=true;
      const point=current.along?current.exit:current;
      if(Math.hypot(point.x-p.x,point.z-p.z)>.035 && stationClearSegment(p.x,p.z,point.x,point.z,obstacles)){
        walkStationActor(p,point.x,point.z,elapsed,false,Math.min(.78,paceLimit),obstacles,0,true,people);
        return false;
      }
    }
    let obstacle=null,leader=null,conflict=null,counterflow=0,closestShoulder=Infinity;
    const horizon=clamp(1.36-(p.reactionMs??400)/1300-(p.phoneLook??0)*.35,.42,1.25);
    const intended=Math.min(p.speed*paceLimit,remaining/horizon);
    for(const other of people){
      const person=other.person??other;
      if(person===p || !avoidPeople && !person.stationRole)continue;
      const px=other.x-p.x,pz=other.z-p.z;
      const ahead=px*ux+pz*uz,lateral=pz*ux-px*uz;
      const clearance=stationBodyClearance(p,person)+.025*stationMeters;
      if(ahead<-.015 || ahead>remaining+.12 || Math.abs(lateral)>clearance+1.8*stationMeters*horizon)continue;
      const motion=stationSeenMotion(person,stationTime);
      const frame=person.station?.lane??person.queuedIn?.lane;
      const velocity=motion && frame?.setFrame?gateStationVector(frame,motion.x,motion.z):motion;
      const speedAlong=velocity?velocity.x*ux+velocity.z*uz:0;
      if(ahead<2.5*stationMeters && Math.abs(lateral)<.94*stationMeters &&
        (speedAlong<-.15*stationMeters || velocity && Math.abs(speedAlong)<.1*stationMeters &&
          Math.sin(person.facing)*ux+Math.cos(person.facing)*uz>.68))counterflow++;
      // Judge the gap at shoulder level ahead of contact. A traveler
      // passing alongside needs to tuck in even if the paths never cross.
      const closing=intended-speedAlong;
      if(closing>.16*stationMeters && ahead<.82*stationMeters && ahead<closing*.56){
        const transverse=velocity?velocity.z*ux-velocity.x*uz:0;
        const gap=lateral+transverse*ahead/closing;
        const width=Math.abs(gap);
        if(width>.15*stationMeters && width<closestShoulder && width<clearance+.24*stationMeters){
          closestShoulder=width;
          const side=Math.sign(gap);
          const squeeze=clamp((clearance+.145*stationMeters-width)/(.20*stationMeters),0,1);
          p.nearShoulder={side,turn:-side*.66*squeeze,until:stationTime+235};
        }
      }
      if(velocity && !p.forcedPass){
        const crossing=velocity.z*ux-velocity.x*uz;
        const opposing=speedAlong<-.18*stationMeters && Math.abs(crossing)<-speedAlong;
        // Share the space before the shoulders meet. Keep steering through
        // the near field, where a close encounter also counts as an obstacle.
        const gap=opposing?clearance+.17*stationMeters:clearance;
        const hazard=(opposing || ahead>clearance) && stationCrossingForecast(ahead,lateral,closing,crossing,gap,horizon);
        if(hazard && (!conflict || hazard.time<conflict.time))
          conflict={...hazard,person,lateral,clearance:gap,ahead,crossingSpeed:crossing,speedAlong,opposing};
      }
      if(ahead>lookahead || Math.abs(lateral)>clearance)continue;
      const distance=Math.hypot(px,pz);
      if(velocity && Math.abs(lateral)<clearance*.72 && speedAlong>.09 && Math.abs(velocity.z*ux-velocity.x*uz)<.16 && ahead>0){
        const trail=person.baggage==="suitcase"?Math.max(clearance,.59*stationMeters):clearance;
        if(!leader || ahead<leader.ahead)leader={person,clearance:trail,ahead,speedAlong};
        continue;
      }
      if(!obstacle || ahead<obstacle.ahead)obstacle={person,ahead,lateral,clearance,distance,speedAlong};
    }
    if(conflict || obstacle){
      const encounter=conflict??obstacle;
      const angle=Math.atan2(-uz*encounter.lateral+ux*encounter.ahead,
        ux*encounter.lateral+uz*encounter.ahead);
      p.trafficLook={angle:clamp(angleDifference(angle+Math.PI,p.facing),-.75,.75),until:stationTime+340};
    }
    if(leader){
      const motion=stationSeenMotion(p,stationTime);
      const speed=motion?Math.max(0,motion.x*ux+motion.z*uz):0;
      pace=Math.min(pace,stationFollowingPace(p,leader.person,leader.ahead-leader.clearance,
        leader.speedAlong,speed,leader.clearance,stationTime,"hallFollow"));
    }else p.hallFollow=null;
    if(!p.queuedIn && !p.manual && remaining>.75*stationMeters){
      if(counterflow>=2)p.keepLeftUntil=stationTime+620;
      if(p.keepLeftUntil>stationTime){
        const {depth,lateral:[left,right]}=liveStationWorldBounds();
        for(const angle of [.55,1.04,1.52]){
          const lead=Math.cos(angle)*.49*stationMeters,shift=Math.sin(angle)*.49*stationMeters;
          const targetX=p.x+ux*lead+uz*shift,targetZ=p.z+uz*lead-ux*shift;
          if(Math.abs(targetX)>depth-.145 || targetZ<left || targetZ>right || !clear(targetX,targetZ))continue;
          p.hallFollow=null;
          walkStationActor(p,targetX,targetZ,elapsed,false,paceLimit*.85,obstacles,0,false,people);
          return false;
        }
      }
    }
    if(conflict && !leader && (!obstacle || conflict.opposing && conflict.person===obstacle.person)){
      // Keep a passing side while approaching the same person. A blocked
      // shoulder means slowing to let them pass rather than turning in place.
      const same=previousMeeting?.person===conflict.person;
      const side=same?previousMeeting.side:
        Math.abs(conflict.miss)<.04*stationMeters?-1:-Math.sign(conflict.miss);
      p.meeting={person:conflict.person,side};
      if(conflict.crossing){
        // Predict the far edge of the crossing person's body and case.
        // Aim for the opening behind them, allowing time for the case to clear.
        const {ahead,lateral,crossingSpeed,speedAlong,clearance,person}=conflict;
        const tail=(person.baggage==="suitcase"?.42:person.baggage==="stroller"?.27:.06)*stationMeters;
        const clearsIn=(clearance+tail-Math.sign(crossingSpeed)*lateral)/Math.abs(crossingSpeed);
        const freeRun=ahead+speedAlong*clearsIn-clearance*.65;
        const gapSpeed=freeRun/Math.max(.12,clearsIn);
        const yieldPace=clamp(gapSpeed/p.speed,.12,paceLimit);
        const previous=same?previousMeeting.pace??paceLimit:paceLimit;
        p.meeting.pace=previous+(yieldPace-previous)*(1-Math.exp(-elapsed*9));
        pace=Math.min(pace,p.meeting.pace);
      }
      const lead=Math.min(remaining,Math.max(intended*conflict.time,conflict.clearance));
      const shift=side*Math.min(lead*.52,conflict.clearance*1.22-Math.abs(conflict.miss));
      const tx=p.x+ux*lead-uz*shift,tz=p.z+uz*lead+ux*shift;
      if(!conflict.crossing && clear(tx,tz)){
        p.crowdDelay=null;
        walkStationActor(p,tx,tz,elapsed,false,pace*.93,obstacles,0,false,people);
        return false;
      }
      if(!conflict.crossing)pace=Math.min(pace,.38+.54*conflict.time/horizon);
    }else p.meeting=null;
    if(!obstacle)p.crowdDelay=null;
    if(obstacle){
      if(!p.crowdDelay)p.crowdDelay={at:stationTime};
      pace=Math.min(pace,clamp((obstacle.distance-obstacle.clearance*.72)/(.45*stationMeters),.15,1));
    }
    if(obstacle && stationTime-p.crowdDelay.at>(p.reactionMs??360) && stationTime>=(p.nextHallAvoid??0)){
      p.nextHallAvoid=stationTime+900+(p.reactionMs??360);
      const [rowLeft,rowRight]=layoutBounds();
      const left=Math.min(rowLeft,z,p.z),right=Math.max(rowRight,z,p.z);
      const oncoming=obstacle.speedAlong<-.08 || staff && obstacle.person.stationRole;
      const side=current?.person===obstacle.person?current.side:
        oncoming?-1:Math.abs(obstacle.lateral)>.025?-Math.sign(obstacle.lateral):(p.number??0)%2?1:-1;
      const apronLimit=p.stationRole?Infinity:Math.max(stationDepth-.025,Math.abs(x),Math.abs(p.x));
      for(const forward of [Math.max(.075,obstacle.ahead),.05,0]){
        for(const bypass of [side,-side]){
          const offset=bypass*(obstacle.clearance+.045);
          const avoidX=clamp(p.x+ux*forward-uz*offset,-apronLimit,apronLimit);
          const avoidZ=clamp(p.z+uz*forward+ux*offset,left-stationSpread,right+stationSpread);
          if(!clear(avoidX,avoidZ) || Math.hypot(avoidX-x,avoidZ-z)>Math.hypot(p.x-x,p.z-z)+(staff?.54*stationMeters:.12))continue;
          const along=Math.max(0,Math.min(remaining,obstacle.ahead+obstacle.clearance)-forward);
          const exit={x:clamp(avoidX+ux*along,-apronLimit,apronLimit),
            z:clamp(avoidZ+uz*along,left-stationSpread,right+stationSpread)};
          if(!stationClearSegment(avoidX,avoidZ,exit.x,exit.z,obstacles))continue;
          p.hallAvoid={person:obstacle.person,side:bypass,x:avoidX,z:avoidZ,exit,
            goalX:x,goalZ:z,until:stationTime+2600};
          walkStationActor(p,avoidX,avoidZ,elapsed,false,Math.min(.78,paceLimit),obstacles,0,true,people);
          return false;
        }
      }
    }
  }
  p.hallAvoid=null;
  return walkStationActor(p,goal.x,goal.z,elapsed,false,pace,obstacles,0,reachedGoal,people) && reachedGoal;
}

// Sample usable waiting space along both flanks in the lift's own frame.
// Cache only geometry. Which spots are desirable depends on live traffic.
function liftWaitingArea(p,exit,obstacles){
  const m=stationMeters,r=stationWalkingRadius(p),f=exit.fixture;
  const key="lift-area:"+exit.id+":"+r;
  if(stationNavigationCache.has(key))return stationNavigationCache.get(key);
  const mouths=stationQueuePortalMouths({side:f.side,seated:p.seated,baggage:p.baggage});
  const {depth,lateral:[left,right]}=liveStationWorldBounds();
  const paths=stationPavingPaths(stationDecor,byId("station-environment").value==="interior",layoutLanes,layoutFrame(layoutProject));
  const points=[];
  // Keep a continuous central aisle for both alighting and boarding. A
  // shallow crescent against a wall is preferable to blocking the hall.
  const [c,s]=stationFixturePose(f);
  for(let i=0;i<260;i++){
    const angle=i*2.3999632297,radius=Math.sqrt(i/260)*3.85;
    const along=.52+Math.abs(Math.sin(angle))*radius,across=Math.cos(angle)*radius;
    if(Math.abs(across)<.64+r/m || along>3.85)continue;
    const x=f.x+(c*along+s*across)*m,z=f.z+(-s*along+c*across)*m;
    if(Math.abs(x)>depth-r || z<left+r || z>right-r ||
       !stationClearSegment(x,z,x,z,mouths) || !stationClearSegment(x,z,exit.x,exit.z,obstacles))continue;
    const onGuidance=paths.some(([u,v,a,b])=>{
      const dx=a-u,dz=b-v;
      const t=clamp(((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz || 1),0,1);
      return Math.hypot(x-u-dx*t,z-v-dz*t)<r+.20*m;
    });
    const cost=Math.hypot(along-.6,across)+.43*along+(onGuidance?4:0);
    points.push({x,z,cost});
  }
  points.sort((a,b)=>a.cost-b.cost);
  stationNavigationCache.set(key,points);
  return points;
}

function chooseLiftWaitingPoint(p,exit,obstacles,people){
  const m=stationMeters,previous=exit.waitPoint;
  const space=[];
  for(const entry of people){
    const q=entry.person??entry;
    const peer=q.hallExit?.id===exit.id?q.hallExit:null;
    const gap=stationBodyClearance(p,q)+(q.baggage || p.baggage?.22:.15)*m;
    if(peer?.waitPoint)space.push({...peer.waitPoint,gap,claimed:true});
    const motion=stationSeenMotion(q,stationTime);
    const vx=(motion?.x??0)*.95,vz=(motion?.z??0)*.95;
    space.push({x:entry.x,z:entry.z,gap,vx,vz,speed2:vx*vx+vz*vz});
  }
  const companion=(p.familyParent??p.familyChild??p.companion??p.assists)?.hallExit?.waitPoint;
  let best=Infinity,target=null;
  for(const point of liftWaitingArea(p,exit,obstacles)){
    if(point.cost>best+.55)break;
    const {x,z}=point;
    let cost=point.cost+.29*Math.hypot(x-p.x,z-p.z)/m;
    if(companion)cost+=.34*Math.hypot(x-companion.x,z-companion.z)/m;
    if(previous===point)cost-=.52;
    if(exit.ahead===1)cost+=.89*Math.hypot(x-exit.x,z-exit.z)/m;
    for(const other of space){
      const dx=x-other.x,dz=z-other.z;
      if(other.claimed){
        if(dx*dx+dz*dz<other.gap**2){cost=Infinity;break;}
        continue;
      }
      // Penalise a position *on* a walking trajectory even if empty now.
      const t=other.speed2?clamp((dx*other.vx+dz*other.vz)/other.speed2,0,1):0;
      const gap=Math.hypot(dx-t*other.vx,dz-t*other.vz)/other.gap;
      if(gap<1.38)cost+=(1.38-gap)*(gap<.86?7:1.5);
    }
    if(cost>=best || stationGateBlocks(x,z,exit.x,exit.z,p))continue;
    if(!stationClearSegment(p.x,p.z,x,z,obstacles))cost+=1;
    if(cost<best){target=point;best=cost;}
  }
  return target;
}

function waitForStationLift(p,exit,obstacles,elapsed){
  const now=stationTime,m=stationMeters;
  exit.joinedAt??=now;
  exit.joinDistance??=Math.hypot(p.x-exit.x,p.z-exit.z);
  exit.movedAt=now;
  const people=stationPeopleInBounds(p,exit.x,exit.z,exit.x,exit.z,5.1*m);
  // Waiting position is independent of boarding order. A reservation
  // alone doesn't free the doorway. The previous rider must move inside.
  const [c,s]=stationFixturePose(exit.fixture);
  let ahead=0;
  for(const entry of people){
    const other=entry.person??entry,goal=other.hallExit;
    if(goal?.id!==exit.id || goal.joinedAt==null)continue;
    if((goal.joinedAt-exit.joinedAt || goal.joinDistance-exit.joinDistance || other.number-p.number)>=0)continue;
    if((entry.x-exit.x)*c-(entry.z-exit.z)*s<-.62*m)continue;
    ahead++;
  }
  if(!ahead){
    exit.waitPoint=null;
    p.lookTarget=0;
    // Keep an open car for the next approaching rider, but do not hold
    // a full lift, a queued return trip or a rider stuck across the hall.
    const car=stationPortalTrips.get(exit.id)?.at(-1);
    if(car && !car.arriving && car.riders<4 && now>=car.boardAt && now<=car.moveAt-700 &&
       Math.hypot(p.x-exit.x,p.z-exit.z)<1.95*m && stationClearSegment(p.x,p.z,exit.x,exit.z,obstacles)){
      car.closeLimit??=car.moveAt+1850;
      const delay=Math.max(0,Math.min(car.closeLimit,now+1150)-car.moveAt);
      car.moveAt+=delay;
      car.exitAt+=delay;
      car.endsAt+=delay;
    }
    return false;
  }
  if(now>=(exit.reviewAt??0) || ahead===1 && exit.ahead!==1){
    exit.ahead=ahead;
    exit.waitPoint=chooseLiftWaitingPoint(p,exit,obstacles,people);
    exit.reviewAt=now+470+(p.reactionMs??320);
  }
  const target=exit.waitPoint;
  if(target && Math.hypot(target.x-p.x,target.z-p.z)>.10*m){
    p.lookTarget=0;
    walkStationHall(p,target.x,target.z,elapsed,true,.84);
  }else{
    const heading=Math.atan2(p.x-exit.fixture.x,p.z-exit.fixture.z);
    const turn=angleDifference(heading,p.facing);
    p.facing+=clamp(turn,-1.9*elapsed,1.9*elapsed);
    const car=stationPortalTrips.get(exit.id)?.[0];
    const opening=car?.arriving && now>=car.exitAt-650 && now<=car.endsAt;
    // Watch the doors and make room for someone stepping out.
    if(opening || ahead===1)p.trafficLook={angle:clamp(turn,-.68,.68),until:now+350};
    p.lookTarget=clamp(turn,-.68,.68);
    p.hallMotion={x:0,z:0,at:now};
    p.moveSpeed=Math.max(0,(p.moveSpeed??0)-1.95*elapsed);
    advancePassengerGait(p,0,elapsed);
  }
  return true;
}

function walkStationToExit(item,x,z,elapsed){
  const {p}=item;
  const obstacles=stationNavigationObstacles(p);
  const direction=Math.sign(x)||1;
  if(x===stationApronX(direction,stationDepth-.08))x=direction*(stationFloorDepth()-.20);
  const portals=item.escortExit?[]:stationPortalPoints(p,direction>0?"tx":"rx",false);
  let exit=p.hallExit;
  if(exit?.edge!==x || exit.origin!==z || exit.obstacles!==obstacles)exit=null;
  const distance=exit?Math.hypot(exit.x-p.x,exit.z-p.z):Infinity;
  if(exit && exit.distance-distance>.055*stationMeters){
    exit.distance=distance;
    exit.movedAt=stationTime;
  }
  const blocked=exit && stationTime-exit.movedAt>3200+(p.reactionMs??400);
  if(!exit || blocked){
    const reachable=({x,z})=>stationClearSegment(x,z,x,z,obstacles) &&
      !!stationHallWaypoint({x:p.x,z:p.z},x,z,obstacles);
    const companionExit=(p.familyParent??p.familyChild??p.companion??p.assists)?.hallExit;
    let target=null;
    let best=Infinity;
    const reachablePortals=portals.filter(reachable);
    const stairs=item.preferStairs?reachablePortals.filter(point=>point.kind==="stairs"):[];
    for(const point of stairs.length?stairs:reachablePortals){
      const crowd=stationPeopleInBounds(p,point.x,point.z,point.x,point.z,.65*stationMeters).length;
      const cost=Math.hypot(point.x-p.x,point.z-p.z)+
        (.28*crowd+(blocked && exit.id===point.id?1.2:0)-(companionExit?.id===point.id?1.4:0))*stationMeters;
      if(cost<best){best=cost;target=point;}
    }
    if(!target){
      // Fan out towards a personal destination, weighing the next few metres
      // of visible traffic. A group can converge gradually beyond the gates.
      const [left,right]=stationWorldLateralBounds();
      const near=clamp(p.z,left+.12,right-.12);
      const side=(p.number??0)%2?1:-1;
      const depth=Math.abs(x-p.x),reach=Math.min(depth,2.5*stationMeters);
      const desired=clamp((companionExit?.z??z)-near,-depth*.63,depth*.63);
      const stream=stationPeopleInBounds(p,p.x,p.z,p.x+direction*reach,p.z,reach*.68+.4*stationMeters);
      const offsets=[desired,0,.45*side,-.45*side,.86*side,-.86*side,z-near];
      for(const shift of offsets){
        const lateral=clamp(near+shift,left+.12,right-.12);
        if(blocked && !exit.id && Math.abs(lateral-exit.z)<.10)continue;
        let score=Math.abs(shift-desired)*.45+Math.abs(shift)*.16;
        if(score>=best)continue;
        for(const person of stream){
          const ahead=(person.x-p.x)*direction;
          if(ahead<0 || ahead>reach)continue;
          const gap=Math.abs(person.z-p.z-(lateral-p.z)*ahead/Math.max(.01,depth));
          score+=Math.max(0,.55*stationMeters-gap)*(.5+ahead/reach);
        }
        if(score>=best)continue;
        const point={x,z:lateral};
        if(!stationClearSegment(p.x,p.z,x,lateral,obstacles)){
          if(target || !reachable(point))continue;
          score+=stationMeters;
        }
        if(score<best){target=point;best=score;}
      }
    }
    if(target)exit={...target,edge:x,origin:z,obstacles,
      distance:Math.hypot(target.x-p.x,target.z-p.z),movedAt:stationTime};
    else if(exit)exit.movedAt=stationTime;
    p.hallExit=exit;
  }
  if(!exit)return false;
  if(exit.kind==="elevator" && (exit.joinedAt!=null || Math.hypot(p.x-exit.x,p.z-exit.z)<4.5*stationMeters)){
    if(waitForStationLift(p,exit,obstacles,elapsed))return false;
  }
  if(exit.kind==="stairs"){
    const [c,s]=stationFixturePose(exit.fixture);
    const dx=p.x-exit.fixture.x,dz=p.z-exit.fixture.z;
    const along=(dx*c-dz*s)/stationMeters,across=(dx*s+dz*c)/stationMeters;
    // Enter anywhere on the clear part of the landing, even if another
    // walker occupies the original aim point. Never cross the side rails.
    if(along>=0 && along<1.65 && Math.abs(across)<1.25){
      const choices=portals.filter(q=>q.fixture===exit.fixture);
      // Use the outside strip too when no one is coming up that side.
      // This also lets the first person in a dense crowd get off the landing
      // without having to sidestep across two occupied streams.
      if(across<-.22){
        const [x,,z]=stationFixturePoint(exit.fixture,[exit.near*stationMeters,0,-.52*stationMeters]);
        choices.push({...exit,x,z,lateral:-.52});
      }
      choices.sort((a,b)=>Math.abs(a.lateral-across)-Math.abs(b.lateral-across));
      const clear=choices.find(q=>stationStairClear(q,false));
      if(clear && along<=.57 && Math.abs(across)<=.66 && Math.abs(clear.lateral-across)<=.30 &&
          stationClearSegment(p.x,p.z,clear.x,clear.z,obstacles)){
        startStationPortalTrip(item,{...clear,near:along,entryLateral:across},false,stationTime);
        return false;
      }
      const goal=clear??choices[0];
      if(goal && Math.abs(across-goal.lateral)<.82){
        if(clear || along>.84){
          const wait=clear?0:.54*stationMeters;
          walkStationHall(p,goal.x+c*wait,goal.z-s*wait,elapsed);
        }else advancePassengerGait(p,0,elapsed);
        return false;
      }
    }
    // Still approaching from the side. A stair trip only starts on the landing.
    walkStationHall(p,exit.x,exit.z,elapsed);
    return false;
  }
  if(exit.kind==="escalator" && Math.hypot(p.x-exit.x,p.z-exit.z)<1.3*stationMeters){
    const {left,lateral}=stationEscalatorRide(p,exit.fixture,false);
    const leader=stationEscalatorAhead(item,exit,false,left);
    if(leader && leader.portalTrip.escalator.distance<.57){
      const [x,,z]=stationFixturePoint(exit.fixture,[(exit.near+.56)*stationMeters,0,lateral*stationMeters]);
      exit.movedAt=stationTime;
      walkStationHall(p,x,z,elapsed);
      return false;
    }
  }
  const reached=()=>(exit.id?Math.hypot(exit.x-p.x,exit.z-p.z)<=.10*stationMeters:
    direction*(p.x-exit.x)>=-.14*stationMeters) &&
    stationClearSegment(p.x,p.z,exit.x,exit.z,obstacles);
  if(!reached())walkStationHall(p,exit.x,exit.z,elapsed);
  if(!reached())return false;
  if(exit.id){startStationPortalTrip(item,exit,false,stationTime);return false;}
  return true;
}

function stationQueuePortalMouths(p){
  const radius=stationWalkingRadius(p);
  const key="queue-mouth:"+radius+":"+p.side;
  if(!stationNavigationCache.has(key))stationNavigationCache.set(key,
    Object.entries(stationFixtures).flatMap(([id,fixture])=>{
      const kind=stationFixtureKind(id);
      if(!isStationPortal(kind) || fixture.side!==p.side)return [];
      const width=stationPortalSizes[kind][1];
      return [stationObstacle(radius,stationFixturePose(fixture),
        [-.04,.58,-width,width].map(value=>value*stationMeters))];
    }));
  return stationNavigationCache.get(key);
}

function stationCounterQueuePoint(item,contact,front,preceding,now){
  const {p}=item, side=p.side==="tx"?1:-1,head={x:side*front,z:contact.z};
  const key=contact.id+":"+p.side;
  const current=item.queueWait?.key===key?item.queueWait:null;
  const leader=preceding?.p;
  const planned=preceding?.queueWait?.key===key?preceding.queueWait.point:null;
  const gap=leader?stationBodyClearance(p,leader)+.19*stationMeters:(p.seated || p.largeCase?.77:.59)*stationMeters;
  // When the previous person reaches the line, follow their actual position.
  // While the line is forming, allow room for them to walk into it first.
  const followsBody=planned && Math.hypot(leader.x-planned.x,leader.z-planned.z)<.55*gap;
  const base=followsBody?leader:planned??head;
  if(current && current.leader===leader && now<current.reviewAt &&
    Math.hypot(current.baseX-base.x,current.baseZ-base.z)<.42*gap)return current.point;
  const [left,right]=stationWorldLateralBounds(),edge=stationFloorDepth()-.19;
  const obstacles=stationNavigationObstacles(p);
  const mouths=stationQueuePortalMouths(p);
  const traffic=observeCounterQueueTraffic(item,now);
  const older=[];
  for(let node=preceding;node && older.length<10;node=node.queuePredecessor){
    if(node.queueWait?.key===key && node.queueWait.point)older.push(node.queueWait.point);
  }
  const tailX=base.x-head.x,tailZ=base.z-head.z;
  const bearing=Math.hypot(tailX,tailZ)>.12?Math.atan2(tailZ,tailX):side===1?0:Math.PI;
  const options=[];
  const consider=(point,turn=0)=>{
    if(point.z<left+.09 || point.z>right-.09 || Math.abs(point.x)>edge || side*(point.x-head.x)<-.10 ||
      !stationClearSegment(point.x,point.z,point.x,point.z,obstacles) ||
      !stationClearSegment(point.x,point.z,point.x,point.z,mouths))return;
    const separation=Math.hypot(point.x-base.x,point.z-base.z);
    if(separation<gap*.83 || separation>gap*1.65 || older.some(other=>Math.hypot(point.x-other.x,point.z-other.z)<gap*.82))return;
    const walk=Math.hypot(point.x-p.x,point.z-p.z);
    const direct=stationClearSegment(p.x,p.z,point.x,point.z,obstacles);
    const cost=Math.abs(separation-gap)*.91+turn*.11*stationMeters+walk*.16+
      (direct?0:.43*stationMeters)+counterQueueTrafficCost(point,traffic,now)+
      (current?.point?Math.hypot(point.x-current.point.x,point.z-current.point.z)*.17:0);
    options.push({point,cost,direct});
  };
  if(current?.point)consider(current.point,Math.abs(angleDifference(Math.atan2(current.point.z-base.z,current.point.x-base.x),bearing)));
  const preferred=Math.sign(p.z-base.z) || (p.number%2?1:-1);
  for(const distance of [gap,1.32*gap,1.58*gap]){
    for(const bend of [0,.40,-.40,.78,-.78,1.19,-1.19,1.59,-1.59,2.03,-2.03,2.54,-2.54]){
      const direction=bearing+preferred*bend;
      consider({x:base.x+Math.cos(direction)*distance,z:base.z+Math.sin(direction)*distance},Math.abs(bend));
    }
  }
  options.sort((a,b)=>a.cost-b.cost);
  const point=options.find(option=>option.direct || stationHallWaypoint(p,option.point.x,option.point.z,obstacles))?.point??null;
  item.queueWait={key,leader,point,baseX:base.x,baseZ:base.z,
    reviewAt:now+Math.max(210,(p.reactionMs??400)*(p.phoneBrowsing?1.4:1))};
  return point;
}

