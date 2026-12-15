function stationNumber(id,limit){
  const value=byId(id).valueAsNumber;
  return Number.isFinite(value)?clamp(value,0,limit):0;
}
const stationTravelPurposes=["work","college","teen","pupil","errand","tour","visitor","business","senior","family","admission","railfan"];
function stationSeason(){
  const value=byId("station-season").value;
  return ["spring","summer","autumn","winter"].includes(value)?value:
    ["winter","spring","summer","autumn","winter"][Math.floor((new Date().getMonth()+1)/3)];
}
function stationComposition(){
  const weights=stationTravelPurposes.map((_,i)=>stationNumber("station-share-"+i,100));
  const sum=weights.reduce((a,b)=>a+b,0);
  const enabled=byId("station-mix-enabled").checked && sum>0;
  const text=enabled?"合計 "+Number(sum.toFixed(2))+"　"+(Math.abs(sum-100)<.001?"指定どおりの割合":"比率を100%に換算"):"自動設定";
  if(byId("station-mix-total").textContent!==text)byId("station-mix-total").textContent=text;
  return enabled?{sum,weights}:null;
}
function stationPurpose(mix){
  if(!mix)return null;
  let draw=stationRandom()*mix.sum;
  return stationTravelPurposes.find((_,i)=>(draw-=mix.weights[i])<0);
}
function readStationProfile(date=new Date()){
  const mode=byId("station-clock").value;
  const custom=mode!=="now" && mode!=="specified";
  let day=Number(byId("station-day").value)||0;
  let clock=byId("station-clock-time").value||"08:00";
  if(mode==="now"){
    const parts=Object.fromEntries(stationClockFormatter.formatToParts(date).map(({type,value})=>[type,value]));
    day=stationDays.indexOf(parts.weekday);
    clock=parts.hour+":"+parts.minute;
  }
  const hour=Number(clock.split(":")[0]);
  const segment=custom?"weekdayDay":hour<6 || hour>=22?"quiet":day===0 || day===6?"weekend":
    hour<10?"weekdayAM":hour>=16?"weekdayPM":"weekdayDay";
  const transfer=stationIsTransfer();
  const [label,tx,rx,ticket,ic,errors,luggage,children,older]=(transfer && stationUseShinkansen?stationTransferProfiles:stationProfiles)[segment];
  const current={mix:stationComposition(),season:stationSeason(),label,day,clock,custom,luggage,children,older,transfer,
    rates:{tx:custom?stationNumber(stationRateIds.tx,120):tx,rx:custom?stationNumber(stationRateIds.rx,120):rx},
    ticket:custom?stationNumber("station-ticket-rate",100):ticket,
    ic:custom?stationNumber("station-pass-rate",100):ic,
    errors:custom?stationNumber("station-error-rate",100):errors};
  return current;
}
function updateStationProfile(profile=readStationProfile(),keepValues=false){
  if(stationProfile?.custom && !profile.custom){
    stationCustomSettings=stationProfileControls.map(id=>byId(id).value);
  }else if(stationProfile && !stationProfile.custom && profile.custom && stationCustomSettings && !keepValues){
    stationProfileControls.forEach((id,index)=>{byId(id).value=stationCustomSettings[index];});
    profile=readStationProfile();
  }
  stationProfile=profile;
  const mode=byId("station-clock").value;
  byId("station-day-field").hidden=mode!=="specified";
  byId("station-time-field").hidden=mode!=="specified";
  for(const [id,value] of Object.entries({"station-entry-rate":profile.rates.tx,"station-exit-rate":profile.rates.rx,
    "station-ticket-rate":profile.ticket,"station-pass-rate":profile.ic,"station-error-rate":profile.errors})){
    const field=byId(id);
    if(!profile.custom && Number(field.value)!==value)field.value=String(value);
  }
  const gateType=profile.transfer?"乗換改札":"通常改札";
  const detail=profile.custom?(stationUseShinkansen?(shinkansenOperator==="east"?"JR東日本の新幹線":"東海道新幹線")+"・"+gateType:profile.transfer?gateType:""):
    stationDays[profile.day]+"曜 "+profile.clock+"（日本時間）　"+profile.label;
  if(byId("station-profile").textContent!==detail)byId("station-profile").textContent=detail;
  if(monitorReady && (byId("gate-monitor").open || monitorPipWindow)){
    const stamp=mode+profile.day+profile.clock;
    if(stationMonitorStamp!==stamp){stationMonitorStamp=stamp;updateMonitorClock();}
  }
}
function updateStationGateType(){
  const transfer=stationIsTransfer();
  byId("station-entry-rate-label").textContent=transfer?stationSideLabel("tx")+" → "+stationSideLabel("rx")+"（人／分）":"入場（人／分）";
  byId("station-exit-rate-label").textContent=transfer?stationSideLabel("rx")+" → "+stationSideLabel("tx")+"（人／分）":"出場（人／分）";
  byId("passenger-entry-tx").textContent=transfer?stationSideLabel("tx"):"入場側（改札外）";
  byId("passenger-entry-rx").textContent=transfer?stationSideLabel("rx"):"出場側（改札内）";
  for(const side of laneSides)byId("station-fixture-"+side).textContent=stationSideLabel(side,transfer);
  const local=transfer && !stationUseShinkansen;
  byId("local-card-entry-field").hidden=!local;
  byId("local-transfer-ticket").hidden=!local;
  if(!local && byId("magnetic-kind").value==="local-transfer")byId("magnetic-kind").value="single";
  byId("station-local-only-scenario").hidden=!transfer || !stationUseShinkansen;
  if((!transfer || !stationUseShinkansen) && byId("station-scenario").value==="local-only")byId("station-scenario").value="hesitate";
}
let stationMonitorStamp=null;
function stationRandom(){
  stationSeed=(Math.imul(stationSeed,1664525)+1013904223)>>>0;
  return stationSeed/4294967296;
}
const stationCaseHandleZ=19.5; // cm from the traveller, next to the inside rim
// Set the handle to a detent that leaves some elbow flex at the longest
// reach. A stooped shoulder sits farther forward relative to the wheels.
function stationCaseHandleCm(height,largeCase,figure){
  const upright={height,figure,posture:figure.stoop?"stoop":"upright"};
  const body=passengerDimensions(upright);
  const [x,y,z]=upperBodyTransform(upright).point([body.shoulder*.89,body.collar-.016*height,0]);
  const reach=.993*(body.upperArmLength+body.forearmLength+.17*body.handLength);
  const behind=stationCaseHandleZ/cabinetLengthCm-z,beside=(largeCase?.268:.288)*stationMeters-x;
  const grip=y-Math.sqrt(Math.max(0,reach**2-behind**2-beside**2));
  return clamp(2*Math.round(grip*cabinetLengthCm/2),largeCase?78:62,106);
}

