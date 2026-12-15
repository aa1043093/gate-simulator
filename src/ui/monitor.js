const monitorDate = new Intl.DateTimeFormat("ja-JP", {
  timeZone:"Asia/Tokyo", year:"numeric", month:"numeric", day:"numeric", weekday:"short",
  hour:"2-digit", minute:"2-digit", hourCycle:"h23"
});
let monitorReady=false;
let monitorEdit=false;
let monitorClockTimer;
let monitorPipWindow=null,monitorPipContent=null,monitorPipSwitching=false;
let monitorAlarmAudio=null;
const observedEg40Monitor=!model.extras.station_shinkansen;
const monitorRouteDraft=new Map();
let monitorResetEnabled=false;
const monitorEg40Played=new WeakSet();
const monitorEg40Clips=new Set();
const monitorElement=id=>monitorPipWindow?.document.getElementById(id)??byId(id);
const monitorIsModal=()=>byId("gate-monitor").open && !byId("gate-monitor").hasAttribute("data-pip");

function monitorCell(container){
  const cell=document.createElement("div");
  cell.className="gate-monitor-cell";
  container.append(cell);
  return cell;
}

function monitorNumber(cell,number){
  const label=document.createElement("span");
  label.className="gate-monitor-num";
  label.textContent=number;
  cell.append(label);
}

function buildMonitorColumns(get=monitorElement,interactive=true){
  const identify=(element,id)=>interactive?element.id=id:element.setAttribute("data-monitor-field",id);
  if(interactive)for(const id of monitorRouteDraft.keys()){
    if(!layoutLanes.some(lane=>lane.id===id))monitorRouteDraft.delete(id);
  }
  const rows=["monitor-alerts","monitor-routes","monitor-resets"];
  for(const id of rows)get(id).replaceChildren();
  for(const [index,lane] of [...layoutLanes.entries()].reverse()){
    const number=laneNumber(lane);
    const alertCell=monitorCell(get("monitor-alerts"));
    const routeCell=monitorCell(get("monitor-routes"));
    const resetCell=monitorCell(get("monitor-resets"));
    monitorNumber(alertCell,number);
    monitorNumber(routeCell,number);
    const alert=document.createElement("span");
    alert.className="gate-monitor-status";
    identify(alert,"monitor-alert-"+number);
    alertCell.append(alert);
    const route=document.createElement("button");
    route.type="button";
    identify(route,"monitor-route-"+number);
    route.className="gate-monitor-direction";
    route.textContent=laneModeLabel(lane);
    route.setAttribute("data-mode",lane.valid?lane.mode:"stop");
    route.setAttribute("aria-label",number+"号機 "+route.textContent);
    route.disabled=true;
    routeCell.append(route);
    const reset=document.createElement("button");
    reset.type="button";
    identify(reset,"monitor-reset-"+number);
    reset.className="gate-monitor-reset";
    reset.textContent=number;
    reset.setAttribute("aria-label",number+"号機をリセット");
    resetCell.append(reset);
    if(interactive){
      route.addEventListener("click",()=>changeMonitorRoute(index));
      reset.addEventListener("click",()=>{
        if(!observedEg40Monitor || monitorResetEnabled)resetGateLane(layoutLanes[index],"監視盤");
      });
    }
  }
  if(observedEg40Monitor){
    const count=Math.max(8,layoutLanes.length);
    const board=get("monitor-board");
    board.style.setProperty("--monitor-columns",count);
    board.style.setProperty("--monitor-column-gap",Math.min(1.65,13.2/count)+"cqw");
    for(let index=layoutLanes.length;index<count;index++)for(const id of rows){
      const cell=monitorCell(get(id));
      cell.setAttribute("data-unassigned","");
      cell.setAttribute("aria-hidden","true");
      if(id!=="monitor-resets")monitorNumber(cell,"\u00a0");
      const empty=document.createElement("span");
      empty.className="gate-monitor-empty";
      cell.append(empty);
    }
  }
}

