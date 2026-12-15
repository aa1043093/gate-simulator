function drawFollowingPassengers(time){
  const main=passenger;
  for(const traveler of followingPassengers){
    passenger=traveler;
    lastPassengerMesh=null;
    drawPassenger(time,false);
  }
  passenger=main;
  if(followingPassengers.length)lastPassengerMesh=null;
}

function releaseLaneTraveler(trackId,options){
  // A gap between observations can end a track without the cardholder
  // leaving. Detach that track so a later sample can reacquire the rider.
  if(trackId!=null && fare.errorTrack===trackId && tracksIcError(fare) &&
     options?.spentAt==null && options?.breachUntil==null && fareOwnerInLane(activeLane(),fare.errorOwner)){
    fare.errorTrack=null;
    fare.errorOwnerInside=true;
    return false;
  }
  return releaseFareTraveler(fare,trackId,options);
}

function finishSensorTraveler(event,now){
  const lane=activeLane(), traveler=event.traveler;
  const p=stationLaneContext?stationActorForExit(event,traveler.credit):passenger;
  const before=fare.credits.length;
  const interrupted=!!gateBlockedSide();
  const violation=traveler.violation;
  const returningAfterBreach=traveler.breakthroughReturn;
  const breakthrough=!returningAfterBreach && recordBreakthrough(event,now,p);
  const crossedViolation=!!violation && event.exitSide!==violation.side;
  if(stationLaneContext && event.completed && !crossedViolation && traveler.credit && p &&
    (traveler.credit.stationOwner===p.number || traveler.credit.magneticOwner===p.magneticOwner))
    approveStationGateTransit(p,lane,event.side,traveler.credit);
  const spent=event.paid && !returningAfterBreach && (event.completed || crossedViolation) && consumeFareCredit(fare,traveler.credit,now,lane.mode);
  if(spent){traveler.credit=null;traveler.session.credit=null;}
  if(event.exitSide===event.side && traveler.credit?.ticketType==="admission" && admissionShutterMode(lane,event.side)){
    traveler.credit.admissionPassageEnded=true;
  }
  if(lane.unpaidAlarm?.departingCredit && !fare.credits.includes(lane.unpaidAlarm.departingCredit))
    delete lane.unpaidAlarm.departingCredit;
  if(!returningAfterBreach && event.completed && event.lowerSeen && (fare.repeatTrack===traveler.id ||
    (fare.repeatTrack===null && !liveSensorTravelers().some(other=>other!==traveler))))clearCardRepeat(fare);
  traveler.done=true;
  if(returningAfterBreach){
    if(returningAfterBreach.track===traveler)returningAfterBreach.track=null;
    completeBreakthroughReturn(returningAfterBreach,event.exitSide);
  }
  if(fare.read?.trackId===traveler.id)fare.read.trackId=null;
  const errorKind=fare.errorKind;
  const breachUntil=breakthrough && lane.unpaidAlarm?.kind==="fare-error"?lane.unpaidAlarm.silentUntil:null;
  if(releaseLaneTraveler(traveler.id,{spentAt:spent?now:null,breachUntil})){
    logEvent("IC","退出でエラー解除",{error:errorKind,track:traveler.id});
    passengerMessage("もう一度ICカードをタッチできます。");
  }
  const alarm=lane.unpaidAlarm;
  if(alarm?.track===traveler && !alarm.breached){
    lane.unpaidAlarm=null;
    const waiting=liveSensorTravelers().find(other=>other!==traveler && other.violation);
    if(waiting)requestUnpaidAlarm({traveler:waiting,side:waiting.violation.side},now,waiting.violation.kind);
  }
  if(event.lowerSeen && event.judgedSide && !passage.side && fare.credits.length)markFareSurplus(fare);
  updateFareOccupancy(fare,now,!!passage.side);
  syncTravelerAlarm();
  if(p && !passage.side)p.completed=!!(!returningAfterBreach && event.lowerSeen && (event.completed || crossedViolation));
  if(stationLaneContext && !returningAfterBreach && event.completed && event.lowerSeen)recordStationPassage(p,event,spent);
  const sounded=spent && announceChildAtHead(fare);
  if(sounded)childChime();
  if(breakthrough)passengerMessage("突破を検知しました。");
  else if(event.completed && interrupted && p?.pushedFlap)passengerMessage("");
  else if(event.completed && !returningAfterBreach)passengerMessage((sounded?"ピヨピヨ。":"")+(mobileLayout?"通過完了。":"通過完了。Nで次の旅客へ。"));
  else if(violation?.kind==="no-ticket" && !lane.unpaidAlarm)passengerMessage("無札エラー解除（"+event.beam+" が受光に復帰）。");
  else if(event.lowerSeen && event.judgedSide && !lane.unpaidAlarm)passengerMessage(fare.credits.length?"正券クレジットを保持しています。":"通路から退出しました。");
  if(p && flagUnclaimedMagnetic(lane,p,event,now))passengerMessage(magneticWarning+"。");
  syncMagneticShutters([lane]);
  logEvent("通路",event.completed && !returningAfterBreach?"通過":"引き返し",{side:event.side,exitSide:event.exitSide,
    track:traveler.id,handle:traveler.handle,beam:event.beam,paid:event.paid,interrupted,pushedFlap:p?.pushedFlap,
    creditsBefore:before,creditsAfter:fare.credits.length,surplus:fare.surplus});
  advanceUnpaidAlarm(now);
  handleFareClock(now);
  applyStandby();
  syncControlAvailability();
  updateCreditDisplay();
}

