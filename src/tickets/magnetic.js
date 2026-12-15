const magneticFeedMs=160;
const magneticReturnMs=130;
const magneticEjectMs=480;
const magneticUnclaimedMs=2000;
const magneticBatchTimesMs=model.extras.magnetic_batch_ms??[700];
const maxMagneticBatch=magneticBatchTimesMs.length;
const maxPresentedSheets=Math.max(2,maxMagneticBatch);
const magneticFlipMs=100;
const magneticTypeLabels={single:"普通乗車券",pass:"磁気定期券",admission:"入場券",
  short:"乗り越しのきっぷ",settlement:"精算券","local-transfer":"連絡乗車券",
  combined:"新幹線の乗車券・特急券（一体型）",express:"新幹線特急券",
  "connecting-base":"乗継区間の乗車券","connecting-express":"乗継区間の特急券",
  invalid:"無効券",expired:"有効期間外のきっぷ",blank:"白紙券",unsupported:"他社きっぷ",receipt:"マルスの領収書",combine:"在来線のきっぷのみ",jam:"搬送詰まり用の券"};
const travelTicketTypes=new Set(["single","pass","admission","combined","express","connecting-base","connecting-express","combine","short","settlement","local-transfer"]);
const collectedTicketTypes=new Set(["single","admission","combined","express","connecting-base","connecting-express","short","settlement"]);
const magneticWarning=model.extras.station_shinkansen?"きっぷをお確かめください":"乗車券をお確かめください";
const outletTickets=lane=>Object.values(lane.ticketOutlets??{});
const resetTickets=lane=>lane.resetTickets??[];
const availableMagneticTickets=lane=>[
  ...outletTickets(lane).filter(ticket=>ticket.phase==="ready"),
  ...resetTickets(lane).filter(ticket=>ticket.phase==="floor"),
];
const ticketTransportBusy=lane=>!!lane.ticketHandler || outletTickets(lane).some(ticket=>!ticket.ex && ticket.phase==="retracting") ||
  resetTickets(lane).some(ticket=>ticket.phase==="ejecting");
const hasMagneticWarning=lane=>[lane.ticketHandler,...outletTickets(lane)].some(ticket=>
  ticket?.pickupInterlock || (ticket?.unclaimed && !ticket.ex && !ticket.silentReturn));
const magneticPickupInterlock=lane=>[lane.ticketHandler,...outletTickets(lane)].find(ticket=>ticket?.pickupInterlock);
const magneticPickupLocked=lane=>!!magneticPickupInterlock(lane);
const magneticWaitingForPickup=(lane,credit=null)=>lane.returnTicketGate && [lane.ticketHandler,...outletTickets(lane)].some(ticket=>
  ticket?.credit && (!credit || ticket.credit===credit) && !ticket.ex && ["waiting-outlet","returning","ready","retracting"].includes(ticket.phase));
const admissionShutterMode=(lane,side)=>side==="tx"?lane.admissionShutterEntry:lane.admissionShutterExit;
const admissionShutterHeld=(lane,side)=>!!admissionShutterMode(lane,side) &&
  !!lane.fare?.credits.some(credit=>credit.side===side && credit.ticketType==="admission" && !credit.admissionPassageEnded);
// The paper releases the motor first. The reader and shutter follow the
// actual opening of the exit leaves, even if the motor was interrupted.
function pickupReaderHeld(lane,side){
  if(!lane.returnTicketGate)return false;
  if(magneticWaitingForPickup(lane))return true;
  const pair=farPair(side);
  if(!hasPhysicalFlap(lane,pair) || !lane.fare?.credits.some(c=>c.side===side && c.returnedTicketCount))return false;
  const leaf=laneFlapMotion(lane)?.[pair];
  return !!(leaf && (leaf.value>0 || leaf.to>0));
}
const magneticReaderHeld=(lane,side)=>admissionShutterHeld(lane,side) || pickupReaderHeld(lane,side);
// A transfer out of the Shinkansen still needs a conventional-line fare.
// Prefer a separate onward coupon. Otherwise the through fare itself
// carries the entry record. A used express supplement cannot replace it.
function magneticReturnSheets(media,side,transfer){
  const sheets=media.sheets??[media];
  if(side==="tx")return sheets;
  const onward=transfer && shinkansenOperator;
  const separate=onward && sheets.some(sheet=>sheet.type==="connecting-base");
  return sheets.filter(sheet=>{
    if(!collectedTicketTypes.has(sheet.type) || sheet.continuesLocally)return true;
    if(!onward)return false;
    if(sheet.type==="admission" || sheet.type==="settlement")return true;
    if(sheet.type==="connecting-base" || sheet.type==="connecting-express")return true;
    return !separate && (sheet.type==="single" || sheet.type==="combined");
  });
}
const returnsMagneticTicket=(media,side,transfer=false)=>magneticReturnSheets(media,side,transfer).length>0;

function issueMagneticTicket(side){
  const type=byId("magnetic-kind").value;
  if(type==="none")return null;
  const count=Number(byId("magnetic-count")?.value)||1;
  const record=byId("magnetic-entry-record").value;
  const localTransfer=type==="local-transfer";
  const hasEntry=["entered","conventional","shinkansen"].includes(record) ||
    record==="auto" && (side==="rx" || localTransfer || shinkansenOperator && stationIsTransfer() && type==="admission");
  const network=record==="conventional" || record==="shinkansen"?record:
    shinkansenOperator && stationIsTransfer() && type==="admission" && side==="tx"?"conventional":"shinkansen";
  const entry=hasEntry && travelTicketTypes.has(type)?{lane:null,at:null,
    ...(localTransfer?{transferSide:side}:shinkansenOperator?{network}:{})}:null;
  const shortfall=type==="short"?clamp(Math.floor(Number(byId("magnetic-shortfall").value)||300),10,20000):null;
  return {type,count,kind:byId("passenger-fare").value,entry,exit:null,...(shortfall?{shortfall}:{})};
}