let monitorClockMinute=null,monitorClockText="";
function monitorClockReading(now){
  const specified=byId("station-clock").value==="specified" && stationProfile;
  if(specified)return {text:stationDays[specified.day]+"曜日 "+specified.clock,dateTime:specified.clock};
  const minute=Math.floor(now.getTime()/60000);
  if(minute!==monitorClockMinute){
    monitorClockMinute=minute;
    const parts=Object.fromEntries(monitorDate.formatToParts(now).map(({type,value})=>[type,value]));
    monitorClockText=parts.year+"/"+parts.month+"/"+parts.day+"("+parts.weekday+") "+parts.hour+":"+parts.minute;
  }
  return {text:monitorClockText,dateTime:now.toISOString()};
}

function updateMonitorClock(){
  clearTimeout(monitorClockTimer);
  const showingPanel=byId("gate-monitor").open || monitorPipWindow;
  if(!showingPanel && !stationFixtures.board)return;
  const now=new Date();
  if(showingPanel){
    const clock=monitorElement("monitor-clock");
    const reading=monitorClockReading(now);
    clock.textContent=reading.text;
    clock.dateTime=reading.dateTime;
  }
  if(stationFixtures.board)schedule();
  monitorClockTimer=setTimeout(updateMonitorClock,60000-now.getTime()%60000);
}

const monitorShownAlarms=new WeakSet();
const monitorShownUnfinished=new WeakSet();
function monitorSensorError(lane){
  const alarm=lane.unpaidAlarm;
  if(!alarm || lane.reset)return null;
  if(!monitorShownAlarms.has(alarm) && (alarm.breached ||
    (!alarm.held && !oppositeCreditEntry(lane) && !ticketTransportBusy(lane))))monitorShownAlarms.add(alarm);
  return monitorShownAlarms.has(alarm)?alarm:null;
}

function monitorGateError(lane){
  const alarm=monitorSensorError(lane);
  return !!alarm && alarm.silentUntil==null && !alarm.afterUnfinished && (alarm.kind==="no-ticket" || alarm.breached);
}

const monitorAlarmPatterns=new WeakMap();
function monitorAlarmPattern(context,intervals){
  const clip=recordingBuffer(context,"monitor-alarm");
  if(!intervals)return {buffer:clip,loopStart:0};
  const cached=monitorAlarmPatterns.get(context);
  if(cached)return cached;
  const rate=clip.sampleRate,samples=clip.getChannelData(0);
  const second=Math.round(intervals[0]*rate);
  const period=second+Math.round(intervals[1]*rate);
  // Render the cadence in audio frames. When clips overlap the next set,
  // start with the correct buildup before looping the steady-state set.
  const warmCycles=Math.max(0,Math.ceil((second+samples.length)/period)-1);
  const buffer=context.createBuffer(1,(warmCycles+1)*period,rate);
  const mixed=buffer.getChannelData(0);
  for(let start=0;start<mixed.length;start+=period){
    for(const offset of [start,start+second]){
      const count=Math.min(samples.length,mixed.length-offset);
      for(let frame=0;frame<count;frame++)mixed[offset+frame]+=samples[frame];
    }
  }
  const pattern={buffer,loopStart:warmCycles*period/rate};
  monitorAlarmPatterns.set(context,pattern);
  return pattern;
}

function syncEg40MonitorAlarm(context,board,position){
  const audible=!!board && byId("beep-enabled").checked;
  const enabled=audible && isOperating();
  for(const playback of monitorEg40Clips){
    if(!audible || playback.context!==context){
      monitorEg40Clips.delete(playback);
      playback.source.stop();
    }else if(playback.board!==board)moveMonitorAlarm(playback,context,board,position);
  }
  for(const lane of layoutLanes){
    if(!lane.valid || lane.reset)continue;
    const alarm=monitorSensorError(lane);
    if(alarm?.kind!=="no-ticket" || alarm.afterUnfinished || monitorEg40Played.has(alarm))continue;
    if(enabled && context?.state!=="running")continue;
    monitorEg40Played.add(alarm);
    if(!enabled)continue;
    const source=context.createBufferSource();
    source.buffer=recordingBuffer(context,"monitor-alarm");
    const speaker=connectSpatialSound(context,source,position,soundVolume(null));
    const playback={source,context,board,speaker};
    monitorEg40Clips.add(playback);
    source.onended=()=>monitorEg40Clips.delete(playback);
    startGateSource(context,source);
  }
}