function stationBagParts(kind,height,largeCase,caseHand,grip){
  const scale=1/cabinetLengthCm, stature=height*cabinetLengthCm;
  const fabric=[.17,.25,.34,1],details=[.36,.47,.57,1],metal=[.58,.62,.64,1],black=[.095,.105,.115,1];
  const box=(min,max,color,wheel=false)=>({min:min.map(v=>v*scale),max:max.map(v=>v*scale),color,wheel});
  if(kind==="wheelchair")return [
    box([-22,45,-23],[22,51,18],black),box([-20,49,18],[20,88,24],fabric),
    box([-19,8,-53],[19,12,-37],metal),
    ...[-1,1].flatMap(side=>[
      box([side*26-3,0,-22],[side*26+3,58,36],black,true),
      box([side*26-3.3,9,-13],[side*26+3.3,49,27],metal,true),
      box([side*21-2.5,0,-43],[side*21+2.5,16,-27],black,true),
      box([side*20-2,43,-16],[side*20+2,68,22],metal),
      box([side*20-3,66,-23],[side*20+3,70,23],black),
    ]),
  ];
  const hip=stature*.43,chest=stature*.72;
  if(kind==="pack")return [box([-14,chest-19,6],[14,chest+15,21],fabric),
    box([-11,chest-12,21],[11,chest+6,24],details)];
  if(kind==="shoulder")return [box([-25,hip-9,-7],[-12,hip+15,9],[.46,.29,.16,1]),
    box([-19,hip+15,3],[-16,chest+2,6],[.30,.20,.14,1])];
  if(kind==="shopping")return [box([-24,hip-22,-6],[-13,hip-1,11],[.72,.61,.40,1]),
    box([-20,hip-1,1],[-17,hip+5,5],[.51,.40,.23,1])];
  if(kind==="duffel")return [box([11,hip-23,-11],[25,hip-3,17],[.33,.23,.30,1]),
    box([15,hip-3,0],[21,hip+4,4],black)];
  if(kind==="suitcase"){
    const part=(min,max,color,wheel)=>caseHand===1?box(min,max,color,wheel):
      box([-max[0],min[1],min[2]],[-min[0],max[1],max[2]],color,wheel);
    const rim=largeCase?72:52,handle=stationCaseHandleZ;
    const outer=largeCase?30:23;
    return [part([2,5,18],[largeCase?32:25,largeCase?73:53,40],[.32,.42,.46,1]),
      part([6,14,40],[largeCase?28:21,largeCase?65:45,41],details),
      part([10,rim,handle-1.5],[12,grip,handle+1.5],metal),part([20,rim,handle-1.5],[22,grip,handle+1.5],metal),
      part([9,grip-1.5,handle-1.5],[23,grip+1.5,handle+1.5],black),
      ...[4.5,outer].flatMap(x=>[22,36].map(z=>part([x-1.6,0,z-3.5],[x+1.6,7,z+3.5],black,true)))];
  }
  if(kind==="stroller")return [box([-19,31,-63],[19,51,-20],[.30,.35,.33,1]),
    box([-17,51,-47],[17,66,-25],[.40,.48,.44,1]),box([-3,22,-61],[3,33,-18],metal),
    box([-16,45,-25],[-13,79,-13],metal),box([13,45,-25],[16,79,-13],metal),box([-17,77,-16],[17,81,-12],black),
    ...[-1,1].flatMap(side=>[-52,-25].map(z=>box([side*20-3,0,z-8],[side*20+3,16,z+8],black,true)))];
  return [];
}

function stationBaggageFrame(p){
  const facing=p.baggageFacing??p.facing;
  if(p.baggage!=="suitcase")return {facing,x:p.x,z:p.z};
  // The casters can trail a turn. Swivel around the hand on the bar,
  // otherwise the entire arm is pulled along the case's orbit.
  const handleX=p.caseHand*.16*stationMeters,handleZ=stationCaseHandleZ/cabinetLengthCm;
  const c=Math.cos(p.facing),s=Math.sin(p.facing);
  const dc=c-Math.cos(facing),ds=s-Math.sin(facing);
  const shift=p.caseOffset??0,pull=p.casePull??0;
  return {facing,x:p.x+c*shift-s*pull+dc*handleX+ds*handleZ,z:p.z-s*shift-c*pull-ds*handleX+dc*handleZ};
}

