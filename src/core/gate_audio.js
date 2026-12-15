function resumeChime(context){
  const status=byId("beep-status");
  if(context.state==="running"){
    status.textContent="";
    return Promise.resolve(true);
  }
  status.textContent="音声を再開しています。";
  return context.resume().then(()=>{
    if(context.state!=="running")return false;
    status.textContent="";
    return true;
  },()=>false);
}
// Stage PCM without opening an audio device. One clip per idle task keeps
// input responsive. After activation, transfer the samples into Web Audio.
const stagedSamples=new Map(),touchToneBuffers=new Map();
let primedChimeContext=null;
function decodeGateSamples(pcm){
  const bytes=atob(pcm),samples=new Float32Array(bytes.length/2);
  for(let i=0;i<samples.length;i++){
    const word=bytes.charCodeAt(i*2) | bytes.charCodeAt(i*2+1)<<8;
    samples[i]=(word<32768?word:word-65536)/32768;
  }
  return samples;
}
function primeGateSounds(context){
  if(context && primedChimeContext===context)return;
  primedChimeContext=context;
  const pending=Object.keys(recordings);
  if(context){
    recordedBuffers.clear();
    touchToneBuffers.clear();
  }
  const idle=callback=>window.requestIdleCallback?
    window.requestIdleCallback(callback,{timeout:180}):setTimeout(callback,16);
  function loadNext(){
    if(primedChimeContext!==context || context?.state==="closed" || !pending.length)return;
    const kind=pending.shift();
    if(context)recordingBuffer(context,kind);
    else stagedSamples.set(kind,decodeGateSamples(recordings[kind].pcm));
    if(pending.length)idle(loadNext);
    else if(context)for(const tone of ["pass","sf","declined"])touchToneBuffer(context,tone,touchFrequency);
  }
  idle(loadNext);
}
function startGateSource(context,source){
  // Queue ahead of the audio render quantum, always from sample zero.
  const lead=clamp((context.baseLatency||.012)+256/context.sampleRate,.018,.045);
  source.start(context.currentTime+lead);
}
function prepareChime(){
  if(!byId("beep-enabled").checked)return;
  if(!chimeContext && !model.extras.station_shinkansen)localGateVoice("balance-announcement");
  try{
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(Audio){
      if(!chimeContext || chimeContext.state==="closed")chimeContext=new Audio();
      if(chimeContext.state!=="running"){
        // Start a silent frame directly inside the user gesture so WebKit
        // can open the output before the asynchronous card result.
        const unlock=chimeContext.createBufferSource();
        unlock.buffer=chimeContext.createBuffer(1,1,chimeContext.sampleRate);
        unlock.connect(chimeContext.destination);
        unlock.start(0);
      }
      resumeChime(chimeContext).then(syncMonitorAlarm);
      primeGateSounds(chimeContext);
      return;
    }
  }catch{}
  byId("beep-status").textContent="音声を開始できませんでした。音の設定を入れ直してください。";
}
function requestGateSound(lane,type,key,play){
  const context=chimeContext;
  if(!byId("beep-enabled").checked || !context)return;
  const output=gateSoundOutput(lane,type),requests=output.requests;
  const request=requests[key]=(requests[key]??0)+1,epoch=chimeEpoch,generation=output.generation;
  if(context.state==="running"){
    play(context);
    return;
  }
  const requestedAt=performance.now();
  resumeChime(context).then(running=>{
    if(running && epoch===chimeEpoch && generation===output.generation && request===requests[key] && context===chimeContext &&
      byId("beep-enabled").checked && performance.now()-requestedAt<1000){
      play(context);
    }
  });
}
function playChime(play,channel,lane){
  if(lane.reset && channel!=="reset")return;
  requestGateSound(lane,channel==="ic"?"ic":"system",channel,play);
}
const touchSampleRate=48000;
const touchSamplesPerMs=touchSampleRate/1000;
const touchFrequency=2998.1;
const touchAttack=8*touchSamplesPerMs;
const touchRelease=10*touchSamplesPerMs;
const audioPatterns={
  pass:{durations:[87],gaps:[]},
  sf:{durations:[87,87],gaps:[30]},
  low:{durations:[93,94,94],gaps:[10,10]},
  unfinished:{durations:[45,44,45,44,44],gaps:[15,14,15,16]},
  declined:{durations:[571],gaps:[]},
};
function writeTouchTone(samples,start,last,frequency){
  const phaseStep=2*Math.PI*frequency/touchSampleRate;
  for(let i=start;i<=last;i++){
    const u=Math.min((i-start)/touchAttack,(last-i)/touchRelease,1);
    const envelope=(1-Math.cos(Math.PI*u))/2;
    const phase=phaseStep*(i-start);
    const value=.2473*envelope*(Math.sin(phase)+.0712*Math.sin(2*phase-.183));
    samples[i]=Math.round(32768*value)/32768;
  }
}
function renderTouchPattern({durations,gaps},frequency){
  const totalMs=[...durations,...gaps].reduce((sum,value)=>sum+value,0);
  const samples=new Float32Array(totalMs*touchSamplesPerMs);
  let offset=0;
  for(const [index,duration] of durations.entries()){
    const count=duration*touchSamplesPerMs;
    writeTouchTone(samples,offset,offset+count-1,frequency);
    offset+=count+(gaps[index]??0)*touchSamplesPerMs;
  }
  return samples;
}
function touchFrequencyForLane(lane){
  const setting=numeric("beep-frequency");
  return lane.touchHz??(Number.isFinite(setting)?setting:touchFrequency);
}
function touchToneBuffer(context,tone,frequency){
  const key=tone+"/"+frequency;
  let buffer=touchToneBuffers.get(key);
  if(!buffer){
    const samples=renderTouchPattern(audioPatterns[tone],frequency);
    buffer=context.createBuffer(1,samples.length,touchSampleRate);
    buffer.getChannelData(0).set(samples);
    if(touchToneBuffers.size>=32)touchToneBuffers.delete(touchToneBuffers.keys().next().value);
    touchToneBuffers.set(key,buffer);
  }
  return buffer;
}
function cardChime(kind,lane=activeLane(),side=lane.fare?.side){
  const frequency=touchFrequencyForLane(lane);
  playChime(context=>{
    const tone=audioPatterns[kind]?kind:icFareErrors.has(kind)?"declined":"sf";
    const buffer=touchToneBuffer(context,tone,frequency);
    const sound=context.createBufferSource();
    sound.buffer=buffer;
    connectGateSound(context,sound,lane,side,"ic");
    startGateSource(context,sound);
  },"ic",lane);
}
// The render camera and the speakers share the same world coordinate system.
function gateSoundPosition(lane,side,type){
  if(type==="shutter")return gateStationPoint3(lane,magneticPoint(lane,side,"inlet"));
  const preferred=lane.readerSides?.[lane.mode==="exit"?"exit":"entry"];
  const readerSide=[side,preferred,...laneSides].find(end=>end && hasLaneReader(lane,end));
  if(!readerSide)return null;
  if(type==="ic")return gateStationPoint3(lane,icReaderPoint(lane,readerSide));
  const [x,y,z]=model.extras.speaker;
  const direction=readerSide==="tx"?1:-1;
  return gateStationPoint3(lane,[direction*x+gateX(lane),y,direction*z+facePose(lane.faceData[readerSide])[3]]);
}
function relocateGateAudio(lane){
  for(const source of liveGateSources(lane)){
    const point=gateSoundPosition(lane,source.gateSide,source.gateOutput);
    if(source.gateSpeaker && point)positionSound(source.gateSpeaker,point);
  }
}
function connectGateSound(context,source,lane,side,type){
  source.gateSide=side;
  source.gateOutput=type;
  source.gateSpeaker=connectSpatialSound(context,source,gateSoundPosition(lane,side,type),soundVolume(lane));
  const {sources}=gateSoundOutput(lane,type);
  sources.add(source);
  source.addEventListener?.("ended",()=>sources.delete(source),{once:true});
}
function positionSound(speaker,position){
  const [x,y,z]=position.map(value=>value*cabinetLengthCm/100);
  if(speaker.positionX){
    speaker.positionX.value=x;
    speaker.positionY.value=y;
    speaker.positionZ.value=z;
  }else speaker.setPosition(x,y,z);
}
function connectSpatialSound(context,source,position,volume){
  const gain=context.createGain();
  gain.gain.value=volume;
  gain.connect(context.destination);
  source.volumeGain=gain;
  source.addEventListener?.("ended",()=>gain.disconnect(),{once:true});
  if(!position || !context.createPanner){
    source.connect(gain);
    return null;
  }
  const speaker=context.createPanner();
  speaker.panningModel="HRTF";
  speaker.distanceModel="inverse";
  speaker.refDistance=1;
  speaker.rolloffFactor=.42;
  positionSound(speaker,position);
  source.connect(speaker);
  speaker.connect(gain);
  source.addEventListener?.("ended",()=>speaker.disconnect(),{once:true});
  return speaker;
}
function updateGateAudioListener(eye,forward,up){
  const listener=chimeContext?.listener;
  if(!listener)return;
  const position=eye.map(value=>value*cabinetLengthCm/100);
  if(!listener.positionX){
    listener.setPosition(...position);
    listener.setOrientation(...forward,...up);
    return;
  }
  const axes=["X","Y","Z"];
  for(const [name,vector] of [["position",position],["forward",forward],["up",up]]){
    for(const [index,axis] of axes.entries())listener[name+axis].value=vector[index];
  }
}
function recordingBuffer(context,kind){
  let cached=recordedBuffers.get(kind);
  if(cached?.context!==context){
    const {sampleRate,pcm}=recordings[kind];
    const samples=stagedSamples.get(kind)??decodeGateSamples(pcm);
    const buffer=context.createBuffer(1,samples.length,sampleRate);
    buffer.getChannelData(0).set(samples);
    stagedSamples.delete(kind);
    cached={context,buffer};
    recordedBuffers.set(kind,cached);
  }
  return cached.buffer;
}
function playRecording(context,kind,onEnded=null,lane=activeLane(),side=null,type="system"){
  const source=context.createBufferSource();
  source.buffer=recordingBuffer(context,kind);
  connectGateSound(context,source,lane,side,type);
  source.onended=onEnded;
  startGateSource(context,source);
  return source;
}
function requestUnpaidAlarm(event,now,kind="no-ticket",departingCredit=null){
  const lane=activeLane(), traveler=event.traveler;
  const entrySide=event.entrySide??traveler.session.side??event.side;
  const unfinished=fare.errorKind==="unfinished"?{side:fare.errorSide,trackId:fare.errorTrack}:pendingUnfinished(fare);
  if(fare.errorSide===entrySide && ordinaryFareError()){
    traveler.violation={side:entrySide,kind:"fare-error"};
    syncTravelerAlarm();
    return;
  }
  const retry=unfinished?.side===entrySide && (unfinished.trackId==null || unfinished.trackId===traveler.id);
  if(retry && model.extras.station_shinkansen && fare.errorKind==="unfinished")kind="fare-error";
  const newViolation=traveler.violation?.kind!==kind;
  traveler.violation={side:event.side,kind};
  lane.unpaidAlarm??={side:event.side,entrySide,track:traveler,kind,
    afterUnfinished:retry,fareError:kind==="fare-error"?fare.errorKind:null,
    handler:ticketTransportBusy(lane),held:false,sounded:false,startedAt:null,
    breached:false,breakthroughAt:null,nextAt:null};
  if(lane.unpaidAlarm.track===traveler && !lane.unpaidAlarm.breached){
    lane.unpaidAlarm.side=event.side;
    lane.unpaidAlarm.kind=kind;
    if(departingCredit)lane.unpaidAlarm.departingCredit=departingCredit;
  }
  if(stationLaneContext && newViolation && (kind==="no-ticket" || kind==="direction")){
    const incident=stationObserveAlarm({...event,entrySide},"no-ticket",now,{reason:kind});
    if(lane.unpaidAlarm.track===traveler)lane.unpaidAlarm.stationIncident=incident;
  }
  syncTravelerAlarm();
  advanceUnpaidAlarm(now);
}