function moveMonitorAlarm(playing,context,board,position){
  if(playing.speaker && position)positionSound(playing.speaker,position);
  else{
    playing.source.disconnect();
    playing.speaker?.disconnect();
    playing.source.volumeGain.disconnect();
    playing.speaker=connectSpatialSound(context,playing.source,position,soundVolume(null));
  }
  playing.board=board;
}

function syncMonitorAlarm(){
  if(!monitorReady || !recordings["monitor-alarm"])return;
  const context=chimeContext;
  const board=stationFixtures.board;
  const position=board?stationMonitorSpeakerPoint(board):null;
  if(observedEg40Monitor){syncEg40MonitorAlarm(context,board,position);return;}
  const intervals=model.extras.monitor_alarm_intervals;
  const sounding=!!board && byId("beep-enabled").checked && isOperating() &&
    layoutLanes.some(lane=>lane.valid && !lane.reset && monitorGateError(lane));
  const playing=monitorAlarmAudio;
  if(playing && (!sounding || playing.context!==context)){
    monitorAlarmAudio=null;
    playing.source.stop();
  }
  if(!sounding || context?.state!=="running")return;
  if(playing && monitorAlarmAudio){
    if(playing.board!==board)moveMonitorAlarm(playing,context,board,position);
    return;
  }
  const source=context.createBufferSource();
  const pattern=monitorAlarmPattern(context,intervals);
  source.buffer=pattern.buffer;
  source.loop=true;
  source.loopStart=pattern.loopStart;
  const speaker=connectSpatialSound(context,source,position,soundVolume(null));
  monitorAlarmAudio={source,context,board,speaker};
  startGateSource(context,source);
}

const eg40BoardErrorLabels={
  balance:"残額不足",unfinished:"処理未了",declined:"IC無効",sequence:"IC無効","magnetic-forgotten":"取り忘れ",
  "magnetic-blank":"白紙券","magnetic-jam":"券づまり","magnetic-detection":"券検知異常",
};
function currentMonitorMode(lane,index){
  return stationTraffic.size?(lane.pendingMode??lane.mode):
    index===activeLaneIndex?(pendingLaneMode??lane.mode):lane.mode;
}
function monitorLaneState(lane,index){
  const live=index===activeLaneIndex;
  const available=lane.valid && !lane.reset;
  const alarm=available?monitorSensorError(lane):null;
  const unfinishedIncident=observedEg40Monitor && alarm?.kind==="no-ticket" && alarm.afterUnfinished;
  const sensorError=!!alarm && (alarm.breached || alarm.kind==="fare-error" || alarm.kind==="no-ticket" && !unfinishedIncident);
  let errorKind=available?lane.fare?.errorKind??alarm?.fareError:null;
  if(observedEg40Monitor && errorKind==="unfinished" && alarm?.silentUntil==null){
    const pair=unfinishedIncident?farPair(alarm.side):null;
    const motion=live?flapPositions:stationTraffic.get(lane.id)?.flaps??lane.flapMotion;
    if(pair && restingFlapClosed(lane,pair) && motion?.[pair]?.value>=.98)monitorShownUnfinished.add(alarm);
    if(!alarm || !monitorShownUnfinished.has(alarm))errorKind=null;
  }else if(unfinishedIncident && !errorKind && monitorShownUnfinished.has(alarm))errorKind="unfinished";
  if(available && observedEg40Monitor && !errorKind && !sensorError && magneticPickupLocked(lane))errorKind="magnetic-forgotten";
  const error=!lane.valid || sensorError || observedEg40Monitor && !!errorKind;
  const unpaid=observedEg40Monitor && !errorKind && sensorError &&
    alarm.kind==="no-ticket" && !unfinishedIncident;
  const status=!lane.valid?layoutStateLabel[lane.status]:lane.reset?"リセット中":
    !gateHumanDetectionEnabled(lane)?"人検切":unpaid?"無札":error?(observedEg40Monitor?eg40BoardErrorLabels[errorKind]??"異常":"異常"):"";
  const staged=observedEg40Monitor && monitorEdit?monitorRouteDraft.get(lane.id):null;
  const mode=lane.valid?staged??lane.mode:"stop";
  return {number:laneNumber(lane),status,error,sensorError,tone:unpaid?"unpaid":error?"fault":"",
    direction:laneModeLabel(lane,mode),mode,
    pending:!!staged || (stationTraffic.size?lane.pendingMode!=null:live && pendingLaneMode!==null),
    unavailable:!isOperating()||!lane.valid||!!lane.reset};
}

