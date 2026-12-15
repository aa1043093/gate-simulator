const eg40ArtMode=gl.getUniformLocation(program,"eg40ArtMode");
const eg40ArtU=gl.getUniformLocation(program,"eg40ArtU");
const eg40ArtV=gl.getUniformLocation(program,"eg40ArtV");
bindReplayArtwork=artwork=>{
  gl.uniform1i(eg40ArtMode,artwork?1:0);
  if(!artwork)return;
  gl.bindTexture(gl.TEXTURE_2D,artwork.texture);
  gl.uniform4fv(eg40ArtU,artwork.u);
  gl.uniform4fv(eg40ArtV,artwork.v);
};
const eg40Textures=new Map();
const eg40Art=__EG40_ART__;
if(typeof Image!=="undefined")for(const [key,url] of Object.entries(eg40Art)){
  const image=new Image();
  image.onload=()=>{
    const texture=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    eg40Textures.set(key,texture);
    schedule();
  };
  image.src=url;
}

const eg40Pressed=new Map();
const drawingHeight=model.extras.drawing_scale_y*model.extras.drawing_floor;

function eg40Projection(side,projection,reverse=false){
  const sign=side==="tx"?1:-1;
  const z=sign/cabinetWidth;
  const far=1+standardClearance/(2*cabinetWidth);
  const x=reverse?-sign:sign;
  const vertical=[0,-1/drawingHeight,0,1];
  if(projection==="top")return [[x,0,0,.5],[0,0,z,far]];
  if(projection==="inlet")return [[0,0,-z,1-far],vertical];
  if(projection==="outlet")return [[0,0,z,far],vertical];
  return [[x,0,0,.5],vertical];
}

function drawEg40Art(object,pose,key,projection,mode=1,luminous=false){
  const texture=eg40Textures.get(key);
  if(texture){
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.uniform4fv(eg40ArtU,projection[0]);
    gl.uniform4fv(eg40ArtV,projection[1]);
    gl.uniform1i(eg40ArtMode,mode);
  }
  draw(object,pose,luminous);
  gl.uniform1i(eg40ArtMode,0);
}

function drawEg40Cabinets(){
  for(const lane of [...layoutLanes,...detachedFaces]){
    for(const {side,projection:surface,variant,pair,mesh} of eg40Surfaces){
      const face=lane.faceData[side];
      if(!face?.profile || face.rear)continue;
      const wideFace=faceUsesWideHousing(lane,face);
      const widePanel=surface.startsWith("wide-");
      const standardPanel=surface.startsWith("standard-");
      if(widePanel && !wideFace || standardPanel && wideFace)continue;
      const projection=widePanel || standardPanel?surface.slice(surface.indexOf("-")+1):surface;
      if(pair==="under-wide-cap"){
        if(wideFace)continue;
      }else if(pair && (lane.nativeWide || hasPhysicalFlap(lane,pair)))continue;
      const centerRear=face.cabinet.role==="center" && projection==="rear";
      const auxiliary=face.cabinet.role==="aux";
      if(variant==="ic-fill"){
        if(!face.cabinet.icOnly || auxiliary)continue;
      }else if(projection==="rear"){
        if(variant!==(centerRear?"center":"fitted"))continue;
      }else if(variant!=="fitted" && (variant==="auxiliary")!==auxiliary)continue;
      const art=projection==="window"?"aisle":projection;
      const role=auxiliary?"aux-":face.cabinet.role==="secondary"?"slave-":"";
      const prefix=face.cabinet.icOnly?"ic-":"";
      const key=prefix+(centerRear?"center-rear":role+art);
      const wide="wide-"+key;
      const texture=wideFace && wide in eg40Art?wide:key in eg40Art?key:prefix+art;
      drawEg40Art(mesh,gateRenderPose(lane,facePose(face)),texture,
        eg40Projection(side,projection,projection==="rear"&&!centerRear));
    }
  }
}