function recordSilentBreakthrough(lane,side,now,kind,track,p,fareError=null){
  if(model.extras.breakthrough_alarm)return false;
  if(lane.unpaidAlarm?.silentUntil==null){
    const alarm=lane.unpaidAlarm && lane.unpaidAlarm.track===track?lane.unpaidAlarm:{};
    const duration=kind==="no-ticket"?silentBreakthroughMs:fareErrorMinimumMs;
    // Keep the alarm identity so a running chime can still start its voice.
    lane.unpaidAlarm=Object.assign(alarm,{side,entrySide:alarm.entrySide??side,track:track??{done:true,credit:null},kind,
      breached:true,held:false,breakthroughAt:now,silentUntil:now+duration,fareError});
    logEvent("通路","突破検知",{side,track:track?.id,reason:kind});
  }else if(fareError && !lane.unpaidAlarm.fareError)lane.unpaidAlarm.fareError=fareError;
  if(p)markBreakthroughTraveler(lane,p,side);
  schedule();
  return true;
}

function recordBreakthrough(event,now,p){
  const traveler=event.traveler;
  const blocked=gateBlockedSide();
  const prior=traveler?.violation;
  const rejected=fare.errorSide===event.side && fare.errorKind && !fare.credits.includes(traveler?.credit);
  const violation=rejected && (prior || event.completed && event.paid)?
    {side:event.side,kind:"fare-error"}:prior??(event.completed && event.paid && blocked===event.side &&
    !fare.credits.includes(traveler?.credit)?{side:blocked,kind:"fare-error"}:null);
  // Reaching a decision point with a fare error is separate from crossing the blocked exit.
  if(!violation || event.exitSide===violation.side)return false;
  const lane=activeLane();
  const observed=stationLaneContext?stationObservedActor(event):p;
  if(!model.extras.breakthrough_alarm)return recordSilentBreakthrough(lane,violation.side,now,violation.kind,traveler,observed,fare.errorKind);
  if(lane.unpaidAlarm && !lane.unpaidAlarm.breached && lane.unpaidAlarm.track!==traveler &&
    lane.unpaidAlarm.side!==violation.side)lane.unpaidAlarm=null;
  // Preserve the actual transaction diagnosis past track cleanup and the
  // fare timeout. The breakthrough timer owns only the alarm lifetime.
  if(violation.kind==="fare-error" && !lane.unpaidAlarm?.breached){
    lane.unpaidAlarm={side:violation.side,entrySide:event.side,track:traveler,kind:violation.kind,
      fareError:fare.errorKind,errorDetail:fare.errorDetail,errorTicket:fare.magneticErrorTicket};
  }else if(!lane.unpaidAlarm)requestUnpaidAlarm({...event,entrySide:event.side,side:violation.side},now,violation.kind);
  const alarm=lane.unpaidAlarm;
  if(!alarm.breached){
    alarm.breached=true;
    alarm.held=false;
    alarm.breakthroughAt=alarm.nextAt=now;
    stopGateSystemAudio(lane,true);
    rainbow=null;
    logEvent("警報","突破検知",{side:violation.side,track:traveler.id,reason:violation.kind});
    logEvent("警報","突破警報開始",{side:alarm.side,durationMs:breakthroughDurationMs,periodMs:breakthroughPeriodMs});
    advancePassageWarning(lane,now);
  }
  if(observed)markBreakthroughTraveler(lane,observed,violation.side);
  return true;
}