let magneticSerial=0;
function numberMagneticSheet(sheet){
  sheet.serial??=++magneticSerial;
  return sheet;
}

function issueMagneticSheets(side){
  const media=issueMagneticTicket(side);
  return media?Array.from({length:media.count},()=>numberMagneticSheet({...media,count:1,selected:true})):[];
}

function selectMagneticBatch(traveler){
  const sheets=traveler.magneticInventory.filter(sheet=>sheet.selected);
  const principal=sheets.find(sheet=>["admission","pass","combined","single"].includes(sheet.type))??sheets[0];
  traveler.magneticTicket=principal?{...principal,count:sheets.length,sheets}:null;
}

function addMagneticSheets(){
  if(stationPlayer && !stationLaneContext)return withStationPlayer(addMagneticSheets);
  const p=stationPlayer??passenger;
  if(!p?.magneticInventory || p.magneticReach || p.cardHeld || !isOperating())return;
  const sheets=issueMagneticSheets(p.x>=0?"tx":"rx");
  if(!sheets.length)return;
  if(p.magneticTicket || sheets.length>maxPresentedSheets)for(const sheet of sheets)sheet.selected=false;
  p.magneticInventory=[...p.magneticInventory,...sheets];
  selectMagneticBatch(p);
  syncControlAvailability();
}

let displayedInventory;
function showTravelerMedia(){
  const p=stationPlayer??passenger, inventory=p?.magneticInventory;
  byId("traveler-media").hidden=!inventory;
  if(!inventory)return;
  const zone=byId("traveler-station-zone");
  zone.hidden=!p.stationZone;
  if(p.stationZone && zone.textContent!==p.stationZone)zone.textContent=p.stationZone;
  const list=byId("traveler-media-tickets");
  if(displayedInventory!==inventory){
    displayedInventory=inventory;
    list.replaceChildren();
    if(!inventory.length)list.append(layoutElement("span","traveler-media-empty","所持なし"));
    for(const sheet of inventory){
      const label=document.createElement("label");
      label.className="media-ticket";
      const check=document.createElement("input");
      check.type="checkbox";
      check.checked=sheet.selected;
      check.addEventListener("change",()=>{
        if(check.checked && inventory.filter(item=>item.selected).length>=maxPresentedSheets){
          check.checked=false;
          byId("traveler-media-count").textContent="一度に試せるのは"+maxPresentedSheets+"枚までです。";
          return;
        }
        sheet.selected=check.checked;
        selectMagneticBatch(p);
        syncControlAvailability();
      });
      const text=document.createElement("strong"), record=document.createElement("small");
      const number=String(numberMagneticSheet(sheet).serial).padStart(2,"0");
      const fare=travelTicketTypes.has(sheet.type)?(sheet.kind==="child"?"小児":"大人"):"";
      const serial=layoutElement("span","media-ticket-number","#"+number);
      text.textContent=magneticTypeLabels[sheet.type];
      record.textContent=sheet.type==="settlement"?"精算済み "+sfNumber.format(sheet.settlement.amount)+"円":
        (fare?fare+" · ":"")+(sheet.entry?.transferSide?stationSideLabel(sheet.entry.transferSide,true)+"の記録":
          sheet.entry?.network==="conventional"?"在来線の入場記録":sheet.entry?.network==="shinkansen"?"新幹線の入場記録":
          sheet.entry?"入場記録あり":"入場記録なし");
      record.setAttribute("data-entry",String(!!sheet.entry));
      label.append(check,serial,text,record);
      list.append(label);
    }
  }
  const selected=p.magneticTicket?.count??0;
  const status=byId("traveler-media-count");
  const selection=selected?"投入 "+selected+"枚":"未選択";
  if(status.textContent!==selection)status.textContent=selection;
  const cardStatus=byId("traveler-media-card");
  const cardSelection=p.selectedCards.size?"タッチ "+p.selectedCards.size+"枚":"未選択";
  if(cardStatus.textContent!==cardSelection)cardStatus.textContent=cardSelection;
  for(const [id,card] of Object.entries(cards)){
    const button=byId("carry-card-"+id);
    button.setAttribute("aria-pressed",String(p.selectedCards.has(id)));
    const label=balanceLabel(card.balance,card.balanceMode);
    const balance=byId("carry-balance-"+id);
    const shortBalance=card.balanceMode==="infinite"?"∞":card.balanceMode==="free"?"SF不要":label;
    if(balance.textContent!==shortBalance)balance.textContent=shortBalance;
    const product=shinkansenOperator?shinkansenProducts[card.shinkansenEntryProduct??card.shinkansenProduct??"none"]:"";
    const origin=!shinkansenOperator && stationIsTransfer()?(card.transferSide??(card.inside?"rx":null)):null;
    const description="カード "+id+"　"+label+(product?"　"+product:"")+(origin?"　"+stationSideLabel(origin)+"で入場済み":"");
    if(button.getAttribute("aria-label")!==description)button.setAttribute("aria-label",description);
    if(button.title!==description)button.title=description;
  }
}

function showMagneticWallet(){
  showTravelerMedia();
  const ticket=passenger?.magneticTicket;
  byId("magnetic-wallet").hidden=!passenger;
  const held=passenger?.magneticInventory??(ticket?[ticket]:[]);
  const counts=new Map();
  for(const sheet of held){
    const name=magneticTypeLabels[sheet.type]+(travelTicketTypes.has(sheet.type)?(sheet.kind==="child"?"（小児）":"（大人）"):"");
    counts.set(name,(counts.get(name)??0)+sheet.count);
  }
  byId("magnetic-possession").textContent=[...counts].map(([name,count])=>name+(count>1?" "+count+"枚":"")).join(" ／ ")||"なし";
  const describe=record=>record.network?(record.network==="conventional"?"在来線":"新幹線"):
    record.transferSide?stationSideLabel(record.transferSide,true):record.lane===null?"発行時に設定した記録":
    record.lane+"号機 "+new Date(record.at).toLocaleTimeString("ja-JP",{timeZone:"Asia/Tokyo",hour12:false});
  byId("magnetic-record").textContent=ticket?"磁気記録　"+(ticket.entry?
    "入場済み（"+describe(ticket.entry)+"）":ticket.exit?"出場記録（"+describe(ticket.exit)+"）":"入場記録なし"):"";
}

