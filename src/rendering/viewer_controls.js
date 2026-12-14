function makeStopSymbol(accessor) {
  const {min,max}=accessor;
  const x=(min[0]+max[0])/2, face=Math.sign(x);
  const y=(min[1]+max[1])/2, z=(min[2]+max[2])/2;
  const radius=Math.min(max[1]-min[1],max[2]-min[2])*.48;
  const normal=[face,0,0], disk=[], bar=[];
  function rim(index) {
    const angle=face*index*Math.PI/24;
    return [x,y+radius*Math.cos(angle),z+radius*Math.sin(angle)];
  }
  for(let index=0;index<48;index++){
    for(const point of [[x,y,z],rim(index),rim(index+1)])disk.push(...point,...normal);
  }
  const bx=x+face*.0003, hy=radius*.24, hz=radius*.70;
  const corners=[[bx,y-hy,z-hz],[bx,y+hy,z-hz],[bx,y+hy,z+hz],[bx,y-hy,z+hz]];
  appendQuad(bar,face>0?corners:corners.reverse(),normal);
  return [
    upload(new Float32Array(disk),[1,.12,.19,1],"stop"),
    upload(new Float32Array(bar),[1,.98,.96,1],"stop-bar"),
  ];
}

function makeIcRouteLabel({min,max}){
  const [x,y,z]=min.map((value,index)=>(value+max[index])/2);
  const face=Math.sign(x),normal=[face,0,0],vertices=[];
  const columns=22,rows=16;
  const step=Math.min((max[1]-min[1])/(rows+1),(max[2]-min[2])/(columns+1));
  for(let row=0;row<rows;row++)for(let column=0;column<columns;column++){
    const cx=column-13.5,cy=row-7.5,rad=Math.hypot(cx,cy*.91);
    const lit=column>=1 && column<=3 && row>=1 && row<=14 ||
      rad>=4.2 && rad<=6.9 && (cx<.8 || Math.abs(cy)>=3.2);
    if(!lit)continue;
    const u=y+((rows-1)/2-row)*step,v=z-face*(column-(columns-1)/2)*step;
    const point=angle=>[x+face*.0003,u+step*.36*Math.cos(angle),v+face*step*.36*Math.sin(angle)];
    for(let index=0;index<6;index++){
      for(const p of [[x+face*.0003,u,v],point(index*Math.PI/3),point((index+1)*Math.PI/3)])vertices.push(...p,...normal);
    }
  }
  return upload(new Float32Array(vertices),[1,.62,.13,1],"IC専用LED");
}

function appendQuad(out, corners, normal) {
  for(const index of [0,1,2,0,2,3])out.push(...corners[index],...normal);
}

const resetLedState=model.extras.reset_led??"stop";
function gateIndicatorState(time,lane,side,kind){
  if(lane.reset)return kind==="ic"?lane.reset.lamps[side].ic:resetLedState;
  if(!lane.valid)return kind==="ic"?"off":"stop";
  if(lane!==activeLane())return idleOperationIndicator(lane,side,kind,time);
  return isOperating()?operationIndicator(side,kind,time):byId(side+"-"+kind).value;
}
function mountedRouteDisplay(lane,face){
  const shape=faceUsesWideHousing(lane,face)?"wide":"standard";
  const key=face.side+"-"+shape;
  return routeDisplays.get(key+(face.cabinet.icOnly?"-ic":""))??routeDisplays.get(key);
}
// One depth-tested additive batch for the whole station. Cache lens
// centroids by static vertex buffer and skip the dark and unpowered states.
const gateLightLenses=new WeakMap(),gateLightData=[];
const gateLightMesh={...upload(new Float32Array(),[1,1,1,1],"発光"),finish:9};
let lightView=null;
function beginGateLights(matrix){
  gateLightData.length=0;
  const right=unit([matrix[0],matrix[4],matrix[8]]),up=unit([matrix[1],matrix[5],matrix[9]]);
  const rim=passengerProfileCircles.get(12).map(([a,b])=>right.map((v,i)=>v*a+up[i]*b));
  lightView={rim,eye:cross(right,up)};
}
function drawGateLight(mesh,pose,lit=true){
  draw(mesh,pose,lit);
  if(lit)collectGateLight(mesh,pose);
}
function collectGateLight(mesh,pose){
  if(!lightView || mesh.tag==="stop-bar" || !mesh.count)return;
  let lens=gateLightLenses.get(mesh.buffer);
  if(!lens){
    const data=meshVertices.get(mesh.buffer);
    if(!data?.length)return;
    const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
    for(let i=0;i<data.length;i+=6)for(let j=0;j<3;j++){
      low[j]=Math.min(low[j],data[i+j]);high[j]=Math.max(high[j],data[i+j]);
    }
    const span=high.map((v,i)=>v-low[i]);
    lens={center:low.map((v,i)=>v+span[i]/2),radius:clamp(Math.max(...span)*1.13,.030*stationMeters,.123*stationMeters)};
    gateLightLenses.set(mesh.buffer,lens);
  }
  const [c,s,x,z]=drawingGate?gateRenderPose(drawingGate,pose):pose;
  const [a,b,d]=lens.center, {rim,eye}=lightView;
  const lift=lens.radius*.19;
  const X=x+c*a+s*d+eye[0]*lift,Y=b+eye[1]*lift,Z=z-s*a+c*d+eye[2]*lift;
  const [r,g,blue]=mesh.color;
  const edge=dir=>gateLightData.push(X+dir[0]*lens.radius,Y+dir[1]*lens.radius,Z+dir[2]*lens.radius,0,0,0);
  for(let i=0;i<rim.length;i++){
    gateLightData.push(X,Y,Z,r*.65,g*.65,blue*.65);
    edge(rim[i]);edge(rim[(i+1)%rim.length]);
  }
}
function drawLightBatch(mesh){
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE,gl.ONE);
  gl.depthMask(false);
  draw(mesh,fixedPose,true);
  gl.depthMask(true);
  gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  gl.disable(gl.BLEND);
}
function flushGateLights(){
  lightView=null;
  if(!gateLightData.length)return;
  updateMesh(gateLightMesh,gateLightData);
  drawLightBatch(gateLightMesh);
}
// gate_profiles.led_panel emits fans with the lens centre first. Keep
// the glow on the panel surface and never pool light across the whole sign.
function routeLensVertices(data){
  const out=data.slice();
  for(let i=0;i<out.length;i+=18){
    out[i+4]=0;
    for(const j of [i+6,i+12]){
      for(let axis=0;axis<3;axis++)out[j+axis]=data[i+axis]+1.54*(data[j+axis]-data[i+axis]);
      out[j+4]=1;
    }
  }
  return out;
}
function drawRouteLed(mesh,pose){
  if(mesh.finish!==10){draw(mesh,pose,true);return;}
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  draw(mesh,pose,true);
  gl.disable(gl.BLEND);
}
function drawIndicators(time,lane){
  for(const side of laneSides){
    const face=lane.faceData[side];
    if(!hasCabinetSignals(face))continue;
    const display=mountedRouteDisplay(lane,face);
    if(!display)continue;
    const pose=facePose(face);
    for(const part of ["frame","board","lenses"])for(const mesh of display[part]??[])draw(mesh,pose);
    const state=gateIndicatorState(time,lane,side,"led");
    for(const mesh of display[state]??[])drawRouteLed(mesh,pose);
  }
  for(const {side,object,stop,resetMark,icLabel} of indicators){
    const face=lane.faceData[side], route=object.tag==="led";
    if(route?(!hasCabinetSignals(face) || mountedRouteDisplay(lane,face)):!hasLaneReader(lane,side))continue;
    const offset=facePose(face);
    const state=gateIndicatorState(time,lane,side,object.tag);
    if(route){
      if(state==="arrow")drawRouteLed(face.cabinet.icOnly && icLabel?icLabel:object,offset);
      if(state==="stop")for(const part of stop)drawRouteLed(part,offset);
      if(state==="reset-cross")for(const part of resetMark??[])drawRouteLed(part,offset);
    } else {
      const colors={blue:[.15,.52,.91,1],red:[1,.13,.20,1],off:[.065,.085,.10,1]};
      object.color=colors[state];
      draw(object,offset,state!=="off");
      if(state!=="off")collectGateLight(object,offset);
    }
  }
}