function drawEg40Ic(object,offset,side,state,icOnly){
  const key=icOnly?"ic-top":"top";
  if(eg40Textures.has(key)){
    drawEg40Art(object,offset,key,eg40Projection(side,"top"),{blue:2,red:3,off:4}[state],state!=="off");
  }else draw(object,offset,state!=="off");
}

const eg40CreditTextures=new Map();
const eg40MonitorErrors={
  balance:["残高不足","チャージしてください"],
  unfinished:["読み取り未了","もう一度タッチ"],
  declined:["ご利用できません","係員へお知らせください"],
  sequence:["入出場記録の異常","係員へお知らせください"],
  "magnetic-invalid":["きっぷを確認","取出口をご確認ください"],
  "magnetic-unsupported":["このきっぷはご利用できません","係員のいる通路をご利用ください"],
  "magnetic-batch":["きっぷの組み合わせを確認","取出口をご確認ください"],
  "magnetic-sequence":["入出場記録の異常","きっぷをお取りください"],
  "magnetic-detection":["他の通路を","ご利用ください"],
  "magnetic-jam":["きっぷが詰まりました","係員へお知らせください"],
  "no-ticket":["乗車券を確認","お戻りください"],
  direction:["通行方向を確認","お戻りください"],
};
function eg40MonitorContent(lane,side,time){
  if(!lane.valid)return null;
  if(!isOperating()){
    const content=lane===activeLane() && inspectionScreens[inspectValue(side,"out-screen")];
    return content?{title:content.title,caption:content.caption??"",background:content.error?"#791b22":"#25576a"}:null;
  }
  const state=lane.fare,alarm=lane.unpaidAlarm;
  const showSensorError=alarm?.side===side && !oppositeCreditEntry(lane) &&
    !ticketTransportBusy(lane) && (lane===activeLane()?!alarmHeld():!alarm.held);
  const currentError=state?.errorSide===side && !fareErrorHeld(state)?state.errorKind:null;
  const fareError=currentError??(alarm?.side===side?alarm.fareError:null);
  const error=showSensorError && alarm.kind!=="fare-error"?alarm.kind:fareError;
  const diagnostic=gateDiagnosticDisplay(lane,side,"out",time);
  if(diagnostic && !diagnostic.error)return {title:"異常なし",caption:"異常内容表示",background:"#25576a"};
  if(diagnostic?.error || error){
    const [title,caption]=eg40MonitorErrors[diagnostic?.error??error]??["エラー","係員へお知らせください"];
    return {title,caption,background:"#791b22"};
  }
  if(!lane.reset && lane.ticketOutlets?.[side]?.pickupInterlock)
    return {title:"乗車券を",caption:"お確かめください",background:"#791b22"};
  if(state?.side!==side)return null;
  const credit=displayedFareCredit(state,time);
  if(!credit)return null;
  const child=credit.kind==="child";
  return {title:child?"こども":"通行可",caption:credit.display??"通行可",background:child?"#25576a":"#10464b"};
}

function eg40CreditTexture({title,caption,background}){
  const key=[title,caption,background].join(":");
  if(eg40CreditTextures.has(key))return eg40CreditTextures.get(key);
  const bitmap=document.createElement("canvas");
  bitmap.width=192;bitmap.height=128;
  const text=bitmap.getContext("2d");
  if(!text || typeof text.fillText!=="function")return null;
  text.fillStyle=background;
  text.fillRect(0,0,192,128);
  text.fillStyle="#f3ffff";
  text.textAlign="center";
  text.font="bold 36px sans-serif";
  text.fillText(title,96,59,172);
  text.font="22px sans-serif";
  text.fillText(caption,96,100,174);
  const texture=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,bitmap);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  eg40CreditTextures.set(key,texture);
  return texture;
}

