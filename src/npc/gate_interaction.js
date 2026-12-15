function startStationCard(p,now){
  const reader=readCandidate(p,p.side);
  if(!reader || reader.distance>fareMediaReach || !canRead(p.side))return false;
  const card=p.stationCard, entry=p.side==="tx";
  // Both legs on the linked IC. Settle the simulated conventional fare
  // on transfer into the Shinkansen, where the local journey ends.
  const journey=shinkansenOperator?evaluateShinkansenIC(card,p.side,p.kind,p.transfer,shinkansenTestFare(p.kind)):
    p.transfer?evaluateConventionalTransfer(card,p.side,p.kind,p.commuter?"pass":"sf"):null;
  const debit=journey?.debit??(!entry && !p.commuter?testFares[p.kind]:0);
  const faultResponse=["multiple-cards","declined"].includes(p.fareFault) || p.fareFault==="balance" && card.balance<100?p.fareFault:null;
  const result=faultResponse??(card.invalid?(p.ex?"declined":entry?"sequence":"balance"):journey?.response??
    (entry===card.inside?"sequence":card.balance<debit?"balance":p.commuter?"pass":"sf"));
  if(!beginCardRead(fare,p.side,p.kind,now,result,card.id,debit))return false;
  fare.read.stationActor=p;
  fare.read.journey=journey;
  fare.read.magneticOwner=p.magneticOwner;
  associateGateCardRead(fare.read);
  presentCard(p,reader.position,now);
  stationBeginFareAttempt(p,now);
  p.slipAt=p.shortTap?now+65:null;
  logEvent("IC",p.phoneTap?"NPCがスマートフォンをタッチ":"NPCがICカードをかざす",
    {side:p.side,traveler:p.number,media:stationActorMedia(p)});
  return true;
}
const stationActorMedia=p=>p?.magnetic?"磁気券":
  shinkansenProducts[p?.stationCard?.shinkansenProduct]?.split("（")[0]??(p?.commuter?"IC定期券":"ICのSF");

function applyShinkansenCredit(credit,journey,card,traveler,now){
  credit.display=shinkansenProducts[journey.product].split("（")[0];
  credit.journeyProduct=journey.product;
  credit.debit=journey.debit;
  // A prepaid trip (including a zero-debit EX or e-ticket) still has a
  // card balance. Keep the amount at read time, not the next card's value.
  credit.balanceText=balanceLabel(card.balance,card.balanceMode??"normal");
  if(journey.product==="ex" && credit.side==="tx" && traveler){
    issueStationExSlip(activeLane(),traveler,now,credit.side,credit);
  }
}

function rejectStationActor(station,p,now,waitForPaper=false){
  if(p.phase==="retreat" || p.phase==="confused")return;
  const direction=p.side==="tx"?1:-1;
  const exit=farPair(p.side), distance=(p.x-barrierX[exit])*direction;
  const returned=station.lane.fare.magneticErrorTicket;
  const late=returned && returned.owner===p.magneticOwner && returned.slot==="return" &&
    (returned.phase==="returning" || returned.phase==="ready") &&
    p.phase==="reading" && station.flaps[exit].value<.32 && p.moveSpeed>.20 && distance<p.moveSpeed*.28;
  if(waitForPaper && !late)return;
  if(late)p.lateErrorPickup=returned;
  p.phase=(p.continueOnError || late) && p.phase==="reading"?"push":p.reaction==="pause"?"confused":"retreat";
  if(p.phase==="push")stationSceneEvent("読み取りエラーの後も進む旅客",station,p);
  if(p.phase==="confused"){
    p.moveSpeed=0;
    p.hesitateUntil=now+1900+stationRandom()*2200;
    stationSceneEvent("エラーで立ち止まり、周囲を見回す旅客",station,p);
  }
  if(p.phase!=="push" && !p.seated){
    p.ambientCue={kind:"look-back",side:p.idleSide??1,at:now,seconds:1.1+(p.number%4)*.17};
  }
  if(p.phase!=="push")stationTotals.rejected++;
  const rejected=activeLane().ticketOutlets?.[p.side];
  noteStationIncident(p,"ticket",station.lane,p.side,now,{fareError:fare.errorKind});
  if(p.phase!=="push" && rejected?.owner===p.magneticOwner && rejected.errorKind && !p.leavePaperBehind){
    p.phase="collect-rejected";
    p.rejectedTicket=rejected;
    p.collectRejectedUntil=now+4500;
    return;
  }
  const ticket=activeLane().ticketOutlets?.[p.side];
  if(ticket?.owner===p.magneticOwner && ticket!==p.lateErrorPickup){
    if(ticket.ex)flagUnclaimedExSlip(activeLane(),p,now);
    else markMagneticTicketUnclaimed(activeLane(),ticket,now);
  }
}

function stationFollowingClearance(a,b){
  if(a.seated || b.seated)return .96*stationMeters;
  const linked=a.familyParent===b || b.familyParent===a;
  if(a.baggage==="stroller" || b.baggage==="stroller" || linked)return .29;
  // Leave room for the preceding passenger to slow down and lift the paper.
  // The follower can still reach the reader while the lead is at the outlet.
  if(a.misuseLeader===b)return Math.max(.15,stationBodyClearance(a,b)*.70);
  // The wheels trail the person in a narrow passage. Keep that footprint
  // even while they slow down to take their ticket.
  const inTransit=b.phase==="reading" || b.phase==="cross";
  const stride=inTransit?.55*stationMeters:.22;
  const luggage=b.baggage==="suitcase"?(inTransit?.86:.59)*stationMeters:0;
  const collecting=b.phase==="cross" && (b.waitedAtExit || b.ex || (b.magnetic && !b.magneticTicket));
  return Math.max(stride,luggage,collecting?.37:0);
}

function stationApronDetour(station,p,x,z,offset=0,inHall=false){
  const direction=p.side==="tx"?1:-1;
  const depth=inHall?gateX(station.lane):0;
  const currentX=p.x-depth,currentZ=p.z-offset;
  x-=depth;
  if((x-currentX)*direction>.01)return null;
  const player=stationaryStationPlayer(station,stationTime);
  const obstacle=[player,...station.actors.filter(other=>other.phase==="confused")].find(other=>{
    if(!other || other===p || other.x*direction<stationApronClearance)return false;
    const ahead=(currentX-other.x)*direction;
    return ahead>-.22 && ahead<.53 && (x-other.x)*direction<.20 && Math.abs(other.z-z)<.24;
  });
  if(!obstacle)return null;
  const clearance=p.seated || p.baggage==="stroller" || p.largeCase ? .29 : .23;
  const routes=[obstacle.z-clearance,obstacle.z+clearance].filter(lateral=>Math.abs(lateral)<.32);
  const front=direction*Math.max(direction*x,Math.min(direction*currentX,direction*obstacle.x+.17));
  if(!routes.length)return {x:depth+front,z:currentZ,obstacle};
  const lateral=routes.reduce((best,candidate)=>Math.abs(currentZ-candidate)<Math.abs(currentZ-best)?candidate:best);
  // Close the longitudinal gap as lateral clearance opens up. An L-shaped
  // path makes the traveler stop and side-step before every pass.
  const clearanceRatio=clamp((Math.abs(currentZ-obstacle.z)-.075)/Math.max(.01,clearance-.075),0,1);
  const after=direction*Math.max(direction*x,.57);
  return {x:depth+front+(after-front)*smoothWalletStep(clearanceRatio),z:lateral,obstacle};
}

function stationPlayerAtExit(station,side){
  if(!stationPlayer)return null;
  const {x,z}=stationPassengerScenePoint(stationPlayer);
  const local=gateRelativePoint(station.lane,x,z);
  const depth=local.x*(side==="tx"?-1:1);
  return depth>=.52 && depth<=.94 && Math.abs(local.z)<=station.lane.width/2+.12?local:null;
}

