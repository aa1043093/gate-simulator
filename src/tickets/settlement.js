const settlementLabel=()=>stationUseShinkansen?"精算所":"精算機";
const settlementEntries=()=>Object.entries(stationFixtures)
  .filter(([id,fixture])=>stationFixtureKind(id)==="settlement" && stationZoneAt(fixture.x,fixture.z)==="rx");
const settlementHalfWidth=()=>stationUseShinkansen?.87:.27;
const settlementHalfDepth=()=>stationUseShinkansen?.46:.40;
function settlementPoint(fixture,p=null,forward=0,lateral=0){
  const clearance=p?Math.max(.67,settlementHalfDepth()+stationWalkingRadius(p)/stationMeters+.085):.67;
  const [x,,z]=stationFixturePoint(fixture,[(clearance+forward)*stationMeters,0,lateral*stationMeters]);
  return {x,z};
}
const settlementReach=.92*stationMeters;
const settlementYen=amount=>sfNumber.format(amount)+"円";
let activeSettlement=null;

function nearestSettlement(p){
  const from=p?stationPassengerScenePoint(p):null;
  const usable=settlementEntries().map(([id,fixture])=>({id,fixture,point:settlementPoint(fixture)}))
    .filter(({point})=>stationZoneAt(point.x,point.z)==="rx");
  if(!from)return usable[0]??null;
  return usable.sort((a,b)=>Math.hypot(a.point.x-from.x,a.point.z-from.z)-
    Math.hypot(b.point.x-from.x,b.point.z-from.z))[0]??null;
}

function settlementPaperAmount(ticket){
  return ticket?.type==="short" && ticket.entry && !ticket.exit &&
    Number.isSafeInteger(ticket.shortfall) && ticket.shortfall>0 ? ticket.shortfall:0;
}

function settlementIcAmount(card,kind){
  if(!card?.inside || card.balanceMode && card.balanceMode!=="normal")return 0;
  const product=shinkansenOperator?
    evaluateShinkansenIC({...card,balanceMode:"infinite"},"rx",kind,stationIsTransfer(),shinkansenTestFare(kind)):
    stationIsTransfer()?evaluateConventionalTransfer({...card,balanceMode:"infinite"},"rx",kind,"sf"):null;
  return Math.max(0,(product?.debit??testFares[kind])-card.balance);
}

function settlePaperTicket(p,ticket,amount,now){
  const due=settlementPaperAmount(ticket);
  if(!due || amount<due)return null;
  const inventory=p.magneticInventory;
  if(inventory ? !inventory.includes(ticket) : p.magneticTicket!==ticket)return null;
  const replacement=numberMagneticSheet({type:"settlement",count:1,kind:ticket.kind,entry:ticket.entry,
    exit:null,selected:true,settlement:{amount:due,at:now}});
  if(inventory){
    for(const held of inventory)held.selected=false;
    p.magneticInventory=inventory.map(held=>held===ticket?replacement:held);
    selectMagneticBatch(p);
  }else p.magneticTicket=replacement;
  logEvent(settlementLabel(),"不足額を受領し精算券を発行",{traveler:p.number,amount:due,cash:amount,change:amount-due});
  return replacement;
}

function settleIcCard(card,due){
  if(due<=0 || card.balance+due>maxSfBalance)return false;
  card.balance+=due;
  return true;
}

function settlementSelection(){
  const selected=byId("settlement-medium").value;
  const p=activeSettlement?.p;
  if(!p)return null;
  if(selected.startsWith("ticket-")){
    const ticket=p.magneticInventory.find(item=>"ticket-"+item.serial===selected);
    const due=settlementPaperAmount(ticket);
    return due?{ticket,due}:null;
  }
  const card=cards[selected];
  if(!card)return null;
  return {card,id:selected,due:settlementIcAmount(card,byId("passenger-fare").value)};
}

function settlementAtCounter(){
  const session=activeSettlement, p=stationPlayer??passenger;
  if(!p || session?.p!==p || stationFixtures[session.id]!==session.fixture || p.cardHeld || replay.view)return false;
  const from=stationPassengerScenePoint(p),point=settlementPoint(session.fixture);
  return stationZoneAt(from.x,from.z)==="rx" && Math.hypot(from.x-point.x,from.z-point.z)<=settlementReach;
}

function showSettlementQuote(fillCash=false){
  const quote=settlementSelection();
  const nearby=settlementAtCounter();
  const status=byId("settlement-status");
  byId("settlement-due").textContent=quote?settlementYen(quote.due):"—";
  byId("settlement-pay").disabled=!nearby || !quote?.due;
  if(fillCash)byId("settlement-cash").value=String(quote?.due??0);
  status.textContent=!activeSettlement?.p?"旅客操作を開始してから利用できます。":
    !nearby?"改札内の"+settlementLabel()+"の前までお越しください。":
    !quote?"精算が必要なきっぷ・カードがありません。":
    !quote.due?"このカードに必要な追加チャージはありません。":
    quote.card?"不足額をチャージします。そのあと同じカードで出場してください。":"元のきっぷを回収し、出場用の精算券を発行します。";
}

