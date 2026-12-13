const detectionScale=x=>411+x*600;
let detectionLaneOptions="",detectionDrawing="";

function detectionSample(lane){
  if(!lane?.valid)return null;
  const station=stationTraffic.get(lane.id);
  if(station)return station.lastSample===null?null:{
    blocked:station.blocked,passage:station.passage,reflection:station.reflection,
  };
  return lane===selectedLane()?{
    blocked:blockedThrough,passage,reflection:reflectionLane===lane?previousReflection:null,
  }:null;
}

function detectionSensorRows(lane){
  const rows={
    window:{label:"上側・窓内",sensors:[]},
    flapUpper:{label:"扉部・上段",sensors:[]},
    body:{label:"下側・筐体",sensors:[]},
    flapLower:{label:"扉部・下段",sensors:[]},
  };
  const wide=new Set(model.extras.wide_housing?.sensors?.map(sensor=>sensor.id));
  for(const {id,row,tx} of lane.pairs??[]){
    const [x,y]=tx.point;
    const key=wide.has(id)?"flapLower":row==="window"?"window":row!=="flap"?"body":
      lowerTrackingBeams.has(id)?"flapLower":"flapUpper";
    rows[key].sensors.push({id,x:x-gateX(lane),y});
  }
  for(const row of Object.values(rows))row.sensors.sort((a,b)=>a.x-b.x);
  return rows;
}

function detectionTrackLabel(handle){return "ID: "+String(handle).padStart(2,"0");}
function detectionVerdict({decided,paid}){
  return decided?paid?"有償":"無償":"判定待ち";
}

function detectionLaneInfo(lane){
  const transfer=stationIsTransfer();
  return {
    id:lane.id,signature:lane.signature,valid:lane.valid,number:laneNumber(lane),
    transfer,ends:Object.fromEntries(laneSides.map(side=>[side,stationSideLabel(side,transfer)])),
    rows:Object.values(detectionSensorRows(lane)),
    heightRows:lane.valid?laneSides.map(side=>({
      label:"身長・"+side.toUpperCase(),
      sensors:reflectiveBeams.filter(beam=>beam.emitter.toLowerCase()===side).map(base=>{
        const beam=reflectForLane(lane,base);
        return {id:beam.id,x:beam.start[0]};
      }).sort((a,b)=>a.x-b.x),
    })):[],
    sides:laneSides.map(side=>cabinetNames[lane.faceData[side]?.cabinet.role]),
  };
}

function detectionReading(lane){
  const sample=detectionSample(lane);
  if(!sample)return null;
  const details=lane.reset?null:sample.passage.sensorDetails;
  const last=details?.passageEvent;
  const travelers=lane.reset?[]:activeSensorTravelers(sample.passage);
  return {
    blocked:[...sample.blocked].sort(),
    reflective:[...(sample.reflection??[])].map(([id,{state}])=>[id,state]),
    height:details?{tx:details.height.tx,rx:details.height.rx,rule:details.rule}:null,
    last:last?{beam:last.beam,type:last.type}:null,
    lastVerdict:details?.lastVerdict,
    travelers:travelers.map(({id,handle,session,contacts})=>{
      const position=positionObserved(session,sample.blocked) &&
        (!sample.passage.traffic || positionObserved(session,session.previous))?recognizedSensorPosition(session):null;
      const range=position?{front:position.front,rear:position.rear,frontX:position.frontX,rearX:position.rearX,
        groups:[...position.groups],corrected:position.corrected}:null;
      return {handle,trackId:id,position:range,
        direction:session.travelSide,heightLogic:{...session.heightLogic},decided:session.decided,
        paid:session.paid,contacts:contacts?[...contacts]:[]};
    }),
  };
}