function regenerateMagnetic(){
  if(stationPlayer && !stationLaneContext)return withStationPlayer(regenerateMagnetic);
  if(!passenger || passenger.cardHeld || passenger.magneticReach || !isOperating() || activeLane().reset)return;
  passenger.magneticInventory=issueMagneticSheets(passenger.x>=0?"tx":"rx");
  selectMagneticBatch(passenger);
  syncControlAvailability();
  canvas.focus({preventScroll:true});
}

function ticketShutterClosed(lane,side){
  if(!hasLaneMagneticReader(lane,side))return false;
  if(lane===activeLane() && !isOperating())return inspectValue(side,"shutter")==="closed";
  if(!lane.valid || !gateHumanDetectionEnabled(lane) || lane.reset || lane.unpaidAlarm || magneticPickupLocked(lane) || ticketTransportBusy(lane))return true;
  const state=lane.fare;
  if(magneticReaderHeld(lane,side))return true;
  // Reserve the whole lane as soon as its reader starts a transaction.
  if(state?.read || pendingUnfinished(state))return true;
  if(state?.errorSide===side)return true;
  if(state?.failedUnfinishedRetry===side)return true;
  return (lane.mode!=="both" && lane.mode!==(side==="tx"?"entry":"exit")) ||
    (oppositeIcError(state,side) && (state.errorKind!=="unfinished" || gateBlockedSide(lane)===state.errorSide)) ||
    !!(state?.credits.length && state.side!==side);
}

function magneticPoint(lane,side,slot){
  const [x,y,z]=model.extras.ticket_slots[side][slot].point;
  return [x+gateX(lane),y,z+facePose(lane.faceData[side])[3]];
}

function ticketWithinReach(point){
  const p=passenger, lane=activeLane();
  return Math.abs(p.z)<=lane.width/2+.025 &&
    Math.hypot(p.x+gateX(lane)-point[0],p.z+lane.offset-point[2])<=fareMediaReach;
}

function reachForMagnetic(point,now,action){
  const p=passenger;
  p.reader=[point[0]-gateX(activeLane()),point[1],point[2]-activeLane().offset];
  p.magneticReach=action;
  p.cardAt=beginMediaReach(p,p.reader,now);
  p.cardUpAt=p.cardAt+110;
  p.magneticPaper=false;
  if(!stationLaneContext || p===stationPlayer){
    p.travelHeading=null;
    p.facing=Math.atan2(p.x-p.reader[0],p.z-p.reader[2]);
  }
}

function insertMagnetic(now=performance.now()){
  if(stationPlayer && !stationLaneContext)return withStationPlayer(()=>insertMagnetic(now));
  const lane=activeLane(), p=passenger;
  if(!p || !isOperating() || !lane.valid || lane.reset || p.cardHeld || p.magneticReach)return;
  const side=p.x>=0?"tx":"rx";
  if(!hasLaneMagneticReader(lane,side)){
    passengerMessage(hasLaneReader(lane,side)?"この側はIC専用です。きっぷ対応の通路をご利用ください。":"この側には磁気券投入口がありません。");
    return;
  }
  if(!p.magneticTicket){
    passengerMessage(p.magneticInventory?.length?"投入するきっぷを選択してください。":"きっぷを持っていません。");
    return;
  }
  const point=magneticPoint(lane,side,"inlet");
  if(!ticketWithinReach(point)){
    passengerMessage("きっぷの投入口に近づいてください。");
    return;
  }
  if(fare.read || pendingUnfinished(fare) || oppositeIcError(fare,side) || ticketShutterClosed(lane,side)){
    passengerMessage("ただいま、きっぷを投入できません。");
    return;
  }
  prepareChime();
  clearFareError(fare);
  if(p.blockSide===side && !p.noTicket && !p.directionError)p.blockSide=null;
  const media=p.magneticTicket;
  const reverse=(!stationLaneContext || p===stationPlayer) && byId("magnetic-face").value==="back";
  // Timings include transport up to the outlet. Use the last 130 ms for
  // the visible return and budget a flip per sheet on reverse insertion.
  const count=media.sheets?.length??media.count??1;
  const totalMs=magneticBatchTimesMs[Math.min(count,maxMagneticBatch)-1]+(reverse?magneticFlipMs*count:0);
  if(media.sheets)p.magneticInventory=p.magneticInventory.filter(sheet=>!media.sheets.includes(sheet));
  p.magneticTicket=null;
  reachForMagnetic(point,now,"insert");
  if(stationLaneContext && p!==stationPlayer)
    stationBeginFareAttempt(p,now,returnsMagneticTicket(media,side,stationIsTransfer()),media.count);
  lane.ticketHandler={phase:"reading",side,slot:"inlet",startedAt:p.cardAt+85,readyAt:p.cardAt+totalMs-magneticReturnMs,transfer:stationIsTransfer(),
    media,owner:p.magneticOwner,trackId:readerTrackedTraveler(side,p.magneticOwner)?.id??null};
  lane.ticketHandler.classifyAt=Math.max(lane.ticketHandler.startedAt,lane.ticketHandler.readyAt-180);
  if(lane.returnTicketGate){
    lane.returnTicketFlapSide=side;
    applyStandby();
  }
  syncMagneticShutters([lane]);
  if(media.type!=="receipt" || model.extras.receipt_combination_error)passengerMessage("磁気券を処理しています。");
  logEvent("磁気券","投入",{lane:laneNumber(lane),side,type:media.type,entry:media.entry,
    count:media.count,face:reverse?"裏向き":"表向き",outletMs:totalMs});
  syncControlAvailability();
  updateCreditDisplay();
  schedule();
}

