module.exports=({context,assert,elements,advance})=>{
  const run=context.runTrafficTest;
  context.assert=assert;
  run(`
    const lane=activeLane(), side=hasLaneMagneticReader(lane,"tx")?"tx":"rx";
    fare=lane.fare=newFareState();
    fare.side=side;
    addFareCredit(fare,"adult","残留した正券");
    prepareChime();
    startFareError(fare,side,"magnetic-sequence",0);
    fare.magneticErrorTicket={phase:"ready"};
    fare.errorSoundPending=true;
    const deferred=!!model.extras.station_shinkansen;
    assert.equal(gateBlockedSide(),deferred?null:side);
    assert.equal(restingFlapClosed(lane,farPair(side)),!deferred);
    assert.equal(operationIndicator(side,"ic",0),"off");
    assert(!canRead(side) && !canRead(oppositeSide(side)));
    assert.equal(serviceFareErrorSound(lane),!deferred);
    assert.equal(fare.errorSoundPending,deferred);
    assert(!advanceFare(fare,3400,false).includes("error-cleared"),"先に通路を出ても、券が残っている");
    fare.magneticErrorTicket.phase="taken";
    assert(!advanceFare(fare,3500,true).includes("error-cleared"),"券を取っても、旅客が残っている");
    assert(advanceFare(fare,3900,false).includes("error-cleared"));
    startFareError(fare,side,"balance",4000);
    assert.equal(operationIndicator(side,"ic",4000),"red");
    assert(!beginCardRead(fare,side,"adult",4100));
    clearFareError(fare);

    if(layoutLanes.filter(lane=>lane.valid).length<2){
      resetLayoutDraft();addLayoutLane("dual");assert(commitLayoutDraft());
    }
    const first=layoutLanes.findIndex(lane=>lane.valid),second=layoutLanes.findIndex((lane,index)=>lane.valid && index!==first);
    assert(chooseLane(first));
    byId("reflect-model").value="limited";
    storeLaneOpticalControls();
    byId("pitch").value="18";
    configureReflective({target:byId("pitch"),type:"input"});
    assert(chooseLane(second));
    assert.equal(byId("reflect-model").value,"legacy");
    assert.equal(byId("pitch").value,37);
    assert.equal(reflectiveSettings({},layoutLanes[first]).pitch,18);
    assert(chooseLane(first));
    assert.equal(byId("reflect-model").value,"limited");
    assert.equal(byId("pitch").value,18);
    const prepared=prepareSimulatorSettings(exportSimulatorSettings());
    assert.equal(prepared.reflection.lanes[activeLane().id].profiles.standard.common.pitch,18);
    const pair=standardPair("dual",0);
    const [normal]=deriveLayout({cabinets:pair,settings:{}}).lanes;
    const widePair=[pair[0],{...pair[1],offset:cabinetWidth+wideClearance}];
    const [wide]=deriveLayout({cabinets:widePair,settings:{}}).lanes;
    assert(wide.nativeWide && wide.pairs.length>normal.pairs.length);
    for(const side of laneSides)for(const port of normal.faceData[side].ports){
      const same=wide.faceData[side].ports.find(item=>item.id===port.id);
      const offset=wide.faceData[side].cabinet.offset-normal.faceData[side].cabinet.offset;
      assert(same && same.point.every((coord,i)=>Math.abs(coord-port.point[i]-(i===2?offset:0))<1e-8),
        "追加分以外のセンサは同じ筐体座標にある");
    }
    if(model.extras.station_shinkansen){
      const coordinates=(name,material,axis)=>opaque.find(({object})=>object.meshName===name &&
        (!material || object.tag===material)).object.vertices.filter((_,index)=>index%6===axis);
      const bars=coordinates("TX pocket sensor bars tx-end",null,2);
      const standardBack=coordinates("TX standard flap pocket tx-end","pocket-back",2);
      const wideBack=coordinates("TX wide housing tx-end","wide-pocket-steel",2);
      const mountingPlane=Math.min(...standardBack);
      assert(Math.abs(mountingPlane-Math.min(...wideBack))<1e-6);
      assert(Math.min(...bars)<=mountingPlane && Math.max(...bars)>mountingPlane);
      for(const pair of model.extras.beams.filter(beam=>beam.row==="flap")){
        assert(pair.start[2]>Math.max(...bars) && pair.start[2]-Math.max(...bars)<.0003);
      }
    }

    const profile={...readStationProfile(),ticket:1,errors:0};
    assert.equal(Array.from({length:100},()=>stationNextArrival("tx",profile)).filter(p=>p.magnetic).length,1);
    assert.equal(stationArrivalMedia.ic,99);
    assert.equal(stationArrivalMedia.ticket,1);

    const phoneTraveler=makeStationActor("tx",{figure:"woman",magnetic:false,phone:true,baggage:""});
    for(let frame=0;frame<65;frame++)advancePassengerGait(phoneTraveler,0,1/60);
    assert(phoneTraveler.phoneTap && phoneTraveler.phoneLook>.7);
    const travelerMeshes={},staffMeshes={};
    updatePassengerMeshes(performance.now(),false,phoneTraveler,null,travelerMeshes);
    updatePassengerMeshes(performance.now(),false,stationClerk,null,staffMeshes);
    assert(travelerMeshes.phoneScreen.count>0 && staffMeshes.capVisor.count>0);
    for(const part of ["uniformShirt","uniformLapels","uniformTie","uniformStripe","uniformMetal","uniformBadge","capBand"])
      assert(staffMeshes[part].count>0,part);
    const summerMeshes={},vestMeshes={};
    updatePassengerMeshes(performance.now(),false,{...stationClerk,uniformStyle:"summer"},null,summerMeshes);
    updatePassengerMeshes(performance.now(),false,{...stationClerk,uniformStyle:"vest"},null,vestMeshes);
    assert(summerMeshes.uniformBadge.count>0 && vestMeshes.uniformShirt.count>0);
    assert(!summerMeshes.uniformTie && !vestMeshes.uniformTie);
    const now=performance.now();
    phoneTraveler.ambientCue={kind:"behind",side:1,at:now-800,seconds:2};
    assert(passengerAmbientArm(phoneTraveler,now,1,passengerPlacement(phoneTraveler)));
    phoneTraveler.jogging=true;
    assert.equal(passengerAmbientArm(phoneTraveler,now,1,passengerPlacement(phoneTraveler)),null);

    const paperTraveler=makeStationActor("tx",{figure:"man",magnetic:true,phone:true,phoneHand:1,baggage:""});
    Object.assign(paperTraveler,{x:0,z:0,facing:0,magneticReach:"insert",reader:[-.14,.58,-.16]});
    paperTraveler.cardAt=beginMediaReach(paperTraveler,paperTraveler.reader,now);
    paperTraveler.cardUpAt=paperTraveler.cardAt+110;
    let hands=passengerLimbs(paperTraveler,now+65).filter(limb=>limb.armJoints);
    assert.equal(hands.find(limb=>limb.card).armJoints.side,-1);
    assert.equal(hands.find(limb=>limb.phone).armJoints.side,1);
    const pinch=hands.find(limb=>limb.card).armJoints, ticketMesh=[];
    appendPassengerFareMedia(ticketMesh,pinch,true);
    const forward=unit(sub(pinch.tip,pinch.wrist));
    assert(ticketMesh.every(Number.isFinite) && dot(sub(ticketMesh.slice(0,3),pinch.wrist),forward)>0);
    const phoneMesh={phone:[],phoneScreen:[],skin:[]}, grip=hands.find(limb=>limb.phone).phone;
    appendPassengerPhone(phoneMesh,grip);
    const screenNormal=phoneMesh.phoneScreen.slice(3,6);
    assert(phoneMesh.phone.length && phoneMesh.phoneScreen.length);
    assert(Object.values(phoneMesh).flat().every(Number.isFinite));
    assert(Object.values(phoneMesh).every(mesh=>mesh.length%6===0));
    assert(Math.hypot(...screenNormal)>.99);
    assert(Math.hypot(...sub(phoneMesh.phoneScreen.slice(0,3),grip.palm))>grip.radius);

    paperTraveler.reader=[.14,.58,-.16];
    paperTraveler.cardAt=beginMediaReach(paperTraveler,paperTraveler.reader,now);
    paperTraveler.cardUpAt=paperTraveler.cardAt+110;
    assert(paperTraveler.cardAt>now && paperTraveler.phoneTransfer.to===-1);
    assert.equal(passengerPhonePose(paperTraveler,now+60).hand,1);
    hands=passengerLimbs(paperTraveler,paperTraveler.cardAt+65).filter(limb=>limb.armJoints);
    assert.equal(hands.find(limb=>limb.card).armJoints.side,1);
    assert.equal(hands.find(limb=>limb.phone).armJoints.side,-1);
    assert.equal(Object.keys(stationDialogues).length,45);
    assert.equal(Object.values(stationDialogues).flat().length,731);
    assert.equal(stationCallGroup({incident:{kind:"rainbow",admissionEvading:true}}),"admissionDeparture");
    assert.equal(stationCallGroup({incident:{kind:"ticket",fareError:"unfinished"}}),"unfinished");
    assert.equal(stationCallGroup({incident:{kind:"ticket",fareError:"magnetic-sequence"}}),"paperSequence");
    assert.equal(stationCallGroup({incident:{kind:"rainbow"},response:"escort",resumed:true}),"rediscovered");
    const sample={p:phoneTraveler,incident:{at:now}};
    const lines=stationDialogues.counterGreeting;
    assert.equal(new Set(lines.map(()=>stationDialogue(sample,"counterGreeting"))).size,lines.length);

    const bag=heldTote(phoneTraveler,upperBodyTransform(phoneTraveler));
    const cloth=[],stitched=[];
    appendToteCloth(cloth,stitched,bag.cloth);
    assert(cloth.length && stitched.length && [...cloth,...stitched].every(Number.isFinite));
    assert(Math.abs((bag.grip[1]-bag.rimY)*cabinetLengthCm-11)<.001,"本体の位置を保ち、持ち手の高さを短くする");
  `);
  const click=id=>elements[id].listeners.click({target:elements[id]});
  elements["station-entry-rate"].value="0";
  elements["station-exit-rate"].value="0";
  run(`
    const random=Math.random;
    let entropy=0;
    Math.random=()=>++entropy/3;
    try{
      const arrivals=()=>Array.from({length:12},()=>{
        const p=stationNextArrival("tx",readStationProfile());
        return [p.height,p.speed,p.baggage,p.originZ,p.phoneTap];
      });
      startStation();
      const seed=stationBehaviorSeed, first=arrivals();
      stopStationInflux();
      startStation();
      assert.equal(stationBehaviorSeed,seed,"流入を再開しても同じ駅運用の続き");
      finishStation();
      startStation();
      assert.notEqual(stationBehaviorSeed,seed);
      assert.notDeepEqual(arrivals(),first,"駅運用をやり直すと旅客の生成系列が変わる");
      finishStation();
      assert.equal(entropy,2);
    }finally{Math.random=random;}
  `);
  click("station-start");
  run(`stationBacklog.tx.push(stationNextArrival("tx",readStationProfile()));`);
  click("station-stop");
  advance(1000);
  assert(run("stationOperating && !stationAccepting && stationTraffic.size>0"));
  assert(run("!stationBacklog.tx.length && !stationDestinations.length"),"停止前の未登場分も流入させない");
  click("station-finish");
  assert(run("!stationOperating && stationTraffic.size===0"));

  click("station-layout-open");
  click("station-kind-counter");
  elements["station-counter-end"].value="left";
  elements["station-counter-gap"].value="1.30";
  elements["station-counter-clerk"].checked=true;
  elements["station-counter-staffed"].checked=true;
  click("station-counter-dock");
  click("station-layout-apply");
  run(`
    // Put the console far from the clerk's normal assignment.
    stationFixtures.counter.consoleOffset=.40;
    updateStationEquipment();
    syncStationStaff();
    const staff=[...stationStaff.values()].find(person=>person.stationRole==="counter");
    if(staff)assert(!stationLaneMouth(staff.x,staff.z));
  `);
  elements["station-scenario"].value="staffed";
  click("station-add-scenario");
  click("station-add-scenario");
  let queued=false;
  for(let ms=0;ms<45000;ms+=33){
    advance(33);
    queued||=run('stationDestinations.some(item=>item.state==="queue" && item.staffedPass)');
  }
  assert(queued,"先に通る旅客の後ろで順番を待つ");
  assert(run('simulationLog.some(event=>event.category==="係員操作ゲート" && event.message==="開扉指令" && event.details.source==="station-staff")'));
  assert.equal(run('simulationLog.filter(event=>event.category==="有人改札" && event.message==="駅員の案内で通過").length'),2);
  run(`
    assert(ensureStationRuntime());
    const contact=stationAssistanceTarget("tx",{staffedOnly:true}),clerk=stationStaff.get(contact.id);
    const p=makeStationActor("tx",{figure:"woman",baggage:"",magnetic:true,bad:false});
    const item=staffedStationDestination(p,contact),away=stationFixturePoint(clerk.home,[-.84*stationMeters,0,0]);
    Object.assign(clerk,{x:away[0],z:away[2],returning:false,homeObstruction:null});
    Object.assign(p,staffedWaitPoint(contact.edge,p,1));
    item.state="queue";
    stationDestinations.push(item);
    stepStationConcourse(performance.now(),0);
    assert.equal(item.state,"queue","離席した駅員を窓口応対中にしない");
    assert(clerk.returning);
    globalThis.windowReturnProbe={item,clerk,away};
  `);
  let sawClerkAtWindow=false;
  for(let ms=0;ms<24000 && run("!windowReturnProbe.item.done");ms+=33){
    advance(33);
    sawClerkAtWindow||=run("windowReturnProbe.item.state==='service' && stationCounterAtPost(windowReturnProbe.clerk)");
  }
  assert(sawClerkAtWindow,"客が待っているときは移動して窓口で応対する");
  assert(run("windowReturnProbe.item.p.passed"),"復帰後、窓口の旅客が有人改札を通過する");
  run(`
    const contact=stationAssistanceTarget("tx",{staffedOnly:true});
    const first=makeStationActor("tx",{figure:"woman",baggage:""});
    const next=makeStationActor("tx",{figure:"man",baggage:""});
    const clerk=stationStaff.get(contact.id), gate=stationGateState(contact.id);
    const passing={p:first,state:"staffed-cross",counterId:contact.id,enteredStaffedGate:true,windowStaff:clerk};
    const waiting={p:next,state:"queue",counterId:contact.id,staffedPass:true};
    Object.assign(first,{x:contact.gateX-.20*stationMeters,z:contact.z});
    Object.assign(next,staffedWaitPoint(contact.edge,next,1));
    next.x+=.24*stationMeters;
    Object.assign(gate,{automatic:passing,target:-1,angle:-1});
    clerk.consolePress=null;
    stationDestinations.push(passing,waiting);
    try{
      stepStationConcourse(performance.now(),.033);
      assert.equal(passing.state,"staffed-cross");
      assert.equal(waiting.state,"service","通行の邪魔にならない位置で次の応対を始める");
      stepStationConcourse(performance.now()+3100,.033);
      assert.equal(waiting.state,"service","確認を終えても通行が重なる向きには案内しない");
    }finally{
      stationDestinations.splice(-2);
      Object.assign(gate,newStationGate(),{automatic:null,autoClosing:null,emptyFor:0});
    }
  `);
  run(`
    assert(ensureStationRuntime());
    const guest=makeStationActor("tx",{figure:"man",magnetic:true,bad:false,baggage:""});
    const counter=stationAssistanceTarget("tx",{p:guest,staffedOnly:true});
    assert(counter);
    guest.originZ=counter.z;
    const lanes=[...stationTraffic.values()].filter(station=>stationLaneAccepts(station.lane,guest));
    const old=lanes.map(station=>station.queues.tx);
    lanes.forEach(station=>station.queues.tx=Array.from({length:3},()=>makeStationActor("tx",{magnetic:true,bad:false})));
    stationBacklog.tx.push(guest);
    routeStationArrivals(performance.now(),0);
    lanes.forEach((station,i)=>station.queues.tx=old[i]);
    assert(stationDestinations.some(item=>item.p===guest && item.staffedPass));
    globalThis.ordinaryStaffedGuest=guest;
  `);
  for(let ms=0;ms<20000 && !context.ordinaryStaffedGuest.passed;ms+=33)advance(33);
  assert(context.ordinaryStaffedGuest.passed,"混雑を避けて有人改札を選んだ通常の旅客も駅員の開扉で通過する");
  click("station-finish");
  for(const source of ["scenario","arrival"]){
    if(source==="scenario"){
      elements["station-scenario"].value="staffed-return";
      click("station-add-scenario");
      run("globalThis.returningGuest=stationDestinations.find(item=>item.staffedHelp);");
    }else run(`
      assert(ensureStationRuntime());
      const guest=makeStationActor("rx",{figure:"woman",baggage:"",magnetic:true,bad:true});
      const contact=stationAssistanceTarget("rx",{p:guest,staffedOnly:true});
      guest.originZ=contact.z;
      const lanes=[...stationTraffic.values()].filter(station=>stationLaneSupports(station.lane,guest));
      const old=lanes.map(station=>station.queues.rx);
      lanes.forEach(station=>station.queues.rx=Array.from({length:3},()=>makeStationActor("rx",{magnetic:true,bad:false})));
      stationBacklog.rx.push(guest);
      routeStationArrivals(performance.now(),0);
      lanes.forEach((station,i)=>station.queues.rx=old[i]);
      globalThis.returningGuest=stationDestinations.find(item=>item.p===guest);
    `);
    assert(run("returningGuest?.staffedHelp && !returningGuest.staffedPass"));
    let served=false,returned=false;
    for(let ms=0;ms<26000 && run("!returningGuest.done");ms+=33){
      advance(33);
      served||=run('returningGuest.state==="service"');
      returned||=run('returningGuest.state==="staffed-return"');
    }
    assert(served && returned,source+"の旅客が駅員の応対を受けて引き返す");
    assert(run("returningGuest.done && !returningGuest.p.passed"));
    assert(run(`(() => {
      const {p,counterId}=returningGuest, side=p.side==="tx"?1:-1;
      const contact=stationAssistanceTarget(p.side,{p,staffedOnly:true,preferred:counterId});
      return (p.x-contact.gateX)*side>stationMeters && stationGateState(contact.id).target===0;
    })()`),"来た側に戻り、駅員はゲートを開けない");
    click("station-finish");
  }
  const counterOptions=run("JSON.stringify(stationFixtures.counter)");
  for(const [style,clerks,consoleOffset,gap,gate] of [
    ["standard",3,.49,1.30,"swing"], ["u",3,.66,1.30,"swing"], ["u",1,-.66,1.30,"swing"],
    ["standard",1,0,.85,"open"],
  ]){
    run(`
      const [style,clerks,consoleOffset,gap,gate]=${JSON.stringify([style,clerks,consoleOffset,gap,gate])};
      const cabinet=physicalCabinets.at(-1);
      stationFixtures.counter={...${counterOptions},style,clerks,consoleOffset,gate,
        x:gateX(cabinet),z:cabinet.offset+cabinetWidth/2+(gap+.24)*stationMeters};
      updateStationEquipment();
      syncStationStaff();
      startStation();
      const passage=stationPassages()[0];
      assert(passage,"設定できる最小幅でも有人通路が作られる");
      const {edge}=passage;
      const guests=["tx","rx","tx","rx"].map((side,index)=>{
        const p=makeStationActor(side,{figure:index%2?"woman":"man",magnetic:true,bad:false,
          baggage:index%3===0?"suitcase":"",largeCase:true});
        const direction=side==="tx"?1:-1;
        Object.assign(p,{x:edge.x+direction*(2.3+index*.57)*stationMeters,z:edge.z+((index%3)-1)*.19*stationMeters});
        return {p,state:"walk",counterId:passage.id,staffedPass:true};
      });
      stationDestinations.push(...guests);
      globalThis.staffedFlow={guests,start:performance.now(),gate:stationGateState(passage.id)};
    `);
    for(let ms=0;ms<60000 && run("staffedFlow.guests.some(item=>!item.done) || staffedFlow.gate.angle!==0");ms+=40)advance(40);
    const label=style+" / "+clerks+"人 / "+consoleOffset;
    const state=()=>run(`JSON.stringify({
      guests:staffedFlow.guests.map(({p,state,done,windowStaff})=>({state,done,side:p.side,x:p.x,z:p.z,passed:p.passed,staff:windowStaff?.id})),
      staff:[...stationStaff.values()].map(p=>({id:p.id,x:p.x,z:p.z,home:p.home,post:p.homeObstruction?.point,
        returning:p.returning,job:p.job?.phase,crossing:p.crossing?.phase,atPost:stationCounterAtPost(p)})),
      gate:{angle:staffedFlow.gate.angle,target:staffedFlow.gate.target,emptyFor:staffedFlow.gate.emptyFor,
        plan:staffedFlow.gate.consoleApproach?.stance}
    })`);
    const allPassed=run("staffedFlow.guests.every(item=>item.p.passed && item.done)");
    assert(allPassed,label+"で全員が応対後に通過し、通路を空ける"+(allPassed?"":" "+state()));
    if(gate==="swing"){
      assert(run(`simulationLog.some(event=>event.ms>=staffedFlow.start && event.category==="係員操作ゲート" &&
        event.message==="開扉指令" && event.details.source==="station-staff")`),label+"で駅員が操作卓を押す");
      assert.equal(run("staffedFlow.gate.angle"),0,label+"で最後の客の退出後に閉扉する");
    }
    click("station-finish");
  }
  run(`stationFixtures.counter=${counterOptions}; updateStationEquipment(); syncStationStaff();`);
  run(`
    const index=layoutLanes.findIndex(lane=>lane.valid && stationLaneDirection(lane,"tx") && hasLaneMagneticReader(lane,"tx"));
    assert(index>=0 && chooseLane(index));
    byId("passenger-entry").value="tx";
    placeStationPlayer();
    const station=stationPlayer.station,lane=station.lane;
    const point=magneticPoint(lane,"tx","return");
    const blocked=makeStationActor("tx",{figure:"man",magnetic:true,bad:false,baggage:""});
    Object.assign(blocked,{queuedIn:station,phase:"retreat",x:.86,z:0,readResult:"error"});
    assert(disposeStationActor(station,blocked,performance.now()));
    const rerouted=stationDestinations.find(item=>item.p===blocked);
    assert(rerouted?.staffedHelp && rerouted.staffedPass,"券を確認できる客はエラー後に有人通路へ向かう");
    stationDestinations.splice(stationDestinations.indexOf(rerouted),1);
    const late=makeStationActor("tx",{figure:"man",magnetic:true,bad:true,baggage:"",stopAtReader:false,continueOnError:false});
    const flap=barrierX[farPair("tx")], now=performance.now();
    station.flaps[farPair("tx")].value=0;
    Object.assign(late,{phase:"reading",x:flap+.012,z:0,moveSpeed:.45,magneticTicket:null});
    station.actors.push(late);
    withStationLane(station,()=>{
      const invalid={owner:late.magneticOwner,side:"tx",phase:"reading",slot:"inlet",readyAt:now,
        media:{type:"blank",kind:"adult",count:1}};
      lane.ticketHandler=invalid;
      advanceMagneticHandlers(now,[lane]);
      stepStationActor(station,now,1/30);
      assert.equal(late.lateErrorPickup,invalid);
      for(let step=1;step<25 && invalid.phase!=="taken";step++){
        const time=now+step*34;
        advanceMagneticHandlers(time,[lane]);
        stepStationActor(station,time,1/30);
        assert(late.x<=flap+.012,"扉を抜けたあと、取り直しのために引き返さない");
        if(lane.ticketPickup?.traveler===late)assert(late.x<flap);
      }
      assert.equal(invalid.phase,"taken");
    },late);
    station.actors.pop();
    clearFareError(lane.fare);
    Object.assign(stationPlayer,{x:point[0]-gateX(lane),z:clamp(point[2]-lane.offset,-lane.width/2+.06,lane.width/2-.06)});
    const owner=Symbol();
    lane.ticketOutlets.tx={phase:"ready",side:"tx",slot:"return",owner,media:{type:"single",kind:"adult",count:1}};
    takeMagnetic();
    assert(lane.ticketPickup?.traveler===stationPlayer,"操作中の旅客が他の旅客のきっぷを取れる");
  `);
  advance(300);
  assert(run('simulationLog.some(event=>event.category==="磁気券" && event.message==="受け取り" && event.details.otherTraveler)'));
  run(`
    const {station}=stationPlayer,lane=station.lane;
    const operatingMode=lane.mode,machine=lane.machine,returnTicketGate=lane.returnTicketGate;
    lane.mode="both";
    lane.machine="dual";
    for(const lockUntilPickup of model.extras.entrance_fill?[false,true]:[false]){
      lane.returnTicketGate=lockUntilPickup;
      for(const side of laneSides){
        const traveler=makeStationActor(side,{figure:"man",magnetic:true});
        const ticket={phase:"ready",side,slot:"return",owner:traveler.magneticOwner};
        lane.ticketOutlets={[side]:ticket};
        Object.assign(stationPlayer,{x:1.45,z:0});
        assert(flagDepartedMagnetic(lane,traveler,side,performance.now()));
        assert.equal(restingFlapClosed(lane,farPair(side)),!model.extras.station_shinkansen,
          "The Shinkansen flap still follows the ordinary passage timer");
        assert(!restingFlapClosed(lane,farPair(oppositeSide(side))),"Keep the other flap open after departure");
        for(const inlet of laneSides.filter(end=>hasLaneMagneticReader(lane,end)))
          assert(ticketShutterClosed(lane,inlet),"A forgotten ticket still locks the reader shutters");
      }
    }
    Object.assign(lane,{mode:operatingMode,machine,returnTicketGate});
    lane.ticketOutlets={};
    lane.ticketOutlets.tx={phase:"ready",side:"tx",slot:"return",pickupInterlock:true};
    Object.assign(stationPlayer,{x:0,z:0,completed:false,passed:false});
    assert(!restingFlapClosed(lane,"tx-end") && restingFlapClosed(lane,"rx-end")===!model.extras.station_shinkansen,
      "取り忘れ券で閉扉するときも通路内の旅客は来た側に戻れる");
    const previousMode=lane.mode;
    lane.mode="exit";
    startFareError(lane.fare,"tx","sequence",performance.now());
    assert(!restingFlapClosed(lane,"tx-end") && restingFlapClosed(lane,"rx-end"),"対向通路設定で戻る側まで閉めない");
    station.flaps["rx-end"].value=1;
    const now=performance.now();
    const alarm=lane.unpaidAlarm={side:"tx",entrySide:"tx",breached:true,track:{done:true},
      breakthroughAt:now,nextAt:now+(model.extras.breakthrough_alarm?1900:0),
      silentUntil:model.extras.breakthrough_alarm?null:now+3000};
    markBreakthroughTraveler(lane,stationPlayer,"tx");
    const before=barrierX["rx-end"]-.061;
    Object.assign(stationPlayer,{x:before,z:0});
    withStationLane(station,()=>flapStepFraction(stationPlayer,before+.012,0,.016));
    assert(restingFlapClosed(lane,"rx-end") && !restingFlapClosed(lane,"tx-end"),"戻る本人が来ても元の閉扉を保つ");
    assert(!startBreakthroughReturn(lane,{},"rx"),"別の人には引き返し扱いを引き継がない");
    const returning=startBreakthroughReturn(lane,stationPlayer,"rx",{});
    assert.equal(returning.alarm,alarm);
    completeBreakthroughReturn(returning,"rx");
    assert.equal(lane.unpaidAlarm,alarm,"同じ側へ戻る途中は解除しない");
    completeBreakthroughReturn(returning,"tx");
    assert.equal(lane.unpaidAlarm,model.extras.breakthrough_alarm?alarm:null);
    if(model.extras.breakthrough_alarm)assert.equal(alarm.nextAt,now+1900,"突破警報の周期を変えない");
    lane.mode=previousMode;
  `);
  click("station-finish");
  click("station-start");
  run(`
    const now=performance.now();
    const move=(p,to)=>{
      const lane=p.station.lane,fromWorld=gateLocalPoint(lane,p.x,p.z),toWorld=gateLocalPoint(lane,to,0);
      Object.assign(p,{x:to,z:0});
      trackStationFenceMovement(p,fromWorld.x,fromWorld.z,toWorld.x,toWorld.z,now);
    };
    for(const outcome of ["error","reset","rainbow","paid","retreat","accompanied"]){
      byId("passenger-entry").value="tx";
      placeStationPlayer();
      const p=stationPlayer,station=p.station,lane=station.lane;
      p.x=.68;p.z=0;
      withStationLane(station,()=>{
        move(p,.48);
        if(outcome==="error"){
          assert(beginCardRead(fare,"tx","adult",now,"sf","A"));
          fare.read.stationPlayer=true;
          releaseGateCardRead(now+30);
          handleFareClock(now+500);
          assert.equal(p.gateTransit.rejected,"unfinished");
          p.verdict="無償旅客（仮判定）";
        }else if(outcome==="reset")beginLaneReset(lane,now,"駅員");
        else{
          const beam=station.through.reduce((a,b)=>Math.abs(a.start[0]-p.x)<Math.abs(b.start[0]-p.x)?a:b);
          triggerRainbow({side:"tx",beam:beam.id,singleHeightSide:"tx",heightLogic:{or:true,and:false}},now);
          assert(p.gateTransit.rainbow);
          if(outcome==="paid")magneticReadResult(lane,{side:"tx",owner:p.magneticOwner,phase:"reading",
            media:{type:"single",kind:"adult",count:1}},now);
          if(outcome==="accompanied"){
            p.freeChild=true;
            p.familyParent={passed:true,readResult:"accepted"};
          }
        }
        move(p,.12);
        move(p,-.12);
        assert(!p.stationIncident?.confirmedPassage,"通路中央だけでは通過扱いにしない");
        if(lane.reset)finishLaneResets(now+laneResetDurationMs,[lane]);
        if(outcome==="reset")assert.equal(!!lane.reset,!!model.extras.station_shinkansen,"幹改札は通路中央の旅客が退出するまでリセットを継続");
        move(p,outcome==="retreat"?.82:-.66);
        if(lane.reset)finishLaneResets(now+laneResetDurationMs+1,[lane]);
        assert(!lane.reset,"退出後は次の旅客を検知できる");
        discardResetCredits(fare);
        clearFareError(fare);
        stopGateAudio(lane);
      },p);
      assert.equal(!!p.stationIncident?.confirmedPassage,["error","reset","rainbow"].includes(outcome),outcome);
      if(outcome==="paid")assert(p.stationIncident.resolvedAt!=null);
      if(p.stationIncident?.confirmedPassage)
        assert.equal(stationStaffResponse({stationRole:"attendant",home:{strictness:"normal"}},p,p.stationIncident,.36),"escort");
    }
    const p=stationPlayer,lane=p.station.lane;
    const staff=gateLocalPoint(lane,.9,0),job={};
    for(const [index,x] of [.65,.052,-.057,.010,-.51].entries()){
      const point=stationPursuitTarget(staff,job,gateLocalPoint(lane,x,index%2?.08:-.08));
      assert(gateRelativePoint(lane,point.x,point.z).x>=.60,"筐体中央付近で柵を回る進路に切り替えない");
      if(index)assert(Math.abs(gateRelativePoint(lane,point.x,point.z).z)<1e-6,"旅客の横移動に合わせて待ち受け位置を動かさない");
    }
    const exit=stationPursuitTarget(staff,job,gateLocalPoint(lane,-.66,0));
    assert(gateRelativePoint(lane,exit.x,exit.z).x<-.60);
    const entrant=gateLocalPoint(lane,.67,0),inside=gateLocalPoint(lane,.18,0);
    const reach=stationPursuitTarget(entrant,{},inside);
    assert(Math.abs(gateRelativePoint(lane,reach.x,reach.z).x-.18)<1e-6,"入口に着いたら通路内の旅客へ進める");
    removeStationPlayer();
  `);
  if(run("model.extras.breakthrough_alarm")){
    run(`
      const lane=selectedLane(), now=performance.now();
      stationFixtures.attendant={x:1.1,z:lane.offset+.54,side:"tx",yaw:0,gaze:"fixed",strictness:"strict"};
      syncStationStaff();
      const attendant=stationStaff.get("attendant"), target=stationResetTarget(lane,attendant);
      assert(target);
      Object.assign(attendant,target.stand);
      const signal=gateLocalPoint(lane,.50,0);
      attendant.facing=Math.atan2(attendant.x-signal.x,attendant.z-signal.z);
      lane.unpaidAlarm={breached:true,side:"tx",breakthroughAt:now-3000,nextAt:now+2000};
      stepStationStaff(now,1/30);
      assert.equal(attendant.job?.action,"alarm-reset","視界内の通常の突破警報に手の空いた駅員が対応する");
    `);
    advance(2300);
    assert(run('simulationLog.some(event=>event.message==="突破警報を停止するためリセット")'));
  }
  click("station-finish");
  click("station-start");
  run(`
    const station=[...stationTraffic.values()].find(({lane})=>lane.valid && hasLaneMagneticReader(lane,"tx"));
    assert(station);
    assert(chooseLane(layoutLanes.indexOf(station.lane),true));
    byId("passenger-entry").value="rx";
    placeStationPlayer();
    const player=stationPlayer,lane=station.lane,now=performance.now();
    assert.equal(player.station,station);
    for(const scenario of ["未投入","IC処理中","IC正券","きっぷ搬送中","きっぷ正券"]){
      Object.assign(player,{x:-.21,z:0,moving:true,gateTransit:{lane,side:"rx"}});
      const person=makeStationActor("tx",{figure:"man",baggage:"",magnetic:scenario.startsWith("きっぷ"),bad:false});
      const paid=scenario.endsWith("正券");
      Object.assign(person,{x:.13,z:0,phase:paid?"cross":scenario==="未投入"?"approach":"reading",
        readResult:paid?"accepted":null});
      station.actors=[person];
      lane.fare.read=scenario==="IC処理中"?{stationActor:person}:null;
      lane.ticketHandler=scenario==="きっぷ搬送中"?{owner:person.magneticOwner,phase:"reading"}:null;
      resolveStationMeet(station,now);
      resolveStationMeet(station,now+1000);
      if(scenario==="未投入")assert.equal(person.stationRecovery?.direction,1,"処理前は引き返して譲れる");
      else{
        assert(!person.stationRecovery,scenario+"に鉢合わせても引き返さない");
        player.moving=false;
        checkStationLaneProgress(station,person,now+1100);
        checkStationLaneProgress(station,person,now+11000);
        assert(!person.stationRecovery,scenario+"で相手がその場に止まっても通行を断念しない");
        if(paid){
          player.x=-1.5;
          const before=person.x;
          withStationLane(station,()=>stepStationActor(station,now+11100,.05),person);
          assert(person.x<before,scenario+"で相手がどいたら進む");
        }
      }
    }
    station.actors=[];
    lane.fare.read=lane.ticketHandler=null;
    removeStationPlayer();
    const person=makeStationActor("tx",{figure:"man",baggage:"",magnetic:false,forcedPass:true});
    const post=gateLocalPoint(lane,-1.0,.14);
    stationFixtures.attendant={...post,side:"rx",yaw:0,gaze:"fixed",strictness:"strict"};
    updateStationEquipment(false);
    syncStationStaff();
    const staff=stationStaff.get("attendant");
    Object.assign(staff,post);
    Object.assign(person,{x:-.83,z:0,phase:"push",queuedIn:station,exitZ:lane.offset,
      gateTransit:{lane,side:"tx",entered:true,unpaid:true}});
    const start=gateLocalPoint(lane,-.59,0),end=gateLocalPoint(lane,person.x,person.z);
    withStationLane(station,()=>trackStationFenceMovement(person,start.x,start.z,end.x,end.z,now),person);
    assert(person.stationIncident?.confirmedPassage);
    assert(disposeStationActor(station,person,now));
    globalThis.npcInterception={person,staff,start:now};
  `);
  for(let ms=0;ms<14000 && !run('simulationLog.some(event=>event.ms>=npcInterception.start && event.message==="NPCの旅客の腕を取って制止")');ms+=30)advance(30);
  assert(run('simulationLog.some(event=>event.ms>=npcInterception.start && event.message==="NPCの旅客の腕を取って制止" && event.details.traveler===npcInterception.person.number)'),
    "NPCの不正通過でも駅員が追いついて制止する");
  assert(run("!stationRespawn && npcInterception.person.stationHeldBy===npcInterception.staff"));
  click("station-finish");
  click("station-start");
  run(`
    const {edge,id}=stationPassages()[0],now=performance.now();
    const post={x:edge.x+.81,z:edge.z};
    stationFixtures.attendant={...post,side:"tx",yaw:0,gaze:"fixed",strictness:"strict"};
    updateStationEquipment(false);
    syncStationStaff();
    const staff=stationStaff.get("attendant"),dest={x:edge.x-.83,z:edge.z};
    Object.assign(staff,post);
    byId("station-crossing-policy").value="auto";
    assert.equal(stationStaffCrossingRoute(staff,dest)?.method,"staffed");
    staff.job={action:"policy-cross",destination:dest,deadline:now+18000};
    globalThis.staffedStaffProbe={id,staff,dest,now};
  `);
  for(let ms=0;ms<16000 && run("staffedStaffProbe.staff.job");ms+=33)advance(33);
  assert(run('simulationLog.some(event=>event.ms>=staffedStaffProbe.now && event.message==="反対側へ移動" && event.details.method==="staffed")'),
    "駅員が操作卓で開扉して有人改札を歩いて通る");
  click("station-finish");
  click("station-start");
  run(`
    const station=[...stationTraffic.values()].find(item=>item.lane.valid && item.lane.mode==="both")??[...stationTraffic.values()][0];
    const {lane}=station,now=performance.now();
    assert(chooseLane(layoutLanes.indexOf(lane),true));
    byId("passenger-entry").value="tx";
    placeStationPlayer();
    const player=stationPlayer;
    assert.equal(player.station,station);
    const staff=stationStaff.get("attendant"),post=gateLocalPoint(lane,.88,0);
    Object.assign(staff,post,{returning:false});
    Object.assign(player,{x:.19,z:0,stationPursuit:null});
    const incident=noteStationIncident(player,"breach",lane,"tx",now,{confirmedPassage:true});
    staff.job={p:player,meeting:post,incident,response:"escort",phase:"approach",deadline:now+19000};
    const pair=flapPairs.find(pair=>hasPhysicalFlap(lane,pair));
    const movement=station.flaps[pair],x=barrierX[pair];
    movement.value=1;
    withStationLane(station,()=>{
      const z=-lane.width/2+.028;
      laneFlapStepFraction(lane,{x:x-.052,z},{x:x-.035,z},.04,player,null);
      assert(player.flapContact?.leaves.tx && !player.flapContact.leaves.rx);
      advanceFlapFlex(lane,movement,now);
      assert.notEqual(movement.flex.tx,0);
      assert.equal(movement.flex.rx,0,"片側の押し込みが反対側のヒンジに伝わらない");
    },player);
    player.flapContact=null;
    Object.assign(movement,newFlapMotion(0));
    globalThis.inLaneGrip={player,staff,lane};
  `);
  for(let ms=0;ms<11000 && !run("stationRespawn");ms+=33)advance(33);
  assert(run("stationRespawn?.staff===inLaneGrip.staff"),"通路内で止まっている追跡対象にも出口まで待たずに手が届く");
  click("station-finish");
  click("station-start");
  run(`
    const station=[...stationTraffic.values()].find(item=>item.lane.valid),{lane}=station,now=performance.now();
    const lead=makeStationActor("tx",{figure:"man",baggage:"",magnetic:false});
    Object.assign(lead,{x:-.13,z:0,readResult:"accepted",queuedIn:station});
    const observer=stationStaff.get("attendant");
    Object.assign(observer,gateLocalPoint(lane,.10,.51),{job:null,returning:false});
    for(const [index,reason] of ["follow","surplus","hidden","paid"].entries()){
      const p=makeStationActor("tx",{figure:"man",baggage:"",magnetic:false});
      Object.assign(p,{x:.25,z:0,queuedIn:station});
      const start=now+1000*index;
      if(reason==="surplus")Object.assign(p,{manual:true,passed:true});
      if(reason==="paid")p.readResult="accepted";
      const transit={lane,side:"tx",entered:true,foreignSurplus:reason!=="follow"};
      station.actors=reason==="follow"?[lead,p]:[p];
      const visible=gateLocalPoint(lane,.10,0);
      stationStaffFace(observer,visible.x,visible.z,3);
      if(reason==="hidden")observer.facing+=Math.PI;
      for(let step=0;step<10;step++){
        const next=p.x-.019;
        observeUnpresentedPassage(station,p,transit,{x:p.x,z:0},{x:next,z:0},start+40*step);
        p.x=next;
      }
      assert.equal(p.stationIncident?.reason,["follow","surplus"].includes(reason)?reason:undefined);
      if(p.stationIncident)assert.equal(p.stationIncident.observer,observer);
    }
    station.actors=[];
  `);
  click("station-finish");
  run(`
    const pair=standardPair("dual",0);
    const [lane]=deriveLayout({cabinets:pair,settings:{}}).lanes;
    // Isolate the perception scene from the counters used by the prior tests.
    lane.x=-4;
    const first={lane,actors:[],queues:{tx:[],rx:[]}};
    const second={lane:{...lane,id:"behavior-test-neighbor",offset:lane.offset+.56},actors:[],queues:{tx:[],rx:[]}};
    const p=makeStationActor("tx",{figure:"man",baggage:"",magnetic:false,bad:false,routeStrategy:"direct"});
    const origin=gateLocalPoint(lane,2.3,.04),now=performance.now();
    p.exitZ=second.lane.offset;
    assert.equal(chooseStationApproach([first,second],p,origin,now),first,"直進する旅客は正面の通路を選ぶ");
    p.routeStrategy="habit";
    assert.equal(chooseStationApproach([first,second],p,origin,now),second,"常連は慣れた通路を選ぶ");
    p.routeStrategy="follow";
    second.actors.push({x:.48,z:0,phase:"approach",hallMotion:{x:-.24,z:0}});
    assert.equal(chooseStationApproach([first,second],p,origin,now+1000),second,"先行者が進む様子を手掛かりにする");
    const memory=observeStationGate(second,p,now+1060,origin);
    second.actors[0].phase="confused";
    assert.equal(observeStationGate(second,p,now+1060,origin),memory,"他人の内部フェーズは認知を変えない");
    assert(observeStationGate(second,p,now+2000,origin).flow,"見えた運動を認知する");
    const hidden={...second,lane:{...second.lane,id:"behavior-test-hidden",offset:lane.offset+5}};
    assert.equal(observeStationGate(hidden,p,now,origin),null,"視野外は未観測のまま");

    const from={x:-4,z:3},to={x:-2,z:3,height:1.06*stationMeters};
    const blocker={person:{},x:-3,z:3,height:1.68*stationMeters};
    assert(!stationCueVisible(p,from,to,[blocker]),"前の人の体で表示が見えなくなる");
    blocker.height=.72*stationMeters;
    assert(stationCueVisible(p,from,to,[blocker]),"目線より低ければ向こう側を見通せる");
    const savedSight=stationSightObstacles();
    stationNavigationCache.set("visibility",[{
      shape:stationObstacle(0,[1,0,-3,3],[-.1,.1,-.2,.2]),height:1.68*stationMeters,
    }]);
    try{
      assert(!stationCueVisible(p,from,to,[]),"設備の裏の表示は見えない");
      assert(stationCueVisible(p,{...from,z:2},{...to,z:2},[]),"設備が視線から外れたときは見える");
    }finally{stationNavigationCache.set("visibility",savedSight);}

    const card=makeStationActor("rx",{figure:"man",baggage:"",magnetic:false,bad:false});
    stationBeginFareAttempt(card,now);
    stationFareFeedback(card,"error",now+100,"unfinished");
    assert.equal(card.readResult,"error");
    assert.equal(stationPerceivedFare(card,now+100),null,"内部結果が確定しても旅客が気づくまでは未確認");
    card.fareAdvice=stationPerceivedFare(card,now+1000).advice;
    assert.equal(stationFareRecoveryChoice(card,{atReader:true}),"retap");
    card.retriedHere=true;
    assert.equal(stationFareRecoveryChoice(card,{atReader:true}),"withdraw","同じ場所で延々と再試行しない");
    assert.equal(stationFareRecoveryChoice(card,{alternate:true,assistance:true}),"ask");
    card.retriedHere=false;
    card.reaction="retry";
    assert.equal(stationFareRecoveryChoice(card,{atReader:true}),"withdraw");
    assert.equal(stationFareRecoveryChoice(card,{alternate:true}),"retry-other");

    stationBeginFareAttempt(card,now+2000);
    stationFareFeedback(card,"error",now+2500,"balance");
    card.fareAdvice=stationPerceivedFare(card,now+3500).advice;
    assert.equal(stationFareRecoveryChoice(card,{settlement:true,assistance:true}),"settle");
    assert.equal(stationFareRecoveryChoice(card,{alternate:true,assistance:true}),"ask","残額不足で読み取りだけを繰り返さない");

    const leader={x:1,z:.06,hallMotion:{x:-.30}}, follower={x:1.29,z:.05,queueOffset:0,speed:.52,hallMotion:{x:-.32}};
    const moving=stationQueueMotion(follower,leader,1,now);
    leader.hallMotion.x=0;
    const braking=stationQueueMotion(follower,leader,1,now+20);
    assert(moving.pace>braking.pace,"前の人が急に止まったら接触予測で減速する");
    follower.x=leader.x+.22;
    assert.equal(stationQueueMotion(follower,leader,1,now+30).x,follower.x,"反応待ちの途中でも対人間隔を守る");

    const saved=[...stationTraffic];
    stationTraffic.clear();
    try{
      stationTraffic.set(first.lane.id,first);
      stationTraffic.set(second.lane.id,second);
      first.lane.fare={read:null};
      second.actors=[];
      const origin=gateLocalPoint(first.lane,1.32,0);
      const person=strategy=>Object.assign(makeStationActor("tx",{figure:"man",baggage:"",magnetic:false,
        bad:false,phone:false,routeStrategy:strategy}),origin,{reactionMs:260,speed:.68,exitZ:origin.z});
      const observe=(p,at,cue)=>{
        p.gateObservations??=new Map();
        p.gateObservations.set(first.lane.id,{at,count:0,flow:false,blocked:false,...cue});
        p.gateObservations.set(second.lane.id,{at,count:0,flow:false,blocked:false});
      };
      const direct=person("direct");
      observe(direct,now,{blocked:true});
      assert.equal(stationGateDecision(first,direct,now,{settled:true}).action,"wait","点灯の変化だけで列を捨てない");
      observe(direct,now+300,{flow:true});
      assert.equal(stationGateDecision(first,direct,now+300,{settled:true}).action,"continue","列が動き出せば元の通路に進む");
      observe(direct,now+650,{blocked:true,returning:true});
      assert.equal(stationGateDecision(first,direct,now+650,{settled:true}).action,"wait","戻ってくる人を認識して待つ");
      observe(direct,now+1000,{blocked:true});
      assert.equal(stationGateDecision(first,direct,now+1000,{settled:true}).action,"wait");
      observe(direct,now+2500,{blocked:true});
      assert.equal(stationGateDecision(first,direct,now+2500,{settled:true}).station,second,"通路の塞がりが続けば見えている通路に移る");
      first.lane.fare.read={stationActor:direct};
      observe(direct,now+4000,{blocked:true});
      assert.equal(stationGateDecision(first,direct,now+4000,{settled:true}).action,"continue","券を出した旅客は同じ通路で結果を待つ");
      first.lane.fare.read=null;

      // Repeated looks must not be confined to the same pair of broken
      // machines. Distant signs remain subject to line-of-sight checks.
      const waiting=person("direct");
      const further={...second,lane:{...second.lane,id:"open-end",offset:lane.offset+2.5}};
      stationTraffic.set(further.lane.id,further);
      for(const at of [now,now+900,now+4200]){
        observe(waiting,at,{fault:true,blocked:true});
        waiting.gateObservations.set(second.lane.id,{at,fault:true,blocked:true});
        const pick=stationGateDecision(first,waiting,at,{settled:true});
        if(at<now+4200)assert.equal(pick.action,"wait");
        else assert.equal(pick.station?.lane.id,further.lane.id);
      }
      stationTraffic.delete(further.lane.id);

      for(const strategy of ["habit","inspect"]){
        const p=person(strategy);
        observe(p,now,{count:2});
        assert.equal(stationGateDecision(first,p,now,{settled:true}).action,"wait");
        observe(p,now+4000,{count:2});
        assert.equal(stationGateDecision(first,p,now+4000,{settled:true}).action,strategy==="habit"?"wait":"transfer",
          "同じ列を見ても、慣れた通路を使う客と周囲を比較する客で判断が変わる");
      }
    }finally{
      stationTraffic.clear();
      for(const [id,station] of saved)stationTraffic.set(id,station);
    }
  `);
  console.log("通路別設定、有人改札、投入・タッチ後の対向、NPCの不正通過に対する制止を確認");
};