function stationExitAroundPlayer(station,p,x,z){
  const {lane}=station,exit=p.side==="tx"?-1:1;
  const other=stationPlayer;
  if(p===other || (x-p.x)*exit<=0 || p.x*exit<.20)return null;
  const local=stationPlayerAtExit(station,p.side);
  const from=p.x*exit;
  if(!local || local.x*exit-from<-.12)return null;
  const gap=stationBodyClearance(p,other)+.038*stationMeters;
  if(!p.exitDetour && local.x*exit-from>gap+.14)return null;
  if(!p.exitDetour && Math.abs(local.z-z)>=gap && Math.abs(local.z-p.z)>=gap)return null;
  const side=p.exitDetour?.side??(local.z>0?-1:local.z<0?1:(p.number%2?1:-1));
  const cabinetEnd=.56;
  const insideLimit=Math.max(0,lane.width/2-.041);
  const route=[side,-side].map(side=>{
    const around=local.z+side*gap;
    const lateral=clamp(around,-insideLimit,insideLimit);
    return {side,around,lateral};
  }).find(({around,lateral})=>canWalkAt(exit*cabinetEnd,around) &&
    canWalkAt(exit*Math.min(from+.03,cabinetEnd),from<cabinetEnd?lateral:around));
  if(!route)return {x:p.x,z:p.z,obstacle:other};
  p.exitDetour={side:route.side};
  if(from<cabinetEnd-.003){
    // Gain room inside the cabinet before walking around the person in the hall.
    const along=Math.abs(p.z-route.lateral)>.018?Math.min(cabinetEnd,from+.045):cabinetEnd;
    return {x:exit*along,z:route.lateral,obstacle:other};
  }
  const clear=Math.abs(p.z-local.z)>=gap*.86;
  return {x:clear?x:p.x,z:route.around,obstacle:other};
}

function stationFlapStandOff(p){
  return stationBodyRadius(p,1,0,0)+(p.hurry?.045:.085)*stationMeters;
}

// React to the visible movement of a leaf. Reduce the desired walking speed
// and let the gait and the normal contact solver handle the remaining momentum.
function stationFlapPace(station,p,entry,now){
  let nearest=Infinity,obstacle=null;
  for(const pair of flapPairs){
    const gap=entry*(p.x-barrierX[pair]);
    const motor=station.flaps[pair];
    if(gap<0 || gap>=nearest || motor.value<.06 || !hasPhysicalFlap(station.lane,pair))continue;
    nearest=gap;
    obstacle=pair;
  }
  if(!obstacle){p.flapNotice=null;return 1;}
  if(p.flapNotice?.pair!==obstacle){
    const busy=p.phoneLook>.35 || p.magneticReach;
    const delay=(p.reactionMs??400)*(busy?.64:.42);
    p.flapNotice={pair:obstacle,reactAt:now+delay};
  }
  if(p.flapContact?.pair===obstacle)p.flapNotice.reactAt=now;
  if(now<p.flapNotice.reactAt)return 1;
  const room=Math.max(0,nearest-stationFlapStandOff(p));
  const deceleration=(p.seated?1.4:p.hurry?2.6:2.1)*stationMeters;
  return Math.sqrt(2*deceleration*room)/Math.max(.01,p.speed);
}

function walkBetweenTravelers(station,p,x,z,elapsed,pace=1,forwardPath=false){
  const leaving=p.phase==="cross" || p.phase==="push";
  const exitDetour=leaving?stationExitAroundPlayer(station,p,x,z):null;
  p.laneExitYield=!!exitDetour;
  if(exitDetour)p.waitedAtExit=true;
  else p.exitDetour=null;
  const detour=exitDetour??stationApronDetour(station,p,x,z);
  if(detour){x=detour.x;z=detour.z;}
  const direction=Math.sign(x-p.x);
  let sidestepping=false;
  p.laneFollowing=null;
  const entry=p.side==="tx"?1:-1;
  if(direction===entry && (p.phase==="retreat" || p.phase==="backoff" || p.stationRecovery?.direction===entry)){
    // Turning to leave is visible even when the next step is still blocked.
    p.facing+=angleDifference(-entry*Math.PI/2,p.facing)*Math.min(1,elapsed*11);
  }
  if(direction && !p.stationRecovery){
    const people=stationPlayer?.station===station?[...station.actors,stationPlayer]:station.actors;
    const backingOut=direction===entry;
    const currentIndex=people.indexOf(p);
    for(const [index,other] of people.entries()){
      if(other===p || other===detour?.obstacle)continue;
      const distance=direction*(other.x-p.x);
      const aheadOnTie=other===stationPlayer || (backingOut?index>currentIndex:index<currentIndex);
      if(distance<0 || (distance===0 && !aheadOnTie))continue;
      const clearance=stationFollowingClearance(p,other);
      const canPass=backingOut || other===stationPlayer || direction*stationSeenVelocity(other,stationTime)<-.04;
      const apron=canPass && Math.abs(other.x)>=.62 && Math.abs(p.x)>=.62 && p.x*other.x>0;
      const sideClearance=(p.seated || other.seated || p.largeCase || other.largeCase) ? .24 : .17;
      if(apron && Math.abs(other.x-p.x)<clearance+.08){
        const sideStep=sideClearance+.05;
        z=clamp(other.z+(other.z>0?-sideStep:sideStep),-.30,.30);
        sidestepping=true;
      }
      if((apron || station.lane.width>.4) &&
         Math.min(Math.abs(other.z-p.z),Math.abs(other.z-z))>sideClearance &&
         (other.z-p.z)*(other.z-z)>0)continue;
      const limit=other.x-direction*clearance;
      if(direction*(x-limit)>0){
        x=direction*(limit-p.x)>0?limit:p.x;
        const available=Math.max(0,direction*(limit-p.x));
        const following=other!==stationPlayer && other.side===p.side && !backingOut &&
          direction*stationSeenVelocity(other,stationTime)>=-.04;
        if(following){
          if(available<.05)p.laneFollowing=other;
          pace=Math.min(pace,stationQueueMotion(p,other,-direction,stationTime).pace);
        }else if(available<.23)pace=Math.min(pace,.46+available/.23*.54);
      }
    }
  }
  if(direction===-entry && (p.phase==="reading" || p.phase==="cross") && !p.stationRecovery){
    pace=Math.min(pace,stationFlapPace(station,p,entry,stationTime));
  }
  if(forwardPath && !detour && !sidestepping){
    const lateral=Math.abs(x-p.x)*.35;
    z=clamp(z,p.z-lateral,p.z+lateral);
  }
  const position=gateLocalPoint(station.lane,p.x,p.z);
  const people=stationPeopleInBounds(p,position.x,position.z,position.x,position.z,1.12,true,station);
  const movingRead=p.phase==="approach" && !p.stopAtReader && !p.seated;
  const continuing=(forwardPath || movingRead) && !detour && !p.laneFollowing && Math.abs(x-p.x)>.09;
  return walkStationActor(p,x,z,elapsed,true,pace,null,station.lane.offset,!continuing,people);
}

function stationReaderTurn(station,p){
  const direction=p.side==="tx"?1:-1;
  const returnsPaper=p.magnetic;
  return !station.actors.some(other=>other!==p && other.side===p.side &&
    direction*(p.x-other.x)>0 && (other.phase==="approach" || other.phase==="retap" ||
      (returnsPaper && other.exSlipPending)));
}

