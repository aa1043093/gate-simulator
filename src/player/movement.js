function stepPassenger(time){
  if(stationTraffic.size){stepStation(time);return;}
  stepGateAudioClock(time);
  stepStationGateClock(time);
  finishLaneResets(time);
  advanceMagneticHandlers(time);
  if(rainbow){
    if(time-rainbow.start>=rainbowDurationMs){
      rainbow=null;
      updateGateDisplay();
    }else schedule();
  }
  if(isOperating()){
    advanceIdleLanes(time);
    handleFareClock(time);
    if(pendingLaneMode!==null && !activeLane().reset && !passage.side && !fare.read && !pendingUnfinished(fare))applyLaneMode(pendingLaneMode);
    const timedError=fare.errorMinimumUntil!==null && (!hasIcFareError(fare) ||
      (fare.errorTrack===null && (!fare.errorWaitsForCredit || fare.errorSoundEndsAt!==null)));
    if(fare.read || fare.timedUnfinished || timedError || fare.closeAt!==null || fare.surplusAt!==null)schedule();
  }
  if(!passenger)return;
  if(!passenger.fenceMotion)advancePassengerMovement(time);
  if(isOperating() && !activeLane().reset)recoverUnobservedPassage(time);
}
function advancePassengerMovement(time){
  const p=passenger;
  const previousFacing=p.facing;
  const elapsed=lastMotionTime===null?1/60:clamp((time-lastMotionTime)/1000,0,.045);
  lastMotionTime=time;
  p.moving=false;
  let distanceMoved=0,longitudinalVelocity=0;
  const {forward,lateral}=movementInput();
  if(p.cardHeld){
    p.travelHeading=null;
    const toReader=Math.atan2(p.x-p.reader[0],p.z-p.reader[2]);
    p.facing+=angleDifference(toReader,p.facing)*(1-Math.exp(-elapsed*16));
  }
  if(p.cardHeld || (p.cardUpAt!==null && time-p.cardUpAt<160))schedule();
  if(p.magneticReach && time>=p.cardUpAt+160)p.magneticReach=null;
  if(forward||lateral){
    const sprint=p.dash || heldKeys.has("shift");
    let speed=sprint?.88:stationLaneContext?105/cabinetLengthCm:.31;
    if(stationLaneContext){
      const previous=p.controlSpeed??0;
      speed=p.controlSpeed=previous+clamp(speed-previous,-1.95*elapsed,1.55*elapsed);
    }
    const stride=speed*elapsed/Math.max(1,Math.hypot(forward,lateral));
    const heading=isFirstPerson()?firstView.azimuth:isFollowingView()?followView.azimuth:p.side==="tx"?Math.PI/2:-Math.PI/2;
    const dx=-Math.sin(heading)*forward+Math.cos(heading)*lateral;
    const dz=-Math.cos(heading)*forward-Math.sin(heading)*lateral;
    const reach=stationLaneContext?stationFloorDepth()-.04:1.14;
    const [left,right]=stationLaneContext?stationWorldLateralBounds():layoutBounds();
    const lane=activeLane();
    const lateralReach=Math.max(Math.abs(left-lane.offset),Math.abs(right-lane.offset));
    let nextZ=clamp(p.z+dz*stride,lane.setFrame?-lateralReach:left-lane.offset,
      lane.setFrame?lateralReach:right-lane.offset);
    if(!canWalkAt(p.x,nextZ))nextZ=p.z;
    let nextX=clamp(p.x+dx*stride,-reach,reach);
    if(!canWalkAt(nextX,nextZ))nextX=p.x;
    const world=gateLocalPoint(lane,p.x,p.z),wanted=gateLocalPoint(lane,nextX,nextZ);
    const worldNext=resistStationGate(p,world.x,world.z,wanted.x,wanted.z,elapsed);
    ({x:nextX,z:nextZ}=gateRelativePoint(lane,...worldNext));
    const equipment=stationEquipmentObstacles(p,true);
    const clear=(x,z)=>{
      const point=gateLocalPoint(lane,x,z);
      return (!stationLaneContext || Math.abs(point.x)<=reach && point.z>=left && point.z<=right) &&
        stationClearSegment(world.x,world.z,point.x,point.z,equipment) &&
        canWalkAt(x,z) && !stationGateBlocks(world.x,world.z,point.x,point.z,p);
    };
    if(!clear(nextX,nextZ)){
      if(clear(nextX,p.z))nextZ=p.z;
      else if(clear(p.x,nextZ))nextX=p.x;
      else {nextX=p.x;nextZ=p.z;}
    }
    const step=gateLocalPoint(lane,nextX,nextZ);
    const people=stationPeopleInBounds(p,world.x,world.z,step.x,step.z,1,!!stationLaneContext);
    let [bodyX,bodyZ]=stationResolveBodyContact(p,world.x,world.z,step.x,step.z,people,elapsed,time,
      (x,z)=>{const local=gateRelativePoint(lane,x,z);return clear(local.x,local.z);});
    ({x:nextX,z:nextZ}=gateRelativePoint(lane,bodyX,bodyZ));
    const fraction=flapStepFraction(p,nextX,nextZ,elapsed);
    if(fraction<1){
      nextX=p.x+(nextX-p.x)*fraction;
      nextZ=p.z+(nextZ-p.z)*fraction;
      ({x:bodyX,z:bodyZ}=gateLocalPoint(lane,nextX,nextZ));
    }
    const moved=Math.hypot(nextX-p.x,nextZ-p.z);
    distanceMoved=moved;
    longitudinalVelocity=elapsed>0?(nextX-p.x)/elapsed:0;
    p.jogging=sprint && moved>elapsed*.43;
    p.x=nextX;
    p.z=nextZ;
    trackStationFenceMovement(p,world.x,world.z,bodyX,bodyZ,time);
    if(moved>1e-8 && !stationLaneContext)followTravelerLane();
    if(p.cardHeld && fareMediaDistance(p,p.reader)>fareMediaReach)finishPassengerTap(p,time);
    p.travelHeading=isFirstPerson()?null:Math.atan2(-dx,-dz);
    if(isFirstPerson()){
      p.facing=firstView.azimuth;
      steerWallet(p);
    }
    if(moved>1e-8){
      p.moving=true;
      const reader=readCandidate(p);
      const guidance=byId("passenger-status").textContent;
      if(!passage.decided && !p.completed && !fare.errorSide && !fare.read && !p.noTicket && !fare.credits.length &&
        reader?.distance<=fareMediaReach && canRead(reader.side) && /読取部へ歩き|読取部まで近づいて/.test(guidance)){
        passengerMessage(mobileLayout?"タッチできる位置です。「ICタッチ」を長押ししてください。":"タッチできる位置です。Eを長押ししてください。");
      }
    }
    schedule();
  }else{
    if(stationLaneContext)p.controlSpeed=0;
    p.flapContact=null;
    p.jogging=false;
  }
  // A short tap can turn the body even after the step has stopped.
  if(!p.cardHeld && p.travelHeading!==null){
    const turn=angleDifference(p.travelHeading,p.facing);
    if(Math.abs(turn)>.006){
      p.facing+=turn*(1-Math.exp(-elapsed*16));
      schedule();
    }else{
      p.facing=p.travelHeading;
      if(!forward&&!lateral)p.travelHeading=null;
    }
    steerWallet(p);
  }
  const stepping=advancePassengerGait(p,distanceMoved,elapsed);
  if(stepping)schedule();
  const cardMoving=p.cardHeld || (p.cardUpAt!==null && time-p.cardUpAt<=160+elapsed*1000);
  const followersMoved=stepFollowingPassengers(elapsed);
  const walletMoving=advanceWalletMotion(p,elapsed,time,longitudinalVelocity);
  const walletContactMoving=advanceWalletContact(p,time,p.jogging?longitudinalVelocity:0);
  if(p.moving || stepping || p.facing!==previousFacing || p.sensorPoseDirty || cardMoving || followersMoved || walletMoving || walletContactMoving){
    p.sensorPoseDirty=false;
    updateSimulation(false,time);
  }
  if(!stationLaneContext)advanceUnpaidAlarm(time);
}

