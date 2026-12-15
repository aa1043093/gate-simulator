function syncControlAvailability(){
  byId("station-gate-type").disabled=!!(stationTraffic.size || passenger || fare.read);
  if(stationLaneContext && passenger!==stationPlayer)return;
  const lane=selectedLane();
  const travelerLane=passenger?.station?.lane??lane;
  updateLaneSoundFields(lane);
  const operating=isOperating();
  byId("inspection-banner").hidden=operating;
  byId("traveler-actions").hidden=!passenger;
  for(const id of ["lane-machine","lane-status","height-rule","passenger-start","passenger-entry","passenger-height",
    "passenger-posture","passenger-clothing","passenger-fare","card-response","card-id"])byId(id).disabled=!operating;
  for(const id of ["lane-machine","lane-status","passenger-entry"])byId(id).disabled=!operating||!lane.valid;
  if(stationTraffic.size)byId("lane-machine").disabled=true;
  const start=byId("passenger-start");
  start.disabled=!operating || (!stationTraffic.size && !passenger && !travelerLane.valid);
  start.textContent=passenger?"旅客操作を終了":"旅客を操作";
  byId("passenger-tap").disabled=!operating || !passenger || passenger.selectedCards?.size===0;
  for(const [id,mode] of [["passenger-wallet","slide"],["passenger-wallet-points","points"]]){
    const button=byId(id);
    button.disabled=!operating || !passenger || !travelerLane.valid;
    button.setAttribute("aria-pressed",String(!!passenger?.walletSide && (passenger.walletMode??"slide")===mode));
  }
  byId("passenger-wallet-label").textContent=passenger?.walletSide && passenger.walletMode!=="points"?
    "財布を窓から離す":"財布を窓に沿わせる";
  const bagButton=byId("passenger-bag"),dashButton=byId("passenger-dash");
  bagButton.hidden=dashButton.hidden=!operating || !passenger;
  bagButton.setAttribute("aria-pressed",String(!!passenger?.raisedBag));
  bagButton.textContent=passenger?.raisedBag?"鞄を下ろす":"鞄を掲げる";
  dashButton.setAttribute("aria-pressed",String(!!passenger?.dash));
  byId("magnetic-insert").disabled=!operating || !passenger?.magneticTicket || !!travelerLane.reset ||
    !hasLaneMagneticReader(travelerLane,passenger.x>=0?"tx":"rx") || magneticPickupLocked(travelerLane) || ticketTransportBusy(travelerLane);
  byId("magnetic-add").disabled=!operating || !passenger?.magneticInventory || !!travelerLane.reset;
  byId("magnetic-regenerate").disabled=!operating || !passenger || !!travelerLane.reset;
  byId("passenger-follow").disabled=!operating || !passenger || stationTraffic.size>0 || !!travelerLane.reset || followingPassengers.length>=3;
  byId("magnetic-take").disabled=!operating || !passenger || (!passenger.magneticInventory && !!passenger.magneticTicket) || !!travelerLane.reset ||
    !availableMagneticTickets(travelerLane).length || !!travelerLane.ticketPickup;
  showMagneticWallet();
  byId("passenger-next").disabled=!passenger?.completed||!travelerLane.valid;
  byId("passenger-reset").disabled=!passenger||!travelerLane.valid;
  for(const id of ["card-balance-mode","card-amount","charge-card","set-card-balance"])byId(id).disabled=!!fare.read;
  for(const side of laneSides){
    byId(side+"-window").disabled=operating;
    const reader=byId(side+"-ic");
    const hasReader=hasLaneReader(lane,side);
    reader.disabled=operating || !hasReader;
    reader.title=hasReader?"":"この筐体にはIC読取部がありません。";
    const hasSignals=hasCabinetSignals(lane.faceData[side]);
    const route=byId(side+"-led");
    route.disabled=operating || !hasSignals;
    route.title=hasSignals?"":"この筐体には端面の通路表示がありません。";
    for(const color of Object.keys(lampLabels)){
      const lamp=byId(side+"-top-"+color);
      lamp.disabled=operating || !hasSignals;
      lamp.title=hasSignals?"":"この筐体には上部ランプがありません。";
    }
  }
  for(const pair of ["tx-end","rx-end"]){
    const field=byId("flap-"+pair);
    field.disabled=operating || !hasPhysicalFlap(lane,pair);
    field.title=hasPhysicalFlap(lane,pair)?"":"専用機の進入側は金属板で、フラップはありません。";
  }
  for(const id of targetControls)byId(id).disabled=!!passenger;
  const tone=byId("lane-frequency");
  tone.disabled=!lane.valid;
  byId("lane-frequency-label").textContent=lane.id?laneNumber(lane)+"号機のタッチ音の周波数（Hz）":"号機のタッチ音の周波数（Hz）";
  if(document.activeElement!==tone)tone.value=lane.touchHz??"";
  syncInspectionControls();
}
function updateCreditDisplay(){
  if(stationLaneContext && activeLane()!==selectedLane()){refreshGateMonitor();return;}
  const lane=selectedLane(),heading=byId("gate-status-heading");
  const label=lane.id?laneNumber(lane)+"号機の状態":"改札機の状態";
  if(heading.textContent!==label)heading.textContent=label;
  const el=byId("fare-status");
  const text="正券クレジット "+fare.credits.length+" 件"+(fare.surplus?"（余り）":"");
  if(el.textContent!==text)el.textContent=text;
  updateGateDisplay();
}
let lastCreditRows="";
function renderCreditDetails(now){
  if(!byId("sim-status-panel").open)return;
  const lane=selectedLane();
  const state=lane.fare;
  const credits=state?.credits??[];
  const tracking=stationTraffic.get(lane.id)?.passage??passage;
  const travelers=lane.reset?[]:activeSensorTravelers(tracking);
  const assigned=new Map(travelers.filter(traveler=>credits.includes(traveler.credit))
    .map(traveler=>[traveler.credit,detectionTrackLabel(traveler.handle)]));
  const pending=state?.read??pendingUnfinished(state);
  const details=[];
  if(credits.length){
    details.push("割当済み "+assigned.size+" 件","未割当 "+(credits.length-assigned.size)+" 件");
    if(state.surplusAt!==null){
      const remaining=(Math.ceil(Math.max(0,state.surplusAt-now)/100)/10).toFixed(1);
      details.push("自動消去まで "+remaining+" 秒");
    }else if(state.surplus)details.push("自動消去の計時待ち");
  }
  if(pending)details.push("IC読取結果待ち");
  if(lane.ticketHandler?.phase==="reading")details.push("磁気券読取結果待ち");
  const summary=byId("fare-credit-detail");
  const text=details.join(" ／ ");
  if(summary.textContent!==text)summary.textContent=text;
  summary.hidden=!text;

  const rows=credits.map(credit=>{
    const side=credit.side??state.side;
    const direction=side==="tx"?"入場":side==="rx"?"出場":"方向未確定";
    const kind=credit.kind==="child"?"小児":"大人";
    const medium=credit.cardId && credit.display==="定期券"?"IC定期券":credit.display;
    const source=Object.hasOwn(cards,credit.cardId)?medium+" "+credit.cardId:
      credit.ticketCount>1?medium+" "+credit.ticketCount+"枚":medium;
    const status=assigned.has(credit)?"割当先 "+assigned.get(credit):state.surplus?"余り・未割当":"通過待ち";
    return credit.kind?[direction,kind,source,status].join("・"):[direction,"券情報なし",status].join("・");
  });
  const key=JSON.stringify(rows);
  if(key===lastCreditRows)return;
  lastCreditRows=key;
  const list=byId("fare-credit-list");
  list.hidden=!rows.length;
  list.replaceChildren(...rows.map(row=>{
    const item=document.createElement("li");
    item.textContent=row;
    return item;
  }));
}
function updateGateDisplay(){
  if(stationLaneContext && activeLane()!==selectedLane()){refreshGateMonitor();return;}
  const errors=[];
  if(fare.errorSide)errors.push(fareErrors[fare.errorKind]+"（"+endLabel(fare.errorSide)+"）");
  const retained=activeLane().unpaidAlarm;
  if(retained?.silentUntil!=null && retained.fareError && !fare.errorKind)
    errors.push(fareErrors[retained.fareError]+"（"+endLabel(retained.side)+"）");
  if(hasMagneticWarning(activeLane()))errors.push(magneticWarning);
  if(!reverseSurplusAlarm() && !sensorAlarmHidden()){
    if(passenger?.directionError)errors.push("進入方向違い（"+endLabel(passenger.directionError)+"）");
    else if(passenger?.noTicket)errors.push("無札検知（"+endLabel(passenger.blockSide)+"）");
  }
  if(rainbow)errors.push("不正検知（虹・"+endLabel(rainbow.side)+"）");
  const status=byId("gate-error");
  const processing=fare.read??pendingUnfinished(fare);
  const message=!activeLane().valid?laneLayoutIssue(activeLane()):activeLane().reset?
    ["リセット中",...errors].join(" ／ "):errors.length?errors.join(" ／ "):
    processing?"IC処理中（"+endLabel(processing.side)+"）":
    ticketTransportBusy(activeLane())?"磁気券処理中":
    !isOperating()?"点検中":laneMode==="stop"?"通路中止":"エラーなし";
  if(status.textContent!==message){
    status.textContent=message;
    status.setAttribute("data-error",String(errors.length>0||!activeLane().valid));
    logEvent("改札表示",message,{credits:fare.credits.length,surplus:fare.surplus});
  }
  refreshGateMonitor();
}
function updateLaneHelp(){
  const machine=byId("lane-machine").value;
  const labels=layoutDirectionLabels;
  byId("lane-help").textContent=!activeLane().valid?laneLayoutIssue(activeLane()):isOperating()
    ? (pendingLaneMode!==null
        ? "現在は"+labels[laneMode]+"。通過・読取が終わると"+labels[pendingLaneMode]+"に切り替わります。"
        : layoutMachineNames[machine])
    : "";
  refreshGateMonitor();
}
function resetGateLane(lane,source){
  if(!isOperating()||!lane?.valid||lane.reset)return;
  prepareChime();
  const now=performance.now();
  if(source==="筐体ボタン")noteStationResetButtonUse(lane,stationPlayer,now);
  beginLaneReset(lane,now,source);
}
function beginLaneReset(lane,now,source){
  const station=stationTraffic.get(lane.id);
  if(station && !stationLaneContext){withStationLane(station,()=>beginLaneReset(lane,now,source));return;}
  if(lane.reset)return;
  gateDiagnosticDisplays.delete(lane);
  const state=lane.fare??=newFareState();
  const live=lane===activeLane();
  const stableTime=state.timedUnfinished?.startsAt??now;
  const redRoofSide=live&&passenger?.noTicket?passenger.blockSide:state.errorSide;
  const lamps={};
  for(const side of laneSides){
    const window=Object.fromEntries(["low","center","high"].map(zone=>{
      const part="window-led-"+zone;
      const color=operatingWindowIndicator(lane,side,part,stableTime);
      return [part,color==="blue"?"off":color];
    }));
    lamps[side]={...window,
      ic:(live?operationIndicator(side,"ic",stableTime)==="red":state.errorSide===side && !hasMagneticFareError(state))?"red":"off",
      "top-red":side===redRoofSide,
      "display-warning":displayLampColor(lane,side,stableTime),
    };
    if(lamps[side]["display-warning"]==="blue")lamps[side]["display-warning"]="off";
  }
  const flaps=Object.fromEntries(["tx-end","rx-end"].map(pair=>[pair,live
    ? {value:flapPositions[pair].value,flex:{...flapPositions[pair].flex}}
    : {value:lane.flapMotion?.[pair].value??Number(restingFlapClosed(lane,pair)),flex:{...lane.flapMotion?.[pair].flex}}]));
  lane.ticketShutters??=magneticShutterMask(lane);
  stopGateSystemAudio(lane);
  stopGateReaderAudio(lane);
  lane.reset={startedAt:now,endsAt:now+laneResetDurationMs,lamps,flaps,source};
  if(station)station.lastSample=null;
  lane.unpaidAlarm=null;
  const creditsCleared=state.credits.length;
  // Simulator assumption: the gate's own reset discards unresolved approvals.
  // Guest card history and the normal magnetic-ticket ejection are independent.
  discardResetCredits(state);
  if(station?.manualState.fare)discardResetCredits(station.manualState.fare);
  state.read=null;
  if(pendingUnfinished(state))state.timedUnfinished=null;
  ejectMagneticOnReset(lane,now);
  syncMagneticShutters([lane]);
  if(recordings["reset-announcement"])playSystemAnnouncement("reset-announcement",()=>!!lane.reset,null,lane);
  if(live){
    if(passenger?.magneticReach)passenger.magneticReach=null;
    if(passenger)passenger.flapContact=null;
    rainbow=null;
    applyStandby();
    syncControlAvailability();
    updateCreditDisplay();
    updateSimulation();
  }
  logEvent(source,"リセット開始",{lane:laneNumber(lane),creditsCleared});
  refreshGateMonitor();
  schedule();
}
function resetAisleOccupied(lane){
  // Tracking is suspended during reset, but raw beams continue to update.
  const station=stationTraffic.get(lane.id);
  const live=lane===activeLane();
  const blocked=live?blockedThrough:station?.blocked;
  if(blocked?.size)return true;
  const inside=p=>p && insideGateHousing(p,lane);
  if(station?.actors.some(inside))return true;
  if(station?stationPlayer?.station!==station:!live)return false;
  return inside(station?stationPlayer:passenger) || followingPassengers.some(inside);
}
function finishLaneResets(now,lanes=layoutLanes){
  for(const lane of lanes){
    if(!lane.reset)continue;
    if(now<lane.reset.endsAt || model.extras.station_shinkansen && resetAisleOccupied(lane)){
      schedule();
      continue;
    }
    const {source}=lane.reset;
    lane.reset=null;
    clearFareError(lane.fare);
    lane.fare.closeAt=null;
    syncMagneticShutters([lane]);
    if(lane===activeLane()){
      passage=newPassage();
      if(passenger){
        passenger.blockSide=null;
        passenger.noTicket=false;
        passenger.directionError=null;
        passenger.verdict=null;
      }
      applyStandby();
      syncControlAvailability();
      updateCreditDisplay();
      updateSimulation(false,now);
    }
    logEvent(source,"リセット完了",{lane:laneNumber(lane)});
    refreshGateMonitor();
  }
}
function applyLaneMode(mode){
  pendingLaneMode=null;
  activeLane().pendingMode=null;
  laneMode=mode;
  if(activeLane().valid){
    activeLane().mode=mode;
    updateLayoutLane(activeLane());
  }
  updateLayoutLabels();
  updateLaneHelp();
  applyStandby();
  syncControlAvailability();
  updateCreditDisplay();
  logEvent("通路設定","設定を適用",{mode:byId("operation-mode").value,machine:byId("lane-machine").value,lane:laneMode});
  schedule();
}
function requestLaneMode(mode,focusCanvas=true){
  if(!activeLane().valid)return;
  if(stationTraffic.size){requestStationLaneMode(activeLane(),mode);return;}
  if(mode!==laneMode && (passenger && passage.side || fare.read)){
    pendingLaneMode=mode;
    updateLaneHelp();
    logEvent("通路設定","切替を予約",{lane:laneMode,nextLane:mode});
  }else applyLaneMode(mode);
  if(focusCanvas)canvas.focus({preventScroll:true});
}
function laneOptions(machine){
  const directions=machine==="dual"?[["entry","<入>"],["both","<兼>"],["exit","<出>"]]
    : [[machine,machine==="entry"?"入":"出"]];
  return [...directions,["stop","中止"]];
}
function buildLaneOptions(){
  const machine=byId("lane-machine").value;
  const select=byId("lane-status");
  select.replaceChildren();
  for(const [value] of laneOptions(machine)){
    const option=document.createElement("option");
    option.value=value;
    option.textContent=layoutDirectionLabels[value];
    select.append(option);
  }
  select.value=machine==="dual"?"both":machine;
  return select.value;
}
function setupLane(){
  const initialMode=laneMode;
  byId("operation-mode").addEventListener("change",()=>{
    stopPassenger("作動・点検モード変更");
    applyLaneMode(byId("lane-status").value);
  });
  byId("lane-machine").addEventListener("change",()=>{
    const select=byId("lane-machine");
    if(!canChangeLaneMachine(activeLane(),select.value)){
      select.value=activeLane().machine;
      byId("lane-message").textContent="この筐体構成では選んだ通行方向に設定できません。";
      return;
    }
    activeLane().machine=select.value;
    byId("lane-message").textContent="";
    requestLaneMode(buildLaneOptions());
  });
  byId("lane-status").addEventListener("change",()=>{
    prepareChime();
    requestLaneMode(byId("lane-status").value);
  });
  byId("height-rule").addEventListener("change",()=>{
    logEvent("設定","身長判定を変更",{rule:byId("height-rule").value});
    if(passenger && !passage.decided){passage.paid=false;updateSimulation();}
  });
  byId("card-id").addEventListener("change",()=>{
    byId("card-settings-status").textContent="";
    const p=stationPlayer??passenger;
    if(p?.magneticInventory)p.selectedCards=new Set([byId("card-id").value]);
    updateCardDisplay();
    syncControlAvailability();
  });
  byId("card-balance-mode").addEventListener("change",()=>{
    if(fare.read)return;
    const card=cards[byId("card-id").value];
    const mode=byId("card-balance-mode").value;
    if(!balanceModes.includes(mode))return;
    card.balanceMode=mode;
    byId("card-settings-status").textContent="";
    saveCards();
    updateCardDisplay();
  });
  byId("charge-card").addEventListener("click",()=>editCardBalance(true));
  if(shinkansenOperator){
    byId("shinkansen-card-settings").hidden=false;
    byId("shinkansen-card-product").replaceChildren(...Object.entries(shinkansenProducts).map(([key,label])=>{
      const option=document.createElement("option");
      option.value=key;option.textContent=label;
      return option;
    }));
    for(const id of ["shinkansen-card-product","card-conventional-entry"])byId(id).addEventListener("change",()=>{
      if(fare.read){updateCardDisplay();return;}
      const card=cards[byId("card-id").value];
      card.shinkansenProduct=byId("shinkansen-card-product").value;
      card.conventionalInside=byId("card-conventional-entry").checked;
      saveCards();
      updateCardDisplay();
    });
  }
  byId("set-card-balance").addEventListener("click",()=>editCardBalance(false));
  byId("reset-cards").addEventListener("click",()=>{
    cards=initialCards();
    byId("card-settings-status").textContent="";
    saveCards();
    updateCardDisplay();
    stopPassenger("試験カード初期化");
  });
  updateCardDisplay();
  stopPassenger();
  applyLaneMode(initialMode);
}