function observedStationRetreat(p,station,now){
  const direction=p.side==="tx"?1:-1;
  const ahead=station.actors.filter(other=>other!==p && other.side===p.side && Math.abs(other.z-p.z)<.23 &&
    (p.x-other.x)*direction>0).sort((a,b)=>(b.x-a.x)*direction)[0];
  const near=ahead && Math.abs(p.x-ahead.x)<stationFollowingClearance(p,ahead)+.12;
  const backingOut=near && (direction*stationSeenVelocity(ahead,now)>.042 ||
    Math.sin(ahead.facing??direction*Math.PI/2)*direction<-.64);
  if(!backingOut){
    p.observedRetreat=null;
    return false;
  }
  if(p.observedRetreat?.person!==ahead)p.observedRetreat={person:ahead,at:now};
  return now-p.observedRetreat.at>=Math.max(160,(p.reactionMs??400)*.72);
}

function prepareStationMisuse(station,p,now,elapsed){
  if(!p.fareMisuse || p.freeChild || p.phase!=="approach")return false;
  const direction=p.side==="tx"?1:-1;
  if(p.fareMisuse==="follow"){
    const leader=station.actors.find(other=>other!==p && other.side===p.side &&
      other.readResult==="accepted" && other.phase==="cross" && (p.x-other.x)*direction>0);
    if(!leader){
      p.misuseWaitUntil??=now+2100+(p.reactionMs??450);
      if(now>p.misuseWaitUntil){p.fareMisuse=null;return false;}
      walkBetweenTravelers(station,p,direction*.58,0,elapsed,.76);
      return true;
    }
    p.misuseLeader=leader;
  }else{
    if(p.x*direction>.52){
      walkBetweenTravelers(station,p,direction*.48,0,elapsed,.88);
      return true;
    }
    p.walletMode="slide";
    p.walletSide=walletFaceForHeading(p.facing);
  }
  p.phase="push";
  p.misuseStarted=now;
  stationSceneEvent(p.fareMisuse==="follow"?"直前の旅客に続いて無断で通ろうとする":
    "財布をセンサ窓に押し当てようとする",station,p);
  return true;
}

function observeStationMisuse(station,p,now,elapsed){
  if(p.misuseStarted==null || p.misuseRecognized)return;
  const {lane}=station;
  const following=p.misuseLeader && station.actors.includes(p.misuseLeader) &&
    p.misuseLeader.readResult==="accepted" && p.readResult!=="accepted" &&
    Math.hypot(p.x-p.misuseLeader.x,p.z-p.misuseLeader.z)<.57*stationMeters;
  const holding=p.fareMisuse==="wallet" && p.walletContact?.weight>.55 && p.walletContact.to===1;
  if(!following && !holding)return;
  recordStationWitness(lane,p,p.side,holding?"wallet":"follow",gateLocalPoint(lane,p.x,p.z),now,elapsed);
}

function recordStationWitness(lane,p,side,reason,{x,z},now,elapsed,leader=p.misuseLeader){
  if(stationStaffPausedAt!=null)return;
  if(p.misuseRecognized || stationFareCommitted(lane,p) || p.freeChild)return;
  const attention=p.misuseAttention??=new WeakMap();
  const obscuredByBag=reason==="follow" && (p.raisedBag || leader?.raisedBag);
  for(const staff of stationStaff.values()){
    if(staff.crossing)continue;
    const seen=attention.get(staff);
    if(seen?.at===now && seen.reason===reason)continue;
    const dx=x-staff.x,dz=z-staff.z, distance=Math.hypot(dx,dz)/stationMeters;
    const level=Math.max(0,stationStaffStrictness.indexOf(staff.home.strictness));
    const facing=staff.facing+(staff.headTurn??0);
    const vision=-(Math.sin(facing)*dx+Math.cos(facing)*dz)/Math.max(.001,distance*stationMeters);
    const inView=distance<2.7+level*.35 && (distance<.42 && vision>0 || vision>.28);
    const crowd=inView?stationCrowdOcclusion(staff,p,z,x):0;
    const distracted=staff.job && staff.job.p!==p || staff.stationRole==="counter" && !stationStaffAvailable(staff);
    const close=inView && distance<1.65 && vision>.60 && crowd===0 && !distracted;
    const clear=inView && crowd<(level>=3?2:1) && (!distracted || distance<1 && vision>.75);
    const dt=seen?.reason===reason?clamp((now-seen.at)/1000,0,.075):elapsed;
    const previous=seen?.reason===reason?Math.max(0,seen.exposure-Math.max(0,now-seen.at-95)*.0012):0;
    const contrast=(obscuredByBag?(close?.80:.37):1)*(crowd?.46:1)*(distracted?.37:1);
    const exposure=clear?previous+dt*(1-distance*.13)*contrast:Math.max(0,previous-dt*1.4);
    attention.set(staff,{at:now,reason,exposure});
    if(exposure<(close?.17:.49-level*.05))continue;
    const incident=noteStationIncident(p,"fare-misuse",lane,side,now,{reason});
    incident.observer=staff;
    if(p.gateTransit?.lane===lane)p.gateTransit.witness=incident;
    p.misuseRecognized=true;
    logEvent("駅員","通行の異常に気づく",{role:staff.stationRole,lane:laneNumber(lane),traveler:p.number,reason});
    if(staff.job?.p===p){
      Object.assign(staff.job,{incident,calledAt:null});
      stationStaffCall(staff,staff.job,now,z);
    }
    return;
  }
}

function observeUnpresentedPassage(station,p,transit,from,to,now){
  const {lane}=station, direction=transit.side==="tx"?1:-1;
  if(p.misuseRecognized || stationFareCommitted(lane,p) || to.x*direction>.29 ||
    (from.x-to.x)*direction<=.0001 || p.kind==="child" || p.manual && p.height*cabinetLengthCm<136)return;
  const people=stationPlayer?.station===station?[...station.actors,stationPlayer]:station.actors;
  const following=people.find(leader=>{
    if(leader===p || (leader.gateTransit?.side??leader.side)!==transit.side || !stationFareCommitted(lane,leader))return false;
    const gap=(to.x-leader.x)*direction;
    return gap>0 && gap<.79*stationMeters && Math.abs(to.z-leader.z)<.22;
  });
  const reason=following?"follow":transit.foreignSurplus?"surplus":null;
  const elapsed=clamp((now-(transit.observedAt??now))/1000,0,.075);
  transit.observedAt=now;
  if(reason)recordStationWitness(lane,p,transit.side,reason,gateLocalPoint(lane,to.x,to.z),now,elapsed,following);
}

function updateStationPassagePosture(station,p,direction,elapsed,x=p.x){
  if(!p.passagePosture)return;
  const approach=x*direction;
  const active=!p.stationRecovery && ["approach","reading","cross","push"].includes(p.phase);
  const start=p.passagePosture==="arch-back" ? 1.12 : 1.20;
  const desired=active?smoothWalletStep(clamp((start-approach)/(start-.64),0,1))*
    smoothWalletStep(clamp((approach+.78)/.25,0,1)):0;
  const previous=p.postureBlend??0;
  p.postureBlend=previous+clamp(desired-previous,-elapsed*4.5,elapsed*4.5);
  p.posture=p.postureBlend?p.passagePosture:"upright";
  if(!p.passagePostureLogged && p.postureBlend>.30){
    p.passagePostureLogged=true;
    stationSceneEvent(p.passagePosture==="arch-back"?"上体を後ろに反らせて通る旅客":
      "手前から体を斜め横に傾けて通る旅客",station,p);
  }
}