const windowColors={
  off:[.20,.24,.26,1], red:[1,.08,.10,1], blue:[.14,.40,1,1], both:[.75,.23,1,1],
};
const lampLabels={red:"赤",white:"白",green:"緑",orange:"オレンジ"};
const inspectionScreens={
  off:null, ready:{title:"きっぷ・ICカード",caption:"きっぷは重ねてお入れください",icon:"tickets",count:2},
  reading:{title:"読取中",caption:"しばらくお待ちください",icon:"wait"},
  pass:{title:"お通りください",caption:"通行可",icon:"arrow"},
  tickets:{title:"きっぷをお取りください",icon:"tickets",count:4},
  error:{title:"係員にお知らせください",caption:"きっぷ・ICカードをご確認ください",icon:"stop",error:true},
  test:{title:"表示器点検",caption:"白・赤・緑・青",icon:"test"},
};
const inspectValue=(side,part,fallback="off")=>byId("inspect-"+side+"-"+part)?.value??fallback;
function setupInspection(){
  const box=byId("inspection-media");
  const field=(parent,side,part,name,options)=>{
    const label=document.createElement("label"),select=document.createElement("select");
    label.textContent=(side==="tx"?"入場側 ":"出場側 ")+name+" ";
    select.id="inspect-"+side+"-"+part;
    for(const [value,caption] of options){
      const option=document.createElement("option");
      option.value=value;
      option.textContent=caption;
      select.append(option);
    }
    select.addEventListener("change",()=>{
      if(part==="shutter"){prepareChime();syncMagneticShutters();}
      schedule();
    });
    label.append(select);
    parent.append(label);
  };
  const screens=[["off","消灯"],["ready","操作案内"],["reading","読取中"],["pass","通行可"],
    ["tickets","きっぷ受け取り案内"],["error","エラー"],["test","点検パターン"]];
  for(const side of laneSides){
    field(box,side,"shutter","シャッタ",[["open","開"],["closed","閉"]]);
    if(model.extras.station_shinkansen){
      const examples=[...screens,...Array.from(shinkansenInspectionScreens,([key,[label]])=>[key,label])];
      field(box,side,"in-screen","手前モニタ",examples);
      field(box,side,"out-screen","奥モニタ",examples);
      field(box,side,"return-guide","取出口案内灯",[["off","消灯"],["green","緑"]]);
      const option=document.createElement("option");
      option.value="reset-cross";
      option.textContent="赤のバツ";
      byId(side+"-led").append(option);
    }else{
      field(box,side,"out-screen","旅客モニタ",screens);
      field(box,side,"display-warning","モニタ下ランプ",[["off","消灯"],["red","赤"],["blue","青"]]);
      for(const [zone,name] of [["low","手前2灯"],["center","中央2灯"],["high","奥2灯"]]){
        field(box,side,"window-"+zone,"センサ窓 "+name,
          [["linked","窓内LEDと連動"],["off","消灯"],["red","赤"],["blue","青"],["both","赤＋青"]]);
      }
    }
  }
  syncInspectionControls();
}
function syncInspectionControls(){
  for(const side of laneSides){
    const reader=hasLaneReader(activeLane(),side);
    const outputs={"shutter":hasLaneMagneticReader(activeLane(),side),
      "in-screen":reader,"out-screen":reader,"return-guide":hasLaneMagneticReader(activeLane(),side),
      "display-warning":reader && !activeLane().faceData[side]?.cabinet.icOnly,
      "window-low":!!activeLane().faceData[side]?.profile,
      "window-center":!!activeLane().faceData[side]?.profile,
      "window-high":!!activeLane().faceData[side]?.profile};
    for(const [part,fitted] of Object.entries(outputs)){
      const select=byId("inspect-"+side+"-"+part);
      if(select)select.disabled=isOperating() || !fitted;
    }
  }
}
for(const side of ["tx","rx"]){
  const group=document.createElement("fieldset");
  const title=document.createElement("legend");
  title.textContent=cabinetLabel(side)+" 上部";
  group.append(title);
  for(const [color,labelText] of Object.entries(lampLabels)){
    const label=document.createElement("label");
    const input=document.createElement("input");
    input.type="checkbox";
    input.checked=true;
    input.id=side+"-top-"+color;
    const caption=document.createElement("span");
    caption.textContent=labelText;
    input.addEventListener("change",schedule);
    label.append(input,caption);
    group.append(label);
  }
  byId("roof-lamps").append(group);
  byId(side+"-window").addEventListener("change",schedule);
}
function drawPanels(time,lane){
  const live=lane===activeLane();
  for(const {side,object,defaultColor} of panels){
    const face=lane.faceData[side];
    if(!face?.profile)continue;
    const offset=facePose(face);
    const rear=face.rear;
    if(rear!==object.meshName.endsWith("rear lamps"))continue;
    if(object.tag.startsWith("window-led-")){
      const individual=inspectValue(side,"window-"+object.tag.slice("window-led-".length),"linked");
      const state=lane.reset?lane.reset.lamps[side][object.tag]:!lane.valid?"off":
        !live?operatingWindowIndicator(lane,side,object.tag,time):
        isOperating() ? operationIndicator(side,object.tag,time) : individual==="linked"?byId(side+"-window").value:individual;
      object.color=windowColors[state];
      drawGateLight(object,offset,state!=="off");
    } else if(object.tag==="return-guide"){
      if(!hasLaneMagneticReader(lane,side))continue;
      const outlet=lane.ticketOutlets?.[side];
      const shown=lane.reset?false:live && !isOperating()?inspectValue(side,"return-guide")==="green":
        outlet?.phase==="ready" || outlet?.phase==="returning" ||
          lane.ticketHandler?.side===side && lane.ticketHandler.phase==="returning";
      if(shown)drawGateLight(object,offset);
    } else if(object.tag==="display-warning"){
      if(!hasLaneReader(lane,side) || face.cabinet.icOnly)continue;
      const color=live && !isOperating()?inspectValue(side,"display-warning"):displayLampColor(lane,side,time);
      object.color=color==="red"?defaultColor:color==="blue"?windowColors.blue:[.07,.10,.12,1];
      drawGateLight(object,offset,color!=="off");
    } else {
      if(!hasCabinetSignals(face))continue;
      const isLit=lane.valid && (live && !isOperating()?byId(side+"-"+object.tag).checked:
        operatingRoofLamp(side,object.tag,time,lane));
      object.color=isLit?defaultColor:[.16,.19,.20,1];
      drawGateLight(object,offset,isLit);
    }
  }
}