// The installed window heights set one reference height per gate model.
const heldToteWindowHeight=(()=>{
  const heights=model.extras.beams.filter(beam=>beam.row==="window" && beam.receiver)
    .map(beam=>beam.start[1]).sort((a,b)=>a-b);
  return (heights[Math.floor((heights.length-1)/2)]+heights[Math.floor(heights.length/2)])/2;
})();
const heldToteCloth={reflectance:35,gloss:.07,roughness:.70};
const heldToteStrap={reflectance:19,gloss:.10,roughness:.55};
function heldTote(p,upperBody){
  const scale=1/cabinetLengthCm;
  const {hip,collar,shoulder}=passengerDimensions(p);
  const flank=upperBody.point([-shoulder*.81,hip+(collar-hip)*.55,0]);
  const outer=-5,inner=0,front=-48,back=-2;
  const centerX=(outer+inner)/2,centerZ=(front+back)/2;
  const handY=Math.min(heldToteWindowHeight+38*scale,collar+14*scale);
  const point=(x,y,z)=>[flank[0]+x*scale,handY+y*scale,flank[2]+z*scale];
  const box=(min,max,trim=false)=>({min:point(...min),max:point(...max),trim});
  const wall=1.2;
  const panels=[box([outer,-58,front],[inner,-48,back],true),
    box([outer,-48,front],[outer+wall,-25,back]),box([inner-wall,-48,front],[inner,-25,back]),
    box([outer+wall,-48,front],[inner-wall,-25,front+wall]),box([outer+wall,-48,back-wall],[inner-wall,-25,back])];
  const grip=point(centerX,-14,centerZ);
  const strapRadius=.9;
  const straps=[outer+strapRadius,inner-strapRadius].flatMap(x=>{
    const midX=(x+centerX)/2;
    const loop=[point(x,-46,front+8),point(x,-26,front+8),point(midX,-19,centerZ-6),
      grip,point(midX,-19,centerZ+6),point(x,-26,back-8),point(x,-46,back-8)];
    return loop.slice(1).map((end,index)=>({start:loop[index],end,radius:strapRadius*scale}));
  });
  const rounds=[[-58,1.9,17],[-55,2.4,20.8],[-49,2.65,23],[-33,2.35,22.6],[-26,1.87,22],[-25,1.75,21.7]];
  const cloth=rounds.map(([y,thickness,length],row)=>Array.from({length:24},(_,i)=>{
    const angle=i*Math.PI/12,c=Math.cos(angle),s=Math.sin(angle);
    const soft=value=>Math.sign(value)*Math.abs(value)**.43;
    return point(centerX+thickness*soft(c)+(row>2?.28*Math.sin(angle*3):0),
      y+(row>3?.65*Math.sin(angle*3+.6):0),centerZ+length*soft(s));
  }));
  return {panels,straps,cloth,grip,rimY:handY-25*scale};
}