const monitorOperation=()=>!isOperating()?"手動点検":observedEg40Monitor?"終業開":
  stationTraffic.size?(stationAccepting?"駅運用中":"流入停止"):"通常運転";

function renderMonitorScreen(get,operation,lanes){
  get("monitor-operation").textContent=operation;
  get("monitor-board").setAttribute("data-edit",String(monitorEdit));
  get("monitor-status-tab").setAttribute("aria-pressed",String(!monitorSettingsOpen && !monitorEdit));
  get("monitor-route-tab").setAttribute("aria-pressed",String(monitorEdit));
  if(observedEg40Monitor){
    get("monitor-mode-label").textContent=monitorEdit?"通路":"監視";
    get("monitor-route-controls").hidden=!monitorEdit;
    const enable=get("monitor-reset-enable");
    enable.setAttribute("aria-pressed",String(monitorResetEnabled));
    get("monitor-reset-label").textContent=monitorResetEnabled?"入":"切";
    get("monitor-apply-route").disabled=!monitorRouteDraft.size || !isOperating();
  }
  const gateStatus=byId("gate-error");
  for(const [index,{number,status,error,sensorError,tone,direction,mode,pending,unavailable}] of lanes.entries()){
    const lane=layoutLanes[index];
    const live=index===activeLaneIndex;
    const route=get("monitor-route-"+number);
    const alert=get("monitor-alert-"+number);
    const reset=get("monitor-reset-"+number);
    route.textContent=direction;
    route.setAttribute("data-mode",mode);
    route.setAttribute("data-pending",String(pending));
    route.setAttribute("aria-label",number+"号機 "+route.textContent);
    route.disabled=unavailable||!monitorEdit;
    alert.setAttribute("data-error",String(error));
    alert.setAttribute("data-tone",tone);
    alert.textContent=status;
    alert.title=!lane.valid?laneLayoutIssue(lane):!error?"":live && !stationTraffic.size?gateStatus.textContent:
      fareErrors[lane.fare?.errorKind]??(sensorError?"無札・方向違い":magneticWarning);
    reset.setAttribute("data-tone",observedEg40Monitor && tone==="fault" && lane.valid?"fault":"");
    reset.disabled=unavailable || (observedEg40Monitor && !monitorResetEnabled);
  }
}

function refreshGateMonitor(){
  syncMonitorAlarm();
  if(!monitorReady || (!byId("gate-monitor").open && !monitorPipWindow))return;
  const lanes=layoutLanes.map(monitorLaneState);
  renderMonitorScreen(monitorElement,monitorOperation(),lanes);
  const gateStatus=byId("gate-error");
  const selected=selectedLane();
  const guide=monitorElement("monitor-guide"),number=laneNumber(selected);
  const status=observedEg40Monitor?lanes[layoutLanes.indexOf(selected)]?.status:
    (lanes[activeLaneIndex]?.error || activeLane().reset)?gateStatus.textContent:"";
  const message=!layoutLanes.length?"通路候補はありません。":status?number+"号機　"+status:
    pendingLaneMode!==null?number+"号機　通過・読取完了後に切替":
    monitorEdit?(observedEg40Monitor?"通路を選び、確定で反映します。":"通路表示を押すと運転方向が切り替わります。"):
    "操作中の通路　"+number+"号機";
  if(guide.textContent!==message)guide.textContent=message;
}

function setMonitorEdit(edit){
  setMonitorSettings(false);
  monitorEdit=edit;
  refreshGateMonitor();
  schedule();
}

