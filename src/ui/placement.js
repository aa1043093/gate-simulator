function stationCenter(cabinets=physicalCabinets){
  return cabinets.length?(cabinets[0].offset+cabinets.at(-1).offset)/2:0;
}
function frameStation(fit=true){
  const [left,right]=layoutBounds();
  const margin=stationWorldMargin();
  const extent=Object.entries(stationFixtures).map(([kind,item])=>({x:item.x,z:item.z,
    radius:(isStationFence(stationFixtureKind(kind))?item.length/2:
      stationFixtureKind(kind)==="counter"?item.style==="glass"?Math.hypot(glassRoomLength(item.glassLength)/2,Math.max(-glassBooth.back,glassBoothSize(item).front)):Math.hypot(item.style==="office"?2:.74,stationCounterStyles[item.style]):
      stationFixtureKind(kind)==="settlement"?Math.hypot(settlementHalfDepth(),settlementHalfWidth()):
      isStationPortal(stationFixtureKind(kind))?Math.hypot(...stationPortalSizes[stationFixtureKind(kind)]):.35)*stationMeters}));
  const low=Math.min(left-margin,...extent.map(item=>item.z-item.radius));
  const high=Math.max(right+margin,...extent.map(item=>item.z+item.radius));
  const apron=stationWorldDepth();
  const near=Math.max(apron,...physicalCabinets.map(cabinet=>gateLocalPoint(cabinet,0,0).x+.97),...extent.map(item=>item.x+item.radius));
  const far=Math.min(-apron,...physicalCabinets.map(cabinet=>gateLocalPoint(cabinet,0,0).x-.97),...extent.map(item=>item.x-item.radius));
  const boardHeight=(stationFixtures.board?.height??0)*stationMeters;
  const distance=Math.max((near-far)*1.12,(high-low)*1.38,boardHeight*2.2);
  stationFraming={x:(near+far)/2,left:low,right:high,distance};
  if(fit){
    Object.assign(fixedView,{center:focusedCabinetId?null:[stationFraming.x,.20,(low+high)/2],
      distance,elevation:.79,eyeBlend:0});
    schedule();
  }
}
let stationFraming=null;

function updateStationEquipment(refreshView=true){
  stationNavigationCache.clear();
  syncStationStaff();
  const counters=stationCounters(stationFixtures);
  const counts=[["駅員カウンタ",counters.length,"台"],
    ["窓口駅員",counters.reduce((count,[,counter])=>count+stationClerkCount(counter),0),"人"],
    ...["guard","attendant"].map(kind=>[stationFacilities[kind],
      [...stationStaff.values()].filter(staff=>staff.stationRole===kind).length,"人"]),
    ...["fence","fenceDoor","settlement",...Object.keys(stationPortalSizes)].map(kind=>[stationFacilities[kind],
      Object.keys(stationFixtures).filter(id=>stationFixtureKind(id)===kind).length,"基"])];
  byId("station-equipment-summary").textContent=["監視盤 "+(stationFixtures.board?"設置済み":"未設置"),
    ...counts.filter(([,count])=>count).map(([label,count,unit])=>label+" "+count+" "+unit)].join(" ／ ");
  if(!refreshView)return;
  resizeLayoutFloor();
  // Keep the traveler camera intact while someone is being controlled.
  if(!passenger)frameStation();
  updateMonitorClock();
  syncMonitorAlarm();
  schedule();
}