function takeMagnetic(now=performance.now()){
  if(stationPlayer && !stationLaneContext)return withStationPlayer(()=>takeMagnetic(now));
  const lane=activeLane();
  if(!passenger || !isOperating() || lane.reset || passenger.cardHeld || passenger.magneticReach)return;
  const available=availableMagneticTickets(lane);
  if(!available.length){
    passengerMessage("受け取れるきっぷはありません。");
    return;
  }
  if(passenger.magneticTicket && !passenger.magneticInventory){
    passengerMessage("すでにきっぷを持っています。");
    return;
  }
  const reachable=available.filter(item=>ticketWithinReach(magneticTicketPose(lane,item,now).point));
  const owned=reachable.find(item=>item.owner===passenger.magneticOwner);
  const ticket=owned??(!stationLaneContext || passenger.manual?reachable[0]:null);
  if(!ticket){
    passengerMessage(available.some(item=>item.phase==="ready")?"きっぷの取出口に近づいてください。":
      "排出されたきっぷに近づいてください。");
    return;
  }
  if(ticket.unclaimedUntil!=null && now+85>ticket.unclaimedUntil)return;
  const {point}=magneticTicketPose(lane,ticket,now);
  prepareChime();
  reachForMagnetic(point,now,"take");
  lane.ticketPickup={ticket,traveler:passenger,at:passenger.cardAt+85};
  syncControlAvailability();
  schedule();
}

function removeReadyMagneticFromOutlet(lane,ticket){
  if(ticket.phase!=="ready" || lane.ticketOutlets?.[ticket.side]!==ticket)return false;
  delete lane.ticketOutlets[ticket.side];
  if(ticket.credit)ticket.credit.awaitingPickup=false;
  dismissUnclaimedTicketDisplay(lane,ticket);
  ticket.phase="taken";
  const audio=lane.audio;
  if(audio?.detection===ticket){
    audio.detection=null;
    if(audio.system?.detection===ticket){
      const source=audio.system.source;
      audio.system=null;
      if(source){source.onended=null;source.stop();}
    }
  }
  return true;
}

function dismissUnclaimedTicketDisplay(lane,ticket){
  if(!model.extras.station_shinkansen || !ticket.unclaimed || !ticket.credit)return;
  const {fare}=lane, credit=ticket.credit;
  credit.displayDismissed=true;
  if(fare.lastPassedCredit===credit)fare.lastPassedCredit=null;
}

function finishMagneticTake(lane,ticket,now=stationTime??performance.now()){
  const {traveler}=lane.ticketPickup;
  lane.ticketPickup=null;
  if(lane!==activeLane() || (!stationLaneContext && traveler!==passenger) || !["ready","floor"].includes(ticket.phase))return;
  traveler.magneticPaper=true;
  if(ticket.media?.type==="admission" && !ticket.errorKind && ticket.owner===traveler.magneticOwner)
    traveler.admissionPickup={lane,at:stationTime??performance.now()};
  if(ticket.ex){
    traveler.exSlip=ticket.ex;
    if(ticket.owner===traveler.magneticOwner)traveler.exSlipPending=false;
    stationTotals.slips++;
  }else if(traveler.magneticInventory){
    const recovered=ticket.media.sheets??[ticket.media];
    const select=!traveler.magneticTicket;
    for(const sheet of recovered)sheet.selected=select;
    traveler.magneticInventory=[...traveler.magneticInventory,...recovered];
    selectMagneticBatch(traveler);
  }else traveler.magneticTicket=ticket.media;
  if(!removeReadyMagneticFromOutlet(lane,ticket))lane.resetTickets=resetTickets(lane).filter(item=>item!==ticket);
  ticket.phase="taken";
  passengerMessage(ticket.ex?"EXご利用票を受け取りました。":"きっぷを受け取りました。");
  if(ticket.ex)logEvent("EX","EXご利用票を受け取り",{traveler:traveler.number,...ticket.ex});
  else logEvent("磁気券","受け取り",{lane:laneNumber(lane),side:ticket.side,slot:ticket.slot,
    otherTraveler:ticket.owner!==traveler.magneticOwner});
  if(ticket===lane.fare.magneticErrorTicket)handleFareClock(now);
  syncMagneticShutters([lane]);
  applyStandby();
  syncControlAvailability();
  updateCreditDisplay();
  schedule();
}

function magneticBatchError(media,side,transfer=stationIsTransfer()){
  const sheets=media.sheets??[media];
  const types=new Set(sheets.map(sheet=>sheet.type));
  const count=media.count??sheets.length;
  if(types.has("jam"))return "magnetic-jam";
  if(types.has("unsupported"))return "magnetic-unsupported";
  if(types.has("blank"))return "magnetic-blank";
  if(types.has("expired"))return "magnetic-expired";
  if(types.has("invalid"))return "magnetic-invalid";
  // The station's pre-packed valid batches only record an overall "single"
  // type. Player batches carry the actual sheets and can be checked individually.
  if(count>maxMagneticBatch || types.size!==sheets.length ||
     (count>1 && (types.has("admission") || types.has("pass") || types.has("short") || types.has("settlement"))))return "magnetic-batch";
  if(types.has("local-transfer")){
    if(shinkansenOperator || !transfer || count!==1 || sheets.length!==1)return "magnetic-batch";
    return sheets[0].entry?.transferSide===side?null:"magnetic-sequence";
  }
  if(transfer && !shinkansenOperator && (types.has("single") || types.has("admission")))return "magnetic-unsupported";
  if(shinkansenOperator && types.has("admission")){
    const entry=sheets[0].entry;
    if(transfer && entry?.network!==(side==="tx"?"conventional":"shinkansen"))return "magnetic-sequence";
    if(!transfer && side==="rx" && entry?.network==="conventional")return "magnetic-sequence";
  }
  if(types.has("settlement") && (side!=="rx" || !sheets[0].settlement || !sheets[0].entry))return "magnetic-sequence";
  const paid=sheets.filter(sheet=>sheet.type!=="receipt");
  if(new Set(paid.map(sheet=>sheet.kind)).size>1)return "magnetic-batch";
  if(types.has("combined") && (types.has("single") || types.has("express")))return "magnetic-batch";
  const shinkansen=types.has("combined") || (types.has("single") && types.has("express"));
  if(!shinkansen && (types.has("express") || types.has("connecting-base") || types.has("connecting-express"))){
    return "magnetic-incomplete";
  }
  if(!shinkansen && (types.has("combine") || (model.extras.receipt_combination_error && types.has("receipt")))){
    return "magnetic-combine";
  }
  if(paid.some(sheet=>side==="tx"?!!sheet.entry && !(transfer && (sheet.type==="admission" ||
    shinkansenOperator && sheet.entry.network==="conventional")):
    !sheet.entry || shinkansenOperator && sheet.entry.network==="conventional")){
    return "magnetic-sequence";
  }
  if(types.has("short") && side==="rx")return "magnetic-shortfall";
  return null;
}