function markBreakthroughTraveler(lane,p,side){
  const alarm=lane.unpaidAlarm;
  if(!alarm?.breached || alarm.side!==side || alarm.returnTraveler && alarm.returnTraveler.person!==p)return;
  if(p.gateReturn?.alarm===alarm)return;
  alarm.returnTraveler={lane,side,alarm,person:p,track:null};
  p.gateReturn=alarm.returnTraveler;
}

function startBreakthroughReturn(lane,p,side,track){
  const prior=p?.gateReturn;
  if(!prior || prior.lane!==lane || prior.alarm!==lane.unpaidAlarm || prior.side===side)return null;
  if(track){
    prior.track=track;
    track.breakthroughReturn=prior;
  }
  return prior;
}

function completeBreakthroughReturn(prior,exitSide){
  if(!prior || exitSide!==prior.side)return;
  const {lane,person,alarm}=prior;
  prior.track=null;
  if(person.gateReturn===prior)person.gateReturn=null;
  if(lane.unpaidAlarm!==alarm || alarm.silentUntil==null)return;
  lane.unpaidAlarm=null;
  logEvent("通路","突破した旅客が元の側に退出",{lane:laneNumber(lane),side:exitSide});
  if(lane===activeLane()){
    applyStandby();
    syncControlAvailability();
    updateGateDisplay();
  }else refreshGateMonitor();
  syncMagneticShutters([lane]);
}

