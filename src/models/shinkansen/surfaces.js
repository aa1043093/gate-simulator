const artworkUniform=gl.getUniformLocation(program,"useArtwork");
const artworkU=gl.getUniformLocation(program,"artworkU");
const artworkV=gl.getUniformLocation(program,"artworkV");
const artworkIcMode=gl.getUniformLocation(program,"artworkIcMode");
bindReplayArtwork=artwork=>{
  gl.uniform1i(artworkUniform,artwork?1:0);
  gl.uniform1i(artworkIcMode,artwork?.icMode??0);
  if(!artwork)return;
  gl.bindTexture(gl.TEXTURE_2D,artwork.texture);
  gl.uniform4fv(artworkU,artwork.u);
  gl.uniform4fv(artworkV,artwork.v);
};
const svgTextures=new Map();
for(const [face,url] of Object.entries(__ART__)){
  const img=new Image();
  img.onload=()=>{
    const texture=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    svgTextures.set(face,texture);
    schedule();
  };
  img.src=url;
}

function projectEndMark(vertices,end,lift,start=0){
  const profile=model.extras.end_profile;
  const last=profile.length-1;
  const floor=profile[0][0], ceiling=profile[last][0];
  const column=end>0?2:1;
  for(let i=start;i<vertices.length;i+=6){
    const position=Math.max(0,Math.min(last,(vertices[i+1]-floor)/(ceiling-floor)*last));
    const index=Math.min(last-1,Math.floor(position));
    const a=profile[index], b=profile[index+1];
    vertices[i]=a[column]+(b[column]-a[column])*(position-index)+end*lift;
    const slope=(b[column]-a[column])/(b[0]-a[0]);
    const length=Math.hypot(1,slope);
    vertices[i+3]=end/length;
    vertices[i+4]=-end*slope/length;
    vertices[i+5]=0;
  }
  return vertices;
}

function makeResetSymbol({min,max}){
  const end=Math.sign(min[0]+max[0]);
  const y=(min[1]+max[1])/2-.3/924,z=(min[2]+max[2])/2;
  const point=(dy,dz)=>[0,y+dy,z+dz];
  const normal=[end,0,0],cross=[];
  const span=.0185,stroke=.0068;
  for(const direction of [-1,1]){
    for(let row=0;row<8;row++){
      const a=span*(row/4-1),b=span*((row+1)/4-1);
      const center=dy=>dy*(span-stroke/2)/span;
      appendQuad(cross,[point(a,direction*(center(a)-stroke/2)),point(b,direction*(center(b)-stroke/2)),
        point(b,direction*(center(b)+stroke/2)),point(a,direction*(center(a)+stroke/2))],normal);
    }
  }
  return [upload(new Float32Array(projectEndMark(cross,end,.0019)),[1,.07,.11,1],"reset led cross")];
}

function drawSvgIc(object,offset,side,state){
  const texture=svgTextures.get("deck");
  const sign=side==="tx"?1:-1;
  draw(object,offset,state!=="off",1,texture?{texture,u:[sign,0,0,.5],
    v:[0,0,sign/cabinetWidth,1+standardClearance/(2*cabinetWidth)],icMode:{red:2,off:3}[state]}:null);
}