const stationPlanSize={width:640,height:440,top:35,bottom:405};
const stationFixturePositionFields=["station-fixture-side","station-fixture-distance","station-fixture-across","station-fixture-angle"];
let stationFixtureDraft={},stationPlanView=null,stationPlanDrag=null;
let stationFixtureOpener=null,stationCabinetDraft=[],stationSelectedCabinet=null;
let stationDraftFrame=defaultLayoutFrame;
let stationFixtureSelection="board",stationPlanPan=false,stationPendingPlacement=null;
let stationPlanSelection=null,stationPlanSelectMode=false;
const stationPlacementHistory=[];
let pavingPaths=[],pavingTool=null,pavingStart=null;
const draftInterior=()=>byId("layout-environment").value==="interior";
function readDecorDraft(){
  const field=byId("layout-ceiling");
  if(field.validity?.badInput)return null;
  const height=field.value?Number(field.value):null;
  if(height!==null && !(height>=3.5 && height<=18))return null;
  return {surface:byId("layout-surface").value,surfaceInside:byId("layout-surface-inside").value,
    ceiling:height,paving:byId("layout-paving").value,paths:pavingPaths};
}
function decorChanged(){
  const draft=readDecorDraft();
  return byId("layout-environment").value!==byId("station-environment").value ||
    draft && (draft.surface!==stationDecor.surface || draft.surfaceInside!==stationDecor.surfaceInside || draft.ceiling!==stationDecor.ceiling ||
    draft.paving!==stationDecor.paving || draft.paths!==stationDecor.paths);
}
function selectPavingTool(tool){
  pavingStart=null;
  pavingTool=tool;
  const map=byId("station-plan");
  if(tool){
    cancelStationPlacement();
    setStationPlanSelectMode(false);
    setStationPlanPan(false);
    map.setAttribute("data-paving",tool);
  }else map.removeAttribute("data-paving");
  for(const name of ["line","dot","erase"])byId("paving-"+name).setAttribute("aria-pressed",String(name===tool));
}
function visiblePaving(lanes){
  return stationPavingPaths(readDecorDraft()??stationDecor,draftInterior(),lanes,stationDraftFrame,stationFixtureDraft);
}
function editablePaving(){
  if(byId("layout-paving").value==="custom")return pavingPaths;
  const world=(x,z)=>{const pt=layoutFramePoint(stationDraftFrame,x,z);return [pt.x,pt.z];};
  return visiblePaving(deriveLayout(stationProposedLayout()).lanes).map(([x,z,a,b])=>[...world(x,z),...world(a,b)]);
}
function replacePaving(paths){
  if(paths.length>512){byId("paving-help").textContent="上限は512か所です。";return;}
  rememberStationPlacement();
  pavingPaths=paths;
  byId("layout-paving").value="custom";
  pavingStart=null;
  renderStationPlan();
}
function snapPaving(point){
  const {centerX,centerZ,scale}=stationPlanView;
  const {width,height}=stationPlanSize;
  return [snapStationCoordinate(centerX+(point.y-height/2)/scale),snapStationCoordinate(centerZ-(point.x-width/2)/scale)];
}
function placePaving(point){
  const [x,z]=snapPaving(point);
  const paths=editablePaving();
  if(pavingTool==="erase"){
    let nearest=-1,limit=Math.max(.15*stationMeters,10/stationPlanView.scale);
    paths.forEach(([a,b,c,d],i)=>{
      const dx=c-a,dz=d-b;
      const t=clamp(((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz||1),0,1);
      const dist=Math.hypot(a+t*dx-x,b+t*dz-z);
      if(dist<=limit){nearest=i;limit=dist;}
    });
    if(nearest>=0)replacePaving(paths.filter((_,i)=>i!==nearest));
  }else if(pavingTool==="dot")replacePaving([...paths,[x,z,x,z]]);
  else if(!pavingStart){pavingStart=[x,z];renderStationPlan();}
  else if(Math.hypot(x-pavingStart[0],z-pavingStart[1])>.04*stationMeters)replacePaving([...paths,[...pavingStart,x,z]]);
}
function pavingPlanSVG(lanes,meter){
  const paths=visiblePaving(lanes);
  const w=Math.max(3,.30*meter);
  const markup=paths.map(([x,z,a,b])=>{
    const [u,v]=stationPlanPoint(x,z),[r,s]=stationPlanPoint(a,b);
    return x===a && z===b?`<rect x="${u-w/2}" y="${v-w/2}" width="${w}" height="${w}" fill="#ec9d0b" stroke="#996700"/>`:
      `<path d="M${u},${v}L${r},${s}" stroke="#f1c13d" stroke-width="${w}"/><path d="M${u},${v}L${r},${s}" stroke="#ae770d" stroke-width=".8"/>`;
  }).join("");
  byId("layout-ceiling").disabled=!draftInterior() && !!readDecorDraft();
  const help={line:pavingStart?"終点を指定してください。Esc で中止。":"始点と終点をタップ、またはドラッグで作図。",
    dot:"警告ブロックを置く位置をタップ。",erase:"削除する線または点をタップ。"};
  byId("paving-help").textContent=help[pavingTool]??"図上で編集すると手動配置になります。";
  return markup;
}
function setupPavingTools(){
  for(const id of ["layout-environment","layout-ceiling","layout-surface","layout-surface-inside","layout-paving"])
    byId(id).addEventListener("input",()=>{
      if(id==="layout-paving")selectPavingTool(null);
      renderStationPlan();
    });
  for(const tool of ["line","dot","erase"])byId("paving-"+tool).addEventListener("click",()=>{
    selectPavingTool(pavingTool===tool?null:tool);
    renderStationPlan();
  });
  byId("paving-clear").addEventListener("click",()=>replacePaving([]));
}
const selectedStationFixture=()=>stationFixtureSelection;
const stationFixtureIds=kind=>Object.keys(stationFixtureDraft).filter(id=>stationFixtureKind(id)===kind);
const stationRoleNames={...stationFacilities,counter:"駅員窓口"};
const stationRoleMarks={board:"監",counter:"窓",guard:"立",attendant:"出",fence:"柵",fenceDoor:"扉",settlement:"精",
  entrance:"口",stairs:"階",escalator:"エスカ",elevator:"EV"};
const stationPlanLaneColors=[
  {fill:"#b7e0d6",ink:"#17665a"},
  {fill:"#c5dcf1",ink:"#2d5c88"},
  {fill:"#f5dfab",ink:"#855c1f"},
  {fill:"#e4d9f3",ink:"#6d4f92"},
];
const stationPlanLaneColor=(lane,lanes)=>lane.valid?
  stationPlanLaneColors[(laneNumber(lane,lanes)-1)%stationPlanLaneColors.length]:{fill:"#f3ccd1",ink:"#933e50"};
const stationFixtureChanged=()=>Object.keys({...stationFixtures,...stationFixtureDraft}).some(id=>
  JSON.stringify(stationFixtureDraft[id])!==JSON.stringify(stationFixtures[id]));
const stationWorldChanged=size=>size && stationWorldFields.some(id=>size[id]!==stationWorldSize[id]);
const stationCabinetsChanged=()=>!layoutFrameMatches(stationDraftFrame,layoutFrame(layoutProject)) || stationCabinetDraft.some(cabinet=>{
  const prior=layoutProject.cabinets.find(item=>item.id===cabinet.id);
  return !prior || Math.abs(cabinet.offset-prior.offset)>geometryTolerance ||
    Math.abs(gateX(cabinet)-gateX(prior))>geometryTolerance || cabinetYaw(cabinet)!==cabinetYaw(prior);
});
const stationProposedLayout=()=>({cabinets:stationCabinetDraft,settings:layoutProject.settings,
  ...(!layoutFrameMatches(stationDraftFrame,defaultLayoutFrame)?{frame:stationDraftFrame}:{})});
const stationPlacementBusy=()=>!!(stationTraffic.size || passenger || fare.read || layoutLanes.some(lane=>lane.fare?.read));
const stationSnapKey="station-placement-snap-v1";
const stationSnapStep=()=>Number(byId("station-snap").value)*stationMeters;
function snapStationCoordinate(value){
  const step=stationSnapStep();
  return step?Math.round(value/step)*step:value;
}
function chooseStationFixture(id){
  if(pavingTool)selectPavingTool(null);
  cancelStationPlacement();
  stationSelectedCabinet=null;
  stationPlanSelection=null;
  stationFixtureSelection=id;
  byId("station-facility-status").textContent="";
  readStationFixture();
}
function chooseStationFixtureKind(kind){
  const current=selectedStationFixture();
  chooseStationFixture(stationFixtureKind(current)===kind && stationFixtureDraft[current]?
    current:stationFixtureIds(kind)[0]??kind);
  const item=stationFixtureDraft[selectedStationFixture()];
  if(item)showStationPlanPoint(item.x,item.z);
}
function cycleStationFixture(direction){
  const ids=stationFixtureIds(stationFixtureKind(selectedStationFixture()));
  if(ids.length>1){
    const index=ids.indexOf(selectedStationFixture());
    const id=ids[(index+direction+ids.length)%ids.length];
    chooseStationFixture(id);
    const {x,z}=stationFixtureDraft[id];
    showStationPlanPoint(x,z);
  }
}
function rememberStationPlacement(){
  stationPlacementHistory.push({world:readStationWorldDraft(),paths:pavingPaths,paving:byId("layout-paving").value,fixtures:{...stationFixtureDraft},cabinets:stationCabinetDraft,frame:stationDraftFrame,
    selection:stationSelectedCabinet??selectedStationFixture(),group:stationPlanSelection});
  if(stationPlacementHistory.length>30)stationPlacementHistory.shift();
}
function undoStationPlacement(){
  const previous=stationPlacementHistory.pop();
  if(!previous)return;
  pavingStart=null;
  if(previous.world)for(const id of stationWorldFields)byId(id).value=previous.world[id];
  pavingPaths=previous.paths;
  byId("layout-paving").value=previous.paving;
  stationFixtureDraft=previous.fixtures;
  stationCabinetDraft=previous.cabinets;
  stationDraftFrame=previous.frame;
  if(previous.group){
    stationPlanSelection=previous.group;
    stationSelectedCabinet=null;
    renderStationPlan();
  }else if(stationCabinetDraft.some(cabinet=>cabinet.id===previous.selection)){
    stationPlanSelection=null;
    stationSelectedCabinet=previous.selection;
    renderStationPlan();
  }else{
    const kind=stationFixtureKind(previous.selection);
    chooseStationFixture(stationFixtureDraft[previous.selection]?previous.selection:stationFixtureIds(kind)[0]??kind);
  }
  byId("station-facility-status").textContent="直前の変更を元に戻しました。";
}
function writeStationFixtureDraft(id,item){
  const prior=stationFixtureDraft[id];
  if(JSON.stringify(prior)===JSON.stringify(item))return true;
  if(item && (!prior || ["x","z","yaw","level","length","style","glassWidth","glassLength"].some(key=>prior[key]!==item[key])) &&
    !stationPortalPlacementFits(id,item,stationFixtureDraft)){
    byId("station-facility-status").textContent="改札機や他の設備に重なっています。";
    return false;
  }
  rememberStationMovement();
  if(item)stationFixtureDraft[id]=item;
  else delete stationFixtureDraft[id];
  return true;
}
function rememberStationMovement(){
  if(stationPlanDrag?.recorded)return;
  rememberStationPlacement();
  if(stationPlanDrag)stationPlanDrag.recorded=true;
}

function stationFixtureInFrame(item,oldFrame,newFrame){
  const world=layoutFramePoint(oldFrame,item.x,item.z);
  const point=layoutFramePoint(newFrame,world.x,world.z,true);
  const yaw=normalizeStationYaw(item.yaw+oldFrame.yaw-newFrame.yaw);
  return {...item,...point,side:point.x<0?"rx":"tx",yaw:item.style==="glass"?glassDeskYaw(yaw):yaw};
}

function reframeStationFixtures(oldFrame,newFrame){
  for(const [id,item] of Object.entries(stationFixtures))
    stationFixtures[id]=stationFixtureInFrame(item,oldFrame,newFrame);
  try{localStorage.setItem(stationStorageKey,JSON.stringify(stationFixtures));}catch{}
}

function stationRowPivot(range=[0,stationCabinetDraft.length-1]){
  const first=stationCabinetDraft[range[0]],last=stationCabinetDraft[range[1]];
  return {x:(gateX(first)+gateX(last))/2,z:((first?.offset??0)+(last?.offset??0))/2};
}
function turnStationSet(yaw,range=stationCabinetGroup(stationSelectedCabinet)){
  if(range[0]<0)return;
  const relative=normalizeStationYaw(yaw-stationDraftFrame.yaw);
  if(cabinetYaw(stationCabinetDraft[range[0]])===relative)return;
  const next=stationCabinetDraft.map((item,index)=>{
    if(index<range[0] || index>range[1])return item;
    const {yaw,...cabinet}=item;
    return relative?{...cabinet,yaw:relative}:cabinet;
  });
  if(!stationCabinetsClearPortals(next,stationFixtureDraft,new Set(next.slice(range[0],range[1]+1).map(item=>item.id))))return;
  rememberStationMovement();
  stationCabinetDraft=next;
  renderStationPlan();
}

function turnStationRow(yaw,original=stationDraftFrame,fixtures=stationFixtureDraft,pivot=stationRowPivot()){
  yaw=normalizeStationYaw(yaw);
  if(yaw===stationDraftFrame.yaw)return;
  const world=layoutFramePoint(original,pivot.x,pivot.z);
  const rotated=layoutFramePoint({yaw,x:0,z:0},pivot.x,pivot.z);
  const frame=yaw===original.yaw?original:{yaw,x:world.x-rotated.x,z:world.z-rotated.z};
  rememberStationMovement();
  stationDraftFrame=frame;
  stationFixtureDraft=frame===original?{...fixtures}:Object.fromEntries(Object.entries(fixtures).map(([id,item])=>
    [id,stationFixtureInFrame(item,original,frame)]));
  if(!stationSelectedCabinet)writeStationFixturePosition(stationFixtureDraft[selectedStationFixture()]??defaultStationFixture(stationFixtureKind(selectedStationFixture())));
  renderStationPlan();
}

function nextStationFixtureId(kind){
  let index=1,id=kind;
  while(stationFixtureDraft[id] && index<999)id=kind+"-"+(++index);
  return stationFixtureDraft[id]?null:id;
}
function cancelStationPlacement(){
  if(!stationPendingPlacement)return;
  stationPendingPlacement=null;
  byId("station-plan").removeAttribute("data-placing");
  byId("station-facility-status").textContent="";
}
function beginStationPlacement(){
  if(pavingTool)selectPavingTool(null);
  if(stationPendingPlacement){cancelStationPlacement();return;}
  const kind=stationFixtureKind(selectedStationFixture()),item=stationFixtureForm();
  const id=kind==="board"?"board":nextStationFixtureId(kind);
  if(!item || !id){
    byId("station-facility-status").textContent="設定値を確認してください。";
    return;
  }
  setStationPlanPan(false);
  setStationPlanSelectMode(false);
  stationPendingPlacement={id,item};
  byId("station-plan").setAttribute("data-placing","");
  byId("station-facility-status").textContent=stationRoleNames[kind]+"を置く場所を平面図でクリックしてください。Escで取消。";
}
function addStationFixture(point){
  const {id,item}=stationPendingPlacement;
  const {width,height,top,bottom}=stationPlanSize;
  if(point.x<0 || point.x>width || point.y<top || point.y>bottom)return;
  const {scale,centerX,centerZ}=stationPlanView;
  const local=layoutFramePoint(stationDraftFrame,centerX+(point.y-height/2)/scale,centerZ-(point.x-width/2)/scale,true);
  const x=snapStationCoordinate(local.x),z=snapStationCoordinate(local.z);
  const side=x<0?"rx":x>0?"tx":item.side;
  const yaw=isStationPortal(stationFixtureKind(id)) && side!==item.side?normalizeStationYaw(item.yaw+180):item.yaw;
  const next=snapStationPortal(id,{...item,x,z,side,yaw},stationFixtureDraft);
  if(Math.abs(x)>stationFixtureLimit*stationMeters ||
    isStationFence(stationFixtureKind(id)) && !stationFenceFits(next)){
    byId("station-facility-status").textContent="その場所には置けません。平面図で別の位置を選んでください。";
    return;
  }
  if(writeStationFixtureDraft(id,next))chooseStationFixture(id);
}
function duplicateStationFence(){
  const id=selectedStationFixture(),kind=stationFixtureKind(id),fixture=stationFixtureDraft[id];
  if(!fixture || !isStationFence(kind))return;
  const next=nextStationFixtureId(kind);
  if(!next)return;
  const center=stationCenter(stationCabinetDraft),limit=stationFixtureLimit*stationMeters;
  const gap=kind==="fenceDoor"?fixture.length+.62:1;
  for(const distance of [gap,-gap,gap+.45,-gap-.45,gap+.90,-gap-.90]){
    const [rawX,,rawZ]=stationFixturePoint(fixture,[distance*stationMeters,0,0]);
    const x=snapStationCoordinate(rawX),z=snapStationCoordinate(rawZ);
    if(Math.abs(x)>limit || Math.abs(z-center)>limit ||
      Object.values(stationFixtureDraft).some(other=>Math.hypot(x-other.x,z-other.z)<.64*stationMeters))continue;
    const copy={...fixture,x,z,side:x<0?"rx":"tx"};
    if(!stationFenceFits(copy))continue;
    writeStationFixtureDraft(next,copy);
    chooseStationFixture(next);
    showStationPlanPoint(x,z);
    return;
  }
  byId("station-facility-status").textContent="平行に置ける位置がありません。";
}

function stationCabinetGroup(id){
  const index=stationCabinetDraft.findIndex(cabinet=>cabinet.id===id);
  let first=index,last=index;
  if(index<0)return [-1,-1];
  // A cabinet shared by two passages belongs to both, forming a single rigid set.
  // Only interfaces without any automatic passage separate movable sets.
  while(first>0 && !cabinetSetBoundary(stationCabinetDraft[first-1],stationCabinetDraft[first]))first--;
  while(last+1<stationCabinetDraft.length && !cabinetSetBoundary(stationCabinetDraft[last],stationCabinetDraft[last+1]))last++;
  return [first,last];
}
function moveStationCabinetOnPlan(id,z,x){
  const cabinet=stationCabinetDraft.find(item=>item.id===id);
  if(!cabinet)return;
  const [first,last]=byId("station-move-row").checked?[0,stationCabinetDraft.length-1]:stationCabinetGroup(id);
  const groupStart=stationCabinetDraft[first].offset,groupEnd=stationCabinetDraft[last].offset;
  const lower=stationCabinetDraft[first-1],upper=stationCabinetDraft[last+1];
  const low=Math.max(-120-groupStart,lower?lower.offset+cabinetWidth-groupStart:-Infinity);
  const high=Math.min(120-groupEnd,upper?upper.offset-cabinetWidth-groupEnd:Infinity);
  const shift=clamp(snapStationCoordinate(groupStart+z-cabinet.offset)-groupStart,Math.min(low,0),Math.max(high,0));
  const depthValues=stationCabinetDraft.slice(first,last+1).map(gateX);
  const depth=x===undefined?0:clamp(snapStationCoordinate(gateX(stationCabinetDraft[first])+x-gateX(cabinet))-
    gateX(stationCabinetDraft[first]),-1.8-Math.min(...depthValues),1.8-Math.max(...depthValues));
  if(Math.abs(shift)<=geometryTolerance && Math.abs(depth)<=geometryTolerance){
    if(!stationPlanDrag)renderStationPlan();
    return;
  }
  const next=stationCabinetDraft.map((item,index)=>
    index>=first && index<=last?{...item,offset:item.offset+shift,...(depth || item.x!==undefined?{x:gateX(item)+depth}:{})}:item);
  if(!stationCabinetsClearPortals(next,stationFixtureDraft,new Set(next.slice(first,last+1).map(item=>item.id))))return;
  rememberStationMovement();
  stationCabinetDraft=next;
  renderStationPlan();
}

function defaultStationFixture(kind){
  const direction=kind==="counter"?1:-1;
  const center=stationCenter(stationCabinetDraft);
  const edge=stationCabinetDraft.length?Math.abs((direction<0?stationCabinetDraft[0]:stationCabinetDraft.at(-1)).offset-center):0;
  const position={x:1.9*stationMeters,z:center+direction*(edge+.58),side:"tx",yaw:0};
  if(kind==="board")return {...position,height:stationCounterHeight,...(observedEg7000Monitor?{pitch:42}:{})};
  if(kind==="counter")return {...position,style:"standard",clerk:true,staffed:false,gate:"swing"};
  if(kind==="settlement")return {...position,x:-2.3*stationMeters,z:center+edge+.70,side:"rx",yaw:0};
  if(isStationPortal(kind))return {...position,x:.50+2.8*stationMeters,z:center,yaw:180,
    ...(stationElevationKind(kind)?{level:"above"}:{}),...(kind==="escalator"?{travel:"up"}:{})};
  if(isStationFence(kind)){
    const cabinet=stationCabinetDraft[0],length=kind==="fenceDoor"?1.2:1.6;
    return {...position,x:gateX(cabinet),z:(cabinet?.offset??center)-cabinetWidth/2-(length/2+.13)*stationMeters,length};
  }
  return {...position,x:kind==="guard"?1.55*stationMeters:Math.max(.76,1.35*stationMeters),
    z:kind==="guard"?position.z:center-.65*stationMeters,yaw:180,gaze:"scan",strictness:"normal",patrol:false};
}

function writeStationFixturePosition(item){
  byId("station-fixture-side").value=item.side;
  byId("station-fixture-distance").value=(Math.abs(item.x)/stationMeters).toFixed(2);
  byId("station-fixture-across").value=((stationCenter(stationCabinetDraft)-item.z)/stationMeters).toFixed(2);
  byId("station-fixture-angle").value=String(item.yaw);
}

function readStationFixture(){
  const id=selectedStationFixture(),kind=stationFixtureKind(id),board=kind==="board",counter=kind==="counter";
  const item=stationFixtureDraft[id]??defaultStationFixture(kind);
  writeStationFixturePosition(item);
  byId("station-board-options").hidden=!board;
  byId("station-board-pitch-field").hidden=!observedEg7000Monitor;
  byId("station-counter-options").hidden=!counter;
  byId("station-staff-options").hidden=!isStationStaff(kind);
  byId("station-fence-options").hidden=!isStationFence(kind);
  byId("station-portal-options").hidden=!isStationPortal(kind);
  byId("station-portal-level-field").hidden=!stationElevationKind(kind);
  byId("station-escalator-direction-field").hidden=kind!=="escalator";
  byId("station-escalator-standing-field").hidden=kind!=="escalator";
  if(stationElevationKind(kind))byId("station-portal-level").value=stationPortalLevel(item.level);
  if(kind==="escalator"){
    byId("station-escalator-direction").value=stationEscalatorDirection(item.travel);
    byId("station-escalator-standing").value=stationEscalatorStanding(item.standing);
  }
  byId("station-door-angle-field").hidden=kind!=="fenceDoor";
  byId("station-door-opening-field").hidden=kind!=="fenceDoor";
  byId("station-staff-patrol-field").hidden=kind!=="attendant";
  if(board){
    byId("station-board-height").value=String(item.height);
    byId("station-board-pitch").value=String(stationBoardPitch(item.pitch));
  }
  else if(counter){
    byId("station-counter-style").value=item.style;
    byId("station-glass-width").value=String(glassAisleWidth(item.glassWidth));
    byId("station-glass-length").value=String(glassRoomLength(item.glassLength));
    for(const side of stationOfficeSides)byId("office-"+side).checked=stationOfficeEntries(item).includes(side);
    byId("office-doors").checked=!!item.doors;
    byId("station-counter-clerk").checked=item.clerk;
    byId("station-counter-clerks").value=String(stationClerkCount(item)||1);
    byId("station-counter-staffed").checked=item.staffed;
    byId("station-counter-gate").value=item.gate??"swing";
    const offset=byId("station-console-offset");
    offset.max=stationConsoleLimit(item.style,item.glassLength).toFixed(3);
    offset.min=-Number(offset.max);
    offset.value=String(-(item.consoleOffset??0));
    byId("station-console-field").hidden=!item.staffed || item.gate==="open";
    byId("station-counter-end").value=item.z>=stationCenter(stationCabinetDraft)?"left":"right";
    const edge=stationCounterEdge(item,stationCabinetDraft);
    byId("station-counter-gap").value=item.style==="glass"?(glassRowGap(item)??.05).toFixed(2):edge?(Math.max(0,edge.gap)/stationMeters).toFixed(2):"1.30";
  }else if(isStationFence(kind)){
    byId("station-fence-length").value=String(Number(item.length.toFixed(3)));
    byId("station-door-angle").value=stationDoorDegrees(item.swingDegrees);
    byId("station-door-opening").value=stationDoorOpening(item.opening);
    byId("station-fence-hint").textContent=kind==="fenceDoor"?
      "端の丸をドラッグすると幅を変えられます。扉の開閉は3D画面から行えます。":
      "端の丸をドラッグすると幅を変えられます。";
  }else{
    byId("station-staff-gaze").value=item.gaze;
    byId("station-staff-strictness").value=item.strictness??"normal";
    byId("station-staff-patrol").value=item.patrol?"patrol":"fixed";
  }
  byId("station-place").textContent="平面図で配置";
  renderStationPlan();
}

// Keep the glass against the cabinet row when resizing a docked booth.
// For a free-standing booth the counter itself is the fixed origin.
function glassRowGap(item){
  const sign=item.yaw===90?1:-1;
  const end=sign>0?stationCabinetDraft.at(-1):stationCabinetDraft[0];
  if(!end || Math.abs(item.x-gateX(end))>1e-5)return null;
  const gap=(sign*(item.z-end.offset)-cabinetWidth/2)/stationMeters-glassBoothSize(item).front;
  return gap>=-1e-5 && gap<=2.50001?Math.max(0,gap):null;
}
function stationFixtureForm(){
  const kind=stationFixtureKind(selectedStationFixture()),side=byId("station-fixture-side").value;
  const distance=byId("station-fixture-distance").valueAsNumber;
  const across=byId("station-fixture-across").valueAsNumber;
  const yaw=byId("station-fixture-angle").valueAsNumber;
  if(!Number.isFinite(distance) || distance<0 || distance>stationFixtureLimit ||
    !Number.isFinite(across) || Math.abs(across)>stationFixtureLimit || !Number.isFinite(yaw))return null;
  const previous=stationFixtureDraft[selectedStationFixture()];
  const center=stationCenter(stationCabinetDraft);
  // Preserve unrounded drag coordinates when editing only the fixture's options.
  const x=previous?.side===side && Number((Math.abs(previous.x)/stationMeters).toFixed(2))===distance?
    previous.x:distance*stationMeters*(side==="tx"?1:-1);
  const z=previous && Number(((center-previous.z)/stationMeters).toFixed(2))===across?
    previous.z:center-across*stationMeters;
  const position={x,z,side,yaw:normalizeStationYaw(yaw)};
  if(kind==="settlement" || isStationPortal(kind))return {...position,
    ...(stationElevationKind(kind)?{level:stationPortalLevel(byId("station-portal-level").value)}:{}),
    ...(kind==="escalator"?{travel:stationEscalatorDirection(byId("station-escalator-direction").value),
      standing:stationEscalatorStanding(byId("station-escalator-standing").value)}:{})};
  if(kind==="board"){
    const height=byId("station-board-height").valueAsNumber;
    if(!Number.isFinite(height) || height<0 || height>5)return null;
    return {...position,height,...(observedEg7000Monitor?{pitch:stationBoardPitch(byId("station-board-pitch").valueAsNumber)}:{})};
  }
  if(kind==="counter"){
    const style=byId("station-counter-style").value,clerks=Math.min(Number(byId("station-counter-clerks").value)||1,style==="compact"?2:3);
    const length=glassRoomLength(byId("station-glass-length").valueAsNumber);
    const consoleOffset=stationConsoleOffset(style,-byId("station-console-offset").valueAsNumber,length);
    const entries=stationOfficeSides.filter(side=>byId("office-"+side).checked);
    if(style==="glass"){
      position.yaw=glassDeskYaw(position.yaw);
      position.glassLength=length;
      position.glassWidth=glassAisleWidth(byId("station-glass-width").valueAsNumber);
      if(previous?.style==="glass" && position.yaw===previous.yaw && z===previous.z && x===previous.x &&
         glassRowGap(previous)!=null){
        position.z+=(position.yaw===90?1:-1)*stationMeters*(position.glassWidth-glassAisleWidth(previous.glassWidth));
      }
    }
    if(style==="office" && !entries.length){entries.push("rear");byId("office-rear").checked=true;}
    return {...position,style,...(style==="office"?{entries,doors:byId("office-doors").checked}:{}),clerk:byId("station-counter-clerk").checked,...(clerks>1?{clerks}:{}),
      staffed:style==="glass" || byId("station-counter-staffed").checked,gate:stationCounterGate(byId("station-counter-gate").value),
      ...(consoleOffset?{consoleOffset}:{})};
  }
  if(isStationFence(kind)){
    const length=byId("station-fence-length").valueAsNumber;
    const opening=byId("station-door-opening").value;
    const swingDegrees=byId("station-door-angle").valueAsNumber;
    if(kind==="fenceDoor" && swingDegrees!==stationDoorDegrees(swingDegrees))return null;
    return Number.isFinite(length) && length>=.70 && length<=6?{...position,length,
      ...(kind==="fenceDoor" && swingDegrees!==90?{swingDegrees}:{}),
      ...(kind==="fenceDoor" && opening!=="forward"?{opening}:{}),
      ...(kind==="fenceDoor" && stationFixtureDraft[selectedStationFixture()]?.partyAllowed===false?{partyAllowed:false}:{})}:null;
  }
  return {...position,gaze:byId("station-staff-gaze").value,strictness:byId("station-staff-strictness").value,
    patrol:kind==="attendant" && byId("station-staff-patrol").value==="patrol"};
}

function placeStationFixture(){
  const item=stationFixtureForm();
  if(!item){
    byId("station-facility-status").textContent="位置・向きと高さの入力を確認してください。";
    return;
  }
  if(isStationFence(stationFixtureKind(selectedStationFixture())) && !stationFenceFits(item)){
    byId("station-facility-status").textContent="柵が改札機またはカウンタに重なっています。";
    return;
  }
  if(!writeStationFixtureDraft(selectedStationFixture(),item)){
    const message=byId("station-facility-status").textContent;
    readStationFixture();
    byId("station-facility-status").textContent=message;
    return;
  }
  byId("station-facility-status").textContent="";
  readStationFixture();
  showStationPlanPoint(item.x,item.z);
}

function dockStationCounter(){
  const item=stationFixtureForm();
  const left=byId("station-counter-end").value==="left";
  const cabinet=left?stationCabinetDraft.at(-1):stationCabinetDraft[0];
  const gap=byId("station-counter-gap").valueAsNumber;
  if(!item || !cabinet || !Number.isFinite(gap) || gap<0 || gap>2.5){
    byId("station-facility-status").textContent="改札列との間隔を0〜2.5 mで指定してください。";
    return;
  }
  const sign=left?1:-1;
  const z=cabinet.offset+sign*(cabinetWidth/2+(gap+(item.style==="glass"?glassBoothSize(item).front:.24))*stationMeters);
  if(!writeStationFixtureDraft(selectedStationFixture(),{...item,x:gateX(cabinet),z,yaw:left?90:270}))return;
  byId("station-facility-status").textContent="";
  readStationFixture();
  showStationPlanPoint(gateX(cabinet),z);
}

function fitStationPlan(){
  const {width,top,bottom}=stationPlanSize;
  const {cabinets,lanes}=deriveLayout(stationProposedLayout());
  const {depth,lateral}=stationWorldBounds(cabinets,lanes,stationFixtureDraft,
    readStationWorldDraft()??stationWorldSize);
  const footprint=cabinets.flatMap(cabinet=>[-.63,.63].flatMap(x=>
    [-cabinetWidth/2-.34,cabinetWidth/2+.34].map(z=>gateLocalPoint(cabinet,x,z))));
  footprint.push(...stationPortalFootprints(stationFixtureDraft));
  const items=Object.values(stationFixtureDraft);
  const minZ=Math.min(lateral[0],...footprint.map(point=>point.z),...items.map(item=>item.z-(1.12+(item.length??0)/2)*stationMeters));
  const maxZ=Math.max(lateral[1],...footprint.map(point=>point.z),...items.map(item=>item.z+(1.12+(item.length??0)/2)*stationMeters));
  const apron=.50+1.30*stationMeters;
  const minX=Math.min(-depth,-apron,...footprint.map(point=>point.x),...items.map(item=>item.x-1.04*stationMeters));
  const maxX=Math.max(depth,apron,...footprint.map(point=>point.x),...items.map(item=>item.x+1.04*stationMeters));
  const corners=[minX,maxX].flatMap(x=>[minZ,maxZ].map(z=>layoutFramePoint(stationDraftFrame,x,z)));
  corners.push(...[-depth,depth].flatMap(x=>lateral.map(z=>({x,z}))));
  const xValues=corners.map(point=>point.x),zValues=corners.map(point=>point.z);
  const scale=Math.min((width-54)/(Math.max(...zValues)-Math.min(...zValues)),
    (bottom-top-16)/(Math.max(...xValues)-Math.min(...xValues)));
  stationPlanView={scale,baseScale:scale,centerX:(Math.min(...xValues)+Math.max(...xValues))/2,
    centerZ:(Math.min(...zValues)+Math.max(...zValues))/2};
  renderStationPlan();
}
function stationPlanPoint(x,z){
  const {width,height}=stationPlanSize,{scale,centerX,centerZ}=stationPlanView;
  return [width/2+(centerZ-z)*scale,height/2+(x-centerX)*scale];
}
function stationPlanDisplayPoint(x,z){
  const point=layoutFramePoint(stationDraftFrame,x,z);
  return stationPlanPoint(point.x,point.z);
}
function stationCabinetOverlap(cabinets){
  const hull=cabinet=>{
    const center=gateLocalPoint(cabinet,0,0);
    return {center,along:gateStationVector(cabinet,1,0),across:gateStationVector(cabinet,0,1)};
  };
  const extent=(h,axis)=>.50*Math.abs(h.along.x*axis.x+h.along.z*axis.z)+
    cabinetWidth/2*Math.abs(h.across.x*axis.x+h.across.z*axis.z);
  const footprints=cabinets.map(hull);
  return cabinets.some((cabinet,index)=>cabinets.slice(index+1).some((other,offset)=>{
    if(cabinet.setFrame===other.setFrame)return false;
    const a=footprints[index],b=footprints[index+offset+1];
    const dx=b.center.x-a.center.x,dz=b.center.z-a.center.z;
    return [a.along,a.across,b.along,b.across].every(axis=>
      Math.abs(dx*axis.x+dz*axis.z)<extent(a,axis)+extent(b,axis)-geometryTolerance);
  }));
}
function showStationPlanPoint(x,z){
  if(!stationPlanView)return;
  const [a,b]=stationPlanDisplayPoint(x,z);
  const {width,top,bottom}=stationPlanSize;
  if(a<28 || a>width-28 || b<top+25 || b>bottom-25)fitStationPlan();
}
function stationPlanZoom(factor,point){
  const view=stationPlanView;
  const {width,height}=stationPlanSize;
  const scale=clamp(view.scale*factor,view.baseScale*.65,view.baseScale*5);
  const delta=1/view.scale-1/scale;
  if(point){
    view.centerX+=(point.y-height/2)*delta;
    view.centerZ-=(point.x-width/2)*delta;
  }
  view.scale=scale;
  renderStationPlan();
}
function stationMapPoint(event){
  const matrix=byId("station-plan").getScreenCTM();
  return matrix && new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
}

function stationPlanLocalPoint(point){
  const {width,height}=stationPlanSize,{scale,centerX,centerZ}=stationPlanView;
  return layoutFramePoint(stationDraftFrame,centerX+(point.y-height/2)/scale,
    centerZ-(point.x-width/2)/scale,true);
}

function stationPlanMarquee(map,drag,point){
  const {width,top,bottom}=stationPlanSize;
  const a=drag.start,b={x:clamp(point.x,0,width),y:clamp(point.y,top,bottom)};
  const box={x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)};
  let rect=map.querySelector("[data-plan-marquee]");
  if(!rect){
    rect=document.createElementNS("http://www.w3.org/2000/svg","rect");
    rect.setAttribute("data-plan-marquee","");
    map.append(rect);
  }
  for(const [name,value] of Object.entries(box))rect.setAttribute(name,String(value));
  drag.box=box;
}

