const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const gateModel=process.env.GATE_MODEL??"eg40";
const stationTestSeed=Number(process.env.STATION_TEST_SEED??3812133317)>>>0;
const viewerNames={eg40:"EG40",eg7000:"EG-7000",eg30:"EG30"};
const html=fs.readFileSync("dist/viewers/"+viewerNames[gateModel]+"-3Dビューア.html","utf8");
const queues=[], draws=[];
let testDrawLane=true;
let tint=[], pose=[];
const gl=new Proxy({
 createBuffer:()=>({}),
 createLinearGradient:()=>({addColorStop(offset,color){assert(offset>=0&&offset<=1&&typeof color==="string");}}),
 getShaderParameter:()=>true,getProgramParameter:()=>true,
 getUniformLocation:(_program,name)=>name,
 drawArrays:(mode,start,count)=>{if(testDrawLane)draws.push([tint,count,pose]);},
 uniform4fv:(u,c)=>{if(u==="color")tint=[...c];else if(u==="partPose")pose=[...c];},
 bufferData:(type,vertices)=>assert(vertices.every(Number.isFinite)),
},{get:(t,k)=>t[k]??(()=>{})});
const elements={};
const create=()=>({
 style:{setProperty(){}},listeners:{},clientWidth:980,clientHeight:600,options:[],
 getBoundingClientRect:()=>({top:0}),
 get valueAsNumber(){return this.value===''?NaN:Number(this.value);},
 getContext:()=>gl,focus(){},replaceChildren(...children){this.options=[];this.append(...children);},addEventListener(k,v){this.listeners[k]=v;},
 setAttribute(key,value){this[key]=value;},hasAttribute(key){return Object.hasOwn(this,key);},
 removeAttribute(key){delete this[key];},setPointerCapture(){},
 showModal(){this.open=true;},close(){this.open=false;this.listeners.close?.();},
 remove(){if(this.id && elements[this.id]===this)delete elements[this.id];},
 append(...children){for(const e of children){this.options.push(e);if(this.value===undefined)this.value=e.value;if(e.id)elements[e.id]=e;}}
});
for(const [,id] of html.matchAll(/\bid="([^"]+)"/g))elements[id]=Object.assign(create(),{id});
elements['gate-error'].getAttribute=function(key){return this[key]??null;};
for(const id of ["A","B","C"])elements["carry-card-"+id].getAttribute=function(key){return this[key]??null;};
for(const [tag,id] of html.matchAll(/<input\s+id="([^"]+)"[^>]*>/g)){
 for(const [,name,value] of tag.matchAll(/\b(min|max|value)="([^"]*)"/g))elements[id][name]=value;
 elements[id].checked=/\bchecked\b/.test(tag);
}
for(const [,id,value] of html.matchAll(/<select id="([^"]+)"><option value="([^"]+)"/g))elements[id].value=value;
const windowMock=create();
windowMock.scrollY=0;
const documentMock=Object.assign(create(),{
  getElementById:id=>elements[id],
  createElement:tag=>Object.assign(create(),tag==="a"?{click(){}}:{})
});
let time=0, chimes=0;
const touchBuffers=[];
const childBuffers=[];
const childSampleCount=(fs.statSync('assets/audio/common/eg40_piyopiyo.wav').size-44)/2;
const shutterBuffers=[];
const rainbowSources=[];
const playedSources=[];
let delayAudioResume=false;
let releaseAudio;
let unlockFrames=0;
let activeAudio;
let logDownload;
let clipboardText;
const storage=new Map([["eg40-card-history-v1",JSON.stringify({
 C:{inside:true,history:[{direction:"入場（初期記録）",at:null}]},
})]]);
windowMock.AudioContext=class{
  state=delayAudioResume?"suspended":"running";
  currentTime=3;
  sampleRate=44100;
  destination={};
  listener=Object.fromEntries(["position","forward","up"].flatMap(name=>
    ["X","Y","Z"].map(axis=>[name+axis,{value:0}])));
  constructor(){activeAudio=this;}
  resume(){
    if(!delayAudioResume)return Promise.resolve();
    return new Promise(resolve=>{
      releaseAudio=()=>{this.state="running";resolve();};
    });
  }
  createBuffer(channels,length,sampleRate){
    assert.equal(channels,1);
    const samples=new Float32Array(length);
    return {sampleRate,samples,getChannelData:()=>samples};
  }
  createBufferSource(){
    const audio=this;
    return {connect(output){this.output=output;},disconnect(){this.output=null;},stop(){this.stopped=true;},start(when){
      if(this.buffer.samples.length===1){
        assert.equal(this.buffer.sampleRate,audio.sampleRate);
        assert.equal(this.buffer.samples[0],0);
        unlockFrames++;
        return;
      }
      assert.equal(audio.state,"running");
      assert(when>=audio.currentTime+.018 && when<=audio.currentTime+.045,"Schedule from sample zero with a short output lead");
      playedSources.push(this);
      if(this.loop)return;
      if(this.buffer.samples.length===232848){
        rainbowSources.push(this);
        return;
      }
      if([1656,3048].includes(this.buffer.samples.length)){
        shutterBuffers.push(this.buffer);
        return;
      }
      (this.buffer.samples.length===childSampleCount?childBuffers:touchBuffers).push(this.buffer);
      chimes++;
    }};
  }
  createPanner(){
    return {positionX:{value:0},positionY:{value:0},positionZ:{value:0},
      connect(output){this.output=output;},disconnect(){this.output=null;}};
  }
  createOscillator(){
    return {frequency:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect:(other)=>other,
            start(){chimes++;},stop(){}};
  }
  createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(output){this.output=output;},disconnect(){}};}
};
function assertTouchPattern(buffer,durations,gaps,frequency=2998.1){
  const {sampleRate,samples}=buffer;
  assert.equal(sampleRate,48000);
  assert.equal(samples.length,48*[...durations,...gaps].reduce((sum,n)=>sum+n,0));
  let offset=0;
  for(const [index,duration] of durations.entries()){
    const length=48*duration;
    const phaseStep=2*Math.PI*frequency/48000;
    for(let n=0;n<length;n++){
      const angle=phaseStep*n;
      const u=Math.min(n/384,(length-1-n)/480,1);
      const amplitude=.2473*(1-Math.cos(Math.PI*u))/2;
      const expected=Math.round(32768*amplitude*(Math.sin(angle)+.0712*Math.sin(2*angle-.183)))/32768;
      assert.equal(samples[offset+n],expected);
    }
    assert(samples.subarray(offset+length,offset+length+48*(gaps[index]??0)).every(value=>value===0));
    offset+=length+48*(gaps[index]??0);
  }
}
function assertRecording(buffer,filename){
  const wav=fs.readFileSync('assets/audio/'+filename);
  assert.equal(buffer.sampleRate,wav.readUInt32LE(24));
  assert.equal(buffer.samples.length*2,wav.length-44);
  assert(buffer.samples.every((value,i)=>value===wav.readInt16LE(44+2*i)/32768));
}
const context=vm.createContext({
 setTestDrawLane:value=>{testDrawLane=value;}, window:windowMock, performance:{now:()=>time},
 Math:Object.assign(Object.create(Math),{random:()=>stationTestSeed/4294967296}),
 localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)},
 console,document:documentMock,
 Blob,URL:{createObjectURL:blob=>{logDownload=blob;return "blob:test-log";},revokeObjectURL(){}},
 navigator:{clipboard:{writeText:async text=>{clipboardText=text;}}},