let flapPositions={};
const flapMaximumSpeed=2.4, flapAcceleration=23;
const flapPairs=["tx-end","rx-end"];
const newFlapMotion=value=>({value,from:value,to:value,lastTime:null,flex:{tx:0,rx:0},velocity:0});
const newLaneFlaps=lane=>Object.fromEntries(flapPairs.map(pair=>{
  const value=Number(restingFlapClosed(lane,pair));
  return [pair,newFlapMotion(value)];
}));
function advanceFlapFlex(lane,pair,movement,time){
  const seconds=movement.flexTime==null?1/60:clamp((time-movement.flexTime)/1000,0,.12);
  movement.flexTime=time;
  let changing=false;
  for(const side of laneSides){
    const pressure=lane.reset?0:.88*movement.value*flapPressure(pair,lane,side);
    const next=movement.flex[side]+(pressure-movement.flex[side])*(1-Math.exp(-seconds*27));
    movement.flex[side]=Math.abs(pressure-next)<.002?pressure:next;
    changing ||= movement.flex[side]!==pressure;
  }
  return changing;
}
function commandFlap(movement,goal,immediate=false){
  const resting=movement.value===movement.to && !movement.velocity;
  if(immediate && resting){
    movement.value=movement.from=movement.to=goal;
    movement.lastTime=null;
  }else if(goal!==movement.to){
    movement.from=movement.value;
    movement.to=goal;
    if(resting)movement.lastTime=null;
    schedule();
  }
}
function advanceFlapMotor(movement,time){
  if(movement.value===movement.to && !movement.velocity)return false;
  let remaining=movement.lastTime===null?0:clamp((time-movement.lastTime)/1000,0,.65);
  movement.lastTime=time;
  while(remaining>0){
    const dt=Math.min(remaining,.012);
    remaining-=dt;
    const distance=movement.to-movement.value;
    const speed=Math.sign(distance)*Math.min(flapMaximumSpeed,Math.sqrt(2*flapAcceleration*Math.abs(distance)));
    const previous=movement.velocity??0;
    movement.velocity=previous+clamp(speed-previous,-flapAcceleration*dt,flapAcceleration*dt);
    const next=movement.value+(previous+movement.velocity)*.5*dt;
    if((movement.to-next)*distance<=0 && (next-movement.value)*distance>=0){
      movement.value=movement.to;
      movement.velocity=0;
      return true;
    }
    movement.value=clamp(next,0,1);
    if((movement.value===0 && movement.velocity<0) || (movement.value===1 && movement.velocity>0))movement.velocity=0;
  }
  return false;
}
let blockedThrough=new Set();
const protectionBeams={"tx-end":[], "rx-end":[]};
for(const beam of model.extras.beams){
  if(beam.row==="flap")protectionBeams[beam.start[0]>0?"tx-end":"rx-end"].push(beam.id);
}
function flapObstructions(pair){
  return protectionBeams[pair].filter(id=>blockedThrough.has(id));
}
function setFlap(pair, closed, immediate=false){
  const movement=flapPositions[pair];
  const goal=closed?1:0;
  if(goal!==movement.to)logEvent("フラップ",closed?"閉扉指令":"開扉指令",{pair});
  commandFlap(movement,goal,immediate && !(goal>movement.value && flapObstructions(pair).length));
}
for(const pair of flapPairs){
  const control=byId("flap-"+pair);
  flapPositions[pair]=newFlapMotion(0);
  control.addEventListener("change",()=>{if(!isOperating())setFlap(pair,control.value==="closed");});
}
function advanceFlaps(time){
  let moving=false;
  const stopped=[];
  for(const [pair,movement] of Object.entries(flapPositions)){
    if(activeLane().reset && movement.to!==0)setFlap(pair,false);
    moving=advanceFlapFlex(activeLane(),pair,movement,time) || moving;
    if(movement.value===movement.to && !movement.velocity)continue;
    if(!activeLane().reset && (movement.to>movement.value || movement.velocity>0)){
      const obstructed=flapObstructions(pair);
      if(obstructed.length && movement.to>movement.value){
        movement.velocity=0;
        movement.lastTime=null;
        stopped.push((pair==="tx-end"?"入場側":"出場側")+" "+obstructed.join("、"));
        continue;
      }
      if(obstructed.length && movement.velocity>0)movement.velocity=0;
    }
    if(advanceFlapMotor(movement,time)){
      logEvent("フラップ",movement.to?"閉扉完了":"開扉完了",{pair});
      if(movement.to && observedEg40Monitor && activeLane().unpaidAlarm?.afterUnfinished)refreshGateMonitor();
    }
    if(movement.value!==movement.to || movement.velocity)moving=true;
  }
  const status=byId("flap-interlock");
  const message=stopped.length?"閉扉停止　"+stopped.join(" ／ "):"";
  if((!stationLaneContext || activeLane()===selectedLane()) && status.textContent!==message){
    logEvent("フラップ",message||"閉扉停止を解除");
    status.textContent=message;
  }
  if(moving)schedule();
}