function drawSvgSurfaces(lane){
  const halfGap=standardClearance/2;
  for(const {side,face,mesh} of svgSurfaces){
    const placed=lane.faceData[side];
    if(!placed?.profile || placed.rear)continue;
    const auxiliary=placed.cabinet.role==="aux";
    const center=placed.cabinet.role==="center";
    if(face==="rear" && center || face==="center-rear" && !center)continue;
    if(face==="inlet-blank"&&!auxiliary || face==="inlet-recess"&&auxiliary)continue;
    const wide=faceUsesWideHousing(lane,placed);
    const widePanel=face.startsWith("wide-");
    const standardPanel=face.startsWith("standard-") || face.startsWith("under-cap-");
    if(widePanel && !wide || standardPanel && wide)continue;
    const projection=widePanel || standardPanel?face.slice(face.lastIndexOf("-")+1):
      face==="center-rear"?"rear":face==="window"?"aisle":face==="inlet-blank"?"deck":face;
    const art=auxiliary?"aux-"+projection:
      face==="rear"&&placed.cabinet.role==="center"?"center-rear":projection;
    const role=auxiliary?"auxiliary":placed.cabinet.role==="center"?"center":"main";
    const special=wide?"wide-"+role+"-"+projection:role==="center"?"center-"+projection:null;
    const texture=face==="wide-caution"?svgTextures.get(face):svgTextures.get(special)??svgTextures.get(art);
    let artwork=null;
    if(texture){
      const x=side==="tx"?1:-1,z=-x/cabinetWidth;
      const depthOffset=-halfGap/cabinetWidth;
      let u=projection==="rear"?[-x,0,0,.5]:projection==="in"?[0,0,z,depthOffset]:
        projection==="out"?[0,0,-z,1-depthOffset]:[x,0,0,.5];
      let v=projection==="deck"?[0,0,-z,1-depthOffset]:[0,-2,0,1];
      if(projection==="caution"){
        const [left,right,near,far]=model.extras.wide_housing.caution;
        u=[x/(right-left),0,0,-left/(right-left)];
        v=[0,0,x/(far-near),-near/(far-near)];
      }
      artwork={texture,u,v};
    }
    draw(mesh,facePose(placed),false,1,artwork);
  }
}

const eg7000Lcd=__PASSENGER_LCD__;
const eg7000ScreenTextures=new Map();
const eg7000ScreenLoads=new Map();
const travelerScreenFont='"Gate LCD UD", "A-OTF UD新ゴ Pr6N", "A-OTF UD Shin Go Pr6N", "Hiragino Sans", sans-serif';

const lcdScreen=art=>({art});
const eg7000ErrorScreens={
  balance:"ic-insufficient", unfinished:"touch-again", declined:"ic-staff",
  "multiple-cards":"too-many-ic", "missing-shinkansen":"check-reservation",
  "magnetic-invalid":"cannot-process", "magnetic-expired":"expired-ticket",
  "magnetic-blank":"unreadable", "magnetic-unsupported":"check-ticket",
  "magnetic-combine":"express-missing", "magnetic-batch":"check-ticket-combination",
  "magnetic-sequence":"no-entry-record", "magnetic-shortfall":"fare-overshoot", "magnetic-jam":"wait-staff",
  "no-ticket":"tickets-missing", direction:"other-lane", "wrong-gate":"wrong-gate",
  "out-of-section":"outside-section", "expired-pass":"pass-outside-date", "invalid-qr":"qr-invalid",
};

function eg7000ErrorContent(kind,ticket,side,detail){
  if(kind==="sequence")return {art:detail==="no-entry" || side==="rx"?"ic-no-entry":"ic-staff",error:true};
  if(kind==="magnetic-incomplete"){
    const media=ticket?.media,sheets=media?.sheets??(media?[media]:[]);
    const types=new Set(sheets.map(sheet=>sheet.type));
    if(types.has("express") || types.has("connecting-express"))return {art:"fare-missing",error:true};
    return {art:types.has("connecting-base")?"express-ticket-missing":"tickets-missing",error:true};
  }
  return {art:eg7000ErrorScreens[kind]??"cannot-process",error:true};
}

function eg7000Balance(credit){
  const text=credit?.balanceText;
  if(!text)return null;
  return text.match(/^([0-9,]+)(?=円)|^∞/)?.[0].replaceAll(",","")??null;
}

function eg7000ReturnedTicketContent(count,credit){
  const balance=eg7000Balance(credit),debit=credit?.debit??0;
  const displayCount=clamp(count,1,4);
  return balance?{art:"balance-ticket-"+displayCount,debit,balance}:lcdScreen("ticket-"+displayCount);
}

function eg7000ReceiptContent(credit){
  const balance=eg7000Balance(credit),debit=credit?.debit??0;
  return balance?{art:"balance-receipt",debit,balance}:lcdScreen("ic-receipt");
}