function walkDuringStationRead(station,p,now,elapsed){
  const {lane}=station;
  const direction=p.side==="tx"?1:-1;
  if(p.magneticReach==="insert" && p.phoneTransfer && now<p.cardAt+85){
    const reach=p.reader[0]+direction*.07;
    const x=direction*Math.min(p.x*direction,Math.max(reach*direction,p.x*direction-.035));
    walkBetweenTravelers(station,p,x,p.z,elapsed,.32);
    return;
  }
  const attempt=p.stationMedia;
  if(attempt?.expectPaper){
    const outlet=magneticPoint(lane,p.side,"return");
    const takingInStride=!p.stopAtReader && !p.seated && p.baggage!=="stroller";
    const waitX=takingInStride?barrierX[farPair(p.side)]+direction*stationFlapStandOff(p):
      outlet[0]-gateX(lane)+direction*(p.seated?.15:.072);
    const x=direction*Math.min(p.x*direction,waitX*direction);
    const reached=walkBetweenTravelers(station,p,x,(outlet[2]-lane.offset)*.24,elapsed,.90);
    if(reached && Math.abs(p.x-waitX)<.015 && !p.loggedTicketWait){
      p.loggedTicketWait=true;
      logEvent("駅運用","取出口の手前で発券を待つ",{traveler:p.number,side:p.side,count:attempt.count});
    }
  }else if(p.magnetic || !p.stopAtReader && p.caseHand!==1){
    const waitX=p.magnetic?barrierX[farPair(p.side)]+direction*.11:direction*.35;
    walkBetweenTravelers(station,p,direction*Math.min(p.x*direction,waitX*direction),p.z,elapsed,p.magnetic?.88:p.running?.32:.63);
  }
}

function stepStationFareAttempt(station,p,now,elapsed){
  const answer=stationPerceivedFare(p,now);
  const returningPaper=p.magnetic && station.lane.ticketHandler?.owner===p.magneticOwner;
  if(!answer || answer.result==="accepted" && p.stationMedia?.expectPaper && returningPaper){
    walkDuringStationRead(station,p,now,elapsed);
    return;
  }
  p.fareAdvice=answer.advice;
  if(answer.result==="error" && returningPaper && answer.advice!=="jam" && answer.advice!=="unresponsive"){
    rejectStationActor(station,p,now,true);
    if(p.phase!=="reading")p.stationMedia=null;
    return;
  }
  if(p.cardHeld){p.cardHeld=false;p.cardUpAt=now;}
  p.stationMedia=null;
  if(answer.result==="accepted")p.phase="cross";
  else if(stationFareRecoveryChoice(p,{atReader:true})==="retap"){
    p.retriedHere=true;
    p.phase="retap";
    p.retryAt=now+410+stationRandom()*360;
  }else if(answer.advice==="unresponsive"){
    p.waitingForReaderAt=now;
    p.phase="backoff";
  }else rejectStationActor(station,p,now);
}