function stationBaggageBounds(p){
  const placement=passengerPlacement(stationBaggageFrame(p));
  const axes=[[1,0,0],[0,1,0],[0,0,1]].map(placement.vector);
  return p.baggageParts.map(({min,max})=>({center:placement.point([0,0,0]),axes,min,max,
    material:{reflectance:29,gloss:.14,roughness:.48}}));
}

function stationBaggageGrip(p,side){
  const grip=p.baggage==="wheelchair"?[side*20,70,-12]:p.baggage==="stroller"?[side*14,79,-13]:
    p.baggage==="suitcase" && side===p.caseHand?[side*16,p.caseGrip,stationCaseHandleZ]:null;
  if(!grip)return null;
  return passengerPlacement(stationBaggageFrame(p)).point(grip.map(cm=>cm/cabinetLengthCm));
}

function stationLuggageAppearance(p,height){
  const parts=stationBagParts(p.baggage,height,p.largeCase,p.caseHand,p.caseGrip);
  if(!["pack","suitcase"].includes(p.baggage))return parts;
  const style=p.bagStyle??0, tone=stationLuggageColors[style];
  const cm=v=>v/cabinetLengthCm;
  const add=(min,max,color,round=false)=>parts.push({min,max,color,round});
  const [body,pocket]=parts;
  body.color=tone;
  body.round=true;
  pocket.color=tone.map((v,i)=>i===3?1:v*(p.baggage==="pack"?1.12:.83));
  pocket.round=true;
  const trim=[.13,.14,.15,1],metal=[.57,.60,.62,1];
  if(p.baggage==="pack"){
    const y=pocket.max[1]-cm(2),back=pocket.max[2]+cm(.2);
    const mid=body.max[2]-cm(6);
    for(const side of [-1,1]){
      const center=side*cm(13.8);
      add([center-cm(1.5),body.min[1]+cm(2),mid-cm(5.2)],
          [center+cm(1.5),body.min[1]+cm(13.1),mid+cm(2.7)],pocket.color,true);
      add([center-cm(1.6),body.min[1]+cm(12.2),mid-cm(4.3)],
          [center+cm(1.6),body.min[1]+cm(12.9),mid+cm(2.1)],trim);
    }
    add([pocket.min[0]+cm(2),y,back-cm(.3)],[pocket.max[0]-cm(2),y+cm(.5),back],trim);
    add([cm(3),y-cm(2),back-cm(.28)],[cm(4),y+cm(.2),back+cm(.1)],metal);
    if(style%3===0){
      add([cm(-5),body.max[1]-cm(2),cm(13)],[cm(5),body.max[1]+cm(2.4),cm(15)],trim,true);
    }else if(style%3===1){
      for(const hand of [-1,1]){
        const [a,b]=[hand*9,hand*11].sort((x,y)=>x-y).map(cm);
        add([a,body.min[1]+cm(2),cm(8)],[b,body.max[1]-cm(1),cm(23)],trim,true);
      }
    }else{
      add([cm(-5),pocket.min[1]+cm(3),back-cm(.25)],[cm(5),pocket.min[1]+cm(7),back+cm(.2)],
        [.53,.47,.38,1],true);
    }
  }else{
    const front=pocket.max[2]+cm(.37),span=pocket.max[0]-pocket.min[0];
    if(style%3!==1){
      for(let i=1;i<5;i++){
        const x=pocket.min[0]+span*i/5;
        add([x-cm(.32),pocket.min[1]+cm(2),front-cm(.6)],
          [x+cm(.32),pocket.max[1]-cm(2),front],style%3===2?metal:pocket.color,true);
      }
    }else{
      const y=pocket.max[1]-cm(4);
      add([pocket.min[0]+cm(.8),y,front-cm(.6)],[pocket.max[0]-cm(.8),y+cm(.55),front],trim);
    }
    const x=(body.min[0]+body.max[0])/2,z=body.max[2]-cm(8),y=body.max[1];
    const face=body.min[2];
    const shell=body.color.map((v,i)=>i===3?1:v*1.14);
    for(let i=-2;i<=2;i++){
      const strip=x+i*(body.max[0]-body.min[0])*.14;
      add([strip-cm(.43),body.min[1]+cm(6),face-cm(.28)],[strip+cm(.43),y-cm(6),face+cm(.36)],shell,true);
    }
    const bandZ=body.min[2]+cm(11);
    add([body.min[0]-cm(.1),body.min[1]+cm(2),bandZ],[body.max[0]+cm(.1),y+cm(.1),bandZ+cm(.72)],trim);
    if(style%2){
      const tagX=body.max[0]-cm(6.7);
      add([tagX,y-cm(8),body.max[2]],[tagX+cm(3.9),y-cm(1.6),body.max[2]+cm(.21)],[.89,.78,.57,1]);
      add([tagX+cm(.6),y-cm(6.7),body.max[2]+cm(.21)],[tagX+cm(3.3),y-cm(5),body.max[2]+cm(.26)],trim);
    }
    add([x-cm(4),y-cm(.5),z],[x+cm(4),y+cm(1.3),z+cm(2.4)],trim,true);
  }
  return parts;
}