function drawEg40CreditScreens(time){
  for(const lane of [...layoutLanes,...detachedFaces]){
    const state=lane.fare;
    if(state?.creditDisplayBlankUntil>time && state.credits.length)schedule();
    for(const {side,mesh,accessor} of eg40CreditScreens){
      const face=lane.faceData[side];
      if(!face?.readerEnd)continue;
      const content=eg40MonitorContent(lane,side,time);
      const texture=content && eg40CreditTexture(content);
      if(texture){
        const {min,max}=accessor, sign=side==="tx"?1:-1;
        const dx=max[0]-min[0],dz=max[2]-min[2];
        gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.uniform4fv(eg40ArtU,[0,0,-sign/dz,sign>0?max[2]/dz:-min[2]/dz]);
        gl.uniform4fv(eg40ArtV,[sign/dx,0,0,sign>0?-min[0]/dx:max[0]/dx]);
        gl.uniform1i(eg40ArtMode,1);
      }
      draw(mesh,gateRenderPose(lane,facePose(face)),!!texture);
      gl.uniform1i(eg40ArtMode,0);
    }
  }
}

function seatEg40Sticker(vertices,start,end,lift){
  const [corner,radius]=model.extras.drawing_lower_corner;
  const scale=model.extras.drawing_scale_y;
  function place(a,b,c){
    const heights=[a[1],b[1],c[1]];
    if(Math.max(...heights)-Math.min(...heights)>.005 && Math.min(...heights)<drawingHeight-corner*scale){
      const midpoint=(p,q)=>p.map((value,index)=>(value+q[index])/2);
      const ab=midpoint(a,b),bc=midpoint(b,c),ca=midpoint(c,a);
      place(a,ab,ca);
      place(ab,b,bc);
      place(ca,bc,c);
      place(ab,bc,ca);
      return;
    }
    for(const [,y,z,nx,ny,nz] of [a,b,c]){
      const dy=Math.min(radius,Math.max(0,model.extras.drawing_floor-y/scale-corner));
      const edge=radius-Math.sqrt(radius*radius-dy*dy);
      vertices.push(end*(.5-edge/1000+lift),y,z,nx,ny,nz);
    }
  }
  const flat=vertices.splice(start);
  for(let i=0;i<flat.length;i+=18){
    place(flat.slice(i,i+6),flat.slice(i+6,i+12),flat.slice(i+12,i+18));
  }
}

function hasEg40AbnormalSwitch(lane,side){
  return hasLaneReader(lane,side) && hasPhysicalFlap(lane,side==="tx"?"rx-end":"tx-end");
}

function hasEg40ResetSwitch(face){
  return !!face?.readerEnd && ["main","center"].includes(face.cabinet.role);
}

function pressEg40Button({lane,side,type,key}){
  if(type==="abnormal" && !pressGateDiagnosticSwitch(lane,side,"out"))return;
  eg40Pressed.set(key,null);
  if(type==="reset")resetGateLane(lane,"筐体ボタン");
  schedule();
}

function drawEg40Buttons(time,picks=null,m=null){
  for(const lane of [...layoutLanes,...detachedFaces]){
    for(const {side,type,position,end,mesh,accessor} of eg40Buttons){
      const face=lane.faceData[side];
      if(!face?.readerEnd)continue;
      if(type==="reset" && !hasEg40ResetSwitch(face))continue;
      if(type==="abnormal" && !hasEg40AbnormalSwitch(lane,side))continue;
      const key=face.cabinet.id+"-"+type+(end?"-"+end:"");
      let until=eg40Pressed.get(key);
      if(until===null && !picks){
        until=time+190;
        eg40Pressed.set(key,until);
      }
      const down=until===null || (until!==undefined && time<until);
      if(position!==(down?"down":"rest"))continue;
      if(down)schedule();
      else if(until!==undefined && !picks){
        eg40Pressed.delete(key);
      }
      const pose=gateRenderPose(lane,facePose(face));
      if(picks){
        const id=picks.push({lane,side,type,key});
        draw({...mesh,color:[id/255,0,0,1]},pose,true);
      }else{
        draw(mesh,pose);
        if(m && type==="abnormal" && lane.valid && !lane.reset && isOperating())
          offerDiagnosticSwitch(m,key,null,lane,side,accessor,()=>pressEg40Button({lane,side,type,key}));
      }
    }
  }
}