const outletOccupied=(lane,side)=>!!lane.ticketOutlets?.[side] || lane.exSlips?.some(slip=>slip.side===side);
function magneticReadResult(lane,ticket,now){
  const state=lane.fare??=newFareState();
  const live=lane===activeLane();
  const media=ticket.media;
  const transfer=ticket.transfer??stationIsTransfer();
  const onward=shinkansenOperator && transfer && ticket.side==="rx";
  const errorKind=ticket.verdict?ticket.verdict.error:magneticBatchError(media,ticket.side,transfer);
  const silentReturn=!errorKind && media.type==="receipt";
  if(silentReturn)ticket.silentReturn=true;
  const jam=errorKind==="magnetic-jam";
  const returned=magneticReturnSheets(media,ticket.side,transfer);
  const collect=!errorKind && !returned.length;
  const waiting=!collect && !jam && outletOccupied(lane,ticket.side);
  if(waiting){
    ticket.verdict??={error:errorKind};
    Object.assign(ticket,{phase:"waiting-outlet",slot:"return"});
    const prior=lane.ticketOutlets?.[ticket.side];
    if(prior?.silentReturn && prior.phase==="ready" && !prior.detectionFault && lane.ticketPickup?.ticket!==prior){
      prior.retractForSuccessor=true;
      retractMagneticTicket(lane,prior,now);
    }
    // The verdict is internal until the preceding paper leaves the slot.
    // No alarm, change of lamps, or rejection of the waiting NPC yet.
    if(errorKind)return;
  }
  const actor=stationLaneContext?.actors.find(item=>item.magneticOwner===ticket.owner);
  const traveler=actor??(stationLaneContext && stationPlayer?.magneticOwner===ticket.owner?stationPlayer:null);
  if(actor)stationFareFeedback(actor,errorKind?"error":silentReturn?"returned":"accepted",now,errorKind);
  if(errorKind){
    if(live){
      if(!lane.unpaidAlarm?.breached)lane.unpaidAlarm=null;
      rainbow=null;
      if(passenger){passenger.noTicket=false;passenger.directionError=null;}
    }
    const track=live?(ticket.trackId==null?readerTrackedTraveler(ticket.side,ticket.owner):
      liveSensorTravelers().find(t=>t.id===ticket.trackId)):null;
    startFareError(state,ticket.side,errorKind,now,track?.id??null,ticket.owner);
    state.errorTravelerLeft=live && ticket.trackId!=null && !track;
    // Passage on an older credit is not departure of this ticket's owner.
    // Keep the origin on the physical ticket even after that credit is spent.
    ticket.deferredError=fareErrorHeld(state);
    ticket.errorKind=state.errorKind;
    state.magneticErrorTicket=ticket;
    if(traveler)noteStationGateFareError(traveler,lane,ticket.side,now,ticket.errorKind);
    if(live)syncTravelerAlarm();
    if(jam){
      state.errorSoundPending=false;
      serviceJamAudio(lane,now);
    }else{
      state.errorSoundPending=true;
      serviceFareErrorSound(lane);
    }
  }else if(!silentReturn){
    const record={lane:laneNumber(lane),at:Date.now(),...(shinkansenOperator?{network:"shinkansen"}:{})};
    const localTransfer=media.type==="local-transfer";
    media.entry=localTransfer?{...record,transferSide:oppositeSide(ticket.side)}:
      onward && !collect?{...record,network:"conventional"}:ticket.side==="tx"?record:null;
    media.exit=media.entry?null:record;
    const credit=addFareCredit(state,media.kind,media.type==="single"?"きっぷ":magneticTypeLabels[media.type],ticket.readyAt??now,waiting);
    ticket.credit=credit;
    credit.magneticOwner=ticket.owner;
    credit.side=ticket.side;
    credit.ticketType=media.type;
    credit.transfer=transfer;
    credit.ticketCount=media.count??1;
    if(media.sheets){
      for(const sheet of media.sheets){
        if(sheet.type==="receipt")continue;
        sheet.entry=returned.includes(sheet)?media.entry:null;
        sheet.exit=sheet.entry?null:record;
      }
      media.sheets=returned;
      media.count=returned.length;
    }else if(onward && !collect)media.count=1;
    if(!collect)credit.returnedTicketCount=media.count??1;
    credit.awaitingPickup=!collect;
    if(actor)credit.stationOwner=actor.number;
    else if(stationPlayer && stationPlayer.magneticOwner===ticket.owner){
      credit.stationOwner=0;
      stationPlayer.usedMedium="磁気券";
    }
    if(traveler)approveStationGateTransit(traveler,lane,ticket.side,credit);
    state.side=ticket.side;
    if(live && model.extras.admission_return_sensor && media.type==="admission" && ticket.side==="tx"){
      const track=liveSensorTravelers().find(traveler=>traveler.id===ticket.trackId)??readerTrackedTraveler(ticket.side,ticket.owner);
      if(track && !track.credit && availableFareCredit(track,ticket.side)===credit)assignFareCredit(track,credit,ticket.side);
    }
    clearFareError(state);
    if(collect && announceChildAtHead(state))childChime(lane);
  }
  if(collect){
    lane.ticketHandler=null;
  }else if(jam)ticket.phase="jammed";
  else if(!waiting){
    // The motor runs between frames. Only a genuinely occupied outlet
    // should push the return deadline back to the time it becomes free.
    startMagneticReturn(ticket,Math.min(ticket.readyAt??now,now),lane);
  }
  const message=jam?"搬送詰まり":errorKind?fareErrors[errorKind]+"・返却":
    silentReturn?"マルスの領収書を返却":collect?magneticTypeLabels[media.type]+"を回収":
    ticket.phase==="waiting-outlet"?"取出口のきっぷが取られるのを待っています":"きっぷを取出口へ搬送";
  logEvent("磁気券",message,{lane:laneNumber(lane),side:ticket.side,error:errorKind,credits:state.credits.length});
  if(live && !silentReturn)passengerMessage(message+"。");
}