const trackingClearMs=680;
function recoverUnobservedPassage(now){
  if(passage.clearSince==null)return;
  if(now-passage.clearSince<trackingClearMs){schedule();return;}
  const lane=activeLane();
  for(const traveler of liveSensorTravelers()){
    if(traveler.breakthroughReturn?.track===traveler)traveler.breakthroughReturn.track=null;
    if(fare.read?.trackId===traveler.id)fare.read.trackId=null;
    releaseLaneTraveler(traveler.id);
    if(fare.repeatTrack===traveler.id && !fare.repeatCredit)clearCardRepeat(fare);
  }
  if(lane.unpaidAlarm && !lane.unpaidAlarm.breached){
    lane.unpaidAlarm=null;
  }
  // There is no exit evidence for these tracks. Release occupancy without
  // reporting a completed passage or consuming anyone's fare credit.
  passage=newPassage();
  updateFareOccupancy(fare,now,false);
  if(hasMagneticFareError(fare))handleFareClock(now);
  logEvent("通路","全光軸の受光復帰後に残った追跡を解除",{lane:laneNumber(lane)});
  applyStandby();
  syncControlAvailability();
  updateCreditDisplay();
}

function processSensorFrame(blocked,results,now){
  if(activeLane().reset || !gateHumanDetectionEnabled(activeLane()))return;
  const p=passenger??{};
  const heightSensors=Object.fromEntries(laneSides.map(side=>[side,
    heightSensorIds[side].filter(id=>results.get(id)?.state==="detected")]));
  const height={tx:heightSensors.tx.length>0,rx:heightSensors.rx.length>0};
  const rule=laneOpticalValue(activeLane(),"height-rule");
  const previouslyClear=passage.clearSince;
  const previousDetails=passage.sensorDetails;
  const events=samplePassage(passage,blocked,heightSensors,rule,now);
  // The tracker clears departing bodies before emitting events. Their credits
  // stay reserved until the corresponding departure is processed below.
  const departing=events.filter(event=>event.type==="leave" && event.traveler.credit && !event.traveler.breakthroughReturn &&
    (event.completed || event.traveler.violation && event.exitSide!==event.traveler.violation.side)).map(event=>event.traveler);
  const last=events.findLast(event=>event.type!=="height-check");
  const decision=events.findLast(event=>event.type==="decision");
  const passageEvent=last?{type:last.type,beam:last.beam}:previousDetails?.passageEvent;
  const lastVerdict=decision?{handle:decision.traveler.handle,trackId:decision.traveler.id,decided:true,paid:decision.paid}:
    previousDetails?.lastVerdict;
  passage.sensorDetails={height,rule,passageEvent,lastVerdict};
  const tracks=liveSensorTravelers();
  passage.clearSince=!blocked.size && (passage.side || tracks.length)?previouslyClear??now:null;
  if(passage.traffic && tracks.length>1){
    for(const track of tracks){
      const {session}=track;
      if(session.previous.size && (!session.position || positionObserved(session,session.previous)))track.unsupportedSince=null;
      else track.unsupportedSince??=now;
    }
    if(tracks.some(track=>track.unsupportedSince==null))for(const track of tracks){
      if(track.unsupportedSince==null || now-track.unsupportedSince<350)continue;
      track.done=true;
      if(fare.read?.trackId===track.id)fare.read.trackId=null;
      releaseLaneTraveler(track.id);
      if(fare.repeatTrack===track.id && !fare.repeatCredit)clearCardRepeat(fare);
      if(activeLane().unpaidAlarm?.track===track && !activeLane().unpaidAlarm.breached)activeLane().unpaidAlarm=null;
    }
  }
  // The optical test object feeds the same tracker without running a fare transaction.
  if(!passenger && !stationLaneContext){recoverUnobservedPassage(now);return;}
  if(fare.read && fare.read.trackId==null){
    fare.read.trackId=readerTrackedTraveler(fare.read.side,fare.read.magneticOwner)?.id??null;
  }
  if((tracksIcError(fare) || hasMagneticFareError(fare)) && fare.errorTrack===null && !fare.errorTravelerLeft){
    fare.errorTrack=readerTrackedTraveler(fare.errorSide,fare.errorOwner)?.id??null;
  }
  const pending=pendingUnfinished(fare);
  if(pending && pending.trackId==null)pending.trackId=readerTrackedTraveler(pending.side,pending.magneticOwner)?.id??null;
  checkAdmissionRetreat(blocked,now);
  for(const event of events){
    if(event.type==="enter"){
      const lane=activeLane();
      if(!event.following && lane.returnTicketGate && lane.mode==="both" && !lane.ticketHandler &&
        !fare.credits.length && lane.returnTicketFlapSide===oppositeSide(event.side))lane.returnTicketFlapSide=null;
      const person=stationLaneContext?stationObservedActor(event):event.following?null:passenger;
      startBreakthroughReturn(activeLane(),person,event.side,event.traveler);
      logEvent("通路",event.following?"後続旅客を分離":"進入",{side:event.side,beam:event.beam,
        track:event.traveler.id,handle:event.traveler.handle,credits:fare.credits.length});
      if(event.following)continue;
      p.completed=false;
      p.verdict=null;
      syncTravelerAlarm();
      p.pushedFlap=null;
      syncControlAvailability();
    }
    if(event.type==="height-check" && !ordinaryFareError() && fare.credits.length===0)triggerRainbow(event,now);
    if(event.type==="decision"){
      const traveler=event.traveler;
      const person=stationLaneContext?stationObservedActor(event):event.following?null:passenger;
      const returningAfterBreach=traveler.breakthroughReturn ||
        startBreakthroughReturn(activeLane(),person,event.entrySide,traveler);
      const returningFromError=event.returning && event.side!==event.entrySide &&
        (traveler.violation?.side===event.entrySide || fare.errorSide===event.entrySide &&
          (fare.errorTrack===traveler.id || person?.magneticOwner && fare.magneticErrorTicket?.owner===person.magneticOwner));
      if(returningAfterBreach || returningFromError){
        continue;
      }
      if(person && insideGateHousing(person,activeLane()))traveler.readerOwner??=person.magneticOwner;
      const credit=availableFareCredit(traveler,event.side,departing);
      const hasCredit=!!credit;
      // Available credits are FIFO. Ownership of the paper being returned
      // cannot suppress a paid detection against an older, unassigned credit.
      const priorCreditAvailable=fareErrorHeld(fare) &&
        (hasIcFareError(fare) && (fare.surplus || fare.errorTrack!==traveler.id) ||
         hasMagneticFareError(fare) && fare.side===event.side);
      const assignedBeforeError=hasCredit && traveler.credit===credit;
      const canAssign=hasCredit && (!ordinaryFareError() || priorCreditAvailable || assignedBeforeError);
      if(event.paid && canAssign){
        assignFareCredit(traveler,credit,event.side);
        if(person?.gateTransit?.lane===activeLane() && fare.surplus)person.gateTransit.usingSurplus=true;
        traveler.violation=null;
      }
      if(event.paid && ordinaryFareError() && !canAssign){
        traveler.violation={side:event.side,kind:"fare-error"};
        if(stationLaneContext && (fare.errorTrack==null || fare.errorTrack===traveler.id)){
          const ticket=fare.magneticErrorTicket;
          if(!ticket || ticket.owner===person?.magneticOwner){
            const transit=stationGateEvidence(person,activeLane(),event.entrySide??event.side);
            if(transit)transit.rejected=fare.errorKind;
          }
        }
      }else if(model.extras.station_shinkansen && event.paid && !allows(event.side)){
        requestUnpaidAlarm(event,now,"direction");
      }else if(event.paid && !hasCredit){
        const leader=departing.find(other=>other!==traveler && other.credit && fare.credits.includes(other.credit));
        requestUnpaidAlarm(event,now,"no-ticket",leader?.credit);
      }else if(event.paid && !allows(event.side)){
        requestUnpaidAlarm(event,now,"direction");
      }else if(!ordinaryFareError() && !activeLane().unpaidAlarm){
        p.verdict=event.paid?"有償旅客（仮判定）":"無償旅客（仮判定）";
        passengerMessage(p.verdict+"。そのまま出口へお進みください。");
      }
      syncTravelerAlarm();
      applyStandby();
      if(!reverseSurplusAlarm() && !sensorAlarmHidden()){
        if(p.directionError)passengerMessage("進入方向が違います。");
        else if(p.noTicket)passengerMessage("有償旅客の正券なし。奥側のフラップを閉じます。");
      }
      logEvent("通路",event.returning?"引き返し時の通過判定":"通過判定",{side:event.side,entrySide:event.entrySide,beam:event.beam,height,heightSensors,heightSeen:event.heightSeen,heightLogic:event.heightLogic,rule,paid:event.paid,
        reverseHeightPair:event.reverseHeightPair,hasCredit,noTicket:p.noTicket,directionError:p.directionError});
      if(p.noTicket && rainbow){
        rainbow=null;
        logEvent("不正検知","無札検知で虹の点滅を中止",{side:event.side});
      }
      if(!reverseSurplusAlarm() && !sensorAlarmHidden()){
        if(p.directionError)passageErrorChime();
      }
      updateGateDisplay();
    }
    if(event.type==="leave")finishSensorTraveler(event,now);
  }

  recoverUnobservedPassage(now);
  handleFareClock(now);
  advanceUnpaidAlarm(now);
}