setTimeout:()=>{},clearTimeout:()=>{},TextDecoder,atob,devicePixelRatio:1,
 ...(gateModel!=="eg40"?{Image:class{}}:{}),
 ResizeObserver:class{observe(){}},requestAnimationFrame:fn=>queues.push(fn)
});
const script=html.match(/<script>([\s\S]*)<\/script>/)[1]
  .replace('for(const lane of layoutLanes)drawLane(lane,time);','for(const lane of layoutLanes){ globalThis.setTestDrawLane(lane===activeLane()); drawLane(lane,time); } globalThis.setTestDrawLane(true);')
  .replace('const m=camera(eye,center,w/h,eyeBlend,fixedCameraMode()?viewRight(fixedView):null);','globalThis.renderedView={eye,center,eyeBlend}; const m=camera(eye,center,w/h,eyeBlend,fixedCameraMode()?viewRight(fixedView):null);')
  .replace('} catch(error) {',
  `globalThis.probeLaneMechanics=(index,z=0)=>{
    const lane=layoutLanes[index], original=passenger;
    const closures=Object.fromEntries(Object.entries(flapPositions).map(([pair,state])=>[pair,state.value]));
    const result={flaps:[],motion:[],scale:laneFlapScale(lane),width:lane.width};
    for(const pair of ["tx-end","rx-end"]){
      result.flaps.push(hasPhysicalFlap(lane,pair));
      const x=barrierX[pair];
      passenger={x:x-.02,z:z+lane.offset-activeLane().offset,flapContact:null};
      flapPositions[pair].value=1;
      result.motion.push(.04*flapStepFraction(passenger,x+.02,passenger.z,1/60));
    }
    result.beams=lane.pairs.map(pair=>throughForLane(lane,pair));
    result.reflections=reflectiveBeams.map(beam=>reflectForLane(lane,beam));
    result.readers=indicators.filter(i=>i.object.tag==="ic" && hasLaneReader(lane,i.side)).map(i=>{
      const point=[...i.center];point[2]+=facePose(lane.faceData[i.side])[3]-lane.offset;
      return {side:i.side,point};
    });
    passenger=original;
    for(const [pair,value] of Object.entries(closures))flapPositions[pair].value=value;
    return result;
  };\n`+
  'globalThis.runTrafficTest=source=>eval(source);\n'+
  'globalThis.icVertexCount=()=>indicators.find(({object})=>object.tag==="ic").object.count;\n'+
  'globalThis.inspectPassenger=()=>passenger && {x:passenger.x,z:passenger.z,worldZ:passenger.z+activeLane().offset,height:passenger.height,facing:passenger.facing,phase:passage.side,noTicket:passenger.noTicket};\n'+
  'globalThis.inspectLayout=()=>({lanes:layoutLanes.map(lane=>[lane.mode,laneTransmitter(lane),lane.offset,lane.status]), cabinets:physicalCabinets.length, beam:throughBeams[0], stop:throughBeams[0]&&optics.through(throughBeams[0],{min:[-1,0,-.02],max:[1,2,.02],transmission:0})});\n'+
  'globalThis.project=()=>JSON.parse(encodeLayout(layoutProject));\n'+
  'globalThis.draftCabinets=()=>cloneLayout(draftProject).cabinets;\n'+
  'globalThis.tryCabinet=(id,changes)=>replaceDraftCabinet(id,changes);\n'+
  'globalThis.tryAdd=()=>addLayoutLane("dual");\n'+
  'globalThis.tryInsert=(index,source)=>insertCabinet(index,source);\n'+
  'globalThis.changeGap=(index,width)=>setDraftGap(index,width);\n'+
  'globalThis.commitDraft=commitLayoutDraft;\n'+
  'globalThis.readDraft=()=>deriveLayout(draftProject).lanes;\n'+
  'globalThis.loadDraft=project=>editLayoutDraft(decodeLayout(JSON.stringify({...(project.format?{}:{cabinetWidth}),...project,format:project.format??layoutFormat})));\n'+
  'globalThis.undoDraft=()=>stepLayoutHistory(layoutUndo,layoutRedo);\n'+
  'globalThis.redoDraft=()=>stepLayoutHistory(layoutRedo,layoutUndo);\n'+
  'globalThis.inspectRoute=(side,part="led")=>operationIndicator(side,part,performance.now());\n'+
  'globalThis.inspectView=(time)=>({center:[...viewCenter(time)],...activeView()});\n'+
  'globalThis.inspectRainbow=()=>rainbow && {...rainbow};\n'+
  'globalThis.inspectRoof=(side,time)=>["red","white","green","orange"].filter(color=>operatingRoofLamp(side,"top-"+color,time));\n'+
  'globalThis.inspectDisplayLamp=(side)=>displayLampColor(activeLane(),side,performance.now());\n'+
  'globalThis.inspectUnfinished=()=>fare.timedUnfinished;\n'+
  'globalThis.inspectReset=(index=activeLaneIndex)=>layoutLanes[index].reset;\n'+
  'globalThis.inspectMagnetic=()=>{const lane=activeLane(),ticket=lane.ticketHandler??outletTickets(lane)[0]??resetTickets(lane)[0];return {phase:ticket?.phase,slot:ticket?.slot,outlets:outletTickets(lane).length,pose:ticket&&magneticTicketPose(lane,ticket,performance.now()),shutters:laneSides.map(side=>ticketShutterClosed(lane,side))};};\n'+
  'globalThis.placeAtMagnetic=(slot,side)=>{const [x,,z]=magneticPoint(activeLane(),side,slot);passenger.x=x;passenger.z=z-activeLane().offset+(side==="tx"?.07:-.07);};\n'+
  'globalThis.nextMagneticTester=()=>startPassenger({keepCredits:true});\n'+
  'globalThis.monitorControls=()=>{refreshGateMonitor();return laneNumber(activeLane());};\n'+
  'globalThis.placeOutsideForTap=()=>{passenger.x=.55;passenger.z=-.12;updateSimulation();return !fareOccupied();};\n'+
  'globalThis.sensorFrame=(blocked,ids)=>processSensorFrame(new Set(blocked),new Map(ids.map(id=>[id,{state:"detected"}])),performance.now());\n'+
  'globalThis.inspectWindow=(time)=>panels.filter(({object,side})=>object.tag.startsWith("window-led-") && activeLane().faceData[side].rear===object.meshName.endsWith("rear lamps")).map(({side,object})=>side+":"+object.tag.slice(11)+":"+operationIndicator(side,object.tag,time));\n'+
  `globalThis.probeCabinetSide=()=>{
    const original=passenger;
    const lane=activeLane();
    const beam=throughBeams.find(beam=>beam.row==="window");
    const results=[];
    for(const side of [-1,1]){
      const outside=side*(lane.width/2+cabinetWidth+.037);
      const p={x:beam.start[0],z:outside,height:.74,facing:Math.PI/2,walk:0,
        reader:[0,0,0],cardAt:null,cardUpAt:null};
      passenger=p;
      const unshielded=optics.through(beam,passengerBounds(0)).blocked;
      const shielded=optics.through(beam,currentObject(0),opticalCabinets).blocked;
      p.z=side*(lane.width/2-.04);
      const inside=optics.through(beam,currentObject(0),opticalCabinets).blocked;
      results.push({unshielded,shielded,inside});
    }
    passenger=original;
    return results;
  };\n`+
  `globalThis.measureBodyOcclusion=()=>{
    const original=passenger;
    passenger={x:0,z:0,height:.74,facing:Math.PI/2,walk:Math.PI*.1,gaitStep:.115,
      reader:[0,0,0],cardAt:null,cardUpAt:null};
    const beamAt=(x,y)=>({start:[x,y,-.18],end:[x,y,.18]});
    const legs=[-.045,.045].map(x=>optics.through(beamAt(x,.085),passengerBounds(0)).blocked);
    const torso=[-.042,.042].map(x=>optics.through(beamAt(x,.45),passengerBounds(0)).blocked);
    passenger.facing=0;
    const turned=optics.through(beamAt(.065,.085),passengerBounds(0)).blocked;
    passenger=original;
    return {legs,torso,turned};
  };\n`+
  `globalThis.measureFlapPush=(pair,z=0)=>{
    const original=passenger;
    const closure=flapPositions[pair].value;
    const x=barrierX[pair];
    const leaves=Object.entries(model.extras.flaps).filter(([,leaf])=>leaf.pair===pair);
    const opening=leaves.map(([name,leaf])=>{
      const mesh=model.meshes.find(mesh=>mesh.name===name);
      const tip=model.accessors[mesh.primitives[0].attributes.POSITION];
      const freeEnd=Math.abs(tip.min[0])>Math.abs(tip.max[0])?tip.min[0]:tip.max[0];
      const from=freeEnd*Math.cos(leaf.closed_angle);
      const to=freeEnd*Math.cos(leaf.closed_angle*.98);
      return Math.sign(to-from);
    });
    const times=[opening[0],-opening[0]].map(direction=>{
      passenger={x:x-.103*direction,z,blockSide:pair==="tx-end"?"rx":"tx",flapContact:null};
      flapPositions[pair].value=1;
      let frames=0;
      while(direction*(passenger.x-x)<0 && frames<250){
        passenger.x+=.31*direction/60*flapStepFraction(passenger,passenger.x+.31*direction/60,z,1/60);
        frames++;
      }
      return frames;
    });
    passenger=original;
    flapPositions[pair].value=closure;
    return {opening,times};
  };\n} catch(error) {`);