function startMagneticReturn(ticket,now,lane){
  if(ticket.credit && !ticket.ex){
    presentReturnedTicket(lane.fare,ticket.credit,now);
    if(announceChildAtHead(lane.fare))childChime(lane);
  }
  Object.assign(ticket,{phase:"returning",slot:ticket.errorKind==="magnetic-shortfall"?"inlet":"return",
    startedAt:now,readyAt:now+magneticReturnMs});
  ticket.outletLampAt??=now;
}

const magneticOutletLampCount=model.extras.outlet_lamp_count??0;
function magneticOutletLamps(lane,side,now){
  const current=lane.ticketOutlets?.[side];
  const handler=lane.ticketHandler?.side===side?lane.ticketHandler:null;
  const ticket=current??handler;
  if(!magneticOutletLampCount || !ticket || ticket.outletLampAt==null || !["reading","returning","ready"].includes(ticket.phase) ||
    ticket.ex || ticket.slot==="inlet" && ticket.phase!=="reading")return {count:0};
  const age=now-ticket.outletLampAt,last=(magneticOutletLampCount-1)*100;
  const count=age<0?0:age<last+150?Math.min(magneticOutletLampCount,1+Math.floor(age/100)):
    age<last+500?0:(age-last-500)%600<250?magneticOutletLampCount:0;
  return {count,color:(ticket.verdict?.error??ticket.errorKind)?"red":lane.outletLamp};
}

function issueStationExSlip(lane,traveler,now,side=traveler.side,credit=null){
  const number=traveler.number??0;
  const ex={train:"のぞみ "+(100+number%50)+"号",car:5+number%10,
    seat:(1+number%18)+["A","B","C","D","E"][number%5]};
  if(credit)credit.receiptIssued=true;
  (lane.exSlips??=[]).push({ex,issueAt:now+370,side,owner:traveler.magneticOwner,credit});
  traveler.exSlipPending=true;
}

function flagUnclaimedExSlip(lane,traveler,now){
  if(!traveler.exSlipPending)return;
  const ticket=[...(lane.exSlips??[]),...outletTickets(lane)].find(item=>item.ex && item.owner===traveler.magneticOwner);
  if(!ticket || ticket.detectionFault)return;
  traveler.exSlipPending=false;
  ticket.unclaimed=true;
  if(ticket.phase==="ready")startUnclaimedTicketWindow(lane,ticket,now);
  stationTotals.forgottenSlips++;
  logEvent("EX","EXご利用票を取り忘れ",{lane:laneNumber(lane),side:ticket.side,traveler:traveler.number,...ticket.ex});
  schedule();
}

function startUnclaimedTicketWindow(lane,ticket,now){
  ticket.unclaimedUntil=now+magneticUnclaimedMs;
  if(ticket.errorKind || ticket.silentReturn)return;
  // The warning describes an already observed missed pickup. Automatic
  // retraction has its own timer and must not interrupt the audio sequence.
  queueGateAnnouncement(lane,{kind:"error",follow:"ticket-check-announcement",side:ticket.side,
    canStart:()=>!lane.reset && ticket.phase==="ready" && ticket.unclaimed,
    followCanStart:()=>!lane.reset && ticket.phase!=="taken" && ticket.phase!=="ejecting"});
}
function markMagneticTicketUnclaimed(lane,ticket,now){
  if(ticket.deferredError || ticket.detectionFault || ticket.unclaimed)return;
  ticket.unclaimed=true;
  if(ticket.phase==="ready")startUnclaimedTicketWindow(lane,ticket,now);
  if(!ticket.silentReturn)logEvent("磁気券",magneticWarning,{lane:laneNumber(lane),side:ticket.side});
  schedule();
}

function retractMagneticTicket(lane,ticket,now){
  Object.assign(ticket,{phase:"retracting",startedAt:now,readyAt:now+magneticReturnMs,unclaimedUntil:null});
  logEvent(ticket.ex?"EX":"磁気券",ticket.ex?"取り忘れたEXご利用票を回収":"取り忘れ券を引き込み",
    {lane:laneNumber(lane),side:ticket.side,forSuccessor:!!ticket.retractForSuccessor});
  schedule();
}

function flagUnclaimedMagnetic(lane,traveler,event,now){
  if(!event.completed)return false;
  return flagDepartedMagnetic(lane,traveler,event.side,now);
}