function appendStationLuggageShell(vertices,{min,max}){
  const [x0,y0,z0]=min,[x1,y1,z1]=max;
  const radius=Math.min(x1-x0,y1-y0,z1-z0)*.22;
  const corners=[[x1-radius,y1-radius],[x0+radius,y1-radius],[x0+radius,y0+radius],[x1-radius,y0+radius]];
  const edge=corners.flatMap(([x,y],i)=>Array.from({length:4},(_,j)=>{
    const angle=(i+j/3)*Math.PI/2;
    return [x+radius*Math.cos(angle),y+radius*Math.sin(angle)];
  }));
  const center=[(x0+x1)/2,(y0+y1)/2];
  const inset=point=>point.map((value,i)=>value+(center[i]-value)*.10);
  for(let index=0;index<edge.length;index++){
    const a=edge[index], b=edge[(index+1)%edge.length], ai=inset(a), bi=inset(b);
    const side=unit([b[1]-a[1],a[0]-b[0],0]);
    appendQuad(vertices,[[...a,z0+radius],[...b,z0+radius],[...b,z1-radius],[...a,z1-radius]],side);
    for(const hand of [-1,1]){
      const outer=hand===1?z1-radius:z0+radius,face=hand===1?z1:z0;
      const bevel=hand===1?[[...a,outer],[...b,outer],[...bi,face],[...ai,face]]:
        [[...b,outer],[...a,outer],[...ai,face],[...bi,face]];
      appendQuad(vertices,bevel,unit([side[0],side[1],hand]));
      const points=hand===1?[[...center,face],[...ai,face],[...bi,face]]:
        [[...center,face],[...bi,face],[...ai,face]];
      for(const point of points)vertices.push(...point,0,0,hand);
    }
  }
}

function drawStationBaggage(p,offset,depth=0,lane=null){
  if(!p.baggage)return;
  const cm=Math.round(p.height*cabinetLengthCm/4)*4;
  const styled=["pack","suitcase"].includes(p.baggage);
  const key=[p.baggage,p.caseGrip??cm,Number(!!p.largeCase),p.caseHand,styled?p.bagStyle??0:0].join(":");
  if(!stationBagMeshes.has(key)){
    const batches=new Map();
    for(const part of stationLuggageAppearance(p,cm/cabinetLengthCm)){
      const name=part.color.join(",");
      if(!batches.has(name))batches.set(name,{color:part.color,vertices:[]});
      const {vertices}=batches.get(name);
      if(part.wheel){
        const y=(part.min[1]+part.max[1])/2,z=(part.min[2]+part.max[2])/2;
        appendTube(vertices,[part.min[0],y,z],[part.max[0],y,z],(part.max[1]-part.min[1])/2,true);
      }else if(part.round)appendStationLuggageShell(vertices,part);
      else appendBox(vertices,part);
    }
    if(stationBagMeshes.size>=180){
      const oldest=stationBagMeshes.keys().next().value;
      for(const mesh of stationBagMeshes.get(oldest))gl.deleteBuffer(mesh.buffer);
      stationBagMeshes.delete(oldest);
    }
    stationBagMeshes.set(key,[...batches.values()].map(({vertices,color})=>upload(new Float32Array(vertices),color,"luggage")));
  }
  const {x,z,facing}=stationBaggageFrame(p);
  const pose=gateRenderPose(lane,[Math.cos(facing),Math.sin(facing),x+depth,z+offset]);
  if(p.sceneLift)pose.push(p.sceneLift);
  for(const mesh of stationBagMeshes.get(key))draw(mesh,pose);
}

function stationSuggestedFareFault(magnetic,side,transfer,key){
  const choices=magnetic?["invalid","wrong-record","blank","unsupported",side==="rx"?"shortfall":"invalid",
    stationUseShinkansen?"incomplete":"wrong-record"]:["short-tap","short-tap","short-tap","wrong-record",
    "multiple-cards",side==="rx" || transfer?"balance":"declined",stationUseShinkansen?"wrong-record":"declined"];
  return choices[(key>>>16)%choices.length];
}

