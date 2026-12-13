function appendHandObjectBox(out,center,width,normal,length,min,max){
  const start=out.length;
  appendBox(out,{min:min.map(value=>value*stationMeters),max:max.map(value=>value*stationMeters)});
  for(let i=start;i<out.length;i+=6){
    const [x,y,z,nx,ny,nz]=out.slice(i,i+6);
    for(let axis=0;axis<3;axis++){
      out[i+axis]=center[axis]+width[axis]*x+normal[axis]*y+length[axis]*z;
      out[i+axis+3]=width[axis]*nx+normal[axis]*ny+length[axis]*nz;
    }
  }
}

function nextPassenger(){
  if(stationPlayer){if(stationPlayer.completed)placeStationPlayer();return;}
  if(passenger?.completed && !passage.side)startPassenger({keepCredits:true});
}
byId("passenger-start").addEventListener("click",()=>{
  if(passenger)stopPassenger();
  else if(stationTraffic.size || settingsPage==="station")placeStationPlayer();
  else if(stationStaff.size)placeStationPlayer(false,.66);
  else{prepareChime();startPassenger();}
});
byId("passenger-reset").addEventListener("click",()=>{prepareChime();startPassenger({keepTicket:true});});
byId("passenger-next").addEventListener("click",nextPassenger);
byId("passenger-follow").addEventListener("click",addFollowingPassenger);
const cardControl=byId("passenger-tap");
cardControl.addEventListener("pointerdown",event=>{
  cardControl.setPointerCapture(event.pointerId);
  startPassengerTap();
});
cardControl.addEventListener("pointerup",()=>{prepareChime();endPassengerTap();});
cardControl.addEventListener("click",prepareChime);
for(const event of ["pointercancel","lostpointercapture"])cardControl.addEventListener(event,endPassengerTap);
cardControl.addEventListener("keydown",event=>{
  if(!event.repeat && [" ","Enter"].includes(event.key)){event.preventDefault();startPassengerTap();}
});
cardControl.addEventListener("keyup",event=>{
  if([" ","Enter"].includes(event.key)){event.preventDefault();endPassengerTap();}
});
byId("passenger-entry").addEventListener("change",()=>{if(passenger&&!passenger.completed)startPassenger({keepTicket:true});});
byId("passenger-height").addEventListener("change",()=>{
  const height=passengerHeight();
  byId("passenger-height").value=Math.round(height*cabinetLengthCm);
  if(passenger && !passage.decided){passenger.height=height;passage.paid=false;updateSimulation();}
});
function setPassengerPosture(value){
  if(stationPlayer && !stationLaneContext)return withStationPlayer(()=>setPassengerPosture(value));
  if(!passenger)return;
  passenger.posture=value;
  byId("passenger-posture").value=value;
  updateSimulation();
}
byId("passenger-posture").addEventListener("change",event=>{
  setPassengerPosture(event.target.value);
  if(passenger)canvas.focus({preventScroll:true});
});
function togglePassengerWallet(mode){
  if(stationPlayer && !stationLaneContext)return withStationPlayer(()=>togglePassengerWallet(mode));
  if(!passenger || !isOperating() || !activeLane().valid)return;
  const p=passenger;
  const enabling=!p.walletSide || (p.walletMode??"slide")!==mode;
  const previous=enabling&&p.walletSide?walletPositionX(p):null;
  p.walletSide=enabling?p.walletSide??walletFaceForHeading(p.facing):null;
  p.walletMode=mode;
  p.walletEarlyDirection=0;
  const guide=p.walletSide&&mode==="points"?walletGuide(p):null;
  p.walletLeanOffset=guide?guide.x-p.x:null;
  p.walletPoint=guide?walletGuideX({...p,walletPoint:null},0,false,guide):null;
  p.walletMotion=previous===null?null:mode==="points"?
    {x:previous,from:previous,startedAt:performance.now(),duration:walletPointTravelMs(previous,p.walletPoint,p.jogging)}:
    {x:previous,speed:0};
  if(p.walletSide){
    p.raisedBag=false;
  }
  if(previous===null)p.walletContact=null;
  advanceWalletContact(p,performance.now());
  logEvent("旅客",!enabling?"革財布を窓から離す":mode==="points"?"革財布を窓に沿わせてセンサ位置に吸着":
    "革財布をセンサ窓に沿わせる",{face:p.walletSide});
  syncControlAvailability();
  updateSimulation();
}
byId("passenger-wallet").addEventListener("click",()=>{
  togglePassengerWallet("slide");
  canvas.focus({preventScroll:true});
});
byId("passenger-wallet-points").addEventListener("click",()=>{
  togglePassengerWallet("points");
  canvas.focus({preventScroll:true});
});
function togglePassengerBag(actor){
  if(!actor || !isOperating())return;
  actor.raisedBag=!actor.raisedBag;
  if(actor.raisedBag)actor.walletSide=null;
  syncControlAvailability();
  updateSimulation();
  canvas.focus({preventScroll:true});
}
byId("passenger-bag").addEventListener("click",()=>togglePassengerBag(passenger));
function togglePassengerDash(actor){
  if(!actor || !isOperating())return;
  actor.dash=!actor.dash;
  syncControlAvailability();
  canvas.focus({preventScroll:true});
  schedule();
}
byId("passenger-dash").addEventListener("click",()=>togglePassengerDash(passenger));
byId("passenger-clothing").addEventListener("change",event=>{
  if(!passenger)return;
  passenger.clothing=event.target.value;
  previousReflection.clear();
  updateSimulation();
});
byId("local-card-entry").addEventListener("change",event=>{
  if(fare.read){updateCardDisplay();return;}
  const card=cards[byId("card-id").value];
  card.transferSide=event.currentTarget.value||null;
  card.inside=!!card.transferSide;
  saveCards();
  updateCardDisplay();
});
byId("lane-frequency").addEventListener("change",()=>{
  const lane=selectedLane(),field=byId("lane-frequency");
  if(!lane.valid)return;
  const value=field.value===""?null:field.valueAsNumber;
  if(value!==null && (!Number.isFinite(value) || value<300 || value>4500)){
    field.value=lane.touchHz??"";
    return;
  }
  lane.touchHz=value;
  updateLayoutLane(lane,{soundOnly:true});
});
byId("beep-enabled").addEventListener("change",()=>{
  if(byId("beep-enabled").checked)prepareChime();
  else{
    chimeEpoch++;
    for(const lane of layoutLanes)if(lane.audio)stopGateAudio(lane);
    byId("beep-status").textContent="";
  }
  syncMonitorAlarm();
});
window.addEventListener("keydown",event=>{
  if(replay.view || stationRespawn || monitorIsModal() || byId("layout-editor").open ||
    byId("station-layout-editor").open || byId("settlement-dialog").open ||
    event.target?.isContentEditable || event.target?.closest?.("dialog[open]") ||
    /^(INPUT|SELECT|TEXTAREA)$/.test(event.target?.tagName||"") ||
    event.metaKey || event.ctrlKey || event.altKey)return;
  const rawKey=event.key.toLowerCase();
  const physicalKey=/^Key[A-Z]$/.test(event.code??"")?event.code[3].toLowerCase():rawKey;
  const key=fixedCameraKeys.has(physicalKey)?physicalKey:rawKey;
  if(!event.repeat && key==="escape" && cancelManualFenceMotion(passenger)){
    event.preventDefault();
    return;
  }
  if(fixedCameraMode() && (fixedCameraKeys.has(key) || key==="shift")){
    heldKeys.add(key);
    if(key!=="shift"){event.preventDefault();schedule();}
    return;
  }
  if(!passenger || passenger.stationHeldBy)return;
  if(key==="shift"){heldKeys.add(key);return;}
  if(movementKeys.has(key)){
    if(!event.repeat && !heldKeys.has(key))cancelManualFenceMotion(passenger);
    if(![...heldKeys].some(value=>movementKeys.has(value))){
      lastMotionTime=null;
      passenger.travelHeading=null;
    }
    heldKeys.add(key);
    event.preventDefault();
    schedule();
  }else if(Object.hasOwn(postureKeys,physicalKey)&&!event.repeat){
    setPassengerPosture(postureKeys[physicalKey]);
    event.preventDefault();
  }else if((physicalKey==="g" || physicalKey==="h")&&!event.repeat){
    togglePassengerWallet(physicalKey==="g"?"slide":"points");
    event.preventDefault();
  }else if(key==="e"&&!event.repeat){
    startPassengerTap();
    event.preventDefault();
  }else if(key==="f"&&!event.repeat){
    insertMagnetic();
    event.preventDefault();
  }else if(key==="t"&&!event.repeat){
    takeMagnetic();
    event.preventDefault();
  }else if(key==="r"&&!event.repeat){
    startPassenger({keepTicket:true});
    event.preventDefault();
  }else if(key==="n"&&!event.repeat){
    nextPassenger();
    event.preventDefault();
  }else if(key==="c"&&!event.repeat){
    heldKeys.clear();
    byId("view-mode").value="follow";
    resetFollowView();
    event.preventDefault();
  }
});
function movementInput(){
  const down=(a,b)=>Number(!fixedCameraMode() && heldKeys.has(a) || heldKeys.has(b));
  const walking=touchStick.target===passenger && passenger && !passenger.stationHeldBy;
  return {forward:down("w","arrowup")-down("s","arrowdown")+(walking?touchStick.forward:0),
    lateral:down("d","arrowright")-down("a","arrowleft")+(walking?touchStick.lateral:0)};
}
window.addEventListener("keyup",event=>{
  const physicalKey=/^Key[A-Z]$/.test(event.code??"")?event.code[3].toLowerCase():"";
  const key=fixedCameraKeys.has(physicalKey)?physicalKey:event.key.toLowerCase();
  heldKeys.delete(key);
  if(key==="e")endPassengerTap();
  if(movementKeys.has(key))schedule();
});
window.addEventListener("blur",()=>{heldKeys.clear();endPassengerTap();schedule();});