function renderTrackingDetails(lane,sample){
  if(!byId("tracking-details").open)return;
  const setText=(id,value)=>{
    const field=byId(id);
    if(field.textContent!==value)field.textContent=value;
  };
  const height=sample?.height;
  const last=sample?.last;
  setText("passenger-height-status",height?
    "身長測定センサ　"+laneSides.map((side,index)=>lane.sides[index]+
      (height[side]?" 反応":" —")).join(" ／ ")+"　判定条件 "+height.rule.toUpperCase():"");
  setText("passage-sensors",last?
    "直近の遷移 "+(last.beam??"遮光群")+"　"+{enter:"進入",decision:"判定",leave:"受光復帰"}[last.type]:"");
  const positionName=index=>index==null?"—":"P"+(index+1);
  const rows=(sample?.travelers??[]).map(traveler=>{
    const {handle,position,direction,heightLogic,contacts}=traveler;
    const destination=direction?lane.ends[direction]+"へ":"未確定";
    const heightRule=["or","and"].map(rule=>rule.toUpperCase()+" "+(heightLogic[rule]?"成立":"未成立")).join("／");
    return detectionTrackLabel(handle)+"　"+(position?"認識":"候補")+"　"+destination+
      "　前端 "+positionName(position?.front)+"／後端 "+positionName(position?.rear)+
      "　身長 "+heightRule+"　"+detectionVerdict(traveler)+
      (contacts?.length?"　接触 "+contacts.map(detectionTrackLabel).join("、"):"")+
      (position?.corrected?"　信号消失後の補正":"")+
      "\n  検知群 "+(position?.groups.join(" ／ ")||"成立待ち");
  });
  setText("tracking-table",sample?rows.join("\n")||"追跡中の旅客はいません。":"追跡データなし");
}

function syncDetectionLaneOptions(recording=null){
  const select=byId("detection-lane");
  const options=recording?recording.lanes.map(({lane})=>[lane.id,lane.number]):
    layoutLanes.map(lane=>[lane.id,laneNumber(lane)]);
  const optionsKey=JSON.stringify([!!recording,options]);
  if(optionsKey!==detectionLaneOptions){
    const prior=select.value;
    select.replaceChildren();
    for(const [value,label] of [["",recording?"録画時の操作対象":"操作対象に合わせる"],
      ...options.map(([id,n])=>[id,n+"号機"])]){
      const option=document.createElement("option");
      option.value=value;option.textContent=label;select.append(option);
    }
    select.value=options.some(([id])=>id===prior)?prior:"";
    detectionLaneOptions=optionsKey;
  }
  return select;
}

