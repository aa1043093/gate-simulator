function newFareState(){
  return {creditSerial:0,credits:[],ticketInfo:[], read:null, errorSide:null, errorKind:null, errorDetail:null, lastResponse:null, lastCard:null, lastDebit:0, closeAt:null, surplusAt:null,
          timedUnfinished:null, failedUnfinishedRetry:null, magneticErrorTicket:null, surplus:false, surplusDelayMs:surplusTimeoutMs, side:null,
          repeatCard:null,repeatTrack:null,repeatCredit:null,errorSoundPending:false,errorTrack:null,errorOwner:null,errorOwnerInside:false,errorMinimumUntil:null,
          errorStartedAt:null,creditDisplayBlankUntil:null,creditLampBlankUntil:null,
          lastPassedCredit:null, errorTravelerLeft:false};
}
function clearCardRepeat(state){
  state.repeatCard=null;
  state.repeatTrack=null;
  state.repeatCredit=null;
}
function discardResetCredits(state){
  clearCardRepeat(state);
  state.credits.length=state.ticketInfo.length=0;
  state.surplus=false;
  state.surplusAt=state.side=state.closeAt=state.creditDisplayBlankUntil=state.creditLampBlankUntil=null;
  state.lastPassedCredit=null;
}
const cardProcessingMs=150;
const unfinishedDelayMs=500;
const fareErrorMinimumMs=2000;
const surplusTimeoutMs=model.extras.station_shinkansen?5000:4000;
const surplusAfterTicketErrorMs=model.extras.station_shinkansen?5000:3000;
const fareFlapCloseMs=model.extras.station_shinkansen?5000:3000;
const shinkansenOperator=model.extras.shinkansen_operator;
const shinkansenProducts=shinkansenOperator==="east"?
  {none:"新幹線の登録なし",go:"タッチでGo!新幹線（登録済み）",eticket:"新幹線eチケット（予約・IC指定済み）",
    frex:"Suica FREX・FREXパル（区間内）",commuter:"対象のSuica定期券（区間内）"}:
  {none:"新幹線の登録なし",ex:"スマートEX・EX予約（予約・IC指定済み）",
    frex:"FREX・FREXパル（区間内）",commuter:"対象のTOICA等定期券（区間内）"};
const shinkansenTestFare=kind=>{
  const amount=clamp(Math.floor(Number(byId("shinkansen-test-fare").value)||0),0,20000);
  return kind==="child"?Math.floor(amount/2):amount;
};

function evaluateShinkansenIC(card,side,kind,transfer,shinkansenAmount){
  const entering=side==="tx";
  const product=(!entering && card.shinkansenEntryProduct)||card.shinkansenProduct||"none";
  if(!Object.hasOwn(shinkansenProducts,product) || product==="none")return {response:"missing-shinkansen",debit:0};
  if(entering===card.inside || entering && transfer && !card.conventionalInside){
    const noEntry=!entering || !card.inside;
    return {response:"sequence",debit:0,errorDetail:noEntry?"no-entry":null};
  }
  const paidFromSF=product==="go" || product==="commuter";
  const conventional=transfer && entering && product!=="frex" && product!=="commuter";
  // The selected journey amounts are fixtures for testing, independent of
  // the eligibility and settlement timing for each operator.
  const debit=card.balanceMode==="free"?0:conventional?testFares[kind]:
    !entering && paidFromSF?shinkansenAmount:0;
  const minimum=entering && product==="commuter" && shinkansenOperator==="east" && card.balanceMode!=="free"?
    kind==="child"?500:1000:0;
  if(card.balanceMode!=="infinite" && card.balance<Math.max(debit,minimum))return {response:"balance",debit:0};
  return {product,debit,response:product==="frex" || product==="commuter"?"pass":"sf",transfer};
}

function evaluateConventionalTransfer(card,side,kind,response){
  const origin=card.transferSide??(card.inside?"rx":null);
  if(origin!==side)return {response:"sequence",debit:0};
  // Settle the departing line and leave the same card entered on the next line.
  const debit=response==="pass" || card.balanceMode==="free"?0:testFares[kind];
  if(card.balanceMode!=="infinite" && card.balance<debit)return {response:"balance",debit:0};
  return {response,debit,localTransferTo:oppositeSide(side)};
}

const pendingUnfinished=state=>{
  const unfinished=state?.timedUnfinished;
  return unfinished?.active===false?unfinished:null;
};
const icFareErrors=new Set(["declined","sequence","balance","multiple-cards","missing-shinkansen"]);
const hasIcFareError=state=>icFareErrors.has(state.errorKind);
const hasMagneticFareError=state=>state?.errorKind?.startsWith("magnetic-")===true;
const isRejectedPaper=state=>hasMagneticFareError(state) &&
  state.errorKind!=="magnetic-jam" && state.errorKind!=="magnetic-detection";