vm.runInContext(script,context);
function event(id,type='change'){const el=elements[id];el.listeners[type]({target:el});}
function set(id,value,type='change'){elements[id].value=value;event(id,type);}
const frame=(dt=100)=>{const next=queues.shift();if(next){draws.length=0;next(time+=dt);}};
const render=()=>{let frames=0;while(queues.length){assert(frames++<15);frame();}};
const layoutState=()=>JSON.parse(JSON.stringify(context.inspectLayout()));
if(process.argv.includes("--log")){
  (async()=>{
    const run=context.runTrafficTest;
    const key=run("logStorageKey");
    const cardKey=run("cardStorageKey");
    const cardHistory=storage.get("eg40-card-history-v1");
    storage.set(cardKey,cardHistory);
    const status=elements["simulation-log-copy-status"];
    const field=elements["simulation-log-copy-text"];
    elements["simulation-log-panel"].open=true;
    event("simulation-log-panel","toggle");
    run('logEvent("試験","クリア前");');
    assert.match(elements["simulation-log-text"].value,/クリア前/);
    const writeText=context.navigator.clipboard.writeText;
    let rejectCopy;
    context.navigator.clipboard.writeText=()=>new Promise((_,reject)=>{rejectCopy=reject;});
    const pendingCopy=elements["simulation-log-copy"].listeners.click();
    field.value="以前のログ";
    field.hidden=false;
    event("simulation-log-clear","click");
    rejectCopy(new Error("Clipboard unavailable"));
    await pendingCopy;
    context.navigator.clipboard.writeText=writeText;
    assert.equal(elements["simulation-log-count"].textContent,"（0件）");
    assert.equal(elements["simulation-log-text"].value,"");
    assert.equal(status.textContent,"動作ログをクリアしました。");
    assert(field.hidden);
    assert.equal(field.value,"");
    assert.deepEqual(JSON.parse(storage.get(key)),[]);
    assert.equal(storage.get(cardKey),cardHistory);
    await elements["simulation-log-copy"].listeners.click();
    assert.deepEqual(JSON.parse(clipboardText).entries,[]);
    event("simulation-log-save","click");
    assert.deepEqual(JSON.parse(await logDownload.text()).entries,[]);
    run('logEvent("試験","クリア後");');
    assert.deepEqual(JSON.parse(storage.get(key)),[]);
    windowMock.listeners.pagehide();
    assert.deepEqual(JSON.parse(storage.get(key)).map(entry=>entry.message),["クリア後"]);
    console.log("動作ログのクリア、保存履歴とJSONへの反映、次の記録の再開を確認");
  })().catch(error=>{console.error(error);process.exitCode=1;});
  return;
}
if(process.argv.includes("--spatial-audio")){
  context.assert=assert;
  const run=context.runTrafficTest;
  run(`
    if(layoutLanes.filter(lane=>lane.valid).length<2){
      resetLayoutDraft();addLayoutLane("dual");assert(commitLayoutDraft());
    }
    const [first,second]=layoutLanes.filter(lane=>lane.valid);
    prepareChime();
    updateGateAudioListener([1,2,3],[0,0,-1],[0,1,0]);
    playRainbowSound("tx",first);
    playRainbowSound("rx",second);
    assert(gateAudio(first).rainbow && gateAudio(second).rainbow);
    assert.notEqual(gateAudio(first).rainbow,gateAudio(second).rainbow);
    for(const [side,lane] of [["tx",first],["rx",second]]){
      const lampSide=laneSides.find(item=>item===side && hasCabinetSignals(lane.faceData[item]))??oppositeSide(side);
      const time=gateAudio(lane).rainbow.startedAt;
      assert.equal(typeof time,"number");
      assert(operatingRoofLamp(lampSide,"top-white",time,lane));
      assert(!operatingRoofLamp(lampSide,"top-white",time+rainbowOnMs,lane));
    }
    assert.equal(passageErrorChime(null,false,null,null,first,"tx"),false);
    cardChime("pass",second,"rx");
    globalThis.soundTestLanes={first,second};
  `);
  assert.equal(playedSources.length,3);
  const [leftAlert,rightAlert,touch]=playedSources;
  for(const source of playedSources){
    assert.equal(source.output.panningModel,"HRTF");
    assert.equal(source.output.output.output,activeAudio.destination);
  }
  const expected=run(`JSON.stringify([
    gateSoundPosition(soundTestLanes.first,"tx","system"),
    gateSoundPosition(soundTestLanes.second,"rx","system"),
    gateSoundPosition(soundTestLanes.second,"rx","ic"),
  ].map(point=>point.map(coordinate=>coordinate*cabinetLengthCm/100)))`);
  [leftAlert,rightAlert,touch].forEach((sound,i)=>{
    assert.deepEqual(["X","Y","Z"].map(axis=>sound.output["position"+axis].value),JSON.parse(expected)[i]);
  });
  assert.notEqual(rightAlert.output.positionY.value,touch.output.positionY.value);
  assert.notEqual(leftAlert.output.positionZ.value,rightAlert.output.positionZ.value);
  assert.equal(activeAudio.listener.positionZ.value,run("3*cabinetLengthCm/100"));
  assert.equal(activeAudio.listener.forwardZ.value,-1);
  assert.equal(activeAudio.listener.upY.value,1);
  leftAlert.onended();
  run(`
    const {first,second}=soundTestLanes;
    assert.equal(gateAudio(first).rainbow,null);
    assert(gateAudio(second).rainbow);
    assert(passageErrorChime(null,false,null,null,first,"tx"));
  `);
  rightAlert.onended();
  assert(run("gateAudio(soundTestLanes.first).system && !gateAudio(soundTestLanes.second).rainbow"));
  run(`
    const {first,second}=soundTestLanes;
    const alarm=(kind,side)=>({kind,side,entrySide:side,track:{credit:null}});
    stationFixtures.board={x:1.1,z:.4,height:1,side:"tx",yaw:0};
    first.fare??=newFareState();
    startFareError(first.fare,"tx","balance",performance.now());
    refreshGateMonitor();
    assert.equal(monitorAlarmAudio,null,"An IC balance error does not activate the station monitor");
    assert.equal(monitorLaneState(first).status,observedEg40Monitor?"残額不足":"");
    clearFareError(first.fare);
    first.unpaidAlarm=alarm("direction","tx");
    refreshGateMonitor();
    assert.equal(monitorAlarmAudio,null,"A direction warning without a breakthrough does not raise a no-ticket monitor error");
    first.unpaidAlarm=null;
    refreshGateMonitor();
    assert.equal(monitorAlarmAudio,null);
    startFareError(first.fare,"tx","unfinished",performance.now());
    refreshGateMonitor();
    assert.equal(monitorAlarmAudio,null,"A short IC touch alone must not start the monitor alarm");
    assert.equal(monitorLaneState(first,layoutLanes.indexOf(first)).status,"");
    assert.equal(monitorEg40Clips.size,0,"Only a no-ticket incident starts an EG40 monitor clip");
    if(observedEg40Monitor){
      first.unpaidAlarm={...alarm("no-ticket","tx"),afterUnfinished:true};
      refreshGateMonitor();
      assert.equal(monitorEg40Clips.size,0,"The sensor trip following a short touch is also silent at the board");
      first.unpaidAlarm=null;
    }
    clearFareError(first.fare);
    const earlier=gateAudio(first).system.source;
    gateSoundSettings.volume=60;
    gateSoundSettings.lanes[first.id]={volume:25};
    gateSoundSettings.monitorVolume=32;
    saveSoundSettings();
    assert.equal(earlier.volumeGain.gain.value,.25);
    assert(playSystemAnnouncement("unpaid-announcement",()=>true,null,second,"rx"));
    const spoken=gateAudio(second).system.source;
    playRainbowSound("rx",second);
    const layered=[...gateSoundOutput(second,"system").sources].at(-1);
    assert.equal(layered.buffer,recordingBuffer(chimeContext,"rainbow"));
    assert.equal(gateAudio(second).system.source,spoken);
    assert(!spoken.stopped);
    const rainbowLamp=hasCabinetSignals(second.faceData.rx)?"rx":"tx";
    second.unpaidAlarm={kind:"no-ticket",side:rainbowLamp,held:false};
    assert(operatingRoofLamp(rainbowLamp,"top-red",performance.now(),second));
    assert(!operatingRoofLamp(rainbowLamp,"top-white",performance.now(),second));
    assert(!layered.stopped,"The red alarm display leaves the rainbow audio playing");
    second.unpaidAlarm=null;
    layered.onended();
    assert.equal(gateAudio(second).system.source,spoken);
    spoken.onended();
    if(model.extras.station_shinkansen){
      gateSoundSettings.ticket={tx:"male",rx:"female"};
      gateSoundSettings.lanes[first.id].rx="off";
      const tx={side:"tx",phase:"ready"},rx={side:"rx",phase:"ready"};
      first.ticketOutlets={tx,rx};
      playTicketPickupVoice(first,tx);
      assert.equal(gateAudio(first).system.source,earlier);
      earlier.onended();
      advanceSystemAnnouncement(first,performance.now());
      const voice=[...gateSoundOutput(first,"system").sources].at(-1);
      assert.equal(voice.buffer,recordingBuffer(chimeContext,"ticket-male"));
      playTicketPickupVoice(first,rx);
      assert.equal([...gateSoundOutput(first,"system").sources].at(-1),voice);
    }
    first.unpaidAlarm=alarm("no-ticket","tx");
    refreshGateMonitor();
    if(model.extras.station_shinkansen){
      const source=monitorAlarmAudio.source;
      const clip=recordingBuffer(chimeContext,"monitor-alarm").samples;
      const {samples,sampleRate}=source.buffer;
      const secondOnset=Math.round(.45*sampleRate);
      assert.equal(samples.length-secondOnset,1.2*sampleRate);
      assert.equal(source.loop,true);
      assert.equal(source.loopStart,0);
      for(let i=0;i<samples.length;i++){
        assert.equal(samples[i],Math.fround((clip[i]??0)+(i>=secondOnset?(clip[i-secondOnset]??0):0)));
      }
      second.unpaidAlarm={...alarm("direction","rx"),breached:true};
      first.unpaidAlarm=null;
      refreshGateMonitor();
      assert.equal(monitorAlarmAudio.source,source,"Any remaining alarm keeps the set playing without a restart");
      second.unpaidAlarm=null;
      refreshGateMonitor();
      assert.equal(monitorAlarmAudio,null);
      assert.equal(source.stopped,true);
    }else{
      const [firstPlayback]=monitorEg40Clips;
      const source=firstPlayback.source;
      assert.notEqual(source.loop,true);
      assert.equal(source.volumeGain.gain.value,.32);
      const beforeMove=source.output.positionX.value;
      const firstAlarm=first.unpaidAlarm;
      assert.equal(monitorLaneState(first,layoutLanes.indexOf(first)).status,"無札");
      refreshGateMonitor();
      assert.equal(monitorEg40Clips.size,1);
      stationFixtures.board={...stationFixtures.board,x:-.7};
      refreshGateMonitor();
      assert.equal([...monitorEg40Clips][0].source,source);
      assert(Math.abs(source.output.positionX.value-beforeMove+1.8*cabinetLengthCm/100)<1e-8);
      first.unpaidAlarm=null;
      refreshGateMonitor();
      assert(!source.stopped,"Clearing the lane must leave the one-shot clip playing");
      source.onended();
      assert.equal(monitorEg40Clips.size,0);
      first.unpaidAlarm=firstAlarm;
      refreshGateMonitor();
      assert.equal(monitorEg40Clips.size,0,"A stable incident can sound only once");
      first.unpaidAlarm=null;
      second.unpaidAlarm=alarm("no-ticket","rx");
      refreshGateMonitor();
      assert.equal(monitorEg40Clips.size,1,"A new incident sounds even after another clip has ended");
      const next=[...monitorEg40Clips][0].source;
      second.unpaidAlarm=null;
      refreshGateMonitor();
      assert(!next.stopped);
      next.onended();
    }
    const savedBoard=stationFixtures.board;
    stationFixtures.board=null;
    first.unpaidAlarm=alarm("no-ticket","tx");
    refreshGateMonitor();
    assert.equal(monitorEg40Clips.size,0);
    assert(!monitorAlarmAudio);
    first.unpaidAlarm=null;
    stationFixtures.board=savedBoard;
    stopGateAudio(first);
    cardChime("pass",first,"tx");
    const movingSound=[...gateSoundOutput(first,"ic").sources].at(-1);
    const beforeMove=movingSound.output.positionZ.value;
    layoutProject={...layoutProject,cabinets:layoutProject.cabinets.map(cabinet=>
      ({...cabinet,offset:cabinet.offset+.25}))};
    positionLanes();
    assert.equal(layoutLanes.find(lane=>lane.id===first.id),first,"A layout edit keeps a live lane's identity");
    assert(Math.abs(movingSound.output.positionZ.value-beforeMove-.25*cabinetLengthCm/100)<1e-6);
    assert(passageErrorChime(null,false,null,null,first,"tx"));
    const warning=gateAudio(first).system.source;
    byId("beep-enabled").checked=false;
    byId("beep-enabled").listeners.change();
    assert(warning.stopped && movingSound.stopped,"Muting stops every playback output immediately");
    assert.equal([...liveGateSources(first)].length,0);
    byId("beep-enabled").checked=true;
    byId("beep-enabled").listeners.change();
    stopGateAudio(second);
    playRainbowSound("tx",second);
    const initialRainbow=gateAudio(second).rainbow;
    const lamp=hasCabinetSignals(second.faceData.rx)?"rx":"tx";
    second.rainbowLamps[lamp]=performance.now();
    playRainbowSound("rx",second);
    assert.equal(gateAudio(second).rainbow,initialRainbow);
    assert(operatingRoofLamp(lamp,"top-white",performance.now(),second),"The other end lights while its recording waits");
    initialRainbow.source.onended();
    const followingRainbow=gateAudio(second).rainbow;
    assert.equal(followingRainbow.side,"rx","The opposite end's audio begins after the first clip ends");
    followingRainbow.source.onended();
    cardChime("pass",first,"tx");
    const removedSound=[...gateSoundOutput(first,"ic").sources].at(-1);
    layoutProject={cabinets:[],settings:{}};
    positionLanes();
    assert(removedSound.stopped,"Removing a lane stops its audio");
  `);
  console.log("改札機別の3D音源、EG40監視盤の無札1回再生と再生完了までの継続を確認");
  process.exit(0);
}
if(process.argv.includes("--replay")){
  context.assert=assert;
  const run=context.runTrafficTest;
  run('byId("passenger-entry").value="tx"; startPassenger(); passenger.x=.25; togglePassengerWallet("slide");');
  elements["sensor-beams"].checked=false;
  event("replay-record","click");
  frame(17);
  run("passenger.x=.12;");
  frame(8);
  run("assert.equal(replay.frames.length,1);");
  frame(8.4);
  run("passenger.x=-.15;");
  frame(16.8);
  event("replay-record","click");
  run(`
    assert.equal(replay.frames.length,3);
    assert(replay.frames[1].time>=16 && replay.frames[1].time<=17);
    assert(replay.frames[2].time>=33 && replay.frames[2].time<=34);
    assert.equal(replay.frames[0].parts.find(part=>part.traveler).traveler.x,.25);
    assert.equal(replay.frames[2].parts.find(part=>part.traveler).traveler.x,-.15);
    const hand=replay.frames[2].parts.find(part=>part.traveler).recordedWallet;
    assert(hand.wrist.every(Number.isFinite) && hand.elbow.every(Number.isFinite));
    const first=replay.frames[0].parts.find(part=>part.data);
    assert(first.data===replay.frames[1].parts.find(part=>part.data).data,"Static meshes are shared");
    for(const captured of replay.frames){
      assert(captured.parts.some(part=>part.beam==="through"));
      assert(captured.parts.some(part=>part.beam==="reflective"));
    }
    globalThis.recordedDetection=index=>{
      const captured=replay.frames[index].sensors;
      return captured.lanes.find(({lane})=>lane.id===captured.selected).sample;
    };
    assert(recordedDetection(0).blocked.length>0);
    assert.notDeepEqual(recordedDetection(0).blocked,recordedDetection(1).blocked);
    assert(recordedDetection(1).reflective.length>0);
    passenger.x=.8;
  `);
  event("replay-open","click");
  frame(50);
  assert(elements["detection-monitor"].open);
  assert.match(elements["detection-status"].textContent,/^録画時/);
  const plotAtStart=elements["detection-plot"].innerHTML;
  run(`
    assert.equal(passenger.x,.8);
    assert(replay.buffers.size>0);
    const before=replay.view.azimuth;
    rotateView(10,0);
    assert.notEqual(replay.view.azimuth,before);
  `);
  set("replay-position","0.017","input");
  frame(50);
  run("assert.equal(replay.position,17); assert.equal(replay.sensorFrame,replay.frames[1].sensors);");
  assert.notEqual(elements["detection-plot"].innerHTML,plotAtStart);
  const detected=run('recordedDetection(1).reflective.filter(([,state])=>state==="detected").map(([id])=>id).join("、")');
  assert.equal(elements["detection-height-signals"].textContent,"身長測定センサ　反応 "+(detected||"なし"));
  set("replay-position","0","input");
  frame(50);
  assert.equal(elements["detection-plot"].innerHTML,plotAtStart,"Seeking backwards restores the recorded beam states");
  elements["replay-rate"].value="1";
  event("replay-play","click");
  frame(40);
  frame(120);
  run("assert(!replay.playing); assert.equal(replay.position,replayDuration());");
  event("replay-open","click");
  frame(50);
  run("assert.equal(replay.view,null); assert.equal(replay.sensorFrame,null); assert.equal(replay.buffers.size,0); assert.equal(passenger.x,.8);");
  assert.doesNotMatch(elements["detection-status"].textContent,/^録画時/);
  console.log("60fpsの3D録画、同じ間隔での重複防止、前後シークとセンサ状態の復元、運転画面への復帰を確認");
  process.exit(0);
}
const suiteFlag=["--concourse","--traffic","--audit","--control-errors","--reflective","--station","--station-party","--detection-monitor","--gate-regressions","--gate-flow"].find(flag=>process.argv.includes(flag));
if(suiteFlag){
  require({"--concourse":"./check_concourse.cjs","--traffic":"./check_traffic.cjs","--audit":"./check_audit.cjs","--control-errors":"./check_control_errors.cjs","--reflective":"./check_reflective.cjs","--station":"./check_station.cjs","--station-party":"./check_station_party.cjs","--detection-monitor":"./check_detection_monitor.cjs","--gate-regressions":"./check_gate_regressions.cjs","--gate-flow":"./check_gate_flow.cjs"}[suiteFlag])({context,vm,elements,assert,assertRecording,
    advance:dt=>{time+=dt;context.runTrafficTest("stepPassenger(performance.now());");}});
  process.exit(0);
}
throw new Error("Specify a test suite or run python3 scripts/test.py");