// Coordinated dress and movement preferences. They are stable for a journey,
// while the actor's current goal and their observations still drive decisions.
const stationTravelStyles={
  school:{clothes:["blazer","polo","hoodie","sweatshirt"],turn:6.4,arm:1.14,spacing:.85},
  office:{clothes:["blazer","shirt","blazer","coat"],turn:5.9,arm:.84,spacing:.91},
  dayTrip:{clothes:["denim","fieldJacket","stripe","puffer","hoodie"],turn:4.9,arm:1,spacing:1.26},
  senior:{clothes:["cardigan","gilet","wool","coat","fieldJacket"],turn:4,arm:.7,spacing:1.34},
  parent:{clothes:["nylon","tee","cardigan","sweatshirt"],turn:4.5,arm:.85,spacing:1.24},
  sport:{clothes:["nylon","hoodie","polo","tee"],turn:6.3,arm:1.17,spacing:.96},
  casual:{clothes:Object.keys(garments),turn:5.6,arm:1,spacing:1}
};
function makeStationActor(side,options={},profile=readStationProfile(),arrivalMagnetic){
  const direction=side==="tx"?1:-1;
  const purpose=options.purpose,season=profile.season??stationSeason();
  const magnetic=options.magnetic??arrivalMagnetic??(stationRandom()*100<profile.ticket);
  const bad=options.bad??(!!options.fareFault || stationRandom()*100<profile.errors);
  const specialIc=!magnetic && stationRandom()*100<profile.ic;
  const number=++stationSerial;
  const identity=options.figure==null?number^stationBehaviorSeed:number;
  const behaviorKey=Math.imul(identity,2246822519)>>>0;
  const rare=behaviorKey%4096;
  const reserved=stationUseShinkansen && !magnetic && (options.ex??specialIc);
  const product=!stationUseShinkansen || magnetic?null:options.product??(shinkansenOperator==="east"?
    reserved?"eticket":rare%6===0?"frex":"go":reserved?"ex":"frex");
  const ex=product==="ex";
  const commuter=purpose?["work","college","teen"].includes(purpose):!magnetic && (stationUseShinkansen?product==="frex" || product==="commuter":specialIc);
  const unfamiliar=purpose?["visitor","tour"].includes(purpose):stationUseShinkansen && options.figure==null && rare%100<(profile.transfer?43:22);
  // A scenario can select the outcome. Automatic EX travelers use an approximate 20% share.
  const forgetExSlip=ex && side==="tx" && (options.forgetExSlip??(options.figure==null && rare%5===1));
  const seated=options.wheelchair??(options.figure==null && rare<20);
  // Automatic scenarios use about one deliberate attempt per 16,384 arrivals.
  // The manually selected scenarios still produce the requested behavior.
  const age=stationRandom(), woman=stationRandom()<.50;
  const customFigure=purpose==="pupil"?"child":purpose==="senior"?(woman?"olderWoman":"olderMan"):purpose?(woman?"woman":"man"):null;
  const baseFigure=stationFigures[options.figure??customFigure??(age<profile.children*.22?"schoolChild":
    age<profile.children+profile.older?(woman?"olderWoman":"olderMan"):(woman?"woman":"man"))];
  const hairstyles=!baseFigure.longHair?["cropped","part","wavy","side-swept","quiff","fringe","curtain"]:
    baseFigure.stoop?["short-wave","bob","part","bun","short-wave","swept-bob"]:
    ["swept-bob","ponytail","layered","part","bun","fringe","curtain","lob","wave","bob","low-tail","long-part"];
  const hairStyle=hairstyles[(behaviorKey>>>19)%hairstyles.length];
  // Cosmetic choices have a separate stream. Changing a palette must not
  // change a trip, a fare, the person's habits or subsequent arrivals.
  let lookSeed=identity^0x782fea15;
  const appearance=()=>{
    lookSeed=Math.imul(lookSeed^(lookSeed>>>16),0x45d9f3b);
    return (lookSeed>>>0)/4294967296;
  };
  const dye=appearance(),grey=baseFigure.stoop && appearance()<.64;
  const hair=grey?[.37,.355,.34]:dye<.52?[.071,.061,.063]:dye<.81?[.136,.099,.078]:
    dye<.94?[.23,.146,.088]:dye<.98?[.35,.208,.125]:[.61,.45,.31];
  const shade=.80+appearance()*.45;
  const tone=appearance(),warmth=(appearance()-.5)*.064;
  const complexion=tone<.86?.77+appearance()*.21:tone<.965?.64+appearance()*.15:.39+appearance()*.27;
  const figure={...baseFigure,hairStyle,
    hairColor:[...hair.map(value=>value*shade),1],
    skinColor:[complexion,complexion*(.67+complexion*.12)+warmth,complexion*(.45+complexion*.21)+warmth,1],
    mask:appearance()<(profile.transfer?.24:.15),coatLength:appearance()*.068,
    looseFit:appearance()<.42};
  const stature=stationRandom();
  const height=Math.round(seated?126+stature*16:purpose==="teen"?148+stature*(woman?18:29):
    figure.min+stature*(figure.max-figure.min))/cabinetLengthCm;
  const bagRoll=stationRandom();
  const travelBag=purpose==="visitor" || purpose==="tour" || purpose==="business";
  const purposeBag=travelBag && bagRoll<.57?"suitcase":(["teen","pupil","college","railfan"].includes(purpose)?"pack":
    purpose==="errand" && bagRoll<.58?"shopping":purpose==="family"?"shoulder":purpose==="work"?"shoulder":null);
  const smallBags=stationUseShinkansen?["pack","shoulder","duffel","pack"]:["pack","shoulder","shopping","pack"];
  const baggage=seated?"wheelchair":options.baggage??purposeBag??(figure.label!=="子供" && bagRoll<profile.children*.10?"stroller":
    bagRoll<profile.luggage*(stationUseShinkansen?.72:.135)?"suitcase":
    bagRoll<(stationUseShinkansen?.79:.59)?smallBags[Math.floor(stationRandom()*smallBags.length)]:null);
  const largeCase=baggage==="suitcase" && (options.largeCase??stationRandom()<(stationUseShinkansen?.46:.24));
  const caseHand=baggage==="suitcase"?(options.caseHand??(rare%5===0?1:-1)):null;
  const reaction=options.reaction??(stationRandom()<(unfamiliar?.67:.34)?"pause":"back");
  const fareFault=options.fareFault??(bad && options.bad==null?stationSuggestedFareFault(magnetic,side,profile.transfer,behaviorKey):null);
  const shortTap=!magnetic && bad && (options.shortTap??(fareFault==="short-tap" || !fareFault && reaction==="retry"));
  const kind=figure.label==="子供" || figure.label==="幼児"?"child":"adult";
  const phone=options.phone??(fareFault!=="multiple-cards" && kind==="adult" && !seated && baggage!=="stroller" && rare%7<2);
  const preferredHand=rare%10===3?-1:1;
  const phoneHand=options.phoneHand??(caseHand?-caseHand:preferredHand);
  const passagePosture=options.passagePosture??(options.figure==null && kind==="adult" && !seated &&
    !figure.stoop && !["stroller","suitcase"].includes(baggage)?
    (rare===47?"lean-diagonal":rare===123?"arch-back":null):null);
  const forcedPass=options.forcedPass??(!!passagePosture || options.figure==null && behaviorKey%16384===20);
  const canAttempt=kind==="adult" && !seated && !figure.stoop && !forcedPass && !passagePosture &&
    (!baggage || baggage==="pack" || baggage==="shoulder");
  // Relative frequencies are for the simulation. Neither attempt guarantees passage.
  const attemptKey=Math.imul(identity^0x9e3779b9,3266489917)>>>0;
  const fareMisuse=options.fareMisuse??(options.figure==null && canAttempt?
    (attemptKey%8192===571?"wallet":attemptKey%1024===93?"follow":null):null);
  const brisk=!stationUseShinkansen && commuter && kind==="adult" && !figure.stoop && rare%3===0;
  const running=options.running??(!["stroller","suitcase"].includes(baggage) && !figure.stoop &&
    stationRandom()<(stationUseShinkansen?.027:.035));
  const rushThrough=options.running??(!passagePosture && (running || forcedPass));
  const localTicketOnly=stationUseShinkansen && profile.transfer && magnetic && (options.localTicketOnly??(fareFault==="invalid" && rare%3===0));
  const count=options.count??(magnetic && stationUseShinkansen && options.magnetic==null?
    (stationRandom()<(profile.transfer?.13:profile.children>.08?.07:.035)?4:stationRandom()<(profile.transfer?.77:.55)?2:1):1);
  const [left,right]=layoutBounds();
  const originZ=stationCenter()+(stationRandom()<.5?-1:1)*(.42+stationRandom()*.72);
  const exitZ=clamp(2*stationCenter()-originZ+(stationRandom()-.5)*.9,left-stationSpread,right+stationSpread);
  const shortfall=options.shortfall??(fareFault==="shortfall"?160+rare%8*40:null);
  const workingPaperType=profile.transfer && !stationUseShinkansen?"local-transfer":"single";
  const faultPaperType={blank:"blank",unsupported:"unsupported",incomplete:"express","wrong-record":workingPaperType}[fareFault];
  const paperType=shortfall?"short":localTicketOnly?"combine":faultPaperType??(bad?"invalid":workingPaperType);
  const wrongRecord=fareFault==="wrong-record";
  const paperEntry=paperType==="local-transfer" || (side==="rx")!==wrongRecord?
    {lane:null,at:null,transferSide:paperType==="local-transfer"?(wrongRecord?oppositeSide(side):side):null}:null;
  const style=purpose==="business"?"office":purpose==="family"?"parent":purpose==="railfan"?"dayTrip":purpose==="teen" || kind==="child"?"school":figure.stoop?"senior":baggage==="stroller"?"parent":
    unfamiliar || baggage==="suitcase"?"dayTrip":commuter?"office":running || baggage==="duffel"?"sport":"casual";
  const attire=stationTravelStyles[style];
  const layered=appearance()<(season==="winter"?.87:season==="summer"?0:season==="spring"?.18:.36);
  const light=["polo","tee","stripe","shirt"],mid=["hoodie","denim","cardigan","fieldJacket","sweatshirt"];
  let clothing=layered?["wool","coat","puffer","coat","fieldJacket"][Math.floor(appearance()*5)]:
    attire.clothes[(behaviorKey>>>7)%attire.clothes.length];
  if(season==="summer")clothing=style==="office" || purpose==="teen"?"shirt":light[behaviorKey%light.length];
  else if(!layered && (season==="winter" || ["puffer","coat","wool"].includes(clothing)))clothing=mid[behaviorKey%mid.length];
  if(!layered && purpose==="teen" && season!=="summer")clothing="blazer";
  const skirt=!seated && baseFigure.longHair && kind==="adult" && !running && !passagePosture && appearance()<(purpose==="teen"?.65:season==="winter"?.24:.38);
  Object.assign(figure,{skirt,curvature:figure.stoop?.18+.53*appearance():0});
  const outfit=appearance()<(layered?.74:.47)?Math.floor(appearance()*5):Math.floor(appearance()*stationWardrobe.length);
  // Vary the proportions of the face independently of fares and behaviour.
  const feminine=baseFigure.longHair;
  Object.assign(figure,{
    skullWidth:(feminine?.923:.955)+appearance()*.092,
    jaw:(feminine?1.035:.89)+appearance()*.255,
    nose:(feminine?.73:.84)+appearance()*.235,
    eyeSpacing:.37+appearance()*.048,
    eyeHeight:(feminine?.042:.037)+appearance()*.011-(baseFigure.stoop?.004:0),
    browWidth:(feminine?.017:.023)+appearance()*.009,
    browArch:.012+appearance()*.030,
    lipWidth:.265+appearance()*.062,
    expression:-.010+appearance()*.035,
  });
  const variation=((behaviorKey>>>4)%101)/100;
  Object.assign(figure,{style,turnRate:attire.turn*(.94+variation*.12),swing:attire.arm*(.85+variation*.3),
    spacing:attire.spacing,glasses:(behaviorKey>>>17)%100<(figure.stoop?56:style==="office"?32:13),
    scarf:["coat","wool","puffer"].includes(clothing) && variation<.32});
  const caseGrip=caseHand?stationCaseHandleCm(height,largeCase,figure):null;
  return {number,side,purpose,season,queueOffset:(number%3-1)*.068,x:direction*.92,z:0,reader:[0,0,0],facing:direction*Math.PI/2,
    originZ,exitZ,
    reactionMs:180+(behaviorKey>>>14)%630,impatience:.72+(behaviorKey>>>9)%65/100,
    idleSide:behaviorKey%2?1:-1,idleWidth:seated?0:.18+(rare%7)*.075,
    greets:options.wave??(!seated && !running && (rare% (stationUseShinkansen?13:44)===3)),
    leavePaperBehind:options.forgetTicket??(magnetic && !bad && options.figure==null && rare%251===53),
    figure,height,npcMotion:true,baggage,largeCase,caseHand,caseGrip,bagStyle:(behaviorKey>>>17)%6,
    baggageParts:stationBagParts(baggage,height,largeCase,caseHand,caseGrip),reaction,shortTap,kind,commuter,ex,fareFault,
    unfamiliar,fareMisuse,phone,phoneHand,preferredHand,phoneTap:phone && !magnetic,phoneBrowsing:phone && (options.phone ?? rare%3!==0),
    asksDirections:!commuter && (behaviorKey>>>16)/65536 < (unfamiliar?.055:.019),
    routeStrategy:options.routeStrategy??(purpose==="railfan"?"inspect":purpose==="pupil"?"follow":commuter?"habit":unfamiliar?"inspect":rare%4===0?"follow":"direct"),
    exSlipPending:false,exSlip:null,forgetExSlip,
    withoutFare:forcedPass||!!options.withoutFare,freeChild:!!options.withoutFare && !forcedPass,forcedPass,passagePosture,seated,
    hurry:options.hurry??stationRandom()<.022,
    running:!seated && rushThrough,stopAtReader:options.stopAtReader??(!running && (baggage==="stroller" ||
      stationRandom()<(magnetic && stationUseShinkansen?.36:unfamiliar?.28:commuter?.05:.10))),
    continueOnError:bad && !shortTap && kind==="adult" && (options.continueOnError??stationRandom()<(unfamiliar?.010:.002)),
    clothing,outfit,
    posture:!seated && figure.stoop?"stoop":"upright",walk:variation*Math.PI*2,strideScale:.93+variation*.14,completed:false,
    // Figure paces are in m/s, independent of cabinet length and model scale.
    speed:(figure.pace[0]+stationRandom()*(figure.pace[1]-figure.pace[0]))*100/cabinetLengthCm*
      (stationUseShinkansen?.94:brisk?1.18:1)*
      (seated?.66:rushThrough?1.42:baggage==="stroller"?.77:baggage==="suitcase"?.86:1),
    phase:"approach",cardHeld:false,cardAt:null,cardUpAt:null,magneticReach:null,
    magnetic,transfer:profile.transfer,magneticOwner:Symbol(),magneticTicket:magnetic?{type:paperType,
      count:localTicketOnly || shortfall || wrongRecord || fareFault==="incomplete"?1:count,
      kind,continuesLocally:stationUseShinkansen && profile.transfer && side==="rx" && !bad && !localTicketOnly,
      entry:paperEntry,exit:null,...(shortfall?{shortfall}:{})}:null,
    stationCard:magnetic?null:{id:"npc-"+number,balance:fareFault==="balance"?20:product==="go" || product==="commuter"?20000:2000,
      inside:(side==="rx")!==wrongRecord,
      shinkansenProduct:product,shinkansenEntryProduct:side==="rx"?product:null,
      conventionalInside:profile.transfer && side==="tx",transferSide:profile.transfer && !stationUseShinkansen?(wrongRecord?oppositeSide(side):side):null,
      invalid:bad && !shortTap && !fareFault},
    passed:false};
}