function passengerMessage(text){
  if(stationLaneContext && (!stationPlayer || passenger!==stationPlayer))return;
  const status=byId("passenger-status");
  if(status.textContent!==text)status.textContent=text;
}
function createManualTraveler(side,previous=null){
  const direction=side==="tx"?1:-1;
  const reader=[...indicators.find(indicator=>indicator.side===side && indicator.object.tag==="ic").center];
  reader[2]+=facePose(activeLane().faceData[side])[3]-activeLane().offset;
  const traveler={
    side,reader,x:.66*direction,z:0,completed:false,
    manual:true,speed:1.05*stationMeters,
    facing:direction*Math.PI/2,travelHeading:null,moving:false,
    posture:byId("passenger-posture").value,clothing:byId("passenger-clothing").value,
    height:passengerHeight(),verdict:null,walk:0,cardHeld:false,cardAt:null,cardUpAt:null,
    blockSide:activeLane().unpaidAlarm?.side??null,noTicket:!!activeLane().unpaidAlarm,
    directionError:null,pushedFlap:null,flapContact:null,
    magneticOwner:previous?.magneticOwner??Symbol(),
    magneticInventory:previous?.magneticInventory??issueMagneticSheets(side),
    selectedCards:new Set(previous?.selectedCards??[byId("card-id").value]),
  };
  selectMagneticBatch(traveler);
  return traveler;
}
function startPassenger({keepCredits=false,keepTicket=false}={}){
  if(stationTraffic.size){
    if(stationPlayer)placeStationPlayer(keepTicket);
    return;
  }
  if(!isOperating() || !activeLane().valid)return;
  if(focusedCabinetId)frameLayout();
  const before=fare.credits.length;
  if(!keepCredits)fare=newFareState();
  if(!keepCredits || !activeLane().unpaidAlarm?.breached)activeLane().unpaidAlarm=null;
  activeLane().fare=fare;
  passage=newPassage();
  const side=byId("passenger-entry").value;
  followingPassengers.length=0;
  cancelManualFenceMotion(passenger);
  passenger=createManualTraveler(side,keepTicket?passenger:null);
  logEvent("旅客",keepCredits?"次の旅客":"旅客を配置",{side,height:passenger.height,
    card:byId("card-id").value,creditsBefore:before,creditsAfter:fare.credits.length});
  lastMotionTime=null;
  heldKeys.clear();
  applyStandby(!keepCredits);
  syncControlAvailability();
  updateCreditDisplay();
  resetFollowView();
  Object.assign(firstView,{azimuth:passenger.facing,elevation:0});
  passengerMessage(allows(side)?(mobileLayout?"読取部まで近づいてください。":"読取部まで近づいてください。ICはE長押し、きっぷはFで投入できます。"):laneMode==="stop"?"通路は中止中です。":"この側からは進入できません。");
  updateSimulation();
  canvas.focus({preventScroll:true});
}
function stopPassenger(reason="旅客操作を終了"){
  if(stationTraffic.size){removeStationPlayer();return;}
  if(passenger || fare.credits.length || fare.errorSide){
    logEvent("シミュレーション",reason,{creditsBefore:fare.credits.length,creditsAfter:0,error:fare.errorKind});
  }
  cancelManualFenceMotion(passenger);
  passenger=null;
  followingPassengers.length=0;
  activeLane().unpaidAlarm=null;
  fare=newFareState();
  activeLane().fare=fare;
  passage=newPassage();
  lastMotionTime=null;
  heldKeys.clear();
  applyStandby();
  syncControlAvailability();
  updateCreditDisplay();
  passengerMessage(isOperating()?"":"旅客を操作するには通常運転に戻してください。");
  updateSimulation();
}
function passengerHeight(){
  const value=numeric("passenger-height");
  return (Number.isFinite(value)?Math.round(value):148)/cabinetLengthCm;
}
function fareOwnerInLane(lane,owner){
  if(!owner)return false;
  const inside=p=>p?.magneticOwner===owner && insideGateHousing(p,lane);
  const runtime=stationTraffic.get(lane.id);
  if(runtime)return runtime.actors.some(inside) || (stationPlayer?.station===runtime && inside(stationPlayer));
  return lane===activeLane() && (inside(passenger) || followingPassengers.some(inside));
}
function advanceLaneFare(lane,state,now,occupied){
  // Bridge gaps in tracking only for the actual cardholder. A preceding
  // passenger in the same lane must not extend an outside error.
  const owner=state.errorOwner??state.magneticErrorTicket?.owner;
  const inside=!state.errorTravelerLeft && fareOwnerInLane(lane,owner);
  if(tracksIcError(state) && state.errorTrack===null){
    if(state.errorOwnerInside && !inside)state.errorMinimumUntil=now;
    state.errorOwnerInside=inside;
  }
  const events=advanceFare(state,now,occupied,lane.ticketHandler?.phase==="reading",inside);
  // Reader feedback is emitted once at confirmation. Only the speaker waits.
  if(events.includes("unfinished-started"))cardChime("unfinished",lane,state.errorSide);
  return events;
}
function handleFareClock(now){
  if(activeLane().reset)return;
  const before=fare.credits.length;
  const request=fare.read;
  const unfinished=fare.timedUnfinished;
  if(unfinished && unfinished.trackId==null)unfinished.trackId=readerTrackedTraveler(unfinished.side,unfinished.magneticOwner)?.id??null;
  const previousError=fare.errorKind;
  const events=advanceLaneFare(activeLane(),fare,now,fareOccupied());
  if(request && events.some(event=>["read","declined","sequence","balance"].includes(event))){
    for(const lane of layoutLanes){
      if(lane!==activeLane() && lane.fare?.repeatCard===request.cardId)clearCardRepeat(lane.fare);
    }
  }
  if(events.includes("expired")){
    logEvent("正券",`通路が空いて${fare.surplusDelayMs/1000}秒経過`,{creditsBefore:before,creditsAfter:0});
  }
  if(events.includes("unfinished-started")){
    if(unfinished.stationActor)stationFareFeedback(unfinished.stationActor,"error",now,"unfinished");
    rainbow=null;
    logEvent("IC","処理未了",{card:unfinished.cardId,side:unfinished.side,holdMs:unfinished.holdMs,
      outside:!fareOccupied(),creditsBefore:before,creditsAfter:fare.credits.length});
    if(stationLaneContext)noteStationGateFareError(unfinished.stationActor??(unfinished.stationPlayer?stationPlayer:null),
      activeLane(),unfinished.side,now,"unfinished");
    if(!passenger?.noTicket)passengerMessage("処理未了。もう一度カードをかざしてください。");
  }else if(events.includes("unfinished-cleared") || events.includes("error-cleared")){
    logEvent(previousError?.startsWith("magnetic-")?"磁気券":"IC","エラー自動解除",{error:previousError});
    if(passenger && !passenger.noTicket && !passenger.directionError)passengerMessage(previousError?.startsWith("magnetic-")?
      "きっぷのエラーを解除しました。":"もう一度ICカードをタッチできます。");
  }else if(events.includes("read")){
    if(request?.stationActor){
      const actor=request?.stationActor,card=actor?.stationCard;
      if(card){
        card.balance-=fare.lastDebit;
        card.inside=!!request.journey?.localTransferTo || fare.side==="tx";
        card.transferSide=request.journey?.localTransferTo??null;
        if(actor.transfer)card.conventionalInside=fare.side==="rx";
        stationFareFeedback(actor,"accepted",now);
        if(fare.repeatCredit){
          fare.repeatCredit.stationOwner=actor.number;
          if(request.journey?.product)applyShinkansenCredit(fare.repeatCredit,request.journey,card,actor,now);
          else if(fare.lastResponse!=="pass")fare.repeatCredit.balanceText=balanceLabel(card.balance,"normal");
        }
      }
    }else{
      commitCard(fare.lastCard,fare.side,fare.lastResponse,fare.lastDebit,request?.journey);
      if(fare.repeatCredit && request?.journey?.product)
        applyShinkansenCredit(fare.repeatCredit,request.journey,cards[fare.lastCard],stationPlayer??passenger,now);
      if(request?.stationPlayer && fare.repeatCredit){
        fare.repeatCredit.stationOwner=0;
        if(stationPlayer)stationPlayer.usedMedium="ICカード";
      }
    }
    const lane=activeLane(), alarm=request?.retryAlarm;
    if(stationLaneContext && fare.repeatCredit)
      approveStationGateTransit(request?.stationActor??(request?.stationPlayer?stationPlayer:null),lane,request.side,fare.repeatCredit);
    if(alarm && lane.unpaidAlarm===alarm && !alarm.breached && !alarm.track.done){
      assignFareCredit(alarm.track,fare.repeatCredit,request.side);
      alarm.track.violation=null;
      lane.unpaidAlarm=null;
    }
    cardChime(fare.lastResponse);
    if(announceChildAtHead(fare))childChime();
    logEvent("IC","処理完了",{card:fare.lastCard,side:fare.side,response:fare.lastResponse,
      debit:fare.lastDebit,creditsBefore:before,creditsAfter:fare.credits.length});
    passengerMessage("IC読取完了。そのままお進みください。");
  } else if(events.some(event=>Object.hasOwn(fareErrors,event))){
    if(request?.stationActor)stationFareFeedback(request.stationActor,"error",now,fare.errorKind);
    if(stationLaneContext)noteStationGateFareError(request?.stationActor??(request?.stationPlayer?stationPlayer:null),
      activeLane(),fare.errorSide,now,fare.errorKind);
    if(!activeLane().unpaidAlarm?.breached)activeLane().unpaidAlarm=null;
    rainbow=null;
    if(passenger){passenger.noTicket=false;passenger.directionError=null;}
    cardChime("declined",activeLane(),fare.errorSide);
    fare.errorSoundPending=true;
    logEvent("IC",fareErrors[fare.errorKind],{card:request?.cardId,cards:request?.cardIds,side:fare.errorSide,error:fare.errorKind,
      creditsBefore:before,creditsAfter:fare.credits.length,surplus:fare.surplus});
    passengerMessage(fareErrors[fare.errorKind]+"。カードの状態を確認してください。");
  } else if(events.includes("expired")){
    passengerMessage(`通路が空いて${fare.surplusDelayMs/1000}秒経過。残っていた正券クレジットを消去しました。`);
  }
  if(events.length){
    if(events.includes("read"))advanceUnpaidAlarm(now);
    applyStandby();
    syncMagneticShutters([activeLane()]);
    syncControlAvailability();
    updateCreditDisplay();
    schedule();
  }
  if(serviceFareErrorSound(activeLane())){
    applyStandby();
    updateGateDisplay();
  }
}
const fareErrorVoices={
  sequence:"staff-announcement",declined:"staff-announcement","magnetic-sequence":"staff-announcement",
  "magnetic-blank":"staff-announcement","magnetic-shortfall":"staff-announcement",
  "magnetic-invalid":"staff-announcement","magnetic-expired":"staff-announcement",
  balance:"balance-announcement","multiple-cards":"multiple-cards-announcement",
  "missing-shinkansen":"missing-shinkansen-announcement",
  "magnetic-unsupported":"ticket-unsupported-announcement",
  "magnetic-combine":"combine-announcement",
  "magnetic-batch":"staff-announcement",
  "magnetic-incomplete":"unpaid-announcement",
};
function serviceFareErrorSound(lane){
  const state=lane.fare;
  if(!state?.errorSoundPending || !state.errorSide || lane.reset || breakthroughOwnsSpeaker(lane))return false;
  if(fareErrorHeld(state))return false;
  if(state.errorKind==="unfinished"){
    state.errorSoundPending=false;
    if(!state.timedUnfinished?.active)return false;
    playUnfinishedResponse(lane,state);
    return true;
  }
  const kind=state.errorKind, startedAt=state.errorStartedAt;
  if(state.magneticErrorTicket?.deferredError && ["ticket-female","ticket-male"].includes(gateAudio(lane).system?.kind))
    stopGateSystemAudio(lane,true);
  const currentError=()=>fareSoundAllowed(lane,state) && state.errorKind===kind && state.errorStartedAt===startedAt;
  const side=state.errorSide;
  const voice=fareErrorVoices[kind];
  state.errorSoundPending=!passageErrorChime(()=>{
    if(voice && currentError()){
      const gap=tracksIcError(state) && state.errorTrack===null?0:500;
      queueGateAnnouncement(lane,{kind:voice,side,at:performance.now()+gap,canStart:currentError,continuation:true,repeatMs:gateRepeatGapMs});
    }
  },false,null,currentError,lane);
  if(state.errorSoundPending)schedule();
  return true;
}