function stepStationActor(station,now,elapsed){
  const p=passenger,lane=station.lane;
  if(!p || p.stationHeldBy===stationPublicWitness?.person && stationPublicWitness)return;
  if(p.magneticReach && now>=p.cardUpAt+160)p.magneticReach=null;
  const direction=p.side==="tx"?1:-1;
  updateStationPassagePosture(station,p,direction,elapsed);
  if(p.phase==="collect-rejected"){
    if(p.magneticTicket || now>=p.collectRejectedUntil){
      if(!p.magneticTicket && p.rejectedTicket?.phase==="ready")
        markMagneticTicketUnclaimed(lane,p.rejectedTicket,now);
      p.rejectedTicket=null;
      p.phase="retreat";
      return;
    }
    const ticket=p.rejectedTicket;
    const point=magneticPoint(lane,p.side,ticket?.slot??"inlet"),x=point[0]-gateX(lane)+direction*.045;
    const z=clamp(point[2]-lane.offset,-lane.width/2+.052,lane.width/2-.052);
    walkBetweenTravelers(station,p,x,z,elapsed,.72);
    if(!lane.ticketPickup && !p.magneticReach)takeMagnetic(now);
    return;
  }
  if(p.stationRecovery){
    const recovery=p.stationRecovery;
    const exit=recovery.direction;
    walkBetweenTravelers(station,p,exit*.94,recovery.lateral??(Math.abs(p.x)<.54?0:p.z),elapsed,.86);
    return;
  }
  if(lane.reset){
    if(p.phase==="approach" || p.phase==="retap"){
      walkBetweenTravelers(station,p,direction*Math.max(.65,direction*p.x),p.z,elapsed);
      return;
    }
    if(p.phase==="reading"){
      if(p.cardHeld){p.cardHeld=false;p.cardUpAt=now;}
      p.magneticReach=null;
      p.stationMedia=null;
      p.phase=p.readResult==="accepted"?"cross":p.magnetic?"retreat":"backoff";
    }
  }
  let shouldYield=false;
  if(p.phase==="approach"){
    const decision=stationGateDecision(station,p,now,{atMouth:true});
    shouldYield=decision.action==="yield";
    if(decision.action==="transfer")p.avoidingLane=decision.station.lane.id;
    if(p.avoidingLane)p.phase="backoff";
    else if(decision.fault && decision.action==="wait"){
      if(p.x*direction<.64){
        p.waitingForReaderAt=null;
        p.phase="backoff";
      }else{
        p.moveSpeed=Math.max(0,(p.moveSpeed??0)-1.95*elapsed);
        advancePassengerGait(p,0,elapsed);
        return;
      }
    }
  }else if((p.phase==="cross" || p.phase==="push") && !stationFareCommitted(lane,p)){
    shouldYield=observedStationRetreat(p,station,now);
  }
  if(shouldYield){
    const other=p.observedRetreat.person;
    p.retreatYield={other,lateralSide:other.z>0?-1:1,resumePhase:p.phase};
    p.phase="yield-retreat";
    p.waitingForReaderAt=null;
    p.readerProgress=null;
  }
  if(p.phase==="yield-retreat"){
    const {other,lateralSide,resumePhase}=p.retreatYield;
    if(!station.actors.includes(other) || (other.x-p.x)*direction>.18 ||
      -direction*stationSeenVelocity(other,now)>.08 && direction*Math.sin(other.facing)>.64){
      p.phase=resumePhase;
      p.retreatYield=null;
      p.laneProgress=null;
      return;
    }
    const lateral=lateralSide*Math.min(.32,Math.max(.095,lane.width/2-.035));
    const passingRoom=.67+stationFollowingClearance(p,other);
    walkBetweenTravelers(station,p,direction*Math.max(passingRoom,Math.abs(p.x)),lateral,elapsed,.72);
    return;
  }
  if(p.phase==="backoff"){
    walkBetweenTravelers(station,p,direction*.96,-.12,elapsed);
    return;
  }
  if(p.phase==="confused"){
    p.lookTarget=p.stationAssistanceLook?.until>now?p.stationAssistanceLook.angle:
      .63*Math.sin((p.hesitateUntil-now)/490);
    if(now>=(p.hesitateUntil??now))p.phase="retreat";
    return;
  }
  if(p.phase==="retap" && now<p.retryAt){p.moveSpeed=0;return;}
  if(p.phase==="approach" || p.phase==="retap"){
    if(prepareStationMisuse(station,p,now,elapsed))return;
    if(p.withoutFare){
      if(p.freeChild && !stationGuardianCanCross(station,p)){
        p.moveSpeed=0;
        return;
      }
      p.phase=p.forcedPass?"push":"cross";
      if(p.forcedPass)stationSceneEvent("きっぷを使わずに進む旅客",station,p);
      return;
    }
    const retry=p.phase==="retap";
    const inlet=magneticPoint(lane,p.side,"inlet");
    const laneReader=!p.magnetic && (lane.width>.4 || p.seated)?readCandidate(p,p.side)?.position:null;
    const x=laneReader?laneReader[0]+direction*(p.seated?.075:.11):direction*Math.min(.5,Math.abs(inlet[0]-gateX(lane))+.055);
    const chairClearance=Math.max(0,lane.width/2-31/cabinetLengthCm);
    const z=p.seated && laneReader?clamp(laneReader[2],-chairClearance,chairClearance):
      laneReader?laneReader[2]*.38:(inlet[2]-lane.offset)*.26;
    const arrived=walkBetweenTravelers(station,p,x,z,elapsed);
    const atReadingPoint=Math.abs(p.x-x)<.009 && Math.abs(p.z-z)<.012;
    // A leading traveler can be stopped just short of the exact reading point
    // by local clearance. Start timing the retry from the last actual progress.
    if(stationReaderTurn(station,p) && Math.abs(p.x-x)<.17){
      const remaining=Math.hypot(p.x-x,p.z-z);
      if(!p.readerProgress || p.readerProgress.distance-remaining>.02){
        p.readerProgress={distance:remaining,at:now};
      }else if(now-p.readerProgress.at>4900){
        p.waitingForReaderAt??=p.readerProgress.at;
        p.fareAdvice="unresponsive";
        if(p.magneticTicket && !magneticBatchError(p.magneticTicket,p.side,p.transfer))
          noteStationIncident(p,"ticket",lane,p.side,now,{requestedHelp:true,reason:"reader-unavailable"});
        p.readerProgress=null;
        p.phase="backoff";
        return;
      }
    }else p.readerProgress=null;
    if(p.x*direction>Math.abs(x)+.085 || (p.stopAtReader && !p.magnetic && !retry && !atReadingPoint))return;
    if(atReadingPoint || (arrived && Math.abs(p.x-x)<.045))p.waitingForReaderAt??=now;
    if(now-(p.waitingForReaderAt??now)>4300){
      p.fareAdvice="unresponsive";
      if(p.magneticTicket && !magneticBatchError(p.magneticTicket,p.side,p.transfer))
        noteStationIncident(p,"ticket",lane,p.side,now,{requestedHelp:true,reason:"reader-unavailable"});
      p.phase="backoff";
      return;
    }
    if(!stationReaderTurn(station,p))return;
    if(p.caseHand===1 && !p.magnetic){
      if(!atReadingPoint)return;
      p.caseReadyAt??=now+330;
      if(now<p.caseReadyAt)return;
    }
    if(p.magnetic){
      if(!ticketWithinReach(inlet) || ticketShutterClosed(lane,p.side))return;
      insertMagnetic(now);
      if(lane.ticketHandler?.owner!==p.magneticOwner)return;
    }else if(!startStationCard(p,now))return;
    if(retry){
      stationTotals.retaps++;
      stationSceneEvent("処理未了のあと同じICをかざし直す",station,p);
    }
    p.phase="reading";
    p.readerProgress=null;
    p.waitingForReaderAt=null;
    p.caseReadyAt=null;
    return;
  }
  if(p.phase==="reading"){
    stepStationFareAttempt(station,p,now,elapsed);
    return;
  }
  if(p.phase==="cross" || p.phase==="push"){
    const outlet=lane.ticketOutlets?.[p.side];
    const collectingAfterError=p.lateErrorPickup && p.x*direction<(barrierX[farPair(p.side)]*direction-.014);
    const returnTicket=collectingAfterError?p.lateErrorPickup:outlet;
    const awaitingTicket=(p.phase==="cross" || collectingAfterError) && returnTicket?.owner===p.magneticOwner &&
      (returnTicket.ex?!p.exSlip && !p.forgetExSlip:!p.magneticTicket);
    if((awaitingTicket || (p.exSlipPending && !p.forgetExSlip)) && !p.leavePaperBehind){
      const point=awaitingTicket?magneticTicketPose(lane,returnTicket,now)?.point??magneticPoint(lane,p.side,"return"):
        magneticPoint(lane,p.side,"return");
      const at=point[0]-gateX(lane)+direction*.045;
      const takeAt=collectingAfterError?direction*Math.min(direction*at,barrierX[farPair(p.side)]*direction-.038):at;
      // The hand reaches across the cabinet. Keep the shoulder and hip
      // inside the passage instead of steering the body at the slot.
      const room=p.seated?.31*stationMeters:stationMaxBodyRadius(p)+.085*stationMeters;
      const limit=Math.max(0,lane.width/2-room);
      const along=takeAt+gateX(lane)-point[0],across=point[2]-lane.offset;
      const reach=Math.min(fareMediaReach*.90,p.height*.31);
      const span=Math.sqrt(Math.max(0,reach*reach-along*along));
      const takeZ=Math.sign(across)*clamp(Math.abs(across)-span,0,limit);
      const movingPickup=!p.stopAtReader && p.caseHand!==1 && !p.seated && p.baggage!=="stroller" &&
        (returnTicket?.media?.count??1)<3;
      if(awaitingTicket && returnTicket.phase==="ready" && ticketWithinReach(point) && !p.magneticReach && !lane.ticketPickup){
        takeMagnetic(now);
        if(collectingAfterError && lane.ticketPickup?.traveler===p){
          stationSceneEvent("扉を抜けたあとに返却されたきっぷを取る",station,p);
          p.lateErrorPickup=null;
        }
      }
      const taking=lane.ticketPickup?.traveler===p;
      const pickupInProgress=movingPickup && taking && (!p.phoneTransfer || now>=p.cardAt+85);
      const remaining=Math.hypot(p.x-takeAt,p.z-takeZ);
      if(!p.paperProgress || p.paperProgress.distance-remaining>.025)p.paperProgress={distance:remaining,at:now};
      if(now-p.paperProgress.at<5300 || taking){
        walkBetweenTravelers(station,p,pickupInProgress?p.x-direction*.54:takeAt,takeZ,elapsed);
        return;
      }
      p.leavePaperBehind=true;
    }
    p.paperProgress=null;
    const blockedEnd=farPair(p.side);
    const closed=station.flaps[blockedEnd].value>.32 && hasPhysicalFlap(lane,blockedEnd);
    const distanceToFlap=(p.x-barrierX[blockedEnd])*direction;
    if(!lane.reset && (p.phase==="cross" || p.lateErrorPickup) && closed && !p.passed &&
       distanceToFlap>=0 && distanceToFlap<stationFlapStandOff(p)+.012 && (p.moveSpeed??0)<.04*stationMeters){
      p.stoppedAt??=now;
      if(now-p.stoppedAt>1700 && station.flaps[blockedEnd].to>0 && !magneticWaitingForPickup(lane) &&
         !(stationFareCommitted(lane,p) && stationOncomingTraveler(station,p,true))){
        p.lateErrorPickup=null;
        rejectStationActor(station,p,now);
      }
      return;
    }
    p.stoppedAt=null;
    const wide=lane.width>.4;
    const lateralLimit=Math.max(.015,lane.width/2-(p.seated?31/cabinetLengthCm:p.baggage==="stroller"?.145:.092));
    const lateralPreference=p.passagePosture==="lean-diagonal"?stationStuntLateral(lane,direction):
      ((p.number*17)%9-4)*lateralLimit*(p.running?.52:1)/4;
    const exitOffset=(p.queueOffset??0)*(wide?1:.72);
    const exitBlend=clamp((-.13-p.x*direction)/.53,0,1);
    const leader=p.misuseLeader;
    const aiming=leader && station.actors.includes(leader)?leader.z:
      lateralPreference+(exitOffset-lateralPreference)*(p.passagePosture==="lean-diagonal"?0:exitBlend);
    walkBetweenTravelers(station,p,p.x-direction*.54,aiming,elapsed,1,true);
    return;
  }
  walkBetweenTravelers(station,p,direction*.86,p.x*direction>.61?-.17:0,elapsed);
}