let cabinetMeshes=[];
const stickerDigits=[
  [[[.25,0],[.75,0],[1,.2],[1,.8],[.75,1],[.25,1],[0,.8],[0,.2],[.25,0]]],
  [[[.18,.76],[.60,1],[.60,0]]],
  [[[.04,.75],[.2,.95],[.68,1],[.95,.83],[.90,.64],[.04,0],[1,0]]],
  [[[.06,.9],[.30,1],[.72,.99],[.95,.82],[.81,.62],[.46,.52],[.8,.44],[.99,.25],[.84,.07],[.56,0],[.19,.03],[0,.13]]],
  [[[.77,0],[.77,1],[0,.32],[1,.32]]],
  [[[.96,1],[.17,1],[.09,.53],[.35,.58],[.73,.57],[.98,.40],[.98,.19],[.79,.04],[.48,0],[.17,.04],[0,.17]]],
  [[[.82,.97],[.43,.99],[.18,.82],[.02,.52],[.02,.22],[.19,.04],[.59,0],[.88,.10],[.97,.31],[.79,.51],[.52,.55],[.23,.49],[.03,.34]]],
  [[[0,1],[1,1],[.35,0]]],
  [[[.5,.52],[.13,.60],[.03,.77],[.19,.95],[.5,1],[.81,.95],[.97,.77],[.87,.60],[.5,.52],[.12,.41],[0,.22],[.14,.06],[.5,0],[.86,.06],[1,.22],[.88,.41],[.5,.52]]],
  [[[.97,.66],[.75,.51],[.43,.44],[.18,.51],[.02,.68],[.10,.87],[.31,.99],[.69,1],[.91,.86],[.98,.61],[.89,.33],[.68,.08],[.30,0],[.13,.04]]],
];
function appendLaneSticker(backing,ink,number,face,doubled){
  const toward=face.side==="tx"?1:-1;
  const inward=face.cabinet.front==="tx"?1:-1;
  // Number stickers sit on the colored end panel. The two stickers on a
  // shared center cabinet sit together on that same panel.
  const text=String(number);
  const glyphWidth=text.length===1?.009:.006;
  const advance=glyphWidth+.0024;
  for(const end of [-1,1]){
    const role=face.cabinet.role==="secondary"?"main":face.cabinet.role;
    const plates=model.extras.nameplates?.[role]?.[end===inward?"inlet":"outlet"];
    const plate=plates?.find(item=>item.front===!face.rear)??plates?.[0];
    const center=face.cabinet.offset+(plate?inward*plate.z:inward*.011+(doubled?toward*.014:0));
    const halfWidth=plate?.halfWidth??(doubled?.0125:.015);
    const height=plate?.height??.024, y=plate?.y??.089;
    const flat=-toward*halfWidth, shoulder=toward*(halfWidth-.006);
    const label=[[flat,y-height/2],[shoulder,y-height/2],[toward*halfWidth,y],
      [shoulder,y+height/2],[flat,y+height/2]];
    const normal=[end,0,0];
    const skinPoint=([z,height])=>[gateX(face.cabinet)+end*.5005,height,center+z];
    const corners=label.map(skinPoint);
    if(end===toward)corners.reverse();
    for(let i=1;i<corners.length-1;i++){
      for(const point of [corners[0],corners[i],corners[i+1]])backing.push(...point,...normal);
    }
    const printCenter=center-toward*.0022;
    const strokeRadius=.00105;
    const x=gateX(face.cabinet)+end*.5008;
    for(const [index,digit] of [...text].entries()){
      const start=(index-(text.length-1)/2)*advance-glyphWidth/2;
      for(const stroke of stickerDigits[digit]){
        const points=stroke.map(([x,glyphY])=>[printCenter-end*(start+x*glyphWidth),y+(glyphY-.5)*(plate?.glyphHeight??.014)]);
        for(let i=1;i<points.length;i++){
          const [z1,y1]=points[i-1], [z2,y2]=points[i];
          const dz=z2-z1,dy=y2-y1;
          const radius=strokeRadius/Math.hypot(dz,dy);
          const uz=-dy*radius,uy=dz*radius;
          const quad=[[x,y1+uy,z1+uz],[x,y1-uy,z1-uz],[x,y2-uy,z2-uz],[x,y2+uy,z2+uz]];
          appendQuad(ink,end>0?quad.reverse():quad,normal);
        }
        for(const [z1,y1] of points){
          const rim=i=>{
            const angle=end*i*Math.PI/4;
            return [x,y1+strokeRadius*Math.cos(angle),z1+strokeRadius*Math.sin(angle)];
          };
          for(let i=0;i<8;i++)ink.push(x,y1,z1,...normal,...rim(i),...normal,...rim(i+1),...normal);
        }
      }
    }
  }
}
function buildLaneStickers(){
  const stickersByCabinet=new Map();
  for(const lane of layoutLanes){
    if(!lane.valid)continue;
    for(const face of Object.values(lane.faceData)){
      const id=face.cabinet.id;
      if(!stickersByCabinet.has(id))stickersByCabinet.set(id,[]);
      stickersByCabinet.get(id).push({face,number:laneNumber(lane)});
    }
  }
  const backing=[],ink=[];
  for(const stickers of stickersByCabinet.values()){
    for(const {face,number} of stickers){
      const start=backing.length,print=ink.length;
      appendLaneSticker(backing,ink,number,face,stickers.length===2);
      placeGateVertices(backing,start,backing.length,face.cabinet);
      placeGateVertices(ink,print,ink.length,face.cabinet);
    }
  }
  if(!backing.length)return [];
  return [upload(new Float32Array(backing),[.90,.93,.94,1],"lane number sticker"),
    upload(new Float32Array(ink),[.028,.033,.037,1],"lane number ink")];
}
function placeGateVertices(data,start,end,gate){
  if(!gate?.setFrame)return;
  for(let index=start;index<end;index+=6){
    const position=gateStationPoint(gate,data[index],data[index+2]);
    const normal=gateStationVector(gate,data[index+3],data[index+5]);
    data[index]=position.x;data[index+2]=position.z;
    data[index+3]=normal.x;data[index+5]=normal.z;
  }
}
function rebuildCabinetMeshes(){
  for(const meshes of backgroundOptics.values())for(const mesh of meshes)gl.deleteBuffer(mesh.buffer);
  backgroundOptics.clear();
  const batches=new Map();
  const emit=model.materials.find(material=>material.name==="emit").pbrMetallicRoughness.baseColorFactor;
  const receive=model.materials.find(material=>material.name==="receive").pbrMetallicRoughness.baseColorFactor;
  for(const lane of [...layoutLanes,...detachedFaces])for(const {side,object} of opaque){
    const face=lane.faceData[side];
    if(!face?.profile)continue;
    const wideOnly=/ wide (?:housing|hardware|sensor) /.test(object.meshName);
    const wide=faceUsesWideHousing(lane,face);
    if(wideOnly && !wide)continue;
    const blanking=object.meshName.match(/ blanking (tx-end|rx-end)$/);
    if(blanking && (wide || !lane.entranceFilled || hasPhysicalFlap(lane,blanking[1])))continue;
    const pocket=object.meshName.match(/pocket (tx-end|rx-end)$/);
    if(pocket && (wide || !hasPhysicalFlap(lane,pocket[1])))continue;
    const standardPocket=object.meshName.includes(" standard flap pocket ");
    const seal=object.meshName.match(/ wide seal (tx-end|rx-end)$/);
    if(seal && (!wide || hasPhysicalFlap(lane,seal[1])))continue;
    const rearSeal=object.meshName.match(/ rear seal (tx-end|rx-end)$/);
    if(rearSeal && (!face.rear || hasPhysicalFlap(lane,rearSeal[1])))continue;
    const hardware=object.meshName.match(/hardware (tx-end|rx-end) (front|rear)$/);
    const wideHardware=object.meshName.match(/ wide hardware (tx-end|rx-end)$/);
    if(wide && hardware?.[2]==="front")continue;
    if(wideHardware && !hasPhysicalFlap(lane,wideHardware[1]))continue;
    let hardwareLane=lane;
    if(hardware?.[2]==="rear"){
      if(face.rear || face.cabinet.role!=="center")continue;
      hardwareLane=layoutLanes.find(item=>laneSides.some(side=>item.faceData[side].id===face.cabinet.id+".rear"))??lane;
    }
    if(hardware && !hasPhysicalFlap(hardwareLane,hardware[1]))continue;
    const optical=object.tag==="emit" || object.tag==="receive";
    const positionMarker=optical || object.tag==="amber";
    const windowMarker=object.tag==="amber" || object.meshName.endsWith("window ports");
    const centerFront=face.cabinet.role==="center" && !face.rear;
    if(face.rear && !blanking && !standardPocket && !pocket && !rearSeal && !positionMarker && object.tag!=="sensor-aperture")continue;
    if(face.rear && object.tag==="amber" && Object.keys(model.extras.rear_reflective_positions??{}).length)continue;
    const auxiliary=face.cabinet.role==="aux";
    if(object.meshName.endsWith("reader deck") && auxiliary)continue;
    if(object.meshName.endsWith("auxiliary deck") && !auxiliary)continue;
    if((object.meshName.endsWith("roof lamp") || object.meshName.endsWith("route display")) &&
       !hasCabinetSignals(face))continue;
    if(object.meshName.endsWith("center rear") && !centerFront)continue;
    if(object.meshName.endsWith("rear face") && centerFront)continue;
    if(!hasLaneReader(lane,side) && object.meshName.endsWith("deck controls"))continue;
    if(model.extras.ic_only_cabinets && object.meshName.includes(" reset ") && object.meshName.endsWith("collar deck controls") &&
       !hasEg40ResetSwitch(face))continue;
    if(face.cabinet.icOnly && /(?:recess inlet|recess floor|inlet opening) deck controls$/.test(object.meshName))continue;
    const rearShift=face.rear && windowMarker?
      object.depth-Math.sign(object.depth)*(model.extras.clear_passage_width/2-.0013):0;
    const offset=facePose(face)[3]-rearShift;
    const color=optical?(face.emitting?emit:receive):
      object.tag==="wide-frame" && face.cabinet.icOnly?model.extras.wide_housing.icShell:object.material;
    const key=(positionMarker?"sensor marker:":"cabinet:")+color.join(",");
    if(!batches.has(key))batches.set(key,{color,parts:[],size:0,positionMarker});
    const batch=batches.get(key);
    let vertices=object.vertices;
    if(hardware && Math.abs((hardwareLane.width??standardClearance)-standardClearance)>geometryTolerance){
      const pivot=movingFlaps.find(flap=>flap.side===side && flap.pair===hardware[1]).pivot[0];
      vertices=new Float32Array(vertices);
      const scale=laneFlapScale(hardwareLane,face);
      for(let i=0;i<vertices.length;i+=6)vertices[i]=pivot+(vertices[i]-pivot)*scale;
    }
    if(lane.entranceFilled && optical && (object.meshName.endsWith(" flap ports") || object.meshName.includes(" wide sensor "))){
      vertices=new Float32Array(vertices);
      for(let i=0;i<vertices.length;i+=6){
        vertices[i+2]+=filledFlapPortLift(lane,side,vertices[i]);
      }
    }
    batch.parts.push({vertices,offset,x:gateX(face.cabinet),gate:face.cabinet});
    batch.size+=object.vertices.length;
  }
  const rearMarkers=[];
  for(const lane of layoutLanes)for(const side of laneSides){
    if(!lane.faceData[side].rear)continue;
    for(const beam of reflectiveBeams){
      if(beam.emitter.toLowerCase()!==side || !rearReflectivePosition(beam))continue;
      const point=reflectForLane(lane,beam).start;
      point[0]+=gateX(lane);
      point[2]+=lane.offset;
      const base=[...point];
      base[2]+=side==="tx"?-.0026:.0026;
      const start=rearMarkers.length;
      appendTube(rearMarkers,base,point,.0035,true);
      placeGateVertices(rearMarkers,start,rearMarkers.length,lane);
    }
  }
  if(rearMarkers.length){
    const color=model.materials.find(material=>material.name==="amber").pbrMetallicRoughness.baseColorFactor;
    batches.set("rear reflective markers",{color,parts:[{vertices:rearMarkers,offset:0}],size:rearMarkers.length,positionMarker:true});
  }
  const {vertices,color}=cabinetJointTemplate;
  const joints=[];
  for(let index=1;index<physicalCabinets.length;index++){
    const left=physicalCabinets[index-1],right=physicalCabinets[index];
    if(!left.setFrame && !right.setFrame && cabinetSetBoundary(left,right) && Math.abs(gateX(left)-gateX(right))<=geometryTolerance &&
      Math.abs(clearanceBetween(left,right))<=geometryTolerance){
      joints.push({vertices,offset:(left.offset+right.offset)/2,x:gateX(left)});
    }
  }
  if(joints.length)batches.set("cabinet joint",{color,parts:joints,size:joints.length*vertices.length});
  for(const object of cabinetMeshes)gl.deleteBuffer(object.buffer);
  cabinetMeshes=Array.from(batches.values(),({color,parts,size,positionMarker})=>{
    const data=new Float32Array(size);
    let start=0;
    for(const {vertices,offset,x=0,gate} of parts){
      data.set(vertices,start);
      for(let index=start;index<start+vertices.length;index+=6){data[index]+=x;data[index+2]+=offset;}
      placeGateVertices(data,start,start+vertices.length,gate);
      start+=vertices.length;
    }
    return upload(data,color,positionMarker?"sensor position":"cabinet");
  });
  cabinetMeshes.push(...buildLaneStickers());
}
function drawCabinetMeshes(){
  const showPositions=byId("sensor-positions").checked;
  for(const mesh of cabinetMeshes)if(showPositions || mesh.tag!=="sensor position")draw(mesh);
}