const fareAllowsNewRead=(state,side)=>!state.errorKind || state.errorKind==="unfinished" && state.errorSide===side;
const tracksIcError=state=>hasIcFareError(state)||state.errorKind==="unfinished";
// Warnings wait for the last right. The IC and rejected-paper timers
// have different start conditions when the lane becomes uncredited.
function fareErrorHeld(state){
  if(!state?.errorKind || !state.credits.length)return false;
  if(tracksIcError(state) || state.errorKind==="magnetic-detection")return true;
  return isRejectedPaper(state) && state.side===state.errorSide;
}
function clearFareError(state,keepPending=false){
  const pending=keepPending?pendingUnfinished(state):null;
  state.errorSide=state.errorKind=null;
  state.errorDetail=null;
  state.timedUnfinished=pending;
  state.failedUnfinishedRetry=null;
  state.magneticErrorTicket=null;
  state.errorSoundPending=false;
  state.errorTrack=state.errorOwner=null;
  state.errorOwnerInside=false;
  state.errorTravelerLeft=false;
  state.errorMinimumUntil=null;
  state.errorStartedAt=null;
}
function startFareError(state,side,kind,now,trackId=null,owner=null){
  state.errorSide=side;
  state.errorKind=kind;
  state.errorDetail=null;
  state.errorTrack=trackId;
  state.errorOwner=owner;
  state.errorOwnerInside=false;
  state.errorTravelerLeft=false;
  if(tracksIcError(state) || (isRejectedPaper(state) && trackId===null))startOutsideFareInterval(state,now);
  else{
    state.errorStartedAt=now;
    state.errorMinimumUntil=null;
  }
  state.errorSoundPending=false;
  if(hasMagneticFareError(state))state.surplusAt=null;
}

function startOutsideFareInterval(state,now){
  state.errorStartedAt=now;
  state.errorMinimumUntil=now+fareErrorMinimumMs;
}
const outsideFareExpired=(state,now)=>state.errorMinimumUntil!=null && state.errorTrack===null && !state.errorOwnerInside && now>=state.errorMinimumUntil;
function releaseFareTraveler(state,trackId,{spentAt=null,breachUntil=null}={}){
  if(trackId==null)return false;
  // Before a short read is confirmed, leaving only detaches the track.
  // The pending read must still produce an error from outside the passage.
  const pending=pendingUnfinished(state);
  if(pending?.trackId===trackId)pending.trackId=null;
  if(state.errorTrack!==trackId)return false;
  state.errorOwnerInside=false;
  if(breachUntil!==null){
    state.errorTrack=null;
    state.errorTravelerLeft=true;
    state.errorMinimumUntil=breachUntil;
    return false;
  }
  if(hasMagneticFareError(state)){
    // The ticket and its owner can leave in either order. Do not attach
    // an outstanding return to the next person who enters the aisle.
    state.errorTrack=null;
    state.errorTravelerLeft=true;
    return false;
  }
  if(!tracksIcError(state))return false;
  if(spentAt!==null){
    state.errorTrack=null;
    state.errorTravelerLeft=true;
    if(state.credits.length)state.errorMinimumUntil=null;
    else startOutsideFareInterval(state,spentAt);
    return false;
  }
  clearFareError(state,true);
  if(state.repeatCredit===null)clearCardRepeat(state);
  return true;
}

// A right has identity for sensor reservations, but does not require a fare
// class or a display record. Only successful reads append ticket information.
function addFareRight(state){
  if(!state.credits.length){
    state.ticketInfo.length=0;
    state.creditDisplayBlankUntil=state.creditLampBlankUntil=state.lastPassedCredit=null;
  }
  state.surplusAt=state.closeAt=null;
  const right={serial:++state.creditSerial};
  state.credits.push(right);
  return right;
}
// A single change of ticket information drives two independent outputs.
// The sensor windows still indicate the presence of passage rights.
const creditDisplaySwitchMs=50,creditLampSwitchMs=400;
function beginTicketHandover(state,now,blankDisplay){
  state.creditDisplayBlankUntil=blankDisplay?now+creditDisplaySwitchMs:null;
  state.creditLampBlankUntil=now+creditLampSwitchMs;
}
function addFareCredit(state,kind,display,now,waitingForOutlet=false){
  const replacing=!state.credits.length && state.lastPassedCredit;
  const credit=Object.assign(addFareRight(state),{kind,display,announced:false});
  // A valid read can grant passage while another ticket is still in the
  // outlet. Publish its ticket information only as the return motor starts.
  if(waitingForOutlet)return credit;
  state.ticketInfo.push(credit);
  if(replacing && now!=null)beginTicketHandover(state,now,model.extras.station_shinkansen);
  return credit;
}
// Ejection advances the display past older reads without spending their rights.
function presentReturnedTicket(state,credit,now){
  let index=state.ticketInfo.indexOf(credit);
  if(index<0 && state.credits.includes(credit))index=state.ticketInfo.push(credit)-1;
  if(index>0){
    state.ticketInfo.splice(0,index);
    beginTicketHandover(state,now,model.extras.station_shinkansen);
  }else if(index===0 && !model.extras.station_shinkansen)state.creditDisplayBlankUntil=null;
}
function beginCardRead(state,side,kind,now,response="sf",cardId=null,debit=0){
  if(state.read || pendingUnfinished(state) || !fareAllowsNewRead(state,side))return false;
  if(cardId!==null && state.repeatCard===cardId)return false;
  const retry=state.failedUnfinishedRetry===side || (state.errorKind==="unfinished"&&state.errorSide===side);
  if(retry)state.errorSoundPending=false;
  state.timedUnfinished=null;
  state.read={side,kind,response,cardId,debit,retry,detectedAt:now,readyAt:now+cardProcessingMs};
  state.surplusAt=null;
  return true;
}