function checkAdmissionRetreat(blocked,now){
  const firstStation=heightBeamStations.get(model.extras.admission_return_sensor);
  if(firstStation==null || fare.side!=="tx")return;
  // The observed retreat threshold is approximate. Use the first installed
  // height-measurement station and the track's measured direction and extent.
  const entering=readerTrackedTraveler("tx");
  const credit=entering && availableFareCredit(entering,"tx");
  if(credit?.ticketType==="admission" && !entering.session.innerSeen)assignFareCredit(entering,credit,"tx");
  for(const traveler of liveSensorTravelers()){
    const state=traveler.session;
    if(traveler.admissionRetreatAlerted || traveler.credit?.ticketType!=="admission" ||
      traveler.creditSide!=="tx" || !fare.credits.includes(traveler.credit) ||
      !state.innerSeen || state.side!=="tx" || state.travelSide!=="tx" ||
      !positionObserved(state,blocked) || state.position.frontX<firstStation)continue;
    traveler.admissionRetreatAlerted=true;
    logEvent("不正検知","入場券処理後の引き返し",{side:"tx",track:traveler.id,
      station:model.extras.admission_return_sensor});
    if(stationLaneContext)stationObserveAlarm({side:"tx",traveler},"rainbow",now,
      {reason:"admission-retreat",credit:traveler.credit});
    playRainbowSound("tx");
    rainbow={side:"tx",start:now};
    updateGateDisplay();
    schedule();
  }
}