function currentStationPlanSelection(){
  if(stationPlanSelection)return new Set(stationPlanSelection);
  if(stationSelectedCabinet){
    const [first,last]=byId("station-move-row").checked?[0,stationCabinetDraft.length-1]:stationCabinetGroup(stationSelectedCabinet);
    return new Set(stationCabinetDraft.slice(first,last+1).map(item=>item.id));
  }
  const id=selectedStationFixture();
  return new Set(stationFixtureDraft[id]?[id]:[]);
}

function setStationPlanSelection(selected){
  const cabinets=stationCabinetDraft.filter(item=>selected.has(item.id));
  const fixtures=[...selected].filter(id=>stationFixtureDraft[id]);
  if(!fixtures.length && cabinets.length){
    const [first,last]=stationCabinetGroup(cabinets[0].id);
    if(last-first+1===cabinets.length && stationCabinetDraft.slice(first,last+1).every(item=>selected.has(item.id))){
      byId("station-move-row").checked=false;
      selectStationCabinet(cabinets[0].id);
      return;
    }
  }
  if(fixtures.length===1 && !cabinets.length){chooseStationFixture(fixtures[0]);return;}
  stationSelectedCabinet=null;
  stationPlanSelection=selected;
  byId("station-facility-status").textContent="";
  renderStationPlan();
}