function advanceFare(state,now,occupied,readingTicket=false,magneticOwnerInside=false){
  const events=[];
  if(state.read && now>=state.read.readyAt){
    const {side,kind,response,cardId,debit,retry,trackId,magneticOwner,journey}=state.read;
    state.read=null;
    state.repeatCard=cardId;
    state.repeatTrack=trackId??null;
    state.repeatCredit=null;
    state.lastResponse=response;
    if(icFareErrors.has(response)){
      startFareError(state,side,response,now,trackId??null,magneticOwner);
      state.errorDetail=journey?.errorDetail??null;
      if(retry)state.failedUnfinishedRetry=side;
      events.push(response);
    } else {
      const credit=addFareCredit(state,kind,response==="pass"?"定期券":"ICカード",now);
      credit.side=side;
      credit.cardId=cardId;
      credit.debit=debit;
      credit.magneticOwner=magneticOwner;
      credit.transfer=journey?.transfer??stationIsTransfer();
      state.repeatCredit=credit;
      state.lastCard=cardId;
      state.lastDebit=debit;
      state.side=side;
      clearFareError(state);
      events.push("read");
    }
  }
  const unfinished=state.timedUnfinished;
  if(unfinished && !unfinished.active && now>=unfinished.startsAt &&
    (!state.errorKind || state.errorKind==="unfinished")){
    unfinished.active=true;
    startFareError(state,unfinished.side,"unfinished",now,unfinished.trackId??null,unfinished.magneticOwner);
    state.errorSoundPending=true;
    events.push("unfinished-started");
  }
  updateFareOccupancy(state,now,occupied || readingTicket || state.errorOwnerInside);
  // A leader can still occupy the passage while the next customer stays
  // outside. Only the error owner's track can postpone the outside timeout.
  const ticket=state.magneticErrorTicket;
  const magneticOutside=state.errorTravelerLeft || (state.errorTrack===null && !magneticOwnerInside);
  // An outside rejection has a minimum indication time, not a pickup
  // deadline. Entering and retreating still uses the two physical events.
  // A rejection released by the last credit has its own full interval.
  if(isRejectedPaper(state) && state.errorMinimumUntil!=null){
    const afterLastCredit=ticket?.deferredError && !state.credits.length;
    if(now>=state.errorMinimumUntil || (!magneticOutside && !afterLastCredit))state.errorMinimumUntil=null;
  }
  const magneticCleared=state.errorMinimumUntil===null && magneticOutside && (ticket?.phase==="taken" || ticket?.phase==="retracted");
  if(magneticCleared || (!hasMagneticFareError(state) && outsideFareExpired(state,now))){
    const kind=state.errorKind;
    const resumedSurplus=magneticCleared && state.surplus && state.credits.length;
    // A retry still being read has its own deadline.
    clearFareError(state,true);
    if(magneticCleared)updateFareOccupancy(state,now,occupied,resumedSurplus?surplusAfterTicketErrorMs:surplusTimeoutMs);
    if(state.repeatCredit===null)clearCardRepeat(state);
    events.push(kind==="unfinished"?"unfinished-cleared":"error-cleared");
  }
  if(state.surplusAt!==null && now>=state.surplusAt){
    if(state.credits.includes(state.repeatCredit))clearCardRepeat(state);
    state.credits.length=state.ticketInfo.length=0;
    state.surplus=false;
    state.surplusAt=null;
    state.creditDisplayBlankUntil=state.creditLampBlankUntil=null;
    state.lastPassedCredit=null;
    if(state.errorTravelerLeft && tracksIcError(state))startOutsideFareInterval(state,now);
    events.push("expired");
  }
  if(state.closeAt!==null && now>=state.closeAt && !occupied && !(model.extras.station_shinkansen && (readingTicket || state.read))){
    state.closeAt=null;
    state.lastPassedCredit=null;
    events.push("closed");
  }
  return events;
}