function flagDepartedMagnetic(lane,traveler,side,now){
  flagUnclaimedExSlip(lane,traveler,now);
  const ticket=[lane.ticketOutlets?.[side],lane.ticketHandler].find(item=>item && !item.ex && item.owner===traveler.magneticOwner &&
    item.side===side && (item.slot==="return" || item.phase==="reading"));
  if(!ticket || ticket.deferredError || ticket.detectionFault || ticket.unclaimed || ticket.phase==="retracting" ||
     lane.ticketPickup?.ticket===ticket || ticket.retractForSuccessor)return false;
  // An item still inside the transport cannot be collected or lock the
  // outlet. Remember the departure until this specific item reaches it.
  if(ticket.phase==="waiting-outlet" || ticket.phase==="reading"){
    ticket.departedBeforeReturn=true;
    return false;
  }
  // An outstanding credit can predate this return. Only a later transaction
  // can request the slot. A rejected batch has no successor until collected.
  if(!ticket.errorKind && !ticket.silentReturn && !ticket.pickupInterlock){
    const nextTicket=lane.ticketHandler;
    const state=lane.fare;
    const nextRead=state?.read;
    const hasSuccessor=(nextTicket && nextTicket!==ticket && nextTicket.side===side) ||
      (nextRead && nextRead.side===ticket.side && nextRead.magneticOwner!==ticket.owner) ||
      state?.credits.some(credit=>credit.serial>(ticket.credit?.serial??0) && credit.side===ticket.side && credit.magneticOwner!==ticket.owner);
    if(hasSuccessor){
      ticket.retractForSuccessor=true;
      if(ticket.phase==="ready")retractMagneticTicket(lane,ticket,now);
      return false;
    }
    ticket.pickupInterlock=true;
  }
  markMagneticTicketUnclaimed(lane,ticket,now);
  return !ticket.silentReturn;
}

const outletDetectionMs=30000;
function checkOutletDetection(lane,ticket,now){
  if(ticket.phase!=="ready" || ticket.unclaimed || ticket.retractForSuccessor ||
     lane.reset || lane.ticketPickup?.ticket===ticket || ticket.detectionFault)return false;
  schedule();
  if(!Number.isFinite(ticket.readyAt) || now<ticket.readyAt+outletDetectionMs)return false;
  const state=lane.fare;
  ticket.detectionFault=true;
  startFareError(state,ticket.side,"magnetic-detection",now);
  state.magneticErrorTicket=ticket;
  state.errorSoundPending=false;
  logEvent("磁気券","券検知異常",{lane:laneNumber(lane),side:ticket.side});
  return true;
}

function advanceMagneticHandlers(now,lanes=layoutLanes){
  for(const lane of lanes){
    serviceJamAudio(lane,now);
    let changed=false,read=false;
    const pickup=lane.ticketPickup;
    if(pickup){
      if(now>=pickup.at)finishMagneticTake(lane,pickup.ticket,now);
      else schedule();
    }
    for(const ticket of outletTickets(lane)){
      if(ticket.ex && ticket.phase==="returning" && now>=ticket.readyAt){
        ticket.phase="ready";
        if(ticket.unclaimed)startUnclaimedTicketWindow(lane,ticket,now);
        logEvent("EX","EXご利用票を発行",ticket.ex);
        changed=true;
      }
      if(checkOutletDetection(lane,ticket,now))changed=true;
      if(ticket.phase==="ready" && ticket.unclaimedUntil!=null && now>=ticket.unclaimedUntil && lane.ticketPickup?.ticket!==ticket){
        retractMagneticTicket(lane,ticket,ticket.unclaimedUntil);
        changed=true;
      }
      if(ticket.phase==="retracting" && now>=ticket.readyAt){
        delete lane.ticketOutlets[ticket.side];
        if(ticket.credit)ticket.credit.awaitingPickup=false;
        dismissUnclaimedTicketDisplay(lane,ticket);
        ticket.phase="retracted";
        if(!ticket.ex && !ticket.retractForSuccessor && !ticket.silentReturn &&
           lane===activeLane() && passenger?.completed && passenger.magneticOwner===ticket.owner){
          passengerMessage(mobileLayout?"取り忘れたきっぷを回収しました。":"取り忘れたきっぷを回収しました。Nで次の旅客へ。");
        }
        changed=true;
      }else if(ticket.phase==="retracting" || ticket.unclaimedUntil!=null)schedule();
    }
    for(const ticket of resetTickets(lane)){
      if(ticket.phase!=="ejecting")continue;
      if(now>=ticket.readyAt){
        ticket.phase="floor";
        changed=true;
      }else schedule();
    }
    serviceDetectionAudio(lane);
    const ticket=lane.ticketHandler;
    if(ticket?.phase==="reading" && !ticket.verdict && now>=(ticket.classifyAt??ticket.readyAt)){
      const error=magneticBatchError(ticket.media,ticket.side,ticket.transfer??stationIsTransfer());
      ticket.verdict={error};
      if(error!=="magnetic-jam" && error!=="magnetic-shortfall" &&
        (error || returnsMagneticTicket(ticket.media,ticket.side,ticket.transfer)) &&
        !outletOccupied(lane,ticket.side))
        ticket.outletLampAt=ticket.classifyAt??now;
    }
    if(ticket?.phase==="waiting-outlet" && !outletOccupied(lane,ticket.side)){
      if(ticket.verdict?.error){
        ticket.readyAt=now;
        magneticReadResult(lane,ticket,now);
        read=true;
      }else startMagneticReturn(ticket,now,lane);
      changed=true;
    }
    if(ticket && (ticket.phase==="reading" || ticket.phase==="returning")){
      if(ticket.phase==="reading" && now>=ticket.readyAt){
        magneticReadResult(lane,ticket,now);
        read=changed=true;
      }
      if(now<ticket.readyAt)schedule();
      else if(ticket.phase==="returning"){
        ticket.phase="ready";
        (lane.ticketOutlets??={})[ticket.side]=ticket;
        schedule();
        lane.ticketHandler=null;
        if(ticket.departedBeforeReturn && ticket.slot==="return"){
          flagDepartedMagnetic(lane,{magneticOwner:ticket.owner},ticket.side,now);
        }else if(ticket.retractForSuccessor)retractMagneticTicket(lane,ticket,now);
        else if(ticket.unclaimed)startUnclaimedTicketWindow(lane,ticket,now);
        else if(!ticket.errorKind && !ticket.silentReturn)playTicketPickupVoice(lane,ticket);
        if(lane===activeLane()&&!ticket.retractForSuccessor&&!ticket.silentReturn&&!hasMagneticWarning(lane))passengerMessage("取出口からきっぷをお取りください。");
        changed=true;
      }
    }
    const ex=lane.exSlips?.[0];
    if(ex && now>=ex.issueAt && !lane.ticketOutlets?.[ex.side] &&
      !(ticket?.phase==="returning" && ticket.side===ex.side)){
      lane.exSlips.shift();
      startMagneticReturn(ex,now,lane);
      (lane.ticketOutlets??={})[ex.side]=ex;
      changed=true;
    }
    if(!changed)continue;
    syncMagneticShutters([lane]);
    if(lane===activeLane()){
      applyStandby();
      syncControlAvailability();
      updateCreditDisplay();
      if(read && passenger && ((!passage.decided && passage.decisionSeen) || passage.returnPaid))updateSimulation(false,now);
    }else refreshGateMonitor();
    schedule();
  }
}