function openSettlement(opener,id){
  const p=stationPlayer??passenger;
  const facility=id && stationFixtures[id]?{id,fixture:stationFixtures[id]}:nearestSettlement(p);
  if(!facility)return;
  if(document.pointerLockElement===canvas)document.exitPointerLock();
  heldKeys.clear();
  endPassengerTap();
  activeSettlement={...facility,p,opener};
  const select=byId("settlement-medium");
  const option=(value,label)=>{
    const element=document.createElement("option");
    element.value=value;element.textContent=label;
    return element;
  };
  const tickets=(p?.magneticInventory??[]).filter(settlementPaperAmount);
  const availableCards=p?Object.entries(cards).filter(([,card])=>card.inside):[];
  select.replaceChildren(...tickets.map(ticket=>option("ticket-"+ticket.serial,"乗り越しのきっぷ #"+ticket.serial)),
    ...availableCards.map(([id,card])=>option(id,"ICカード "+id+"　SF "+balanceLabel(card.balance,card.balanceMode))));
  select.value=tickets[0]?"ticket-"+tickets[0].serial:availableCards.find(([id])=>id===byId("card-id").value)?.[0]??
    availableCards[0]?.[0]??"";
  select.disabled=!select.value;
  showSettlementQuote(true);
  byId("settlement-dialog").showModal();
  if(stationUseShinkansen)stationSettlementSpeech(facility,p,performance.now(),"opening");
}

function paySettlement(){
  const session=activeSettlement,quote=settlementSelection(),cash=byId("settlement-cash").valueAsNumber;
  const status=byId("settlement-status");
  if(!settlementAtCounter() || !quote?.due)return;
  if(!Number.isSafeInteger(cash) || cash<quote.due || cash>20000){
    status.textContent="現金を "+settlementYen(quote.due)+" 以上入れてください。";
    return;
  }
  const now=performance.now();
  if(quote.card){
    if(!settleIcCard(quote.card,quote.due))return;
    const {id,card,due}=quote;
    card.history.push({direction:"精算チャージ",at:new Date().toISOString(),charge:due,balance:card.balance,balanceMode:card.balanceMode});
    card.history=card.history.slice(-12);
    saveCards();
    updateCardDisplay();
    logEvent(settlementLabel(),"ICカードの不足額をチャージ",{card:id,amount:due,cash,change:cash-due});
  }else if(!settlePaperTicket(session.p,quote.ticket,cash,now))return;
  syncControlAvailability();
  byId("settlement-medium").disabled=true;
  byId("settlement-pay").disabled=true;
  const next=quote.card?"改札で同じカードをタッチしてください。":"精算券を改札に入れてください。";
  status.textContent="精算しました。"+(cash>quote.due?"おつり "+settlementYen(cash-quote.due)+"。":"")+next;
  if(stationUseShinkansen)stationSettlementSpeech(session,session.p,now,"complete",!!quote.ticket);
  schedule();
}

function stationSettlementSpeech({id,fixture},p,now,phase,paper=false){
  const staff=settlementClerk(id,fixture);
  const eligible=(_line,index)=>{
    if(phase==="opening")return index<11 && (index!==7 || !paper) && (index!==2 || paper);
    if(index===12)return !paper;
    if(index===13 || index===14)return paper;
    return index>=11;
  };
  sayStationDialogue(staff,p,"settlement",now,undefined,eligible);
}