function updateFareOccupancy(state,now,occupied,delay=surplusTimeoutMs){
  if(!state.credits.length)state.surplus=false;
  if(occupied || state.read || pendingUnfinished(state) || hasMagneticFareError(state) ||
     !state.credits.length || state.credits.some(credit=>credit.awaitingPickup))state.surplusAt=null;
  else if(state.surplusAt===null){
    state.surplusDelayMs=delay;
    state.surplusAt=now+delay;
  }
}

function releaseCardRead(state,now){
  if(!state.read)return false;
  const {side,cardId,detectedAt,trackId,stationActor,stationPlayer,magneticOwner}=state.read;
  state.read=null;
  // A short retry does not acknowledge the existing unfinished error.
  // Keep the opposing side interlocked until this read actually succeeds
  // or the unfinished alarm expires.
  const startsAt=Math.max(now,detectedAt+unfinishedDelayMs);
  state.timedUnfinished={side,cardId,trackId,stationActor,stationPlayer,magneticOwner,holdMs:Math.round(now-detectedAt),startsAt,active:false};
  return true;
}

function finishFarePass(state,paid,now){
  const spent=paid ? state.credits[0] || null : null;
  consumeFareCredit(state,spent,now);
  return spent?.kind || null;
}

function markFareSurplus(state){
  state.surplus=true;
}

function consumeFareCredit(state,credit,now,mode){
  const index=credit?state.credits.indexOf(credit):-1;
  if(index<0)return false;
  const heldError=fareErrorHeld(state);
  state.credits.splice(index,1);
  const shown=state.ticketInfo[0];
  // Track completion order can differ from the reservation order. Advance
  // the display once per debit, retaining the last record while rights remain.
  if(!state.credits.length){
    // Overlapping reads also set surplus. In one-way operation the final
    // record still drives the roof lamps (and the Shinkansen rear LCD).
    state.lastPassedCredit=!heldError && mode!=="both" && shown && !shown.displayDismissed?shown:null;
    state.ticketInfo.length=0;
    if(!state.lastPassedCredit)state.creditDisplayBlankUntil=state.creditLampBlankUntil=null;
  }else if(state.ticketInfo.length>1){
    state.ticketInfo.shift();
    beginTicketHandover(state,now,true);
  }
  if(credit===state.repeatCredit)clearCardRepeat(state);
  if(state.credits.length){
    markFareSurplus(state);
    state.surplusAt=null;
    updateFareOccupancy(state,now,false);
  } else {
    state.surplus=false;
    state.closeAt=heldError?null:now+fareFlapCloseMs;
    if(heldError && isRejectedPaper(state))state.errorMinimumUntil=now+fareErrorMinimumMs;
    if(state.errorTravelerLeft && tracksIcError(state))startOutsideFareInterval(state,now);
  }
  return true;
}

function displayedFareCredit(state,now){
  if(!state || now<(state.creditDisplayBlankUntil??0))return null;
  return state.credits.length?state.ticketInfo[0]??null:model.extras.station_shinkansen?state.lastPassedCredit:null;
}

// The EG40 passenger display clears on debit, but its one-way roof lamp
// follows the flap hold, including an occupied lane past the close deadline.
function roofLampCredit(lane){
  if(model.extras.station_shinkansen)return shinkansenDisplayedCredit(lane);
  const state=lane.fare;
  if(state.credits.length)return state.ticketInfo[0]??null;
  const oneWay=lane.mode===(state.side==="tx"?"entry":"exit");
  return oneWay && state.closeAt!=null ? state.lastPassedCredit : null;
}

const visibleTicketInfo=item=>!item.admissionPassageEnded && !item.displayDismissed;
function shinkansenVisibleCredits(state,mode){
  if(!state?.credits.length || mode==="stop")return [];
  return state.ticketInfo.filter(visibleTicketInfo);
}

function shinkansenDisplayedCredit(lane){
  const state=lane.fare;
  if(!state || lane.mode==="stop")return null;
  if(state.credits.length)return state.ticketInfo.find(visibleTicketInfo)??null;
  return lane.mode==="both" || state.lastPassedCredit?.displayDismissed?null:state.lastPassedCredit;
}

function announceChildAtHead(state){
  const first=state.ticketInfo[0];
  if(first?.kind!=="child" || first.announced)return false;
  first.announced=true;
  return true;
}
