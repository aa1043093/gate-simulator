module.exports=({context,elements,assert,advance})=>{
  const run=context.runTrafficTest;
  context.assert=assert;
  const set=(id,value)=>{elements[id].value=String(value);};
  const click=id=>{
    elements[id].listeners.click();
    if(!["station-place","station-fixture-add"].includes(id))return;
    run(`
      const pending=stationPendingPlacement;
      assert(pending);
      const {x,z}=pending.item;
      const duplicate=${JSON.stringify(id)}==="station-fixture-add";
      const [mapX,mapY]=stationPlanDisplayPoint(x+(duplicate?.42:0),z);
      if(mapY<stationPlanSize.top || mapY>stationPlanSize.bottom || mapX<0 || mapX>stationPlanSize.width){
        const world=layoutFramePoint(stationDraftFrame,x+(duplicate?.42:0),z);
        Object.assign(stationPlanView,{centerX:world.x,centerZ:world.z});
      }
      const [px,py]=stationPlanDisplayPoint(x+(duplicate?.42:0),z);
      const snap=byId("station-snap"),step=snap.value;
      snap.value="0";
      addStationFixture({x:px,y:py});
      snap.value=step;
    `);
  };
  const tick=()=>{
    advance(33);
    run(`
      for(const station of stationTraffic.values()){
        const lane=station.lane, sound=lane.audio?.system;
        if(lane.unpaidAlarm?.breached && sound?.source && performance.now()>=sound.endsAt){
          withStationLane(station,()=>sound.source.onended?.());
        }
      }
    `);
  };
  const time=ms=>{for(let i=0;i<ms;i+=33)tick();};
  const waitForStationToDrain=maxMs=>{
    for(let elapsed=0;elapsed<maxMs && run(`stationTraffic.size && (!stationOperating ||
      stationDestinations.length || stationBacklog.tx.length || stationBacklog.rx.length ||
      [...stationTraffic.values()].some(station=>station.actors.length || station.queues.tx.length || station.queues.rx.length))`);elapsed+=33)tick();
  };
  const totals=()=>JSON.parse(run("JSON.stringify(stationTotals)"));
  run(`
    if(layoutLanes.length===1){resetLayoutDraft();addLayoutLane("dual");assert(commitLayoutDraft());}
    assert(layoutLanes.filter(lane=>lane.valid).length>1);
    globalThis.verifyIdleReaders=()=>{
      let ready=0;
      for(const lane of layoutLanes.filter(l=>l.valid))for(const side of laneSides){
        const enabled=hasLaneReader(lane,side) && allows(side,lane) && gateHumanDetectionEnabled(lane);
        assert.equal(operationIndicator(side,"ic",performance.now(),lane),enabled?"blue":"off",
          "Reader state on lane "+laneNumber(lane)+" "+side);
        if(enabled && lane!==selectedLane())ready++;
      }
      assert(ready>0,"Check readers on unselected lanes too");
    };
    verifyIdleReaders();
    render(performance.now());
  `);
  run(`
    const scale=stationMeters,id="fenceDoor-93",fixed="fence-93";
    const door=stationFixtures[id]={x:0,z:layoutBounds()[0]-4*scale,length:1.2,yaw:0,swingDegrees:90};
    const gate=stationFenceDoorState(id),priorTime=stationGateTime;
    stationFixtures[fixed]={x:.03*scale,z:door.z-1.1*scale,length:1,yaw:0};
    stationNavigationCache.clear();
    assert.equal(stationFenceSwingLimit(id,door,1),Math.PI/2,"An adjoining rail at the hinge allows a full right angle");
    const [c,s,x,z]=stationFenceDoorPose(id,door,Math.PI/4);
    const blocker={p:{x:x+s*.82*scale,z:z+c*.82*scale}};
    let now=priorTime??0;
    const tick=()=>stepStationGateClock(now+=25);
    for(const target of [Math.PI/2,0]){
      stationDestinations.push(blocker);
      assert(toggleStationFenceDoor(id));
      for(let i=0;i<90;i++)tick();
      assert(gate.angle>0 && gate.angle<Math.PI/2,"The moving leaf stops before a pedestrian");
      assert(gate.remote && gate.target===target,"A temporary obstruction preserves the remote command");
      stationDestinations.pop();
      for(let i=0;i<90 && gate.remote;i++)tick();
      assert.equal(gate.angle,target);
      assert(!gate.remote);
    }
    stationFixtures[fixed].x=.62*scale;
    stationFixtures[fixed].z=door.z;
    const limit=stationFenceSwingLimit(id,door,1);
    assert(limit>0 && limit<Math.PI/2,"A parallel rail in the arc still limits the swing");
    delete stationFixtures[id];
    delete stationFixtures[fixed];
    stationFenceStates.delete(id);
    stationGateTime=priorTime;
    stationNavigationCache.clear();
  `);
  run(`
    byId("view-mode").value="fixed";
    const aspect=canvasWidth/canvasHeight;
    const pose=()=>liveCamera(performance.now(),aspect);
    const before=pose();
    startStation();
    assert.deepEqual(pose(),before,"Starting traffic leaves the fixed camera in place");
    heldKeys.add("w");heldKeys.add("d");
    advanceFixedCamera(performance.now());
    heldKeys.clear();
    advanceFixedCamera(performance.now());
    const moved=pose();
    assert.notDeepEqual(moved.eye,before.eye);
    assert(moved.eye[1]<before.eye[1],"Moving forward follows the downward pitch");
    const elevation=fixedView.elevation;
    rotateView(0,(Math.PI/2-elevation)/.008);
    const vertical=pose();
    assert(Math.hypot(...sub(vertical.eye,moved.eye))<1e-10,"Panning or tilting leaves the camera in place");
    rotateView(86,0);
    assert(Math.hypot(...sub(pose().eye,moved.eye))<1e-10,"Panning at the vertical limit leaves the camera in place");
    assert(camera(vertical.eye,vertical.center,aspect,vertical.eyeBlend,viewRight(fixedView)).every(Number.isFinite));
    rotateView(0,Math.PI/.008);
    assert.equal(fixedView.elevation,Math.PI/2,"Dragging past straight down keeps the camera upright");
    rotateView(0,-2*Math.PI/.008);
    assert.equal(fixedView.elevation,-Math.PI/2,"Dragging past straight up keeps the camera upright");
    const imported=settingsCamera({azimuth:0,elevation:3*Math.PI/4,distance:fixedView.distance});
    assert.equal(imported.elevation,Math.PI/4);
    assert.equal(imported.azimuth,Math.PI);
    const last=pose();
    finishStation();
    assert.deepEqual(pose(),last,"Finishing keeps the new camera position");
    byId("view-mode").value="follow";
  `);
  run(`
    const start=performance.now();
    const leader={x:.22,z:0,side:"tx",phase:"retreat",height:1.65*stationMeters};
    const follower={...leader,x:.45,phase:"approach",reactionMs:220};
    const tail={...follower,x:.72};
    const view={actors:[leader,follower,tail]};
    assert(!observedStationRetreat(follower,view,start));
    assert(!observedStationRetreat(follower,view,start+350),"A hidden change of state cannot be noticed");
    leader.facing=-Math.PI/2;
    assert(!observedStationRetreat(follower,view,start+400));
    assert(observedStationRetreat(follower,view,start+650));
    assert(!observedStationRetreat(tail,view,start+650),"A retreat cannot be broadcast through the line");
    follower.facing=-Math.PI/2;
    assert(!observedStationRetreat(tail,view,start+650));
    assert(observedStationRetreat(tail,view,start+900));
  `);
  run(`
    const home={x:1.65,z:stationCenter(),yaw:180,side:"tx"};
    const [awayX,,awayZ]=stationFixturePoint(home,[-.20*stationMeters,0,-.54*stationMeters]);
    const staff={...stationClerk,stationRole:"counter",home,x:awayX,z:awayZ,returning:true,speed:stationMeters};
    const person={x:home.x,z:home.z,side:"tx",height:1.68*stationMeters,facing:Math.PI/2};
    stationDestinations.push({p:person,state:"depart"});
    const at=performance.now();
    assert(stepStationStaffReturn(staff,at,.033));
    const offset=staff.homeObstruction.point;
    assert(offset && Math.hypot(offset.x-home.x,offset.z-home.z)>.48*stationMeters);
    stepStationStaffReturn(staff,at+500,.033);
    assert(staff.homeObstruction.spoke && staff.homeObstruction.point===offset);
    stepStationStaffReturn(staff,at+550,.033);
    assert(staff.homeObstruction.point===offset,"The return goal stays next to the visitor while the home is occupied");
    stationDestinations.pop();
    assert(stepStationStaffReturn(staff,at+1200,.033));
    assert(!staff.homeObstruction);
  `);
  click("station-layout-open");
  set("station-fixture-across",3);
  set("station-fixture-distance",4.8);
  set("station-fixture-angle",-60);
  set("station-board-height",1.12);
  click("station-place");
  assert(run("stationFixtureDraft.board && !stationFixtures.board"));
  click("station-layout-apply");
  assert.equal(run("stationFixtures.board.yaw"),300);
  assert.equal(run("stationFixtures.board.height"),1.12);
  assert(Math.abs(run("(stationCenter()-stationFixtures.board.z)/stationMeters")-3)<.001);
  const change=id=>elements[id].listeners.change();
  if(run("stationUseShinkansen")){
    assert(!elements["station-gate-type-field"].hidden);
    set("station-clock","specified");
    const directRate=run("readStationProfile().rates.tx");
    set("station-gate-type","transfer");change("station-gate-type");
    assert.equal(run('stationSideLabel("tx")'),"在来線側");
    assert.equal(run('stationSideLabel("rx")'),"新幹線側");
    assert.equal(run("detectionLaneInfo(selectedLane()).ends.tx"),"在来線側");
    assert.equal(elements["station-local-only-scenario"].hidden,false);
    assert(run("readStationProfile().rates.tx")>directRate);
    run(`
      const options={magnetic:false,bad:false,ex:true};
      const entry=makeStationActor("tx",options), exit=makeStationActor("rx",options);
      assert(entry.stationCard.conventionalInside && !exit.stationCard.conventionalInside);
      const paper=makeStationActor("rx",{magnetic:true,bad:false,count:4});
      assert(paper.magneticTicket.continuesLocally && returnsMagneticTicket(paper.magneticTicket,"rx"));
      const local=makeStationActor("tx",{magnetic:true,bad:false,localTicketOnly:true});
      assert.equal(local.magneticTicket.type,"combine");
    `);
    set("station-gate-type","direct");change("station-gate-type");
    assert.equal(run('stationSideLabel("tx")'),"改札外");
    assert.equal(elements["station-local-only-scenario"].hidden,true);
    assert.equal(run("readStationProfile().rates.tx"),directRate);
    set("station-clock","custom");change("station-clock");
  }else {
    set("station-gate-type","transfer");change("station-gate-type");
    assert.equal(run('stationSideLabel("tx")'),"JR線側");
    assert.equal(run('stationSideLabel("rx")'),"他社線側");
    run(`
      for(const side of laneSides){
        const fare=makeStationActor(side,{magnetic:false,bad:false});
        const result=evaluateConventionalTransfer(fare.stationCard,side,"adult","sf");
        assert(result.debit===testFares.adult && result.localTransferTo===oppositeSide(side));
        assert.equal(evaluateConventionalTransfer(fare.stationCard,oppositeSide(side),"adult","sf").response,"sequence");
        const paper=makeStationActor(side,{magnetic:true,bad:false});
        assert.equal(magneticBatchError(paper.magneticTicket,side),null);
        assert.equal(magneticBatchError(paper.magneticTicket,oppositeSide(side)),"magnetic-sequence");
        assert(returnsMagneticTicket(paper.magneticTicket,side,true));
      }
    `);
    set("station-gate-type","direct");change("station-gate-type");
  }
  click("station-layout-open");
  click("station-kind-counter");
  set("station-fixture-across",-4);
  set("station-fixture-angle",33);
  set("station-counter-style","corner");
  elements["station-counter-clerk"].checked=false;
  click("station-place");
  assert(run("stationFixtureDraft.board && stationFixtureDraft.counter && !stationFixtures.counter"));
  click("station-layout-apply");
  assert(run("stationFixtures.board && stationFixtures.counter"));
  assert.equal(run("stationFixtures.counter.clerk"),false);
  assert.equal(run("stationFixtures.counter.style"),"corner");
  click("station-layout-open");
  click("station-kind-board");
  click("station-board-on-counter");
  assert(run("stationFixtures.board.yaw===300 && stationFixtureDraft.board.yaw===213"));
  click("station-layout-apply");
  run(`
    const {board,counter}=stationFixtures;
    assert.equal(board.x,counter.x);
    assert.equal(board.z,counter.z);
    assert.equal(board.yaw,213);
    const meshes=stationBoardMesh(board.height,board.pitch);
    assert(meshes.every(part=>part.count>0),"The monitor housing and its details are drawn");
    const housing=meshVertices.get(meshes[0].buffer);
    assert(Math.abs(Math.min(...housing.filter((_,i)=>i%6===1))-stationCounterHeight*stationMeters)<1e-6);
    if(observedEg40Monitor){
      const width=housing.filter((_,i)=>i%6===2);
      assert(Math.abs((Math.max(...width)-Math.min(...width))/stationMeters-.35)<1e-6);
    }
    if(observedEg7000Monitor){
      assert.deepEqual(eg7000BoardKeys.map(key=>key.text),["異常","緊急","停止","切替"]);
      assert.equal(meshes[4].count,25*8*9,"スピーカー穴25個に内壁と奥を持たせる");
      assert(Math.abs(2*stationMonitorFace.halfWidth/stationMonitorRise-4/3)<1e-6);
      const first=meshVertices.get(stationMonitorAperture.buffer);
      stationBoardMesh(board.height,60);
      assert.notDeepEqual(meshVertices.get(stationMonitorAperture.buffer),first);
      for(const pitch of [24,42,62]){
        const bounds=stationBoardFootprint(pitch);
        for(const part of stationBoardMesh(board.height,pitch)){
          const vertices=meshVertices.get(part.buffer);
          for(let i=0;i<vertices.length;i+=6){
            const [x,y,z]=vertices.slice(i,i+3);
            assert(x>=bounds.back-1e-6 && x<=bounds.front+1e-6 && Math.abs(z)<=bounds.halfWidth+1e-6);
            assert(y>=board.height*stationMeters-1e-6,"筐体は角度調整しても台座より下へ出ない");
          }
        }
      }
      assert.deepEqual(decodeStationFixtures({board:{...board,pitch:60}}).board.pitch,60);
      const lane=layoutLanes.find(lane=>lane.valid);
      lane.fare??=newFareState();
      assert(!eg7000BoardFault());
      startFareError(lane.fare,"tx","balance",performance.now());
      assert(eg7000BoardFault());
      clearFareError(lane.fare);
      assert(!eg7000BoardFault());
    }
    for(const style of Object.keys(stationCounterStyles))assert(stationCounterMesh(style).every(part=>part.count>0));
    const saved=JSON.parse(localStorage.getItem(stationStorageKey));
    assert.deepEqual(saved,stationFixtures);
  `);
  click("station-layout-open");
  click("station-remove");
  assert(run("!stationFixtureDraft.board && stationFixtures.board"));
  click("station-layout-close");
  click("station-layout-open");
  assert(run("stationFixtureDraft.board.yaw===213"));
  click("station-kind-counter");
  set("station-fixture-angle",0);
  elements["station-counter-clerk"].checked=true;
  change("station-counter-clerk");
  click("station-layout-apply");

  set("station-entry-rate",24);
  set("station-exit-rate",24);
  set("station-ticket-rate",0);
  set("station-error-rate",0);
  click("station-start");
  time(2750);
  assert(run("stationDestinations.some(({p,state})=>state==='arrival' && Math.abs(p.x)>2.4)"));
  const independent=()=>run(`[...stationTraffic.values()].filter(station=>station.actors.length).length>=2 &&
    [...stationTraffic.values()].some(station=>station.actors.some(actor=>actor.cardAt!==null))`);
  for(let i=0;i<10000 && !independent();i+=33)time(33);
  assert(independent());
  run(`
    const tracked=[...stationTraffic.values()].find(station=>station.actors.some(actor=>actor.cardAt!==null));
    assert(tracked);
    const actor=tracked.actors[0], session=tracked.passage;
    const other=layoutLanes.findIndex(lane=>lane!==selectedLane() && lane.valid);
    assert(chooseLane(other));
    assert.equal(tracked.actors[0],actor);
    assert.equal(tracked.passage,session);
  `);
  time(7000);
  assert(totals().tx>0 && totals().rx>0,"The actual sensors must complete both NPC directions");
  const lanes=JSON.parse(run(`JSON.stringify([...new Set(simulationLog.filter(event=>event.category==="駅運用" &&
    event.message==="NPCが通過").map(event=>event.details.lane))])`));
  assert(lanes.length>=2,"Independent lanes must both log a completed passage");
  click("station-stop");
  const created=run("stationSerial");
  waitForStationToDrain(36000);
  assert.equal(run("stationSerial"),created,"Stopping flow must not create later arrivals");
  assert(run("stationTraffic.size>0 && stationOperating && !stationAccepting"),"Stopping flow keeps station operation running");
  click("station-finish");
  run("verifyIdleReaders()");

  if(run("stationUseShinkansen")){
    run(`
      globalThis.originalStationLayout=layoutProject;
      const pitch=cabinetWidth+standardClearance;
      const cabinets=[["main","tx"],["center","tx"],["center","tx"],["secondary","rx"]]
        .map(([role,front],index)=>newCabinet(role,front,(index-1.5)*pitch));
      layoutProject={cabinets,settings:{}};
      positionLanes();activeLaneIndex=2;configureActiveLane();
      assert(layoutLanes.every(lane=>lane.valid));
      for(const [index,lane] of layoutLanes.entries())changeStationLaneMode(lane,index===2?"both":"entry");
    `);
    set("station-entry-rate",40);set("station-exit-rate",40);set("station-ticket-rate",46);set("station-error-rate",2);
    click("station-start");
    time(15000);
    const early=totals();
    assert(early.rx>0 && early.tx>0,"The three lanes sharing cabinet faces must accept traffic from both sides from startup");
    time(15000);
    assert(totals().rx>early.rx && totals().tx>early.tx,"The only exit-capable lane must keep processing outflow");
    click("station-stop");
    waitForStationToDrain(65000);
    assert(run("stationTraffic.size>0 && !stationAccepting"),"The drained station remains in operation");
    click("station-finish");
    run("layoutProject=originalStationLayout; positionLanes(); configureActiveLane();");
    set("station-error-rate",0);
  }

  set("station-entry-rate",20);
  set("station-exit-rate",0);
  set("station-ticket-rate",100);
  click("station-start");
  time(15500);
  assert(totals().tx>0,"NPCs with magnetic tickets must pass");
  assert(run("simulationLog.some(event=>event.category==='磁気券' && event.message==='受け取り')"));
  click("station-finish");

  set("station-entry-rate",0);
  set("station-ticket-rate",0);
  set("station-error-rate",0);
  set("station-scenario","hesitate");
  click("station-add-scenario");
  time(30000);
  assert.equal(totals().tx,0,"Rejected riders cannot increase the passage tally");
  assert(totals().rejected>0 && totals().served>0,"Rejected NPCs seek assistance at the placed counter");
  assert.equal(run("stationTraffic.size"),0);
  assert(run("stationFixtures.board && stationFixtures.counter"));

  set("station-pass-rate",100);
  click("station-start");
  run(`
    const station=[...stationTraffic.values()].find(item=>stationLaneAllows(item.lane,"tx"));
    globalThis.followThroughProbe=["woman","man","child"].map(figure=>
      enqueueStationActor(station,makeStationActor("tx",{figure,baggage:"",magnetic:false,bad:false,hurry:false})));
  `);
  time(18500);
  assert.equal(totals().tx,3,"Three overlapping passengers must be counted by the sensors");
  assert(run(`(() => {
    const [first,next]=followThroughProbe;
    const followingTap=simulationLog.findLastIndex(event=>event.message==="NPCがICカードをかざす" && event.details.traveler===next.number);
    const firstFinished=simulationLog.findLastIndex(event=>event.message==="NPCが通過" && event.details.traveler===first.number);
    return followingTap>=0 && firstFinished>followingTap;
  })()`),"The following passenger taps while the preceding passenger is still in the passage");
  assert(run("simulationLog.some(event=>event.message==='先行旅客の通過中に後続が進む')"));
  assert(run(`(() => {
    const child=followThroughProbe[2];
    const exit=simulationLog.findLast(event=>event.message==="NPCが通過" && event.details.traveler===child.number);
    return exit?.details.figure==="子供" && exit.details.media===stationActorMedia(child);
  })()`),"The child's own departure must be recorded against their IC transaction");
  assert(run(`simulationLog.some(event=>event.message==='処理完了' && event.details.card==="npc-"+followThroughProbe[2].number &&
    event.details.response===(stationUseShinkansen?"sf":"pass") && event.details.debit===0)`));
  click("station-finish");

  set("station-scenario","retry");
  click("station-add-scenario");
  time(15000);
  assert.equal(totals().rejected,1);
  assert.equal(totals().tx+totals().rx,1,"The same card should be read after an unfinished attempt at another gate");
  assert(run("simulationLog.some(event=>event.message==='別の改札へ移動してICを再試行')"));
  click("station-finish");

  set("station-scenario","meet");
  click("station-add-scenario");
  for(let elapsed=0;elapsed<18000 && !(totals().tx && totals().rx);elapsed+=33)advance(33);
  assert.equal(totals().tx,1);
  assert.equal(totals().rx,1);
  assert(run("simulationLog.some(event=>event.message.includes('鉢合わせ。先に来た側に譲る'))"));
  click("station-finish");

  set("station-scenario","merge");
  click("station-add-scenario");
  time(1000);
  assert(run("simulationLog.some(event=>event.message==='列に割り込む旅客')"));
  click("station-finish");
  set("station-scenario","stroller");
  click("station-add-scenario");
  assert(run(`
    const stroller=[...stationTraffic.values()].flatMap(item=>item.queues.tx).find(p=>p.baggage==="stroller");
    const sample=stationBaggageBounds(stroller);
    sample.length>7 && passengerBounds(performance.now(),stroller).parts.length>sample.length;
  `));
  time(18000);
  assert.equal(totals().tx+totals().rx,2,"Bulky luggage and a stroller must pass with their owners "+run(`JSON.stringify({
    actors:[...stationTraffic.values()].flatMap(s=>[...s.actors,...s.queues.tx,...s.queues.rx]).map(p=>({number:p.number,x:p.x,z:p.z,phase:p.phase,role:p.baggage,clothing:p.clothing,read:p.readResult,fault:p.gateIntent})),
    log:simulationLog.slice(-25).map(({message,details})=>({message,details}))})`));
  click("station-finish");

  run(`
    const entryIndex=layoutLanes.findIndex(lane=>stationLaneAllows(lane,"tx"));
    assert(chooseLane(entryIndex));
    byId("passenger-entry").value="tx";
    byId("view-mode").value="fixed";
    byId("card-response").value="sf";
    const card=cards[byId("card-id").value];
    card.inside=false;
    if(shinkansenOperator)card.shinkansenProduct="frex";
    startPassenger();
    passenger.x=readCandidate(passenger).position[0]+.02;
    const at=passenger.x;
    heldKeys.add("arrowup");
    startPassengerTap();
    stepPassenger(performance.now()+35);
    assert(passenger.cardHeld && passenger.x<at,"The traveler can walk while presenting an IC card");
  `);
  time(200);
  assert.equal(run("fare.credits.length"),1);
  run(`
    endPassengerTap();
    heldKeys.clear();
    stopPassenger();
    byId("magnetic-kind").value="single";
    startPassenger();
    passenger.x=magneticPoint(activeLane(),"tx","inlet")[0]+.02;
    const at=passenger.x;
    heldKeys.add("arrowup");
    insertMagnetic();
    stepPassenger(performance.now()+35);
    assert(passenger.magneticReach==="insert" && passenger.x<at,"The traveler can walk while inserting a ticket");
    heldKeys.clear();
  `);
  time(800);
  assert.equal(run("fare.credits.length"),1);
  run("stopPassenger()");

  set("station-scenario","run");
  click("station-add-scenario");
  let movingTouch=false,exitSpeedRatio=0;
  for(let i=0;i<4000 && run("stationTraffic.size");i+=33){
    const before=run(`[...stationTraffic.values()].flatMap(lane=>lane.actors).find(p=>p.running && p.cardHeld)?.x`);
    time(33);
    const after=run(`[...stationTraffic.values()].flatMap(lane=>lane.actors).find(p=>p.running && p.cardHeld)?.x`);
    if(before!=null && after!=null && before!==after)movingTouch=true;
    exitSpeedRatio=Math.max(exitSpeedRatio,run(`(() => {
      const actor=[...stationTraffic.values()].flatMap(lane=>lane.actors).find(p=>p.running && p.phase==='cross' &&
        p.x*(p.side==='tx'?1:-1)<-.65);
      return actor?actor.moveSpeed/actor.speed:0;
    })()`));
  }
  assert(movingTouch,"A runner should make the actual contact while moving");
  assert(exitSpeedRatio>.92,"An unobstructed runner keeps their speed near the exit");
  time(6000);
  assert.equal(totals().tx+totals().rx,1);
  click("station-finish");

  run(`
    assert(ensureStationRuntime());
    const station=[...stationTraffic.values()].find(item=>stationLaneAllows(item.lane,"tx"));
    const p=makeStationActor("tx",{figure:"man",magnetic:false,phone:false,baggage:""});
    withStationLane(station,()=>{
      Object.assign(p,{x:-.39,z:station.lane.width/2-.005,phase:"cross",moveSpeed:0});
      assert(!canWalkAt(p.x,p.z));
      const prior=p.z;
      walkBetweenTravelers(station,p,p.x-.54,prior,.033,1,true);
      assert(p.z<prior,"An actor must step back inside cabinet clearance even with no forward velocity");
    },p);
    finishStation();
  `);

  set("station-scenario","push");
  click("station-add-scenario");
  time(17000);
  assert(run("simulationLog.some(event=>event.message==='エラー後の押し通しを検知')"),"The sensors must detect the crossing after an error");
  assert.equal(totals().tx+totals().rx,0);
  if(run("model.extras.breakthrough_alarm")){
    assert(run("simulationLog.some(event=>event.message==='突破検知')"));
    waitForStationToDrain(35000);
  }
  assert.equal(run("stationTraffic.size"),0);

  run(`
    assert(ensureStationRuntime());
    const lane=[...stationTraffic.values()].find(item=>stationLaneAllows(item.lane,"tx"));
    lane.passage.side="tx";
    enqueueStationActor(lane,makeStationActor("tx",{figure:"man",baggage:"",magnetic:false,bad:false}));
  `);
  time(12000);
  assert(run("simulationLog.some(event=>event.message==='全光軸の受光復帰後に残った追跡を解除')"));
  assert.equal(totals().tx,1,"An expired track cannot consume a credit or hold up the next passenger");
  assert.equal(run("stationTraffic.size"),0);

  run(`
    assert(ensureStationRuntime());
    const side=[...stationTraffic.values()].filter(item=>stationLaneAllows(item.lane,"tx")).length>=2?"tx":"rx";
    const lane=[...stationTraffic.values()].find(item=>stationLaneAllows(item.lane,side));
    const options={figure:"man",baggage:"",magnetic:false,hurry:false};
    enqueueStationActor(lane,makeStationActor(side,{...options,bad:true,reaction:"pause"}));
    enqueueStationActor(lane,makeStationActor(side,{...options,bad:false}));
    enqueueStationActor(lane,makeStationActor(side,{...options,bad:false}));
  `);
  waitForStationToDrain(32000);
  assert(run("simulationLog.some(event=>event.message==='空いている改札へ移動')"),"Waiting passengers can go around an obstruction");
  assert.equal(totals().tx+totals().rx,2);
  assert.equal(run("stationTraffic.size"),0);

  for(const depth of [1.12,.62]){
    click("station-start");
    run(`
      stationAccepting=false;
      const sides=laneSides.map(side=>[side,[...stationTraffic.values()].filter(item=>stationLaneAllows(item.lane,side))]);
      const [side,[station,other]]=sides.find(([,lanes])=>lanes.length>=2);
      assert(chooseLane(layoutLanes.indexOf(station.lane)));
      byId("passenger-entry").value=side;
      placeStationPlayer();
      const direction=side==="tx"?1:-1;
      Object.assign(stationPlayer,{x:direction*${depth},z:0});
      const person=enqueueStationActor(station,makeStationActor(side,{figure:"man",baggage:"",magnetic:false,bad:false,hurry:false}),true);
      Object.assign(person,{x:direction*1.43,z:0});
      globalThis.apronProbe={station,other,person,direction};
    `);
    let turned=false,switched=false;
    for(let i=0;i<335;i++){
      time(33);
      turned ||= run("Math.abs(apronProbe.person.z)>.17 && apronProbe.person.x*apronProbe.direction> .78 && apronProbe.station.actors.includes(apronProbe.person)");
      switched ||= run("apronProbe.other.actors.includes(apronProbe.person)");
      if(totals().tx+totals().rx>0)break;
    }
    assert.equal(totals().tx+totals().rx,1,"The follower proceeds while the player is still stationary");
    assert(depth>1?turned && !switched:switched,"The concourse allows sidestepping, while a blocked reader prompts transfer");
    click("station-finish");
  }

  for(const depth of [.76,.58]){
    click("station-start");
    run(`
      stationAccepting=false;
      const station=[...stationTraffic.values()].find(item=>stationLaneAllows(item.lane,"rx"));
      assert(chooseLane(layoutLanes.indexOf(station.lane)));
      byId("passenger-entry").value="tx";
      placeStationPlayer();
      Object.assign(stationPlayer,{x:${depth},z:.023,side:"tx"});
      const otherModes=[...stationTraffic.values()].filter(item=>item!==station).map(item=>[item.lane,item.lane.mode]);
      for(const [lane] of otherModes)lane.mode="entry";
      const people=Array.from({length:3},()=>enqueueStationActor(station,makeStationActor("rx",{
        figure:"man",baggage:"",magnetic:false,bad:false,hurry:false
      })));
      globalThis.exitProbe={station,people,otherModes,at:performance.now()};
    `);
    const stillInLane=()=>run("exitProbe.people.some(p=>p.queuedIn===exitProbe.station)");
    for(let i=0;i<(depth>.7?470:220) && stillInLane();i++)tick();
    assert(!run(`simulationLog.some(event=>event.ms>=exitProbe.at &&
      event.message==="鉢合わせた旅客が一度下がって譲る")`),
      "Standing at the exit must never make the whole lane turn around");
    const state=()=>run(`JSON.stringify({
      p:exitProbe.people.map(({x,z,phase,passed,laneExitYield,readResult})=>({x,z,phase,passed,laneExitYield,readResult})),
      log:simulationLog.filter(e=>e.ms>=exitProbe.at && ["IC","駅運用"].includes(e.category)).slice(-24)
        .map(({message,details})=>[message,details.traveler,details.side,details.error])
    })`);
    if(depth>.7){
      assert.equal(totals().rx,3,"Paid passengers walk around a person standing just outside the exit "+state());
    }else{
      assert(run("exitProbe.people.every(p=>!p.stationRecovery && !['retreat','backoff'].includes(p.phase))"),
        "When the exit is blocked, passengers keep their direction");
      run("stationPlayer.x=1.40");
      for(let i=0;i<470 && stillInLane();i++)tick();
      assert.equal(totals().rx,3,"Passengers proceed once the person leaves the exit "+state());
    }
    assert(!stillInLane(),"All three travelers physically clear the lane");
    run("for(const [lane,mode] of exitProbe.otherModes)lane.mode=mode");
    click("station-finish");
  }

  click("station-start");
  run(`
    stationAccepting=false;
    const station=[...stationTraffic.values()].find(item=>stationLaneAllows(item.lane,"tx"))??[...stationTraffic.values()][0];
    const side=stationLaneAllows(station.lane,"tx")?"tx":"rx",direction=side==="tx"?1:-1;
    const time=performance.now();
    const observer={...stationClerk,id:"ambient-attendant",stationRole:"attendant",npcMotion:true,
      home:{side,patrol:true,strictness:"strict"},x:1.7,z:0,idleWidth:.9,idleSide:1};
    for(let frame=0;frame<9;frame++)stepStationPatrol(observer,time+frame*3100,.05);
    assert.equal(observer.x,1.7,"An idle attendant stays at their current post without traffic");
    for(let frame=0;frame<70;frame++)advancePassengerGait(observer,0,1/60);
    assert(observer.idleStance>.7);
    const cabinet=physicalCabinets[0];
    const stand=gateLocalPoint(cabinet,.28,cabinetWidth/2+.10*stationMeters);
    Object.assign(observer,{...stand,facing:Math.PI/2});
    for(let frame=0;frame<115;frame++)stepStationIdleHand(observer,time+frame*33,.033);
    assert(observer.idleHand?.weight>.8,"An attendant can rest a hand on a reachable cabinet");
    const home={side,patrol:true,strictness:"normal",gaze:"scan"};
    const crew=["attendant-2","attendant-3","attendant-4"].map(id=>
      createStationClerk(id,"attendant",{...stand,home,facing:Math.PI/2,stillFor:2}));
    assert.equal(new Set(crew.map(staff=>staff.walk)).size,crew.length);
    const contacts=crew.map(()=>[]),looks=crew.map(()=>[]);
    for(let frame=0;frame<750;frame++)for(const [index,staff] of crew.entries()){
      const now=time+frame*33;
      stepStationStaffLook(staff,now);
      stepStationIdleHand(staff,now,.033);
      contacts[index].push(staff.idleHand?.weight>.35);
      looks[index].push(staff.lookTarget);
    }
    assert(contacts.every(track=>track.includes(true) && track.includes(false)));
    assert.equal(new Set(contacts.map(track=>JSON.stringify(track))).size,crew.length,
      "Equal-length attendant IDs have individual cabinet handhold timing");
    assert.equal(new Set(looks.map(track=>JSON.stringify(track))).size,crew.length,
      "Attendants at the same position do not scan in unison");
    for(const staff of crew)stepStationPatrol(staff,time,.033);
    assert.equal(new Set(crew.map(staff=>staff.patrolAt)).size,crew.length);
    crew[0].job={};
    for(let i=0;i<30;i++)stepStationIdleHand(crew[0],time+25000+i*33,.033);
    assert(!crew[0].idleHand,"While responding to a passenger the attendant releases the cabinet");
    const p=makeStationActor(side,{figure:"man",baggage:"",magnetic:false,fareMisuse:"follow",wave:true});
    const leader=makeStationActor(side,{figure:"woman",baggage:"",magnetic:false});
    p.x=direction*.42;
    p.z=0;
    Object.assign(leader,{x:direction*.20,z:0,phase:"cross",readResult:"accepted"});
    station.actors.push(leader,p);
    p.queuedIn=station;
    assert(withStationLane(station,()=>prepareStationMisuse(station,p,time,.05),p));
    assert(p.misuseLeader===leader && p.phase==="push");
    const {x,z}=gateLocalPoint(station.lane,p.x,p.z);
    Object.assign(observer,{x:x+1.17*stationMeters,z,facing:-Math.PI/2,headTurn:0});
    stationStaff.set(observer.id,observer);
    for(let i=0;i<12;i++)observeStationMisuse(station,p,time+i*45,.045);
    assert(!p.misuseRecognized,"The attendant can miss the attempt when facing away");
    observer.facing=Math.PI/2;
    for(let i=0;i<12;i++)observeStationMisuse(station,p,time+680+i*45,.045);
    assert(p.misuseRecognized && p.stationIncident?.observer===observer);
    assert.equal(stationStaffResponse(observer,p,p.stationIncident,.8*stationMeters,time+1200),"check",
      "An attendant who notices tailgating starts by checking and calling out");
    assert(withStationLane(station,()=>stationGateEvidence(p,station.lane,side),p));
    Object.assign(p.gateTransit,{entered:true,witness:p.stationIncident});
    const before=gateLocalPoint(station.lane,-direction*.50,0);
    const outside=gateLocalPoint(station.lane,-direction*.64,0);
    withStationLane(station,()=>trackStationGateTransit(p,station.lane,before.x,before.z,outside.x,outside.z,time+1600),p);
    assert(p.stationIncident.confirmedPassage && p.stationIncident.observer===observer);
    assert.equal(stationStaffResponse(observer,p,p.stationIncident,.8*stationMeters,time+1680),"escort");

    const concealed=makeStationActor(side,{figure:"man",baggage:"",magnetic:false,fareMisuse:"follow"});
    Object.assign(concealed,{x:direction*.24,z:0,queuedIn:station,raisedBag:true});
    station.actors.length=0;
    station.actors.push(concealed);
    const seenPoint=gateLocalPoint(station.lane,concealed.x,concealed.z);
    Object.assign(observer,{x:seenPoint.x+2.0*stationMeters,z:seenPoint.z});
    for(let i=0;i<14;i++)recordStationWitness(station.lane,concealed,side,"follow",seenPoint,time+1800+i*40,.04);
    assert(!concealed.misuseRecognized,"A short look from farther away can miss a bag-obscured attempt");
    const spectator=makeStationActor(side,{figure:"man",baggage:"",magnetic:false});
    Object.assign(spectator,{x:seenPoint.x+.55*stationMeters,z:seenPoint.z});
    const crowdItem={state:"walk",p:spectator};
    stationDestinations.push(crowdItem);
    Object.assign(observer,{x:seenPoint.x+1.22*stationMeters,z:seenPoint.z});
    for(let i=0;i<14;i++)recordStationWitness(station.lane,concealed,side,"follow",seenPoint,time+2800+i*40,.04);
    assert(!concealed.misuseRecognized,"Another passenger can obstruct the line of sight");
    withStationLane(station,()=>{
      const transit=stationGateEvidence(concealed,station.lane,side);
      transit.entered=true;
      trackStationGateTransit(concealed,station.lane,before.x,before.z,outside.x,outside.z,time+3370);
    },concealed);
    assert(!concealed.stationIncident,"Without a witness or gate evidence the completed attempt is missed");
    stationDestinations.pop();
    for(let i=0;i<14;i++)recordStationWitness(station.lane,concealed,side,"follow",seenPoint,time+3850+i*40,.04);
    assert(concealed.misuseRecognized && concealed.stationIncident.observer===observer,
      "The same bag does not hide the attempt directly in front of an attentive attendant");
    withStationLane(station,()=>{
      const transit=stationGateEvidence(concealed,station.lane,side);
      Object.assign(transit,{entered:true,witness:concealed.stationIncident});
      const retreat=gateLocalPoint(station.lane,direction*.66,0);
      trackStationGateTransit(concealed,station.lane,seenPoint.x,seenPoint.z,retreat.x,retreat.z,time+4900);
    },concealed);
    assert(concealed.stationIncident.backedOut && !concealed.stationIncident.confirmedPassage);
    const wallet=makeStationActor(side,{figure:"man",baggage:"",magnetic:false,fareMisuse:"wallet"});
    Object.assign(wallet,{x:direction*.41,z:0,queuedIn:station});
    assert(withStationLane(station,()=>prepareStationMisuse(station,wallet,time,.05),wallet));
    assert(wallet.walletSide && wallet.phase==="push");
    p.ambientCue={kind:"wave",side:1,at:time,seconds:1.6,tempo:1.8};
    const gesture=passengerAmbientArm(p,time+480,1,passengerPlacement(p));
    const later=passengerAmbientArm(p,time+710,1,passengerPlacement(p));
    assert(gesture.point[1]>p.height*.82 && later.point[0]!==gesture.point[0]);
    stationStaff.delete(observer.id);
    station.actors.length=0;
  `);
  click("station-finish");

  set("station-scenario","retap");
  click("station-add-scenario");
  time(16000);
  assert.equal(totals().retaps,1);
  assert.equal(totals().rejected,0);
  assert.equal(totals().tx+totals().rx,1);
  assert(run(`(() => {
    const retry=simulationLog.findLast(event=>event.message==="処理未了のあと同じICをかざし直す");
    return retry && simulationLog.some(event=>event.category==="IC" && event.message==="処理未了" &&
      event.details.card==="npc-"+retry.details.traveler && event.details.lane===retry.details.lane);
  })()`));
  if(run("shinkansenOperator==='central'")){
    set("station-scenario","ex");
    click("station-add-scenario");
    time(18000);
    assert.equal(totals().tx,1);
    assert.equal(totals().slips,1);
    assert(run(`simulationLog.some(event=>event.category==="EX" && event.message==="EXご利用票を発行" && event.details.seat)`));
    set("station-scenario","ex-forgotten");
    click("station-add-scenario");
    waitForStationToDrain(18000);
    assert.equal(totals().tx,1);
    assert.equal(totals().slips,0);
    assert.equal(totals().forgottenSlips,1);
    assert(run(`simulationLog.some(event=>event.category==="EX" && event.message==="取り忘れたEXご利用票を回収")`));
    assert.equal(run("stationTraffic.size"),0);

    run(`
      assert(ensureStationRuntime());
      const station=[...stationTraffic.values()].find(item=>stationLaneAllows(item.lane,"tx"));
      globalThis.mixedStart=performance.now();
      enqueueStationActor(station,makeStationActor("tx",{figure:"woman",baggage:"",magnetic:false,
        ex:true,forgetExSlip:false,bad:false,stopAtReader:false}));
      enqueueStationActor(station,makeStationActor("tx",{figure:"man",baggage:"",magnetic:true,
        count:4,bad:false,stopAtReader:false}));
    `);
    waitForStationToDrain(23000);
    assert.equal(totals().tx,2);
    assert.equal(run("stationTraffic.size"),0);
    assert(run(`(() => {
      const events=simulationLog.filter(event=>event.ms>=mixedStart);
      const picked=events.findIndex(event=>event.message==="EXご利用票を受け取り");
      const inserted=events.findIndex(event=>event.category==="磁気券" && event.message==="投入");
      return picked>=0 && inserted>picked;
    })()`),"A following magnetic ticket must not occupy the outlet ahead of the leading passenger's EX slip");

    run(`
      assert(ensureStationRuntime());
      const station=[...stationTraffic.values()].find(item=>stationLaneAllows(item.lane,"rx"));
      const rejecting=makeStationActor("rx",{figure:"woman",baggage:"suitcase",magnetic:true,bad:true});
      const following=makeStationActor("rx",{figure:"man",baggage:"suitcase",forcedPass:true});
      Object.assign(rejecting,{phase:"retreat",x:.12,z:0});
      Object.assign(following,{phase:"push",x:-.10,z:.02});
      station.actors.push(rejecting,following);
    `);
    time(1500);
    const state=JSON.parse(run(`JSON.stringify([...stationTraffic.values()].flatMap(station=>station.actors)
      .map(({x,z,phase,facing,readResult,passed,hallMotion,observedRetreat})=>
        ({x,z,phase,facing,readResult,passed,hallMotion,noticedReturn:!!observedRetreat})))`));
    assert(state.every(p=>p.x<-.14),
      "A following passenger who intended to push through must yield to someone turning back "+JSON.stringify(state));
    waitForStationToDrain(43000);
    assert.equal(run("stationTraffic.size"),0);
  }else if(!run("stationUseShinkansen")){
    run(`
      resetLayoutDraft();
      addLayoutLane("dual",true);
      assert(commitLayoutDraft());
      const index=layoutLanes.findIndex(lane=>lane.valid && laneSides.every(side=>!hasLaneMagneticReader(lane,side)));
      assert(index>=0 && chooseLane(index));
      assert(decodeLayout(encodeLayout(layoutProject)).cabinets.some(cabinet=>cabinet.icOnly));
      byId("passenger-entry").value="tx";
      byId("magnetic-kind").value="single";
      cards[byId("card-id").value].inside=false;
      startPassenger();
      passenger.x=readCandidate(passenger).position[0]+.02;
      insertMagnetic();
      assert(!activeLane().ticketHandler && passenger.magneticTicket && !ticketShutterClosed(activeLane(),"tx"));
      startPassengerTap();
      assert(fare.read);
    `);
    time(200);
    assert.equal(run("fare.credits.length"),1);
    run("endPassengerTap();stopPassenger()");
    run(`
      assert(ensureStationRuntime());
      const lane=stationTraffic.get(selectedLane().id);
      assert(lane && laneSides.every(side=>!hasLaneMagneticReader(lane.lane,side)));
      enqueueStationActor(lane,makeStationActor("tx",{magnetic:false,bad:false,figure:"man",baggage:""}));
      stationBacklog.tx.push(makeStationActor("tx",{magnetic:true,bad:false,figure:"woman",baggage:""}));
    `);
    time(19000);
    assert.equal(totals().tx,2,"IC passenger passes an IC-only gate and a magnetic passenger uses a compatible lane");
    assert.equal(run("stationTraffic.size"),0);
  }

  set("station-clock","specified"); set("station-day",1); set("station-clock-time","08:00");
  const morning=JSON.parse(run("JSON.stringify(readStationProfile())"));
  set("station-day",6); set("station-clock-time","13:10");
  const weekend=JSON.parse(run("JSON.stringify(readStationProfile())"));
  assert.notEqual(morning.label,weekend.label);
  assert(weekend.ticket>morning.ticket && weekend.children>morning.children && weekend.luggage>morning.luggage);
  set("station-clock","now");
  assert(run(`(() => {
    const profile=readStationProfile(new Date("2026-11-20T23:00:00Z"));
    return profile.clock==="08:00" && profile.day===6 && profile.label===${JSON.stringify(weekend.label)};
  })()`));
  set("station-clock","specified");
  change("station-clock");
  const displayedExit=elements["station-exit-rate"].value;
  const displayedTicket=elements["station-ticket-rate"].value;
  assert(!elements["station-entry-rate"].disabled && !elements["station-ticket-rate"].disabled);
  set("station-entry-rate",37);
  elements["station-entry-rate"].listeners.input();
  assert.equal(elements["station-clock"].value,"custom");
  assert.equal(run("stationProfile.rates.tx"),37);
  assert.equal(elements["station-exit-rate"].value,displayedExit);
  assert.equal(elements["station-ticket-rate"].value,displayedTicket);
  set("station-clock","now");
  change("station-clock");
  set("station-clock","custom");
  change("station-clock");
  assert.equal(run("readStationProfile().rates.tx"),37);

  assert(run(`(() => {
    const traveler=makeStationActor("tx",{figure:"woman",baggage:"suitcase",largeCase:true});
    const [body]=stationBaggageBounds(traveler);
    const at=(u,v,w)=>body.center.map((c,i)=>c+u*body.axes[0][i]+v*body.axes[1][i]+w*body.axes[2][i]);
    const u=(body.min[0]+body.max[0])/2,v=body.max[1]-.01;
    const beam={start:at(u,v,body.max[2]+.12),end:at(u,v,body.min[2]+.045)};
    const withBag=passengerBounds(0,traveler);
    const withoutBag=passengerBounds(0,{...traveler,baggage:null});
    return optics.through(beam,withBag).blocked && !optics.through(beam,withoutBag).blocked;
  })()`),"A suitcase alone can interrupt a simulated beam");

  set("station-clock","custom");
  set("station-scenario","family");
  click("station-add-scenario");
  time(17000);
  assert.equal(totals().tx+totals().rx,2,"Parent and preschooler must both cross");
  assert.equal(totals().free,1,"Sensors classify the preschooler without consuming a credit");
  assert.equal(totals().rejected,0);
  assert.equal(run("stationTraffic.size"),0);

  if(run("stationUseShinkansen")){
    set("station-scenario","four-tickets");
    click("station-add-scenario");
    time(16000);
    assert.equal(totals().tx,1);
    assert(run(`simulationLog.some(event=>event.message==="取出口の手前で発券を待つ" &&
      event.details.count===4)`));
  }

  run(`
    const index=layoutLanes.findIndex(lane=>stationLaneAllows(lane,"tx") && hasLaneMagneticReader(lane,"tx"));
    assert(chooseLane(index));
    byId("passenger-entry").value="tx";
    byId("card-response").value="sf";
    cards[byId("card-id").value].inside=false;
    if(shinkansenOperator)cards[byId("card-id").value].shinkansenProduct="frex";
  `);
  click("settings-station");
  click("passenger-start");
  click("station-stop");
  run(`
    const player=stationPlayer;
    const ai=[...stationTraffic.values()].find(item=>item!==player.station && stationLaneAllows(item.lane,"rx"));
    if(ai)enqueueStationActor(ai,makeStationActor("rx",{magnetic:false,bad:false,baggage:""}));
    player.x=readCandidate(player).position[0]+.075;
    player.z=0;
    heldKeys.add("w");
    startPassengerTap();
    assert(player.station.lane.fare.read?.stationPlayer);
  `);
  time(240);
  assert(run("stationPlayer.station.lane.fare.credits.some(credit=>credit.stationOwner===0)"));
  run("endPassengerTap()");
  time(5600);
  run("heldKeys.clear()");
  assert(run("stationPlayer.passed && stationPlayer.x<-.7"));
  assert(run("simulationLog.some(event=>event.message==='操作する旅客が通過' && event.details.media==='ICカード')"));
  click("passenger-start");
  time(12000);
  assert.equal(run("stationTraffic.size"),0);

  run(`stationFixtures.counter={...stationFixtures.counter,clerk:false};syncStationStaff();`);
  click("settings-run");
  click("passenger-start");
  run(`
    byId("view-mode").value="first";
    cards[byId("card-id").value].inside=false;
    heldKeys.add("w");
  `);
  const readyToTap=()=>run(`passage.side==="tx" && readCandidate(passenger).distance<=fareMediaReach`);
  for(let elapsed=0;elapsed<1800 && !readyToTap();elapsed+=33)advance(33);
  assert(readyToTap());
  run(`
    heldKeys.clear();
    startPassengerTap();
    assert(fare.read);
    globalThis.stationHandoff={player:passenger,lane:activeLane(),fare,read:fare.read,passage,
      x:passenger.x,z:passenger.z,ticket:passenger.magneticTicket};
  `);
  click("settings-station");
  click("station-start");
  run(`
    const before=stationHandoff;
    assert.equal(stationPlayer,before.player);
    assert.equal(stationPlayer.station.lane,before.lane);
    assert.equal(stationPlayer.station.passage,before.passage);
    assert.equal(stationPlayer.station.lane.fare,before.fare);
    assert.equal(before.fare.read,before.read);
    assert.equal(stationPlayer.x,before.x);
    assert.equal(stationPlayer.z,before.z);
    assert.equal(stationPlayer.magneticTicket,before.ticket);
    assert.equal(byId("view-mode").value,"first");
    assert(stationAccepting);
  `);
  time(180);
  assert(run("stationPlayer.station.lane.fare.credits.some(credit=>credit.stationOwner===0)"));
  click("station-stop");
  run(`
    endPassengerTap();
    byId("view-mode").value="fixed";
    heldKeys.add("arrowup");
  `);
  time(5600);
  run("heldKeys.clear()");
  assert(run("stationPlayer.passed && stationPlayer.x<-.7"));
  click("station-finish");
  assert.equal(run("selectedLane().fare.credits.length"),0,"Ending station mode cannot restore a stale manual credit");

  click("settings-run");
  set("magnetic-kind","single");
  click("passenger-start");
  run(`
    passenger.x=magneticPoint(activeLane(),"tx","inlet")[0]+.02;
    insertMagnetic();
    globalThis.handoffTicket=activeLane().ticketHandler;
    assert(handoffTicket);
  `);
  click("settings-station");
  click("station-start");
  assert(run("stationPlayer.station.lane.ticketHandler===handoffTicket"));
  time(2000);
  assert(run("stationPlayer.station.lane.ticketOutlets.tx===handoffTicket && handoffTicket.phase==='ready'"));
  click("station-finish");
  run(`stationFixtures.counter={...stationFixtures.counter,clerk:true};syncStationStaff();`);

  set("station-scenario","run");
  click("station-add-scenario");
  for(let i=0;i<8500;i+=33){
    time(33);
    if(run(`[...stationTraffic.values()].some(s=>s.actors.some(p=>p.phase==="cross" &&
      Math.abs(p.x)<.2))`))break;
  }
  run(`
    const lane=[...stationTraffic.values()].find(s=>s.actors.some(p=>p.phase==="cross" && Math.abs(p.x)<.2));
    assert(lane,"The reset test needs a passenger inside the corridor");
    const person=lane.actors.find(p=>p.phase==="cross");
    globalThis.resetTravelerProbe={person,lane,x:person.x,z:person.z};
    beginLaneReset(lane.lane,performance.now(),"監視盤");
  `);
  time(400);
  assert(run(`(() => {
    const {person,lane,x}=resetTravelerProbe;
    return lane.lane.reset && Math.abs(person.x-x)>.07;
  })()`),"An NPC keeps walking while the lane is reset");
  time(14000);
  assert.equal(run("stationTraffic.size"),0);

  run(`
    byId("passenger-entry").value="tx";
    byId("view-mode").value="fixed";
    startPassenger();
    passenger.x=.10;
    passenger.z=0;
    heldKeys.add("arrowup");heldKeys.add("arrowright");
  `);
  time(250);
  assert(run("passenger.x<.095 && Math.abs(passenger.z)>.005 && canWalkAt(passenger.x,passenger.z)"),
    "Forward and lateral input move together inside the cabinet boundaries");
  run("stopPassenger()");

  run(`
    const first=layoutLanes.findIndex(lane=>lane.valid),second=layoutLanes.findIndex((lane,index)=>lane.valid && index!==first);
    assert(first>=0 && second>=0);
    assert(chooseLane(first));
  `);
  set("lane-frequency",2100);
  elements["lane-frequency"].listeners.change();
  assert(run("touchFrequencyForLane(selectedLane())===2100 && Object.values(decodeLayout(encodeLayout(layoutProject)).settings).some(s=>s.touchHz===2100)"));
  run("assert(chooseLane(layoutLanes.findIndex(l=>l.valid && l!==selectedLane())))");
  assert(run("touchFrequencyForLane(selectedLane())===Number(byId('beep-frequency').value)"));

  const monitor=elements["gate-monitor"];
  monitor.showModal=()=>{monitor.open=true;};
  monitor.show=()=>{monitor.open=true;};
  monitor.close=()=>{monitor.open=false;monitor.listeners.close();};
  set("station-clock","specified");set("station-day",6);set("station-clock-time","13:10");
  elements["station-clock"].listeners.change();
  click("monitor-open");
  assert.equal(elements["monitor-clock"].textContent,"土曜日 13:10");
  click("monitor-pip");
  assert(run("!monitorIsModal() && byId('gate-monitor').open"));
  set("station-clock-time","16:40");
  elements["station-clock-time"].listeners.change();
  assert.equal(elements["monitor-clock"].textContent,"土曜日 16:40");
  click("monitor-pip");
  assert(run("monitorIsModal()"));
  click("monitor-close");

  set("operation-mode","inspect");
  elements["operation-mode"].listeners.change();
  set("inspect-tx-shutter","closed");
  elements["inspect-tx-shutter"].listeners.change();
  assert(run("ticketShutterClosed(activeLane(),'tx')"));
  assert(run("!ticketShutterClosed(activeLane(),'rx')"));
  set("inspect-tx-shutter","open");
  elements["inspect-tx-shutter"].listeners.change();
  assert(run("!ticketShutterClosed(activeLane(),'tx')"));
  set("inspect-tx-out-screen","test");
  if(run("stationUseShinkansen")){
    set("inspect-tx-in-screen","error");
    assert.equal(run("eg7000MonitorContent(activeLane(),'tx','in',0).art"),"cannot-process");
    assert.equal(run("eg7000MonitorContent(activeLane(),'tx','out',0).icon"),"test");
    assert(run("!model.materials.some(material=>material.name==='display-warning')"));
  }else assert.equal(run("eg40MonitorContent(activeLane(),'tx',0).title"),"表示器点検");
  run(`
    const pair="tx-end", flap=flapPositions[pair], now=performance.now();
    blockedThrough.clear();
    setFlap(pair,false,true);
    setFlap(pair,true);
    advanceFlaps(now);advanceFlaps(now+180);
    const closing=flap.value;
    assert(closing>.1 && closing<.7);
    setFlap(pair,false);
    assert.equal(flap.value,closing);
    advanceFlaps(now+195);
    assert(Math.abs(flap.value-closing)<.045,"Reversal preserves position and decelerates the previous movement");
    advanceFlaps(now+370);
    const opening=flap.value;
    assert(opening>0 && opening<flap.from+.25);
    setFlap(pair,true);
    assert.equal(flap.value,opening);
    advanceFlaps(now+385);
    assert(Math.abs(flap.value-opening)<.045);
    advanceFlaps(now+1100);
    assert.equal(flap.value,1);
    if(model.extras.ic_only_cabinets)assert(routeDisplays.get("tx-standard-ic")?.arrow.some(mesh=>mesh.count>0));
  `);
  set("operation-mode","operate");
  elements["operation-mode"].listeners.change();
  set("station-clock","custom");
  // Restore the saved manual rates before editing them, as the UI does.
  // An unrelated arrival must not occupy the isolated ticket outlet below.
  change("station-clock");
  set("station-entry-rate",0);
  set("station-exit-rate",0);
  click("station-start");
  run(`
    assert(stationProfile.rates.tx===0 && stationProfile.rates.rx===0);
    stationAccepting=false;
    const station=[...stationTraffic.values()].find(item=>item.lane.mode==="both");
    assert(station);
    const otherModes=[...stationTraffic.values()].filter(item=>item!==station).map(({lane})=>[lane,lane.mode]);
    for(const [lane] of otherModes)lane.mode="stop";
    const credit=addFareCredit(station.lane.fare,"adult","残留した正券");
    Object.assign(credit,{side:"tx",stationOwner:-1});
    station.lane.fare.side="tx";
    const next=enqueueStationActor(station,makeStationActor("rx",{figure:"man",magnetic:false,bad:false}));
    globalThis.reversalProbe={station,next,otherModes};
  `);
  time(2900);
  assert(run("reversalProbe.station.queues.rx.includes(reversalProbe.next) && !reversalProbe.station.passage.side"),
    "An opposing entrant must not block the surplus credit timer");
  time(14500);
  assert.equal(totals().rx,1,"The opposite direction resumes after the unused credit expires");
  run("for(const [lane,mode] of reversalProbe.otherModes)lane.mode=mode");
  click("station-finish");
  click("station-layout-open");
  click("station-kind-counter");
  set("station-counter-end","left");
  set("station-counter-gap",1.30);
  elements["station-counter-clerk"].checked=true;
  elements["station-counter-staffed"].checked=true;
  click("station-counter-dock");
  assert(run("Math.abs(stationCounterEdge(stationFixtureDraft.counter).gap/stationMeters-1.30)<1e-7"));
  click("station-kind-guard");
  set("station-staff-gaze","scan");
  click("station-place");
  click("station-layout-apply");
  assert.equal(run("stationFixtures.guard.gaze"),"scan");
  run(`
    const gap=stationCounterEdge(stationFixtures.counter);
    assert(stationGateBlocks(.26,gap.z,-.26,gap.z),"A closed staffed flap prevents crossing");
    for(const side of laneSides){
      const target=stationAssistanceTarget(side);
      assert(target.atGate && target.staffed && target.z===gap.z);
    }
    const npc=makeStationActor("tx",{figure:"man",baggage:"",bad:false});
    npc.gaitStep=npc.height*.3;
    npc.walk=1.1;
    const shape=passengerDimensions(npc);
    for(const side of [-1,1]){
      const leg=passengerLeg(npc,shape,side,passengerFootfall(npc,side));
      assert(Math.abs(Math.hypot(...sub(leg.base,leg.knee))/(shape.hip-npc.height*.006)-.515)<1e-6);
      assert(Math.abs(Math.hypot(...sub(leg.knee,leg.ankle))/(shape.hip-npc.height*.006)-.485)<1e-6);
    }
  `);
  set("station-scenario","staffed");
  click("station-add-scenario");
  time(17000);
  assert.equal(totals().served,1);
  assert.equal(totals().tx+totals().rx,1,"A traveler can cross the staffed gap after consultation");
  assert(run("simulationLog.some(event=>event.category==='有人改札' && event.message==='駅員の案内で通過')"));
  assert.equal(run("stationGate.opening"),0,"The staffed flaps closed after the passenger cleared them");
  click("station-finish");
  click("station-layout-open");
  click("station-kind-counter");
  set("station-counter-gap",0);
  click("station-counter-dock");
  click("station-layout-apply");
  run(`
    for(const side of laneSides){
      const target=stationAssistanceTarget(side);
      assert(!target.atGate && Math.abs(target.x)>.54);
      const cabinet=physicalCabinets.at(-1);
      const npc=makeStationActor(side,{figure:"man",baggage:"",bad:false});
      const obstacles=stationNavigationObstacles(npc);
      assert(!stationClearSegment(.9,cabinet.offset,-.9,cabinet.offset,obstacles),"The direct route through the cabinet is blocked");
      assert(stationHallWaypoint({x:.9,z:cabinet.offset},-.9,cabinet.offset,obstacles),"A route around the cabinet exists");
    }
  `);
  click("station-start");
  run(`
    const lane=[...stationTraffic.values()].find(item=>stationLaneAllows(item.lane,"tx"));
    const far=physicalCabinets.at(-1).offset+.72;
    stationFixtures.attendant={x:1.04,z:far,side:"tx",yaw:0,gaze:"fixed",strictness:"strict"};
    syncStationStaff();
    const staff=stationStaff.get("attendant"), now=performance.now();
    const p=makeStationActor("tx",{figure:"man",magnetic:false,bad:false});
    Object.assign(p,{x:1.24,z:far+.38});
    assert(stationWalkingBlocked(p,staff.x-.25,staff.z,staff.x+.25,staff.z));
    const item={p,state:"walk"};
    stationDestinations.push(item);
    noteStationIncident(p,"ticket",lane.lane,"tx",now);
    globalThis.stationStaffProbe={lane,staff,p,item,home:staff.home};
  `);
  time(1000);
  assert(run("stationStaffProbe.staff.job?.incident.kind==='ticket' && stationStaffProbe.item.staffTask===stationStaffProbe.staff"));
  time(11200);
  assert(run("simulationLog.some(event=>event.category==='駅員' && event.message==='きっぷ・事情の確認を終了')"));
  assert(run("Math.hypot(stationStaffProbe.staff.x-stationStaffProbe.home.x,stationStaffProbe.staff.z-stationStaffProbe.home.z)<.05"));
  run(`
    delete stationFixtures.guard;
    syncStationStaff();
    const {lane,staff,home}=stationStaffProbe,now=performance.now();
    const p=makeStationActor("tx",{figure:"man",forcedPass:true});
    Object.assign(p,{x:1.43,z:home.z+.40});
    noteStationIncident(p,"breach",lane.lane,"tx",now);
    const incident=p.stationIncident;
    const distance=Math.hypot(p.x-staff.x,p.z-staff.z);
    for(let i=0;i<100 && stationStaffResponse(staff,p,incident,distance)!=="escort";i++)incident.at-=19;
    assert.equal(stationStaffResponse(staff,p,incident,distance),"escort");
    const item={p,state:"depart",x:2.72,z:p.z};
    stationDestinations.push(item);
  `);
  time(16500);
  assert(run("simulationLog.some(event=>event.category==='駅員' && event.message==='駅員が旅客を場外まで連行')"));
  run(`
    const {lane}=stationStaffProbe,now=performance.now();
    const p=makeStationActor("tx",{figure:"man",bad:false});
    Object.assign(p,{x:.27,z:0,phase:"retreat",laneProgress:{x:.27,z:0,phase:"retreat",at:now-8000}});
    lane.actors.push(p);
    checkStationLaneProgress(lane,p,now);
    assert(p.stationRecovery);
    assert.equal(p.stationIncident.kind,"obstruction");
    dispatchStationStaff(null,now,p);
    assert(p.stationClearRequest || [...stationStaff.values()].some(staff=>staff.job?.p===p),
      "Staff respond to the stalled traveler from their post or by approaching the lane");
    globalThis.stoppedNpcProbe={lane,p};
  `);
  time(7800);
  assert(run("!stoppedNpcProbe.lane.actors.includes(stoppedNpcProbe.p)"),"A stuck NPC walks out of the passage");
  run(`
    const {lane:station}=stationStaffProbe,now=performance.now();
    const lane=station.lane;
    const p=makeStationActor("tx",{figure:"man",magnetic:true,bad:false});
    const ticket={owner:p.magneticOwner,side:"tx",slot:"return",phase:"ready",
      media:p.magneticTicket,startedAt:now-1000,readyAt:now-100};
    const point=magneticTicketPose(lane,ticket,now).point;
    Object.assign(p,{x:point[0]-gateX(lane)+.10,z:clamp(point[2]-lane.offset,-lane.width/2+.06,lane.width/2-.06),
      phase:"cross",magneticTicket:null,readResult:"accepted"});
    lane.ticketOutlets={tx:ticket};
    withStationLane(station,()=>{
      assert(ticketWithinReach(point));
      stepStationActor(station,now,.033);
      assert(lane.ticketPickup?.traveler===p,"An available ticket is taken as soon as it is within reach");
      advanceMagneticHandlers(lane.ticketPickup.at,[lane]);
      assert.equal(p.magneticTicket,ticket.media);
      assert.equal(lane.ticketOutlets.tx,undefined);
    },p);
  `);
  run(`
    const {lane:station}=stationStaffProbe,now=performance.now();
    const owner=makeStationActor("tx",{figure:"man",magnetic:true,bad:false});
    Object.assign(owner,{x:-.85,z:0,phase:"cross",passed:false});
    const outlet={owner:owner.magneticOwner,side:"tx",slot:"return",phase:"ready"};
    const next={owner:Symbol(),side:"tx",phase:"waiting-outlet",media:{type:"single"}};
    station.lane.ticketOutlets={tx:outlet};
    station.lane.ticketHandler=next;
    assert(disposeStationActor(station,owner,now));
    assert.equal(outlet.phase,"retracting","Physical departure frees a paper outlet even when the sensor track was lost");
    advanceMagneticHandlers(outlet.readyAt+1,[station.lane]);
    assert.equal(next.phase,"returning","The following passenger's ticket can now leave the handler");
  `);
  click("station-finish");
  run(`
    delete stationFixtures.counter;
    stationNavigationCache.clear();
    const lane=layoutLanes.find(lane=>lane.valid && hasLaneMagneticReader(lane,"tx"));
    assert(chooseLane(layoutLanes.indexOf(lane)));
    stationFixtures.attendant={x:1.1,z:lane.offset+.54,side:"tx",yaw:0,gaze:"fixed",strictness:"strict"};
    syncStationStaff();
    assert(stationResetTarget(lane,stationStaff.get("attendant")));
  `);
  set("station-scenario","staff-release");
  click("station-add-scenario");
  time(24000);
  assert(run("simulationLog.some(event=>event.message==='通過した旅客にきっぷを返す')"));
  click("station-finish");
  run(`
    const point=magneticPoint(selectedLane(),"tx","return"),direction=Math.sign(point[0])||-1;
    stationFixtures.attendant={...stationFixtures.attendant,x:direction*.68,z:point[2]+.13,side:direction>0?"tx":"rx"};
    syncStationStaff();
  `);
  set("station-scenario","staff-forgotten");
  click("station-add-scenario");
  time(17000);
  assert(run("simulationLog.some(event=>event.message==='追いついた旅客に取り忘れたきっぷを渡す')"));
  click("station-finish");
  click("station-start");
  run(`
    placeStationPlayer();
    const p=stationPlayer,staff=stationStaff.get("attendant"),lane=p.station.lane,now=performance.now();
    Object.assign(p,{x:staff.x,z:staff.z-lane.offset+.74*stationMeters,pushedFlap:"rx-end"});
    noteStationIncident(p,"breach",lane,p.side,now);
    for(let i=0;i<100 && stationStaffResponse(staff,p,p.stationIncident,.74*stationMeters)!=="escort";i++)
      p.stationIncident.at-=19;
  `);
  time(2400);
  assert(run(`stationRespawn?.staff?.job?.touchAt != null && stationPlayer &&
    !byId("station-caught").hidden && byId("station-respawn").hidden`),
    "腕に手が届いてから BUSTED を表示し、フェード中は旅客を描画する");
  const stationClockBefore=run("stationTime");
  time(4400);
  assert(run("stationTime")>stationClockBefore);
  assert(run("!stationPlayer && !byId('station-respawn').hidden"));
  click("station-respawn");
  assert(run("stationPlayer && stationAccepting && byId('station-caught').hidden"));
  click("station-finish");
  run(`
    delete stationFixtures.attendant;
    stationFixtures.counter={x:1.67,z:selectedLane().offset+.65,side:"tx",yaw:0,style:"standard",clerk:true};
    stationNavigationCache.clear();
    syncStationStaff();
    assert.equal(stationStaff.size,1);
  `);
  set("station-scenario","staff-ticket");
  click("station-add-scenario");
  time(2400);
  assert(run(`const clerk=stationStaff.get("counter");
    Math.hypot(clerk.x-clerk.home.x,clerk.z-clerk.home.z)>.18*stationMeters`),
    "カウンタ付属の駅員が持ち場から応対に向かう");
  time(9500);
  assert(run(`simulationLog.some(event=>event.message==="旅客にきっぷを返す" && event.details?.role==="counter")`));
  click("station-finish");
  run(`
    delete stationFixtures.counter;
    stationNavigationCache.clear();
    syncStationStaff();
    const p={height:1.72*stationMeters,npcMotion:true,walk:0};
    const values=[];
    for(let frame=0;frame<150;frame++){
      advancePassengerGait(p,1.35*stationMeters/60,1/60);
      if(frame>45)values.push(passengerPelvis(p).rise);
    }
    assert(Math.max(...values)-Math.min(...values)<.011*p.height);

    const people=[0,1].map(number=>({number,x:1.19,z:number*.15*stationMeters,
      height:p.height,reader:[0,0,0],npcMotion:true,walk:0,facing:0,speed:1.3*stationMeters}));
    const goals=[.64,-.64];
    for(const p of people)stationDestinations.push({p,state:"depart"});
    for(let i=0;i<240;i++){
      stationTime+=1000/60;
      for(const p of people)walkStationHall(p,1.19,goals[p.number],1/60);
    }
    assert(people.every(p=>Math.abs(p.z-goals[p.number])<.025),"Close opposing pedestrians pass each other");
    stationDestinations.length=0;
  `);
  click("station-start");
  run(`
    stationAccepting=false;
    delete stationFixtures.counter;
    stationNavigationCache.clear();
    const runtime=stationTraffic.get(selectedLane().id),lane=runtime.lane,now=performance.now();
    stationFixtures.attendant={x:-.82,z:lane.offset+.17,side:"rx",yaw:180,gaze:"scan",strictness:"normal"};
    stationFixtures.guard={x:-3.3,z:lane.offset+1.0,side:"rx",yaw:180,gaze:"scan",strictness:"strict"};
    syncStationStaff();
    const staff=stationStaff.get("attendant"),guard=stationStaff.get("guard");
    const child=makeStationActor("tx",{figure:"child",baggage:""});
    const parent=makeStationActor("tx",{figure:"man",magnetic:true});
    child.familyParent=parent;
    lane.ticketHandler={owner:parent.magneticOwner,phase:"reading"};
    assert.equal(stationStaffResponse(staff,child,noteStationIncident(child,"rainbow",lane,"tx",now),.5*stationMeters),"observe");
    lane.ticketHandler=null;
    const tourist=makeStationActor("tx",{figure:"man",bad:true,continueOnError:true});
    const confused=noteStationIncident(tourist,"breach",lane,"tx",now,{fareError:"sequence",forcedFlap:true});
    assert.equal(stationStaffResponse(staff,tourist,confused,.6*stationMeters),"check");
    assert.equal(stationStaffResponse(guard,tourist,confused,6*stationMeters),null);
    placeStationPlayer();
    const p=stationPlayer;
    Object.assign(p,{x:-.49,z:0,side:"tx"});
    withStationLane(runtime,()=>{
      const beam=runtime.through.reduce((a,b)=>Math.abs(a.start[0]-p.x)<Math.abs(b.start[0]-p.x)?a:b);
      triggerRainbow({side:"tx",beam:beam.id, singleHeightSide:"tx",heightLogic:{or:true,and:false}},now);
    },p);
    assert.equal(p.stationIncident?.kind,"rainbow");
    globalThis.stationRainbowResponse={p,staff,guard,runtime};
  `);
  time(800);
  assert(run("stationRainbowResponse.p.stationIncident.warning && !stationRespawn"),
    "虹だけが鳴った段階では声をかける");
  run(`
    const {p,runtime}=stationRainbowResponse;
    withStationLane(runtime,()=>finishRainbowSound(runtime.lane),p);
    byId("view-mode").value="fixed";
    heldKeys.add("arrowup");
  `);
  for(let elapsed=0;elapsed<2500 && run("stationRainbowResponse.p.x>-.68");elapsed+=33)tick();
  run(`heldKeys.delete("arrowup");`);
  assert(run("stationRainbowResponse.p.stationIncident?.confirmedPassage"),
    "虹が鳴り終わったあと、案内を受けずに抜けた場合も追跡する");
  for(let elapsed=0;elapsed<2500 && !run("stationRainbowResponse.p.stationHeldBy");elapsed+=33)tick();
  assert(run(`const {p,staff}=stationRainbowResponse;
    p.stationHeldBy===staff && staff.job.phase==="hold" && !stationRespawn`));
  const heldPosition=run("stationRainbowResponse.p.x");
  run('heldKeys.add("w")');
  time(230);
  assert.equal(run("stationRainbowResponse.p.x"),heldPosition,"腕を取った後は入力で制止が外れない");
  assert(run("stationRespawn?.staff===stationRainbowResponse.staff && stationRainbowResponse.staff.job.touchAt!=null"),
    "成人が声かけ後も無札で進み、手が届いた時に制止する");
  click("station-finish");
  run(`
    assert(ensureStationRuntime());
    placeStationPlayer();
    const p=stationPlayer,lane=p.station.lane,now=performance.now();
    const apron=gateLocalPoint(lane,-1.37,0),otherEnd=gateLocalPoint(lane,-3.3,0);
    Object.assign(p,{x:-1.37,z:0,side:"tx"});
    stationFixtures.attendant={...otherEnd,side:"rx",yaw:180,strictness:"strict"};
    stationFixtures.guard={x:apron.x,z:apron.z+.39*stationMeters,side:"rx",yaw:180,strictness:"normal"};
    stationNavigationCache.clear();
    syncStationStaff();
    const guard=stationStaff.get("guard"),attendant=stationStaff.get("attendant");
    Object.assign(guard,{...apron,z:apron.z+.39*stationMeters,returning:false});
    Object.assign(attendant,{...otherEnd,returning:false});
    assert(stationCanReachTraveler(guard,apron,1.25));
    const incident=noteStationIncident(p,"rainbow",lane,"tx",now);
    incident.warning={at:now-1800,...gateLocalPoint(lane,-.49,0),staffX:attendant.x,staffZ:attendant.z};
    incident.pursuitUntil=now+30000;
    incident.handled=true;
    p.stationPursuit=incident;
    attendant.job={p,incident,response:"escort",phase:"approach",meeting:otherEnd,deadline:now+10000};
    globalThis.stationHandoffProbe={p,guard,attendant,incident};
    const lines=["確認させてください","いったん横へお願いします","お持ちのきっぷを見せてください"];
    const first=stationDialogue({p,incident},lines);
    const otherLines=Array.from({length:lines.length-1},()=>stationDialogue({p,incident},lines));
    assert.equal(new Set([first,...otherLines]).size,lines.length,"Every line is used before cycling");
  `);
  time(100);
  assert(run("stationHandoffProbe.guard.job?.incident===stationHandoffProbe.incident && !stationHandoffProbe.attendant.job"),
    "改札内で近くの駅員に出会ったら、追跡を直ちに引き継ぐ");
  for(let elapsed=0;elapsed<2400 && !run("stationRespawn");elapsed+=33)tick();
  assert(run("stationRespawn?.staff===stationHandoffProbe.guard"),"同じ旅客の腕を取って制止する");
  click("station-finish");
  click("settings-run");
  click("passenger-start");
  assert(run("stationPlayer && stationTraffic.size && !stationAccepting"),
    "駅員を配置して旅客操作を始めると、流入を開始せず駅員が動作する");
  run(`
    const p=stationPlayer,staff=stationStaff.get("attendant"),now=performance.now();
    const end=showStationSpeech("駅員「きっぷはお持ちですか」",now,staff,p);
    assert.equal(byId("station-speech")["data-addressed"],"true");
    assert.equal(byId("station-speech")["data-speaker"],"staff");
    showStationSpeech("旅客「乗り換えはどちらですか」",now+100,{},{});
    assert.equal(byId("station-speech")["data-addressed"],"true");
    showStationSpeech("旅客「乗り換えはどちらですか」",now+4000,{},{});
    assert.equal(byId("station-speech")["data-addressed"],"false");
    assert(passengerConversationPose(staff,now+300).mouth>0);
    assert(passengerConversationPose(p,p.stationNod.at+200).pitch<0);
    assert.equal(passengerConversationPose(staff,end+1).mouth,0);
    const lane=p.station.lane;
    const nowPose=stationTime??now;
    const incident=noteStationIncident(p,"rainbow",lane,p.side,nowPose);
    incident.pursuitUntil=nowPose+52000;
    assert.equal(stationStaffResponse(staff,p,incident,.6*stationMeters,nowPose+15000),"escort");
    assert.equal(stationStaffResponse(staff,p,incident,.6*stationMeters,nowPose+53000),"check");
    byId("station-reset-policy").value="prohibited";
    assert(!stationStartResetDuty(staff,lane,"staff-cross",now));
    byId("station-reset-policy").value="allowed";
    assert(stationStartResetDuty(staff,lane,"staff-cross",now));
    byId("station-reset-policy").value="prohibited";
    stepStationResetDuty(staff,staff.job,now+33,.033);
    assert(!staff.job && !lane.reset);
    byId("station-reset-policy").value="allowed";
  `);
  click("station-finish");
  run(`
    const lane=selectedLane();
    stationFixtures.attendant={x:-.88,z:lane.offset+.17,side:"rx",yaw:0,gaze:"fixed",strictness:"normal"};
    syncStationStaff();
    placeStationPlayer();
    const traveler=stationPlayer,staff=stationStaff.get("attendant");
    traveler.x=.33;
    traveler.z=0;
    noteStationIncident(traveler,"ticket",traveler.station.lane,"tx",performance.now(),{fareError:"balance"});
    globalThis.flapHelpProbe={staff,traveler};
  `);
  for(let i=0;i<165;i++){
    tick();
    assert(run("flapHelpProbe.staff.x<0"),"通常エラーの応対で駅員が反対側に渡らない");
  }
  assert(run(`simulationLog.some(event=>event.message==="持ち場側からフラップ越しに応対")`));
  click("station-finish");
  run(`
    const now=performance.now(),unit=stationMeters;
    const traveler={height:1.73*unit,facing:Math.PI/2};
    const staff={x:1.4,z:0,height:1.68*unit,facing:-Math.PI/2,stationRole:"attendant"};
    const [end]=stationResolveBodyContact(traveler,1.4+.55*unit,0,1.4+.12*unit,0,[staff],.22,now,()=>true);
    assert(end>1.4+.12*unit && end<1.4+.48*unit);
    assert(staff.x<1.4,"A push must actually displace the other person's body");
    assert(traveler.contactPose && staff.contactPose && staff.balanceStep);
    for(const p of [traveler,staff])assert(passengerContactMotion(p,now+130)?.hands>0);
  `);
  // Exercise the same placed equipment objects that the live station uses.
  const selectFixture=id=>run(`chooseStationFixture(${JSON.stringify(id)})`);
  click("station-layout-open");
  for(const role of ["guard","attendant","counter"]){
    click("station-kind-"+role);
    if(!run(`stationFixtureDraft["${role}"]`))click("station-place");
    click("station-fixture-add");
    assert.equal(run("selectedStationFixture()"),role+"-2");
    assert.equal(Number(elements["station-count-"+role].textContent),2);
    click("station-fixture-prev");
    assert.equal(run("selectedStationFixture()"),role);
    click("station-fixture-next");
    assert.equal(run("selectedStationFixture()"),role+"-2");
    assert(run(`Math.hypot(stationFixtureDraft["${role}-2"].x-stationFixtureDraft["${role}"].x,
      stationFixtureDraft["${role}-2"].z-stationFixtureDraft["${role}"].z)>.30*stationMeters`));
  }
  for(const id of ["counter","counter-2"]){
    selectFixture(id);
    elements["station-counter-clerk"].checked=true;
    elements["station-counter-staffed"].checked=true;
    set("station-counter-end",id==="counter"?"left":"right");
    set("station-counter-gap",1.30);
    set("station-counter-clerks",id==="counter"?3:2);
    click("station-counter-dock");
  }
  click("station-layout-apply");
  run(`
    for(const id of ["guard","guard-2","attendant","attendant-2","counter","counter-2"])
      assert(stationStaff.has(id));
    assert.equal([...stationStaff.values()].filter(staff=>staff.stationRole==="counter").length,5);
    assert.equal(stationPassages().length,2);
    const one=stationAssistanceTarget("tx",{preferred:"counter",staffedOnly:true});
    const two=stationAssistanceTarget("rx",{preferred:"counter-2",staffedOnly:true});
    assert(one && two && one.z!==two.z);
    const passage=stationPassages().find(passage=>passage.id===one.id);
    assert(passage);
    const {edge}=passage;
    stationDestinations.push({p:{side:"tx",x:edge.x+(stationGateLeaf.length+.25)*stationMeters,z:edge.z},
      state:"staffed-cross",counterId:one.id,
      windowStaff:stationStaff.get(staffIdForCounter(one.id,1))});
    for(let frame=0;frame<90 && !stationGateState(one.id).opening;frame++)advanceStationGate(.033);
    assert(stationGateState(one.id).opening>0);
    assert.equal(stationGateState(two.id).opening,0);
    assert(stationStaff.get(staffIdForCounter(one.id,1)).consolePress);
    assert(!stationStaffAvailable(stationStaff.get(staffIdForCounter(one.id,1))));
    assert(stationStaffAvailable(stationStaff.get(one.id)));
    assert(stationStaffAvailable(stationStaff.get(two.id)));
    stationDestinations.length=0;
    advanceStationGate(1);
    for(const hand of [-1,1]){
      const bounds=stationGateHousingZ(hand,0,stationGateHousingDimensions.depth)
        .map(localZ=>stationHingeZ(edge,hand)+localZ*stationMeters);
      assert(Math.min(...bounds)>=Math.min(edge.rowEdge,edge.counterEdge)-1e-9);
      assert(Math.max(...bounds)<=Math.max(edge.rowEdge,edge.counterEdge)+1e-9);
    }
    const [reference,wider]=[1.30,1.65].map(gap=>({...passage,edge:{...edge,gap:gap*stationMeters}}));
    const leaf=stationPassageMesh().leaf;
    const geometry=meshVertices.get(leaf.buffer);
    const tip=Math.max(...geometry.filter((_,index)=>index%6===2))/stationMeters;
    assert(Math.abs(tip-.440)<1e-6);
    assert(stationHasSwingGate(reference) && stationHasSwingGate(wider));
    const narrow={...passage,edge:{...edge,gap:(stationGateMinimumGap-.01)*stationMeters}};
    const minimum={...passage,edge:{...edge,gap:stationGateMinimumGap*stationMeters}};
    assert(!stationHasSwingGate(narrow));
    assert(stationHasSwingGate(minimum));
    assert.equal(stationGateLeafPose(minimum.edge,-1,{angle:0,yield:0})[2],
      stationGateLeafPose(minimum.edge,1,{angle:0,yield:0})[2]);
    assert(stationGateMinimumGap-2*stationGateHousingDimensions.depth>2*stationGateSwingRadius);
    assert(stationGateLeafHit(edge.x-.13*stationMeters,edge.z,edge.x+.13*stationMeters,edge.z,null,reference));
    assert(!stationGateLeafHit(edge.x-.13*stationMeters,edge.z,edge.x+.13*stationMeters,edge.z,null,wider));
    const buttons=[];
    pickStationConsoles(performance.now(),buttons,false);
    assert.deepEqual(buttons.filter(button=>button.id===one.id).map(button=>button.direction).sort(),[-1,0,1]);
    assert(!byId("station-gate-console"));
    operateStationGate(one.id,1);
    advanceStationGate(.1);
    assert(stationGateState(one.id).angle>0 && stationGateState(one.id).angle<.3);
    operateStationGate(one.id,-1);
    advanceStationGate(.03);
    assert(stationGateState(one.id).angle>0,"flaps reverse from their current angle");
    operateStationGate(one.id,0);
    advanceStationGate(1);
    const lengths=[];
    for(const direction of [-1,1]){
      const p={number:11,manual:true,height:1.65*stationMeters};
      const begin=edge.x-direction*.30*stationMeters;
      let x=begin,steps=0;
      for(;steps<90 && direction*(x-edge.x)<=0;steps++){
        stationGateTime=(stationGateTime??performance.now())+25;
        const [next]=resistStationGate(p,x,edge.z,x+direction*.04*stationMeters,edge.z,.025);
        if(!stationGateBlocks(x,edge.z,next,edge.z,p))x=next;
        advanceStationGate(.025);
      }
      assert(steps>4 && steps<90,"steady pressure moves the leaf far enough to cross without overlap");
      lengths.push(steps);
      Object.assign(stationGateState(one.id).flex,{"-1":0,1:0});
    }
    assert.equal(lengths[0],lengths[1],"equal flap resistance in both directions");
    const back={manual:true,height:1.65*stationMeters,z:edge.z};
    back.x=edge.x+.3*stationMeters;
    stationDestinations.push({p:back,state:"depart"});
    const walk=(direction,frames)=>{
      for(let frame=0;frame<frames;frame++){
        stationGateTime+=25;
        const [next]=resistStationGate(back,back.x,edge.z,back.x+direction*.021*stationMeters,edge.z,.025);
        if(!stationGateBlocks(back.x,edge.z,next,edge.z,back))back.x=next;
        advanceStationGate(.025);
      }
    };
    walk(-1,28);
    const partway=back.x;
    assert(partway<edge.x+.11*stationMeters,"The body can press into the flap on an ordinary walk");
    walk(1,42);
    assert(back.x>edge.x+.32*stationMeters,"Turning back releases the contact");
    stationDestinations.length=0;
    Object.assign(stationGateState(one.id).flex,{"-1":0,1:0});
    operateStationGate(one.id,-1);
    advanceStationGate(2);
    const open=stationGateState(one.id);
    const traveler={manual:true,height:1.65*stationMeters,
      staffedGatePush:{id:one.id,direction:-1,hold:.6,at:stationGateTime,hands:[-1,1]}};
    const from=edge.x+.14*stationMeters,to=edge.x-.14*stationMeters;
    assert.deepEqual(resistStationGate(traveler,from,edge.z,to,edge.z,.033),[to,edge.z]);
    assert.equal(traveler.staffedGatePush,null);
    assert(!stationGateBlocks(from,edge.z,to,edge.z,traveler));
    const exit=edge.x-.69*stationMeters,z=edge.z,now=performance.now();
    const partial={manual:true,height:1.65*stationMeters,station:{lane:activeLane()}};
    const move=(p,x,tx,at=now)=>{
      Object.assign(p,gateRelativePoint(activeLane(),tx,z));
      trackStaffedGateCrossing(p,x,z,tx,z,at);
    };
    partial.staffedGatePush={id:one.id,direction:-1};
    move(partial,from,to);
    assert(!partial.stationIncident,"Crossing just the hinge does not trigger a pursuit");
    move(partial,to,from);
    assert(!partial.stationIncident && !partial.staffedTraversal,"Stepping back cancels a partial entry");
    const authorized={...partial,staffedGatePush:null};
    open.automatic={p:authorized};
    move(authorized,from,to);
    move(authorized,to,exit);
    assert(!authorized.stationIncident,"Permission belongs to the traveler being served");
    const unauthorized={...partial,staffedGatePush:null};
    move(unauthorized,from,to);
    assert(!unauthorized.stationIncident);
    move(unauthorized,to,exit);
    const incident=unauthorized.stationIncident;
    assert(incident?.staffedGate===one.id && !incident.forcedFlap);
    const clerk=stationStaff.get(one.id);
    assert.equal(stationStaffResponse(clerk,unauthorized,incident,.6*stationMeters,now),"check");
    stationStaffCall(clerk,{p:unauthorized,incident,response:"check"},now,z);
    assert(incident.warning);
    assert.equal(stationStaffResponse(clerk,unauthorized,incident,.6*stationMeters,now+1300),"check",
      "Someone who stops after being called stays in ticket verification");
    unauthorized.jogging=true;
    Object.assign(unauthorized,gateRelativePoint(activeLane(),exit-1.1*stationMeters,z));
    assert.equal(stationStaffResponse(clerk,unauthorized,incident,.9*stationMeters,now+1100),"escort",
      "An adult fleeing after the call can be pursued");
    open.manual=false;
    open.automatic={p:traveler};
    Object.assign(traveler,{x:edge.x-(stationGateLeaf.length+.50)*stationMeters,z:edge.z});
    stationDestinations.push({state:"depart",p:traveler});
    advanceStationGate(.6);
    assert.equal(open.target,-1,"an occupant past the hinge still holds the gate open");
    stationDestinations.length=0;
    operateStationGate(one.id,0);
    advanceStationGate(2);
  `);
  click("station-layout-open");
  selectFixture("guard-2");
  set("station-snap",".25");
  run(`
    moveStationFixtureOnPlan(.37*stationMeters,stationCenter(stationCabinetDraft));
    assert(Math.abs(stationFixtureDraft["guard-2"].x-.25*stationMeters)<1e-9);
    moveStationFixtureOnPlan(.43*stationMeters,stationCenter(stationCabinetDraft));
    assert(Math.abs(stationFixtureDraft["guard-2"].x-.50*stationMeters)<1e-9);
  `);
  set("station-snap","0");
  run(`
    moveStationFixtureOnPlan(.437*stationMeters,stationFixtureDraft["guard-2"].z);
    assert.equal(stationFixtureDraft["guard-2"].x,.437*stationMeters);
    globalThis.beforeStationCabinetMove=deriveLayout(layoutProject);
  `);
  // Set movement preserves both standard and wide passages, including the two
  // passages that share the center cabinet. Only the separation between sets changes.
  set("station-snap","0");
  run(`
    resetLayoutDraft();
    const pair=standardPair("exit",0);
    const trio=[newCabinet("main","tx",pair[1].offset+cabinetWidth)];
    trio.push(newCabinet("center","tx",trio[0].offset+cabinetWidth+wideClearance));
    trio.push(newCabinet("secondary","rx",trio[1].offset+cabinetWidth+standardClearance));
    const original={cabinets:[...pair,...trio],settings:{}};
    assert(commitLayoutProject(original));
    stationCabinetDraft=deriveLayout(layoutProject).cabinets.map(cabinet=>({...cabinet}));
    globalThis.beforeStationCabinetMove=deriveLayout(layoutProject);
    const [first,last]=stationCabinetGroup(trio[1].id);
    assert.equal(first,2);
    assert.equal(last,4);
    selectStationCabinet(trio[1].id);
    moveStationCabinetOnPlan(trio[1].id,trio[1].offset+.29,.47);
    assert.equal(gateX(stationCabinetDraft[2]),.47);
    assert.equal(gateX(stationCabinetDraft[4]),.47);
    assert.equal(gateX(stationCabinetDraft[1]),0);
    assert(Math.abs(clearanceBetween(stationCabinetDraft[1],stationCabinetDraft[2])-.29)<1e-9);
    assert.equal(deriveLayout(stationProposedLayout()).lanes.map(lane=>lane.signature).join(";"),
      beforeStationCabinetMove.lanes.map(lane=>lane.signature).join(";"));
    undoStationPlacement();
    assert(Math.abs(clearanceBetween(stationCabinetDraft[1],stationCabinetDraft[2]))<1e-9);
    moveStationCabinetOnPlan(trio[1].id,trio[1].offset+.29,.47);
    assert.equal(deriveLayout(decodeLayout(encodeLayout(stationProposedLayout()))).lanes.length,3);
    resetLayoutDraft();
    addLayoutLane("dual");
    assert(layoutDirty);
  `);
  set("station-snap",".10");
  elements["station-move-row"].checked=true;
  run(`
    const first=stationCabinetDraft[0];
    moveStationCabinetOnPlan(first.id,first.offset+.36*stationMeters);
    assert(Math.abs(stationCabinetDraft[0].offset/stationMeters-
      Math.round(stationCabinetDraft[0].offset/stationMeters*10)/10)<1e-7);
    assert.equal(deriveLayout(stationProposedLayout()).lanes.map(lane=>lane.signature).join(";"),
      beforeStationCabinetMove.lanes.map(lane=>lane.signature).join(";"));
  `);
  click("station-layout-apply");
  run(`
    assert(physicalCabinets[0].offset!==beforeStationCabinetMove.cabinets[0].offset);
    assert(Math.abs(stationFixtures["guard-2"].x-.437*stationMeters)<1e-9);
    assert.deepEqual(decodeLayout(localStorage.getItem(layoutStorageKey)).cabinets,layoutProject.cabinets);
    assert(Math.abs(clearanceBetween(physicalCabinets[1],physicalCabinets[2])-.29)<1e-9);
    assert(layoutDirty && draftProject.cabinets.length===layoutProject.cabinets.length+2);
    assert(Math.abs(draftProject.cabinets.find(cabinet=>cabinet.id===physicalCabinets[0].id).offset-
      physicalCabinets[0].offset)<1e-9);
    const shifted=layoutLanes.find(lane=>gateX(lane)>.4);
    const original=beforeStationCabinetMove.lanes.find(lane=>lane.id===shifted.id);
    assert(Math.abs(shifted.pairs[0].tx.point[0]-original.pairs[0].tx.point[0]-.47)<1e-9);
    assert(Math.abs(throughForLane(shifted,shifted.pairs[0]).start[0]-
      throughForLane(original,original.pairs[0]).start[0])<1e-9);
    assert(Math.abs(detectionSensorRows(shifted).window.sensors[0].x-
      detectionSensorRows(original).window.sensors[0].x)<1e-9);
    assert(Math.abs(magneticPoint(shifted,"tx","inlet")[0]-magneticPoint(original,"tx","inlet")[0]-.47)<1e-9);
    const point=shifted.faceData.tx.cabinet;
    assert(!stationClearSegment(gateX(point),point.offset,gateX(point),point.offset,stationNavigationObstacles({height:1})));
  `);
  click("station-layout-open");
  run(`
    for(const id of Object.keys(stationFixtureDraft)){
      if(stationFixtureKind(id)==="counter")delete stationFixtureDraft[id];
    }
  `);
  click("station-kind-fence");
  click("station-place");
  run("moveStationFixtureOnPlan(0,stationCabinetDraft[0].offset-2.3)");
  click("station-kind-fenceDoor");
  click("station-place");
  set("station-snap","0");
  run(`
    const end=stationCabinetDraft[0].offset;
    moveStationFixtureOnPlan(-.28,end-1.5);
    const door=stationFixtureDraft.fenceDoor,half=door.length*stationMeters/2;
    const [x,,z]=stationFixturePoint(door,[0,0,-half]);
    resizeStationFenceOnPlan({id:"fenceDoor",fixture:door,end:1,anchor:{x,z}},x,z+1.8*stationMeters);
    assert(Math.abs(stationFixtureDraft.fenceDoor.length-1.8)<1e-9);
    assert(Math.abs(stationFenceEnds(stationFixtureDraft.fenceDoor)[0].z-z)<1e-9);
    resizeStationFenceOnPlan({id:"fenceDoor",fixture:door,end:1,anchor:{x,z}},x,z+6*stationMeters);
    assert(Math.abs(stationFixtureDraft.fenceDoor.length-1.8)<1e-9,"A fence cannot be stretched into a cabinet");
    assert(byId("station-plan").innerHTML.includes("<polyline"));
  `);
  click("station-fence-parallel");
  assert.equal(run("stationFixtureIds('fenceDoor').length"),2);
  click("station-layout-apply");
  run(`
    const door=stationFixtures.fenceDoor;
    const upper=stationFixtures["fenceDoor-2"],bounds=stationBoundaryAt(door.z);
    assert.equal(bounds.inside,Math.min(door.x,upper.x));
    assert.equal(bounds.outside,Math.max(door.x,upper.x));
    assert.equal(stationZoneAt(bounds.inside-.02,door.z),"rx");
    assert.equal(stationZoneAt((door.x+upper.x)/2,door.z),"between");
    assert.equal(stationZoneAt(bounds.outside+.02,door.z),"tx");
    assert(stationFenceDoorBlocks(door.x-.2,door.z,door.x+.2,door.z));
    const began=stationGateTime??performance.now();
    const [hx,,hz]=stationFenceHandle("fenceDoor",door);
    const [c,s]=stationFenceDoorPose("fenceDoor",door);
    const staff=createStationClerk("fence-check","attendant",{
      x:hx+(-c*.34-s*.30)*stationMeters,z:hz-(-s*.34+c*.30)*stationMeters,facing:0});
    assert.equal(stationFenceDoorState("fenceDoor").angle,0);
    assert.equal(setStationFenceDoor("fenceDoor",true,null),false);
    assert(setStationFenceDoor("fenceDoor",true,staff));
    assert.equal(stationFenceDoorState("fenceDoor").angle,0,"The leaf waits for the hand to reach the handle");
    let reached=false;
    for(let i=1;i<=720 && stationFenceDoorState("fenceDoor").motion;i++){
      stepStationGateClock(began+i*25);
      reached ||= !!staff.stationGesture?.weight;
    }
    assert(reached,"The person reaches the handle during operation");
    const limit=stationFenceSwingLimit("fenceDoor",door,1);
    assert.equal(stationFenceDoorState("fenceDoor").angle,limit,"The leaf reaches its available swing");
    releaseStationFenceMotion(stationFenceDoorState("fenceDoor"));
    const gap=(upper.x-door.x)*.40;
    assert(!stationFenceDoorBlocks(door.x-Math.abs(gap),door.z,door.x+Math.abs(gap),door.z));
    assert(stationFenceDoorState("fenceDoor").authorized);
    assert(JSON.parse(localStorage.getItem(stationStorageKey)).fenceDoor);
  `);
  run(`
    for(const id of Object.keys(stationFixtures)){
      if(["guard","attendant","counter"].includes(stationFixtureKind(id)))delete stationFixtures[id];
    }
    const door=stationFixtures.fenceDoor;
    stationFixtures.attendant={x:door.x-.8*stationMeters,z:door.z+.7*stationMeters,side:"rx",yaw:0,
      gaze:"fixed",strictness:"very-strict"};
    updateStationEquipment(false);
    assert(ensureStationRuntime());
    const lane=layoutLanes.find(lane=>lane.valid && lane.mode!=="stop");
    chooseLane(layoutLanes.indexOf(lane));
    placeStationPlayer();
    const p=stationPlayer,laneOfPlayer=p.station.lane;
    const offset=.51*stationMeters;
    const from=door.x+offset,to=door.x-offset;
    Object.assign(stationFenceDoorState("fenceDoor"),{target:0,angle:0,authorized:false});
    const [hx,,hz]=stationFenceHandle("fenceDoor",door);
    const [c,s]=stationFenceDoorPose("fenceDoor",door);
    Object.assign(p,gateRelativePoint(laneOfPlayer,hx+(c*.34-s*.30)*stationMeters,hz-(s*.34+c*.30)*stationMeters));
    p.facing=Math.PI/2;
    const keys=(key)=>window.listeners.keydown({key,target:canvas,repeat:false,preventDefault(){}});
    const stopAt={x:p.x,z:p.z};
    followView.azimuth=Math.PI/2;
    assert(toggleStationFenceDoor("fenceDoor",p));
    assert(p.fenceMotion);
    keys("ArrowDown");
    assert(!p.fenceMotion,"A fresh movement input lets go of the handle");
    for(let i=1;i<=12;i++)stepStationPlayer(performance.now()+i*25);
    assert(p.x>stopAt.x+.025,"Moving away from the door works immediately after the action");
    heldKeys.clear();
    Object.assign(p,stopAt);
    assert(toggleStationFenceDoor("fenceDoor",p));
    keys("Escape");
    assert(!p.fenceMotion);
    assert(toggleStationFenceDoor("fenceDoor",p));
    assert(toggleStationFenceDoor("fenceDoor",p),"Pressing the same scene button again releases the handle");
    assert(!p.fenceMotion);
    const [sweepC,sweepS,sweepX,sweepZ]=stationFenceDoorPose("fenceDoor",door,.04);
    const length=door.length*stationMeters;
    const blocker=makeStationActor("tx",{figure:"man",magnetic:false});
    Object.assign(blocker,{x:sweepX+sweepS*length*.56,z:sweepZ+sweepC*length*.56});
    const obstruction={p:blocker};
    stationDestinations.push(obstruction);
    assert(toggleStationFenceDoor("fenceDoor",p));
    const started=stationGateTime??performance.now();
    for(let i=1;i<=62;i++)stepStationGateClock(started+i*25);
    assert(!p.fenceMotion,"A blocked door releases the operator instead of disabling movement for the full NPC timeout");
    assert.equal(stationFenceDoorState("fenceDoor").angle,0);
    stationDestinations.splice(stationDestinations.indexOf(obstruction),1);
    p.stationIncident=null;
    Object.assign(p,stopAt);
    assert(toggleStationFenceDoor("fenceDoor",p));
    const began=stationGateTime??performance.now();
    for(let i=1;i<=75 && !p.stationIncident;i++)stepStationGateClock(began+i*25);
    assert.equal(p.stationIncident.kind,"fence-opening");
    assert.equal(byId("station-speech")["data-addressed"],"true");
    assert.equal(stationFenceDoorState("fenceDoor").authorized,false);
    const requested=stationFenceDoorState("fenceDoor").target;
    const movedAt=stationGateTime;
    for(let i=1;i<=200 && p.fenceMotion;i++)stepStationGateClock(movedAt+i*25);
    assert(!p.fenceMotion,"A successful manual operation returns control");
    const opening=stationFenceDoorState("fenceDoor").angle;
    assert.equal(opening,requested,"The manual operator fully opens an unobstructed door");
    assert(toggleStationFenceDoor("fenceDoor",p));
    const closingAt=stationGateTime;
    const [mc,ms,mx,mz]=stationFenceDoorPose("fenceDoor",door,opening/2);
    Object.assign(blocker,{x:mx+ms*length*.66,z:mz+mc*length*.66});
    stationDestinations.push(obstruction);
    for(let i=1;i<=140;i++)stepStationGateClock(closingAt+i*25);
    const partial=stationFenceDoorState("fenceDoor").angle;
    assert(p.fenceMotion && partial>0 && partial<opening,"The operator waits mid-swing while the path is occupied");
    stationDestinations.splice(stationDestinations.indexOf(obstruction),1);
    for(let i=141;i<=370 && p.fenceMotion;i++)stepStationGateClock(closingAt+i*25);
    assert.equal(stationFenceDoorState("fenceDoor").angle,0,"The same operator brings the door fully shut");
    assert(!p.fenceMotion);
    Object.assign(stationFenceDoorState("fenceDoor"),{target:Math.PI*.48,angle:Math.PI*.48});
    p.x=to-gateX(laneOfPlayer);
    p.z=door.z-laneOfPlayer.offset;
    trackStationFenceMovement(p,from,door.z,to,door.z,performance.now());
    assert.equal(p.stationIncident.kind,"fence-crossing");
    const staff=stationStaff.get("attendant");
    dispatchStationStaff(null,performance.now(),p);
    assert.equal(staff.job?.response,"escort");
  `);
  for(let i=0;i<270 && !run("stationRespawn");i++)tick();
  assert(run("stationRespawn?.staff?.job?.incident.kind==='fence-crossing'"),"the staff stops an unauthorized crossing after reaching the traveler");
  click("station-finish");
  set("station-crossing-policy","door");
  run(`
    const lane=selectedLane();
    const post=gateLocalPoint(lane,-.75,.18);
    Object.assign(stationFixtures.attendant,post,{side:"rx",patrol:false});
    updateStationEquipment(false);
    const staff=stationStaff.get("attendant");
    Object.assign(staff,post);
    assert(ensureStationRuntime());
    placeStationPlayer();
    Object.assign(stationPlayer,{x:.16,z:0});
    const now=performance.now();
    noteStationIncident(stationPlayer,"tampering",lane,"tx",now);
    globalThis.gateMisbehavior={staff,now,side:stationZoneAt(staff.x,staff.z)};
  `);
  time(5200);
  assert(run(`simulationLog.some(event=>event.ms>=gateMisbehavior.now && event.message==="改札の操作をやめるよう注意")`));
  assert(run(`!simulationLog.some(event=>event.ms>=gateMisbehavior.now && event.details?.method==="door") &&
    !gateMisbehavior.staff.crossing && stationZoneAt(gateMisbehavior.staff.x,gateMisbehavior.staff.z)===gateMisbehavior.side`),
    "Gate tampering is dealt with locally across the flap even when station policy allows fence doors");
  click("station-finish");
  set("station-scenario","staff-policy-cross");
  run(`
    const door=stationFixtures.fenceDoor;
    const other=stationFixtures["fenceDoor-2"];
    stationFixtures.attendant={...stationFixtures.attendant,x:Math.min(door.x,other.x)-.48,z:door.z};
    updateStationEquipment(false);
    for(const [id] of stationDoorEntries())Object.assign(stationFenceDoorState(id),{target:0,angle:0,authorized:false});
    globalThis.crossingTestAt=performance.now();
  `);
  click("station-add-scenario");
  for(let i=0;i<700 && !run(`simulationLog.filter(event=>event.ms>=crossingTestAt && event.details?.method==="door").length>=2`);i++)tick();
  assert(run(`simulationLog.filter(event=>event.ms>=crossingTestAt && event.details?.method==="door").length>=2`),
    "The station staff uses both doors to cross a double fence");
  click("station-finish");
  for(const policy of ["push","reset"]){
    set("station-crossing-policy",policy);
    run(`
      const lane=selectedLane();
      stationFixtures.attendant={...stationFixtures.attendant,x:gateX(lane)-.88,z:lane.offset,side:"rx"};
      updateStationEquipment(false);
      globalThis.crossingTestAt=performance.now();
    `);
    click("station-add-scenario");
    const crossed=`simulationLog.some(event=>event.ms>=crossingTestAt && event.details?.method==="${policy}")`;
    for(let i=0;i<700 && !run(crossed);i++)tick();
    assert(run(crossed),"The station staff crosses via the selected "+policy+" policy");
    assert.equal(run(`simulationLog.some(event=>event.ms>=crossingTestAt && event.category==="駅員" &&
      event.message==="リセット開始")`),policy==="reset");
    click("station-finish");
  }
  set("station-crossing-policy","auto");
  click("station-start");
  run(`
    stationAccepting=false;
    const station=stationTraffic.get(selectedLane().id);
    const p=enqueueStationActor(station,makeStationActor("tx",{magnetic:false,bad:false}));
    station.queues.tx.shift();
    station.actors.push(p);
    placeStationPlayer();
    Object.assign(stationPlayer,{x:.49,z:0});
    Object.assign(p,{x:.18,z:.03,phase:"approach"});
    const now=performance.now();
    p.stationRecovery={direction:1,at:now-6000};
    p.laneProgress={x:p.x,at:now-6000,recovery:p.stationRecovery};
    withStationLane(station,()=>checkStationLaneProgress(station,p,now),p);
    assert.equal(p.stationRecovery.direction,-1,"A blocked retreat must reconsider both ends");
    globalThis.blockedRetreatProbe={p,station};
  `);
  for(let i=0;i<530 && run("blockedRetreatProbe.station.actors.includes(blockedRetreatProbe.p)");i++)tick();
  assert(!run("blockedRetreatProbe.station.actors.includes(blockedRetreatProbe.p)"),"The blocked traveler clears the passage");
  click("station-finish");
  run(`
    const station={actors:[]},parent=makeStationActor("tx",{figure:"woman",bad:false});
    const child=makeStationChild(parent,true);
    assert(child.freeChild && child.familyParent===parent);
    assert(!stationGuardianCanCross(station,child));
    parent.queuedIn=station;
    station.actors.push(parent);
    assert(!stationGuardianCanCross(station,child));
    parent.readResult="accepted";
    assert(stationGuardianCanCross(station,child));
  `);
  run(`
    const original=cloneLayout(layoutProject);
    const left=standardPair("dual",-1.7),right=standardPair("dual",.8);
    for(const item of right)item.yaw=45;
    for(const id of Object.keys(stationFixtures))delete stationFixtures[id];
    updateStationEquipment(false);
    assert(commitLayoutProject({cabinets:[...left,...right],settings:{}}));
    const rotated=layoutLanes.find(lane=>lane.setFrame?.yaw===45);
    const fixed=layoutLanes.find(lane=>!lane.setFrame);
    assert(rotated?.valid && fixed?.valid && rotated.pairs.length===fixed.pairs.length);
    assert(Math.abs(rotated.width-fixed.width)<geometryTolerance);
    const world=gateLocalPoint(rotated,.36,.07),local=gateRelativePoint(rotated,world.x,world.z);
    assert(Math.hypot(local.x-.36,local.z-.07)<1e-8);
    assert(!stationCabinetOverlap(physicalCabinets));
    chooseLane(layoutLanes.indexOf(rotated));
    assert(ensureStationRuntime());
    const runtime=stationTraffic.get(rotated.id),staff={stationRole:"attendant",home:{strictness:"normal"}};
    const traveler=makeStationActor("tx",{magnetic:false,bad:false,baggage:"",product:shinkansenOperator?"frex":null});
    enqueueStationActor(runtime,traveler);
    const other=makeStationActor("tx",{figure:"man",magnetic:false});
    const before=performance.now();
    for(let index=0;index<4;index++)noteStationIncident(other,"rainbow",rotated,"tx",before+index*5000,{reason:"height-check"});
    assert.equal(other.stationIncident.kind,"rainbow","Alarm count never establishes obstruction");
    other.station=runtime;
    other.x=.38;
    const follower={...traveler,x:.67,z:other.z,phase:"approach"};
    runtime.actors.push(follower);
    noteStationIncident(other,"rainbow",rotated,"tx",before+17000,{reason:"height-check"});
    assert.equal(other.stationIncident.kind,"obstruction");
    other.stationClearRequest={lane:rotated,x:other.x};
    other.walletContact={to:1,target:{laneOffset:rotated.offset}};
    noteStationIncident(other,"rainbow",rotated,"tx",before+17200,{reason:"height-check"});
    assert.equal(other.stationIncident.kind,"tampering");
    runtime.actors.pop();
    assert.equal(stationStaffResponse(staff,other,other.stationIncident,.45), "check");
    globalThis.rotatedTest={traveler,original};
  `);
  for(let i=0;i<400 && !run("rotatedTest.traveler.passed");i++)tick();
  assert(run("rotatedTest.traveler.passed"),"A traveler can pay and pass through the rotated set");
  click("station-finish");
  run("commitLayoutProject(rotatedTest.original)");
  click("station-layout-open");
  click("station-kind-settlement");
  click("station-place");
  click("station-layout-apply");
  assert(run("nearestSettlement(null) && stationFixtures.settlement.side==='rx'"));
  set("station-scenario","settle");
  const settledAt=run("performance.now()");
  click("station-add-scenario");
  for(let i=0;i<1000 && totals().rx===0;i++)tick();
  assert.equal(totals().rx,1,"A traveler retrieves a rejected short fare ticket, pays and exits with the settlement ticket.");
  assert(run(`simulationLog.some(event=>event.ms>=${settledAt} && event.message==="不足額を受領し精算券を発行" &&
    event.details.amount===300)`));
  click("station-finish");
  run(`
    assert(ensureStationRuntime());
    const station=[...stationTraffic.values()].find(({lane})=>stationLaneAllows(lane,"rx") && hasLaneMagneticReader(lane,"rx"));
    const fixture=stationFixtures.settlement,now=performance.now();
    const actors=["stroller","suitcase"].map((baggage,index)=>{
      const p=makeStationActor("rx",{magnetic:true,bad:false,shortfall:300,baggage});
      Object.assign(p,settlementPoint(fixture,p,.55,index===0?.24:-.53),{readResult:"error",queueOffset:0});
      return p;
    });
    const [large]=actors,oldGoal=settlementPoint(fixture),goal=settlementPoint(fixture,large);
    const obstacles=stationNavigationObstacles(large);
    assert(!stationClearSegment(oldGoal.x,oldGoal.z,oldGoal.x,oldGoal.z,obstacles));
    assert(stationClearSegment(goal.x,goal.z,goal.x,goal.z,obstacles));
    for(const p of actors)stationDestinations.push({p,state:"settlement",returnLane:station.lane.id,settleBy:now+30000});
    globalThis.settlementCrowd={actors,now};
  `);
  for(let i=0;i<650 && !run(`simulationLog.filter(event=>event.ms>=settlementCrowd.now &&
     event.message==="不足額を受領し精算券を発行").length>=2`);i++)tick();
  assert(run(`simulationLog.filter(event=>event.ms>=settlementCrowd.now &&
    event.message==="不足額を受領し精算券を発行").length>=2`),"Both travelers reach the terminal and pay");
  for(let i=0;i<650 && !run("settlementCrowd.actors.every(p=>p.passed)");i++)tick();
  assert(run("settlementCrowd.actors.every(p=>p.passed)"),"Both travelers clear the terminal and reach the exit gates "+run(`JSON.stringify({
    actors:settlementCrowd.actors.map(p=>({number:p.number,phase:p.phase,x:p.x,z:p.z,clothing:p.clothing,passed:p.passed,read:p.readResult,lane:p.queuedIn?.lane.id})),
    log:simulationLog.filter(event=>event.ms>=settlementCrowd.now).slice(-16).map(({message,details})=>({message,details}))})`));
  click("station-finish");
  run(`
    const index=layoutLanes.findIndex(lane=>stationLaneDirection(lane,"rx"));
    chooseLane(index);
    byId("passenger-entry").value="rx";
    byId("card-id").value="A";
    Object.assign(cards.A,{balanceMode:"normal",inside:true,balance:0,
      shinkansenEntryProduct:shinkansenOperator==="east"?"go":shinkansenOperator==="central"?"commuter":null});
    startPassenger();
    const point=settlementPoint(stationFixtures.settlement);
    Object.assign(passenger,gateRelativePoint(activeLane(),point.x,point.z));
    openSettlement(canvas,"settlement");
    assert(settlementAtCounter());
    const due=settlementIcAmount(cards.A,"adult");
    assert(due>0);
    byId("settlement-cash").value=String(due-1);
    paySettlement();
    assert.equal(cards.A.balance,0);
    byId("settlement-cash").value=String(due+10);
    paySettlement();
    assert.equal(cards.A.balance,due);
    assert(cards.A.inside && cards.A.history.at(-1).direction==="精算チャージ");
    assert.match(byId("settlement-status").textContent,/おつり 10円/);
    byId("settlement-dialog").close();
    const reader=readCandidate(passenger,"rx");
    assert(reader);
    Object.assign(passenger,{x:reader.position[0],z:reader.position[2]});
    startPassengerTap();
    assert(fare.read);
    handleFareClock(fare.read.readyAt);
    assert.equal(fare.credits.length,1);
    assert(!cards.A.inside,"The new charge is used by a new valid exit tap.");
  `);
  if(!run("stationUseShinkansen"))run(`
    byId("station-gate-type").value="transfer";
    updateStationGateType();
    updateStationProfile();
    const lane=layoutLanes.find(item=>item.mode==="both" && item.valid &&
      laneSides.every(side=>hasLaneReader(item,side) && hasLaneMagneticReader(item,side)));
    assert(lane);
    endPassengerTap();
    assert(chooseLane(layoutLanes.indexOf(lane)));
    for(const side of laneSides){
      discardResetCredits(fare);
      const card=cards.A;
      const p=makeStationActor(side,{magnetic:true,bad:false});
      Object.assign(card,{inside:true,transferSide:side,balanceMode:"normal",balance:500});
      const journey=evaluateConventionalTransfer(card,side,"adult","sf");
      const now=performance.now();
      assert(beginCardRead(fare,side,"adult",now,journey.response,"A",journey.debit));
      fare.read.journey=journey;
      handleFareClock(fare.read.readyAt);
      assert.equal(fare.credits.length,1);
      assert.equal(card.transferSide,oppositeSide(side));
      assert.equal(card.balance,500-testFares.adult);
      discardResetCredits(fare);
      const paper={side,media:p.magneticTicket,transfer:true,owner:p.magneticOwner};
      magneticReadResult(lane,paper,now);
      assert.equal(fare.credits.length,1,paper.errorKind??"連絡乗車券で正券を発行");
      assert.equal(paper.media.entry.transferSide,oppositeSide(side));
      assert(["returning","waiting-outlet"].includes(paper.phase));
    }
  `);
  run(`
    const cabinets=standardPair("dual",0);
    cabinets[1].offset=cabinetWidth+wideClearance;
    const project={cabinets,settings:{}};
    const [wide]=deriveLayout(project).lanes;
    assert(wide.valid && laneSides.every(side=>faceUsesWideHousing(wide,wide.faceData[side])));
    assert.deepEqual(Array.from(wide.pairs.filter(pair=>pair.id.startsWith("W")),pair=>pair.id).sort(),["WL","WR"]);
    for(const pair of wide.pairs){
      assert.equal(pair.tx.point[0],pair.rx.point[0]);
      assert.equal(pair.tx.point[1],pair.rx.point[1]);
    }
    const role=model.extras.station_shinkansen?"center":"main";
    if(model.extras.entrance_fill){
      const before=wide.pairs.map(({id,tx,rx})=>[id,tx.point,rx.point]);
      for(const machine of ["entry","exit","dual"]){
        project.settings[wide.id]={machine,mode:defaultLaneMode(machine),entranceFilled:true};
        const [lane]=deriveLayout(decodeLayout(encodeLayout(project),false)).lanes;
        assert.equal(hasPhysicalFlap(lane,"tx-end"),machine!=="entry");
        assert.equal(hasPhysicalFlap(lane,"rx-end"),machine!=="exit");
        assert.deepEqual(lane.pairs.map(({id,tx,rx})=>[id,tx.point,rx.point]),before);
        if(machine!=="dual")assert.equal(encodeLayout(project).includes('"entranceFilled": true'),true);
      }
      const front=newCabinet("main","tx",0);
      const center=newCabinet("center","tx",cabinetWidth+standardClearance);
      const partner=newCabinet("secondary","rx",center.offset+cabinetWidth+wideClearance);
      const [rearLane,frontLane]=deriveLayout({cabinets:[front,center,partner],settings:{}}).lanes;
      assert(rearLane.valid && frontLane.valid && rearLane.faceData.rx.rear);
      assert(!faceUsesWideHousing(rearLane,rearLane.faceData.rx));
      assert(faceUsesWideHousing(frontLane,frontLane.faceData.tx));
      for(const end of ["inlet","outlet"]){
        assert.equal(model.extras.nameplates[role][end].length,2);
        assert.equal(model.extras.nameplates[role][end].filter(plate=>plate.front).length,1);
      }
    }
    for(const side of laneSides){
      for(const posture of ["lean-diagonal","arch-back"]){
        const direction=side==="tx"?1:-1;
        const stunt=makeStationActor(side,{figure:"man",magnetic:false,bad:false,passagePosture:posture});
        assert(stunt.withoutFare && stunt.forcedPass && !stunt.freeChild && !stunt.running);
        const traveler={phase:"approach",side,number:-1,passagePosture:posture,x:direction*.90};
        const advanceTo=(x,phase)=>{traveler.x=direction*x;traveler.phase=phase;
          updateStationPassagePosture({lane:wide},traveler,direction,.25);};
        advanceTo(1.30,"approach");
        assert.equal(traveler.posture,"upright");
        advanceTo(.90,"approach");
        assert.equal(traveler.posture,posture);
        assert(traveler.postureBlend>.3);
        if(posture==="lean-diagonal")assert(-direction*stationStuntLateral(wide,direction)>wide.width*.30);
        advanceTo(.47,"cross");
        assert.equal(traveler.postureBlend,1);
        advanceTo(-.43,"cross");
        assert.equal(traveler.postureBlend,1);
        advanceTo(-.82,"cross");
        assert.equal(traveler.posture,"upright");
      }
    }
  `);
  run(`
    resetLayoutDraft();
    const ids=draftProject.cabinets.map(cabinet=>cabinet.id);
    byId("layout-add-entry").listeners.click();
    assert(layoutPalette?.machine==="entry" && !layoutDirty);
    layoutInsertion(2,"筐体間").listeners.click();
    const pair=draftProject.cabinets.slice(2,4);
    assert(pair.every(cabinet=>!ids.includes(cabinet.id)));
    assert.deepEqual(draftProject.cabinets.filter(cabinet=>ids.includes(cabinet.id)).map(cabinet=>cabinet.id),ids);
    assert.equal(layoutSelectedCabinets.size,2);
    const lane=deriveLayout(draftProject).lanes.find(lane=>lane.faceData.tx.cabinet.id===pair[0].id);
    assert(lane.valid && lane.mode==="entry");
    insertCabinet(draftProject.cabinets.length,{id:pair[0].id,ids:[...layoutSelectedCabinets]});
    assert.deepEqual(draftProject.cabinets.slice(-2).map(cabinet=>cabinet.id),pair.map(cabinet=>cabinet.id));
    assert(Math.abs(clearanceBetween(...draftProject.cabinets.slice(-2))-standardClearance)<1e-9);
    assert.equal(draftProject.settings[lane.id].mode,"entry");
    stepLayoutHistory(layoutUndo,layoutRedo);
    assert.deepEqual(draftProject.cabinets.slice(2,4).map(cabinet=>cabinet.id),pair.map(cabinet=>cabinet.id));
    assert.equal(layoutSelectedCabinets.size,2);
    stepLayoutHistory(layoutRedo,layoutUndo);
    assert.deepEqual(draftProject.cabinets.slice(-2).map(cabinet=>cabinet.id),pair.map(cabinet=>cabinet.id));
    resetLayoutDraft();
    selectLayoutLane(layoutLanes[0].id);
  `);
  run(`
    stopPassenger();
    if(stationTraffic.size)finishStation();
    const first=layoutLanes.findIndex(lane=>lane.valid && lane.mode!=="stop");
    assert(chooseLane(first));
    placeStationPlayer();
    assert(stationPlayer);
    globalThis.selectionCheck={person:stationPlayer,station:stationPlayer.station,
      point:stationPassengerScenePoint(stationPlayer),eye:liveCamera(performance.now(),1.4).eye,
      next:layoutLanes.findIndex(lane=>lane.valid && lane!==stationPlayer.station.lane)};
  `);
  set("layout-active",run("selectionCheck.next"));
  elements["layout-active"].listeners.change();
  run(`
    const check=selectionCheck;
    assert.equal(activeLaneIndex,check.next);
    assert.equal(stationPlayer,check.person);
    assert.equal(stationPlayer.station,check.station);
    assert.deepEqual(stationPassengerScenePoint(stationPlayer),check.point);
    assert.deepEqual(liveCamera(performance.now(),1.4).eye,check.eye);
    assert.equal(localStorage.getItem(layoutSelectedLaneKey),selectedLane().id);
    assert.equal(withStationPlayer(()=>activeLane()),check.station.lane);
    assert.equal(activeLane(),layoutLanes[check.next]);
    finishStation();
  `);
  run(`
    for(const id of Object.keys(stationFixtures))delete stationFixtures[id];
    assert(commitLayoutProject(initialLayout()));
    resetLayoutDraft();
    for(let i=0;i<7;i++)addLayoutLane("dual");
    assert(commitLayoutDraft());
    assert(ensureStationRuntime());
    stationOperating=true;
    stationAccepting=false;
    const lanes=[...stationTraffic.values()];
    for(let i=0;i<120;i++){
      const p=makeStationActor("tx",{figure:"man",bad:false,phone:false});
      const lane=lanes[i%lanes.length].lane;
      p.x=-.84-Math.floor(i/lanes.length)*.125;
      p.z=lane.offset;
      stationDestinations.push({p,state:"depart",x:stationApronX(-1,stationDepth-.08),z:p.exitZ});
    }
  `);
  waitForStationToDrain(20000);
  run(`
    assert.equal(stationDestinations.length,0,"Parallel streams clear the concourse even when their original goals overlap");
    finishStation();
    const center=stationCenter(), fixtures={
      entrance:{x:2.15,z:center-.9,side:"tx",yaw:180},
      stairs:{x:2.15,z:center+.95,side:"tx",yaw:180,level:"below"},
      escalator:{x:-2.15,z:center-.9,side:"rx",yaw:0,level:"below",travel:"down"},
      elevator:{x:-2.15,z:center+.95,side:"rx",yaw:0,level:"above"},
    };
    Object.assign(stationFixtures,decodeStationFixtures(fixtures,true));
    updateStationEquipment();
    assert(ensureStationRuntime());
    stationOperating=true;
    stationAccepting=false;
    const wheelchair=makeStationActor("rx",{wheelchair:true,figure:"woman"});
    assert.deepEqual(stationPortalPoints(wheelchair,"tx",false).map(point=>point.id),["entrance"]);
    assert.deepEqual(stationPortalPoints(wheelchair,"rx",false).map(point=>point.id),["elevator"]);
    globalThis.portalDepartures=[];
    for(const [kind,item] of Object.entries(fixtures)){
      const options={figure:"man",phone:false,magnetic:false,bad:false};
      const arriving=makeStationActor(item.side,options);
      arriving.originZ=item.z;
      if(kind!=="escalator")stationBacklog[item.side].push(arriving);
      const p=makeStationActor(oppositeSide(item.side),options);
      Object.assign(p,{x:item.x*.56,z:item.z,passed:true});
      stationDestinations.push({p,state:"depart",x:stationApronX(Math.sign(item.x),stationDepth-.08),z:item.z});
      portalDepartures.push({kind,arriving,p});
    }
    refreshStationPeople();
    routeStationArrivals(performance.now(),0);
    stationPeopleGrid=null;
    for(const {kind,arriving} of portalDepartures){
      const entry=stationDestinations.find(item=>item.p===arriving);
      if(kind==="escalator"){
        assert(!stationPortalPoints(arriving,"rx",true).some(point=>point.id===kind),"A down escalator to a lower floor accepts departures only");
      }else{
        assert.equal(entry?.portalTrip?.portal.id,kind,"Travelers start at the corresponding portal");
        assert(Math.hypot(entry.portalTrip.portal.x-arriving.x,entry.portalTrip.portal.z-arriving.z)>.30*stationMeters,
          "Passengers enter at the remote end and approach the concourse");
        if(kind==="stairs")assert(arriving.sceneLift<0);
        if(kind==="elevator"){
          assert(arriving.sceneLift>0);
          assert(entry.portalTrip.lift.endsAt-entry.portalTrip.at>7000);
        }
      }
    }
    for(const kind of Object.keys(fixtures))assert(stationPortalMesh(kind).some(part=>part.count>0));
  `);
  time(20000);
  run(`
    for(const {kind,p} of portalDepartures){
      assert.equal(p.hallExit.id,kind);
      assert(!stationDestinations.some(item=>item.p===p),"Travelers leave from their assigned portal");
    }
    const p=portalDepartures.find(item=>item.kind==="escalator").arriving;
    const escalator=stationPortalPoints(p,"rx",false).find(point=>point.kind==="escalator");
    const watcher=makeStationActor("rx",{figure:"man",phone:false});
    const contact={id:"test-counter",z:stationCenter()};
    Object.assign(watcher,{x:-1.02,z:contact.z,facing:Math.PI/2});
    const waiting={p:watcher,counterId:contact.id,state:"walk"},sampleAt=performance.now();
    const walker=makeStationActor("rx",{figure:"man",phone:false});
    stationDestinations.push({p:walker,state:"depart"});
    Object.assign(walker,{x:-1.14,z:contact.z-.85*stationMeters,hallMotion:{x:0,z:0,at:sampleAt}});
    refreshStationPeople();
    const quiet=stationCounterQueuePoint(waiting,contact,.83,null,sampleAt);
    assert(quiet && Math.abs(quiet.z-contact.z)<.08*stationMeters);
    Object.assign(walker,{x:quiet.x,hallMotion:{x:0,z:stationMeters,at:sampleAt+900}});
    refreshStationPeople();
    const busy=stationCounterQueuePoint(waiting,contact,.83,null,sampleAt+900);
    const observed=observeCounterQueueTraffic(waiting,sampleAt+900);
    assert(busy && counterQueueTrafficCost(busy,observed,sampleAt+900)<counterQueueTrafficCost(quiet,observed,sampleAt+900),
      "The same queue yields to actual movement across the waiting position");
    assert(Math.hypot(busy.x-quiet.x,busy.z-quiet.z)>.16*stationMeters);
    stationDestinations.pop();
    stationPeopleGrid=null;
    const officer=makeStationActor("rx",{figure:"man"});
    Object.assign(officer,{x:escalator.x,z:escalator.z,stationRole:"attendant",home:{z:escalator.z}});
    const target=makeStationActor("rx",{figure:"man"});
    const started=performance.now();
    const item=startStationPortalTrip({p:target},escalator,false,started-1100);
    const job={item,p:target,response:"escort",phase:"approach",deadline:started+18000};
    assert(stepStaffPortalPursuit(officer,job,started,0));
    assert.equal(officer.portalJourney.portalTrip.portal.id,escalator.id);
    stepStaffPortalPursuit(officer,job,started+1400,.04);
    assert(officer.sceneLift<0,"The officer actually moves onto the descending escalator");
    const leader=officer.portalJourney.portalTrip.escalator.leader;
    if(leader?.portalTrip)placeStationPortalTraveler(leader,started+12000,.04);
    stepStaffPortalPursuit(officer,null,started+16000,.04);
    assert(officer.portalJourney.edgeReturnAt,"A one-way descent is not ridden backwards");
    stepStaffPortalPursuit(officer,null,officer.portalJourney.edgeReturnAt+100,.04);
    assert.equal(officer.portalJourney,null);
    assert(officer.x<-stationFloorDepth()+.20);

    const lane=layoutLanes[0], admission=makeStationActor("tx",{figure:"man",magnetic:true});
    admission.admissionPickup={lane,at:started-500};
    noteStationIncident(admission,"rainbow",lane,"tx",started-1000,{reason:"height-check"});
    noteStationIncident(admission,"rainbow",lane,"tx",started,{reason:"admission-retreat",credit:{ticketType:"admission"}});
    assert.equal(admission.stationIncident.reason,"admission-retreat");
    const moveAdmission=(x,z,at)=>{Object.assign(admission,gateLocalPoint(lane,x,z));observeAdmissionDeparture(admission,at);};
    moveAdmission(1,0,started);
    moveAdmission(.60,0,started+900);
    assert(!admission.stationPursuit,"A traveler coming back to the gate is not pursued");
    moveAdmission(1,0,started+1500);
    moveAdmission(1.5,0,started+2450);
    assert.equal(admission.stationPursuit,admission.stationIncident);
    stationFixtures.escalator={...stationFixtures.escalator,travel:"up"};
    updateStationEquipment();
    assert(stationPortalPoints(p,"rx",true).some(point=>point.id==="escalator"));
    assert(!stationPortalPoints(p,"rx",false).some(point=>point.id==="escalator"));

    stationAccepting=true;
    byId("station-wave-count").value="18";
    const start=performance.now(),before=stationArrivalMedia.ic+stationArrivalMedia.ticket;
    enqueueStationWave(start);
    releaseStationWaves(start+2000);
    assert.equal(stationLastWave.ready,15,"到着後の最初の2秒に集中する");
    releaseStationWaves(start+6000);
    assert.equal(stationArrivalMedia.ic+stationArrivalMedia.ticket-before,18);
    releaseStationWaves(start+12000);
    assert.equal(stationArrivalMedia.ic+stationArrivalMedia.ticket-before,18);
    assert(stationBacklog.rx.slice(-18).every(traveler=>traveler.side==="rx"));
    const waveSetting=byId("station-wave-enabled");
    waveSetting.checked=true;
    byId("station-wave-interval").value="15";
    const automaticStart=start+13000;
    releaseStationWaves(automaticStart);
    assert.equal(stationNextWaveAt,automaticStart+15000);
    releaseStationWaves(automaticStart+14999);
    assert.equal(stationWaves.length,0);
    releaseStationWaves(automaticStart+15000);
    assert.equal(stationWaves.length,1);
    releaseStationWaves(automaticStart+21000);
    assert.equal(stationArrivalMedia.ic+stationArrivalMedia.ticket-before,36);
    stopStationInflux();
    assert.equal(stationWaves.length,0);
    releaseStationWaves(automaticStart+39000);
    assert.equal(stationArrivalMedia.ic+stationArrivalMedia.ticket-before,36);
    waveSetting.checked=false;
    stationAccepting=true;
    byId("station-wave-count").value="507";
    byId("station-wave-interval").value="1500";
    assert.equal(stationWaveInterval(),1500000);
    enqueueStationWave(start);
    releaseStationWaves(start+6000);
    const batch=stationLastWave;
    assert.equal(batch.count,507);
    assert.equal(batch.ready,507);
    assert(batch.released<batch.ready,"入口が塞がっていても需要を切り捨てない");
    const seen=new Set();
    for(let i=0;i<20 && stationBacklog.rx.length;i++){
      for(const q of stationBacklog.rx.splice(0)){
        assert.equal(q.waveArrival,batch);
        seen.add(q.number);
      }
      releaseStationWaves(start+6100+i*50);
    }
    assert.equal(seen.size,507);
    assert.equal(stationWaves.length,0);
    byId("station-wave-count").value="28";
    byId("station-wave-interval").value="120";
    finishStation();
  `);
  run(`
    const idleBounds=JSON.stringify(liveStationWorldBounds());
    assert(ensureStationRuntime());
    assert.equal(JSON.stringify(liveStationWorldBounds()),idleBounds,"Starting traffic preserves the world boundary");
    stationOperating=true;
    stationAccepting=false;
    const side=laneSides.find(side=>[...stationTraffic.values()].filter(({lane})=>stationLaneSupports(lane,{side,magnetic:false})).length>1);
    const [broken,open]=[...stationTraffic.values()].filter(({lane})=>stationLaneSupports(lane,{side,magnetic:false}));
    const now=stationTime;
    const queued=[0,1].map(index=>{
      const p=makeStationActor(side,{figure:"man",phone:false,baggage:"",magnetic:false,bad:false,routeStrategy:"direct"});
      enqueueStationActor(broken,p);
      p.x=(side==="tx"?1:-1)*(1+index*.31);
      return p;
    });
    startFareError(broken.lane.fare,side,"sequence",now);
    routeStationArrivals(now,0);
    routeStationArrivals(now+920,0);
    routeStationArrivals(now+1850,0);
    assert(queued.every(p=>stationDestinations.some(item=>item.p===p && item.target===open.lane.id)),
      "Both the front and the next passenger can leave a visibly faulted gate for another lane");
    finishStation();

    const originalEs=stationFixtures.escalator,originalStairs=stationFixtures.stairs;
    const down={x:2,z:0,side:"tx",yaw:0,level:"below",travel:"down"};
    stationFixtures.escalator=down;
    stationFixtures.stairs={...down,z:(stationPortalSizes.escalator[1]+stationPortalSizes.stairs[1])*stationMeters};
    stationNavigationCache.clear();
    const [outside,join]=stationDescendingGuards("escalator",down);
    assert.deepEqual(outside,[[-4.93,0]]);
    assert.deepEqual(join,[],"Aligned descending equipment has no wall between the two runs");
    assert.deepEqual(stationDescendingGuards("stairs",stationFixtures.stairs)[1],outside);
    assert.equal(stationPortalPlacementBounds("escalator",down)[0],
      stationPortalPlacementBounds("stairs",stationFixtures.stairs)[0]);
    stationFixtures.stairs={...stationFixtures.stairs,z:stationFixtures.stairs.z+.20*stationMeters};
    stationNavigationCache.clear();
    assert.deepEqual(stationDescendingGuards("escalator",down)[1],outside,"A gap retains separate guards");
    if(originalEs)stationFixtures.escalator=originalEs;else delete stationFixtures.escalator;
    if(originalStairs)stationFixtures.stairs=originalStairs;else delete stationFixtures.stairs;
    stationNavigationCache.clear();

    const anchor={x:4.4*stationMeters,z:0,yaw:180,side:"tx",level:"below"};
    const placed={stairs:anchor};
    const contactGap=(stationPortalSizes.stairs[1]+stationPortalSizes.escalator[1])*stationMeters;
    const intersects={...anchor,z:contactGap-.27*stationMeters};
    assert(!stationPortalPlacementFits("escalator",intersects,placed,[]));
    const touching=snapStationPortal("escalator",{...anchor,x:anchor.x+.03*stationMeters,z:contactGap-.055*stationMeters},placed);
    assert(Math.abs(touching.x-anchor.x)<1e-8,"The mouths align when the two descending runs snap side by side");
    assert(Math.abs(touching.z-contactGap)<1e-8,"Portal edges snap together without overlapping");
    assert(stationPortalPlacementFits("escalator",touching,placed,[]));
    assert(!stationPortalPlacementFits("elevator",{...anchor,yaw:145},placed,[]),"Rotated equipment cannot intersect a large portal");

    for(const preference of ["left","right","both"]){
      const rides=Array.from({length:120},(_,number)=>stationEscalatorRide({number}, {standing:preference}, false));
      const standing=rides.filter(ride=>!ride.walks),left=standing.filter(ride=>ride.left).length;
      assert(rides.some(ride=>ride.walks));
      assert(left>0 && left<standing.length,"Some passengers use each side");
      if(preference==="left")assert(left>.70*standing.length);
      if(preference==="right")assert(left<.30*standing.length);
      if(preference==="both")assert(left>.33*standing.length && left<.67*standing.length);
    }

    for(const [fareFault,error] of [["blank","magnetic-blank"],["unsupported","magnetic-unsupported"],["wrong-record","magnetic-sequence"]]){
      const p=makeStationActor("tx",{figure:"man",magnetic:true,fareFault},{...readStationProfile(),transfer:false});
      assert.equal(magneticBatchError(p.magneticTicket,"tx",false),error);
    }
    const cardholder=makeStationActor("rx",{figure:"woman",magnetic:false,fareFault:"balance"});
    assert(cardholder.stationCard.balance<testFares.adult);
    assert.equal(cardholder.shortTap,false);
    const pauseNow=performance.now();
    stationTime=pauseNow;
    const fakeOfficer={x:2,z:3,stationRole:"attendant",job:{deadline:pauseNow+4000}};
    stationStaff.set("test-paused",fakeOfficer);
    toggleStationStaffPause();
    stepStationStaff(pauseNow+2500,2.5);
    assert.equal(fakeOfficer.x,2);
    assert.equal(fakeOfficer.job.deadline,pauseNow+4000);
    stationTime=pauseNow+2500;
    toggleStationStaffPause();
    assert.equal(fakeOfficer.job.deadline,pauseNow+6500);
    stationStaff.delete("test-paused");
    stationTime=null;
  `);
  run(`
    if(model.extras.entrance_fill){
      const lane=layoutLanes.find(lane=>hasLaneMagneticReader(lane,"tx"));
      assert.equal(lane.returnTicketGate,false);
      assert.equal(lane.admissionShutterEntry,true);
      assert.equal(lane.admissionShutterExit,false);
      assert.equal(lane.outletLamp,model.extras.shinkansen_operator==="central"?"green":"blue");
      lane.fare=newFareState();
      const credit={ticketType:"admission",side:"tx"};
      lane.fare.credits.push(credit);
      lane.fare.side="tx";
      assert(admissionShutterHeld(lane,"tx"));
      assert(!admissionShutterHeld(lane,"rx"));
      lane.returnTicketGate=true;
      lane.returnTicketFlapSide="tx";
      const origin=performance.now();
      const ticket={phase:"ready",slot:"return",side:"tx",credit,outletLampAt:origin};
      lane.ticketOutlets={tx:ticket};
      assert(magneticWaitingForPickup(lane));
      assert(restingFlapClosed(lane,"rx-end"));
      assert(!restingFlapClosed(lane,"tx-end"));
      const at=ms=>magneticOutletLamps(lane,"tx",origin+ms);
      assert.equal(magneticOutletLampCount,8);
      for(const side of laneSides){
        assert.equal(magneticOutletMeshes[side].length,8);
        const centers=magneticOutletMeshes[side].map(part=>{
          const vertices=meshVertices.get(part.buffer),xs=[];
          for(let i=0;i<vertices.length;i+=6){
            xs.push(vertices[i]);
            assert(vertices[i+4]>0,"The lens faces the top of the deck");
          }
          return (Math.max(...xs)+Math.min(...xs))/2;
        });
        for(let i=1;i<centers.length;i++)
          assert((centers[i-1]-centers[i])*(side==="tx"?1:-1)>0,"The lamps progress toward the outlet");
        assert(Math.abs(centers.at(-1)-model.extras.ticket_slots[side].return.point[0])<1e-6);
      }
      for(const [ms,count] of [[0,1],[99,1],[100,2],[200,3],[300,4],[400,5],[500,6],[600,7],
        [700,8],[849,8],[850,0],[1199,0],[1200,8],[1449,8],[1450,0],[1799,0],[1800,8]]){
        assert.equal(at(ms).count,count,"Outlet phase at "+ms+"ms");
      }
      ticket.verdict={error:"magnetic-blank"};
      assert.equal(at(0).color,"red");
      ticket.phase="taken";
      assert(!magneticWaitingForPickup(lane));
      assert(!restingFlapClosed(lane,"rx-end"));
      assert.equal(at(100).count,0);
      lane.fare.credits.length=0;
      assert(!admissionShutterHeld(lane,"tx"));
      assert(restingFlapClosed(lane,"rx-end"));
      assert(!restingFlapClosed(lane,"tx-end"));
      lane.mode="both";
      lane.ticketHandler={phase:"reading",side:"rx"};
      assert(restingFlapClosed(lane,"tx-end"));
      assert(!restingFlapClosed(lane,"rx-end"));
      lane.ticketHandler=null;
      lane.ticketOutlets={};
    }
  `);
  console.log("駅運用、セット移動、ワイド型の光軸、金属板設定と銘板、通過姿勢を確認");
};