function selectStationPlanRect(map,box){
  const selected=new Set(),inverse=map.getScreenCTM().inverse();
  for(const marker of map.querySelectorAll("[data-fixture],[data-cabinet]")){
    const transform=inverse.multiply(marker.getScreenCTM());
    const {x,y,width,height}=marker.getBBox();
    const corners=[x,x+width].flatMap(a=>[y,y+height].map(b=>new DOMPoint(a,b).matrixTransform(transform)));
    if(corners.every(p=>p.x<box.x) || corners.every(p=>p.x>box.x+box.width) ||
      corners.every(p=>p.y<box.y) || corners.every(p=>p.y>box.y+box.height))continue;
    if(marker.dataset.fixture)selected.add(marker.dataset.fixture);
    else{
      const [first,last]=stationCabinetGroup(marker.dataset.cabinet);
      for(let index=first;index<=last;index++)selected.add(stationCabinetDraft[index].id);
    }
  }
  setStationPlanSelection(selected);
}

function showPartyDoorOptions(sets){
  const field=byId("party-door-options"),list=byId("party-door-list");
  field.hidden=!sets.length;
  if(!sets.length)return;
  const markup=sets.map(line=>{
    const checked=stationPartyRouteEnabled(line);
    const ids=line.doors.map(({id})=>id);
    const label=ids.map(stationFixtureLabel).join(" ＋ ");
    return `<label><input type="checkbox" data-door-ids="${ids.join(",")}" ${checked?"checked":""}>
      <span>${label}</span></label>`;
  }).join("");
  if(list.dataset?.markup!==markup){
    list.innerHTML=markup;
    if(list.dataset)list.dataset.markup=markup;
  }
}
function choosePartyDoors(event){
  const field=event.target;
  if(!field.dataset.doorIds)return;
  const next={...stationFixtureDraft};
  for(const id of field.dataset.doorIds.split(",")){
    if(!next[id])return;
    const item=next[id]={...next[id]};
    if(field.checked)delete item.partyAllowed;
    else item.partyAllowed=false;
  }
  rememberStationPlacement();
  stationFixtureDraft=next;
  renderStationPlan();
}