function eg7000CreditContent(credit,side){
  if(credit.receiptIssued)return eg7000ReceiptContent(credit);
  if(credit.returnedTicketCount)return eg7000ReturnedTicketContent(credit.returnedTicketCount,credit);
  const balance=eg7000Balance(credit),debit=credit.debit??0;
  if(!balance){
    const transfer=stationIsTransfer() || credit.transfer;
    if(side==="rx" && !transfer)return lcdScreen("thank-you");
    // Entry media are always returned. A partial entry record without
    // a return count is not evidence that the machine kept the ticket.
    if(credit.ticketType)return side==="rx"?lcdScreen("ticket-collected"):null;
    return lcdScreen("ic-result");
  }
  return credit.journeyProduct==="eticket" || credit.journeyProduct==="ex" && debit===0?
    {art:"balance-ticketless",balance}:{art:"balance-only",debit,balance};
}

function eg7000StandbyContent(lane,side){
  if(!hasLaneMagneticReader(lane,side))return lcdScreen("ic-only");
  return lcdScreen(stationIsTransfer()?"insert-all":"insert-fare-and-express");
}

const shinkansenInspectionScreens=new Map([
  ...[1,2,3,4].map(n=>["magnetic-"+["","one","two","three","four"][n],["きっぷ"+n+"枚が出ます",lcdScreen("ticket-"+n)]]),
  ["paper-reminder",["きっぷをお忘れなく",lcdScreen("take-ticket")]],
  ["usage-slip",["ご利用票が出ます",lcdScreen("ic-receipt")]],
  ["usage-reminder",["ご利用票をお忘れなく",lcdScreen("take-receipt")]],
  ["ic-balance",["IC引去額・残額",{art:"balance-only",balance:"1960",debit:136}]],
  ["ic-only",["IC専用案内",lcdScreen("ic-only")]],
  ["retry-ic",["IC再タッチ",lcdScreen("touch-again")]],
  ["missing-base",["乗車券不足",lcdScreen("fare-missing")]],
  ["missing-express",["新幹線のきっぷ不足",lcdScreen("express-missing")]],
  ["wrong-gate",["改札口が違う",lcdScreen("wrong-gate")]],
  ["out-of-section",["区間外",lcdScreen("outside-section")]],
  ["expired-pass",["定期券の有効期間外",lcdScreen("pass-outside-date")]],
  ["invalid-qr",["QR乗車券利用不可",lcdScreen("qr-invalid")]],
  ["expired-ticket",["きっぷの有効期間外",lcdScreen("expired-ticket")]],
  ["too-many-ic",["ICカードが多すぎます",lcdScreen("too-many-ic")]],
  ["ic-no-entry",["入場の記録がありません",lcdScreen("ic-no-entry")]],
  ["take-and-check",["きっぷを取り 画面をご覧ください",lcdScreen("take-and-check")]],
]);
const eg7000BasicInspection={
  ready:"insert-fare-and-express", reading:"processing", pass:"advance", tickets:"ticket-4", error:"cannot-process",
};

function drawShinkansenAbnormalSwitches(time,picks=null,m=null){
  for(const lane of [...layoutLanes,...detachedFaces]){
    for(const {side,position,accessor,part,mesh} of shinkansenSwitches){
      const face=lane.faceData[side];
      if(!face?.profile || face.rear || face.cabinet.role==="aux")continue;
      const pose=gateRenderPose(lane,facePose(face));
      const usable=lane.valid && !lane.reset && isOperating();
      const activate=()=>pressGateDiagnosticSwitch(lane,side,position);
      const moving=part!=="abnormal-mount";
      const until=gateDiagnosticDisplays.get(lane)?.[side+"-"+position]??0;
      if(moving && part!==(until-time>2040?"abnormal-down":"abnormal-cap"))continue;
      if(picks){
        if(moving && usable && picks.length<255){
          const id=picks.push({activate});
          draw({...mesh,color:[id/255,0,0,1]},pose,true);
        }
      }else{
        draw(mesh,pose);
        if(m && moving && usable)offerDiagnosticSwitch(m,face.id+"-"+position,position,lane,side,accessor,activate);
      }
    }
  }
}