function stepStationSettlement(item,now,elapsed){
  const {p}=item;
  if(now>=item.settleBy){leaveStationSettlement(item);return;}
  if(!item.settlement || stationFixtures[item.settlement.id]!==item.settlement.fixture){
    item.settlement=chooseStationSettlement(item);
    item.settleAt=null;
    item.settlementProgress=null;
    if(!item.settlement){leaveStationSettlement(item);return;}
  }
  const target=item.settlement;
  const {point,fixture,id}=target;
  const queue=stationDestinations.filter(other=>other.state==="settlement" && !other.done && other.settlement?.id===id);
  const rank=queue.indexOf(item);
  if(rank>0){
    if(item.settlementWait?.rank!==rank || item.settlementWait.target!==target){
      item.settlementWait={rank,target,point:settlementWaitPoint(item,rank)};
    }
    const wait=item.settlementWait.point;
    if(wait)walkStationHall(p,wait.x,wait.z,elapsed);
    else advancePassengerGait(p,0,elapsed);
    return;
  }
  if(!item.settleAt){
    const reached=walkStationHall(p,point.x,point.z,elapsed);
    const remaining=Math.hypot(p.x-point.x,p.z-point.z);
    if(!reached && remaining>.055*stationMeters){
      const progress=item.settlementProgress;
      if(!progress || progress.remaining-remaining>.07*stationMeters)item.settlementProgress={remaining,at:now};
      else if(now-progress.at>6500+(p.reactionMs??0)){
        (item.skippedSettlements??=new Set()).add(id);
        item.settlement=null;
      }
      return;
    }
    item.settleAt=now+(stationUseShinkansen?2050:1050)+(p.reactionMs??0);
    if(stationUseShinkansen)stationSettlementSpeech(target,p,now,"opening",!!p.magneticTicket);
  }
  stationStaffFace(p,fixture.x,fixture.z,elapsed);
  if(now<item.settleAt)return;
  const ticket=p.magneticTicket,card=p.stationCard;
  const due=ticket?settlementPaperAmount(ticket):settlementIcAmount(card,p.kind);
  if(due && (ticket?settlePaperTicket(p,ticket,due,now):settleIcCard(card,due))){
    p.readResult=null;
    if(stationUseShinkansen)stationSettlementSpeech(target,p,now,"complete",!!ticket);
  }
  const preferred=stationTraffic.get(item.returnLane);
  const next=preferred && stationLaneSupports(preferred.lane,p)?preferred:
    [...stationTraffic.values()].find(station=>stationLaneSupports(station.lane,p));
  if(p.readResult==="error" || !next){
    leaveStationSettlement(item);
    return;
  }
  p.phase="approach";
  Object.assign(item,{state:"transfer",target:next.lane.id,settlement:null,settlementWait:null,approachProgress:null});
}

function reachableSettlementPoint(p,point,obstacles){
  return stationZoneAt(point.x,point.z)==="rx" &&
    stationClearSegment(point.x,point.z,point.x,point.z,obstacles) &&
    stationHallWaypoint({x:p.x,z:p.z},point.x,point.z,obstacles);
}

function chooseStationSettlement(item){
  const {p}=item,obstacles=stationNavigationObstacles(p);
  const candidates=settlementEntries().filter(([id])=>!item.skippedSettlements?.has(id)).map(([id,fixture])=>{
    const point=settlementPoint(fixture,p);
    const waiting=stationDestinations.filter(other=>other!==item && other.state==="settlement" && other.settlement?.id===id).length;
    const cost=Math.hypot(p.x-point.x,p.z-point.z)+waiting*.8*stationMeters;
    return {id,fixture,cost};
  }).sort((a,b)=>a.cost-b.cost);
  for(const {id,fixture} of candidates){
    const offset=settlementHalfWidth()*.68;
    const point=[0,offset,-offset].map(lateral=>settlementPoint(fixture,p,0,lateral))
      .find(point=>reachableSettlementPoint(p,point,obstacles));
    if(point)return {id,fixture,point};
  }
  return null;
}

function settlementWaitPoint(item,rank){
  const {p,settlement:{fixture},returnLane}=item,obstacles=stationNavigationObstacles(p);
  const lane=stationTraffic.get(returnLane)?.lane;
  const [c,s]=stationFixturePose(fixture);
  const lateralFromGate=lane?Math.sign(s*(gateX(lane)-fixture.x)+c*(lane.offset-fixture.z)):0;
  const lateralFromTraveler=s*(p.x-fixture.x)+c*(p.z-fixture.z);
  // Reserve the gate-facing side for the departing customer and luggage.
  const side=-lateralFromGate || Math.sign(lateralFromTraveler) || 1;
  const distance=settlementHalfWidth()+.28+(rank-1)*.61;
  return [side,-side].map(direction=>settlementPoint(fixture,p,.39,direction*distance))
    .find(point=>reachableSettlementPoint(p,point,obstacles))??null;
}

function leaveStationSettlement(item){
  const {p}=item;
  const assistance=stationAssistanceTarget(p.side);
  Object.assign(item,assistance?{state:"walk",counterId:assistance.id}:
    {state:"depart",x:stationApronX(-1,stationDepth-.08),z:p.originZ});
  item.settlement=item.settlementWait=null;
}

const settlementClerks=new Map();
function settlementClerk(id,fixture){
  let clerk=settlementClerks.get(id);
  if(clerk?.fixture===fixture)return clerk;
  const [x,,z]=stationFixturePoint(fixture,[-.53*stationMeters,0,0]);
  clerk=createStationClerk(id,"counter",{x,z,facing:stationFixtureAngle(fixture)-Math.PI/2,fixture});
  clerk.idleStance=clerk.idleWidth;
  settlementClerks.set(id,clerk);
  return clerk;
}