const stationGroupMember=p=>!!(p.familyParent || p.familyChild || p.companion || p.assists);
const stationIncoming=station=>stationDestinations.filter(item=>!item.done && item.target===station.lane.id);
const stationQueueLoad=(station,side,arrivals=stationIncoming(station))=>station.queues[side].length+
  arrivals.filter(item=>item.p.side===side).length;

function stationaryStationPlayer(station,now){
  const p=stationPlayer;
  return p?.station===station && p.stationarySince!=null && now-p.stationarySince>=600?p:null;
}

function stationAlternateRoute(station,p,worldZ,now,unreachable){
  p.routeLookUntil=now+(p.reactionMs??400);
  let best=null;
  for(const other of stationTraffic.values()){
    if(other===station || unreachable?.has(other.lane.id) || stationLaneReserved(other.lane) || !stationLaneSupports(other.lane,p) || other.lane.pendingMode!=null)continue;
    const cue=observeStationGate(other,p,now);
    if(!cue || cue.blocked)continue;
    const cost=stationRouteCost(other,p,worldZ,now,null,cue);
    if(!best || cost<best.cost)best={station:other,cost};
  }
  return best;
}

function stationNextArrival(side,profile){
  stationTicketShare[side]+=profile.ticket/100;
  const magnetic=stationTicketShare[side]>=1-1e-9;
  if(magnetic)stationTicketShare[side]-=1;
  const purpose=stationPurpose(profile.mix);
  const admission=purpose==="admission";
  const p=makeStationActor(side,{purpose,...(admission?{magnetic:true,count:1,forcedPass:false,passagePosture:false,fareMisuse:false}:{}),
    ...(purpose==="visitor"?{stopAtReader:stationRandom()<.55,reaction:"pause"}:{}),
    ...(purpose==="railfan"?{stopAtReader:true,running:false}:{}),
    ...(purpose==="family"?{wheelchair:false,forcedPass:false,fareMisuse:false,passagePosture:false,running:false}:{}),
    ...(purpose==="pupil"?{wheelchair:false,forcedPass:false}:{}),
    ...(purpose==="business"?{hurry:true}: {})},profile,magnetic);
  if(admission && p.magneticTicket.type!=="invalid" && !p.fareFault){
    p.magneticTicket={type:"admission",kind:p.kind,count:1,exit:null,entry:side==="rx" || (profile.transfer && stationUseShinkansen)?
      {lane:null,at:null,network:side==="tx"?"conventional":"shinkansen"}:null};
  }
  stationArrivalMedia[p.magnetic?"ticket":"ic"]++;
  return p;
}