function eg7000MonitorTracks(lane){
  const session=lane===activeLane()?passage:stationTraffic.get(lane.id)?.passage;
  return session?activeSensorTravelers(session):[];
}

function eg7000PassedEntranceNotice(track,side){
  const session=track?.session;
  if(!session || session.side!==side)return false;
  // Crossing the decision beam alone is not a paid passage.
  if(!session.paid)return false;
  if(session.decisionSeen)return true;
  const front=session.position?.frontX;
  const boundary=passageStations.get(decisionBeams[side]);
  return front!=null && (side==="tx"?front<=boundary:front>=boundary);
}

function eg7000MonitorContent(lane,side,position,time){
  if(!lane.valid || lane.reset)return null;
  if(!isOperating()){
    if(lane!==activeLane())return null;
    const selected=inspectValue(side,position+"-screen");
    if(position==="out" && (selected==="paper-reminder" || selected==="usage-reminder"))return null;
    if(eg7000BasicInspection[selected])return lcdScreen(eg7000BasicInspection[selected]);
    return shinkansenInspectionScreens.get(selected)?.[1]??inspectionScreens[selected];
  }
  const state=lane.fare,alarm=lane.unpaidAlarm,handler=lane.ticketHandler;
  if(state?.errorKind==="magnetic-detection"){
    if(state.credits.length){
      if(side!==state.errorSide)return null;
      if(position==="in")return {art:"other-lane",error:true};
      const credit=shinkansenDisplayedCredit(lane);
      return credit?eg7000CreditContent(credit,side):null;
    }
    return side===state.errorSide || lane.mode==="both" && position==="in"?{art:"other-lane",error:true}:null;
  }
  const errorTicket=state?.magneticErrorTicket??alarm?.errorTicket;
  const diagnostic=gateDiagnosticDisplay(lane,side,position,time);
  if(diagnostic)return diagnostic.error?eg7000ErrorContent(diagnostic.error,errorTicket,side):
    {title:"異常なし",caption:"異常内容表示",icon:"wait",tone:"ready"};
  if(position==="in" && alarm?.side===side && alarm.breached)return {art:"other-lane",error:true};

  const opposing=oppositeCreditEntry(lane);
  if(opposing && alarm.side===side && !ticketTransportBusy(lane) && !alarmHeld(lane)){
    return position==="in"?{art:"other-lane",error:true}:null;
  }
  const showAlarm=alarm?.side===side && (alarm.breached || !oppositeCreditEntry(lane) && !ticketTransportBusy(lane) && !alarmHeld(lane));
  const fareError=state?.errorSide===side &&
    (hasMagneticFareError(state) || !(state.errorWaitsForCredit && state.credits.length))?state.errorKind:null;
  const error=fareError??(showAlarm?(alarm.kind==="fare-error"?alarm.fareError:alarm.kind):null);
  const mode=lane.mode;
  if(error){
    if(position==="out" && !fareError && showAlarm && alarm.extinguishedResult)return null;
    if(position==="out")return eg7000ErrorContent(error,errorTicket,side,state?.errorDetail??alarm?.errorDetail);
    const tracks=eg7000MonitorTracks(lane);
    const errorTrackId=state?.errorTrack??errorTicket?.trackId;
    const track=errorTrackId!=null?tracks.find(item=>item.id===errorTrackId):
      (showAlarm?alarm.track:null)??tracks.find(item=>item.session.side===side && !item.credit);
    if(!(state.errorWaitsForCredit && state.credits.length) && eg7000PassedEntranceNotice(track,side))
      return {art:"other-lane",error:true};
    if(error.startsWith("magnetic-")){
      const returning=errorTicket?.deferredError || errorTicket?.slot!=="inlet" &&
        ["waiting-outlet","returning","ready"].includes(errorTicket?.phase);
      return {art:returning?"take-and-check":"check-display",error:true};
    }
    return eg7000ErrorContent(error,errorTicket,side,state?.errorDetail);
  }

  const standby=()=>position==="out"?null:eg7000StandbyContent(lane,side);
  const allowed=mode==="both" || mode===(side==="tx"?"entry":"exit");
  if(!allowed)return position==="in"?lcdScreen("other-lane"):null;
  const activeSide=state?.credits.length?state.side:handler?.side??state?.read?.side??
    pendingUnfinished(state)?.side??state?.errorSide;
  if(mode==="both" && activeSide && activeSide!==side)return null;
  if(!gateHumanDetectionEnabled(lane))return position==="in"?lcdScreen("advance"):null;

  const outlet=lane.ticketOutlets?.[side];
  const paper=[outlet,handler?.side===side?handler:null].find(ticket=>
    ticket && !ticket.ex && !ticket.errorKind && ["returning","ready"].includes(ticket.phase));
  const credits=state?.side===side?shinkansenVisibleCredits(state,mode):[];
  if(position==="in"){
    if(handler?.side===side && handler.phase==="reading")return lcdScreen("processing");
    if(!credits.length)return standby();
    const tracks=eg7000MonitorTracks(lane);
    const pickup=pickupReaderHeld(lane,side),admission=admissionShutterHeld(lane,side);
    if((pickup || admission) && tracks.some(track=>eg7000PassedEntranceNotice(track,side) &&
      (pickup && (!track.credit || track.credit.returnedTicketCount) ||
       admission && track.credit?.ticketType==="admission" && credits.includes(track.credit))))
      return lcdScreen("processing");
    const next=credits.find(credit=>!eg7000PassedEntranceNotice(tracks.find(track=>track.credit===credit),side));
    return next?lcdScreen(next.ticketType?"take-ticket":"advance"):standby();
  }
  if(outlet && !outlet.errorKind && !outlet.silentReturn &&
    ["ready","retracting"].includes(outlet.phase) && (outlet.unclaimed || outlet.pickupInterlock)){
    return {art:"check-ticket",error:true};
  }
  if(paper && (credits.includes(paper.credit) || paper.silentReturn))
    return eg7000ReturnedTicketContent(paper.media?.count??1,paper.credit);
  if(state?.side!==side)return null;
  const credit=shinkansenDisplayedCredit(lane);
  return credit?eg7000CreditContent(credit,side):null;
}