function appendToteCloth(out,trim,cloth){
  const face=(target,points)=>appendQuad(target,points,unit(cross(sub(points[1],points[0]),sub(points[2],points[0]))));
  for(let row=1;row<cloth.length;row++){
    const bottom=cloth[row-1],top=cloth[row];
    for(let i=0;i<bottom.length;i++){
      const next=(i+1)%bottom.length;
      face(row===1 || row===cloth.length-1?trim:out,[bottom[i],top[i],top[next],bottom[next]]);
    }
  }
  const rim=cloth.at(-1),bottom=cloth[0];
  for(let i=1;i<rim.length-1;i++){
    for(const [vertices,order] of [[rim,[0,i+1,i]],[bottom,[0,i,i+1]]]){
      const points=order.map(index=>vertices[index]);
      const normal=unit(cross(sub(points[1],points[0]),sub(points[2],points[0])));
      for(const point of points)trim.push(...point,...normal);
    }
  }
}

function advanceAmbientPose(p,distance,elapsed){
  const now=stationTime??performance.now();
  if(p.ambientCue && now>=p.ambientCue.at+p.ambientCue.seconds*1000)p.ambientCue=null;
  if(p.ambientCue?.kind==="wave" && p.stillFor>.32)p.ambientCue=null;
  const rest=p.stillFor>.65;
  if(p.stationRole && (!rest || p.job || p.returning || p.crossing || p.idleHand?.weight>.10 ||
    p.stationGesture || p.stationUtterance?.until>now)){
    p.ambientCue=null;
    return;
  }
  if(p.seated || p.running || p.cardHeld || p.magneticReach || p.stationGesture || p.stationUtterance?.until>now)return;
  if(p.ambientCue || !rest && (p.station || p.stationRole || distance/elapsed>1.1*stationMeters))return;
  const seed=p.poseSeed??=(Math.imul((p.number??0)+1,2246822519)^[...String(p.id??"")]
    .reduce((hash,value)=>Math.imul(hash,31)+value.charCodeAt(0),0))>>>0;
  p.nextAmbientAt??=now+1100+seed%7300;
  if(now<p.nextAmbientAt)return;
  p.poseSeed=(Math.imul(seed,1664525)+1013904223)>>>0;
  p.nextAmbientAt=now+5800+(p.poseSeed>>>9)%11500;
  const options=p.stationRole?(p.stationRole==="counter"?["clasp","cuff","watch"]:["clasp","behind","waist","cuff","watch"]):
    rest?["scan","watch","chin","pocket","clasp"]:p.baggage==="pack" || p.baggage==="shoulder"?
      ["strap","look-back"]:["look-back","pocket"];
  const kind=options[p.poseSeed%options.length];
  const side=p.caseHand===1?-1:(seed&1)?1:-1;
  p.ambientCue={kind,side,at:now,seconds:kind==="clasp" || kind==="behind"?3.6+(seed%4)*.62:1.05+(seed%7)*.15};
}