function renderStationPlan({preview}={}){
  if(!stationPlanView)return;
  const id=selectedStationFixture(),kind=stationFixtureKind(id),item=preview??stationFixtureDraft[id],form=stationFixtureForm();
  const {cabinets,lanes}=deriveLayout(stationProposedLayout());
  const range=stationSelectedCabinet?stationCabinetGroup(stationSelectedCabinet):[-1,-1];
  const world=readStationWorldDraft(),decor=readDecorDraft();
  const moved=stationCabinetsChanged(),changed=decorChanged() || stationFixtureChanged() || moved || stationWorldChanged(world),locked=moved && stationPlacementBusy();
  const overlapping=moved && stationCabinetOverlap(cabinets);
  const routes=stationPartyDoorSets(stationFixtureDraft),doorsValid=validStationPartyDoors(routes);
  showPartyDoorOptions(routes);
  const zoom=stationPlanView.scale/stationPlanView.baseScale;
  byId("station-plan-zoom").textContent=Math.round(zoom*100)+"%";
  byId("station-plan-zoom-out").disabled=zoom<=.65+1e-6;
  byId("station-plan-zoom-in").disabled=zoom>=5-1e-6;
  byId("station-layout-apply").disabled=!world || !decor || !doorsValid || !changed || locked || overlapping || (!stationPlanSelection && !stationSelectedCabinet && !!item && !form);
  byId("station-placement-undo").disabled=!stationPlacementHistory.length;
  byId("station-width-layout").disabled=changed;
  const status=byId("station-cabinet-state");
  const note=!doorsValid?"前後の二重扉は、両方をまとめて選択または解除してください。":!decor?"天井高は3.5〜18 mの範囲、または空欄で自動です。":!world?"前後の奥行きは3〜60 m、左右の余白は1〜45 mで指定できます。空欄は自動です。":
    stationPlacementBusy()?"改札機の位置と向きは、旅客操作・駅運用を終了してから反映できます。":
    overlapping?"改札機が重なっています。セットを離してから適用してください。":
      stationPlanPan?"ドラッグで表示範囲を移動":"";
  if(status.textContent!==note)status.textContent=note;
  updateStationPlacementInspector(id,kind,item,range,cabinets,lanes);
  const planFixtures=stationFixturesForPlan(id,item);
  const {depth,lateral:[left,right]}=stationWorldBounds(cabinets,lanes,planFixtures,world??stationWorldSize);
  const worldOutline=[[-depth,left],[-depth,right],[depth,right],[depth,left]].map(([x,z])=>stationPlanPoint(x,z).join(",")).join(" ");
  const passages=stationPassages(planFixtures,cabinets);
  const counter=kind==="counter"?item??form:null;
  const edge=stationCounterEdge(counter,cabinets);
  const booth=counter?.style==="glass"?glassBoothSize(counter):null;
  if(booth){
    const clear=booth.gap-(counter.gate==="open"?0:2*stationGateHousingDimensions.depth);
    byId("station-glass-size").textContent=booth.gap.toFixed(2)+" m";
    byId("station-glass-width").setAttribute("aria-valuetext",booth.gap.toFixed(2)+" m");
    const length=(booth.half*2).toFixed(2)+" m";
    byId("station-glass-span").textContent=length;
    byId("station-glass-length").setAttribute("aria-valuetext",length);
    byId("glass-width-guide").textContent="室内通路幅はカウンターからガラスまで、横の長さは自動ドア間の距離です。"+
      (counter.gate==="open"?"":"ゲート内幅 "+clear.toFixed(2)+" m。")+"自動ドア開口 "+booth.opening.toFixed(2)+" m。";
  }
  byId("station-counter-passage").textContent=booth?
    "窓口の外寸　横 "+(booth.half*2).toFixed(2)+" m × 奥行 "+(booth.front-booth.back).toFixed(2)+" m":edge?
    stationHasStaffedWidth(edge)?
      `${(edge.gap/stationMeters).toFixed(2)} mのすき間${counter.staffed?
        passages.some(passage=>passage.id===id)?
          counter.gate==="open"?"・開放通路":stationHasSwingGate({counter,edge})?"・係員操作ゲート":
            `・開放通路（係員操作ゲートは間隔 ${stationGateMinimumGap.toFixed(2)} m 以上）`:
          "・同じ側の近い窓口に有人改札を設置":""}`:
      "通路幅不足・端の改札機越しに応対":
    "改札列に隣接していません";
  const {width,height,top,bottom}=stationPlanSize,{scale}=stationPlanView;
  const [gridX,axis]=stationPlanPoint(0,0);
  const meter=stationMeters*scale;
  const snapped=stationSnapStep()*scale;
  const step=snapped>=11 && snapped<meter?snapped:meter;
  const gridPattern=(name,gap,color)=>{
    const shift=offset=>((offset%gap)+gap)%gap;
    return `<pattern id="${name}" x="${shift(gridX)}" y="${shift(axis)}" width="${gap}" height="${gap}" patternUnits="userSpaceOnUse">
      <path d="M 0 ${gap} V 0 H ${gap}" fill="none" stroke="${color}" stroke-width="1"/></pattern>`;
  };
  const grid=`<defs>
    ${gridPattern("station-plan-grid",meter,"#c5d5da")}
    ${step<meter?gridPattern("station-plan-snap-grid",step,"#dde7eb"):""}
    <clipPath id="station-plan-field"><rect x="0" y="${top}" width="${width}" height="${bottom-top}"/></clipPath>
  </defs>`;
  const near=new Map(),far=new Map();
  for(const lane of lanes){
    near.set(lane.faceData.rx.cabinet.id,lane);
    far.set(lane.faceData.tx.cabinet.id,lane);
  }
  const selected=range[0]<0?[]:byId("station-move-row").checked?cabinets:cabinets.slice(range[0],range[1]+1);
  const selectedIds=stationPlanSelection??new Set(selected.map(cabinet=>cabinet.id));
  const setTransform=gate=>{
    if(!gate.setFrame)return "";
    const [x,y]=stationPlanPoint(0,0),[px,py]=stationPlanPoint(gate.setFrame.x,gate.setFrame.z);
    return `translate(${px} ${py}) rotate(${-gate.setFrame.yaw}) translate(${-x} ${-y})`;
  };
  const cabinetMarkers=cabinets.map(cabinet=>{
    const [center,y]=stationPlanPoint(gateX(cabinet),cabinet.offset),w=cabinetWidth*scale;
    const frontY=y+(cabinet.front==="tx"?.42:-.42)*scale;
    const x=center-w/2,top=y-scale/2,highlight=selectedIds.has(cabinet.id);
    const stroke=highlight?"#006b5d":"#345463";
    const centerHalves=cabinet.role==="center"?[far.get(cabinet.id),near.get(cabinet.id)].map((lane,index)=>
      `<rect x="${x+w/2*index}" y="${top}" width="${w/2}" height="${scale}" fill="${lane?stationPlanLaneColor(lane,lanes).fill:"#819ba6"}"/>`).join(""):"";
    return `<g data-cabinet="${cabinet.id}" data-selected="${highlight}" transform="${setTransform(cabinet)}">
      <title>${cabinetNames[cabinet.role]}</title>
      <rect class="station-plan-cabinet" x="${x}" y="${top}" width="${w}" height="${scale}" rx="2" fill="#6d8794"/>
      ${centerHalves}
      <rect x="${x}" y="${top}" width="${w}" height="${scale}" rx="2" fill="none" stroke="${stroke}" stroke-width="${highlight?2:1}"/>
      <path d="M ${center-w*.28} ${frontY} H ${center+w*.28}" stroke="${cabinet.role==="center"?"#3b5767":"#eff7fa"}" stroke-width="2" pointer-events="none"/>
    </g>`;
  }).join("");
  const laneMarkers=lanes.map(lane=>{
    const [x,y]=stationPlanPoint(gateX(lane),lane.offset),w=lane.width*scale;
    const color=stationPlanLaneColor(lane,lanes);
    const id=lane.faceData.tx.cabinet.id,number=laneNumber(lane,lanes),active=selectedIds.has(id);
    const width=(lane.width/stationMeters).toFixed(2);
    const label=number+"号機";
    const badgeWidth=Math.min(41,Math.max(22,w-4));
    const badgeY=y+Math.min(scale*.28,35);
    return `<g data-passage="${id}" data-lane="${lane.id}" data-selected="${active}" transform="${setTransform(lane)}">
      <title>${label}　幅 ${width} m${lane.valid?"":"　不成立"}</title>
      <rect class="station-plan-lane" x="${x-w/2}" y="${y-scale/2}" width="${w}" height="${scale}" fill="${color.fill}"
        stroke="${color.ink}" stroke-opacity="${active?.98:.5}" stroke-width="${active?2:1}"/>
      <path d="M ${x} ${y-scale*.32} V ${badgeY-10}" stroke="${color.ink}" stroke-opacity=".48" stroke-dasharray="3 4" pointer-events="none"/>
      <g transform="rotate(${stationDraftFrame.yaw+(lane.setFrame?.yaw??0)} ${x} ${badgeY})">
        <rect x="${x-badgeWidth/2}" y="${badgeY-9}" width="${badgeWidth}" height="18" rx="5" fill="${color.ink}"/>
        <text class="station-plan-number" x="${x}" y="${badgeY+4}" text-anchor="middle">${badgeWidth<33?number:label}</text>
      </g>
    </g>`;
  }).join("");
  const passageMarkers=passages.map(passage=>{
    const {edge}=passage;
    const [x,y]=stationPlanPoint(edge.x,edge.z),w=edge.gap*scale;
    const leaf=stationGateLeaf.length*stationMeters*scale,housing=stationGateHousingDimensions.depth*stationMeters*scale;
    return `<rect x="${x-w/2}" y="${y-scale/2}" width="${w}" height="${scale}" fill="#feeabf" stroke="#9b7830" stroke-dasharray="4 3"/>
        ${stationHasSwingGate(passage)?`<path d="M ${x-w/2+housing} ${y} h ${leaf} M ${x+w/2-housing} ${y} h ${-leaf}"
          stroke="#34474e" stroke-width="3"/>`:""}
        <text class="station-plan-name" x="${x}" y="${y-9}" text-anchor="middle">有人</text>`;
  }).join("");
  const fixtures=Object.entries(planFixtures).map(([name,fixture])=>{
    const [x,y]=stationPlanPoint(fixture.x,fixture.z);
    const type=stationFixtureKind(name),focused=stationPlanSelection?.has(name)??(name===id && !stationSelectedCabinet),board=type==="board";
    const staff=isStationStaff(type);
    if(isStationPortal(type)){
      const [back,front,left,right]=stationPortalPlacementBounds(type,fixture).map(value=>value*meter);
      const fill=focused?"#005e59":"#34647e";
      return `<g data-fixture="${name}" data-selected="${focused}" transform="translate(${x} ${y})">
        <title>${stationFixtureLabel(name)}</title>
        <g transform="rotate(${-fixture.yaw})">
          <rect x="${-right}" y="${back}" width="${right-left}" height="${front-back}" rx="3"
            fill="${fill}" stroke="${focused?"#003f3a":"#254c64"}" stroke-width="${focused?2:1}"/>
          <path d="M 0 0 v 11 m -4 -4 l 4 4 4 -4" fill="none" stroke="${fill}" stroke-width="2"/>
          <text class="station-plan-number" y="-4" transform="rotate(${fixture.yaw} 0 -8)"
            text-anchor="middle" pointer-events="none">${stationRoleMarks[type]}</text>
        </g>
      </g>`;
    }
    if(isStationFence(type)){
      const w=fixture.length*meter,door=type==="fenceDoor",swing=stationDoorRadians(fixture);
      const style=focused?"#007861":door && fixture.partyAllowed!==false?"#08795d":"#596b77";
      return `<g data-fixture="${name}" data-selected="${focused}" transform="translate(${x} ${y})">
        <title>${stationRoleNames[type]}</title>
        <g transform="rotate(${-fixture.yaw})">
          <rect x="${-w/2-4}" y="-11" width="${w+8}" height="22" rx="3" fill="${focused?"#d5eee7":"transparent"}"/>
          <path d="M ${-w/2} 0 H ${w/2}" stroke="${style}" stroke-width="${door?2:4}" ${door?'stroke-dasharray="5 3"':""}/>
          ${door?(fixture.opening==="both"?[-1,1]:[stationFenceSwingSign(fixture,1)]).map(sign=>
            `<path d="M ${-w/2} 0 a ${w} ${w} 0 0 ${sign>0?0:1} ${w*(1-Math.cos(swing))} ${w*sign*Math.sin(swing)} L ${w/2} 0" fill="none" stroke="${style}" stroke-width="1.5" stroke-dasharray="4 3"/>`).join(""):""}
          ${[-1,1].map(end=>focused && !stationPlanSelection?`<circle data-fence-end="${end}" cx="${-end*w/2}" r="7" fill="#fff"
            stroke="${style}" stroke-width="2"><title>端をドラッグして長さを調整</title></circle>`:
            `<circle cx="${-end*w/2}" r="3" fill="${style}"/>`).join("")}
        </g>
        <text x="0" y="-7" text-anchor="middle" class="station-plan-name">${door?"扉"+(name.split("-")[1]??"1")+(fixture.partyAllowed===false?"":"・団体"):stationRoleMarks[type]}</text>
      </g>`;
    }
    const boardBounds=board?stationBoardFootprint(fixture.pitch):null;
    const halfWidth=boardBounds?boardBounds.halfWidth*scale:
      (staff?.21:type==="settlement"?settlementHalfWidth():stationDeskHalfWidth(fixture.style,fixture.glassLength))*meter;
    const halfDepth=boardBounds?(boardBounds.front-boardBounds.back)/2*scale:
      (staff?.19:type==="settlement"?settlementHalfDepth():.24)*meter;
    const fill={board:"#14686d",counter:"#9a6b3f",guard:"#426489",attendant:"#825a8f",settlement:"#34715b"}[type];
    const outlineColor=focused?"#007861":"#456171";
    const lineEnd=halfDepth+(staff?10:13);
    const outline=`stroke="${outlineColor}" stroke-width="${focused?2:1}"`;
    const radius=Math.max(9,halfWidth);
    if(staff)return `<g data-fixture="${name}" data-selected="${focused}" transform="translate(${x} ${y})">
      <title>${stationRoleNames[type]}</title>
      <circle r="${radius+5}" fill="${focused?"#d4f5e9":"transparent"}" stroke="${focused?"#007861":"none"}"/>
      <circle r="${radius}" fill="${fill}" stroke="#f7fafb" stroke-width="1.4"/>
      <path d="M -3 ${radius+2} H 3 L 0 ${radius+7} Z" fill="${fill}" transform="rotate(${-fixture.yaw})"/>
      <text class="station-plan-number" x="0" y="4" text-anchor="middle">${stationRoleMarks[type]}</text>
    </g>`;
    const glazedRoom=fixture.style==="glass"?glassBoothSize(fixture):null;
    const wings=type==="counter"?stationCounterFootprint(fixture).slice(1).map(([x0,x1,z0,z1])=>
      `<rect x="${-z1*meter}" y="${x0*meter}" width="${(z1-z0)*meter}" height="${(x1-x0)*meter}" fill="${fill}" ${outline}/>`).join(""):"";
    return `<g data-fixture="${name}" data-selected="${focused}" transform="translate(${x} ${y})">
      <title>${stationRoleNames[type]}</title>
      <g transform="rotate(${-fixture.yaw})">
        <rect x="${-Math.max(14,halfWidth)}" y="${-Math.max(14,halfDepth)}" width="${2*Math.max(14,halfWidth)}" height="${2*Math.max(14,halfDepth)}" fill="transparent"/>
        ${wings}
        ${glazedRoom?`<rect x="${-glazedRoom.half*meter}" y="${glazedRoom.back*meter}" width="${glazedRoom.half*2*meter}" height="${(glazedRoom.front-glazedRoom.back)*meter}" fill="#d7f0f1" fill-opacity=".45" ${outline}/>
          <path d="${[-1,1].map(sign=>"M"+sign*glazedRoom.half*meter+","+((glazedRoom.aisle-glazedRoom.opening/2)*meter)+"v"+glazedRoom.opening*meter).join(" ")}" stroke="#fff" stroke-width="5"/>
          <path d="M${-glazedRoom.half*meter} ${glazedRoom.aisle*meter}h${2*glazedRoom.half*meter}" stroke="#087365" stroke-dasharray="5 3"/>
          <text x="0" y="${-.87*meter}" text-anchor="middle" class="station-plan-name">ガラス張り</text>`:""}
        ${fixture.style==="office"?`<rect x="${-halfWidth+2}" y="${-2*meter+2}" width="${halfWidth*2-4}" height="${1.76*meter-4}" fill="#efe7d8"/>
          <text x="0" y="${-meter}" text-anchor="middle" class="station-plan-name">駅務室</text>
          ${stationOfficeEntries(fixture).map(side=>`<path d="${side==="rear"?"M"+(-.52*meter)+","+(-2*meter)+"h":"M"+((side==="left"?-1:1)*1.5*meter)+","+(-1.84*meter)+"v"}${1.04*meter}" stroke="white" stroke-width="5"/>`).join("")}`:""}
        <rect x="${-halfWidth}" y="${-halfDepth}" width="${2*halfWidth}" height="${2*halfDepth}" rx="3" fill="${fill}" ${outline}/>
        <path d="M 0 ${halfDepth-2} V ${lineEnd} m -4 -5 l 4 5 4 -5" fill="none" stroke="${outlineColor}" stroke-width="2"/>
        ${type==="counter" && passages.some(passage=>passage.id===name && stationHasSwingGate(passage))?
          `<rect data-station-console="${name}" x="${-(fixture.consoleOffset??0)*meter-Math.max(9,stationConsoleHalfWidth*meter)}"
            width="${2*Math.max(9,stationConsoleHalfWidth*meter)}" y="${-.241*meter-3}" height="${Math.max(10,.10*meter)}"
            fill="#ead98e" stroke="#675327" rx="2"><title>操作卓をカウンタに沿ってドラッグ</title></rect>`:""}
        ${type==="counter"?Array.from({length:stationClerkCount(fixture)},(_,index)=>
          `<circle cx="${(index-(stationClerkCount(fixture)-1)/2)*.45*meter}" cy="${-.49*meter}" r="4" fill="#446289" stroke="#fff"/>`).join(""):""}
      </g>
      <text class="station-plan-number" x="0" y="4" text-anchor="middle">${stationRoleMarks[type]}</text>
    </g>`;
  }).join("");
  const viewPoint=layoutFramePoint(stationDraftFrame,stationPlanView.centerX,stationPlanView.centerZ,true);
  const span=Math.hypot(width,height)/scale;
  const sections=stationBoundarySections(cabinets,planFixtures,[viewPoint.z-span,viewPoint.z+span]);
  const inside=sections.flatMap(({from,to})=>[from,to]).map(p=>stationPlanPoint((p.inside+p.outside)/2,p.z).join(",")).join(" ");
  const [zeroX,zeroY]=stationPlanDisplayPoint(0,0);
  const transform=`translate(${zeroX} ${zeroY}) rotate(${-stationDraftFrame.yaw}) translate(${-gridX} ${-axis})`;
  const [viewX,viewY]=stationPlanPoint(viewPoint.x,viewPoint.z),reach=span*scale;
  const extentLeft=viewX-reach,extentRight=viewX+reach,extentTop=viewY-reach;
  const gridRect=`x="${extentLeft}" y="${extentTop}" width="${2*reach}" height="${2*reach}"`;
  const rotateHandle=(kind,center,tips)=>{
    const [px,py]=center,[x,y]=tips;
    return `<g data-plan-rotate="${kind}">
      <path d="M ${px} ${py} L ${x} ${y}" stroke="#196c5e" stroke-width="1.5" stroke-dasharray="3 3" pointer-events="none"/>
      <circle cx="${x}" cy="${y}" r="11" fill="#fff" stroke="#196c5e" stroke-width="2"/>
      <path d="M ${x-4} ${y+2} a 4.5 4.5 0 1 1 8 -4 l 1 -3 m -1 3 -3 -1"
        fill="none" stroke="#196c5e" stroke-width="1.4" pointer-events="none"/>
      <title>${kind==="row"?"改札列をドラッグで回転":kind==="set"?"選択した改札機セットをドラッグで回転":"設備をドラッグで回転"}</title></g>`;
  };
  const pivot=stationRowPivot();
  const whole=byId("station-move-row").checked;
  const selectedPivot=whole?pivot:stationRowPivot(range);
  const selectedYaw=whole?0:cabinetYaw(cabinets[range[0]])*Math.PI/180;
  const dial=distance=>stationPlanPoint(selectedPivot.x+Math.cos(selectedYaw)*distance,selectedPivot.z-Math.sin(selectedYaw)*distance);
  const rotation=stationPlanSelection?"":stationSelectedCabinet?
    rotateHandle(whole?"row":"set",dial(.50),dial(.50+27/scale)):
    item?rotateHandle("fixture",stationPlanPoint(item.x,item.z),
      stationPlanPoint(item.x+Math.cos(stationFixtureAngle(item))*(.34*stationMeters+22/scale),
        item.z-Math.sin(stationFixtureAngle(item))*(.34*stationMeters+22/scale))):"";
  const sideLabels=stationDraftFrame.yaw===0?
    `<text x="14" y="23" fill="#365b50">${stationSideLabel("rx")}</text>
    <text x="14" y="${height-13}" fill="#365563">${stationSideLabel("tx")}</text>`:
    laneSides.map(side=>{
      const distance=Math.max(.86,146/scale)*(side==="tx"?1:-1);
      const [x,y]=stationPlanDisplayPoint(pivot.x+distance,pivot.z);
      return `<text class="station-plan-name" x="${clamp(x,58,width-58)}" y="${clamp(y,top+18,bottom-12)}"
        text-anchor="middle">${stationSideLabel(side)}</text>`;
    }).join("");
  byId("station-plan").innerHTML=`${grid}
    <g clip-path="url(#station-plan-field)">
      <rect y="${top}" width="${width}" height="${bottom-top}" fill="#f7fbfc"/>
      <g transform="${transform}">
      <polygon points="${extentLeft},${extentTop} ${extentRight},${extentTop} ${inside}" fill="#e5f0ec"/>
      ${step<meter?`<rect ${gridRect} fill="url(#station-plan-snap-grid)"/>`:""}
      <rect ${gridRect} fill="url(#station-plan-grid)"/>
      <polyline points="${inside}" fill="none" stroke="#688e90" stroke-width="1.4" stroke-dasharray="4 4"/>
      ${pavingPlanSVG(lanes,meter)}
      ${passageMarkers}${laneMarkers}${cabinetMarkers}${fixtures}${rotation}
      </g>
      <path d="M 0 ${top} H ${width} V ${bottom} H 0 Z M ${worldOutline} Z" fill="#f7fbfc" fill-opacity=".52" fill-rule="evenodd" pointer-events="none"/>
      <polygon data-station-world points="${worldOutline}" fill="none" stroke="#166d60" stroke-width="1.6" pointer-events="none"/>
      ${pavingTool?"":[[-depth,(left+right)/2],[depth,(left+right)/2],[0,left],[0,right]].map(([x,z],i)=>{
        const [cx,cy]=stationPlanPoint(x,z);
        return `<g data-world-handle="${i}" transform="translate(${cx} ${cy}) rotate(${i<2?0:90})" style="cursor:${i<2?"ns":"ew"}-resize">
          <title>${i<2?"奥行き":"横幅"}を調整</title><rect x="-22" y="-13" width="44" height="26" fill="transparent"/>
          <rect x="-17" y="-6" width="34" height="12" rx="6" fill="#087768" stroke="white" stroke-width="2"/>
          <path d="M-8 0H8" stroke="white" stroke-width="2"/></g>`;
      }).join("")}
    </g>
    ${pavingStart?`<path id="paving-preview" d="M${stationPlanPoint(...pavingStart).join(",")}l.1,.1" stroke="#f7aa0d" stroke-width="${Math.max(4,.3*meter)}" stroke-linecap="round" opacity=".85"/>`:""}
    ${sideLabels}
    <path d="M ${width-meter-14} ${height-16} h ${meter}" stroke="#375764" stroke-width="2"/>
    <text x="${width-meter-19}" y="${height-12}" text-anchor="end" fill="#375764">1 m</text>`;
}