function drawLane(lane,time){
  if(lane.setFrame && drawingGate!==lane)return withGateDrawing(lane,()=>drawLane(lane,time));
  const station=stationTraffic.get(lane.id);
  if(station && !stationLaneContext){withStationLane(station,()=>drawLane(lane,time));return;}
  const live=lane===activeLane();
  if(live && !stationLaneContext)advanceFlaps(time);
  const motion=live?flapPositions:lane.flapMotion;
  if(motion && !live){
    for(const pair of flapPairs){
      const movement=motion[pair];
      commandFlap(movement,Number(restingFlapClosed(lane,pair)));
      advanceFlapMotor(movement,time);
      if(advanceFlapFlex(lane,pair,movement,time) || movement.value!==movement.to || movement.velocity)schedule();
    }
  }
  for(const {side,object,pivot,pair,closed_angle,wide} of movingFlaps){
    const face=lane.faceData[side];
    if(!face?.profile?.flaps || !!wide!==faceUsesWideHousing(lane,face) || !hasPhysicalFlap(lane,pair))continue;
    const value=motion?.[pair].value??0, flex=motion?.[pair].flex[side]??0;
    // Older EG40 station layouts use a 0.50 gap. Respect the drawn leaf
    // length by limiting the last part of closing in that gap.
    const reach=wide?model.extras.wide_housing.leafReach:0;
    const maxAngle=reach?Math.asin(clamp((lane.width/2-Math.abs(Math.abs(pivot[2])-standardClearance/2)-.001)/reach,0,1)):
      Math.abs(closed_angle);
    const angle=Math.sign(closed_angle)*Math.min(maxAngle,Math.abs(closed_angle)*value)-Math.sign(pivot[2])*flex;
    draw(object,[Math.cos(angle),Math.sin(angle),pivot[0]+gateX(lane),pivot[2]+facePose(face)[3]],false,laneFlapScale(lane,face));
  }
  drawIndicators(time,lane);
  drawPanels(time,lane);
  drawMagnetic(lane,time);
}

function appendDeckPatch(out,[x,y,z],slope,halfLength,halfWidth){
  const surface=(dx,dz)=>[x+dx,y+slope*dx,z+dz];
  appendQuad(out,[
    surface(-halfLength,-halfWidth),surface(-halfLength,halfWidth),
    surface(halfLength,halfWidth),surface(halfLength,-halfWidth),
  ],unit([-slope,1,0]));
}

const magneticShutters=Object.fromEntries(laneSides.map(side=>{
  const {point:[x,y,z],slope}=model.extras.ticket_slots[side].inlet;
  const base=[], tabs=[];
  appendDeckPatch(base,[x,y+.0015,z],slope,.0065,.026);
  for(const offset of [-.010,.010])appendDeckPatch(tabs,[x,y+.0019,z+offset],slope,.004,.006);
  return [side,[upload(new Float32Array(base),[.73,.53,.12,1],"inlet shutter"),
    upload(new Float32Array(tabs),[.33,.19,.13,1],"inlet shutter tabs")]];
}));
const magneticPaperMesh=upload(new Float32Array(),[.84,.88,.71,1],"magnetic ticket");
const magneticBackMesh=upload(new Float32Array(),[.09,.11,.09,1],"magnetic stripe");
const outletLampColors={green:[.13,.92,.37,1],blue:[.18,.60,1,1],red:[1,.10,.09,1]};
function drawMagnetic(lane,time){
  for(const side of laneSides){
    if(magneticOutletMeshes[side].length && hasLaneMagneticReader(lane,side)){
      const {count,color}=magneticOutletLamps(lane,side,time);
      const pose=facePose(lane.faceData[side]);
      magneticOutletMeshes[side].forEach((mesh,i)=>drawGateLight(i<count?{...mesh,color:outletLampColors[color]}:mesh,pose,i<count));
      if(lane.ticketOutlets?.[side]?.outletLampAt!=null)schedule();
    }
    const bit=side==="tx"?1:2;
    if(!(lane.ticketShutters&bit))continue;
    for(const mesh of magneticShutters[side])draw(mesh,facePose(lane.faceData[side]));
  }
  if(lane.ticketHandler)drawMagneticTicket(lane,lane.ticketHandler,time);
  for(const ticket of outletTickets(lane))drawMagneticTicket(lane,ticket,time);
  for(const ticket of resetTickets(lane))drawMagneticTicket(lane,ticket,time);
}
function drawMagneticTicket(lane,ticket,time){
  const pose=magneticTicketPose(lane,ticket,time);
  if(!pose)return;
  const {point:[x,y,z],slope,upright,exposed}=pose, front=[], stripe=[];
  if(upright){
    if(exposed<=0)return;
    const y0=y-exposed/2, y1=y+exposed/2;
    const normal=[1,0,0];
    appendQuad(front,[[x,y0,z-.014],[x,y1,z-.014],[x,y1,z+.014],[x,y0,z+.014]],normal);
    const offset=x+.0004*Math.sign(x);
    const stripeTop=y1-Math.min(.003,exposed*.2);
    const stripeBottom=Math.max(y0,stripeTop-.0015);
    if(!ticket.ex)appendQuad(stripe,[[offset,stripeBottom,z-.012],[offset,stripeTop,z-.012],
      [offset,stripeTop,z+.012],[offset,stripeBottom,z+.012]],normal);
  }else{
    appendDeckPatch(front,[x,y,z],slope,.014,.009);
    appendDeckPatch(stripe,[x,y+.0004,z+.0035],slope,.012,.0008);
  }
  updateMesh(magneticPaperMesh,front);
  updateMesh(magneticBackMesh,stripe);
  draw(ticket.ex?{...magneticPaperMesh,color:[.93,.94,.96,1]}:magneticPaperMesh);
  draw(magneticBackMesh);
}

function appendTube(out,start,end,radius,capped=false){
  const vector=sub(end,start);
  if(Math.hypot(...vector)<1e-7)return;
  const axis=unit(vector);
  const u=unit(cross(axis,Math.abs(axis[0])>.9?[0,1,0]:[1,0,0])),v=cross(axis,u);
  const [radiusU,radiusV]=Array.isArray(radius)?radius:[radius,radius];
  const around=Array.from({length:8},(_,i)=>{
    const angle=Math.PI*i/4;
    return u.map((value,j)=>value*radiusU*Math.cos(angle)+v[j]*radiusV*Math.sin(angle));
  });
  const add=(p,q)=>p.map((n,i)=>n+q[i]);
  for(let i=0;i<8;i++){
    const a=around[i],b=around[(i+1)%8];
    appendQuad(out,[add(start,a),add(start,b),add(end,b),add(end,a)],unit(a.map((n,k)=>n+b[k])));
    if(capped){
      const down=axis.map(value=>-value);
      for(const point of [start,add(start,b),add(start,a)])out.push(...point,...down);
      for(const point of [end,add(end,a),add(end,b)])out.push(...point,...axis);
    }
  }
}

