const simulatorSettingsFormat="gate-simulator-settings-v1";
const simulatorModel=shinkansenOperator==="east"?"eg30":shinkansenOperator==="central"?"eg7000":"eg40";
const stationManualRateIds=["station-entry-rate","station-exit-rate","station-ticket-rate","station-pass-rate","station-error-rate"];
const settingsFieldIds=[
  "view-mode","sensor-positions","sensor-beams","through","reflective","detection-show-signals","detection-show-tracks",
  "station-season","station-mix-enabled",...Array.from({length:12},(_,i)=>"station-share-"+i),
  "station-environment","station-gate-type","station-clock","station-day","station-clock-time","station-reset-policy","station-crossing-policy",
  "station-snap","station-scenario","station-wave-enabled","station-wave-interval","station-wave-count",
  "station-world-depth","station-world-margin","station-staff-uniform","station-group-enabled","station-group-side",
  "station-group-type","station-group-count","station-group-leaders",
  "passenger-entry","passenger-height","passenger-fare","passenger-clothing","passenger-posture","follower-gap",
  "magnetic-kind","magnetic-count","magnetic-entry-record","magnetic-face","magnetic-shortfall",
  "card-id","card-response","card-amount","shinkansen-test-fare","beep-frequency","beep-enabled",
  "height-rule","reflect-model","reflect-axes","beam-choice","reflect-min","reflect-max","reflect-split",
  "object-on","object-x","object-z","object-height","object-transmission","object-reflectance","object-gloss",
  "object-rotation","object-tilt","replay-rate",
  ...Array.from(byId("settings-panel-inspect").querySelectorAll?.("select[id], input[id]")??[],field=>field.id),
].filter(id=>byId(id));
const readSettingsField=field=>field.type==="checkbox"?field.checked:field.value;
const readSettingsOption=id=>stationWorldSize[id]??readSettingsField(byId(id));
const settingsRecord=value=>value!==null && typeof value==="object" && !Array.isArray(value);
const simulatorPreferencesKey=simulatorModel+"-simulator-preferences-v1";
const preferenceFields=settingsFieldIds.filter(id=>!laneOpticalFields.includes(id));
function storeSimulatorPreferences(){
  const options={};
  for(const id of preferenceFields){
    try{options[id]=validateSettingsField(id,readSettingsOption(id));}catch{}
  }
  const rates=stationProfile?.custom || !stationCustomSettings?
    stationManualRateIds.map(id=>byId(id).value):stationCustomSettings;
  try{localStorage.setItem(simulatorPreferencesKey,JSON.stringify({options,rates,decor:stationDecor}));}catch{}
}
function restoreSimulatorPreferences(){
  let saved;
  try{saved=JSON.parse(localStorage.getItem(simulatorPreferencesKey));}catch{}
  try{stationDecor=decodeStationDecor(saved?.decor);}catch{}
  const options=settingsRecord(saved?.options)?saved.options:{};
  const legacyKeys={"station-reset-policy":stationResetPolicyKey,"station-crossing-policy":stationCrossingPolicyKey,
    "station-wave-enabled":"station-wave-enabled","station-wave-interval":"station-wave-interval",
    "station-wave-count":"station-wave-count"};
  for(const id of preferenceFields){
    const field=byId(id);
    try{
      let value=options[id];
      if(value===undefined && legacyKeys[id]){
        const previous=localStorage.getItem(legacyKeys[id]);
        if(previous!=null)value=field.type==="checkbox"?previous==="true":previous;
      }
      if(value===undefined)continue;
      value=validateSettingsField(id,value);
      if(field.type==="checkbox")field.checked=value;
      else field.value=value;
    }catch{}
  }
  stationWorldSize=readStationWorldDraft()??stationWorldSize;
  if(Array.isArray(saved?.rates) && saved.rates.length===stationManualRateIds.length){
    stationCustomSettings=stationManualRateIds.map((id,index)=>{
      const field=byId(id);
      try{field.value=validateSettingsField(id,saved.rates[index]);}catch{}
      return field.value;
    });
  }
}
function setupSimulatorPreferences(){
  const save=event=>{
    const id=event.target?.id;
    if(!stationWorldFields.includes(id) && (preferenceFields.includes(id) || stationManualRateIds.includes(id)))
      storeSimulatorPreferences();
  };
  document.addEventListener("change",save);
  document.addEventListener("input",event=>{
    if(stationManualRateIds.includes(event.target?.id))save(event);
  });
}
function settingsFailed(name){
  throw new Error("設定ファイルの「"+name+"」に不正な値があります。");
}
function validateSettingsField(id,value){
  const field=byId(id);
  if(field.type==="checkbox"){
    if(typeof value!=="boolean")settingsFailed(id);
  }else if(field.tagName==="SELECT"){
    if(typeof value!=="string" || !Array.from(field.options).some(option=>option.value===value))settingsFailed(id);
  }else if(field.type==="number" || field.type==="range"){
    if((id==="station-world-depth" || id==="station-world-margin") && value==="")return value;
    if(typeof value!=="string" || value.trim()==="" || !Number.isFinite(Number(value)) ||
      field.min!=="" && Number(value)<Number(field.min) || field.max!=="" && Number(value)>Number(field.max))settingsFailed(id);
  }else if(field.type==="time" &&
    (typeof value!=="string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)))settingsFailed(id);
  return value;
}
function settingsCamera({azimuth,elevation,distance,center=null,eyeBlend=0}={}){
  if(![azimuth,elevation,distance].every(Number.isFinite) || distance<=0 || distance>500 ||
    Math.abs(elevation)>Math.PI || !Number.isFinite(eyeBlend) || eyeBlend<0 || eyeBlend>1 ||
    center!==null && (!Array.isArray(center) || center.length!==3 ||
      !center.every(value=>Number.isFinite(value))))settingsFailed("カメラ");
  if(Math.abs(elevation)>overviewPitchLimit){
    azimuth+=Math.PI;
    elevation=Math.sign(elevation)*(Math.PI-Math.abs(elevation));
  }
  return {azimuth,elevation,distance,center:center?.slice()??null,eyeBlend};
}
function readOpticalSettings(input){
  if(!settingsRecord(input) || !settingsRecord(input.overrides))settingsFailed("反射センサ");
  const settings=(values,partial=false)=>{
    if(!settingsRecord(values))settingsFailed("反射センサ");
    return Object.fromEntries(fieldNames.filter(id=>!partial || Object.hasOwn(values,id)).map(id=>{
      if(!Number.isFinite(values[id]))settingsFailed(id);
      validateSettingsField(id,String(values[id]));
      return [id,values[id]];
    }));
  };
  const overrides={};
  for(const [id,values] of Object.entries(input.overrides)){
    if(!reflectiveBeams.some(beam=>beam.id===id))settingsFailed("反射センサ");
    overrides[id]=settings(values,true);
  }
  return {common:settings(input.common),overrides};
}
function readLaneOptics(input={}){
  if(!settingsRecord(input))settingsFailed("通路別センサ設定");
  return Object.fromEntries(Object.entries(input).map(([id,record])=>{
    if(!pairIdPattern.test(id) || !settingsRecord(record?.controls) || !settingsRecord(record?.profiles))
      settingsFailed("通路別センサ設定");
    const controls=Object.fromEntries(laneOpticalFields.filter(key=>Object.hasOwn(record.controls,key))
      .map(key=>[key,validateSettingsField(key,record.controls[key])]));
    const profiles=Object.fromEntries(["legacy","standard","wide"].filter(key=>Object.hasOwn(record.profiles,key))
      .map(key=>[key,readOpticalSettings(record.profiles[key])]));
    return [id,{controls,profiles}];
  }));
}
function readSettingsSound(input){
  if(!settingsRecord(input) || !settingsRecord(input.lanes) || !settingsRecord(input.ticket))settingsFailed("音量・音声");
  const volume=value=>{
    if(!Number.isFinite(value) || value<0 || value>100)settingsFailed("音量");
    return value;
  };
  const voice=value=>{
    if(!["off","female","male"].includes(value))settingsFailed("きっぷ取出し案内");
    return value;
  };
  const lanes={};
  for(const [id,settings] of Object.entries(input.lanes)){
    if(!pairIdPattern.test(id) || !settingsRecord(settings))settingsFailed("号機ごとの音量・音声");
    const entry={};
    if(settings.volume!=null)entry.volume=volume(settings.volume);
    for(const side of laneSides)if(settings[side]!=null)entry[side]=voice(settings[side]);
    lanes[id]=entry;
  }
  return {volume:volume(input.volume),monitorVolume:volume(input.monitorVolume),
    ticket:Object.fromEntries(laneSides.map(side=>[side,voice(input.ticket[side])])),lanes};
}
function readSettingsCards(input){
  if(!settingsRecord(input))settingsFailed("ICカード");
  return Object.fromEntries(Object.keys(initialCards()).map(id=>{
    const card=input[id];
    if(!settingsRecord(card) || typeof card.inside!=="boolean" ||
      !Number.isInteger(card.balance) || card.balance<0 || card.balance>maxSfBalance ||
      !balanceModes.includes(card.balanceMode) || !Array.isArray(card.history))settingsFailed("ICカード "+id);
    const history=card.history.slice(-12).map(entry=>{
      if(!settingsRecord(entry) || typeof entry.direction!=="string")settingsFailed("ICカード履歴");
      const {direction,at,response,debit,charge,product,balance,balanceMode}=entry;
      if((at!=null && (typeof at!=="string" || !Number.isFinite(Date.parse(at)))) ||
        [debit,charge,balance].some(value=>value!=null&&!Number.isFinite(value)))settingsFailed("ICカード履歴");
      return {direction,at,response,debit,charge,product,balance,balanceMode};
    });
    return [id,{inside:card.inside,balance:card.balance,balanceMode:card.balanceMode,history,
      transferSide:laneSides.includes(card.transferSide)?card.transferSide:null,
      conventionalInside:card.conventionalInside===true,
      shinkansenProduct:Object.hasOwn(shinkansenProducts,card.shinkansenProduct)?card.shinkansenProduct:"none",
      shinkansenEntryProduct:Object.hasOwn(shinkansenProducts,card.shinkansenEntryProduct)?card.shinkansenEntryProduct:null}];
  }));
}
function exportSimulatorSettings(){
  const options=Object.fromEntries(settingsFieldIds.map(id=>[id,opticalDefaults?.[id]??readSettingsOption(id)]));
  return {decor:decodeStationDecor(stationDecor),layout:JSON.parse(encodeLayout(layoutProject)),facilities:JSON.parse(JSON.stringify(stationFixtures)),
    options,rates:stationProfile?.custom || !stationCustomSettings?
      stationManualRateIds.map(id=>byId(id).value):[...stationCustomSettings],
    reflection:JSON.parse(JSON.stringify({legacy:legacyReflection,...reflectionByWidth,lanes:laneOptics})),
    audio:JSON.parse(JSON.stringify(gateSoundSettings)),cards:JSON.parse(JSON.stringify(cards)),
    view:{...fixedView,center:fixedView.center?.slice()??null},lane:selectedLane().id,detectionLane:byId("detection-lane").value||null,
    objectLane:testObjectLaneId,
    ...(observedEg40Monitor?{monitorResetEnabled}:{})};
}
function prepareSimulatorSettings(input){
  if(!settingsRecord(input) || !settingsRecord(input.options) || !settingsRecord(input.facilities) ||
    !settingsRecord(input.reflection) || !Array.isArray(input.rates) || input.rates.length!==stationManualRateIds.length)
    settingsFailed("機種別設定");
  const layout=decodeLayout(JSON.stringify(input.layout),false);
  const fixtures=decodeStationFixtures(input.facilities,true);
  if(!validStationPartyDoors(stationPartyDoorSets(fixtures)))settingsFailed("団体用の扉");
  const options=Object.fromEntries(settingsFieldIds.map(id=>[id,validateSettingsField(id,
    Object.hasOwn(input.options,id)?input.options[id]:readSettingsOption(id))]));
  const rates=stationManualRateIds.map((id,index)=>validateSettingsField(id,input.rates[index]));
  const reflection=Object.fromEntries(["legacy","standard","wide"].map(key=>[key,readOpticalSettings(input.reflection[key])]));
  reflection.lanes=readLaneOptics(input.reflection.lanes);
  for(const key of ["lane","detectionLane","objectLane"]){
    if(input[key]!=null && input[key]!=="active" && !pairIdPattern.test(input[key]))settingsFailed("表示通路");
  }
  if(input.monitorResetEnabled!=null && typeof input.monitorResetEnabled!=="boolean")settingsFailed("リセットボタン");
  return {layout,fixtures,options,rates,reflection,decor:decodeStationDecor(input.decor),audio:readSettingsSound(input.audio),
    cards:readSettingsCards(input.cards),view:settingsCamera(input.view),lane:input.lane,detectionLane:input.detectionLane,
    objectLane:input.objectLane,
    monitorResetEnabled:input.monitorResetEnabled===true};
}
const simulatorSettingsBusy=()=>stationPlacementBusy() || replay.view || replay.recording ||
  layoutLanes.some(lane=>lane.reset || lane.ticketHandler);
function applySimulatorSettings(data){
  if(simulatorSettingsBusy() || !commitLayoutProject(data.layout))return false;
  resetLayoutDraft();
  monitorRouteDraft.clear();
  monitorResetEnabled=data.monitorResetEnabled;
  for(const staff of stationStaff.values())releaseStationStaff(staff);
  stationStaff.clear();
  stationFenceStates.clear();
  stationGates.clear();
  for(const id of Object.keys(stationFixtures))delete stationFixtures[id];
  Object.assign(stationFixtures,data.fixtures);
  stationDecor=data.decor;
  try{localStorage.setItem(stationStorageKey,JSON.stringify(stationFixtures));}catch{}
  for(const [id,value] of Object.entries(data.options)){
    const field=byId(id);
    if(field.type==="checkbox")field.checked=value;
    else field.value=value;
  }
  stationWorldSize=readStationWorldDraft()??stationWorldSize;
  stationProfile=null;
  stationCustomSettings=[...data.rates];
  stationManualRateIds.forEach((id,index)=>{byId(id).value=data.rates[index];});
  Object.assign(legacyReflection,data.reflection.legacy);
  for(const width of ["standard","wide"])Object.assign(reflectionByWidth[width],data.reflection[width]);
  laneOptics=data.reflection.lanes;
  opticalDefaults=opticalControlLane=null;
  Object.assign(gateSoundSettings,data.audio);
  byId("gate-volume").value=gateSoundSettings.volume;
  byId("monitor-volume").value=gateSoundSettings.monitorVolume;
  for(const side of laneSides){
    const field=byId("ticket-voice-common-"+side);
    if(field)field.value=gateSoundSettings.ticket[side];
  }
  cards=data.cards;
  saveCards();
  saveSoundSettings();
  updateStationGateType();
  updateStationProfile();
  const index=layoutLanes.findIndex(lane=>lane.id===data.lane);
  if(index>=0)chooseLane(index);
  switchOpticalControls(selectedLane());
  testObjectLaneId=data.objectLane??(data.options["object-on"]?selectedLane().id:null);
  updateStationEquipment();
  Object.assign(fixedView,data.view);
  byId("sensor-beam-types").disabled=!byId("sensor-beams").checked;
  byId("magnetic-shortfall-field").hidden=byId("magnetic-kind").value!=="short";
  updateCardDisplay();
  syncControlAvailability();
  applyStandby(true);
  syncMagneticShutters();
  refreshOpticalMode();
  populateReflective();
  refreshReflectiveSettings();
  saveOpticalSettings();
  const detectionPicker=syncDetectionLaneOptions();
  detectionPicker.value=Array.from(detectionPicker.options).some(option=>option.value===data.detectionLane)?data.detectionLane:"";
  renderDetectionMonitor();
  updateStationStatus();
  storeSimulatorPreferences();
  return true;
}
window.simulatorSettings={export:exportSimulatorSettings,prepare:prepareSimulatorSettings,apply:applySimulatorSettings,busy:simulatorSettingsBusy};

function saveSimulatorSettingsFile(payload){
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}));
  link.download="改札機シミュレータ設定.json";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
