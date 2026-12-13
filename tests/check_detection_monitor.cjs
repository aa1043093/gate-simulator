module.exports=({context,elements,assert})=>{
  const run=context.runTrafficTest;
  context.assert=assert;
  elements["detection-monitor"].open=true;
  elements["tracking-details"].open=true;
  elements["detection-show-signals"].checked=true;
  elements["detection-show-tracks"].checked=true;
  run(`
    const testCabinets=[newCabinet("main","tx",0),newCabinet("center","tx",cabinetWidth+standardClearance)];
    const [backLane]=deriveLayout({cabinets:testCabinets,settings:{}}).lanes;
    assert(backLane.valid && backLane.faceData.rx.rear);
    assert.equal(backLane.pairs.length,faceRayTemplates.length);
    for(const pair of backLane.pairs){
      assert.deepEqual(pair.tx.point.slice(0,2),pair.rx.point.slice(0,2));
    }
    const rearSideBeams=reflectiveBeams.filter(beam=>beam.emitter==="RX");
    for(const beam of rearSideBeams){
      const rear=reflectForLane(backLane,beam);
      const expected=rearReflectivePosition(beam)??faceBeamPoint(backLane,"rx",beam.start);
      assert.deepEqual(rear.start.slice(0,2),expected.slice(0,2));
      assert(Math.abs(rear.display_end[1]-rear.start[1]-(beam.display_end[1]-beam.start[1]))<1e-8);
    }
    if(layoutLanes.length===1){resetLayoutDraft();addLayoutLane("dual");assert(commitLayoutDraft());}
    globalThis.measureDetection=(targets,heightIds=[])=>{
      const object={targets,transmission:0,reflectance:50};
      blockedThrough=new Set(throughBeams.filter(beam=>optics.through(beam,object,opticalCabinets).blocked)
        .map(beam=>beam.id));
      const results=new Map(heightIds.map(id=>[id,{state:"detected"}]));
      reflectionLane=selectedLane();
      previousReflection=results;
      processSensorFrame(blockedThrough,results,performance.now());
      renderDetectionMonitor();
    };
    globalThis.testBody=x=>({min:[x-.075,0,-.04],max:[x+.075,.48,.04],transmission:0,reflectance:50});
    const rows=detectionSensorRows(selectedLane());
    const {window:{sensors:upper},body,flapUpper,flapLower}=rows;
    const heightRows=detectionLaneInfo(backLane).heightRows;
    assert.equal(heightRows.flatMap(row=>row.sensors).length,reflectiveBeams.length);
    for(const {id,x} of heightRows.flatMap(row=>row.sensors))
      assert.equal(x,reflectForLane(backLane,reflectiveBeams.find(beam=>beam.id===id)).start[0]);
    assert.equal(Object.values(rows).flatMap(row=>row.sensors).length,throughBeams.length);
    assert.equal(body.sensors.length,model.extras.station_shinkansen?2:6);
    assert.equal(flapUpper.sensors.length,4);
    assert.equal(flapLower.sensors.length,4);
    assert(flapUpper.sensors.every(sensor=>sensor.y>flapLower.sensors[0].y));
    assert(Object.values(rows).every(row=>row.sensors.every(sensor=>sensor.x===passageStations.get(sensor.id))));
    // The 3D meshes and the monitor must use the same complete beam layout.
    byId("object-on").checked=false;
    updateSimulation(false);
    const reference=[];
    for(const beam of throughBeams)appendTube(reference,beam.start,beam.end,.0019);
    assert.equal(opticalMeshes.through.count,reference.length/6);
    assert.equal(buildIdleOptics(selectedLane())[0].count,reference.length/6);
    const manualLane=selectedLane();
    resetGateLane(manualLane,"試験");
    assert.equal(opticalMeshes.through.count,reference.length/6,"Reset preserves the live light paths");
    assert.equal(detectionReading(manualLane).reflective.length,heightBeamStations.size);
    assert.equal(detectionReading(manualLane).travelers.length,0);
    finishLaneResets(manualLane.reset.endsAt);
    if(model.extras.station_shinkansen){
      assert(byId("through-result").textContent.includes("扉部 0 / 8 本"));
      const lane=selectedLane();
      startStation();
      const station=stationTraffic.get(lane.id);
      assert(station);
      withStationLane(station,()=>sampleStationLane(station,performance.now()));
      assert.equal(station.rays.filter(({beam})=>beam.row==="flap").length,8);
      drawStationBeams();
      assert.equal(station.meshes.through.count,reference.length/6);
      finishStation();
    }
    const sensor=upper[Math.floor(upper.length/2)];
    measureDetection([{min:[sensor.x-.007,sensor.y-.005,-.02],max:[sensor.x+.007,sensor.y+.005,.02],
      transmission:0,reflectance:50}],[heightSensorIds.tx[0]]);
    assert(blockedThrough.has(sensor.id));
    assert([...blockedThrough].every(id=>upper.some(dot=>dot.id===id)));
  `);
  const graphics=()=>elements["detection-plot"].innerHTML;
  const ranges=()=>graphics().match(/class="detection-range"/g)??[];
  const trackLabels=()=>[...graphics().matchAll(/<text class="detection-track-label"[^>]*>([^<]+)<\/text>/g)].map(match=>match[1]);
  const frameAttributes=()=>[...graphics().matchAll(/<rect class="detection-range"([^>]*)>/g)].map(match=>match[1]);
  const plotLayout=()=>graphics().match(/viewBox="[^"]+"|<text x="16" y="[^"]+">[^<]+<\/text>/g);
  assert.match(elements["detection-status"].textContent,/認識 0 人/);
  assert.match(graphics(),/fill="#17262c".*stroke=/);
  assert.match(graphics(),/>扉部・上段<\/text>/);
  assert.match(graphics(),/>扉部・下段<\/text>/);
  assert.match(graphics(),/<title>扉部・上段 F[34][LR]/);
  assert.match(graphics(),/<title>扉部・下段 F[12][LR]/);
  assert.match(graphics(),/身長・TX .* 検知<\/title>/);
  assert.match(graphics(),/身長・RX .* 計測なし<\/title>/);
  const dots=[...graphics().matchAll(/cy="([^"]+)"[^>]*><title>([^ ]+)/g)];
  const rowY=label=>[...new Set(dots.filter(([, ,row])=>row===label).map(([,y])=>Number(y)))];
  assert.deepEqual(["上側・窓内","扉部・上段","下側・筐体","扉部・下段"].map(rowY),
    [[92],[111],[130],[149]]);
  const heightLabels=[...graphics().matchAll(/<text x="16" y="([^"]+)">身長・(?:TX|RX)<\/text>/g)];
  assert.deepEqual(heightLabels.map(([,y])=>Number(y)),[58,77],"身長測定センサは透過型センサの上段");
  assert.equal(ranges().length,0);
  const emptyLayout=plotLayout();
  run(`
    globalThis.detectionEntrance=passageStations.get(boundaryBeams.tx);
    measureDetection([testBody(detectionEntrance)]);
    globalThis.detectionFirstId=activeSensorTravelers(passage)[0].id;
    for(let x=detectionEntrance-.025;x>.05;x-=.025)measureDetection([testBody(x)]);
    measureDetection([testBody(.035),testBody(detectionEntrance)]);
    assert.equal(activeSensorTravelers(passage).length,2);
    assert(activeSensorTravelers(passage).some(track=>track.id===detectionFirstId));
    for(const track of activeSensorTravelers(passage)){
      const {frontX,rearX,signals}=recognizedSensorPosition(track.session);
      const positions=signals.map(id=>passageStations.get(id));
      assert.equal(Math.min(frontX,rearX),Math.min(...positions));
      assert.equal(Math.max(frontX,rearX),Math.max(...positions));
    }
  `);
  assert.match(elements["detection-status"].textContent,/認識 2 人/);
  assert.equal(ranges().length,2);
  const firstLabel=run("detectionTrackLabel(activeSensorTravelers(passage).find(track=>track.id===detectionFirstId).handle)");
  assert(graphics().includes(firstLabel));
  assert(trackLabels().some(label=>label.endsWith("　判定待ち")));
  assert.deepEqual(plotLayout(),emptyLayout,"旅客が現れても図の段や縮尺を動かさない");
  assert.match(elements["tracking-table"].textContent,/前端 P/);
  assert.equal(elements["tracking-table"].textContent.match(/ID: /g).length,2);
  const pendingFrames=frameAttributes();
  assert(pendingFrames.every(frame=>frame.includes('fill="none"') && frame.includes('stroke-dasharray="5 3"')));
  const colors=pendingFrames.map(frame=>frame.match(/stroke="([^"]+)"/)[1]);
  assert.equal(new Set(colors).size,2);
  run(`
    for(const track of activeSensorTravelers(passage)){
      Object.assign(track.session,{decided:true,paid:track.id===detectionFirstId});
    }
    renderDetectionMonitor();
  `);
  assert(trackLabels().includes(firstLabel+"　有償"));
  assert(trackLabels().some(label=>label.endsWith("　無償")));
  const decidedFrames=frameAttributes();
  const geometry=frame=>frame.match(/\s(?:x|y|width|height)="[^"]+"/g);
  assert.deepEqual(decidedFrames.map(geometry),pendingFrames.map(geometry));
  assert.deepEqual(decidedFrames.map(frame=>frame.match(/stroke="([^"]+)"/)[1]),colors);
  assert(decidedFrames.some(frame=>frame.includes('fill-opacity=".13"')));
  assert(decidedFrames.some(frame=>frame.includes('fill="url(#detection-hatch-')));
  assert(decidedFrames.every(frame=>!frame.includes("stroke-dasharray")));
  assert.match(graphics(),/<pattern id="detection-hatch-\d+"[^>]*patternTransform="rotate\(45\)"/);
  for(const [,top,label] of graphics().matchAll(/<g class="detection-track">\s*<rect[^>]* y="(\d+)"[\s\S]*?<text class="detection-track-label"[^>]* y="(\d+)"/g))
    assert(Number(label)+4<Number(top),"判定を同じ旅客の追跡枠の上に出す");
  assert.deepEqual(plotLayout(),emptyLayout,"判定が確定しても図の段や縮尺を動かさない");
  run(`
    const live=blockedThrough;
    blockedThrough=new Set();
    renderDetectionMonitor();
    assert.equal(activeSensorTravelers(passage).length,2);
    assert(detectionReading(selectedLane()).travelers.every(track=>track.position===null),
      "Residual tracking state has no visible frame after all beams clear");
    const split=coherentPositionRanges([{low:0,high:2,signals:["near"]},
      {low:positionStations.length-3,high:positionStations.length-1,signals:["far"]}],null,"tx");
    assert.deepEqual(split.map(range=>range.signals[0]),["far"],"Disjoint samples cannot form one body");
    blockedThrough=live;
    renderDetectionMonitor();
  `);
  run(`
    const savedPassage=passage;
    const savedBlocked=new Set(blockedThrough);
    replay.recording=true;
    replay.start=null;
    beginReplayFrame(performance.now());
    endReplayFrame();
    stopReplayRecording();
    passage=newPassage();
    blockedThrough.clear();
    toggleReplayView();
    globalThis.restoreDetectionAfterReplay=()=>{
      toggleReplayView();
      passage=savedPassage;
      blockedThrough=savedBlocked;
      renderDetectionMonitor();
    };
  `);
  assert.match(elements["detection-status"].textContent,/録画時　認識 2 人/);
  assert.equal(ranges().length,2);
  assert(graphics().includes(firstLabel));
  assert(trackLabels().includes(firstLabel+"　有償"));
  run("restoreDetectionAfterReplay()");
  elements["sim-status-panel"].open=true;
  run(`
    const credited=activeSensorTravelers(passage).find(track=>track.id===detectionFirstId);
    const a=addFareCredit(fare,"adult","ICカード");
    Object.assign(a,{side:"tx",cardId:"A"});
    const b=addFareCredit(fare,"child","きっぷ");
    Object.assign(b,{side:"tx",ticketCount:2});
    assignFareCredit(credited,a,"tx");
    fare.surplus=true;
    fare.surplusAt=performance.now()+2200;
    renderCreditDetails(performance.now());
  `);
  assert.match(elements["fare-credit-detail"].textContent,/割当済み 1 件.*未割当 1 件.*2\.2 秒/);
  const [assigned,unassigned]=elements["fare-credit-list"].options;
  assert.equal(assigned.textContent,"入場・大人・ICカード A・割当先 "+firstLabel);
  assert.equal(unassigned.textContent,"入場・小児・きっぷ 2枚・余り・未割当");
  elements["detection-show-signals"].checked=false;
  run("renderDetectionMonitor()");
  assert.doesNotMatch(graphics(),/detection-sensor/);
  assert.equal(ranges().length,2);
  elements["detection-show-signals"].checked=true;
  elements["detection-show-tracks"].checked=false;
  run("renderDetectionMonitor()");
  assert.match(graphics(),/detection-sensor/);
  assert.equal(ranges().length,0);
  assert.equal(trackLabels().length,0);
  elements["detection-show-tracks"].checked=true;

  run(`
    for(const paid of [false,true]){
      passage=newPassage();
      const heights=paid?[...heightSensorIds.tx,...heightSensorIds.rx]:[];
      const from=passageStations.get(boundaryBeams.tx);
      for(let x=from+.12;x>-.65;x-=.02)measureDetection([testBody(x)],heights);
      if(passage.side)processSensorFrame(new Set([terminalBeams.rx[0]]),new Map(),performance.now());
      measureDetection([]);
      const sample=detectionReading(selectedLane());
      assert.equal(sample.travelers.length,0);
      assert.equal(sample.lastVerdict?.paid,paid,"退出後もセンサで実際に判定された結果を保持する");
      assert(byId("detection-last-verdict").textContent.endsWith(paid?"有償":"無償"));
    }
  `);
  run(`
    stopPassenger();
    byId("operation-mode").value="inspect";
    renderDetectionMonitor();
    assert(detectionSample(selectedLane()));
    byId("operation-mode").value="operate";
    const other=layoutLanes.find(l=>l.valid && l!==selectedLane());
    byId("detection-lane").value=other.id;
    renderDetectionMonitor();
    assert(!detectionSample(other));
    assert.equal(activeLane(),selectedLane());
    startStation();
    stepStationLane(stationTraffic.get(other.id),performance.now(),0);
    assert(detectionSample(other).blocked===stationTraffic.get(other.id).blocked);
    assert(detectionSample(other).passage===stationTraffic.get(other.id).passage);
    addFareCredit(selectedLane().fare,"adult","ICカード");
    addFareCredit(other.fare,"adult","ICカード");
    other.fare.surplus=true;
    other.fare.surplusAt=performance.now()+4000;
    resetGateLane(other,"監視盤");
    const station=stationTraffic.get(other.id);
    const actor=makeStationActor("tx",{figure:"man",baggage:""},stationProfile);
    // Put the shin, not the origin between both heels, on the bottom beam.
    Object.assign(actor,{x:passageStations.get(boundaryBeams.tx)+.02*stationMeters,z:0,phase:"cross"});
    station.actors.push(actor);
    stepStationLane(station,performance.now(),0);
    drawStationBeams();
    renderDetectionMonitor();
    assert.equal(other.fare.credits.length,0);
    assert.equal(other.fare.surplus,false);
    assert.equal(other.fare.surplusAt,null);
    assert.equal(selectedLane().fare.credits.length,1);
    assert(detectionSample(other));
    assert(detectionReading(other).blocked.includes(boundaryBeams.tx));
    assert.equal(detectionReading(other).travelers.length,0);
    assert(station.meshes.throughBlocked.count>0);
    startReplayRecording();
    beginReplayFrame(performance.now());
    drawStationBeams();
    endReplayFrame();
    stopReplayRecording();
    const capture=replay.frames.at(-1);
    const snapshot=capture.sensors.lanes.find(({lane})=>lane.id===other.id);
    assert(snapshot.reset && snapshot.sample.blocked.includes(boundaryBeams.tx));
    assert(capture.parts.some(part=>part.beam==="through"));
  `);
  assert.match(elements["detection-status"].textContent,/リセット中/);
  assert.match(elements["tracking-table"].textContent,/追跡データなし/);
  assert.equal(trackLabels().length,0);
  assert.match(graphics(),/fill="#17262c"/);
  run(`
    const other=layoutLanes.find(lane=>lane.id===byId("detection-lane").value);
    const station=stationTraffic.get(other.id);
    if(model.extras.station_shinkansen){
      stepStationLane(station,other.reset.endsAt,0);
      assert(other.reset,"Keep resetting a second lane occupied by an NPC");
    }
    station.actors.length=0;
    stepStationLane(station,other.reset.endsAt+40,0);
    assert.equal(other.reset,null);
    renderDetectionMonitor();
    assert.equal(other.fare.credits.length,0);
    assert(detectionSample(other));
  `);
  assert.match(elements["detection-status"].textContent,/認識 0 人/);
  console.log("物理遮光と認識の分離、2人の追跡IDと表示の切替、通路選択、対象号機のみの正券消去を確認");
};