function playTicketPickupVoice(lane,ticket){
  const {side}=ticket;
  const voice=laneSoundSettings(lane)[side]??gateSoundSettings.ticket[side];
  const kind="ticket-"+voice;
  queueGateAnnouncement(lane,{kind,side,canStart:()=>lane.ticketOutlets?.[side]===ticket &&
    ticket.phase==="ready" && !ticket.unclaimed});
}

function ejectMagneticOnReset(lane,now){
  if(lane.exSlips?.length || outletTickets(lane).some(ticket=>ticket.ex)){
    lane.exSlips=[];
    for(const traveler of stationTraffic.get(lane.id)?.actors??[])traveler.exSlipPending=false;
  }
  lane.ticketPickup=null;
  const tickets=outletTickets(lane);
  if(lane.ticketHandler)tickets.push(lane.ticketHandler);
  lane.ticketHandler=null;
  lane.ticketOutlets={};
  for(const ticket of tickets){
    Object.assign(ticket,{phase:"ejecting",startedAt:now,readyAt:now+magneticEjectMs,unclaimed:false,unclaimedUntil:null,pickupInterlock:false});
    (lane.resetTickets??=[]).push(ticket);
    logEvent("磁気券","リセットで排出",{lane:laneNumber(lane),side:ticket.side,slot:ticket.slot});
  }
}

function magneticTicketPose(lane,ticket,time){
  const {side,slot,phase}=ticket;
  const point=magneticPoint(lane,side,slot);
  const direction=Math.sign(point[0]-gateX(lane));
  const slope=model.extras.ticket_slots[side][slot].slope;
  const age=time-ticket.startedAt;
  if(phase==="waiting-outlet")return null;
  if(phase==="reading"){
    if(age<0 || age>=magneticFeedMs)return null;
    point[0]+=direction*(.027-.022*age/magneticFeedMs);
    point[1]+=.009;
  }else if(phase==="ejecting" || phase==="floor"){
    const lift=clamp(age/magneticEjectMs,0,1);
    point[0]+=direction*.065*lift;
    point[1]=Math.max(.004,point[1]+.20*lift-(point[1]+.20)*lift*lift);
    point[2]+=(side==="tx"?1:-1)*(lane.width/2*.73)*lift;
    return {point,slope:slope*(1-lift)};
  }else{
    const travel=clamp(age/magneticReturnMs,0,1);
    const protrusion=phase==="returning"?travel:phase==="retracting"?1-travel:1;
    if(slot==="return"){
      const exposed=.022*protrusion;
      point[1]+=exposed/2;
      return {point, upright:true, exposed};
    }
    point[0]+=direction*.013*protrusion;
    point[1]+=.007*protrusion;
  }
  return {point,slope};
}

const magneticShutterMask=lane=>Number(ticketShutterClosed(lane,"tx"))+2*Number(ticketShutterClosed(lane,"rx"));
function syncMagneticShutters(lanes=layoutLanes){
  for(const lane of lanes){
    const mask=magneticShutterMask(lane);
    const changed=(lane.ticketShutters??mask)^mask;
    lane.ticketShutters=mask;
    if(!changed)continue;
    for(const [side,bit] of [["tx",1],["rx",2]]){
      if(!(changed&bit))continue;
      const kind=mask&bit?"shutter-close":"shutter-open";
      requestGateSound(lane,"shutter",side,context=>playRecording(context,kind,null,lane,side,"shutter"));
    }
  }
}

function setupMagnetic(){
  const updateTicketForm=()=>{
    byId("magnetic-shortfall-field").hidden=byId("magnetic-kind").value!=="short";
  };
  byId("magnetic-kind").addEventListener("change",updateTicketForm);
  updateTicketForm();
  byId("magnetic-add").addEventListener("click",addMagneticSheets);
  for(const id of Object.keys(cards))byId("carry-card-"+id).addEventListener("click",()=>{
    const p=stationPlayer??passenger;
    if(!p?.selectedCards || p.cardHeld || p.magneticReach)return;
    if(p.selectedCards.has(id))p.selectedCards.delete(id);
    else p.selectedCards.add(id);
    byId("card-id").value=id;
    storeSimulatorPreferences();
    updateCardDisplay();
    syncControlAvailability();
  });
  byId("magnetic-regenerate").addEventListener("click",regenerateMagnetic);
  byId("magnetic-insert").addEventListener("click",()=>{
    insertMagnetic();
    canvas.focus({preventScroll:true});
  });
  byId("magnetic-take").addEventListener("click",()=>{
    takeMagnetic();
    canvas.focus({preventScroll:true});
  });
}