async function toggleMonitorPip(){
  const dialog=byId("gate-monitor");
  if(monitorPipWindow){
    const floating=monitorPipWindow;
    restoreNativeMonitor();
    floating.close();
    dialog.showModal();
    for(const id of ["monitor-open","monitor-open-fullscreen"])byId(id).setAttribute("aria-expanded","true");
    updateMonitorClock();
    return;
  }
  if(dialog.hasAttribute("data-pip")){
    monitorPipSwitching=true;
    dialog.close();
    dialog.removeAttribute("data-pip");
    byId("monitor-pip").setAttribute("aria-pressed","false");
    dialog.showModal();
    return;
  }
  try{
    const api=window.top?.documentPictureInPicture;
    if(api){
      const floating=await api.requestWindow({width:540,height:385});
      const doc=floating.document;
      doc.title="改札機監視盤";
      const style=doc.createElement("style");
      style.textContent=[...document.querySelectorAll("style")].map(node=>node.textContent).join("\n")+
        "\nbody{margin:0;background:#272934;overflow:auto}";
      doc.head.append(style);
      const root=doc.createElement("div");
      root.id="gate-monitor";
      root.setAttribute("data-native-pip","");
      doc.body.append(root);
      monitorPipContent=[...dialog.children];
      monitorPipWindow=floating;
      root.append(...monitorPipContent);
      floating.addEventListener("pagehide",()=>{
        if(monitorPipWindow===floating)restoreNativeMonitor();
      },{once:true});
      monitorElement("monitor-pip").setAttribute("aria-pressed","true");
      dialog.close();
      updateMonitorClock();
      refreshGateMonitor();
      return;
    }
  }catch{
    if(monitorPipWindow){
      const floating=monitorPipWindow;
      restoreNativeMonitor();
      floating.close();
    }
  }
  monitorPipSwitching=true;
  dialog.close();
  dialog.setAttribute("data-pip","");
  dialog.show();
  byId("monitor-pip").setAttribute("aria-pressed","true");
  updateMonitorClock();
}

function restoreNativeMonitor(){
  const dialog=byId("gate-monitor");
  monitorPipWindow=null;
  dialog.append(...monitorPipContent);
  monitorPipContent=null;
  byId("monitor-pip").setAttribute("aria-pressed","false");
  for(const id of ["monitor-open","monitor-open-fullscreen"])byId(id).setAttribute("aria-expanded",String(dialog.open));
  updateMonitorClock();
}

function setupGateMonitor(){
  buildMonitorColumns();
  setupMonitorSettings();
  if(observedEg40Monitor){
    byId("monitor-board").closest?.(".gate-monitor-screen")?.setAttribute("data-eg40","");
    byId("monitor-warning-label").textContent="警告表示";
    byId("monitor-received").hidden=false;
    byId("monitor-reset-enable").addEventListener("click",()=>{
      monitorResetEnabled=!monitorResetEnabled;
      refreshGateMonitor();
      schedule();
    });
    byId("monitor-apply-route").addEventListener("click",confirmMonitorRoutes);
  }
  monitorReady=true;
  const dialog=byId("gate-monitor");
  const openButtons=[byId("monitor-open"),byId("monitor-open-fullscreen")];
  let opener=openButtons[0];
  for(const button of openButtons)button.addEventListener("click",()=>{
    if(monitorPipWindow || dialog.open)return;
    opener=button;
    prepareChime();
    if(document.pointerLockElement===canvas)document.exitPointerLock();
    heldKeys.clear();
    endPassengerTap();
    dialog.showModal();
    for(const control of openButtons)control.setAttribute("aria-expanded","true");
    updateMonitorClock();
    setMonitorEdit(false);
  });
  byId("monitor-pip").addEventListener("click",toggleMonitorPip);
  byId("monitor-close").addEventListener("click",()=>monitorPipWindow?monitorPipWindow.close():dialog.close());
  dialog.addEventListener("close",()=>{
    if(monitorPipSwitching){monitorPipSwitching=false;return;}
    if(monitorPipWindow)return;
    dialog.removeAttribute("data-pip");
    byId("monitor-pip").setAttribute("aria-pressed","false");
    updateMonitorClock();
    for(const control of openButtons)control.setAttribute("aria-expanded","false");
    (opener.hidden?openButtons[0]:opener).focus({preventScroll:true});
  });
  byId("monitor-status-tab").addEventListener("click",()=>setMonitorEdit(false));
  byId("monitor-route-tab").addEventListener("click",()=>setMonitorEdit(true));
}