let settlementMeshes=null;
function drawSettlement(id,fixture,cameraMatrix,time){
  const pose=stationFixturePose(fixture);
  if(!settlementMeshes){
    const metal=[.75,.77,.75,1],dark=[.12,.17,.19,1],glass=[.47,.64,.66,.29],
      blue=[.10,.28,.48,1],gold=[.89,.66,.16,1],tray=[.026,.04,.05,1],screen=[.34,.60,.66,1];
    const part=(min,max,color)=>stationGatePart(min,max,color,settlementLabel());
    const slot=(y,z,width,height,color=gold)=>[
      part([.367,y,z],[.389,y+height,z+width],color),
      part([.387,y+.019,z+.016],[.394,y+height-.019,z+width-.016],tray),
    ];
    settlementMeshes=stationUseShinkansen?[
      part([-.46,0,-.87],[.32,.09,.87],dark),
      part([-.46,.09,-.87],[.29,1.02,.87],[.58,.55,.49,1]),
      part([.275,.16,-.82],[.305,.94,.82],[.66,.63,.57,1]),
      part([-.46,.97,-.87],[.42,1.026,.87],metal),
      part([.04,1.027,-.86],[.057,1.045,.86],dark),
      ...[-.87,-.44,.45,.825].map(z=>part([-.003,1.026,z],[.052,2.085,z+.044],metal)),
      part([-.025,1.96,-.87],[.083,2.12,.87],blue),
      part([.014,1.05,-.82],[.04,1.97,-.44],glass),
      part([.014,1.05,.495],[.04,1.97,.825],glass),
      part([.014,1.34,-.40],[.04,1.97,.45],glass),
      part([-.009,1.303,-.44],[.052,1.348,.495],metal),
      part([.085,1.025,-.25],[.31,1.037,.16],dark),
      part([-.26,1.026,.48],[-.09,1.065,.76],dark),
      part([-.261,1.065,.49],[-.235,1.33,.76],dark),
      part([-.263,1.09,.51],[-.259,1.305,.74],screen),
    ]:[
      part([-.4,0,-.27],[.366,1.71,.27],metal),
      part([-.37,0,-.246],[.384,.1,.246],dark),
      part([.365,1.52,-.259],[.392,1.69,.259],blue),
      part([.367,1.13,-.212],[.38,1.46,.212],dark),
      part([.38,1.162,-.176],[.384,1.425,.176],screen),
      part([.385,1.365,-.176],[.389,1.405,.176],blue),
      ...[-.136,-.017,.102].map(z=>part([.385,1.219,z],[.389,1.263,z+.087],[.73,.86,.86,1])),
      ...slot(1.015,-.218,.152,.070),...slot(1.008,.06,.138,.079),
      ...slot(.866,.072,.125,.083),...slot(.724,-.219,.282,.139),
      ...slot(.724,.089,.126,.143,[.44,.50,.51,1]),
      part([.364,.177,-.234],[.372,.650,.238],[.67,.71,.70,1]),
      part([.371,.541,.147],[.384,.588,.19],dark),
    ];
  }
  for(const part of settlementMeshes)if(part.color[3]===1)draw(part,pose);
  if(stationUseShinkansen){
    drawPassenger(time,false,settlementClerk(id,fixture),0);
    gl.enable(gl.BLEND);gl.depthMask(false);
    for(const part of settlementMeshes)if(part.color[3]<1)draw(part,pose);
    gl.depthMask(true);gl.disable(gl.BLEND);
  }
  const top=stationUseShinkansen?2.10:1.70;
  const point=(y,z)=>stationFixturePoint(fixture,[settlementHalfDepth()*stationMeters,y*stationMeters,z*stationMeters]);
  offerSceneAction(cameraMatrix,id,settlementLabel(),point(top*.62,0),
    ()=>openSettlement(canvas,id),
    [.14,top].flatMap(y=>[-settlementHalfWidth(),settlementHalfWidth()].map(z=>point(y,z))));
}

function pickSettlements(picks){
  if(!settlementMeshes)return;
  for(const [id,fixture] of Object.entries(stationFixtures)){
    if(stationFixtureKind(id)!=="settlement" || picks.length>=255)continue;
    const color=[picks.push({settlement:true,id})/255,0,0,1];
    const pose=stationFixturePose(fixture);
    for(const part of settlementMeshes)draw({...part,color},pose,true);
  }
}

function setupSettlement(){
  byId("settlement-title").textContent=settlementLabel();
  byId("station-settlement-kind-label").textContent=settlementLabel();
  byId("settlement-close").addEventListener("click",()=>byId("settlement-dialog").close());
  byId("settlement-medium").addEventListener("change",()=>showSettlementQuote(true));
  byId("settlement-pay").addEventListener("click",paySettlement);
  byId("settlement-dialog").addEventListener("close",()=>{
    activeSettlement?.opener?.focus({preventScroll:true});
    activeSettlement=null;
  });
}