function renderDetectionMonitor(){
  if(!byId("detection-monitor").open)return;
  const recording=replay.view?replay.sensorFrame:null;
  const select=syncDetectionLaneOptions(recording);
  const selected=recording?null:layoutLanes.find(item=>item.id===select.value)??selectedLane();
  const snapshot=recording?.lanes.find(({lane})=>lane.id===(select.value||recording.selected));
  const lane=snapshot?.lane??(selected?detectionLaneInfo(selected):null);
  const sample=snapshot?snapshot.sample:selected?detectionReading(selected):null;
  const reset=snapshot?snapshot.reset:!!selected?.reset;
  const showSignals=byId("detection-show-signals").checked;
  const showTracks=byId("detection-show-tracks").checked;
  const travelers=sample?.travelers??[];
  renderTrackingDetails(lane,reset?null:sample);
  const tracks=travelers.flatMap(traveler=>{
    const {handle,position,decided,paid}=traveler;
    if(!position)return [];
    const {frontX,rearX}=position;
    const state=decided?(paid?"paid":"free"):"pending";
    return [{handle,frontX,rearX,state,verdict:detectionVerdict(traveler)}];
  });
  const candidateCount=travelers.length-tracks.length;
  const blocked=sample?.blocked??[];
  const status=!lane?.id?"通路がありません。":!lane.valid?"通路不成立。検知していません。":
    reset?"リセット中。光軸を表示しています。人物追跡と通過判定は停止中です。":
    !sample?"計測待ち。通過テストでは操作対象の通路を計測します。":
    "認識 "+tracks.length+" 人"+(candidateCount?"　認識前の追跡候補 "+candidateCount+" 件":"")+"　人物認識条件は推定モデル";
  const reflective=sample?.reflective??[];
  const last=sample?.lastVerdict;
  const lastVerdict=showTracks && last && !travelers.some(traveler=>traveler.trackId===last.trackId)?
    "直近の判定　"+detectionTrackLabel(last.handle)+"　"+detectionVerdict(last):"";
  const key=JSON.stringify([!!recording,lane?.id,lane?.signature,lane?.transfer,status,
    showSignals,showTracks,sample!==null,blocked,tracks,reflective,lastVerdict]);
  if(key===detectionDrawing)return;
  detectionDrawing=key;
  byId("detection-status").textContent=(recording?"録画時　":"")+status;
  byId("detection-legend").style.visibility=showSignals?"visible":"hidden";
  const plot=byId("detection-plot"), signals=byId("detection-signals");
  signals.textContent="";
  byId("detection-last-verdict").textContent=lastVerdict;
  const heightSignals=byId("detection-height-signals");
  const active=reflective.filter(([,state])=>state==="detected").map(([id])=>id);
  heightSignals.textContent=showSignals && reflective.length?
    "身長測定センサ　反応 "+(active.join("、")||"なし"):"";
  heightSignals.title=heightSignals.textContent;
  if(!lane?.valid || (!showSignals && !showTracks)){
    signals.title="";
    plot.innerHTML="";
    return;
  }

  const rowStart=54, frameTop=rowStart-10;
  const labelBands=[[],[]];
  const shapes=showTracks?tracks.map(({handle,frontX,rearX,state,verdict})=>{
    const color="hsl("+((handle*137.508+170)%360).toFixed(2)+" 63% 33%)";
    const name=detectionTrackLabel(handle);
    const left=detectionScale(Math.min(frontX,rearX))-8;
    const right=detectionScale(Math.max(frontX,rearX))+8;
    return {color,name,state,verdict,left,width:right-left,middle:(left+right)/2,hatchId:"detection-hatch-"+handle};
  }).sort((a,b)=>a.middle-b.middle):[];
  for(const shape of shapes){
    const band=labelBands.find(items=>!items.length || shape.middle-items.at(-1).middle>=90) ??
      (labelBands[0].length<=labelBands[1].length?labelBands[0]:labelBands[1]);
    band.push(shape);
  }
  for(const [level,band] of labelBands.entries()){
    const first=116,last=706,gap=Math.min(90,(last-first)/Math.max(1,band.length-1));
    let next=first;
    for(const [index,shape] of band.entries()){
      shape.labelX=clamp(shape.middle,next,last-(band.length-index-1)*gap);
      shape.labelY=36-level*16;
      next=shape.labelX+gap;
    }
  }
  const heightRows=lane.heightRows.map((row,index)=>({...row,y:rowStart+index*19}));
  const throughRows=lane.rows.map((row,index)=>({...row,y:rowStart+(heightRows.length+index)*19}));
  const [,flapUpper,,flapLower]=throughRows;
  const rows=[...heightRows,...throughRows];
  const frameBottom=rows.at(-1).y+10;

  const shaded=new Set(blocked);
  const heightStates=new Map(reflective);
  const dots=({sensors,label,y})=>showSignals?sensors.map(({id,x})=>{
    const dark=shaded.has(id);
    const state=!sample?"計測なし":dark?"遮光":"受光";
    return `<circle class="detection-sensor" cx="${detectionScale(x)}" cy="${y}" r="4.3"
      fill="${dark?"#17262c":"#fff"}" stroke="${sample?"#17262c":"#82949b"}"
      ${sample?"":'stroke-dasharray="2 2"'}><title>${label} ${id} ${state}</title></circle>`;
  }).join(""):"";
  const heightMarks=({sensors,label,y})=>sensors.map(({id,x})=>{
    const state=heightStates.get(id);
    const active=state==="detected", cx=detectionScale(x);
    const description={detected:"検知",clear:"未検知",weak:"反射しきい値未満",far:"距離範囲外",dead:"不感域"}[state]??"計測なし";
    return `<path class="detection-sensor detection-height-sensor" d="M${cx} ${y-5}l5 5 -5 5 -5 -5Z"
      fill="${active?"#b75a04":"#fff"}" stroke="${state?"#a35b18":"#82949b"}"
      ${state?"":'stroke-dasharray="2 2"'}><title>${label} ${id} ${description}</title></path>`;
  }).join("");
  if(showSignals && sample){
    signals.textContent="遮光中　"+throughRows.map(({label,sensors})=>
      label+" "+(sensors.filter(sensor=>shaded.has(sensor.id)).map(sensor=>sensor.id).join("、")||"なし")).join("　／　");
  }
  signals.title=signals.textContent;
  const hatches=shapes.filter(({state})=>state==="free").map(({color,hatchId})=>`
    <pattern id="${hatchId}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="1.2" height="8" fill="${color}" fill-opacity=".42"></rect>
    </pattern>`).join("");
  const ranges=shapes.map(({color,name,state,verdict,left,width,middle,labelX,labelY,hatchId})=>`
    <g class="detection-track">
      <rect class="detection-range" x="${left}" y="${frameTop}" width="${width}" height="${frameBottom-frameTop}"
        rx="3" fill="${state==="paid"?color:state==="free"?"url(#"+hatchId+")":"none"}"
        ${state==="paid"?'fill-opacity=".13"':""} stroke="${color}" stroke-width="1.6"
        ${state==="pending"?'stroke-dasharray="5 3"':""}></rect>
      <path d="M${labelX} ${labelY+4}L${middle} ${frameTop}" stroke="${color}"></path>
      <text class="detection-track-label" x="${labelX}" y="${labelY}" text-anchor="middle" fill="${color}">${name}　${verdict}</text>
    </g>`).join("");
  const doorAreas=[flapUpper,flapLower].flatMap(({sensors,y})=>[-1,1].map(side=>{
    const xs=sensors.filter(sensor=>Math.sign(sensor.x)===side).map(sensor=>detectionScale(sensor.x));
    if(!xs.length)return "";
    const left=Math.min(...xs)-10,right=Math.max(...xs)+10;
    return `<rect x="${left}" y="${y-8}" width="${right-left}" height="16" rx="4"
      fill="#edf4f7" stroke="#d1dfe5"></rect>`;
  })).join("");
  const lines=rows.map(({y})=>`M106 ${y}H716`).join(" ");
  const axisY=frameBottom+14;
  const plotLabel=shapes.length?"旅客の認識範囲 "+shapes.map(({name,verdict})=>name+" "+verdict).join("、"):"センサと旅客の認識範囲";
  plot.innerHTML=`<svg viewBox="0 0 744 ${axisY+13}" role="img" aria-label="${plotLabel}">
    <defs>${hatches}</defs>
    ${doorAreas}
    <path d="${lines}" stroke="#d2dfe4" stroke-dasharray="2 4"></path>
    ${ranges}
    <g fill="#334a54">
      ${rows.map(({label,y})=>`<text x="16" y="${y+4}">${label}</text>`).join("")}
      <text x="106" y="${axisY}">${lane.ends.rx}</text>
      <text x="411" y="${axisY}" text-anchor="middle">通路長方向</text>
      <text x="716" y="${axisY}" text-anchor="end">${lane.ends.tx}</text>
    </g>
    ${showSignals?heightRows.map(heightMarks).join(""):""}
    ${throughRows.map(dots).join("")}
  </svg>`;
}

function setupDetectionMonitor(){
  byId("detection-monitor").addEventListener("toggle",renderDetectionMonitor);
  byId("tracking-details").addEventListener("toggle",renderDetectionMonitor);
  for(const id of ["detection-lane","detection-show-signals","detection-show-tracks"]){
    byId(id).addEventListener("change",renderDetectionMonitor);
  }
}