function stationFareForStaffedGate(p){
  if(p.forcedPass || p.fareMisuse)return false;
  if(p.passed || p.readResult==="accepted")return true;
  if(p.magnetic)return travelTicketTypes.has(p.magneticTicket?.type) && !magneticBatchError(p.magneticTicket,p.side,p.transfer);
  const card=p.stationCard;
  if(!card || card.invalid)return false;
  if(shinkansenOperator)return !icFareErrors.has(evaluateShinkansenIC(card,p.side,p.kind,p.transfer,shinkansenTestFare(p.kind)).response);
  if(p.transfer)return !icFareErrors.has(evaluateConventionalTransfer(card,p.side,p.kind,p.commuter?"pass":"sf").response);
  return (p.side==="tx")!==card.inside && (p.side==="tx" || p.commuter || card.balance>=testFares[p.kind]);
}

function staffedStationDestination(p,contact){
  return {p,state:"walk",staffedPass:stationFareForStaffedGate(p),staffedHelp:true,counterId:contact.id};
}

function stationPortalPoints(p,side,arriving){
  const needsStepFree=p.seated || p.baggage==="stroller";
  const surge=arriving && !!p.waveArrival;
  const key="traveler-portals:"+side+":"+Boolean(needsStepFree)+":"+arriving+":"+surge;
  const obstacles=stationNavigationObstacles(p);
  const cache=stationNavigationCache.get(stationEquipmentObstacles(p));
  if(!cache[key]){
    const points=[];
    for(const [id,item] of Object.entries(stationFixtures)){
      const kind=stationFixtureKind(id);
      if(!isStationPortal(kind) || side!==item.side)continue;
      if(needsStepFree && (kind==="stairs" || kind==="escalator"))continue;
      if(kind==="escalator"){
        const goingUp=arriving===(item.level==="below");
        if(goingUp!==(item.travel!=="down"))continue;
      }
      // Candidate paths only. Check actual foot traffic when starting
      // a trip, since a direction can change while a train is unloading.
      const offsets=kind==="stairs"?(arriving?(surge?[-.52,0,.52]:[-.52]):[.52,0]):[stationPortalSizes[kind][1]*(arriving?-.42:.42)];
      for(const lateral of offsets){
        const reach=arriving?.50:kind==="elevator"?.93:needsStepFree?.43:.26;
        const [x,,z]=stationFixturePoint(item,[reach*stationMeters,0,lateral*stationMeters]);
        const edge=stationBoundaryAt(z);
        if((side==="tx"?x<=edge.outside:x>=edge.inside) ||
           !stationClearSegment(x,z,x,z,obstacles))continue;
        points.push({id,kind,fixture:item,x,z,lateral,near:reach});
      }
    }
    cache[key]=points;
  }
  return cache[key].map(point=>{
    if(point.kind!=="escalator")return point;
    const {lateral}=stationEscalatorRide(p,point.fixture,arriving);
    const [x,,z]=stationFixturePoint(point.fixture,[point.near*stationMeters,0,lateral*stationMeters]);
    return {...point,x,z,lateral};
  });
}