function stationActorForExit(event,credit){
  const player=stationPlayer?.station===stationLaneContext?stationPlayer:null;
  if(player && credit?.stationOwner===0)return player;
  const people=stationLaneContext.actors;
  const owner=people.find(p=>p.number===credit?.stationOwner);
  if(owner)return owner;
  // Sensor events count the passage. This fallback only attaches the NPC's
  // scenario and animation to an otherwise unidentified exit for the log.
  if(event.completed)return people.find(p=>!p.passed && p.side===event.side &&
    (p.phase==="cross" || p.phase==="push"))??player;
  return people.find(p=>p.side===event.exitSide && p.phase==="retreat")??player;
}
function recordStationPassage(p,event,spent){
  if(event.traveler.violation){
    if(p?.phase==="push"){
      p.passed=true;
      logEvent("駅運用","エラー後の押し通しを検知",{traveler:p.number,side:event.side});
    }
    return;
  }
  stationTotals[event.side]++;
  if(!event.paid && !spent)stationTotals.free++;
  if(p)p.passed=true;
  logEvent("駅運用",p?.manual?"操作する旅客が通過":"NPCが通過",{traveler:p?.number,side:event.side,figure:p?.figure?.label,
    baggage:stationBagLabels[p?.baggage],media:!event.paid && !spent?"無償":p?.usedMedium??stationActorMedia(p)});
}

function sampleStationLane(station,now){
  const bodies=station.actors.map(actor=>passengerBounds(now,actor));
  const staff=station.lane.stationService??station.lane.stationServicePending;
  const crossing=staff?.crossing?.lane===station.lane && staff.crossing.phase==="traverse";
  const service=station.lane.stationService;
  if(service || crossing){
    for(const person of [staff,service?.job?.p].filter(Boolean)){
      const local=gateRelativePoint(station.lane,person.x,person.z);
      if(Math.abs(local.x)<.68 && Math.abs(local.z)<station.lane.width/2)
        bodies.push(passengerBounds(now,{...person,...local,stationGesture:null}));
    }
  }
  if(stationPlayer?.station===station){
    for(const traveler of [stationPlayer,...followingPassengers])bodies.push(passengerBounds(now,traveler));
  }
  const target=bodies.length?{targets:bodies,transmission:0,reflectance:65}:null;
  station.hadOpticalTargets=!!target;
  const {blocked,rays}=sampleThroughBeams(station.through,target,station.housing);
  const results=new Map();
  station.rays=rays;
  const prior=station.reflection;
  for(const beam of station.reflective){
    results.set(beam.id,optics.reflective(beam,reflectiveSettings(beam,station.lane),target,station.housing,prior.get(beam.id)));
  }
  station.reflection=results;
  blockedThrough=blocked;
  if(!station.lane.reset && !service && !crossing && (bodies.length || passage.side))processSensorFrame(blocked,results,now);
  if(station.lane===selectedLane()){
    const through=throughStatus(station.through,blocked);
    const reflect="検知 "+[...results.values()].filter(result=>result.state==="detected").length+
      " / "+results.size+" 本";
    if(byId("through-result").textContent!==through)byId("through-result").textContent=through;
    if(byId("reflect-result").textContent!==reflect)byId("reflect-result").textContent=reflect;
  }
}

function disposeStationActor(station,p,now){
  const direction=p.side==="tx"?1:-1;
  if(p.stationRecovery){
    const exit=p.stationRecovery.direction;
    if(exit*p.x<.84)return false;
    const alternate=exit===direction && (p.phase==="approach" || p.phase==="retap") && !stationGroupMember(p) &&
      !p.stationRecoveryRerouted && stationAlternateRoute(station,p,station.lane.offset+p.z,now);
    if(exit!==direction)flagDepartedMagnetic(station.lane,p,p.side,now);
    p.stationRecovery=null;
    p.laneProgress=null;
    if(alternate){
      p.stationRecoveryRerouted=true;
      transferStationActor(station,alternate.station,p,now,"止まっていた旅客が別の改札へ移動");
      return true;
    }
    leaveStationLane(station,p);
    const returning=exit===direction;
    const consult=returning && stationAssistanceTarget(p.side);
    if(consult && p.stationCard && p.readResult==="accepted")
      noteStationIncident(p,"ticket",station.lane,p.side,now,{requestedHelp:true,reason:"accepted-but-blocked"});
    stationDestinations.push(consult?{p,state:"walk"}:
      {p,state:"depart",x:stationApronX(exit,stationDepth-.08),z:returning?p.originZ:p.exitZ});
    return true;
  }
  if((p.phase==="cross" || p.phase==="push") && p.x*direction<=-.809){
    // The owner physically cleared the exit. A missed sensor association must
    // not leave their paper blocking this outlet and the following read.
    flagDepartedMagnetic(station.lane,p,p.side,now);
    p.clearedGate=true;
    if(!p.passed)logEvent("駅運用",station.lane.reset?"リセット中に退出（通過判定停止中）":"NPCの通過をセンサで確定できませんでした",
      {traveler:p.number,side:p.side});
    leaveStationLane(station,p);
    stationDestinations.push({p,state:"depart",x:stationApronX(-direction,stationDepth-.08),z:p.exitZ});
    return true;
  }else if(p.phase==="backoff" && p.x*direction>=.919){
    if(p.avoidingLane){
      const alternative=stationTraffic.get(p.avoidingLane);
      p.avoidingLane=null;
      if(alternative && stationLaneAccepts(alternative.lane,p) && alternative.lane.pendingMode==null &&
        !stationLaneObstructed(alternative,p,now) && stationQueueLoad(alternative,p.side)<3){
        transferStationActor(station,alternative,p,now,"通路の詰まりを避けて別の改札へ移動");
        return true;
      }
    }
    if(p.waitingForReaderAt!=null){
      p.waitingForReaderAt=null;
      p.fareAdvice??="unresponsive";
      routeStationFareRecovery(station,p,now);
      return true;
    }
    p.waitingForReaderAt=null;
    p.lastTransferAt=now;
    enqueueStationActor(station,p,true);
    return true;
  }else if(p.phase==="retreat" && p.x*direction>=.829){
    routeStationFareRecovery(station,p,now);
    return true;
  }
  return false;
}

function routeStationFareRecovery(station,p,now){
  const position=gateLocalPoint(station.lane,p.x,p.z);
  const visitor={...position,seated:p.seated};
  const staffed=stationAssistanceTarget(p.side,{p:visitor,staffedOnly:true});
  const contact=staffed??stationAssistanceTarget(p.side,{p:visitor});
  const canSettle=p.fareAdvice==="settle" && p.side==="rx" && nearestSettlement(null) &&
    (p.magnetic?settlementPaperAmount(p.magneticTicket):!p.stationCard?.invalid && settlementIcAmount(p.stationCard,p.kind));
  const canRetry=p.fareAdvice==="tap-again" && !p.magnetic || p.fareAdvice==="unresponsive" && (p.magnetic?p.magneticTicket:p.stationCard);
  const alternate=canRetry && !p.retriedReader?stationAlternateRoute(station,p,position.z,now):null;
  const action=stationFareRecoveryChoice(p,{settlement:!!canSettle,assistance:!!contact,alternate:!!alternate});
  if(action==="retry-other"){
    p.retriedReader=true;
    transferStationActor(station,alternate.station,p,now,p.fareAdvice==="tap-again"?
      "別の改札へ移動してICを再試行":"読み取りを待って別の改札へ移動");
    return;
  }
  leaveStationLane(station,p);
  if(action==="settle"){
    stationDestinations.push({p,state:"settlement",returnLane:station.lane.id,settleBy:now+30000});
    stationSceneEvent(settlementLabel()+"へ向かう",station,p);
    return;
  }
  if(action==="ask"){
    stationDestinations.push(staffed?staffedStationDestination(p,staffed):{p,state:"walk",counterId:contact.id});
  }else{
    const direction=p.side==="tx"?1:-1;
    stationDestinations.push({p,state:"depart",x:stationApronX(direction,stationDepth-.08),z:p.originZ});
  }
  logEvent("駅運用","NPCが引き返し",{traveler:p.number,side:p.side,counter:action==="ask"});
}