// Simulated result panels for cases without a matching photographed screen.
// Reuse the actual LCD pictograms, with no invented amount or return count.
const eg7000ResultPanels={
  "ticket-collected":['<rect width="320" height="424" class="lcd"/>'+
    '<g text-anchor="middle" class="ink" font-family="sans-serif" font-size="32">'+
    '<text x="160" y="62">きっぷを</text><text x="160" y="104">回収しました</text></g>'+
    '<use xlink:href="#fare" transform="translate(48 183) scale(1.25)"/>',["fare","fare-fill","fare-label"]],
  "ic-result":['<rect width="320" height="424" class="lcd"/>'+
    '<use xlink:href="#ic-card-metal" transform="translate(30 124) scale(1 1.025)"/>',
    ["ic-card-metal","ic-card-rim","ic-card-face","card-metal","ic-mark"]]
};
function eg7000LcdMarkup({art,balance,debit}){
  const [panel,required]=eg7000Lcd.screens[art]??eg7000ResultPanels[art];
  const defs=new Set(required);
  const figures=(value,center,color)=>{
    return Array.from(String(value)).reverse().map((digit,index)=>{
      const id=digit==="∞"?"amount-infinite":
        value===0 && color==="accent"?"amount-zero-debit":"amount-digit-"+digit;
      const [w,h]=eg7000Lcd.figures[id];
      const scale=.0315;
      const x=262.7-index*20.25-(digit==="1"?2:0)-w*scale/2;
      const y=center-h*scale/2;
      defs.add(id);
      return '<use href="#'+id+'" class="'+color+'" transform="translate('+x+' '+y+') scale('+scale+')"/>';
    }).join("");
  };
  const values=balance==null?"":debit==null?figures(balance,32,"accent"):
    figures(debit,32,debit===0?"accent":"ink")+figures(balance,74,"ink");
  return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="320" height="424" viewBox="0 0 320 424">'+
    '<style>'+eg7000Lcd.palette+'</style><defs>'+
    Array.from(defs,id=>eg7000Lcd.defs[id]).join("")+'</defs>'+panel+values+'</svg>';
}