function operationIndicator(side,part,time,lane=activeLane()){
  const {reset,fare:state}=lane;
  if(reset)return part==="led"?resetLedState:reset.lamps[side][part]??"off";
  if(part==="led"){
    if(!hasCabinetSignals(lane.faceData[side]))return "off";
    const creditAllows=!state?.credits.length || side===state.side;
    return gateHumanDetectionEnabled(lane) && allows(side,lane) && creditAllows && !magneticPickupLocked(lane) &&
      !activeSensorSide(lane) && !oppositeIcError(state,side) &&
      (!state?.errorKind || state.errorKind==="unfinished" && fareErrorHeld(state))?"arrow":"stop";
  }
  if(part==="ic"){
    if(state?.errorSide===side && hasLaneReader(lane,side))return hasMagneticFareError(state)?"off":fareErrorColor(state,time);
    return canRead(side,lane) && (state.read??pendingUnfinished(state))?.side!==side?"blue":"off";
  }
  if(part.startsWith("window-led-"))return operatingWindowIndicator(lane,side,part,time);
  return "off";
}
function fareErrorColor(state,time){
  const start=state.errorStartedAt??time;
  return state.errorKind==="unfinished" && Math.floor((time-start)/275)%2!==0?"off":"red";
}
const jamBlinkOn=(state,time)=>Math.floor((time-(state.errorStartedAt??time))/500)%2===0;
function operatingWindowIndicator(lane,side,part,time){
  const {fare:state,unpaidAlarm:alarm}=lane;
  const entering=observedEg40Monitor && alarm?.kind==="no-ticket" && !alarm.afterUnfinished &&
    alarm.entrySide===alarm.side && state?.side===alarm.side && state.credits.length===1 &&
    !state.errorKind && !ticketTransportBusy(lane) && alarmHeld(lane)?alarm.side:null;
  return operatingWindowColor(lane,side,part,time,activeSensorSide(lane),entering);
}
function operatingWindowColor(lane,side,part,time,sensorError,unpaidEntering=null){
  const color=windowIndicator(lane.fare,side,part,time,sensorError,unpaidEntering);
  if(color==="blue" && model.extras.station_shinkansen && !fareErrorHeld(lane.fare) &&
    !shinkansenDisplayedCredit(lane))return "off";
  return color;
}
function windowIndicator(state,side,part,time,sensorError=null,unpaidEntering=null){
  if(!state)return "off";
  if(state.errorKind==="magnetic-jam")return !model.extras.station_shinkansen && jamBlinkOn(state,time)?"red":"off";
  const errorSide=sensorError||state.errorSide||unpaidEntering;
  const red=sensorError || unpaidEntering || model.extras.station_shinkansen?"red":fareErrorColor(state,time);
  const hasCredit=state.credits.length>0;
  const center=part==="window-led-center";
  const localHigh=part==="window-led-high";
  const worldHigh=side==="tx"?localHigh:!localHigh;
  if(state.errorKind==="magnetic-detection"){
    if(hasCredit && center)return "off";
    if(hasCredit && (side===state.errorSide)!==localHigh)return "blue";
    return jamBlinkOn(state,time)?"red":"off";
  }
  if(state.errorKind==="unfinished" && !sensorError){
    const near=state.errorSide==="tx"?worldHigh:!worldHigh;
    if(center)return hasCredit?"off":red;
    return near?red:hasCredit && state.side===state.errorSide?"blue":"off";
  }
  const split=!sensorError&&hasCredit;
  if(errorSide&&!split)return red;
  if(!hasCredit||center)return "off";
  const near=(errorSide||state.side)==="tx"?worldHigh:!worldHigh;
  return near?(errorSide?red:"off"):"blue";
}
// EG40 blinks its reader and windows while awaiting a retry. Only an
// independent passage alarm can turn that indication into a red roof alert.
function fareRoofAlarmSide(state){
  if(!model.extras.station_shinkansen && state?.errorKind==="unfinished")return null;
  return state?.errorSide;
}
function resetRoofLamp(lane,side,part){
  return !!(model.extras.reset_roof_lamps || lane.reset.lamps[side][part]);
}
function operatingRoofLamp(side,part,time,lane=activeLane()){
  if(!hasCabinetSignals(lane.faceData[side]))return false;
  if(lane.reset)return resetRoofLamp(lane,side,part);
  const state=lane.fare,alarm=lane.unpaidAlarm;
  if(state?.errorKind==="magnetic-jam" || state?.errorKind==="magnetic-detection")return state.errorSide===side && part==="top-red" && jamBlinkOn(state,time);
  const fareAlarm=fareRoofAlarmSide(state);
  if(fareAlarm && !fareErrorHeld(state))return fareAlarm===side && part==="top-red";
  if(alarm && !(lane===activeLane()?sensorAlarmHidden():alarm.held))return side===alarm.side && part==="top-red";
  const lampStart=lane.rainbowLamps?.[side];
  if(lampStart!=null && time-lampStart<rainbowDurationMs)
    return Math.max(0,time-lampStart)%rainbowCycleMs<rainbowOnMs;
  const playing=lane.audio?.rainbow;
  if(!playing?.independentLamp && playing?.startedAt!=null && time<playing.endsAt){
    const lampSide=hasCabinetSignals(lane.faceData[playing.side])?playing.side:oppositeSide(playing.side);
    if(side===lampSide)return Math.max(0,time-playing.startedAt)%rainbowCycleMs<rainbowOnMs;
  }
  if(lane===activeLane() && rainbow?.side===side)return (time-rainbow.start)%rainbowCycleMs<rainbowOnMs;
  if(part==="top-red")return fareAlarm===side;
  const credit=state?.side===side && roofLampCredit(lane);
  if(!credit)return false;
  if(time<state.creditLampBlankUntil){schedule();return false;}
  if(part==="top-green")return shinkansenOperator==="east" && Object.hasOwn(credit,"cardId");
  return part==="top-white" && credit.kind==="child";
}
function displayLampColor(lane,side,time){
  if(lane.reset)return lane.reset.lamps[side]["display-warning"];
  if(!lane.valid || !hasLaneReader(lane,side))return "off";
  const live=lane===activeLane();
  if(!model.extras.display_lamp_follows_window){
    return live && reverseSurplusAlarm() && passenger.blockSide===side?"red":"off";
  }
  if(live && !isOperating()){
    const color=byId(side+"-window").value;
    return color==="red" || color==="blue"?color:"off";
  }
  const state=lane.fare;
  const sensorError=live?activeSensorSide():lane.unpaidAlarm?.side??null;
  const direction=sensorError || state?.errorSide || state?.side;
  return side===direction?operatingWindowColor(lane,side,"window-led-low",time,sensorError):"off";
}