function updateStationPlacementInspector(id,kind,item,range,cabinets,lanes){
  const selected=range[0]>=0;
  byId("station-fixture-inspector").hidden=selected || !!stationPlanSelection;
  byId("station-gate-inspector").hidden=!selected;
  byId("station-group-inspector").hidden=!stationPlanSelection;
  if(stationPlanSelection)byId("station-selection-count").textContent=stationPlanSelection.size?
    stationPlanSelection.size+"個を選択中":"選択なし";
  byId("station-kind-gates").disabled=!cabinets.length;
  byId("station-kind-gates").setAttribute("aria-pressed",String(selected));
  for(const role of Object.keys(stationFacilities)){
    byId("station-kind-"+role).setAttribute("aria-pressed",String(!stationPlanSelection && !selected && kind===role));
    byId("station-count-"+role).textContent=stationFixtureIds(role).length;
  }
  if(selected){
    const members=cabinets.slice(range[0],range[1]+1);
    const related=lanes.filter(lane=>members.includes(lane.faceData.tx.cabinet));
    const names=related.map(lane=>laneNumber(lane,lanes)+"号機").reverse();
    byId("station-gate-selection").textContent=names.length?names.join("・"):cabinetNames[members[0].role];
    byId("station-gate-widths").innerHTML=related.slice().reverse().map(lane=>{
      const ink=stationPlanLaneColor(lane,lanes).ink;
      return `<li style="--lane-color:${ink}"><span>${laneNumber(lane,lanes)}号機</span>
        <span>${(lane.width/stationMeters).toFixed(2)} m${lane.valid?"":"・不成立"}</span></li>`;
    }).join("");
    byId("station-set-position").value=(-cabinets[range[0]].offset/stationMeters).toFixed(2);
    byId("station-set-depth").value=(gateX(cabinets[range[0]])/stationMeters).toFixed(2);
    const whole=byId("station-move-row").checked;
    byId("station-row-angle-title").textContent=whole?"改札列全体の向き（度）":"セットの向き（度）";
    byId("station-row-angle").value=String(normalizeStationYaw(stationDraftFrame.yaw+(whole?0:cabinetYaw(members[0]))));
    byId("station-set-prev").disabled=range[1]===cabinets.length-1;
    byId("station-set-next").disabled=range[0]===0;
  }
  const fixtures=stationFixtureIds(kind);
  const unit=isStationStaff(kind)?"人":isStationFence(kind) || isStationPortal(kind)?"基":"台";
  byId("station-selected-fixture").textContent=stationRoleNames[kind];
  byId("station-fixture-cycle").hidden=fixtures.length<2;
  byId("station-fixture-state").textContent=item?
    fixtures.length+unit+"配置済み"+(fixtures.length>1?" · 選択 "+(fixtures.indexOf(id)+1)+" / "+fixtures.length:""):
    "未配置";
  byId("station-remove").disabled=!item;
  byId("station-place").hidden=!!item;
  byId("station-fence-parallel").hidden=!item || !isStationFence(kind);
  byId("station-fixture-add").hidden=kind==="board" || !item;
  byId("station-fixture-add").textContent=stationRoleNames[kind]+"を追加";
  byId("station-board-on-counter").disabled=!stationCounters(stationFixtureDraft).length;
  byId("station-counter-clerks").disabled=!byId("station-counter-clerk").checked;
  const glazed=kind==="counter" && byId("station-counter-style").value==="glass";
  byId("glass-passage-note").hidden=!glazed;
  byId("station-turn-left").textContent=glazed?"↶ 反転":"↶ 左に15°";
  byId("station-turn-right").textContent=glazed?"↷ 反転":"↷ 右に15°";
  byId("station-turn-left").title=glazed?"窓口を反転":"選択中の設備を左に15度回転";
  byId("station-turn-right").title=glazed?"窓口を反転":"選択中の設備を右に15度回転";
  byId("station-counter-staffed").disabled=glazed;
  if(glazed)byId("station-counter-staffed").checked=true;
  byId("office-entries").hidden=byId("station-counter-style").value!=="office";
  const entries=stationOfficeSides.map(side=>byId("office-"+side));
  for(const field of entries)field.disabled=field.checked && !entries.some(other=>other!==field && other.checked);
  byId("station-counter-clerk-third").disabled=byId("station-counter-style").value==="compact";
}

function stationFixturesForPlan(id,item){
  const items={...stationFixtureDraft};
  if(item){
    delete items[id];
    items[id]=item; // The selected equipment remains reachable if markers overlap.
  }
  return items;
}

function placeStationPlanPoint(event,drag){
  const point=stationMapPoint(event);
  if(!point)return;
  if(drag.marquee){stationPlanMarquee(byId("station-plan"),drag,point);return;}
  if(drag.group){moveStationPlanGroup(drag,stationPlanLocalPoint(point));return;}
  const {width,height,top,bottom}=stationPlanSize;
  const {scale,centerX,centerZ}=stationPlanView;
  if(drag.world!=null){
    rememberStationMovement();
    const depth=drag.world<2;
    const size=drag.start+(depth?point.y-drag.mapY:point.x-drag.mapX)*(drag.world===0 || drag.world===3?-1:1)/scale/stationMeters;
    byId(stationWorldFields[depth?0:1]).value=clamp(size,depth?3:1,depth?60:45).toFixed(1);
    renderStationPlan();
    return;
  }
  if(drag.pan){
    stationPlanView.centerX=drag.centerX-(point.y-drag.mapY)/scale;
    stationPlanView.centerZ=drag.centerZ+(point.x-drag.mapX)/scale;
    renderStationPlan();
    return;
  }
  if(drag.rotate){
    const {kind,worldPivot,angle,frame,fixtures,pivot,id,fixture}=drag.rotate;
    const bearing=Math.atan2(point.x-worldPivot[0],point.y-worldPivot[1])*180/Math.PI;
    const yaw=angle+bearing-drag.rotate.bearing;
    const snapped=stationSnapStep()?Math.round(yaw/5)*5:Math.round(yaw*10)/10;
    if(kind==="row")turnStationRow(snapped,frame,fixtures,pivot);
    else if(kind==="set")turnStationSet(snapped,drag.rotate.range);
    else{
      const item={...fixture,yaw:fixture.style==="glass"?glassDeskYaw(snapped):normalizeStationYaw(snapped)};
      if(isStationFence(stationFixtureKind(id)) && !stationFenceFits(item))return;
      if(!writeStationFixtureDraft(id,item))return;
      writeStationFixturePosition(item);
      renderStationPlan();
    }
    return;
  }
  const worldX=centerX+(clamp(point.y+drag.dy,top,bottom)-height/2)/scale;
  const worldZ=centerZ-(clamp(point.x+drag.dx,0,width)-width/2)/scale;
  const {x,z}=layoutFramePoint(stationDraftFrame,worldX,worldZ,true);
  if(drag.console){
    const id=drag.console,fixture=stationFixtureDraft[id],angle=stationFixtureAngle(fixture);
    const offset=stationConsoleOffset(fixture.style,snapStationCoordinate(
      (x-fixture.x)*Math.sin(angle)+(z-fixture.z)*Math.cos(angle))/stationMeters,fixture.glassLength);
    const {consoleOffset:previous,...item}=fixture;
    writeStationFixtureDraft(id,offset?{...item,consoleOffset:offset}:item);
    byId("station-console-offset").value=String(-offset);
    renderStationPlan();
  }else if(drag.resize)resizeStationFenceOnPlan(drag.resize,x,z);
  else if(drag.cabinet)moveStationCabinetOnPlan(drag.cabinet,z-drag.setShift.z,x-drag.setShift.x);
  else moveStationFixtureOnPlan(x,z);
}

function resizeStationFenceOnPlan({fixture,id,end,anchor},x,z){
  const yaw=stationFixtureAngle(fixture),dx=Math.sin(yaw)*end,dz=Math.cos(yaw)*end;
  const range=stationFixtureLimit*stationMeters;
  const length=clamp(snapStationCoordinate((x-anchor.x)*dx+(z-anchor.z)*dz),.70*stationMeters,6*stationMeters);
  const center=stationCenter(stationCabinetDraft);
  const midpoint={x:anchor.x+dx*length/2,z:anchor.z+dz*length/2};
  if(Math.abs(midpoint.x)>range || Math.abs(midpoint.z-center)>range)return;
  const item={...fixture,...midpoint,length:length/stationMeters,side:midpoint.x<0?"rx":"tx"};
  if(!stationFenceFits(item)){
    byId("station-facility-status").textContent="柵が改札機またはカウンタに重なる位置です。";
    return;
  }
  byId("station-facility-status").textContent="";
  if(!writeStationFixtureDraft(id,item))return;
  writeStationFixturePosition(item);
  byId("station-fence-length").value=String(Number(item.length.toFixed(4)));
  renderStationPlan();
}

function stationFenceFits(fence,cabinets=deriveLayout(stationProposedLayout()).cabinets,fixtures=stationFixtureDraft){
  const margin=.055*stationMeters,half=cabinetWidth/2;
  const obstacles=cabinets.map(cabinet=>
    stationObstacle(margin,gateRenderPose(cabinet,gatePose(cabinet)),[-.51,.51,-half,half]));
  for(const [,counter] of stationCounters(fixtures)){
    for(const bounds of stationCounterFootprint(counter)){
      obstacles.push(stationObstacle(margin,stationFixturePose(counter),bounds.map(value=>value*stationMeters)));
    }
  }
  const [a,b]=stationFenceEnds(fence);
  return [a,b].every(point=>stationClearSegment(point.x,point.z,point.x,point.z,obstacles)) &&
    stationClearSegment(a.x,a.z,b.x,b.z,obstacles);
}

function stationPlacementBox(pose,bounds){
  const [c,s,x,z]=pose,[left,right,low,high]=bounds;
  const depth=(left+right)/2,lateral=(low+high)/2;
  return {x:x+c*depth+s*lateral,z:z-s*depth+c*lateral,c,s,
    halfDepth:(right-left)/2,halfWidth:(high-low)/2};
}
function stationPortalPlacementBounds(kind,item){
  const [depth,width]=stationPortalSize(kind,item.level);
  const rear=stationPortalLanding(kind,item.level)+(stationHasPortalRun(kind) && item.level==="below"?stationPortalGuardThickness:0);
  return [-depth-rear,.46,-width,width];
}
function stationFixturePlacementBoxes(id,item){
  const kind=stationFixtureKind(id);
  const bounds=isStationPortal(kind)?[stationPortalPlacementBounds(kind,item)]:kind==="counter"?stationCounterFootprint(item):
    isStationFence(kind)?[[-.035,.035,-item.length/2,item.length/2]]:
    kind==="settlement"?[[-settlementHalfDepth(),settlementHalfDepth(),-settlementHalfWidth(),settlementHalfWidth()]]:[];
  return bounds.map(range=>stationPlacementBox(stationFixturePose(item),range.map(value=>value*stationMeters)));
}
function stationPlacementExtent(box,x,z){
  return Math.abs(box.c*x-box.s*z)*box.halfDepth+Math.abs(box.s*x+box.c*z)*box.halfWidth;
}
function stationPlacementBoxesOverlap(a,b){
  return [[a.c,-a.s],[a.s,a.c],[b.c,-b.s],[b.s,b.c]].every(([x,z])=>
    Math.abs((b.x-a.x)*x+(b.z-a.z)*z)<stationPlacementExtent(a,x,z)+stationPlacementExtent(b,x,z)-geometryTolerance);
}
const stationCabinetPlacementBox=cabinet=>stationPlacementBox(gateRenderPose(cabinet,gatePose(cabinet)),
  [-.51,.51,-cabinetWidth/2,cabinetWidth/2]);
const stationNeedsRoom=(id,item)=>isStationPortal(stationFixtureKind(id)) || item.style==="glass";
function stationPortalPlacementFits(id,item,fixtures,cabinets=null){
  const portal=stationNeedsRoom(id,item),boxes=stationFixturePlacementBoxes(id,item);
  if(!boxes.length)return true;
  for(const [otherId,other] of Object.entries(fixtures)){
    if(otherId===id || !portal && !stationNeedsRoom(otherId,other))continue;
    if(stationFixturePlacementBoxes(otherId,other).some(otherBox=>boxes.some(box=>stationPlacementBoxesOverlap(box,otherBox))))return false;
  }
  return !portal || !(cabinets??deriveLayout(stationProposedLayout()).cabinets).some(cabinet=>
    boxes.some(box=>stationPlacementBoxesOverlap(box,stationCabinetPlacementBox(cabinet))));
}
function stationCabinetsClearPortals(next,fixtures,ids,project=stationProposedLayout()){
  const portals=Object.entries(fixtures).filter(([id,item])=>stationNeedsRoom(id,item))
    .flatMap(([id,item])=>stationFixturePlacementBoxes(id,item));
  if(!portals.length)return true;
  const {cabinets}=deriveLayout({...project,cabinets:next});
  const blocked=cabinets.some(cabinet=>ids.has(cabinet.id) &&
    portals.some(portal=>stationPlacementBoxesOverlap(portal,stationCabinetPlacementBox(cabinet))));
  byId("station-facility-status").textContent=blocked?"改札機が階段などの設備に重なります。":"";
  return !blocked;
}
function stationPortalSnapOffsets(id,item,fixtures,ignored=new Set()){
  if(!isStationPortal(stationFixtureKind(id)))return [];
  const [box]=stationFixturePlacementBoxes(id,item),offsets=[];
  const margin=Math.max(.16*stationMeters,stationSnapStep()*.58);
  for(const [otherId,other] of Object.entries(fixtures)){
    if(otherId===id || ignored.has(otherId) || !isStationPortal(stationFixtureKind(otherId)))continue;
    const [fixed]=stationFixturePlacementBoxes(otherId,other);
    if(Math.abs(box.c*fixed.c+box.s*fixed.s)<.99999)continue;
    for(const [x,z,along] of [[fixed.s,fixed.c,false],[fixed.c,-fixed.s,true]]){
      const dx=box.x-fixed.x,dz=box.z-fixed.z;
      const separation=dx*x+dz*z;
      const edge=stationPlacementExtent(box,x,z)+stationPlacementExtent(fixed,x,z);
      const cross=stationPlacementExtent(box,z,-x)+stationPlacementExtent(fixed,z,-x);
      if(Math.abs(dx*z-dz*x)>=cross-geometryTolerance || Math.abs(Math.abs(separation)-edge)>margin)continue;
      const gap=Math.sign(separation||1)*edge-separation;
      const alignMouth=!along && item.level==="below" && other.level==="below" &&
        stationHasPortalRun(stationFixtureKind(id)) && stationHasPortalRun(stationFixtureKind(otherId)) &&
        box.c*fixed.c+box.s*fixed.s>.99999;
      const mouthShift=(other.x-item.x)*fixed.c-(other.z-item.z)*fixed.s;
      if(alignMouth && Math.abs(mouthShift)<margin)
        offsets.push({x:x*gap+fixed.c*mouthShift,z:z*gap-fixed.s*mouthShift,cost:Math.abs(gap)-.001});
      offsets.push({x:x*gap,z:z*gap,cost:Math.abs(gap)+(along?.05*stationMeters:0)});
    }
  }
  return offsets.sort((a,b)=>a.cost-b.cost);
}
function snapStationPortal(id,item,fixtures){
  for(const shift of stationPortalSnapOffsets(id,item,fixtures)){
    const next={...item,x:item.x+shift.x,z:item.z+shift.z};
    if(stationPortalPlacementFits(id,next,fixtures))return next;
  }
  return item;
}