function uploadEg7000Lcd(key,bitmap){
  const texture=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,bitmap);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  if(eg7000ScreenTextures.size>=64){
    const oldest=eg7000ScreenTextures.keys().next().value;
    releaseReplayTexture(eg7000ScreenTextures.get(oldest));
    eg7000ScreenTextures.delete(oldest);
  }
  eg7000ScreenTextures.set(key,texture);
  return texture;
}

function eg7000ScreenTexture(content){
  const key=content.art?JSON.stringify([content.art,content.debit,content.balance]):JSON.stringify(content);
  if(eg7000ScreenTextures.has(key)){
    const texture=eg7000ScreenTextures.get(key);
    eg7000ScreenTextures.delete(key);
    eg7000ScreenTextures.set(key,texture);
    return texture;
  }
  if(content.art){
    if(eg7000ScreenLoads.has(key))return null;
    const image=new Image();
    eg7000ScreenLoads.set(key,image);
    image.onload=()=>{
      eg7000ScreenLoads.delete(key);
      uploadEg7000Lcd(key,image);
      schedule();
    };
    // A failed decode must not leave a permanent blank in the loading cache.
    image.onerror=()=>setTimeout(()=>{
      eg7000ScreenLoads.delete(key);
      schedule();
    },1000);
    image.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(eg7000LcdMarkup(content));
    return null;
  }
  const bitmap=document.createElement("canvas");
  bitmap.width=320;
  bitmap.height=424;
  const ctx=bitmap.getContext("2d");
  if(!ctx || typeof ctx.fillText!=="function")return null;
  ctx.fillStyle="#eef3eb";
  ctx.fillRect(0,0,bitmap.width,bitmap.height);
  ctx.fillStyle="#1a3147";
  ctx.textAlign="center";
  ctx.font="700 32px "+travelerScreenFont;
  ctx.fillText(content.title,160,106,290);
  ctx.font="400 23px "+travelerScreenFont;
  if(content.caption)ctx.fillText(content.caption,160,154,290);
  if(content.icon==="test"){
    ["#fcfaf6","#d13542","#2f9b65","#286ec7"].forEach((color,i)=>{
      ctx.fillStyle=color;
      ctx.fillRect(38+i*62,245,58,60);
    });
  }
  return uploadEg7000Lcd(key,bitmap);
}

// SVG decoding may finish on the next frame. Retain a valid texture only
// across a change of artwork, never across an explicit power-off.
const eg7000PaintedScreens=new WeakMap();
function drawEg7000PassengerScreens(lane,time){
  let painted=eg7000PaintedScreens.get(lane);
  if(!painted)eg7000PaintedScreens.set(lane,painted=new Map());
  for(const {side,position,accessor,mesh} of passengerScreens){
    const face=lane.faceData[side];
    if(!face?.readerEnd)continue;
    const content=eg7000MonitorContent(lane,side,position,time);
    const slot=side+position;
    let texture=content && eg7000ScreenTexture(content);
    if(!content)painted.delete(slot);
    else if(texture)painted.set(slot,texture);
    else if(painted.has(slot)){
      const previous=painted.get(slot);
      for(const cached of eg7000ScreenTextures.values())if(cached===previous){texture=previous;break;}
    }
    let artwork=null;
    if(texture){
      const {min,max}=accessor, sign=side==="tx"?1:-1;
      const dx=max[0]-min[0],dz=max[2]-min[2];
      artwork={texture,u:[0,0,-sign/dz,sign>0?max[2]/dz:-min[2]/dz],
        v:[sign/dx,0,0,sign>0?-min[0]/dx:max[0]/dx]};
    }
    draw(mesh,facePose(face),!!texture,1,artwork);
  }
}

for(const art of ["insert-fare-and-express","insert-all","ic-only","processing","advance","take-ticket","thank-you",
    "ticket-1","ticket-2","ticket-3","ticket-4","ic-result","ticket-collected","other-lane","take-and-check","check-display","check-ticket"]){
  eg7000ScreenTexture(lcdScreen(art));
}