// Resolve travel in the body's frame. Facing can lead or lag the feet
// when rounding a corner, sidestepping or planting the foot to brake.
function advancePassengerBalance(p,distance,elapsed,now){
  const v=distance/elapsed/stationMeters;
  const previous=p.bodySpeed??v;
  const motion=p.hallMotion;
  const moving=v>.04 && motion && motion.at===stationTime;
  const side=moving?(motion.x*Math.cos(p.facing)-motion.z*Math.sin(p.facing))/stationMeters:0;
  const turn=p.bodyHeading==null?0:clamp(angleDifference(p.facing,p.bodyHeading)/elapsed,-5,5);
  const passing=p.passContact?.until>now;
  const blend=1-Math.exp(-elapsed*7);
  const follow=(old,target)=>{
    const next=(old??0)+blend*(target-(old??0));
    return Math.abs(next-target)<.001?target:next;
  };
  // At a standing turn the feet step around the supporting leg. Use
  // angular travel at hip width, without adding translational speed.
  const pivot=clamp((Math.abs(turn)-.62)*.50,0,1)*clamp(1-v/.58,0,1);
  p.pivotWeight=follow(p.pivotWeight,pivot);
  p.strideSide=follow(p.strideSide,clamp(side/Math.max(p.sideStep?.08:.22,v),-1,1));
  p.bank=follow(p.bank,clamp(turn*v*.043-side*.045,-.14,.14));
  const attention=clamp((p.headTurn??0)*.25,-.19,.19);
  // Beyond a small glance the rib cage joins the turn. Keep a stable
  // shoulder when committing a card or reaching for a ticket.
  const fixed=p.cardHeld || p.magneticReach || p.stationGesture;
  const trail=p.caseHand?-.16*p.caseHand:0;
  const natural=clamp(-side*.19+turn*.04+(fixed?0:attention+trail),-.38,.38);
  const tuck=!fixed && p.nearShoulder?.until>now?p.nearShoulder.turn:0;
  p.twist=follow(p.twist,tuck || (passing?.56*p.passContact.side:natural));
  p.thrust=follow(p.thrust,clamp((v-previous)/elapsed*.023,-.085,.105));
  p.bodySpeed=v;
  p.bodyHeading=p.facing;
  return pivot*Math.abs(turn)*elapsed*p.height*.093;
}

