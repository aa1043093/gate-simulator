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
  const spent=!returningAfterBreach && (event.completed || crossedViolation) && consumeFareCredit(fare,traveler.credit,now);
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
  if(releaseFareTraveler(fare,traveler.id)){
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
    releaseFareTraveler(fare,traveler.id);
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
      releaseFareTraveler(fare,track.id);
      if(fare.repeatTrack===track.id && !fare.repeatCredit)clearCardRepeat(fare);
      if(activeLane().unpaidAlarm?.track===track && !activeLane().unpaidAlarm.breached)activeLane().unpaidAlarm=null;
    }
  }
  // The optical test object feeds the same tracker without running a fare transaction.
  if(!passenger && !stationLaneContext){recoverUnobservedPassage(now);return;}
  if(fare.read && fare.read.trackId==null){
    fare.read.trackId=readerTrackedTraveler(fare.read.side)?.id??null;
  }
  if((tracksIcError(fare) || hasMagneticFareError(fare)) && fare.errorTrack===null && !fare.errorTravelerLeft){
    fare.errorTrack=readerTrackedTraveler(fare.errorSide)?.id??null;
  }
  const pending=pendingUnfinished(fare);
  if(pending && pending.trackId==null)pending.trackId=readerTrackedTraveler(pending.side)?.id??null;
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
      const credit=availableFareCredit(traveler,event.side,departing);
      const hasCredit=!!credit;
      // Available credits are FIFO. Ownership of the paper being returned
      // cannot suppress a paid detection against an older, unassigned credit.
      const priorCreditAvailable=fare.errorWaitsForCredit &&
        (hasIcFareError(fare) && fare.errorTrack!==traveler.id ||
         hasMagneticFareError(fare) && fare.side===event.side);
      const assignedBeforeError=hasCredit && traveler.credit===credit;
      const canAssign=hasCredit && (!ordinaryFareError() || priorCreditAvailable || assignedBeforeError);
      if((event.paid || credit?.kind==="child") && canAssign){
        assignFareCredit(traveler,credit,event.side);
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

function operationIndicator(side,part,time){
  const reset=activeLane().reset;
  if(reset)return part==="led"?resetLedState:reset.lamps[side][part]??"off";
  const p=passenger;
  const available=canRead(side);
  const sensorError=activeSensorSide();
  if(part==="led"){
    if(!hasCabinetSignals(activeLane().faceData[side]))return "off";
    const creditAllows=!fare.credits.length || side===fare.side;
    return gateHumanDetectionEnabled(activeLane())&&allows(side)&&creditAllows&&!magneticPickupLocked(activeLane())&&!sensorError&&!oppositeIcError(fare,side)&&!ordinaryFareError()&&
      p?.blockSide!==side?"arrow":"stop";
  }
  if(part==="ic"){
    if(fare.errorSide===side && hasLaneReader(activeLane(),side))return hasMagneticFareError(fare)?"off":fareErrorColor(fare,time);
    if(!available || (fare.read??pendingUnfinished(fare))?.side===side)return "off";
    return "blue";
  }
  if(part.startsWith("window-led-"))return operatingWindowIndicator(activeLane(),side,part,time);
  return "off";
}
function idleOperationIndicator(lane,side,part,time){
  const state=lane.fare;
  if(part==="ic" && state?.errorSide===side && hasLaneReader(lane,side))return hasMagneticFareError(state)?"off":fareErrorColor(state,time);
  const allowed=gateHumanDetectionEnabled(lane) && (lane.mode==="both" || lane.mode===(side==="tx"?"entry":"exit")) &&
    !magneticPickupLocked(lane) && (!state?.errorKind || state.errorKind==="unfinished" && state.errorSide===side) &&
    !lane.unpaidAlarm && (!state?.credits.length || state.side===side);
  if(part==="led")return allowed?"arrow":"stop";
  if(!allowed || ticketTransportBusy(lane) || magneticWaitingForPickup(lane) || admissionShutterHeld(lane,side) ||
    (state?.read??pendingUnfinished(state))?.side===side)return "off";
  return "blue";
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
  if(color==="blue" && lane.fare?.errorKind!=="magnetic-detection" && model.extras.station_shinkansen && !lane.fare?.errorWaitsForCredit &&
    !shinkansenVisibleCredits(lane.fare,lane.mode).some(credit=>!credit.hideResult) &&
    !lane.fare?.credits.includes(lane.fare.paperDisplayCredit))return "off";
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
function resetRoofLamp(lane,side,part){
  return !!(model.extras.reset_roof_lamps || lane.reset.lamps[side][part]);
}
function operatingRoofLamp(side,part,time,lane=activeLane()){
  if(!hasCabinetSignals(lane.faceData[side]))return false;
  if(lane.reset)return resetRoofLamp(lane,side,part);
  const state=lane.fare,alarm=lane.unpaidAlarm;
  if(state?.errorKind==="magnetic-jam" || state?.errorKind==="magnetic-detection")return state.errorSide===side && part==="top-red" && jamBlinkOn(state,time);
  if(state?.errorSide && !(state.errorWaitsForCredit && state.credits.length))return state.errorSide===side && part==="top-red";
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
  if(part==="top-red")return state?.errorSide===side;
  const credit=state?.side===side && roofLampCredit(lane);
  return !!credit && credit.kind==="child" && part==="top-white";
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
function limitAtFlaps(oldX,nextX,z,elapsed){
  const p=passenger;
  const previous=p.flapContact;
  p.flapContact=null;
  const active=activeLane(),start=gateLocalPoint(active,oldX,z),end=gateLocalPoint(active,nextX,z);
  const preferred=inLane(z,active) && Math.abs(oldX)<.70?active:null;
  if(!preferred && Math.abs(nextX-oldX)<1e-8)return nextX;
  const ordered=preferred?[preferred,...layoutLanes.filter(item=>item!==preferred)]:layoutLanes;
  const lane=ordered.find(item=>{
    const position=gateRelativePoint(item,end.x,end.z);
    return inLane(position.z,item) && Math.abs(position.x)<.60;
  });
  if(!lane)return nextX;
  const from=gateRelativePoint(lane,start.x,start.z),to=gateRelativePoint(lane,end.x,end.z);
  const allowed=limitAtLaneFlaps(lane,from.x,to.x,to.z,elapsed,p,previous);
  return Math.abs(to.x-from.x)<1e-8?nextX:oldX+(nextX-oldX)*(allowed-from.x)/(to.x-from.x);
}
function limitAtLaneFlaps(lane,oldX,nextX,localZ,elapsed,p,previous){
  const radius=.043;
  const direction=Math.sign(nextX-oldX);
  if(Math.abs(nextX-oldX)<1e-8)return nextX;
  for(const [pair,localX] of Object.entries(barrierX)){
    const x=localX;
    if(!hasPhysicalFlap(lane,pair))continue;
    const closure=lane===activeLane()?flapPositions[pair].value:
      stationTraffic.get(lane.id)?.flaps[pair].value??lane.flapMotion?.[pair].value??Number(restingFlapClosed(lane,pair));
    if(closure<.06)continue;
    // Closed leaves have the same mechanical resistance in every lane mode.
    const pressing=direction*(x-oldX)>=0;
    const continuing=previous?.lane===lane && previous.pair===pair && previous.direction===direction;
    if(!pressing&&!continuing)continue;
    const distance=(oldX-x)*(nextX-x)<=0?0:Math.min(Math.abs(oldX-x),Math.abs(nextX-x));
    if(distance>=flapContactDistance)continue;
    const againstOpening=direction!==flapOpeningDirection[pair];
    const load=clamp(1-distance/flapContactDistance,0,1);
    const torso=stationBodyRadius(p,0,1), hinge=flapHingeDistance[pair]+(lane.width-standardClearance)/2;
    const inner=hinge*(1-Math.sin(closure*Math.PI/2));
    const leaves={};
    let yieldRatio=1,leverage=0;
    for(const side of laneSides){
      if(!lane.faceData[side]?.profile?.flaps)continue;
      const lateral=localZ*(side==="tx"?-1:1);
      const overlap=Math.min(hinge,lateral+torso)-Math.max(inner,lateral-torso);
      if(overlap<=0)continue;
      const nearHinge=clamp(Math.max(0,lateral)/hinge,0,1);
      const arm=1-.6*nearHinge;
      const hold=(continuing?(previous.leaves?.[side]?.hold??0):0)+(distance<=radius?elapsed:0);
      const release=againstOpening?clamp(hold/(reverseFlapYieldTime*(.82+nearHinge)),0,1):1;
      leaves[side]={hold,pressure:direction*load*arm*clamp(overlap/torso,0,1)*(againstOpening?.20+.65*release:1)};
      yieldRatio=Math.min(yieldRatio,release);
      leverage=Math.max(leverage,arm);
    }
    if(!leverage)continue;
    p.flapContact={lane,pair,direction,leaves};
    const forcing=p.npcMotion && p.forcedPass && p.phase==="push";
    const minimumSpeed=forcing?(againstOpening?.63+.30*yieldRatio:.92):(againstOpening ? .16 : .38)*leverage;
    const speed=1-(1-minimumSpeed)*load*closure;
    const step=(nextX-oldX)*speed;
    if(againstOpening && closure>.65 && yieldRatio<(forcing?.22:1) && pressing){
      // Hold at the leading edge while the panel bears against its stop.
      const clearance=Math.max(0,Math.abs(x-oldX)-radius*.9);
      nextX=oldX+direction*Math.min(clearance,Math.abs(step));
    }else nextX=oldX+step;
    if(direction*(x-oldX)>=0 && direction*(nextX-x)>0 && p.pushedFlap!==pair){
      p.pushedFlap=pair;
      logEvent("フラップ","押し通し",{lane:laneNumber(lane),pair,side:p.blockSide,
        from:direction===Math.sign(x)?"通路内":"通路外",againstOpening});
    }
  }
  return nextX;
}

function flapPressure(pair,lane,side){
  const runtime=stationTraffic.get(lane.id);
  const people=runtime?[passenger,stationPlayer,...runtime.actors,...stationStaff.values()]:[passenger];
  let pressure=0;
  for(const p of people){
    const contact=p?.flapContact;
    const force=contact?.pair===pair && contact.lane===lane?contact.leaves?.[side]?.pressure??0:0;
    if(Math.abs(force)>Math.abs(pressure))pressure=force;
  }
  return pressure;
}

function angleDifference(target,angle){
  return Math.atan2(Math.sin(target-angle),Math.cos(target-angle));
}

function stepGateAudioClock(time){
  for(const lane of layoutLanes){
    advanceUnfinishedTones(lane,time);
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
