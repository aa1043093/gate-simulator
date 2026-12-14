const replayFrameInterval=1000/60;
// Allow for small animation-frame timestamp jitter without saving two frames in the same interval.
const replayFrameSlot=ms=>Math.floor((ms+.5)/replayFrameInterval);
const replayDurationLimit=120000;
const replayMemoryLimit=96*1024*1024;
const replay={
  recording:false,frames:[],frame:null,start:null,bytes:0,meshes:new WeakSet(),lastMesh:new WeakMap(),
  textures:new Set(),retiredTextures:new Set(),buffers:new Map(),suppressMesh:false,
  view:null,camera:null,playing:false,position:0,lastTick:null,
  sensorLanes:new WeakMap(),sensorFrame:null,
};
let bindReplayArtwork=()=>{};

function replayClock(ms){
  const quarters=Math.floor(ms/10);
  const seconds=Math.floor(quarters/100);
  return Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0")+"."+String(quarters%100).padStart(2,"0");
}
function replayDuration(){return replay.frames.at(-1)?.time??0;}
function updateReplayControls(){
  const reviewing=!!replay.view;
  const record=byId("replay-record"),open=byId("replay-open"),play=byId("replay-play");
  record.setAttribute("aria-pressed",String(replay.recording));
  record.textContent=replay.recording?"録画停止":"3D録画";
  record.disabled=reviewing;
  open.textContent=reviewing?"運転画面に戻る":"リプレイ";
  open.disabled=replay.recording || !replay.frames.length;
  play.hidden=byId("replay-position").hidden=byId("replay-rate-label").hidden=byId("replay-time").hidden=!reviewing;
  play.textContent=replay.playing?"一時停止":"再生";
}
function startReplayRecording(){
  for(const texture of replay.retiredTextures)gl.deleteTexture(texture);
  replay.retiredTextures.clear();
  replay.textures.clear();
  replay.frames=[];
  replay.meshes=new WeakSet();
  replay.lastMesh=new WeakMap();
  replay.sensorLanes=new WeakMap();
  replay.recording=true;
  replay.start=null;
  replay.bytes=0;
  const view=activeView();
  replay.camera={azimuth:view.azimuth,elevation:clamp(view.elevation,.22,1.55),distance:view.distance??1.5};
  byId("replay-status").textContent="録画中";
  updateReplayControls();
  updateSimulation(false);
  schedule();
}
function stopReplayRecording(reason=""){
  replay.recording=false;
  byId("replay-status").textContent=replay.frames.length?
    (reason?reason+"で録画を終了　":"録画完了　")+replayClock(replayDuration()):"録画できるフレームがありませんでした";
  updateReplayControls();
}
function beginReplayFrame(time){
  if(!replay.recording)return;
  if(replay.start===null)replay.start=time;
  const elapsed=time-replay.start;
  if(elapsed>=replayDurationLimit){stopReplayRecording("時間上限");return;}
  if(!replay.frames.length || replayFrameSlot(elapsed)>replayFrameSlot(replayDuration())){
    replay.frame={time:elapsed,drawTime:time,center:viewCenter(),parts:[],beams:0};
  }
  schedule();
}
function captureReplayMesh(object,pose,light,scale,artwork){
  if(!replay.frame || replay.suppressMesh || !object.count || object.tag==="監視盤画面")return;
  let data=meshVertices.get(object.buffer);
  if(!data)return;
  const previous=replay.lastMesh.get(object.buffer);
  if(previous && previous!==data && previous.length===data.length && data.every((value,i)=>value===previous[i])){
    data=previous;
  }else replay.lastMesh.set(object.buffer,data);
  if(!replay.meshes.has(data)){
    replay.meshes.add(data);
    replay.bytes+=data.byteLength;
  }
  if(artwork)replay.textures.add(artwork.texture);
  replay.bytes+=120;
  replay.frame.parts.push({data,mode:object.mode,finish:object.finish,color:object.color.slice(),pose:pose.slice(),light,scale,artwork,
    beam:object.tag==="through"||object.tag==="reflective"?object.tag:null});
}
const replayActorFields=["x","z","height","facing","posture","figure","clothing","walk","gaitStep","gaitRun","pivotWeight","strideScale","bank","thrust","twist","strideSide",
  "reader","cardAt","cardUpAt","magneticReach","magneticPaper","hideMedia","seated","running","jogging",
  "baggage","baggageFacing","caseHand","caseGrip","largeCase","caseOffset","casePull","outfit","raisedBag","walletSide","npcMotion","headTurn","uniform","uniformStyle","stationGesture","staffPaper",
  "serviceBend","stationUtterance","stationNod","contactPose","idleStance","idleSide","idleHand","ambientCue","postureBlend",
  "phone","phoneTap","phoneLook","phoneHand","phoneTransfer","phoneStowedUntil","mediaHand"];
