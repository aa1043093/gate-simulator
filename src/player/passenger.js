const movementKeys=new Set(["w","a","s","d","arrowup","arrowleft","arrowdown","arrowright"]);
const fixedCameraKeys=new Set(["w","a","s","d"]);
const heldKeys=new Set();
const targetControls=["object-on","object-x","object-z","object-height","object-transmission","object-reflectance",
  "object-gloss","object-rotation","object-tilt"];
const humanMeshes={
  clothing:upload(new Float32Array(),[.30,.55,.97,1],"clothing"),
  garmentTrim:upload(new Float32Array(),[.30,.55,.97,1],"garment trim"),
  trousers:upload(new Float32Array(),[.14,.19,.30,1],"trousers"),
  shoes:upload(new Float32Array(),[.13,.105,.090,1],"shoes"),
  hair:upload(new Float32Array(),[.12,.085,.066,1],"hair"),
  skin:upload(new Float32Array(),[.95,.72,.56,1],"skin"),
  eyes:upload(new Float32Array(),[.99,.99,.97,1],"eyes"),
  pupils:upload(new Float32Array(),[.065,.09,.12,1],"pupils"),
  card:upload(new Float32Array(),[1,.80,.29,1],"card"),
  paper:upload(new Float32Array(),[.84,.88,.71,1],"paper ticket"),
  phone:upload(new Float32Array(),[.075,.087,.12,1],"スマートフォン"),
  phoneScreen:upload(new Float32Array(),[.28,.52,.66,1],"スマートフォンの画面"),
  cap:upload(new Float32Array(),[.09,.14,.22,1],"駅員帽"),
  capVisor:upload(new Float32Array(),[.047,.058,.075,1],"駅員帽のつば"),
  capBadge:upload(new Float32Array(),[.64,.52,.27,1],"駅員帽の徽章"),
  capBand:upload(new Float32Array(),[.77,.58,.22,1],"駅員帽の金線"),
  uniformShirt:upload(new Float32Array(),[.91,.90,.86,1],"制服のシャツ"),
  uniformLapels:upload(new Float32Array(),[.156,.174,.220,1],"制服の襟とポケット"),
  uniformTie:upload(new Float32Array(),[.27,.49,.64,1],"制服のネクタイ"),
  uniformStripe:upload(new Float32Array(),[.56,.72,.79,1],"ネクタイ斜線"),
  uniformBadge:upload(new Float32Array(),[.078,.09,.11,1],"制服の名札とベルト"),
  uniformMetal:upload(new Float32Array(),[.76,.57,.24,1],"制服のボタンと留め具"),
  uniformMark:upload(new Float32Array(),[.69,.72,.73,1],"名札の文字"),
  facialHair:upload(new Float32Array(),[.16,.115,.094,1],"駅員の眉"),
  lips:upload(new Float32Array(),[.45,.262,.226,1],"駅員の口元"),
  wallet:upload(new Float32Array(),[.22,.105,.065,1],"leather wallet"),
  walletEdge:upload(new Float32Array(),[.39,.235,.15,1],"wallet seam"),
  heldBag:upload(new Float32Array(),[.72,.66,.53,1],"トートバッグ"),
  heldBagTrim:upload(new Float32Array(),[.12,.16,.24,1],"トートバッグの持ち手と底"),
};
const barrierX=Object.fromEntries(Object.values(model.extras.flaps).map(flap=>[flap.pair,flap.pivot[0]]));
// At full closure the opening motion sends the tip back toward its
// stowed end. A push toward the stop resists that opening motion.
const flapOpeningDirection=Object.fromEntries(Object.values(model.extras.flaps).map(flap=>
  [flap.pair,Math.sign(flap.pivot[2]*flap.closed_angle)]));