if(window===window.parent){
  let resultTimer;
  const controls=byId("standalone-settings"), input=byId("settings-file"), status=byId("settings-file-status");
  controls.hidden=false;
  byId("settings-export").addEventListener("click",()=>saveSimulatorSettingsFile({format:simulatorSettingsFormat,
    selectedModel:simulatorModel,models:{[simulatorModel]:exportSimulatorSettings()}}));
  byId("settings-import").addEventListener("click",()=>input.click());
  input.addEventListener("change",async()=>{
    if(!input.files.length)return;
    clearTimeout(resultTimer);
    status.hidden=false;
    try{
      if(input.files[0].size>2_000_000)throw new Error("設定ファイルが大きすぎます。");
      const file=JSON.parse(await input.files[0].text());
      if(file?.format!==simulatorSettingsFormat || !file.models?.[simulatorModel])
        throw new Error("この機種を含む全体設定のJSONを選んでください。");
      if(!applySimulatorSettings(prepareSimulatorSettings(file.models[simulatorModel])))
        throw new Error("旅客操作・駅運用・録画などを終了してから読み込んでください。");
      status.textContent="設定を読み込みました。";
      resultTimer=setTimeout(()=>{status.hidden=true;status.textContent="";},3000);
    }catch(error){status.textContent=error.message;}
    finally{input.value="";}
  });
}