function changeMonitorRoute(index){
  if(!isOperating()||!monitorEdit||!layoutLanes[index]?.valid||layoutLanes[index].reset)return;
  prepareChime();
  const lane=layoutLanes[index];
  const options=laneOptions(lane.machine);
  const applied=currentMonitorMode(lane,index);
  const current=options.findIndex(([value])=>value===(monitorRouteDraft.get(lane.id)??applied));
  const [next]=options[(current+1)%options.length];
  if(observedEg40Monitor){
    if(next===applied)monitorRouteDraft.delete(lane.id);
    else monitorRouteDraft.set(lane.id,next);
    refreshGateMonitor();
    schedule();
    return;
  }
  applyMonitorRoute(index,next);
}

function confirmMonitorRoutes(){
  if(!monitorEdit || !isOperating())return;
  for(const [id,mode] of monitorRouteDraft){
    const index=layoutLanes.findIndex(lane=>lane.id===id);
    const lane=layoutLanes[index];
    if(!lane?.valid || !laneOptions(lane.machine).some(([value])=>value===mode)){
      monitorRouteDraft.delete(id);
    }else if(!lane.reset){
      monitorRouteDraft.delete(id);
      applyMonitorRoute(index,mode);
    }
  }
  refreshGateMonitor();
  schedule();
}

function applyMonitorRoute(index,next){
  const lane=layoutLanes[index],live=index===activeLaneIndex;
  if(stationTraffic.size){requestStationLaneMode(lane,next);return;}
  if(live){
    byId("lane-status").value=next;
    requestLaneMode(next,false);
  }else{
    lane.mode=next;
    lane.pendingMode=null;
    updateLayoutLane(lane);
    updateLayoutLabels();
    logEvent("監視盤","通路設定を変更",{lane:laneNumber(layoutLanes[index]),mode:next});
    refreshGateMonitor();
    schedule();
  }
}


let monitorSettingsOpen=false;
const monitorSettingsDraft=new Map();
const monitorJudgmentFields={
  "monitor-return-ticket":"returnTicketGate",
  "monitor-admission-entry":"admissionShutterEntry",
  "monitor-admission-exit":"admissionShutterExit",
};

function putMonitorSetting(lane,key,value){
  const staged={...monitorSettingsDraft.get(lane.id)};
  if(lane[key]===value)delete staged[key];
  else staged[key]=value;
  if(Object.keys(staged).length)monitorSettingsDraft.set(lane.id,staged);
  else monitorSettingsDraft.delete(lane.id);
}

const draftSettingChanged=(lane,key)=>Object.hasOwn(monitorSettingsDraft.get(lane.id)??{},key);

function renderMonitorSettings(){
  const get=monitorElement,options=get("monitor-detection-options"), select=get("monitor-judgment-lane");
  // Lane numbers run in the opposite direction to the physical layout array.
  const lanes=layoutLanes.filter(lane=>lane.valid).reverse();
  const selected=select.value;
  options.replaceChildren();
  select.replaceChildren();
  for(const lane of lanes){
    const number=laneNumber(lane);
    const item=layoutElement("div");
    item.append(layoutElement("span","",String(number)));
    const saved=monitorSettingsDraft.get(lane.id)?.humanDetectionEnabled??(lane.humanDetectionEnabled!==false);
    const button=layoutElement("button","",saved?"入":"切");
    button.type="button";
    button.setAttribute("role","switch");
    button.setAttribute("aria-label",number+"号機 人間検知");
    button.setAttribute("aria-checked",String(saved));
    if(lane.stationGroupOpening)button.title="団体通行中は一時的に切";
    if(draftSettingChanged(lane,"humanDetectionEnabled"))item.setAttribute("data-changed","");
    button.addEventListener("click",()=>{
      putMonitorSetting(lane,"humanDetectionEnabled",!saved);
      renderMonitorSettings();
      options.querySelectorAll("button")[lanes.indexOf(lane)]?.focus();
    });
    item.append(button);
    options.append(item);
    const entry=layoutElement("option","",number+"号機");
    entry.value=lane.id;
    select.append(entry);
  }
  if(lanes.some(lane=>lane.id===selected))select.value=selected;
  const lane=lanes.find(item=>item.id===select.value);
  const draft=lane && monitorSettingsDraft.get(lane.id);
  get("monitor-judgment-settings").hidden=!model.extras.entrance_fill || !lane;
  for(const [id,key] of Object.entries(monitorJudgmentFields))get(id).checked=!!(draft?.[key]??lane?.[key]);
  get("monitor-settings-apply").disabled=get("monitor-settings-cancel").disabled=!monitorSettingsDraft.size;
  get("monitor-settings-changes").textContent=monitorSettingsDraft.size?"変更 "+monitorSettingsDraft.size+"件":"変更なし";
}