function appendBox(out,{min,max}){
  const [a,b,c]=min,[x,y,z]=max;
  const p=[[a,b,c],[x,b,c],[x,y,c],[a,y,c],[a,b,z],[x,b,z],[x,y,z],[a,y,z]];
  for(const [ids,normal] of [
    [[0,3,2,1],[0,0,-1]],[[4,5,6,7],[0,0,1]],[[0,1,5,4],[0,-1,0]],
    [[2,3,7,6],[0,1,0]],[[0,4,7,3],[-1,0,0]],[[1,2,6,5],[1,0,0]]
  ])appendQuad(out,ids.map(i=>p[i]),normal);
}

function updateMesh(mesh,vertices){
  const data=new Float32Array(vertices);
  gl.bindBuffer(gl.ARRAY_BUFFER,mesh.buffer);
  gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);
  meshVertices.set(mesh.buffer,data);
  mesh.count=vertices.length/6;
}
const blank=new Float32Array();
const opticalMeshes={
  through:upload(blank,[.12,.97,.79,.44],"through"),
  throughBlocked:upload(blank,[1,.20,.28,.68],"through"),
  near:upload(blank,[1,.63,.24,.19],"reflective"),
  reflection:upload(blank,[1,.64,.22,.48],"reflective"),
  reflectionHit:upload(blank,[1,.79,.27,.78],"reflective"),
};
const targetMesh=upload(blank,[.56,.61,.84,1],"target");
let throughBeams=[];
let opticalCabinets=[];
function faceBeamPoint(lane,side,point){
  if(!lane.faceData[side]?.rear || Math.abs(point[2])<model.extras.clear_passage_width/2+.01)return [...point];
  const face=model.extras.clear_passage_width/2-.002;
  return [point[0],point[1],Math.sign(point[2])*face];
}
function filledFlapPortLift(lane,side,x){
  if(!lane.entranceFilled || hasPhysicalFlap(lane,x>0?"tx-end":"rx-end"))return 0;
  return (side==="tx"?1:-1)*(model.extras.filled_flap_port_lift??0);
}
function throughForLane(lane,pair){
  const [source,target]=pair.tx.channel==="emit"?[pair.tx,pair.rx]:[pair.rx,pair.tx];
  const relative=port=>{
    const [x,y,z]=port.point,localX=x-gateX(lane);
    const side=port===pair.tx?"tx":"rx";
    const lift=pair.row==="flap"?filledFlapPortLift(lane,side,localX):0;
    return [localX,y,z-lane.offset+lift];
  };
  return {id:pair.id,row:pair.row,emitter:source.faceId,receiver:target.faceId,
    start:relative(source),end:relative(target)};
}
function rearReflectivePosition(beam){
  return model.extras.rear_reflective_positions?.[beam.id.replace(/-RX$/,"")];
}
function reflectForLane(lane,beam){
  const side=beam.emitter.toLowerCase(),face=lane.faceData[side];
  const start=faceBeamPoint(lane,side,beam.start);
  const rearPosition=face.rear && rearReflectivePosition(beam);
  if(rearPosition)[start[0],start[1]]=rearPosition;
  const nominalHalfWidth=Math.abs(start[2]);
  start[2]+=facePose(face)[3]-lane.offset;
  return {...beam,start,nominalHalfWidth,
    display_end:beam.display_end.map((value,index)=>value+start[index]-beam.start[index])};
}
function laneOpticalHousing(lane){
  const housing=model.extras.optical_housing;
  return physicalCabinets.flatMap(cabinet=>{
    if(cabinet.setFrame!==lane.setFrame && (cabinet.setFrame || lane.setFrame))return [];
    const side=cabinet.front==="tx"?1:-1;
    const center=cabinet.offset-lane.offset;
    const front=center+side*cabinetWidth/2;
    const rear=center-side*cabinetWidth/2;
    const joint=front-side*housing.deck_depth;
    const sign=housing.mirror_rx?side:1;
    const x=gateX(cabinet)-gateX(lane);
    const deck=cabinet.role==="aux"?(housing.auxiliary??housing.deck):housing.deck;
    return [
      {profile:deck,z0:Math.min(front,joint),z1:Math.max(front,joint),sign,x},
      {profile:housing.rim,z0:Math.min(joint,rear),z1:Math.max(joint,rear),sign,x},
    ];
  });
}
function applyOpticalDirection(){
  const lane=activeLane();
  throughBeams=lane.valid?lane.pairs.map(pair=>throughForLane(lane,pair)):[];
  activeReflection=lane.valid?reflectiveBeams.map(beam=>reflectForLane(lane,beam)):[];
  opticalCabinets=laneOpticalHousing(lane);
  switchOpticalControls(selectedLane());
  populateReflective();
  refreshOpticalMode();
}
let activeReflection;

const backgroundOptics=new Map();
const backgroundOpticsKey=lane=>lane.id+":"+lane.signature;
function pruneBackgroundOptics(){
  const activeKeys=new Set(layoutLanes.filter(lane=>lane.valid).map(backgroundOpticsKey));
  for(const [key,meshes] of backgroundOptics){
    if(activeKeys.has(key))continue;
    meshes.forEach(mesh=>gl.deleteBuffer(mesh.buffer));
    backgroundOptics.delete(key);
  }
}
function invalidateBackgroundOptics(lane){
  if(!lane)return;
  const key=backgroundOpticsKey(lane);
  for(const mesh of backgroundOptics.get(key)??[])gl.deleteBuffer(mesh.buffer);
  backgroundOptics.delete(key);
}
const showSensorBeams=type=>byId("sensor-beams").checked && byId(type).checked;
function drawPreviewOptics(){
  if(!replay.frame && !showSensorBeams("through") && !showSensorBeams("reflective"))return;
  for(const lane of layoutLanes){
    if(!lane.valid || stationTraffic.has(lane.id))continue;
    let meshes=Object.values(opticalMeshes);
    if(lane!==activeLane()){
      const key=backgroundOpticsKey(lane);
      if(!backgroundOptics.has(key))backgroundOptics.set(key,buildIdleOptics(lane));
      meshes=backgroundOptics.get(key);
    }
    const pose=gateRenderPose(lane,gatePose(lane));
    for(const mesh of meshes)drawSensorBeam(mesh,pose);
  }
}
function buildIdleOptics(lane,target=testObjectLaneId===lane.id?placedTestObject:null){
  const housing=laneOpticalHousing(lane);
  const vertices=emptyOpticalVertices();
  const through=lane.pairs.map(pair=>throughForLane(lane,pair));
  appendThroughRays(vertices,sampleThroughBeams(through,target,housing).rays);
  for(const base of reflectiveBeams){
    const beam=reflectForLane(lane,base);
    appendReflectiveRays(vertices,beam,optics.reflective(beam,reflectiveSettings(beam,lane),target,housing));
  }
  return Object.entries(vertices).filter(([,data])=>data.length).map(([key,data])=>
    upload(new Float32Array(data),opticalMeshes[key].color,opticalMeshes[key].tag));
}
const reflectiveBeams=model.extras.beams.filter(beam=>beam.display_end);
const choice=byId("beam-choice");
const addChoice=(value,label)=>{
  const option=document.createElement("option");
  option.value=value;option.textContent=label;choice.append(option);
};
addChoice("all","この通路の共通設定");
for(const beam of reflectiveBeams)addChoice(beam.id,beam.id.replace("-RX","") + "（" + cabinetLabel(beam.emitter.toLowerCase()) + "）");
const fieldNames=["threshold","yaw","pitch"];
const makeReflectiveSettings=()=>({common:{threshold:25,yaw:0,pitch:37},overrides:{}});
const legacyReflection=makeReflectiveSettings();
const reflectionByWidth={standard:makeReflectiveSettings(),wide:makeReflectiveSettings()};
let laneOptics={};
const laneOpticalFields=["height-rule","reflect-model","reflect-axes","reflect-min","reflect-max","reflect-split"];
let opticalDefaults=null,opticalControlLane=null;
const opticalStorageKey="eg40-optical-settings-v1";
const opticalFieldIds=["height-rule","reflect-model","reflect-axes","beam-choice","reflect-min","reflect-max","reflect-split",
  "object-on","object-x","object-z","object-height","object-transmission","object-reflectance","object-gloss","object-rotation","object-tilt",
  "sensor-positions","sensor-beams","through","reflective"];