function captureReplayActor(actor,pose){
  if(!replay.frame)return false;
  const traveler=Object.fromEntries(replayActorFields.map(field=>[field,actor[field]]));
  traveler.reader=[...actor.reader];
  traveler.recordedLeanAngle=passengerLeanAngle(actor);
  if(actor.figure)traveler.figure={...actor.figure};
  // Store the solved joints and grip so replay never queries the current lane.
  const recordedWallet=actor.walletSide?passengerLimbs(actor,replay.frame.drawTime).find(limb=>limb.wallet).arm:null;
  replay.frame.parts.push({traveler,pose,recordedWallet});
  replay.bytes+=500;
  return true;
}
function endReplayFrame(){
  const frame=replay.frame;
  if(!frame)return;
  replay.frame=null;
  frame.sensors={selected:selectedLane().id,lanes:layoutLanes.map(lane=>{
    let info=replay.sensorLanes.get(lane);
    if(!info || info.signature!==lane.signature || info.number!==laneNumber(lane) || info.transfer!==stationIsTransfer()){
      info=detectionLaneInfo(lane);
      replay.sensorLanes.set(lane,info);
      replay.bytes+=2*JSON.stringify(info).length;
    }
    const sample=detectionReading(lane);
    replay.bytes+=64+(sample?2*JSON.stringify(sample).length:0);
    return {lane:info,reset:!!lane.reset,sample};
  })};
  if(replay.bytes>replayMemoryLimit){
    stopReplayRecording("容量上限");
    return;
  }
  replay.frames.push(frame);
  const seconds=Math.floor(frame.time/1000);
  const status="録画中　"+replayClock(seconds*1000).slice(0,-3);
  if(byId("replay-status").textContent!==status)byId("replay-status").textContent=status;
}
function releaseReplayTexture(texture){
  if(replay.textures.has(texture))replay.retiredTextures.add(texture);
  else gl.deleteTexture(texture);
}
function setReplayPosition(ms){
  replay.position=clamp(ms,0,replayDuration());
  byId("replay-position").value=String(replay.position/1000);
  byId("replay-time").textContent=replayClock(replay.position)+" / "+replayClock(replayDuration());
}
function toggleReplayView(){
  if(replay.recording || !replay.frames.length)return;
  heldKeys.clear();
  endPassengerTap();
  if(replay.view){
    replay.view=null;
    replay.sensorFrame=null;
    replay.playing=false;
    byId("simulation-screen").removeAttribute("data-replay");
    for(const mesh of replay.buffers.values())gl.deleteBuffer(mesh.buffer);
    replay.buffers.clear();
    byId("replay-status").textContent="録画完了　"+replayClock(replayDuration());
  }else{
    zoomTarget=lastZoomFrame=null;
    replay.view={...replay.camera};
    replay.sensorFrame=replay.frames[0].sensors;
    showSimulationInspector("detection");
    replay.playing=false;
    replay.lastTick=null;
    byId("simulation-screen").setAttribute("data-replay","");
    byId("station-monitor-surface").hidden=true;
    byId("replay-position").max=String(replayDuration()/1000);
    byId("replay-status").textContent="リプレイ表示中";
    setReplayPosition(0);
  }
  updateReplayControls();
  renderDetectionMonitor();
  schedule();
}
function renderReplay(time,w,h){
  if(replay.playing){
    if(replay.lastTick!==null)setReplayPosition(replay.position+
      (time-replay.lastTick)*Number(byId("replay-rate").value||1));
    replay.lastTick=time;
    if(replay.position>=replayDuration()){
      replay.playing=false;
      updateReplayControls();
    }else schedule();
  }
  let low=0,high=replay.frames.length;
  while(low+1<high){
    const middle=(low+high)>>1;
    if(replay.frames[middle].time<=replay.position)low=middle;
    else high=middle;
  }
  const frame=replay.frames[low];
  replay.sensorFrame=frame.sensors;
  renderDetectionMonitor();
  const {azimuth,elevation,distance}=replay.view;
  const backward=[Math.cos(elevation)*Math.sin(azimuth),Math.sin(elevation),Math.cos(elevation)*Math.cos(azimuth)];
  const eye=frame.center.map((value,i)=>value+distance*backward[i]);
  gl.viewport(0,0,w,h);
  gl.clearColor(.082,.149,.189,1);
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  setFinishEye(eye);
  gl.uniformMatrix4fv(viewProjection,false,camera(eye,frame.center,w/h));
  const used=new Set();
  for(const [index,part] of frame.parts.entries()){
    if(index===frame.beams){
      gl.enable(gl.BLEND);
      gl.enable(gl.CULL_FACE);
      gl.depthMask(false);
    }
    if(part.beam && !showSensorBeams(part.beam))continue;
    if(part.traveler){
      updatePassengerMeshes(frame.drawTime,false,part.traveler,part.recordedWallet);
      lastPassengerMesh=null;
      drawPassengerAppearance(part.traveler,part.pose);
    }else{
      let mesh=replay.buffers.get(part.data);
      if(!mesh){
        mesh=upload(part.data,part.color,"replay",part.mode);
        replay.buffers.set(part.data,mesh);
      }
      used.add(part.data);
      mesh.color=part.color;
      mesh.finish=part.finish;
      if(mesh.finish===9)drawLightBatch(mesh);
      else if(mesh.finish===10)drawRouteLed(mesh,part.pose);
      else draw(mesh,part.pose,part.light,part.scale,part.artwork);
    }
  }
  gl.depthMask(true);
  gl.disable(gl.CULL_FACE);
  gl.disable(gl.BLEND);
  for(const [data,mesh] of replay.buffers){
    if(used.has(data))continue;
    gl.deleteBuffer(mesh.buffer);
    replay.buffers.delete(data);
  }
}
byId("replay-record").addEventListener("click",()=>{
  if(replay.recording)stopReplayRecording();
  else if(!replay.view)startReplayRecording();
});
byId("replay-open").addEventListener("click",toggleReplayView);
byId("replay-play").addEventListener("click",()=>{
  if(!replay.view || !replayDuration())return;
  replay.playing=!replay.playing;
  replay.lastTick=null;
  if(replay.playing&&replay.position>=replayDuration())setReplayPosition(0);
  updateReplayControls();
  schedule();
});
byId("replay-position").addEventListener("input",event=>{
  setReplayPosition(Number(event.target.value)*1000);
  replay.lastTick=null;
  schedule();
});