let passenger=null;
let lastMotionTime=null;
// Relative near-infrared settings for the optional optical experiments.
// Visible colors are stored separately from the assumed material response.
const garments={
  shirt:{color:[.46,.62,.70,1],trim:[.72,.82,.86,1],longSleeves:true,
    material:{reflectance:65,gloss:.06,roughness:.44}},
  tee:{color:[.88,.87,.83,1],trim:[.69,.68,.62,1],longSleeves:false,
    material:{reflectance:74,gloss:.03,roughness:.47}},
  leather:{color:[.15,.145,.14,1],trim:[.57,.52,.43,1],longSleeves:true,
    material:{reflectance:26,gloss:.78,roughness:.19}},
  denim:{color:[.21,.32,.46,1],trim:[.55,.45,.32,1],longSleeves:true,
    material:{reflectance:25,gloss:.04,roughness:.53}},
  hoodie:{color:[.32,.44,.35,1],trim:[.69,.69,.57,1],longSleeves:true,
    material:{reflectance:45,gloss:.02,roughness:.59}},
  wool:{color:[.56,.30,.26,1],trim:[.42,.20,.18,1],longSleeves:true,
    material:{reflectance:50,gloss:.03,roughness:.65}},
  nylon:{color:[.27,.41,.55,1],trim:[.85,.46,.16,1],longSleeves:true,
    material:{reflectance:54,gloss:.49,roughness:.25}},
  blazer:{color:[.20,.25,.32,1],trim:[.38,.42,.48,1],longSleeves:true,hem:.047,bulk:1.05,sleeve:1.06,
    material:{reflectance:33,gloss:.04,roughness:.54}},
  coat:{color:[.59,.46,.34,1],trim:[.34,.27,.22,1],longSleeves:true,hem:.087,bulk:1.13,sleeve:1.13,
    material:{reflectance:48,gloss:.03,roughness:.65}},
  cardigan:{color:[.37,.30,.35,1],trim:[.55,.47,.50,1],longSleeves:true,hem:.032,bulk:1.04,sleeve:1.03,
    material:{reflectance:50,gloss:.02,roughness:.65}},
  puffer:{color:[.30,.37,.38,1],trim:[.19,.24,.26,1],longSleeves:true,hem:.032,bulk:1.21,sleeve:1.20,
    material:{reflectance:48,gloss:.28,roughness:.38}},
  polo:{color:[.44,.52,.36,1],trim:[.65,.68,.54,1],longSleeves:false,hem:.008,bulk:.98,
    material:{reflectance:60,gloss:.03,roughness:.51}},
  stripe:{color:[.76,.73,.65,1],trim:[.30,.35,.43,1],longSleeves:false,hem:.014,bulk:1.04,
    material:{reflectance:61,gloss:.03,roughness:.54}},
  fieldJacket:{color:[.41,.45,.33,1],trim:[.25,.29,.23,1],longSleeves:true,hem:.047,bulk:1.13,sleeve:1.08,
    material:{reflectance:44,gloss:.04,roughness:.58}},
  gilet:{color:[.32,.35,.42,1],trim:[.56,.53,.47,1],longSleeves:true,hem:.032,bulk:1.13,
    material:{reflectance:47,gloss:.09,roughness:.49}},
  sweatshirt:{color:[.60,.55,.49,1],trim:[.48,.44,.40,1],longSleeves:true,hem:.035,bulk:1.12,sleeve:1.12,
    material:{reflectance:57,gloss:.03,roughness:.59}},
};
const stationUniforms={
  jacket:{...garments.blazer,color:[.117,.133,.177,1],trim:[.87,.87,.84,1],hem:.041,bulk:1.075},
  summer:{...garments.polo,color:[.89,.88,.83,1],trim:[.75,.74,.69,1],hem:-.014,bulk:1.042},
  vest:{...garments.polo,color:[.103,.119,.159,1],trim:[.87,.87,.84,1],hem:.024,bulk:1.046},
};
const passengerGarment=p=>p.uniform?stationUniforms[p.uniformStyle]??stationUniforms.jacket:garments[p.clothing]??garments.shirt;
const stationWardrobe=[
  {tone:[.08,.097,.123],trousers:[.14,.15,.18,1],shoes:[.097,.084,.08,1]},
  {tone:[.095,.134,.21],trousers:[.21,.23,.26,1],shoes:[.18,.12,.096,1]},
  {tone:[.23,.22,.215],trousers:[.12,.124,.13,1],shoes:[.10,.09,.08,1]},
  {tone:[.69,.56,.42],trousers:[.22,.19,.16,1],shoes:[.205,.139,.087,1]},
  {tone:[.92,.895,.85],trousers:[.21,.23,.29,1],shoes:[.76,.74,.71,1]},
  {tone:[.14,.18,.28],trousers:[.10,.12,.17,1],shoes:[.12,.09,.07,1]},
  {tone:[.89,.84,.75],trousers:[.40,.31,.24,1],shoes:[.85,.82,.72,1]},
  {tone:[.68,.24,.20],trousers:[.13,.20,.29,1],shoes:[.24,.23,.22,1]},
  {tone:[.24,.45,.59],trousers:[.23,.27,.31,1],shoes:[.65,.68,.71,1]},
  {tone:[.72,.56,.27],trousers:[.32,.36,.31,1],shoes:[.20,.16,.14,1]},
  {tone:[.27,.30,.35],trousers:[.23,.25,.27,1],shoes:[.13,.12,.11,1]},
  {tone:[.60,.51,.44],trousers:[.20,.25,.35,1],shoes:[.39,.31,.24,1]},
  {tone:[.38,.48,.50],trousers:[.59,.53,.43,1],shoes:[.78,.75,.68,1]},
  {tone:[.66,.66,.63],trousers:[.32,.35,.33,1],shoes:[.22,.22,.24,1]},
  {tone:[.64,.40,.37],trousers:[.22,.21,.24,1],shoes:[.46,.40,.34,1]},
  {tone:[.38,.48,.31],trousers:[.43,.40,.36,1],shoes:[.26,.24,.20,1]},
];
const upperBodyTilts={
  "bow-right":{toward:[Math.SQRT1_2,0,-Math.SQRT1_2],angle:35},
  "bow-left":{toward:[-Math.SQRT1_2,0,-Math.SQRT1_2],angle:35},
  "lean-diagonal":{toward:[.86,0,-Math.sqrt(1-.86**2)],angle:31},
  "arch-back":{toward:[0,0,1],angle:24},
  "stoop":{toward:[0,0,-1],angle:8},
};
const postureKeys={z:"bow-right",c:"bow-left",x:"arch-back",v:"upright"};