function moveStationPlanGroup(drag,point){
  const {cabinets,fixtures,start}=drag.group;
  const selected=stationPlanSelection;
  let dx=snapStationCoordinate(point.x-start.x),dz=snapStationCoordinate(point.z-start.z);
  const alignment=[...selected].flatMap(id=>{
    const item=fixtures[id];
    return item?stationPortalSnapOffsets(id,{...item,x:item.x+dx,z:item.z+dz},fixtures,selected):[];
  }).sort((a,b)=>a.cost-b.cost)[0];
  if(alignment){dx+=alignment.x;dz+=alignment.z;}
  if(drag.shift?.x===dx && drag.shift?.z===dz || !drag.recorded && !dx && !dz)return;
  const moved=cabinets.map(item=>selected.has(item.id)?{...item,x:gateX(item)+dx,offset:item.offset+dz}:item);
  const range=stationFixtureLimit*stationMeters,center=stationCenter(moved);
  const equipment=Object.fromEntries(Object.entries(fixtures).map(([id,item])=>{
    if(!selected.has(id))return [id,item];
    const x=item.x+dx,z=item.z+dz;
    return [id,{...item,x,z,side:x<0?"rx":x>0?"tx":item.side}];
  }));
  const validRow=moved.every((item,index)=>Math.abs(item.offset)<=120 && Math.abs(gateX(item))<=1.8 &&
    (!index || clearanceBetween(moved[index-1],item)>=-geometryTolerance));
  const placed=validRow && deriveLayout({...stationProposedLayout(),cabinets:moved}).cabinets;
  const valid=placed && !stationCabinetOverlap(placed) && stationCabinetsClearPortals(moved,equipment,selected) && Object.entries(equipment).every(([id,item])=>
    !selected.has(id) || Math.abs(item.x)<=range && Math.abs(item.z-center)<=range &&
    (!isStationFence(stationFixtureKind(id)) || stationFenceFits(item,placed,equipment)) &&
    stationPortalPlacementFits(id,item,equipment,placed));
  if(!valid){
    byId("station-facility-status").textContent="そこにはまとめて移動できません。";
    return;
  }
  rememberStationMovement();
  drag.shift={x:dx,z:dz};
  stationCabinetDraft=moved;
  stationFixtureDraft=equipment;
  byId("station-facility-status").textContent="";
  renderStationPlan();
}

function moveStationFixtureOnPlan(x,z,align=true){
  const current=stationFixtureForm();
  if(!current)return;
  const center=stationCenter(stationCabinetDraft),range=stationFixtureLimit*stationMeters;
  x=clamp(snapStationCoordinate(x),-range,range);
  z=clamp(snapStationCoordinate(z),center-range,center+range);
  const id=selectedStationFixture();
  const candidate={...current,x,z,side:x<0?"rx":x>0?"tx":current.side};
  const item=align?snapStationPortal(id,candidate,stationFixtureDraft):candidate;
  if(isStationFence(stationFixtureKind(selectedStationFixture())) && !stationFenceFits(item))return;
  if(!writeStationFixtureDraft(id,item))return;
  byId("station-facility-status").textContent="";
  writeStationFixturePosition(item);
  renderStationPlan();
}

function openStationLayout(opener,kind=selectedStationFixture()){
  if(document.pointerLockElement===canvas)document.exitPointerLock();
  heldKeys.clear();
  endPassengerTap();
  stationFixtureOpener=opener;
  selectPavingTool(null);
  pavingPaths=stationDecor.paths;
  for(const side of laneSides)byId("layout-floor-"+side).textContent=stationSideLabel(side)+"の床";
  byId("layout-surface").value=stationDecor.surface;
  byId("layout-surface-inside").value=stationDecor.surfaceInside;
  byId("layout-environment").value=byId("station-environment").value;
  byId("layout-ceiling").value=stationDecor.ceiling??"";
  byId("layout-paving").value=stationDecor.paving;
  stationFixtureDraft=Object.fromEntries(Object.entries(stationFixtures).map(([key,item])=>[key,{...item}]));
  stationCabinetDraft=layoutProject.cabinets.map(cabinet=>({...cabinet})).sort((a,b)=>a.offset-b.offset);
  stationDraftFrame=layoutFrame(layoutProject);
  for(const id of stationWorldFields)byId(id).value=stationWorldSize[id];
  stationSelectedCabinet=null;
  stationPlacementHistory.length=0;
  byId("station-move-row").checked=false;
  setStationPlanPan(false);
  setStationPlanSelectMode(false);
  const role=stationFixtureKind(kind)??"board";
  chooseStationFixture(stationFixtureDraft[kind]?kind:stationFixtureIds(role)[0]??role);
  byId("station-layout-editor").showModal();
  fitStationPlan();
}

function applyStationLayout(){
  const moved=stationCabinetsChanged(),world=readStationWorldDraft();
  if(moved && (stationPlacementBusy() || stationCabinetOverlap(deriveLayout(stationProposedLayout()).cabinets)))return;
  if(!world || !readDecorDraft() || !validStationPartyDoors(stationPartyDoorSets(stationFixtureDraft)) || (!decorChanged() && !stationFixtureChanged() && !moved && !stationWorldChanged(world)) ||
    (!stationPlanSelection && stationFixtureDraft[selectedStationFixture()] && !stationFixtureForm()))return;
  if(moved && !commitLayoutProject(stationProposedLayout()))return;
  for(const id of Object.keys({...stationFixtures,...stationFixtureDraft})){
    if(stationFenceStates.has(id) && JSON.stringify(stationFixtureDraft[id])!==JSON.stringify(stationFixtures[id])){
      releaseStationFenceMotion(stationFenceStates.get(id));
      stationFenceStates.delete(id);
    }
    if(!stationFixtureDraft[id])delete stationFixtures[id];
    else if(JSON.stringify(stationFixtureDraft[id])!==JSON.stringify(stationFixtures[id]))
      stationFixtures[id]=stationFixtureDraft[id];
  }
  try{localStorage.setItem(stationStorageKey,JSON.stringify(stationFixtures));}catch{}
  if(stationWorldChanged(world) || decorChanged()){
    stationDecor=decodeStationDecor(readDecorDraft());
    byId("station-environment").value=byId("layout-environment").value;
    stationWorldSize=world;
    storeSimulatorPreferences();
  }
  updateStationEquipment();
  byId("station-layout-editor").close();
  if(passenger && stationStaff.size && !stationTraffic.size)ensureStationRuntime();
}