function advanceUnpaidAlarm(now){
  const lane=activeLane(), alarm=lane.unpaidAlarm;
  if(!alarm)return;
  if(alarm.breached){advancePassageWarning(lane,now);return;}
  alarm.held=alarmHeld();
  if(alarm.held || ticketTransportBusy(lane)){
    schedule();
    return;
  }
  if(!alarm.breached && !ordinaryFareError() && !alarm.track.done){
    const credit=availableFareCredit(alarm.track,alarm.side);
    if(credit){
      assignFareCredit(alarm.track,credit,alarm.side);
      alarm.track.violation=null;
      lane.unpaidAlarm=null;
      syncTravelerAlarm();
      applyStandby();
      updateCreditDisplay();
      return;
    }
  }
  // A provisional stop while paper is in transit is not a confirmed
  // no-ticket alarm. Clear a held one-way result only after reconciliation.
  if(model.extras.station_shinkansen && lane.mode!=="both" && alarm.kind==="no-ticket" &&
     !fare.read && !fare.credits.length && shinkansenDisplayedCredit(lane) && fare.side===alarm.side){
    fare.lastPassedCredit=fare.closeAt=null;
  }
  advancePassageWarning(lane,now);
}
function advancePassageWarning(lane,now){
  const alarm=lane.unpaidAlarm;
  if(!alarm || lane.reset)return;
  if(alarm.breached){
    if(alarm.silentUntil!=null){
      if(now<alarm.silentUntil || alarm.returnTraveler?.track && !alarm.returnTraveler.track.done){
        // EG40 has no repeating breakthrough tone. A confirmed unpaid
        // decision may still be waiting for the speaker when the rider exits.
        if(now<alarm.silentUntil && (alarm.kind==="no-ticket" ||
           alarm.afterUnfinished && alarm.fareError==="unfinished")){
          servicePassageChime(lane,alarm,now);
        }
        schedule();
        return;
      }
      lane.unpaidAlarm=null;
      if(lane===activeLane()){
        applyStandby();
        syncControlAvailability();
        updateGateDisplay();
      }else refreshGateMonitor();
      syncMagneticShutters([lane]);
      return;
    }
    if(now>=alarm.breakthroughAt+breakthroughDurationMs){
      const audio=gateAudio(lane);
      if(audio.system?.source || (audio.system && now<audio.system.endsAt)){
        schedule();
        return;
      }
      lane.unpaidAlarm=null;
      logEvent("警報","突破警報終了",{side:alarm.side,durationMs:now-alarm.breakthroughAt});
      if(lane===activeLane()){
        applyStandby();
        updateGateDisplay();
      }else refreshGateMonitor();
      return;
    }
    if(now>=alarm.nextAt){
      if(gateSystemBusy(gateAudio(lane))){schedule();return;}
      passageErrorChime(()=>advancePassageWarning(lane,performance.now()),true,null,
        ()=>lane.unpaidAlarm===alarm,lane,alarm.side);
      alarm.nextAt=alarm.breakthroughAt+(1+Math.floor((now-alarm.breakthroughAt)/breakthroughPeriodMs))*breakthroughPeriodMs;
    }
    schedule();
    return;
  }
  servicePassageChime(lane,alarm,now);
}
function servicePassageChime(lane,alarm,now){
  if(fareErrorHeld(lane.fare) || ticketTransportBusy(lane) || lane.fare.credits.includes(alarm.departingCredit))return;
  const opposing=oppositeCreditEntry(lane);
  if(opposing && !model.extras.station_shinkansen)return;
  const audio=gateAudio(lane);
  if(alarm.requesting && now>=alarm.attemptUntil)alarm.requesting=false;
  if(alarm.afterUnfinished && (recordings["retap-announcement"] && lane.fare.timedUnfinished || audio.system?.unfinishedRetap)){
    alarm.sounded=true;
    return;
  }
  if(!alarm.sounded && !alarm.requesting && !audio.rainbow){
    alarm.requesting=true;
    alarm.attemptUntil=now+1100;
    const current=()=>lane.unpaidAlarm===alarm && !breakthroughOwnsSpeaker(lane) && !lane.reset &&
      (model.extras.station_shinkansen || !oppositeCreditEntry(lane));
    if(!passageErrorChime(()=>{
      if(opposing)return;
      if(alarm.kind==="direction"){
        queueGateAnnouncement(lane,{kind:"route-unavailable-announcement",side:alarm.side,at:performance.now()+500,
          continuation:true,canStart:()=>current() && !alarm.held && !ticketTransportBusy(lane)});
      }else queueUnpaidAnnouncement(lane,alarm,"unpaid-announcement",500);
    },false,startedAt=>{
      alarm.requesting=false;
      alarm.sounded=true;
      alarm.startedAt=startedAt;
      schedule();
    },current,lane,alarm.side))alarm.requesting=false;
  }
  advanceUnpaidAnnouncement(lane,alarm,now);
  if(!alarm.sounded)schedule();
}
const gateRepeatGapMs=model.extras.station_shinkansen?5000:3000;
// Only the repeating Shinkansen alarm takes exclusive control of the speaker.
const breakthroughOwnsSpeaker=lane=>lane.unpaidAlarm?.breached && lane.unpaidAlarm.silentUntil==null;
function unpaidAnnouncementAllowed(lane,alarm){
  return lane.unpaidAlarm===alarm && isOperating() && !lane.reset && !oppositeCreditEntry(lane) &&
    alarm.kind==="no-ticket" && !alarm.afterUnfinished && (alarm.silentUntil!=null || !alarm.breached && !alarm.track.done) &&
    !alarm.held && !ticketTransportBusy(lane) && !lane.fare.errorKind && !pendingUnfinished(lane.fare) &&
    hasLaneMagneticReader(lane,alarm.side) && byId("beep-enabled").checked;
}
function queueUnpaidAnnouncement(lane,alarm,kind,gap){
  if(!unpaidAnnouncementAllowed(lane,alarm) || !recordings[kind])return;
  alarm.announcement={kind,at:performance.now()+gap};
  schedule();
}
function advanceUnpaidAnnouncement(lane,alarm,now){
  const next=alarm.announcement;
  if(!next)return;
  const canStart=()=>unpaidAnnouncementAllowed(lane,alarm);
  if(!canStart()){
    alarm.announcement=null;
    return;
  }
  if(now>=next.at && playSystemAnnouncement(next.kind,canStart,()=>{
    const english=next.kind==="unpaid-announcement" && recordings["unpaid-announcement-en"];
    queueUnpaidAnnouncement(lane,alarm,english?"unpaid-announcement-en":"unpaid-announcement",english?500:gateRepeatGapMs);
  },lane,alarm.side))alarm.announcement=null;
  else schedule();
}
function gateSystemBusy(audio,fromQueue=false){
  return audio.rainbow || (audio.system && (audio.system.source?.context || performance.now()<audio.system.endsAt)) ||
    (!fromQueue && audio.announcements[0]?.continuation);
}
function passageErrorChime(onEnded=null,force=false,onStarted=null,canStart=null,lane=activeLane(),side=lane.fare?.errorSide??lane.unpaidAlarm?.side,fromQueue=false){
  const audio=gateAudio(lane);
  const now=performance.now();
  if(lane.reset || (!force && (breakthroughOwnsSpeaker(lane) || gateSystemBusy(audio,fromQueue))))return false;
  const pending={kind:"error",source:null,startedAt:null,endsAt:now+1000,
    unfinishedRetap:fromQueue && lane.fare?.errorKind==="unfinished"};
  audio.system=pending;
  playChime(context=>{
    if(audio.system!==pending)return;
    if(canStart && !canStart()){audio.system=null;return;}
    pending.startedAt=performance.now();
    pending.endsAt=performance.now()+recordingDuration("error");
    pending.source=playRecording(context,"error",()=>{
      if(audio.system===pending)audio.system=null;
      onEnded?.();
    },lane,side);
    if(fromQueue && audio.detection && !model.extras.station_shinkansen)pending.source.loop=true;
    onStarted?.(performance.now());
  },"alarm",lane);
  if(!chimeContext || !byId("beep-enabled").checked){
    audio.system=null;
    if(!canStart || canStart())onStarted?.(now);
  }
  return true;
}
function finishRainbowSound(lane=activeLane(),request=gateAudio(lane).rainbow){
  const audio=gateAudio(lane);
  if(audio.rainbow!==request)return;
  audio.rainbow=null;
  if(lane.reset || lane.unpaidAlarm?.breached){
    if(audio.rainbowQueue)audio.rainbowQueue.length=0;
  }else{
    const next=audio.rainbowQueue?.shift();
    if(next)playRainbowSound(next,lane,true);
  }
  if(lane.unpaidAlarm && !lane.unpaidAlarm.held && !ticketTransportBusy(lane)){
    advancePassageWarning(lane,performance.now());
  }
  schedule();
}
function playRainbowSound(side,lane=activeLane(),queued=false){
  const context=chimeContext,audio=gateAudio(lane);
  if(lane.reset || lane.unpaidAlarm?.breached ||
    !context || !byId("beep-enabled").checked)return;
  if(audio.rainbow){
    const queue=audio.rainbowQueue??=[];
    if(side!==(queue.at(-1)??audio.rainbow.side))queue.push(side);
    return;
  }
  if(!queued && gateSystemBusy(audio) && !audio.system?.announcement)return;
  const lampSide=hasCabinetSignals(lane.faceData[side])?side:oppositeSide(side);
  const request={side,startedAt:null,endsAt:null,
    independentLamp:queued || lane.rainbowLamps?.[lampSide]!=null};
  audio.rainbow=request;
  const epoch=chimeEpoch;
  const finish=()=>finishRainbowSound(lane,request);
  function start(){
    if(audio.rainbow!==request || lane.reset)return;
    try{
      request.source=playRecording(context,"rainbow",finish,lane,side);
      request.startedAt=performance.now();
      request.endsAt=request.startedAt+recordingDuration("rainbow");
      schedule();
    }catch(error){
      finish();
      logEvent("不正検知","虹の音声を再生できませんでした",{error:error.message,lane:laneNumber(lane)});
    }
  }
  if(context.state==="running")start();
  else resumeChime(context).then(running=>{
    if(running && epoch===chimeEpoch && context===chimeContext && byId("beep-enabled").checked)start();
    else finish();
  });
}
function triggerRainbow(event,now){
  // Existing alarms take priority. An already playing rainbow recording still finishes.
  const unfinishedOnly=!model.extras.station_shinkansen && fare.errorKind==="unfinished";
  if(fare.credits.length || fare.errorSide && !unfinishedOnly ||
    model.extras.station_shinkansen && pendingUnfinished(fare) || activeLane().reset ||
    activeLane().unpaidAlarm || passenger?.noTicket || passenger?.directionError)return;
  logEvent("不正検知","身長測定センサのOR成立・AND未成立",{
    side:event.side,detectedSide:event.singleHeightSide,beam:event.beam,heightLogic:event.heightLogic,
  });
  if(stationLaneContext)stationObserveAlarm(event,"rainbow",now,{reason:"height-check"});
  const lane=activeLane();
  const lampSide=hasCabinetSignals(lane.faceData[event.side])?event.side:oppositeSide(event.side);
  (lane.rainbowLamps??={})[lampSide]=now;
  playRainbowSound(event.side,lane);
  rainbow={side:event.side,start:now};
  schedule();
}
function childChime(lane=activeLane()){
  const audio=gateAudio(lane),now=performance.now();
  if(!chimeContext || !byId("beep-enabled").checked || lane.unpaidAlarm?.breached || gateSystemBusy(audio))return;
  const duration=recordingDuration("child");
  const sound={kind:"child",source:null,endsAt:now+Math.max(duration,1000)};
  const side=lane.fare?.side;
  audio.system=sound;
  playChime(context=>{
    if(audio.system!==sound)return;
    sound.endsAt=performance.now()+duration;
    sound.source=playRecording(context,"child",()=>{if(audio.system===sound)audio.system=null;},lane,side);
  },"alarm",lane);
}
// EG40 has no recordings for these messages. Keep its audio independent
// from the Shinkansen library and use only an installed Japanese voice.
const eg40VoiceText={
  "balance-announcement":"残額が不足しています。チャージしてください。",
  "staff-announcement":"係員にお申し出ください。",
  "multiple-cards-announcement":"ICカードをお確かめください。",
  "ticket-check-announcement":"乗車券をお確かめください。",
  "combine-announcement":"きっぷの組み合わせをお確かめください。"
};
function localGateVoice(kind){
  if(model.extras.station_shinkansen || !eg40VoiceText[kind] || !window.SpeechSynthesisUtterance)return null;
  return window.speechSynthesis?.getVoices().find(v=>v.localService && /^ja(-|$)/i.test(v.lang));
}
function queueGateAnnouncement(lane,{kind,side,follow,followGap=500,at=performance.now(),canStart=()=>true,followCanStart=canStart,continuation=false,repeatMs=null}){
  if(!byId("beep-enabled").checked || lane.reset || (!recordings[kind] && !localGateVoice(kind)))return;
  const waiting=gateAudio(lane).announcements;
  const item={kind,side,follow,followGap,at,canStart,followCanStart,continuation,repeatMs};
  if(continuation)waiting.unshift(item);
  else waiting.push(item);
  advanceSystemAnnouncement(lane,performance.now());
}
function advanceSystemAnnouncement(lane,now){
  const waiting=lane.audio?.announcements;
  if(!waiting?.length)return;
  if(lane.reset || !byId("beep-enabled").checked){waiting.length=0;return;}
  while(waiting.length && !waiting[0].canStart())waiting.shift();
  const next=waiting[0];
  if(!next)return;
  const {kind,side,at,canStart,follow,followGap,followCanStart,repeatMs}=next;
  if(now>=at && chimeContext && !breakthroughOwnsSpeaker(lane)){
    const onEnded=follow?()=>{
      if(followCanStart())queueGateAnnouncement(lane,{kind:follow,side,
        at:performance.now()+followGap,canStart:followCanStart,continuation:true,repeatMs});
    }:repeatMs==null?null:()=>{
      if(canStart())queueGateAnnouncement(lane,{kind,side,at:performance.now()+repeatMs,canStart,repeatMs});
    };
    const started=kind==="error"
      ? passageErrorChime(onEnded,false,null,canStart,lane,side,true)
      : playSystemAnnouncement(kind,canStart,onEnded,lane,side,true);
    if(started){
      waiting.shift();
      if(lane.audio.detection && lane.audio.system && lane.fare?.magneticErrorTicket===lane.audio.detection){
        const sound=lane.audio.system;
        sound.detection=lane.audio.detection;
      }
    }
  }
  if(waiting.length)schedule();
}
function serviceDetectionAudio(lane){
  const state=lane.fare;
  if(state?.errorKind!=="magnetic-detection" || lane.reset)return;
  schedule(); // Keep the 500 ms lamp phases running even when the alarm is silent.
  if(state.credits.length || !byId("beep-enabled").checked || !chimeContext || lane.unpaidAlarm?.breached)return;
  const audio=gateAudio(lane),ticket=state.magneticErrorTicket;
  if(ticket?.phase!=="ready" || audio.detection===ticket)return;
  const current=()=>lane.fare===state && state.errorKind==="magnetic-detection" &&
    state.magneticErrorTicket===ticket && !state.credits.length && ticket.phase==="ready" && !lane.reset;
  // Keep any announcement already in progress, including its English tail.
  const bilingual=lane.unpaidAlarm?.announcement?.kind==="unpaid-announcement-en" ||
    audio.system?.kind==="unpaid-announcement" && recordings["unpaid-announcement-en"];
  if(bilingual && lane.unpaidAlarm)lane.unpaidAlarm.announcement=null;
  audio.detection=ticket;
  if(bilingual)queueGateAnnouncement(lane,{kind:"unpaid-announcement-en",side:ticket.side,canStart:current});
  const shinkansen=model.extras.station_shinkansen;
  queueGateAnnouncement(lane,{kind:"error",side:ticket.side,canStart:current,
    follow:shinkansen?"route-other-announcement":null,repeatMs:shinkansen?gateRepeatGapMs:0});
}
function serviceJamAudio(lane,now){
  const state=lane.fare;
  if(state?.errorKind!=="magnetic-jam" || lane.reset)return;
  schedule();
  if(!byId("beep-enabled").checked || lane.unpaidAlarm?.breached)return;
  const audio=gateAudio(lane);
  if(audio.jam?.state!==state || audio.jam.startedAt!==state.errorStartedAt){
    audio.jam={state,startedAt:state.errorStartedAt,nextAt:now};
  }
  const jam=audio.jam,side=state.errorSide;
  if(now<jam.nextAt)return;
  const current=()=>lane.fare===state && state.errorKind==="magnetic-jam" && !lane.reset;
  if(recordings["jam-announcement"]){
    if(playSystemAnnouncement("jam-announcement",current,()=>{jam.nextAt=performance.now()+5000;},lane,side)){
      jam.nextAt=now+recordingDuration("jam-announcement")+5000;
    }
  }else if(passageErrorChime(null,false,null,current,lane,side))jam.nextAt=now+1900;
}
function playSystemAnnouncement(kind,canStart=()=>true,onEnded=null,lane=activeLane(),side=null,fromQueue=false){
  const audio=gateAudio(lane);
  const reset=kind==="reset-announcement";
  if((!reset && (lane.reset || breakthroughOwnsSpeaker(lane))) || !chimeContext ||
    !byId("beep-enabled").checked || gateSystemBusy(audio,fromQueue))return false;
  if(!recordings[kind]){
    const voice=localGateVoice(kind),synth=window.speechSynthesis;
    if(!voice || !canStart())return false;
    if(synth.speaking || synth.pending)return false;
    const speech=new window.SpeechSynthesisUtterance(eg40VoiceText[kind]);
    speech.voice=voice;
    speech.lang=voice.lang;
    speech.volume=clamp(soundVolume(lane),0,1);
    const sound={kind,speech,announcement:true,endsAt:performance.now()+10000};
    audio.system=sound;
    speech.onend=speech.onerror=event=>{
      if(audio.system!==sound)return;
      audio.system=null;
      if(event.type==="end")onEnded?.();
    };
    synth.speak(speech);
    return true;
  }
  const sound={kind,source:null,announcement:true,endsAt:performance.now()+1000};
  audio.system=sound;
  playChime(context=>{
    if(audio.system!==sound)return;
    if(!canStart()){audio.system=null;return;}
    sound.endsAt=performance.now()+recordingDuration(kind);
    sound.source=playRecording(context,kind,()=>{
      if(audio.system!==sound)return;
      audio.system=null;
      onEnded?.();
      if(audio.detection)advanceSystemAnnouncement(lane,performance.now());
    },lane,side);
  },reset?"reset":kind==="ticket-female" || kind==="ticket-male"?"ticket":"alarm",lane);
  return true;
}
function startPassengerTap(){
  if(stationPlayer && !stationLaneContext)return withStationPlayer(startPassengerTap);
  if(!isOperating() || !passenger || passenger.cardHeld)return;
  const p=passenger;
  const cardIds=p.selectedCards?[...p.selectedCards]:[byId("card-id").value];
  if(!cardIds.length){
    passengerMessage("手持ちのICカードを選択してください。");
    return;
  }
  const id=cardIds[0], multiple=cardIds.length>1;
  const now=performance.now();
  handleFareClock(now);
  if(p.magneticReach){
    passengerMessage("きっぷを操作中です。手を戻してからカードをかざしてください。");
    return;
  }
  const reader=readCandidate(p);
  if(!reader || reader.distance>fareMediaReach){
    passengerMessage(mobileLayout?"読取部まで近づいてから「ICタッチ」を長押ししてください。":"IC読取部まで近づいてから E を長押ししてください。");
    return;
  }
  // Presenting the card is a physical action, independent of reader acceptance.
  presentCard(p,reader.position,now);
  p.cardRead=null;
  prepareChime();
  schedule();
  logEvent("旅客","ICカードをかざす",{card:id,cards:cardIds,side:reader.side});
  if(!canRead(reader.side)){
    const lane=activeLane(), transporting=ticketTransportBusy(lane);
    if(lane.valid && !lane.reset && !lane.unpaidAlarm && !transporting && !allows(reader.side)){
      const kind=laneMode==="stop"?"route-other-announcement":"route-unavailable-announcement";
      queueGateAnnouncement(lane,{kind,side:reader.side,canStart:()=>activeLane()===lane && !allows(reader.side)});
    }
    const message=transporting?"磁気券の搬送中のため、IC読取部は反応しません。":
      laneMode==="stop"?"通路は中止中です。":"この側のIC読取部は利用できません。";
    passengerMessage(message);
    logEvent("IC","タッチ受付不可",{side:reader.side,passageSide:passage.side,
      card:id,reason:message,credits:fare.credits.length});
    return;
  }
  const card=cards[id];
  if(!multiple && fare.repeatCard===id){
    logEvent("IC","同じICの連続タッチを抑止",{card:id,side:reader.side});
    passengerMessage("カードをかざしています。同じICの連続提示には読取部は反応しません。");
    return;
  }
  const expectsEntry=reader.side==="tx";
  const kind=byId("passenger-fare").value;
  const requested=multiple?"multiple-cards":byId("card-response").value;
  const readerError=requested==="multiple-cards" || requested==="missing-shinkansen";
  const journey=readerError || requested==="declined"?null:shinkansenOperator?
    evaluateShinkansenIC(card,reader.side,kind,stationIsTransfer(),shinkansenTestFare(kind)):stationIsTransfer()?
    evaluateConventionalTransfer(card,reader.side,kind,requested):null;
  let response=journey?.response??(!readerError && expectsEntry===card.inside?"sequence":requested);
  if(journey?.product && response==="sf" && requested==="low")response="low";
  const debit=journey?.debit??(!expectsEntry&&card.balanceMode!=="free"&&(response==="sf"||response==="low")?testFares[kind]:0);
  if(card.balanceMode==="normal" && debit>card.balance)response="balance";
  if(!beginCardRead(fare,reader.side,kind,now,response,multiple?null:id,debit))return;
  fare.read.cardIds=cardIds;
  fare.read.journey=journey;
  fare.read.magneticOwner=p.magneticOwner;
  p.cardRead=fare.read;
  if(p===stationPlayer)fare.read.stationPlayer=true;
  associateGateCardRead(fare.read);
  logEvent("IC","タッチ開始",{card:id,cards:cardIds,side:reader.side,kind,cardInside:card.inside,
    credits:fare.credits.length,surplus:fare.surplus});
  passengerMessage("IC処理中。カードをかざしたままにしてください。");
  syncControlAvailability();
  updateCreditDisplay();
  schedule();
}
function endPassengerTap(){
  if(stationPlayer && !stationLaneContext)return withStationPlayer(endPassengerTap);
  finishPassengerTap(passenger,performance.now());
}
function finishPassengerTap(p,now){
  if(!p?.cardHeld)return;
  handleFareClock(now);
  p.cardHeld=false;
  p.cardUpAt=now;
  if(p.cardRead && fare.read===p.cardRead && releaseGateCardRead(now)){
    passengerMessage("IC処理中。");
    syncControlAvailability();
    updateCreditDisplay();
  }
  p.cardRead=null;
  schedule();
}
function fareSoundAllowed(lane,state){
  const now=stationTraffic.has(lane.id)?stationTime??performance.now():performance.now();
  return lane.fare===state && !lane.reset && !fareErrorHeld(state) && !outsideFareExpired(state,now);
}
function playUnfinishedResponse(lane,state){
  const unfinished=state.timedUnfinished;
  if(!recordings["retap-announcement"])return;
  const canStart=()=>fareSoundAllowed(lane,state) && state.errorKind==="unfinished" && state.timedUnfinished===unfinished;
  queueGateAnnouncement(lane,{kind:"error",side:unfinished.side,follow:"retap-announcement",
    followGap:state.errorTrack===null?0:500,canStart,repeatMs:gateRepeatGapMs});
}
function releaseGateCardRead(now){
  if(!releaseCardRead(fare,now))return false;
  syncMagneticShutters([activeLane()]);
  schedule();
  return true;
}
function passengerPlacement(p){
  const sin=Math.sin(p.facing),cos=Math.cos(p.facing);
  const vector=([x,y,z])=>[cos*x+sin*z,y,-sin*x+cos*z];
  const point=local=>{
    const [x,y,z]=vector(local);
    return [x+p.x,y,z+p.z];
  };
  const localVector=([x,y,z])=>[cos*x-sin*z,y,sin*x+cos*z];
  const local=([x,y,z])=>localVector([x-p.x,y,z-p.z]);
  return {vector,point,localVector,local};
}
function passengerDimensions(p){
  const h=p.height, age=clamp((h*cabinetLengthCm-65)/105,0,1);
  // Blend infant-to-adult proportions by stature, keeping an adult-sized
  // head at tall statures. Dimensions are in the scene's length units.
  const headHeight=Math.min(h*(.228-.095*age),24/cabinetLengthCm);
  const ry=headHeight/2,rx=headHeight*(.384-.049*age)*(p.figure?.skullWidth??1),rz=headHeight*.421;
  const hip=p.seated?52/cabinetLengthCm:h*(.45+.069*age);
  const collar=h-headHeight-h*(p.uniform?.022:.038+.004*age);
  const width=p.figure?.width??1;
  return {hip,collar,head:{center:h-ry,rx,ry,rz,spacing:p.figure?.eyeSpacing??.39,eyeHeight:p.figure?.eyeHeight??.045,
      nose:p.figure?.nose??1,jaw:p.figure?.jaw??1},
    shoulder:h*(.105-.008*age)*width,depth:h*(.074-.015*age)*(p.figure?.depth??1),
    thigh:h*(.054-.016*age),calf:h*(.041-.008*age),ankle:h*(.032-.009*age),
    upperArm:h*(.037-.013*age),forearm:h*(.028-.008*age),
    // Adult proportions from AIST/HQL 2003 (stature, upper arm, forearm, upper limb).
    upperArmLength:h*(.160+.026*age),forearmLength:h*(.125+.022*age),handLength:h*.099};
}
function passengerLeanAngle(p){
  const tilt=upperBodyTilts[p.posture];
  if(!tilt)return 0;
  const weight=p.postureBlend??1;
  if(p.posture==="stoop" && p.figure?.curvature)return (7+27*p.figure.curvature)*weight;
  if(!["bow-right","bow-left","lean-diagonal"].includes(p.posture))return tilt.angle*weight;
  const lane=p.station?.lane??activeLane();
  if(!(lane.width>0) || Math.abs(p.z)>=lane.width/2)return tilt.angle*weight;
  const leanDepth=passengerPlacement(p).vector(tilt.toward)[2];
  const room=lane.width/2-Math.sign(leanDepth)*p.z;
  const alongside=smoothWalletStep(clamp((.67-Math.abs(p.x))/.16,0,1));
  const crowded=smoothWalletStep(clamp((.20-room/p.height)*10,0,1));
  // The shoulder yields when the body leans toward the cabinet at close range.
  return (tilt.angle-23*alongside*crowded*Math.abs(leanDepth))*weight;
}
function passengerPelvis(p){
  const motion=p.npcMotion && !p.seated?clamp((p.gaitStep??0)/(p.height*.32),0,1):0;
  const phase=p.walk??0;
  const run=p.gaitRun??Number(!!p.jogging);
  // Keep the pelvis on a smooth, low-amplitude path. Leg reach is
  // enforced at the ankle; the supporting leg never snaps the torso down.
  const rise=p.height*motion*(-.023-.010*run-(.005+.006*run)*Math.cos(phase*2-.45));
  const stance=p.idleStance??0,side=p.idleSide??1;
  return {sway:p.height*((.015+.006*run)*motion*Math.sin(phase-.23)+side*.024*stance),
    rise:rise-(p.serviceBend?.drop??0)-p.height*.013*stance,
    yaw:(.10+.045*run)*motion*Math.cos(phase-.22)+(p.twist??0),
    roll:(.032+.015*run)*motion*Math.sin(phase)+side*.037*stance+(p.bank??0),
    pitch:(.035+.15*run)*motion+(p.thrust??0)+(p.serviceBend?.pitch??0)};
}