let laneMode="both";
let pendingLaneMode=null;
let fare=newFareState();
let passage=newPassage();
const rainbowOnMs=520;
const rainbowCycleMs=1000;
const rainbowDurationMs=5*rainbowCycleMs;
let rainbow=null;
const followingPassengers=[];
const recordedBuffers=new Map();
const cardStorageKey="eg40-card-history-v1";
const initialSfBalance=2000;
const maxSfBalance=20000;
// Geometry and sensor coordinates are normalized to the standard cabinet length.
const cabinetLengthCm=model.extras.cabinet_length_cm;
const walletHalfSize=[5.2,3.9,.8].map(cm=>cm/cabinetLengthCm);
const walletMaterial={reflectance:28,gloss:.48,roughness:.27};
const testFares={adult:200,child:100};
const balanceModes=["normal","infinite","free"];
const initialCards=()=>Object.fromEntries(["A","B","C"].map(id=>[id,{
  inside:id==="C",balance:initialSfBalance,balanceMode:"normal",
  history:id==="C"?[{direction:"入場（初期記録）",at:null}]:[],
}]));
const sfNumber=new Intl.NumberFormat("ja-JP");
const sfDate=new Intl.DateTimeFormat("ja-JP",{timeZone:"Asia/Tokyo",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
const fareErrors={unfinished:"IC処理未了",sequence:"入出場シーケンスNG",declined:"IC利用不可",balance:"SF残額不足",
  "multiple-cards":"ICカードが多すぎます","missing-shinkansen":"新幹線のきっぷがありません",
  "magnetic-unsupported":"自動改札を利用できないきっぷ",
  "magnetic-combine":"新幹線のきっぷとあわせてご使用ください",
  "magnetic-batch":"きっぷの組み合わせをお確かめください",
  "magnetic-incomplete":"乗車券と特急券をそろえてください",
  "magnetic-blank":"白紙券","magnetic-invalid":"磁気券利用不可","magnetic-expired":"きっぷの有効期間外","magnetic-sequence":"磁気券 入出場シーケンスNG","magnetic-shortfall":"乗り越し精算が必要です",
  "magnetic-jam":"磁気券搬送詰まり","magnetic-detection":"券検知異常"};
let cards=initialCards();
try {
  const saved=JSON.parse(localStorage.getItem(cardStorageKey));
  for(const id of Object.keys(cards)){
    const card=saved?.[id];
    if(typeof card?.inside!=="boolean" || !Array.isArray(card.history))continue;
    cards[id]={
      inside:card.inside,
      balance:Number.isSafeInteger(card.balance)&&card.balance>=0?Math.min(card.balance,maxSfBalance):initialSfBalance,
      balanceMode:balanceModes.includes(card.balanceMode)?card.balanceMode:"normal",
      shinkansenProduct:Object.hasOwn(shinkansenProducts,card.shinkansenProduct)?card.shinkansenProduct:"none",
      shinkansenEntryProduct:Object.hasOwn(shinkansenProducts,card.shinkansenEntryProduct)?card.shinkansenEntryProduct:null,
      conventionalInside:card.conventionalInside===true,
      transferSide:card.transferSide==="tx" || card.transferSide==="rx"?card.transferSide:null,
      history:card.history.filter(entry=>typeof entry?.direction==="string").slice(-12),
    };
  }
} catch {}
function saveCards(){
  try{localStorage.setItem(cardStorageKey,JSON.stringify(cards));}catch{}
}
function balanceLabel(balance,mode){
  if(mode==="infinite")return "∞（残高無限）";
  if(mode==="free")return sfNumber.format(balance)+"円（SF残高不要）";
  return Number.isFinite(balance)?sfNumber.format(balance)+"円":"—";
}
function updateCardDisplay(){
  const id=byId("card-id").value, card=cards[id];
  if(!card)return;
  byId("card-settings-heading").textContent="カード "+id+" の残高";
  byId("card-state").textContent="カード "+id+"　"+(card.inside?"入場済み（改札内）":"改札外")+"　SF "+balanceLabel(card.balance,card.balanceMode);
  byId("card-balance-mode").value=card.balanceMode;
  if(!shinkansenOperator && stationIsTransfer()){
    const origin=card.transferSide??(card.inside?"rx":"");
    byId("local-card-entry").value=origin;
    byId("card-state").textContent="カード "+id+"　"+(origin?stationSideLabel(origin)+"で入場済み":"入場記録なし")+"　SF "+balanceLabel(card.balance,card.balanceMode);
  }
  if(shinkansenOperator){
    byId("sf-fare-note").textContent=shinkansenOperator==="east"?
      "運賃は試験用。タッチでGo!新幹線と対象の定期券では出場時にSF精算します。":
      "運賃は試験用。EX予約の新幹線代はSFから引き去りません。";
    byId("shinkansen-card-product").value=card.shinkansenProduct??"none";
    byId("card-conventional-entry").checked=!!card.conventionalInside;
    const product=shinkansenProducts[card.shinkansenEntryProduct??card.shinkansenProduct??"none"];
    byId("card-state").textContent+="　"+product;
  }
  const log=byId("card-log");
  log.replaceChildren();
  byId("sf-scroll").scrollTop=0;
  if(!card.history.length){
    const row=document.createElement("tr"), cell=document.createElement("td");
    cell.colSpan=4;
    cell.textContent="履歴なし";
    row.append(cell);
    log.append(row);
  }
  for(const entry of [...card.history].reverse()){
    const time=Date.parse(entry.at);
    const row=document.createElement("tr");
    const values=[
      Number.isFinite(time)?sfDate.format(time):"—",
      entry.direction+(entry.product?"（"+(shinkansenProducts[entry.product]?.split("（")[0]??"新幹線")+"）":
        entry.response==="pass"?"（定期）":""),
      Number.isFinite(entry.charge)?"＋"+sfNumber.format(entry.charge)+"円":
        Number.isFinite(entry.debit)?(entry.debit?"−":"")+sfNumber.format(entry.debit)+"円":"—",
      balanceLabel(entry.balance,entry.balanceMode),
    ];
    for(const value of values){
      const cell=document.createElement("td");
      cell.textContent=value;
      row.append(cell);
    }
    log.append(row);
  }
  showTravelerMedia();
}
function commitCard(id,side,response,debit,journey){
  const card=cards[id];
  if(!card)return;
  card.inside=!!journey?.localTransferTo || side==="tx";
  card.transferSide=journey?.localTransferTo??null;
  if(journey?.product){
    card.shinkansenEntryProduct=card.inside?journey.product:null;
    card.conventionalInside=journey.transfer && !card.inside;
  }
  if(card.balanceMode==="normal")card.balance-=debit;
  if(fare.repeatCredit && response!=="pass")fare.repeatCredit.balanceText=balanceLabel(card.balance,card.balanceMode);
  card.history.push({direction:journey?.localTransferTo?stationSideLabel(side)+" → "+stationSideLabel(journey.localTransferTo):card.inside?"入場":"出場",at:new Date().toISOString(),
    response,debit,product:journey?.product,balance:card.balance,balanceMode:card.balanceMode});
  card.history=card.history.slice(-12);
  saveCards();
  updateCardDisplay();
}
function editCardBalance(add){
  if(fare.read)return;
  const id=byId("card-id").value, card=cards[id];
  const amount=byId("card-amount").valueAsNumber;
  const status=byId("card-settings-status");
  if(!Number.isInteger(amount) || amount<0 || amount>maxSfBalance || (add && amount===0)){
    status.textContent="金額を"+(add?"1":"0")+"〜20,000円の整数で入力してください。";
    return;
  }
  const balance=add?card.balance+amount:amount;
  if(balance>maxSfBalance){
    status.textContent="残高上限は20,000円です。チャージ可能額は"+sfNumber.format(maxSfBalance-card.balance)+"円です。";
    return;
  }
  const change=balance-card.balance;
  card.balance=balance;
  if(add)card.history.push({direction:"チャージ",at:new Date().toISOString(),charge:amount,balance});
  card.history=card.history.slice(-12);
  saveCards();
  updateCardDisplay();
  status.textContent="カード "+id+" の保存残高は"+sfNumber.format(balance)+"円です。";
  logEvent("IC",add?"試験カードにチャージ":"試験カード残高を指定",{card:id,change,balance});
}
function icReaderPoint(lane,side){
  const center=indicators.find(indicator=>indicator.side===side && indicator.object.tag==="ic")?.center;
  if(!center || !hasLaneReader(lane,side))return null;
  return [center[0]+gateX(lane),center[1],center[2]+facePose(lane.faceData[side])[3]];
}
function readCandidate(p,side=null){
  const lane=activeLane();
  return (side?[side]:laneSides).flatMap(side=>{
    const point=icReaderPoint(lane,side);
    if(!point)return [];
    const position=[point[0]-gateX(lane),point[1],point[2]-lane.offset];
    return [{side,position,distance:Math.hypot(p.x-position[0],p.z-position[2])}];
  })
    .sort((a,b)=>a.distance-b.distance)[0];
}
const fareMediaReach=.275;
const fareMediaDistance=(p,point)=>Math.hypot(p.x-point[0],p.z-point[2]);
function mediaReachHand(p,point){
  const [lateral]=passengerPlacement(p).local(point);
  const preferred=Math.abs(lateral)>passengerDimensions(p).shoulder*.42?Math.sign(lateral):p.preferredHand??1;
  const occupied=side=>stationBaggageGrip(p,side) || side===-1 && p.raisedBag || side===1 && p.walletSide;
  return occupied(preferred) && !occupied(-preferred)?-preferred:preferred;
}

function beginMediaReach(p,point,now,withPhone=false){
  const phoneHand=p.phoneHand??1;
  p.mediaHand=withPhone?phoneHand:p.walletSide && !p.magneticReach?1:mediaReachHand(p,point);
  p.phoneTransfer=null;
  return withPhone?now:freeMediaHand(p,p.mediaHand,now);
}

function freeMediaHand(p,side,now,stowUntil=0){
  const phoneHand=p.phoneHand??1;
  if(p.phone && side===phoneHand){
    const other=-phoneHand;
    const canTransfer=!stationBaggageGrip(p,other) && !(other===-1 && p.raisedBag) && !(other===1 && p.walletSide);
    const duration=320;
    p.phoneTransfer={from:phoneHand,to:canTransfer?other:0,at:now,duration};
    if(canTransfer)p.phoneHand=other;
    else p.phoneStowedUntil=Math.max(stowUntil,now+duration+500);
    return now+duration;
  }
  return now;
}

function presentCard(p,point,now){
  p.reader=point;
  p.cardHeld=true;
  p.cardAt=beginMediaReach(p,point,now,!!(p.phone && p.phoneTap));
  p.cardUpAt=null;
}
let chimeContext=null;
let chimeEpoch=0;
const gateSoundKey="eg40-sound-settings-v1";
const gateSoundSettings={volume:100,monitorVolume:100,ticket:{tx:"female",rx:"female"},lanes:{}};
try{Object.assign(gateSoundSettings,JSON.parse(localStorage.getItem(gateSoundKey)));}catch{}
const laneSoundSettings=lane=>Object.hasOwn(gateSoundSettings.lanes,lane.id)?gateSoundSettings.lanes[lane.id]:{};
const soundVolume=lane=>(lane?laneSoundSettings(lane).volume??gateSoundSettings.volume:gateSoundSettings.monitorVolume)/100;
function recordingDuration(kind){
  const recording=recordings[kind];
  if(!recording)return 0;
  const {pcm,sampleRate}=recording;
  const bytes=pcm.length*3/4-(pcm.endsWith("==")?2:pcm.endsWith("=")?1:0);
  return bytes*500/sampleRate;
}
function gateAudio(lane=activeLane()){
  return lane.audio??={outputs:{},system:null,rainbow:null,announcements:[]};
}
function gateSoundOutput(lane,type){
  return gateAudio(lane).outputs[type]??={requests:{},sources:new Set(),generation:0};
}
function stopGateSoundOutput(lane,type,keep=null){
  const output=lane.audio?.outputs[type];
  if(!output)return;
  output.generation++;
  for(const source of output.sources){
    if(source===keep)continue;
    source.onended=null;
    source.stop?.();
    output.sources.delete(source);
  }
}
function stopGateSystemAudio(lane,keepRainbow=false){
  const audio=gateAudio(lane);
  const speech=audio.system?.speech;
  audio.system=audio.jam=audio.detection=null;
  if(speech)window.speechSynthesis.cancel();
  if(!keepRainbow){
    audio.rainbow=null;
    audio.rainbowQueue=[];
    lane.rainbowLamps={};
  }
  audio.announcements.length=0;
  stopGateSoundOutput(lane,"system",audio.rainbow?.source);
}
function stopGateReaderAudio(lane){
  stopGateSoundOutput(lane,"ic");
}
function stopGateAudio(lane){
  stopGateSystemAudio(lane);
  stopGateReaderAudio(lane);
  stopGateSoundOutput(lane,"shutter");
}
function* liveGateSources(lane){
  for(const output of Object.values(lane.audio?.outputs??{}))yield* output.sources;
}
function saveSoundSettings(){
  try{localStorage.setItem(gateSoundKey,JSON.stringify(gateSoundSettings));}catch{}
  for(const lane of layoutLanes){
    for(const source of liveGateSources(lane))source.volumeGain.gain.value=soundVolume(lane);
  }
  for(const playback of [monitorAlarmAudio,...monitorEg40Clips]){
    if(playback?.source.volumeGain)playback.source.volumeGain.gain.value=soundVolume(null);
  }
}
function updateLaneSoundFields(lane){
  const values=laneSoundSettings(lane);
  byId("lane-volume").value=values.volume??"";
  byId("lane-volume").disabled=!lane.id;
  byId("lane-volume-label").textContent=lane.id?laneNumber(lane)+"号機の音量（%）":"号機の音量（%）";
  for(const side of laneSides){
    const field=byId("ticket-voice-lane-"+side);
    if(field){field.value=values[side]??"inherit";field.disabled=!lane.id;}
  }
}
function setupSoundSettings(){
  for(const [id,key] of [["gate-volume","volume"],["monitor-volume","monitorVolume"],["lane-volume","volume"]]){
    const field=byId(id), individual=id==="lane-volume";
    if(!individual)field.value=gateSoundSettings[key];
    field.addEventListener("change",()=>{
      const settings=individual?(gateSoundSettings.lanes[selectedLane().id]??={}):gateSoundSettings;
      const value=field.valueAsNumber;
      if(individual && !field.value)delete settings[key];
      else if(Number.isFinite(value))settings[key]=clamp(value,0,100);
      field.value=settings[key]??"";
      saveSoundSettings();
    });
  }
  if(!recordings["ticket-female"])return;
  byId("ticket-voice-settings").hidden=false;
  for(const side of laneSides)for(const individual of [false,true]){
    const label=document.createElement("label"),field=document.createElement("select");
    field.id="ticket-voice-"+(individual?"lane":"common")+"-"+side;
    const options=[["off","再生しない"],["female","女性"],["male","男性"]];
    if(individual)options.unshift(["inherit","共通設定"]);
    for(const [value,name] of options){
      const option=document.createElement("option");
      option.value=value;
      option.textContent=name;
      field.append(option);
    }
    field.value=individual?"inherit":gateSoundSettings.ticket[side];
    field.addEventListener("change",()=>{
      const values=individual?(gateSoundSettings.lanes[selectedLane().id]??={}):gateSoundSettings.ticket;
      if(field.value==="inherit")delete values[side];
      else values[side]=field.value;
      saveSoundSettings();
    });
    label.textContent=(individual?"この号機":"共通")+"・"+(side==="tx"?"入場側":"出場側");
    label.append(field);
    byId("ticket-voice-fields").append(label);
  }
  updateLaneSoundFields(selectedLane());
}
const isOperating=()=>byId("operation-mode").value==="operate";
const cabinetLabel=side=>side==="tx"?"右側筐体":"左側筐体";
const endLabel=side=>stationIsTransfer()?stationSideLabel(side):
  side==="tx"?"入場側・改札外":"出場側・改札内";
function allows(side,lane=activeLane()){
  const mode=lane===activeLane()?laneMode:lane.mode;
  return lane.valid && (mode==="both" || mode===(side==="tx"?"entry":"exit"));
}
const laneResetDurationMs=2000;
// Provisional EG-7000 timing from the station observation.
const breakthroughDurationMs=35000,breakthroughPeriodMs=1900;
const silentBreakthroughMs=3000;
const oppositeIcError=(state,side)=>!!state?.errorSide && state.errorSide!==side;
function unfinishedRetryAlarm(lane,side){
  const alarm=lane.unpaidAlarm, state=lane.fare;
  return alarm?.afterUnfinished && !alarm.breached && !alarm.track.done &&
    alarm.entrySide===side && alarm.side===side && state.errorKind==="unfinished" && state.errorSide===side &&
    (state.errorTrack==null || state.errorTrack===alarm.track.id)?alarm:null;
}
function canRead(side,lane=activeLane()){
  const state=lane.fare;
  return !!state && gateHumanDetectionEnabled(lane) && !lane.reset && (!lane.unpaidAlarm || !!unfinishedRetryAlarm(lane,side)) &&
    !magneticPickupLocked(lane) && !magneticReaderHeld(lane,side) && !ticketTransportBusy(lane) &&
    hasLaneReader(lane,side) && allows(side,lane) && fareAllowsNewRead(state,side) &&
    (!state.credits.length || side===state.side);
}
const insideGateHousing=(person,lane)=>Math.abs(person.x)<=.5 && inLane(person.z,lane);
const fareOccupied=()=>liveSensorTravelers().some(traveler=>traveler.session.lowerSeen) ||
  [...blockedThrough].some(id=>lowerTrackingBeams.has(id));
const liveSensorTravelers=()=>activeSensorTravelers(passage);
function oppositeCreditEntry(lane){
  const alarm=lane.unpaidAlarm, state=lane.fare;
  // A fresh entry against opposite-direction credits uses its own warning.
  return !!(alarm?.kind==="no-ticket" && state?.credits.length &&
    alarm.entrySide===alarm.side && alarm.entrySide!==state.side &&
    !state.credits.includes(alarm.track.credit));
}
const reverseSurplusAlarm=()=>oppositeCreditEntry(activeLane());
const ordinaryFareError=()=>!!fare.errorKind && fare.errorKind!=="unfinished";
function alarmHeld(lane=activeLane()){
  const alarm=lane.unpaidAlarm;
  if(!alarm || alarm.breached)return false;
  if(lane!==activeLane())return !!alarm.held;
  return fare.credits.includes(alarm.departingCredit) ||
    liveSensorTravelers().some(traveler=>traveler!==alarm.track && fare.credits.includes(traveler.credit));
}
const sensorAlarmHidden=(lane=activeLane())=>alarmHeld(lane) || !!(lane.unpaidAlarm && ticketTransportBusy(lane));
const activeSensorSide=(lane=activeLane())=>sensorAlarmHidden(lane)?null:lane.unpaidAlarm?.side??null;
function gateBlockedSide(lane=activeLane()){
  const alarm=lane.unpaidAlarm,state=lane.fare;
  if(alarm && !alarmHeld(lane))return alarm.side;
  if(!state?.errorKind || fareErrorHeld(state))return null;
  const session=lane===activeLane()?passage:stationTraffic.get(lane.id)?.passage;
  if(state.credits.length && session && activeSensorTravelers(session).some(traveler=>state.credits.includes(traveler.credit)))return null;
  return state.errorSide;
}
function syncTravelerAlarm(){
  if(!passenger)return;
  const alarm=activeLane().unpaidAlarm;
  passenger.noTicket=alarm?.kind==="no-ticket";
  passenger.directionError=alarm?.kind==="direction"?alarm.side:null;
  passenger.blockSide=gateBlockedSide();
}
function availableFareCredit(traveler,side,departing=[]){
  if(fare.credits.includes(traveler?.credit) && traveler.creditSide===side)return traveler.credit;
  if(fare.side!==side)return null;
  const reserved=[...liveSensorTravelers(),...departing];
  return fare.credits.find(credit=>!reserved.some(other=>other!==traveler && other.credit===credit))??null;
}
function assignFareCredit(traveler,credit,side){
  traveler.credit=credit;
  traveler.creditSide=side;
  traveler.session.credit=credit;
  if(traveler===passage.traveler)passage.credit=credit;
}
function readerTrackedTraveler(side,owner){
  const entrance=side==="tx"?positionStations.length-1:0;
  const tracks=liveSensorTravelers().filter(t=>t.session.side===side && t.session.lowerSeen);
  // A paid decision may have reserved a surplus credit before the touch.
  // Only reuse that reservation for the person actually at the reader.
  const own=owner && tracks.find(t=>t.readerOwner===owner);
  if(own)return own;
  return tracks.filter(t=>!t.credit && (!owner || !t.readerOwner || t.readerOwner===owner))
    .sort((a,b)=>Math.abs((a.session.position?.rear??entrance)-entrance)-
      Math.abs((b.session.position?.rear??entrance)-entrance))[0]??null;
}
function associateGateCardRead(read){
  read.retryAlarm=unfinishedRetryAlarm(activeLane(),read.side);
  read.trackId=(read.retryAlarm?.track??readerTrackedTraveler(read.side,read.magneticOwner))?.id??null;
  syncMagneticShutters([activeLane()]);
}
const gateHumanDetectionEnabled=lane=>lane.humanDetectionEnabled!==false && !lane.stationGroupOpening;

function restingFlapClosed(lane,pair){
  if(lane.reset || lane.stationService || !lane.valid || !hasPhysicalFlap(lane,pair))return false;
  if(!gateHumanDetectionEnabled(lane) && lane.mode!=="stop")return false;
  const blocked=gateBlockedSide(lane);
  if(blocked)return pair===farPair(blocked);
  const forgotten=!model.extras.station_shinkansen && magneticPickupInterlock(lane);
  if(forgotten || lane.mode==="stop"){
    const station=stationTraffic.get(lane.id);
    const inside=p=>p && inLane(p.z,lane) && p.x>barrierX["rx-end"]+.035 && p.x<barrierX["tx-end"]-.035;
    const trapped=station?.actors.find(inside)??(lane===activeLane() && inside(passenger)?passenger:
      station && stationPlayer?.station===station && inside(stationPlayer)?stationPlayer:null);
    let exit=null;
    if(trapped){
      const returning=trapped.stationRecovery?trapped.stationRecovery.direction===(trapped.side==="tx"?1:-1):
        !trapped.passed && !trapped.completed && trapped.readResult!=="accepted";
      exit=farPair(returning?oppositeSide(trapped.side):trapped.side);
    }
    return pair!==exit && (lane.mode==="stop" || pair===farPair(forgotten.side));
  }
  if(lane.returnTicketGate && lane.mode!=="stop"){
    const paper=lane.ticketHandler;
    // The leading paid traveler must be able to leave while a successor
    // is reading or waiting to pick up their own paper. Otherwise each
    // blocks the other on opposite sides of the outlet.
    const head=lane.fare?.credits[0];
    const side=lane.mode==="entry"?"tx":lane.mode==="exit"?"rx":
      head?lane.fare.side:paper?.side??lane.returnTicketFlapSide;
    return !!side && pair===farPair(side) && (!head || magneticWaitingForPickup(lane,head));
  }
  return !lane.fare?.credits.length && lane.fare?.closeAt==null &&
    ((lane.mode==="entry"&&pair==="rx-end") || (lane.mode==="exit"&&pair==="tx-end"));
}
const farPair=side=>side==="tx"?"rx-end":"tx-end";
const inLane=(z,lane=activeLane())=>Math.abs(z)<=(lane.width??standardClearance)/2-.037+1e-6;
const reverseFlapYieldTime=.85;


function applyStandby(immediate=false){
  if(isOperating()&&!activeLane().reset)syncTravelerAlarm();
  for(const pair of ["tx-end","rx-end"]){
    let close;
    if(activeLane().reset)close=false;
    else if(!isOperating())close=byId("flap-"+pair).value==="closed";
    else close=restingFlapClosed(activeLane(),pair);
    setFlap(pair,hasPhysicalFlap(activeLane(),pair)&&!!close,immediate);
  }
}