function stationGuardianCanCross(station,child){
  const guardian=child.familyParent;
  return !!guardian && guardian.readResult==="accepted" &&
    (guardian.queuedIn===station && station.actors.includes(guardian) || (guardian.passed || guardian.clearedGate) && !guardian.queuedIn);
}
function regroupStationChildren(station){
  for(const side of laneSides){
    const queue=station.queues[side];
    for(let index=queue.length-1;index>=0;index--){
      const child=queue[index],guardian=child.familyParent;
      if(!child.freeChild || guardian?.queuedIn===station || stationGuardianCanCross(station,child))continue;
      queue.splice(index,1);
      leaveStationLane(station,child);
      const destination=stationDestinations.find(item=>item.p===guardian && !item.done);
      const target=guardian?.queuedIn?.lane.id??destination?.target;
      if(target)stationDestinations.push({p:child,target,state:"transfer"});
      else stationDestinations.push({p:child,state:"depart",x:stationApronX(side==="tx"?1:-1,stationDepth-.08),z:child.originZ});
    }
  }
}

function admitStationTraveler(station,now){
  regroupStationChildren(station);
  const {lane,actors,queues}=station;
  if(lane.pendingMode!=null || lane.reset || lane.stationService || lane.stationServicePending || lane.unpaidAlarm || lane.fare.errorSide)return;
  const heads=laneSides.map(side=>queues[side][0]).filter(p=>p && stationLaneAccepts(lane,p) &&
    (!p.freeChild || stationGuardianCanCross(station,p)))
    .sort((a,b)=>a.number-b.number);
  const liveSide=actors.find(p=>p.phase!=="backoff" && p.phase!=="retreat" && !p.stationRecovery)?.side;
  const following=liveSide?heads.find(p=>p.side===liveSide):null;
  const waitingOpposite=liveSide?heads.find(p=>p.side!==liveSide):null;
  const canFollow=following && (!waitingOpposite ||
    now-waitingOpposite.queuedAt<2100*(waitingOpposite.impatience??1));
  const next=canFollow?following:heads[0];
  if(!next)return;
  // Feed the passage one traveler at a time while its exit narrows around someone.
  if(actors.length && stationPlayerAtExit(station,next.side))return;
  // The opposite reader is interlocked while a credit is present. Wait outside
  // the optical zones so this traveler cannot keep the unused credit alive.
  if(lane.fare.credits.length && lane.fare.side!==next.side)return;
  if(actors.some(p=>p===next.assists && !p.passed))return;
  const direction=next.side==="tx"?1:-1;
  if(direction*next.x>1.09 || Math.abs(next.z)>.32)return;
  // Same-direction passengers can queue up at the reader while the leader
  // approaches or pays. Their movement still shares the physical clearance.
  if(actors.some(p=>p.side!==next.side || p.stationRecovery ||
    ["retreat","confused","backoff","push","yield-retreat","collect-rejected"].includes(p.phase) ||
    direction*(next.x-p.x)<stationFollowingClearance(next,p)+.025))return;
  // A stroller can still shade the approach after the adult has already
  // started crossing. Avoid merging that footprint with the next traveler.
  if(actors.some(p=>p.baggage==="stroller" && !p.passed))return;
  if(!actors.length && station.passage.side)return;
  if(heads.length===2 && !actors.length && !next.yieldReady){
    next.yieldReady=now+150+(next.reactionMs??400)*.6;
    heads[1].yielding=true;
    stationSceneEvent("入場客と出場客が鉢合わせ。先に来た側に譲る",station,heads[1]);
  }
  if(now<(next.yieldReady??0))return;
  queues[next.side].shift();
  // Queueing or walking over from another machine is not time spent
  // stalled inside this passage. Progress is local to one admission.
  next.laneProgress=null;
  next.laneFollowing=null;
  next.flapNotice=null;
  next.phase="approach";
  next.yielding=false;
  actors.push(next);
  if(actors.length>1)logEvent("駅運用","先行旅客の通過中に後続が進む",{lane:laneNumber(lane),traveler:next.number,side:next.side});
}

function stepStationQueue(station,elapsed){
  for(const side of laneSides){
    const direction=side==="tx"?1:-1;
    const leadDistance=Math.max(0,...station.actors.filter(p=>p.side===side).map(p=>direction*p.x));
    const retreating=station.actors.some(p=>p.stationRecovery?.direction===direction ||
      p.side===side && ["retreat","yield-retreat"].includes(p.phase));
    const lineStart=Math.max(retreating?1.24:.96,leadDistance+.23);
    let previous=null;
    station.queues[side].forEach((p,index)=>{
      if(index===0)updateStationPassagePosture(station,p,direction,elapsed);
      const lead=p.yielding && index===0;
      const follow=previous?stationQueueMotion(p,previous,direction,stationTime):null;
      const targetZ=follow?.z??(p.passagePosture==="lean-diagonal"?stationStuntLateral(station.lane,direction):
        lead?-.17:p.queueOffset);
      const targetX=follow?.x??direction*(lineStart+(lead?.08:0));
      const detour=stationApronDetour(station,p,targetX,targetZ);
      if(!follow)p.queueFollow=null;
      const pace=detour?.obstacle?1:follow?.pace??1;
      if(walkStationActor(p,detour?.x??targetX,detour?.z??targetZ,elapsed,false,pace,null,station.lane.offset,!follow) ||
        (previous && Math.abs(p.x-previous.x)>.38))p.merging=false;
      if(index===0 && !station.lane.reset && !lead && !retreating){
        const remaining=Math.hypot(p.x-targetX,p.z-targetZ);
        const progress=p.queueProgress;
        if(remaining<.055 || !progress || progress.remaining-remaining>.04){
          p.queueProgress={remaining,at:stationTime};
        }else if(stationTime-progress.at>5400+(p.reactionMs??400)*2){
          p.queueProgress=null;
          p.yieldReady=null;
          p.queueExit=true;
        }
      }else p.queueProgress=null;
      if(p.moveSpeed<.02 && !lead && !p.merging && !detour){
        p.facing+=angleDifference(direction*Math.PI/2,p.facing)*Math.min(1,elapsed*3);
        p.baggageFacing=p.facing;
      }
      previous=p;
    });
    const stalled=station.queues[side][0];
    if(stalled?.queueExit){
      stalled.queueExit=false;
      station.queues[side].shift();
      const alternate=stationAlternateRoute(station,stalled,station.lane.offset+stalled.z,stationTime);
      if(alternate)transferStationActor(station,alternate.station,stalled,stationTime,"列が進めないため別の改札へ移動");
      else{
        leaveStationLane(station,stalled);
        stationDestinations.push({p:stalled,state:"walk"});
      }
    }
  }
}
const stationStuntLateral=(lane,direction)=>-direction*Math.max(.03,lane.width/2-.072);