let reflectiveEditor=null;
let testObject=null;
let placedTestObject=null;
let testObjectLaneId=null;
let reflectionLane=null, previousReflection=new Map();
function switchOpticalControls(lane){
  opticalDefaults??=Object.fromEntries(laneOpticalFields.map(id=>[id,byId(id).value]));
  if(opticalControlLane===lane.id)return;
  opticalControlLane=lane.id;
  for(const id of laneOpticalFields)byId(id).value=laneOptics[lane.id]?.controls[id]??opticalDefaults[id];
}
const laneOpticalValue=(lane,id)=>lane===selectedLane()?byId(id).value:
  laneOptics[lane.id]?.controls[id]??opticalDefaults?.[id]??byId(id).value;
const reflectiveMode=(lane=selectedLane())=>laneOpticalValue(lane,"reflect-model")??"legacy";
const isPhysicalReflection=(lane=selectedLane())=>reflectiveMode(lane)!=="legacy";
const opticalLaneRecord=lane=>laneOptics[lane.id]??={profiles:{},controls:{}};
const reflectiveProfileKey=lane=>isPhysicalReflection(lane)?laneWidthKind(lane):"legacy";
function reflectiveProfile(lane,key=reflectiveProfileKey(lane)){
  return laneOptics[lane.id]?.profiles[key]??(key==="legacy"?legacyReflection:reflectionByWidth[key]);
}
function reflectiveSettings(beam,lane=activeLane()){
  const {overrides,common}=reflectiveProfile(lane);
  const axisCount=laneOpticalValue(lane,"reflect-axes")==="model"?beam.experimental_axes??1:1;
  return {...common,...overrides[beam.id],mode:reflectiveMode(lane),axisCount,
    min:Number(laneOpticalValue(lane,"reflect-min")),max:Number(laneOpticalValue(lane,isPhysicalReflection(lane)?"reflect-split":"reflect-max"))};
}

function refreshOpticalMode(){
  const physical=isPhysicalReflection();
  for(const id of ["reflect-axes","object-gloss","object-rotation","object-tilt"]){
    byId(id+"-field").hidden=!physical;
  }
  byId("reflect-min-field").hidden=physical;
  byId("reflect-max-field").hidden=physical;
  byId("reflect-split-field").hidden=reflectiveMode()!=="triangulation";
  const multiple=reflectiveBeams.length===10?"EG-7000は全5点を複数光軸と仮定。":"EG40は中央のみ複数光軸と仮定。";
  const lane=selectedLane(),width=laneWidthKind(lane)==="wide"?"ワイド":"標準幅";
  const label=lane.id?laneNumber(lane)+"号機（"+width+"）":"";
  byId("reflect-model-note").textContent=physical
    ? label+"の設定。"+multiple
    : label+"の設定。薄い橙色は不感範囲。";
}

function refreshReflectiveSettings(){
  previousReflection.clear();
  for(const station of stationTraffic.values()){
    station.reflection.clear();
    station.lastSample=null;
  }
  for(const meshes of backgroundOptics.values())for(const mesh of meshes)gl.deleteBuffer(mesh.buffer);
  backgroundOptics.clear();
  updateSimulation();
}