function canWalkAt(x,z){
  const world=gateLocalPoint(activeLane(),x,z);
  const halfWidth=model.extras.cabinet_width/2;
  return !physicalCabinets.some(cabinet=>{
    const point=gateRelativePoint(cabinet,world.x,world.z);
    return Math.abs(point.x)<.543 && Math.abs(point.z)<halfWidth+.037-1e-6;
  });
}
// Resolve the actual displacement after body contact and obstacle sliding.
// A passenger can walk diagonally or into a bank rotated relative to the
// current view. Apply one fraction to both coordinates in the caller's frame.
function flapStepFraction(p,nextX,nextZ,elapsed){
  const previous=p.flapContact;
  p.flapContact=null;
  if(Math.abs(nextX-p.x)+Math.abs(nextZ-p.z)<1e-8)return 1;
  const active=activeLane();
  if(inLane(nextZ,active) && Math.abs(nextX)<.70){
    return laneFlapStepFraction(active,p,{x:nextX,z:nextZ},elapsed,p,previous);
  }
  const end=gateLocalPoint(active,nextX,nextZ);
  for(const lane of layoutLanes){
    if(lane===active)continue;
    const to=gateRelativePoint(lane,end.x,end.z);
    if(!inLane(to.z,lane) || Math.abs(to.x)>=.70)continue;
    const start=gateLocalPoint(active,p.x,p.z),from=gateRelativePoint(lane,start.x,start.z);
    return laneFlapStepFraction(lane,from,to,elapsed,p,previous);
  }
  return 1;
}
// Cabinet-local pivot and scaled tip form the same segment used by WebGL.
// Keep a small gap at the seam even on older EG40 wide cabinets.
function laneLeafPose(lane,leaf,movement){
  const {side,pivot,pair,closed_angle,wide,tip}=leaf,face=lane.faceData[side];
  if(!face?.profile?.flaps || !!wide!==faceUsesWideHousing(lane,face) || !hasPhysicalFlap(lane,pair))return null;
  const z=pivot[2]+facePose(face)[3]-lane.offset;
  const scale=Math.min(laneFlapScale(lane,face),Math.max(0,Math.abs(z)-.0008)/Math.abs(tip));
  const closure=movement?.value??Number(restingFlapClosed(lane,pair));
  const deflection=clamp(movement?.flex[side]??0,-closure*.88,closure*.88);
  const angle=closed_angle*closure-Math.sign(z)*deflection;
  const c=Math.cos(angle),s=Math.sin(angle);
  return {x:pivot[0],z,dx:c*tip*scale,dz:-s*tip*scale,c,s,scale};
}
function laneFlapMotion(lane){
  return stationTraffic.get(lane.id)?.flaps??(lane===activeLane()?flapPositions:lane.flapMotion);
}
function laneFlapBlocksSegment(lane,from,to){
  const motion=laneFlapMotion(lane);
  for(const leaf of movingFlaps){
    const pose=laneLeafPose(lane,leaf,motion?.[leaf.pair]);
    if(!pose)continue;
    const {x,z,dx,dz}=pose,ax=to.x-from.x,az=to.z-from.z;
    const det=ax*dz-az*dx;
    if(Math.abs(det)<1e-9)continue;
    const t=((x-from.x)*dz-(z-from.z)*dx)/det,u=((x-from.x)*az-(z-from.z)*ax)/det;
    if(t>=0 && t<=1 && u>=0 && u<=1)return true;
  }
  return false;
}
function laneFlapStepFraction(lane,from,to,elapsed,p,previous){
  const motion=laneFlapMotion(lane);
  const yaw=(activeLane().setFrame?.yaw??0)-(lane.setFrame?.yaw??0);
  const forcing=p.npcMotion && p.forcedPass && p.phase==="push";
  let fraction=1;
  for(const pair of flapPairs){
    const movement=motion?.[pair],closure=movement?.value??Number(restingFlapClosed(lane,pair));
    if(!closure || Math.abs(barrierX[pair]-from.x)>.48+Math.abs(to.x-from.x))continue;
    const prior=previous?.lane===lane && previous.pair===pair?previous.leaves:null;
    let leaves=null,crossAt=Infinity,crossDirection;
    for(const leaf of movingFlaps){
      if(leaf.pair!==pair)continue;
      const pose=laneLeafPose(lane,leaf,movement);
      if(!pose || Math.abs(pose.dz)<.003)continue;
      const {side}=leaf,{x,z,dx,dz}=pose,length=Math.hypot(dx,dz);
      const c=dz/length,s=dx/length;
      const hit=stationPanelSweep(from.x,from.z,to.x,to.z,x,z,c,s,length);
      const direction=Math.sign(hit.travel*c);
      if(!direction)continue;
      const last=prior?.[side];
      const continuing=last?.direction===direction;
      const gap=-Math.sign(hit.travel)*hit.normal;
      if(gap<0 && !continuing)continue;
      const distance=Math.sqrt(hit.distance);
      const nx=distance>1e-7?hit.ox/distance:c,nz=distance>1e-7?hit.oz/distance:-s;
      const radius=.006+stationBodyRadius(p,nx,nz,yaw);
      if(distance>=radius)continue;
      const arm=hit.arm/length;
      const force=clamp((1-distance/radius)*1.55,0,1);
      const strength=.40+.60*arm;
      const hold=(continuing?last.hold:0)+elapsed;
      const againstOpening=direction!==flapOpeningDirection[pair];
      const release=againstOpening?clamp(hold/(reverseFlapYieldTime*(1.82-arm)),0,1):1;
      const pressure=direction*force*strength*(againstOpening?.20+.65*release:1);
      (leaves??={})[side]={hold,direction,gap};
      if(movement){
        const current=movement.pressure??={tx:0,rx:0};
        if(Math.abs(current[side])<Math.abs(pressure))current[side]=pressure;
      }
      const minimumSpeed=forcing?(againstOpening?.63+.30*release:.92):(againstOpening ? .16 : .38)*strength;
      fraction=Math.min(fraction,1-(1-minimumSpeed)*force*closure);
      // A hinged leaf resists at its current angle, even while opening.
      const travel=Math.abs(hit.travel);
      if(againstOpening && closure>.65 && release<(forcing?.22:1) && gap>=0){
        fraction=Math.min(fraction,Math.max(0,gap-radius*.52)/travel);
      }
      if((gap>=0 || continuing && last.gap>=0) && gap/travel<crossAt){
        crossAt=gap/travel;
        crossDirection=direction;
      }
    }
    if(!leaves)continue;
    p.flapContact={lane,pair,leaves};
    if(crossAt<fraction && p.pushedFlap!==pair){
      p.pushedFlap=pair;
      logEvent("フラップ","押し通し",{lane:laneNumber(lane),pair,side:p.blockSide,
        from:crossDirection===Math.sign(barrierX[pair])?"通路内":"通路外",againstOpening:crossDirection!==flapOpeningDirection[pair]});
    }
  }
  return fraction;
}

function angleDifference(target,angle){
  return Math.atan2(Math.sin(target-angle),Math.cos(target-angle));
}

function stepGateAudioClock(time){
  for(const lane of layoutLanes){
    advanceSystemAnnouncement(lane,time);
    const rainbowAudio=lane.audio?.rainbow;
    if(rainbowAudio?.startedAt!=null && time<rainbowAudio.endsAt)schedule();
    if(lane.rainbowLamps)for(const side of laneSides){
      const start=lane.rainbowLamps[side];
      if(start==null)continue;
      if(time-start>=rainbowDurationMs)delete lane.rainbowLamps[side];
      else schedule();
    }
  }
}