function advancePassengerGait(p,distance,elapsed){
  if(!elapsed)return false;
  const look=p.headTurn??0;
  if(p.npcMotion){
    p.stillFor=distance<=1e-6?(p.stillFor??0)+elapsed:0;
    advanceAmbientPose(p,distance,elapsed);
    const cue=p.ambientCue,now=stationTime??performance.now();
    if(!p.seated)distance=Math.max(distance,advancePassengerBalance(p,distance,elapsed,now));
    const angle=cue?.kind==="look-back"?cue.side*.82:cue?.kind==="scan"?cue.side*.46:cue?.glance??0;
    const glance=angle?angle*Math.sin(Math.PI*clamp((now-cue.at)/(cue.seconds*1000),0,1)):0;
    const bump=p.bumpGlance?.until>now?p.bumpGlance.angle*clamp((p.bumpGlance.until-now)/400,0,1):0;
    const route=p.routeGlance;
    const routeLook=route?.until>now?route.angle*Math.sin(Math.PI*clamp((now-route.at)/(route.until-route.at),0,1)):0;
    const traffic=p.trafficLook?.until>now?p.trafficLook:null;
    const attention=traffic?traffic.angle:(p.lookTarget??0)+glance+bump+routeLook;
    // Eyes orient before the head catches up, then settle back toward center.
    const targetLook=clamp(attention,-1,1);
    p.headTurn=look+(targetLook-look)*(1-Math.exp(-elapsed*7));
    p.eyeTurn=Math.round(4*clamp(1.25*(targetLook-p.headTurn)+.34*targetLook,-1,1));
    const stance=p.stillFor>.45?(p.idleWidth??0)*(cue?.kind==="behind"?.79:1):0;
    const next=(p.idleStance??0)+(stance-(p.idleStance??0))*(1-Math.exp(-elapsed*4));
    p.idleStance=Math.abs(stance-next)<.002?stance:next;
    if(p.phone){
      const walkingFree=p.hallExit && !p.crowdDelay && !p.hallAvoid && !p.hallFollow;
      if(walkingFree && (!p.phoneCheck || now>p.phoneCheck.until)){
        const down=!p.phoneCheck?.down;
        const duration=down?800+(p.reactionMs??320)*1.6:1500+((p.number??0)%9)*300;
        p.phoneCheck={down,until:now+duration};
      }
      const target=Number(!traffic && p.phoneBrowsing && !p.running && !p.jogging && !p.cardHeld && !p.magneticReach &&
        !p.stationGesture && !(p.stationUtterance?.until>now) && !p.stationRecovery && !p.retreatYield && !(route?.until>now) &&
        (p.stillFor>.5 || walkingFree && p.phoneCheck.down || (p.queueOffset!=null && (p.number%4<2 || p.phase==="approach"))));
      const look=p.phoneLook??0;
      const easing=look+(target-look)*(1-Math.exp(-elapsed*5));
      p.phoneLook=Math.abs(target-easing)<.015?target:easing;
    }
  }
  if(p.seated)return p.headTurn!==undefined && p.headTurn!==look;
  if(p.npcMotion){
    const run=p.gaitRun??0;
    const target=Number(!!p.jogging && distance>1e-6);
    const next=run+(target-run)*(1-Math.exp(-elapsed*9));
    p.gaitRun=Math.abs(next-target)<.001?target:next;
  }
  const previous=p.gaitStep??0;
  const moving=distance>1e-6;
  if(moving){
    const speed=distance/elapsed*cabinetLengthCm/100;
    // One pi radians per physical step. Slower steps are shorter and stature
    // changes the step length, so moving the same distance does not fix cadence.
    const fraction=p.jogging?.46:clamp(.22+speed*.13,.24,.39);
    const step=p.height*fraction*(p.npcMotion?1-.44*Math.abs(p.strideSide??0):1)*(p.figure?.stoop?.83:1)*
      (p.strideScale??1)*(1-.48*(p.pivotWeight??0));
    p.gaitStep=previous+(step-previous)*(1-Math.exp(-elapsed*13));
    const phase=distance*Math.PI/step;
    p.walk=(p.walk+(stationBackingUp(p)?2*Math.PI-phase:phase))%(Math.PI*2);
  }else p.gaitStep=previous>p.height*.001?previous*Math.exp(-elapsed*13):0;
  if(p.baggage==="suitcase")updateStationCaseReach(p,elapsed);
  return moving || p.gaitStep!==previous || (p.headTurn??0)!==look;
}

function passengerFootfall(p,side){
  const step=p.gaitStep??0;
  const cycle=(p.walk/(Math.PI*2)+(side===1?.5:0))%1;
  const run=p.gaitRun??Number(!!p.jogging);
  const stance=.60-.14*run;
  const reach=step*stance*(1-.84*(p.pivotWeight??0));
  if(cycle<stance)return {z:reach*(2*cycle/stance-1),lift:0};
  const swing=(cycle-stance)/(1-stance);
  const forward=swing*swing*(3-2*swing);
  const lift=Math.sin(Math.PI*swing);
  const walkingNpc=p.npcMotion && p.gaitRun!=null;
  return {z:reach*(1-2*forward),lift:(walkingNpc?lift*(lift+(1-lift)*run):lift)*step*(walkingNpc?.105+.195*run:.19+.11*run),
    toe:lift*Math.cos(Math.PI*swing)*(walkingNpc?.34+.14*run:.48)};
}