function setStationPlanPan(enabled){
  if(enabled)selectPavingTool(null);
  stationPlanPan=enabled;
  byId("station-plan-pan").setAttribute("aria-pressed",String(enabled));
  const map=byId("station-plan");
  if(enabled)map.setAttribute("data-pan","");
  else map.removeAttribute("data-pan");
  renderStationPlan();
}
function setStationPlanSelectMode(enabled){
  if(enabled)selectPavingTool(null);
  stationPlanSelectMode=enabled;
  byId("station-plan-select").setAttribute("aria-pressed",String(enabled));
  const map=byId("station-plan");
  if(enabled)map.setAttribute("data-selecting","");
  else map.removeAttribute("data-selecting");
}
function selectStationCabinet(id){
  cancelStationPlacement();
  stationPlanSelection=null;
  stationSelectedCabinet=id;
  byId("station-facility-status").textContent="";
  renderStationPlan();
}
function removeStationFixture(){
  const id=selectedStationFixture();
  if(!stationFixtureDraft[id])return;
  const kind=stationFixtureKind(id),index=stationFixtureIds(kind).indexOf(id);
  writeStationFixtureDraft(id,null);
  const remaining=stationFixtureIds(kind);
  chooseStationFixture(remaining[Math.min(index,remaining.length-1)]??kind);
}
function setupStationLayout(){
  setupPavingTools();
  const editor=byId("station-layout-editor"), map=byId("station-plan");
  const open=byId("station-layout-open");
  const directions={KeyW:[0,-1],KeyA:[-1,0],KeyS:[0,1],KeyD:[1,0]},mapKeys=new Set();
  let panFrame=null,panTime=null;
  function moveMap(distance){
    if(!stationPlanView || stationPlanDrag)return;
    let x=0,y=0;
    for(const key of mapKeys){x+=directions[key][0];y+=directions[key][1];}
    const length=Math.hypot(x,y);
    if(!length)return;
    const delta=distance/(stationPlanView.scale*length);
    stationPlanView.centerX+=y*delta;
    stationPlanView.centerZ-=x*delta;
    renderStationPlan();
  }
  function panMap(time){
    if(!mapKeys.size){panFrame=panTime=null;return;}
    if(panTime!=null)moveMap(Math.min(40,time-panTime)*.28);
    panTime=time;
    panFrame=requestAnimationFrame(panMap);
  }
  function stopMapKeys(){
    mapKeys.clear();
    if(panFrame!=null)cancelAnimationFrame(panFrame);
    panFrame=panTime=null;
  }
  editor.addEventListener("keydown",event=>{
    if(!directions[event.code] || event.altKey || event.ctrlKey || event.metaKey ||
      event.target.closest("input,select,textarea,[contenteditable]"))return;
    event.preventDefault();
    event.stopPropagation();
    if(mapKeys.has(event.code))return;
    mapKeys.add(event.code);
    if(panFrame==null){
      moveMap(18);
      panFrame=requestAnimationFrame(panMap);
    }
  });
  window.addEventListener("keyup",event=>{
    if(mapKeys.delete(event.code) && !mapKeys.size)stopMapKeys();
  });
  window.addEventListener("blur",stopMapKeys);
  open.addEventListener("click",()=>openStationLayout(open));
  for(const id of stationWorldFields)byId(id).addEventListener("input",renderStationPlan);
  byId("station-layout-close").addEventListener("click",()=>editor.close());
  byId("station-layout-apply").addEventListener("click",applyStationLayout);
  editor.addEventListener("close",()=>{
    stopMapKeys();
    stationPlanView=null;
    stationPlanDrag=null;
    map.removeAttribute("data-dragging");
    stationFixtureOpener?.focus({preventScroll:true});
  });
  byId("station-plan-fit").addEventListener("click",fitStationPlan);
  byId("station-plan-zoom-in").addEventListener("click",()=>stationPlanZoom(1.32));
  byId("station-plan-zoom-out").addEventListener("click",()=>stationPlanZoom(1/1.32));
  byId("station-plan-pan").addEventListener("click",()=>{
    setStationPlanSelectMode(false);
    setStationPlanPan(!stationPlanPan);
  });
  byId("station-plan-select").addEventListener("click",()=>{
    cancelStationPlacement();
    setStationPlanPan(false);
    setStationPlanSelectMode(!stationPlanSelectMode);
  });
  byId("party-door-list").addEventListener("change",choosePartyDoors);
  byId("station-placement-undo").addEventListener("click",undoStationPlacement);
  map.addEventListener("wheel",event=>{
    if(stationPlanDrag)return;
    event.preventDefault();
    stationPlanZoom(Math.exp(clamp(-event.deltaY*.003,-.40,.40)),stationMapPoint(event));
  },{passive:false});
  const snap=byId("station-snap");
  try{
    const saved=localStorage.getItem(stationSnapKey);
    if(["0",".05",".10",".25",".50"].includes(saved))snap.value=saved;
  }catch{}
  snap.addEventListener("change",()=>{
    try{localStorage.setItem(stationSnapKey,snap.value);}catch{}
    renderStationPlan();
  });
  byId("station-move-row").addEventListener("change",renderStationPlan);
  byId("station-row-angle").addEventListener("change",event=>{
    const yaw=event.currentTarget.valueAsNumber;
    if(Number.isFinite(yaw)){
      if(byId("station-move-row").checked)turnStationRow(yaw);
      else turnStationSet(yaw);
    }
    else renderStationPlan();
  });
  byId("station-set-position").addEventListener("change",event=>{
    const [first]=stationCabinetGroup(stationSelectedCabinet);
    const value=event.currentTarget.valueAsNumber;
    if(first>=0 && Number.isFinite(value)){
      moveStationCabinetOnPlan(stationCabinetDraft[first].id,-value*stationMeters);
      showStationPlanPoint(gateX(stationCabinetDraft[first]),stationCabinetDraft[first].offset);
    }else renderStationPlan();
  });
  byId("station-set-depth").addEventListener("change",event=>{
    const [first]=stationCabinetGroup(stationSelectedCabinet);
    const value=event.currentTarget.valueAsNumber;
    if(first>=0 && Number.isFinite(value)){
      const cabinet=stationCabinetDraft[first];
      moveStationCabinetOnPlan(cabinet.id,cabinet.offset,value*stationMeters);
      showStationPlanPoint(gateX(stationCabinetDraft[first]),cabinet.offset);
    }else renderStationPlan();
  });
  byId("station-kind-gates").addEventListener("click",()=>{
    const id=stationSelectedCabinet??stationCabinetDraft.at(-1)?.id;
    if(id)selectStationCabinet(id);
  });
  for(const [button,direction] of [["station-set-prev",1],["station-set-next",-1]]){
    byId(button).addEventListener("click",()=>{
      const range=stationCabinetGroup(stationSelectedCabinet);
      const cabinet=stationCabinetDraft[range[direction>0?1:0]+direction];
      if(cabinet){
        selectStationCabinet(cabinet.id);
        showStationPlanPoint(gateX(cabinet),cabinet.offset);
      }
    });
  }
  byId("station-width-layout").addEventListener("click",()=>{
    if(stationFixtureChanged() || stationCabinetsChanged())return;
    const members=stationCabinetGroup(stationSelectedCabinet);
    const cabinet=stationCabinetDraft[members[0]];
    const lane=layoutLanes.find(lane=>lane.faceData.tx.cabinet.id===cabinet?.id);
    editor.close();
    byId("layout-open").click();
    if(lane)selectLayoutLane(lane.id);
  });
  for(const role of Object.keys(stationFacilities)){
    byId("station-kind-"+role).addEventListener("click",()=>chooseStationFixtureKind(role));
  }
  byId("station-fixture-prev").addEventListener("click",()=>cycleStationFixture(-1));
  byId("station-fixture-next").addEventListener("click",()=>cycleStationFixture(1));
  byId("station-fixture-add").addEventListener("click",beginStationPlacement);
  byId("station-fence-parallel").addEventListener("click",duplicateStationFence);
  byId("station-place").addEventListener("click",beginStationPlacement);
  byId("station-board-on-counter").addEventListener("click",placeStationBoardOnCounter);
  byId("station-counter-dock").addEventListener("click",dockStationCounter);
  byId("station-remove").addEventListener("click",removeStationFixture);
  for(const [field,min,max,value] of [
    ["station-glass-width",glassBooth.minWidth,glassBooth.maxWidth,glassBooth.defaultWidth],
    ["station-glass-length",glassBooth.minLength,glassBooth.maxLength,glassBooth.defaultLength],
  ]){
    const control=byId(field);
    control.min=String(min);
    control.max=String(max);
    control.value=String(value);
    control.addEventListener("input",()=>{
      const preview=stationFixtureDraft[selectedStationFixture()]?stationFixtureForm():null;
      renderStationPlan({preview});
    });
    control.addEventListener("change",adjustFixture);
  }
  byId("station-counter-style").addEventListener("change",()=>{
    if(byId("station-counter-style").value!=="glass")return;
    byId("station-counter-gap").value="0.05";
    byId("station-fixture-angle").value=byId("station-counter-end").value==="left"?"90":"270";
    const id=selectedStationFixture(),item=stationFixtureForm();
    if(item && stationFixtureDraft[id] && !stationPortalPlacementFits(id,item,stationFixtureDraft))dockStationCounter();
  });
  function adjustFixture(){
    if(stationFixtureDraft[selectedStationFixture()] && stationFixtureForm())placeStationFixture();
    else renderStationPlan();
  }
  for(const id of [...stationFixturePositionFields,"office-rear","office-left","office-right","office-doors","station-board-height","station-board-pitch","station-counter-style","station-counter-clerk",
    "station-counter-clerks","station-counter-staffed","station-counter-gate","station-console-offset","station-fence-length","station-door-opening","station-door-angle","station-staff-gaze","station-staff-strictness","station-staff-patrol",
    "station-portal-level","station-escalator-direction","station-escalator-standing"]){
    byId(id).addEventListener("change",adjustFixture);
  }
  for(const [id,delta] of [["station-turn-left",15],["station-turn-right",-15]]){
    byId(id).addEventListener("click",()=>{
      const field=byId("station-fixture-angle");
      const glazed=stationFixtureKind(selectedStationFixture())==="counter" && byId("station-counter-style").value==="glass";
      field.value=String(normalizeStationYaw((Number(field.value)||0)+(glazed?180:delta)));
      adjustFixture();
    });
  }
  map.addEventListener("pointerdown",event=>{
    if(![0,1].includes(event.button) || stationPlanDrag)return;
    const point=stationMapPoint(event);
    if(!point)return;
    const explicitPan=event.button===1 || stationPlanPan;
    if(pavingTool && !explicitPan){
      event.preventDefault();
      const wasStart=pavingStart;
      placePaving(point);
      if(!wasStart && pavingStart){
        stationPlanDrag={paving:true,id:event.pointerId,x:event.clientX,y:event.clientY};
        map.setPointerCapture(event.pointerId);
      }
      return;
    }
    if(stationPendingPlacement && !explicitPan){
      event.preventDefault();
      addStationFixture(point);
      return;
    }
    const consoleId=event.target.closest("[data-station-console]")?.dataset.stationConsole;
    const marker=event.target.closest("[data-fixture]")?.dataset.fixture;
    const rotate=event.target.closest("[data-plan-rotate]")?.dataset.planRotate;
    const fenceEnd=Number(event.target.closest("[data-fence-end]")?.dataset.fenceEnd)||0;
    const machine=event.target.closest("[data-cabinet],[data-passage]");
    const cabinet=machine?.dataset.cabinet??machine?.dataset.passage;
    const drag={id:event.pointerId,x:event.clientX,y:event.clientY};
    const handle=event.target.closest("[data-world-handle]");
    if(handle && !explicitPan){
      const world=Number(handle.dataset.worldHandle);
      const {cabinets,lanes}=deriveLayout(stationProposedLayout());
      const bounds=stationWorldBounds(cabinets,lanes,stationFixtureDraft,readStationWorldDraft()??stationWorldSize);
      const range=layoutBounds(cabinets,lanes);
      const start=world<2?bounds.depth-Math.max(0,...cabinets.map(c=>Math.abs(gateLocalPoint(c,0,0).x))):
        Math.abs(bounds.lateral[world-2]-range[world-2]);
      Object.assign(drag,{world,start:start/stationMeters,mapX:point.x,mapY:point.y});
    }else if(!explicitPan && (event.shiftKey || stationPlanSelectMode)){
      const {width,top,bottom}=stationPlanSize;
      Object.assign(drag,{marquee:true,
        start:{x:clamp(point.x,0,width),y:clamp(point.y,top,bottom)},marker,cabinet});
    }else if(explicitPan || !marker && !cabinet && !rotate){
      Object.assign(drag,{pan:true,empty:event.button===0 && !marker && !cabinet && !rotate && !handle,mapX:point.x,mapY:point.y,centerX:stationPlanView.centerX,centerZ:stationPlanView.centerZ});
    }else if(stationPlanSelection?.has(marker??cabinet)){
      drag.group={cabinets:stationCabinetDraft,fixtures:stationFixtureDraft,start:stationPlanLocalPoint(point)};
    }else if(rotate){
      const id=selectedStationFixture(),fixture=stationFixtureDraft[id],row=rotate==="row",set=rotate==="set";
      const range=set?stationCabinetGroup(stationSelectedCabinet):null;
      const pivot=row?stationRowPivot():set?stationRowPivot(range):fixture;
      const worldPivot=stationPlanDisplayPoint(pivot.x,pivot.z);
      drag.rotate={kind:rotate,worldPivot,pivot,frame:stationDraftFrame,fixtures:stationFixtureDraft,id,fixture,range,
        angle:row?stationDraftFrame.yaw:set?stationDraftFrame.yaw+cabinetYaw(stationCabinetDraft[range[0]]):fixture.yaw,
        bearing:Math.atan2(point.x-worldPivot[0],point.y-worldPivot[1])*180/Math.PI};
    }else{
      if(!marker && !cabinet)return;
      let position;
      if(cabinet){
        const selected=deriveLayout(stationProposedLayout()).cabinets.find(item=>item.id===cabinet);
        const center=gateLocalPoint(selected,0,0);
        drag.setShift={x:center.x-gateX(selected),z:center.z-selected.offset};
        position=stationPlanDisplayPoint(center.x,center.z);
        selectStationCabinet(cabinet);
      }else{
        chooseStationFixture(marker);
        const fixture=stationFixtureDraft[marker];
        if(consoleId){
          const [x,,z]=stationFixturePoint(fixture,[-.19,0,fixture.consoleOffset??0].map(value=>value*stationMeters));
          position=stationPlanDisplayPoint(x,z);
          drag.console=consoleId;
        }else if(fenceEnd && isStationFence(stationFixtureKind(marker))){
          const half=fixture.length*stationMeters/2;
          const [x,,z]=stationFixturePoint(fixture,[0,0,-fenceEnd*half]);
          const [movingX,,movingZ]=stationFixturePoint(fixture,[0,0,fenceEnd*half]);
          position=stationPlanDisplayPoint(movingX,movingZ);
          drag.resize={fixture,id:marker,end:fenceEnd,anchor:{x,z}};
        }else position=stationPlanDisplayPoint(fixture.x,fixture.z);
      }
      const [x,y]=position;
      Object.assign(drag,{cabinet,dx:x-point.x,dy:y-point.y});
    }
    event.preventDefault();
    stationPlanDrag=drag;
    map.focus({preventScroll:true});
    map.setPointerCapture(event.pointerId);
  });
  map.addEventListener("pointermove",event=>{
    if(pavingStart){
      const end=stationMapPoint(event);
      if(end)map.querySelector("#paving-preview")?.setAttribute("d",`M${stationPlanPoint(...pavingStart).join(",")}L${stationPlanPoint(...snapPaving(end)).join(",")}`);
    }
    if(stationPlanDrag?.paving)return;
    const drag=stationPlanDrag;
    if(!drag || drag.id!==event.pointerId)return;
    if(!map.hasAttribute("data-dragging") && Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<4)return;
    map.setAttribute("data-dragging","");
    placeStationPlanPoint(event,drag);
  });
  for(const type of ["pointerup","pointercancel","lostpointercapture"]){
    map.addEventListener(type,event=>{
      if(stationPlanDrag?.id!==event.pointerId)return;
      const drag=stationPlanDrag;
      if(drag.paving){
        stationPlanDrag=null;
        if(type==="pointerup" && pavingStart && Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>5)placePaving(stationMapPoint(event));
        return;
      }
      const moved=drag.box || map.hasAttribute("data-dragging") || Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>=4;
      if(type==="pointerup" && moved)placeStationPlanPoint(event,drag);
      stationPlanDrag=null;
      map.removeAttribute("data-dragging");
      if(type==="pointerup" && drag.empty && !moved)setStationPlanSelection(new Set());
      if(!drag.marquee)return;
      map.querySelector("[data-plan-marquee]")?.remove();
      if(type!=="pointerup")return;
      setStationPlanSelectMode(false);
      if(drag.box)selectStationPlanRect(map,drag.box);
      else if(drag.marker)chooseStationFixture(drag.marker);
      else if(drag.cabinet)selectStationCabinet(drag.cabinet);
      else setStationPlanSelection(new Set());
    });
  }
  editor.addEventListener("close",cancelStationPlacement);
  editor.addEventListener("cancel",event=>{
    if(pavingTool){event.preventDefault();selectPavingTool(null);renderStationPlan();return;}
    if(stationPendingPlacement){
      event.preventDefault();
      cancelStationPlacement();
    }else if(stationPlanSelectMode || currentStationPlanSelection().size){
      event.preventDefault();
      setStationPlanSelectMode(false);
      setStationPlanSelection(new Set());
    }
  });
  map.addEventListener("keydown",event=>{
    if((event.metaKey || event.ctrlKey) && event.key.toLowerCase()==="z"){
      event.preventDefault();
      event.stopPropagation();
      undoStationPlacement();
      return;
    }
    if(event.key==="Delete" && !stationSelectedCabinet && !stationPlanSelection){
      event.preventDefault();
      event.stopPropagation();
      removeStationFixture();
      return;
    }
    const direction={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,1],ArrowRight:[0,-1]}[event.key];
    if(!direction || stationPlanSelection)return;
    event.preventDefault();
    event.stopPropagation();
    const step=event.shiftKey?Math.max(.5*stationMeters,stationSnapStep()):stationSnapStep()||.1*stationMeters;
    if(stationSelectedCabinet){
      const cabinet=stationCabinetDraft.find(item=>item.id===stationSelectedCabinet);
      moveStationCabinetOnPlan(cabinet.id,cabinet.offset+direction[1]*step,gateX(cabinet)+direction[0]*step);
    }else{
      const current=stationFixtureDraft[selectedStationFixture()];
      if(current)moveStationFixtureOnPlan(current.x+direction[0]*step,current.z+direction[1]*step,false);
    }
  });
  updateStationEquipment(Object.keys(stationFixtures).length>0);
}

const normalizeStationYaw=yaw=>((yaw%360)+360)%360;
const stationFixtureAngle=item=>item.yaw*Math.PI/180;