function setMonitorSettings(open){
  monitorSettingsOpen=open;
  monitorSettingsDraft.clear();
  monitorElement("monitor-settings-tab").setAttribute("aria-pressed",String(open));
  monitorElement("monitor-settings-panel").hidden=!open;
  monitorElement("monitor-board").setAttribute("data-settings",String(open));
  monitorElement("monitor-settings-message").textContent="";
  if(open){monitorEdit=false;renderMonitorSettings();}
}

function laneDetectionChangeBusy(lane){
  const station=stationTraffic.get(lane.id);
  const tracking=station?.passage??(lane===activeLane()?passage:null);
  const person=stationPlayer??(lane===activeLane()?passenger:null);
  const playerInAisle=person && (person.station?.lane??activeLane())===lane &&
    Math.abs(person.x)<stationGateMouth && inLane(person.z,lane);
  return !!(playerInAisle || lane.reset || lane.unpaidAlarm || lane.stationService || lane.fare?.read ||
    lane.fare?.credits.length || lane.fare?.errorKind || ticketTransportBusy(lane) ||
    (tracking && activeSensorTravelers(tracking).length));
}

function confirmMonitorSettings(){
  const updates=layoutLanes.filter(lane=>lane.valid && monitorSettingsDraft.has(lane.id));
  const busy=updates.find(lane=>laneDetectionChangeBusy(lane));
  const message=monitorElement("monitor-settings-message");
  if(busy){message.textContent=laneNumber(busy)+"号機の通過・処理完了後に確定してください。";return;}
  for(const lane of updates){
    Object.assign(lane,monitorSettingsDraft.get(lane.id));
    updateLayoutLane(lane,{soundOnly:true});
    logEvent("監視盤","運用設定を変更",{lane:laneNumber(lane),...monitorSettingsDraft.get(lane.id)});
  }
  monitorSettingsDraft.clear();
  if(!stationTraffic.size)applyStandby();
  else for(const lane of updates){
    const station=stationTraffic.get(lane.id);
    if(station)withStationLane(station,()=>applyStandby());
  }
  renderMonitorSettings();
  message.textContent=layoutSaved?"設定を反映しました。":"設定を反映しました。ブラウザへの保存はできませんでした。";
  schedule();
}

function setupMonitorSettings(){
  const get=monitorElement;
  get("monitor-settings-tab").addEventListener("click",()=>{
    setMonitorSettings(true);
    refreshGateMonitor();
  });
  for(const [id,value] of [["monitor-detection-all-on",true],["monitor-detection-all-off",false]])
    get(id).addEventListener("click",()=>{
      for(const lane of layoutLanes.filter(lane=>lane.valid))putMonitorSetting(lane,"humanDetectionEnabled",value);
      renderMonitorSettings();
    });
  get("monitor-judgment-lane").addEventListener("change",renderMonitorSettings);
  for(const [id,key] of Object.entries(monitorJudgmentFields))get(id).addEventListener("change",()=>{
    const lane=layoutLanes.find(lane=>lane.id===get("monitor-judgment-lane").value);
    if(lane)putMonitorSetting(lane,key,get(id).checked);
    renderMonitorSettings();
  });
  get("monitor-settings-cancel").addEventListener("click",()=>{
    monitorSettingsDraft.clear();
    renderMonitorSettings();
    get("monitor-settings-message").textContent="";
  });
  get("monitor-settings-apply").addEventListener("click",confirmMonitorSettings);
}