function numeric(id){
  const el=byId(id);
  return clamp(el.valueAsNumber, Number(el.min), Number(el.max));
}
function populateReflective(){
  const profile=reflectiveProfile(selectedLane());
  const sensor=choice.value;
  const {overrides,common}=profile;
  const config={...common,...overrides[sensor]};
  for(const name of fieldNames){
    const field=byId(name);
    if(reflectiveEditor?.field===field)continue;
    field.value=config[name];
  }
}
function configureReflective(event){
  const field=event.target,name=field.id;
  const selected=selectedLane();
  const {lane,key,sensor}=reflectiveEditor?.field===field?reflectiveEditor:
    {lane:selected,key:reflectiveProfileKey(selected),sensor:choice.value};
  const value=numeric(name);
  if(!lane.id || !Number.isFinite(value))return;
  const profile=opticalLaneRecord(lane).profiles[key]??=readOpticalSettings(reflectiveProfile(lane,key));
  if(sensor==="all")profile.common[name]=value;
  else (profile.overrides[sensor]??={})[name]=value;
  saveOpticalSettings();
  if(event.type!=="input"){
    logEvent("設定","反射センサを調整",{lane:laneNumber(lane),sensor,field:name,value});
    populateReflective();
  }
  refreshReflectiveSettings();
}
function saveOpticalSettings(){
  const fields=Object.fromEntries(opticalFieldIds.map(id=>{
    const field=byId(id);
    return [id,field.type==="checkbox"?field.checked:opticalDefaults?.[id]??field.value];
  }).filter(([id,value])=>value!==""));
  try{localStorage.setItem(opticalStorageKey,JSON.stringify({fields,objectLane:testObjectLaneId,legacy:legacyReflection,...reflectionByWidth,lanes:laneOptics}));}catch{}
}
function restoreOpticalSettings(){
  try{
    const saved=JSON.parse(localStorage.getItem(opticalStorageKey));
    if(!saved)return;
    const profiles=["legacy","standard","wide"].map(mode=>readOpticalSettings(saved[mode]));
    [legacyReflection,reflectionByWidth.standard,reflectionByWidth.wide].forEach((profile,index)=>Object.assign(profile,profiles[index]));
    testObjectLaneId=typeof saved.objectLane==="string"?saved.objectLane:null;
    laneOptics=readLaneOptics(saved.lanes);
    opticalDefaults=null;
    opticalControlLane=null;
    for(const id of opticalFieldIds){
      if(!Object.hasOwn(saved.fields,id))continue;
      const value=validateSettingsField(id,saved.fields[id]);
      const field=byId(id);
      if(field.type==="checkbox")field.checked=value;
      else field.value=value;
    }
    if(layoutLanes.length)switchOpticalControls(selectedLane());
  }catch{}
}
function currentObject(time){
  if(passenger){
    const targets=[passenger,...followingPassengers].map(traveler=>passengerBounds(time,traveler));
    return targets.length===1?targets[0]:{targets,transmission:0,reflectance:65};
  }
  return testObjectLaneId===activeLane().id?readTestObject(activeLane()):null;
}
function readTestObject(lane){
  if(!byId("object-on").checked)return null;
  const x=numeric("object-x")/100,z=numeric("object-z")/100;
  const height=numeric("object-height")/100;
  const transmission=numeric("object-transmission");
  const reflectance=numeric("object-reflectance");
  if(!isPhysicalReflection(lane))return {min:[x-.028,0,z-.021],max:[x+.028,height,z+.021],transmission,reflectance};
  const angle=(numeric("object-rotation")||0)*Math.PI/180;
  const cos=Math.cos(angle),sin=Math.sin(angle);
  const tilt=(numeric("object-tilt")||0)*Math.PI/180;
  const rise=Math.cos(tilt),lean=Math.sin(tilt);
  const material={reflectance,gloss:(numeric("object-gloss")||0)/100,roughness:.16};
  const part={center:[x,height/2,z],axes:[[cos,0,-sin],[sin*lean,rise,cos*lean],[sin*rise,-lean,cos*rise]],
    min:[-.028,-height/2,-.021],max:[.028,height/2,.021],material};
  return {parts:[part],transmission,reflectance};
}
function throughStatus(beams,blocked){
  const summary="遮光判定 "+blocked.size+" / "+beams.length+" 本"+
    (blocked.size?"　"+[...blocked].join("、"):"");
  if(!model.extras.station_shinkansen)return summary;
  const flap=beams.filter(beam=>beam.row==="flap");
  return summary+" ／ 扉部 "+flap.filter(beam=>blocked.has(beam.id)).length+" / "+flap.length+" 本";
}
function sampleThroughBeams(beams,target,housing){
  const blocked=new Set();
  const rays=beams.map(beam=>{
    const reading=optics.through(beam,target,housing);
    if(reading.blocked)blocked.add(beam.id);
    return {beam,reading};
  });
  return {blocked,rays};
}
const emptyOpticalVertices=()=>Object.fromEntries(Object.keys(opticalMeshes).map(key=>[key,[]]));
function appendThroughRays(vertices,rays){
  for(const {beam,reading} of rays){
    appendTube(vertices[reading.blocked?"throughBlocked":"through"],beam.start,reading.end,.0019);
  }
}
function appendReflectiveRays(vertices,beam,reading){
  if(reading.channels){
    for(const channel of reading.channels)appendTube(vertices[channel.state==="detected"?"reflectionHit":"reflection"],
      channel.origin,channel.end,.0027);
    return;
  }
  appendTube(vertices.near,beam.start,reading.deadEnd,.0023);
  appendTube(vertices[reading.state==="detected"?"reflectionHit":"reflection"],reading.deadEnd,reading.end,.0027);
}
function updateSimulation(requestFrame=true,now=performance.now()){
  if(stationTraffic.size){
    if(requestFrame)schedule();
    return;
  }
  const objectLane=layoutLanes.find(lane=>lane.id===testObjectLaneId);
  const placed=passenger?null:readTestObject(objectLane??activeLane());
  if(!!placed!==!!placedTestObject)invalidateBackgroundOptics(objectLane);
  placedTestObject=placed;
  if(placed && !objectLane && activeLane().valid)testObjectLaneId=activeLane().id;
  testObject=passenger?currentObject(now):activeLane().id===testObjectLaneId?placed:null;
  const resetting=!!activeLane().reset;
  const showThrough=replay.recording||showSensorBeams("through");
  const showReflection=replay.recording||showSensorBeams("reflective");
  const vertices=emptyOpticalVertices();
  const {blocked,rays}=sampleThroughBeams(throughBeams,testObject,opticalCabinets);
  if(showThrough)appendThroughRays(vertices,rays);
  const shaded=[...blocked].filter(id=>!blockedThrough.has(id));
  const cleared=[...blockedThrough].filter(id=>!blocked.has(id));
  blockedThrough=blocked;
  if(shaded.length||cleared.length)logEvent("透過センサ","受光状態が変化",{shaded,cleared});
  const throughText=throughStatus(throughBeams,blocked);
  if(byId("through-result").textContent!==throughText)byId("through-result").textContent=throughText;

  if(reflectionLane!==activeLane()){
    reflectionLane=activeLane();
    previousReflection.clear();
  }
  let hit=0,dead=0;
  const results=new Map();
  for(const beam of activeReflection){
    const result=optics.reflective(beam,reflectiveSettings(beam),testObject,opticalCabinets,previousReflection.get(beam.id));
    results.set(beam.id,result);
    if(result.state==="detected")hit++;
    if(result.state==="dead")dead++;
    if(showReflection)appendReflectiveRays(vertices,beam,result);
  }
  previousReflection=results;
  if(!resetting && activeLane().valid){
    if(testObject)processSensorFrame(blocked,results,now);
    else if(passage.side || passage.sensorDetails)passage=newPassage();
  }
  if(isOperating()&&!resetting)updateFareOccupancy(fare,now,fareOccupied());
  refreshGateMonitor();
  const selected=results.get(choice.value);
  const labels={clear:"範囲内に対象なし",dead:"近すぎて不検知",detected:"検知",weak:"しきい値未満",far:"遠側の受光が優勢"};
  const channels=selected?.channels?.map(channel=>{
    const split=reflectiveMode()==="triangulation"
      ?"（近 "+channel.near.toFixed(1)+"／遠 "+channel.far.toFixed(1)+"）":"";
    return "光軸 "+(channel.channel+1)+" "+channel.received.toFixed(1)+"%"+split+" "+labels[channel.state];
  }).join("　／　");
  const reflectText=selected
    ? "反射光 " + selected.received.toFixed(1) + "%　" + labels[selected.state] +
      (selected.hit === null ? "" : "　距離 " + (selected.hit*100).toFixed(1) + "%")+(channels?"　"+channels:"")
    : "検知 " + hit + " / " + activeReflection.length + " 本　近すぎて不検知 " + dead + " 本";
  if(byId("reflect-result").textContent!==reflectText)byId("reflect-result").textContent=reflectText;
  for(const [key,mesh] of Object.entries(opticalMeshes)){
    if(vertices[key].length || mesh.count)updateMesh(mesh,vertices[key]);
  }
  if(placed){
    const box=[];
    const part=placed.parts?.[0];
    if(part){
      appendBox(box,part);
      for(let vertex=0;vertex<box.length;vertex+=6){
        const local=box.slice(vertex,vertex+3);
        const normal=box.slice(vertex+3,vertex+6);
        for(let axis=0;axis<3;axis++){
          box[vertex+axis]=part.center[axis]+part.axes.reduce((sum,vector,i)=>sum+vector[axis]*local[i],0);
          box[vertex+3+axis]=part.axes.reduce((sum,vector,i)=>sum+vector[axis]*normal[i],0);
        }
      }
    }else appendBox(box,placed);
    updateMesh(targetMesh,box);
  }
  if(requestFrame)schedule();
}

function updateTestObject(id){
  invalidateBackgroundOptics(layoutLanes.find(lane=>lane.id===testObjectLaneId));
  if(id==="object-on")testObjectLaneId=null;
  updateSimulation();
}

choice.addEventListener("change",()=>{populateReflective();updateSimulation();});
for(const name of fieldNames){
  const field=byId(name);
  field.addEventListener("focus",()=>{
    const lane=selectedLane();
    reflectiveEditor={field,lane,key:reflectiveProfileKey(lane),sensor:choice.value};
  });
  field.addEventListener("input",configureReflective);
  field.addEventListener("change",configureReflective);
  field.addEventListener("blur",()=>{
    reflectiveEditor=null;
    populateReflective();
  });
}
function storeLaneOpticalControls(){
  const lane=selectedLane();
  if(!lane.id)return;
  const record=opticalLaneRecord(lane);
  for(const id of laneOpticalFields)record.controls[id]=byId(id).value;
  saveOpticalSettings();
}
byId("reflect-model").addEventListener("change",()=>{
  storeLaneOpticalControls();
  refreshOpticalMode();
  populateReflective();
  refreshReflectiveSettings();
});
byId("reflect-axes").addEventListener("change",()=>{storeLaneOpticalControls();refreshReflectiveSettings();});
byId("height-rule").addEventListener("change",storeLaneOpticalControls);
for(const [id,fallback] of [["reflect-min",10],["reflect-max",40],["reflect-split",40],["object-height",72],["object-transmission",0],["object-reflectance",65],["object-gloss",0],["object-rotation",0],["object-tilt",0]]){
  byId(id).addEventListener("change",()=>{
    const field=byId(id);
    field.value=Number.isFinite(numeric(id))?numeric(id):fallback;
    if(id==="reflect-min" && numeric(id)>numeric("reflect-max"))byId("reflect-max").value=field.value;
    if(id==="reflect-max" && !isPhysicalReflection() && numeric(id)<numeric("reflect-min"))byId("reflect-min").value=field.value;
    if(id.startsWith("reflect-")){
      storeLaneOpticalControls();
      refreshReflectiveSettings();
    }
    else updateTestObject(id);
  });
}
for(const id of ["object-x","object-z","object-on"])byId(id).addEventListener("input",()=>updateTestObject(id));
for(const id of ["tx-led","rx-led","tx-ic","rx-ic"])byId(id).addEventListener("change",schedule);
window.addEventListener("change",event=>{
  if(opticalFieldIds.includes(event.target?.id))saveOpticalSettings();
});
populateReflective();
refreshOpticalMode();