function passengerLeg(p,shape,side,foot){
  const h=p.height,{hip,shoulder}=shape;
  const x=side*shoulder*.47, y=h*.024+foot.lift;
  const base=[x*.91,hip+h*.013,0];
  const stance=p.idleStance??0;
  let ankle=[x+side*h*.046*stance,y,foot.z+side*(p.idleSide??1)*h*.024*stance],
    knee=[x,hip*.53+foot.lift*.33,foot.z*.36];
  if(p.seated)return {base,ankle:[x,.065,foot.z],knee:[x,hip*.94,foot.z*.87],toe:0};
  if(p.npcMotion){
    const pelvis=passengerPelvis(p);
    base[0]+=pelvis.sway;
    base[1]+=pelvis.rise;
    const lateral=p.strideSide??0;
    base[2]+=x*.15*Math.cos(p.walk)*clamp((p.gaitStep??0)/(h*.32),0,1);
    ankle[0]-=clamp(foot.z*lateral,-h*.069,h*.069);
    ankle[2]*=Math.sqrt(Math.max(.04,1-lateral*lateral));
    const length=hip-h*.006;
    // A long step can shorten along the floor without lifting its planted foot.
    const reach=Math.sqrt(Math.max(0,(length-.0001)**2-(ankle[0]-base[0])**2-(ankle[1]-base[1])**2));
    ankle[2]=base[2]+clamp(ankle[2]-base[2],-reach,reach);
    const span=base.map((value,i)=>ankle[i]-value);
    const axis=unit(span);
    const distance=Math.min(Math.hypot(...span),length-.0001);
    ankle=base.map((value,i)=>value+axis[i]*distance);
    const upper=length*.515,lower=length-upper;
    const along=(upper*upper-lower*lower+distance*distance)/(2*distance);
    const forward=unit([axis[0]*axis[2],axis[1]*axis[2],axis[2]*axis[2]-1]);
    const bend=Math.sqrt(Math.max(0,upper*upper-along*along));
    knee=base.map((value,i)=>value+axis[i]*along+forward[i]*bend);
  }
  const toe=p.npcMotion?(foot.toe??0):0;
  return {base,ankle,knee,toe};
}

function passengerAmbientArm(p,time,side,placement){
  if(p.running || p.jogging || (p.gaitRun??0)>.16)return null;
  const rest=p.idleHand;
  if(rest?.side===side && rest.weight>.10)return rest;
  const cue=p.ambientCue;
  if(cue && (cue.side===side || cue.kind==="clasp" || cue.kind==="behind" || cue.kind==="cuff")){
    const age=(time-cue.at)/1000;
    const weight=smoothWalletStep(clamp(age/.34,0,1))*smoothWalletStep(clamp((cue.seconds-age)/.36,0,1));
    if(weight){
      const t=Math.max(0,age-.20);
      const sway=Math.sin(t*(cue.tempo??1.6)*2*Math.PI);
      const aims={
        wave:[side*(.22+.041*sway),.855+.038*sway,-.105-.018*Math.cos(t*5)],
        clasp:[side*.033,.53,-.105],behind:[side*.037,.52,.096],waist:[side*.118,.54,.023],
        cuff:[cue.side*.055+side*.036,.61,-.116],watch:[side*.047,.66,-.132],
        chin:[side*.044,.83,-.074],pocket:[side*.105,.49,-.018],strap:[side*.098,.72,-.065],
      };
      const aim=aims[cue.kind];
      if(aim)return {point:placement.point(aim.map(value=>value*p.height)),weight};
    }
  }
  return rest?.side===side && rest.weight>.001?rest:null;
}

function passengerPhonePose(p,time){
  if(!p.phone)return {hand:0,transfer:0};
  const swap=p.phoneTransfer;
  if(!swap || time>=swap.at+swap.duration)
    return {hand:time<(p.phoneStowedUntil??0)?0:p.phoneHand??1,transfer:0};
  const progress=clamp((time-swap.at)/swap.duration,0,1);
  return {hand:progress<.5?swap.from:swap.to,transfer:Math.sin(progress*Math.PI),pocket:!swap.to};
}