function stationEscalatorRide(p,fixture,arriving){
  const key=Math.imul((p.number??0)^(p.stationRole?0x74ab:stationBehaviorSeed),0x45d9f3b)>>>0;
  const standing=stationEscalatorStanding(fixture.standing);
  const walks=p.stationRole?!!p.job:p.figure?.stoop || p.largeCase?false:(key>>>16)%100<(p.hurry || p.running?48:18);
  const followsConvention=(key>>>8)%100<87;
  const left=standing==="both"||!followsConvention?key%2===0:walks?standing==="right":standing==="left";
  return {walks,left,lateral:(left===arriving?-1:1)*(.27+(key%9)*.004)};
}
function stationEscalatorAhead(item,portal,arriving,left){
  let nearest=null;
  for(const other of stationDestinations){
    const trip=other.portalTrip;
    if(other===item || trip?.portal.fixture!==portal.fixture || trip.arriving!==arriving || trip.escalator?.left!==left)continue;
    if(!nearest || trip.escalator.distance<nearest.portalTrip.escalator.distance)nearest=other;
  }
  return nearest;
}

// Both ends can feed the centre stream, but only once the last
// opposing walker has actually left it. Outside streams stay available.
function stationStairClear(portal,arriving){
  for(const {portalTrip:trip} of stationDestinations){
    if(!trip?.stairs || trip.portal.id!==portal.id || Math.abs(trip.portal.lateral-portal.lateral)>.46)continue;
    if(trip.arriving!==arriving || trip.stairs.distance<.55)return false;
  }
  return true;
}
function stationStairAhead(item,portal,arriving){
  let nearest=null;
  for(const other of stationDestinations){
    const trip=other.portalTrip;
    if(other===item || !trip?.stairs || trip.portal.id!==portal.id || trip.arriving!==arriving)continue;
    if(Math.abs(trip.portal.lateral-portal.lateral)>.46)continue;
    if(!nearest || trip.stairs.distance<nearest.portalTrip.stairs.distance)nearest=other;
  }
  return nearest;
}