function stepStationLane(station,now,elapsed){
  const {lane}=station;
  if(!lane.stationGroupReserved && !station.actors.length && !station.passage.side && !lane.fare.read &&
    !ticketTransportBusy(lane) && lane.pendingMode!=null){
    changeStationLaneMode(lane,lane.pendingMode);
  }
  admitStationTraveler(station,now);
  stepStationQueue(station,elapsed);
  withStationLane(station,()=>{
    // Shinkansen resets need this frame's occupancy, including anyone who
    // has just left. EG40 can resume processing at its fixed deadline.
    if(!model.extras.station_shinkansen)finishLaneResets(now,[lane]);
    advanceMagneticHandlers(now,[lane]);
    const shortTap=fare.read?.stationActor;
    if(shortTap?.slipAt!=null && now>=shortTap.slipAt){
      releaseGateCardRead(shortTap.slipAt);
      fare.timedUnfinished.stationActor=shortTap;
      Object.assign(shortTap,{cardHeld:false,cardUpAt:shortTap.slipAt,slipAt:null,shortTap:false});
    }
    handleFareClock(now);
    const manual=stationPlayer?.station===station?stationPlayer:null;
    const errorTicket=lane.ticketOutlets?.[fare.errorSide]??lane.ticketHandler;
    if(manual && fare.errorSide && fare.errorKind?.startsWith("magnetic-") && errorTicket?.owner===manual.magneticOwner &&
      manual.stationErrorAt!==fare.errorStartedAt){
      manual.stationErrorAt=fare.errorStartedAt;
      noteStationIncident(manual,"ticket",lane,fare.errorSide,now);
    }
    if(rainbow && now-rainbow.start>=rainbowDurationMs)rainbow=null;
    resolveStationMeet(station,now);
    for(const actor of station.actors){
      passenger=actor;
      const previousWalk=actor.walk,previousStep=actor.gaitStep;
      stepStationActor(station,now,elapsed);
      if(actor.walletSide)advanceWalletContact(actor,now);
      observeStationMisuse(station,actor,now,elapsed);
      checkStationLaneProgress(station,actor,now);
      if(actor.walk===previousWalk && actor.gaitStep===previousStep)advancePassengerGait(actor,0,elapsed);
    }
    const player=stationPlayer?.station===station?stationPlayer:null;
    passenger=player??station.actors[0]??null;
    if((player || station.actors.length || lane.stationService || lane.stationServicePending || passage.side || station.hadOpticalTargets || station.lastSample===null) &&
      (station.lastSample===null || now-station.lastSample>=30)){
      sampleStationLane(station,now);
      station.lastSample=now;
    }
    if(lane.reset && model.extras.station_shinkansen)finishLaneResets(now,[lane]);
    advanceUnpaidAlarm(now);
    applyStandby();
    advanceFlaps(now);
    station.actors=station.actors.filter(actor=>!disposeStationActor(station,actor,now));
    if(lane===selectedLane())updateCreditDisplay();
  });
}

function stationFareCommitted(lane,p){
  if(!p.manual && (p.passed || p.readResult==="accepted") || p.gateTransit?.lane===lane && p.gateTransit.approved)return true;
  if(p.readResult==="error")return false;
  const read=lane.fare.read, ticket=lane.ticketHandler;
  return read?.stationActor===p || !!(read?.stationPlayer && p===stationPlayer) ||
    !!(ticket && p.magneticOwner && ticket.owner===p.magneticOwner);
}

function stationOncomingTraveler(station,p,includeStationaryPlayer=false){
  const {lane,actors}=station, direction=p.side==="tx"?1:-1;
  const ahead=(x,z)=>Math.abs(x)<.83 && inLane(z,lane) && Math.abs(z-p.z)<.24 &&
    Math.abs(x-p.x)<.53 && (p.x-x)*direction>=-.065;
  const player=stationPlayer;
  if(player && (player.moving || includeStationaryPlayer)){
    const world=stationPassengerScenePoint(player),{x,z}=gateRelativePoint(lane,world.x,world.z);
    const side=player.gateTransit?.lane===lane?player.gateTransit.side:
      Math.abs(x)>=stationGateMouth-.08?(x>0?"tx":"rx"):player.side;
    if(side!==p.side && ahead(x,z))return player;
  }
  return actors.find(other=>other!==p && other.side!==p.side && !other.stationRecovery &&
    !["retreat","backoff","confused","collect-rejected"].includes(other.phase) && ahead(other.x,other.z));
}

function resolveStationMeet(station,now){
  const active=station.actors.filter(p=>!p.stationRecovery && p.phase!=="reading" &&
    p.phase!=="retreat" && p.phase!=="backoff" && p.phase!=="confused");
  for(const p of active){
    if(p.stationRecovery || stationFareCommitted(station.lane,p)){p.meeting=null;continue;}
    const direction=p.side==="tx"?1:-1;
    const other=Math.abs(p.x)<.83?stationOncomingTraveler(station,p):null;
    if(!other){p.meeting=null;continue;}
    if(p.meeting?.person!==other)p.meeting={person:other,at:now};
    if(now-p.meeting.at<(p.reactionMs??420))continue;
    if(other!==stationPlayer && !stationFareCommitted(station.lane,other) && p.number<other.number)continue;
    p.meeting=null;
    p.stationRecovery={direction,at:now};
    stationSceneEvent("鉢合わせた旅客が一度下がって譲る",station,p);
  }
}

function checkStationLaneProgress(station,p,now){
  const oncoming=stationFareCommitted(station.lane,p) && stationOncomingTraveler(station,p,true);
  // Waiting for the opposite direction to clear must preserve the fare and
  // the traveler's intended exit, even if the standstill requires staff help.
  if(oncoming && p.stationRecovery?.direction===(p.side==="tx"?1:-1))p.stationRecovery=null;
  const recovery=p.stationRecovery;
  if(!recovery && (p.laneExitYield || oncoming)){
    p.exitYieldSince??=now;
    if(now-p.exitYieldSince>4500 && !p.exitHelpRequested){
      p.exitHelpRequested=true;
      noteStationIncident(p,"obstruction",station.lane,p.side,now,{requestedHelp:true});
    }
    p.laneProgress=null;
    return;
  }
  p.exitYieldSince=null;
  const reading=p.phase==="reading" && (fare.read?.stationActor===p ||
    fare.timedUnfinished?.stationActor===p && !fare.timedUnfinished.active ||
    station.lane.ticketHandler?.owner===p.magneticOwner && !["ready","jammed"].includes(station.lane.ticketHandler.phase));
  if(!recovery && (station.lane.reset || reading || p.phase==="yield-retreat" ||
    p.phase==="confused" && now<p.hesitateUntil)){
    p.laneProgress=null;
    return;
  }
  const last=p.laneProgress;
  const leader=p.laneFollowing;
  const waitingInLine=leader && leader.side===p.side && !leader.stationRecovery;
  if(!recovery && (waitingInLine || p.bumpGlance?.until>now)){
    p.laneProgress=null;
    return;
  }
  const entry=p.side==="tx"?1:-1;
  const direction=recovery?.direction??((p.phase==="retreat" || p.phase==="backoff")?entry:-entry);
  if(!last || last.recovery!==recovery || (p.x-last.x)*direction>.045){
    p.laneProgress={x:p.x,at:now,recovery};
    return;
  }
  if(now-last.at<(recovery?2100:3200)+(p.reactionMs??420)*2)return;
  if(recovery){
    if(recovery.turned && now-recovery.at<4200)return;
    // Commit to a second route after the first has had time to clear.
    const people=[...station.actors,...(stationPlayer?.station===station?[stationPlayer]:[])].filter(other=>other!==p);
    const cost=exit=>Math.abs(exit*.84-p.x)+people.reduce((sum,other)=>
      sum+(exit*(other.x-p.x)>=0 && exit*other.x<.88?(other.manual?.65:.27):0),0);
    const alternate=cost(-direction)<cost(direction)+.14?-direction:direction;
    const lateral=Math.min(.13,Math.max(.025,station.lane.width/2-.085));
    p.stationRecovery={direction:alternate,at:now,turned:true,lateral:(recovery.lateral>=0?-1:1)*lateral};
    return;
  }
  const exit=(p.phase==="cross" || p.phase==="push") && (p.passed || p.x*entry<-.18)?-entry:entry;
  p.stationRecovery={direction:exit,at:now};
  if(Math.abs(p.x)<.65)noteStationIncident(p,"obstruction",station.lane,p.side,now,{requestedHelp:true});
  stationSceneEvent("通路で足止めされた旅客が退避を始める",station,p);
}