function upperBodyTransform(p,impact=null){
  const tilt=upperBodyTilts[p.posture], pelvis=passengerPelvis(p);
  const {toward} = tilt??{toward:[0,0,-1]};
  const radians=(p.recordedLeanAngle??passengerLeanAngle(p))*Math.PI/180+pelvis.pitch+(impact?.pitch??0);
  const diagonal=["bow-right","bow-left","lean-diagonal"].includes(p.posture);
  const yaw=pelvis.yaw-(diagonal?.16*(p.postureBlend??1):0);
  const yawC=Math.cos(yaw),yawS=Math.sin(yaw);
  const roll=pelvis.roll+(impact?.roll??0);
  const rollC=Math.cos(roll),rollS=Math.sin(roll);
  const enabled=tilt || pelvis.rise || pelvis.sway || impact || yaw || roll || radians;
  if(!enabled)return {vector:value=>value,point:value=>value};
  const {hip,collar}=passengerDimensions(p);
  const arch=p.posture==="stoop" && p.figure?.curvature ? .60*radians:p.npcMotion && p.posture==="arch-back"?radians-pelvis.pitch-(impact?.pitch??0):0;
  const rotate=([x,y,z],angle)=>{
    const cos=Math.cos(angle),sin=Math.sin(angle);
    const along=x*toward[0]+z*toward[2];
    const shift=along*(cos-1)+y*sin;
    const leanX=x+toward[0]*shift, leanY=y*cos-along*sin, leanZ=z+toward[2]*shift;
    const twistX=yawC*leanX+yawS*leanZ;
    return [rollC*twistX-rollS*leanY,rollS*twistX+rollC*leanY,yawC*leanZ-yawS*leanX];
  };
  const vector=value=>rotate(value,radians);
  const point=([x,y,z])=>{
    const spine=arch?smoothWalletStep(clamp((y-hip)/(collar-hip),0,1)):1;
    const [leanX,leanY,leanZ]=rotate([x,y-hip,z],radians-.72*arch*(1-spine));
    return [leanX+pelvis.sway,leanY+hip+pelvis.rise,leanZ];
  };
  return {vector,point};
}

function passengerContactMotion(p,time){
  const contact=p.contactPose;
  if(!contact)return null;
  const age=time-contact.at;
  if(age<0 || age>520)return null;
  const weight=smoothWalletStep(Math.min(1,age/90))*smoothWalletStep(Math.min(1,(520-age)/430));
  return {roll:contact.roll*weight,pitch:contact.pitch*weight,hands:contact.strength*weight};
}

function passengerConversationPose(p,time){
  const speech=p.stationUtterance;
  const nod=p.stationNod;
  let mouth=0,pitch=0;
  if(speech && time>=speech.at && time<speech.until){
    const duration=speech.until-speech.at,age=time-speech.at;
    const pulse=age/duration*Math.min(15,speech.syllables*.80);
    const ramp=smoothWalletStep(Math.min(1,age/95,(duration-age)/125));
    mouth=ramp*(.20+.78*Math.sin(Math.PI*pulse)**2)*(.82+.18*Math.cos(pulse*2.17));
  }
  if(nod && time>=nod.at && time<nod.at+nod.duration){
    pitch=-.14*Math.sin((time-nod.at)/nod.duration*Math.PI)**2;
  }
  return {mouth,pitch};
}

