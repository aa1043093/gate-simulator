function startStation(){
  if(!ensureStationRuntime())return;
  if(!stationOperating)stationLastWave=null;
  stationOperating=true;
  stationAccepting=true;
  if(!stationAudioRunning)stationExtrasSeed=stationSeed;
  startStationSoundscape();
  updateStationStatus();
  schedule();
}

function stopStationInflux(){
  stationAccepting=false;
  stationLastWave=null;
  stationNextWaveAt=null;
  stationWaves.length=0;
  stationBacklog={tx:[],rx:[]};
  stationArrival={tx:0,rx:0};
  updateStationStatus();
  schedule();
}

function finishStation(){
  if(!stationTraffic.size)return;
  preserveStationCamera();
  stopStationSoundscape();
  cancelStationParty();
  for(const gate of stationFenceStates.values())releaseStationFenceMotion(gate);
  stationPartyDue=null;
  releaseStationWitness();
  stationRespawn=null;
  byId("station-caught").hidden=true;
  byId("station-speech").hidden=true;
  stationSpeechUntil=0;
  removeStationPlayer();
  for(const station of stationTraffic.values()){
    const {lane}=station;
    if(lane.audio)stopGateAudio(lane);
    for(const mesh of Object.values(station.meshes??{}))gl.deleteBuffer(mesh.buffer);
    Object.assign(lane,station.manualState,{reset:null});
  }
  stationTraffic.clear();
  pruneStationPassengerMeshes(Infinity);
  for(const meshes of stationBagMeshes.values())for(const mesh of meshes)gl.deleteBuffer(mesh.buffer);
  stationBagMeshes.clear();
  stationDestinations.length=0;
  stationPortalTrips.clear();
  for(const staff of stationStaff.values())releaseStationStaff(staff);
  stationStaff.clear();
  syncStationStaff();
  for(const gate of stationGates.values()){
    gate.consoleApproach=null;
    if(gate.automatic)Object.assign(gate,{target:0,automatic:null,autoClosing:null,clerk:null,emptyFor:0});
  }
  stationAccepting=false;
  stationOperating=false;
  stationLastWave=null;
  stationNextWaveAt=null;
  stationWaves.length=0;
  stationBacklog={tx:[],rx:[]};
  byId("operation-mode").disabled=false;
  byId("view-mode").disabled=false;
  resizeLayoutFloor();
  configureActiveLane();
  updateStationStatus();
  byId("station-status").textContent="駅運用を終了しました。";
  schedule();
}

