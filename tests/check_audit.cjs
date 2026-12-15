const fs=require('node:fs');
module.exports=({context,assert,advance})=>{
  context.assert=assert;
  context.runTrafficTest(`
    const eg=model.extras.source_revision===26;
    const now=()=>performance.now();
    function fixture(side="tx"){
      stopPassenger("監査試験");chooseLane(layoutLanes.length-1);
      activeLane().reset=null;activeLane().ticketHandler=null;activeLane().ticketOutlets={};
      activeLane().mode=laneMode="both";byId("passenger-entry").value=side;
      byId("height-rule").value="and";startPassenger();
      gateAudio().system=null;rainbow=null;gateAudio().rainbow=null;simulationLog=[];prepareChime();
    }
    const step=(beams,height=[],time=now())=>processSensorFrame(new Set(beams),new Map(height.map(id=>[id,{state:"detected"}])),time);
    const read=(id,response="sf",side="tx")=>{
      assert(beginCardRead(fare,side,"adult",now(),response,id));
      fare.read.trackId=liveSensorTravelers().filter(t=>!t.credit).at(-1)?.id??null;
      handleFareClock(now()+150);
    };
    const short=(id,side="tx")=>{
      assert(beginCardRead(fare,side,"adult",now(),"sf",id));
      fare.read.trackId=liveSensorTravelers().filter(t=>!t.credit).at(-1)?.id??null;
      releaseCardRead(fare,now()+50);handleFareClock(now()+500);
    };
    const near=s=>eg?(s==="tx"?"R5":"R1"):(s==="tx"?"R1":"R3");
    function measured(side,paid){
      const r=near(side),h=paid?[r,r+"-RX"]:[r];
      step([boundaryBeams[side],lowerPassageBeams[side]],h);
      const outer=eg?(side==="tx"?["T20","T21"]:["T04","T05"]):
        (side==="tx"?["T3","T4"]:["T13","T14"]);
      step(outer,h);
      step([fareCheckBeams[side]],h);
      step([decisionBeams[side]],h);
      if(decisionEndBeams)step([decisionEndBeams[side]],h);
      step([side==="tx"?trackingWindows[4]:trackingWindows.at(-5)]);
      assert.equal(passage.decided,true);
      assert.equal(passage.paid,paid);
    }
    const exit=side=>{step([boundaryBeams[side]]);step([]);};
    const commandedOpen=()=>Object.values(flapPositions).every(flap=>flap.to===0);
    globalThis.audit={fixture,step,read,short,measured,exit,commandedOpen};

    for(const side of ["tx","rx"]){
      const opposite=side==="tx"?"rx":"tx";
      // A completed card cannot be processed again just because the entrance beam flickered.
      fixture(side);read("A","sf",side);
      step([boundaryBeams[side]]);step([]);
      assert.equal(fare.repeatCard,"A");assert.equal(fare.credits.length,1);
      assert.equal(beginCardRead(fare,side,"adult",now(),"sequence","A"),false);
      assert.equal(fare.surplus,false,"An entrance-beam flicker is not a completed human passage");

      // Pending credits protect the gate even after unfinished -> sequence error.
      fixture(side);read("A","sf",side);measured(side,true);
      const credit=fare.credits[0],owner=passage.traveler;
      short("B",side);assert.equal(fare.errorKind,"unfinished");
      const sound=gateAudio().system;
      read("B","sequence",side);
      assert.equal(fare.errorKind,"sequence");assert.equal(fare.credits[0],credit);
      assert(commandedOpen(),"A retry error must not close either flap while a credit remains");
      assert.equal(gateAudio().system,sound);
      exit(opposite);
      assert.equal(fare.credits.length,0,"Consume the credit assigned to the departing person");
      assert.equal(activeLane().unpaidAlarm,null,"A valid credited person must not create breakthrough");

      fixture(side);read("A","sf",side);short("B",side);read("B","sequence",side);
      assert(commandedOpen(),"An unassigned credit also protects against retry-specific closing");
      measured(side,false);exit(opposite);
      assert.equal(activeLane().unpaidAlarm,null);assert.equal(passenger.noTicket,false);
      assert.equal(fare.credits.length,1);assert.equal(fare.surplus,true);

      // A fare class belongs to the read, never to the sensor decision.
      for(const kind of [null,"child","adult"]){
        fixture(side);fare.side=side;
        const right=kind?addFareCredit(fare,kind,"ICカード"):addFareRight(fare);
        markFareSurplus(fare);
        measured(side,false);exit(opposite);
        assert.equal(fare.credits[0],right);
        assert.equal(fare.ticketInfo.length,kind?1:0);
        measured(side,true);exit(opposite);
        assert.equal(fare.credits.length,0);
        assert.equal(fare.ticketInfo.length,0);
      }

      // Opposite entry is silent on EG40 and chime-only on Shinkansen gates.
      for(const surplus of [false,true]){
        fixture(opposite);addFareCredit(fare,"adult","ICカード");fare.side=side;fare.surplus=surplus;
        const remaining=fare.credits[0];
        applyStandby();updateCreditDisplay();
        const lamps=()=>["tx","rx"].flatMap(end=>["low","center","high"].map(zone=>operationIndicator(end,"window-led-"+zone,now())));
        const beforeLamps=lamps();
        assert.equal(beforeLamps.filter(color=>color==="blue").length,2);
        measured(opposite,true);
        assert(passenger.noTicket);assert(activeLane().unpaidAlarm);
        assert.equal(activeLane().unpaidAlarm.entrySide,opposite);
        assert.equal(reverseSurplusAlarm(),true);
        if(model.extras.station_shinkansen){
          assert.equal(gateAudio().system?.kind,"error");
          gateAudio().system.source.onended();
          assert.equal(gateAudio().announcements.length,0);
        }
        assert.equal(gateAudio().system,null);assert.equal(byId("gate-error").textContent,"エラーなし");
        assert(lamps().every(color=>color==="red"));
        assert.equal(activeSensorSide(),opposite);
        assert.equal(flapPositions[farPair(opposite)].to,1);
        exit(opposite);
        assert.equal(activeLane().unpaidAlarm,null);assert.equal(fare.credits.length,1);
        assert.equal(fare.credits[0],remaining,"Reverse entry and retreat must preserve the same pending credit");
        assert.deepEqual(lamps(),beforeLamps,"Retreat must restore the pending-credit blue lamps");
        assert.equal(gateAudio().system,null);assert.equal(byId("gate-error").textContent,"エラーなし");
        assert(commandedOpen());
        assert.equal(fare.surplus,true);
      }

      // The credited traveler's own reversal is audible even with additional unused credits.
      for(const creditCount of [1,2]){
        fixture(side);read("A","sf",side);
        if(creditCount===2)read("B","sf",side);
        measured(side,true);
        const owner=passage.traveler;
        assert(fare.credits.includes(owner.credit));
        const far=eg?(side==="tx"?"R1":"R5"):(side==="tx"?"R3":"R1");
        step(eg?(side==="tx"?["T02","T03"]:["T22","T23"]):
          (side==="tx"?["T14","T15"]:["T2","T3"]),[far,far+"-RX"]);
        step(eg?(side==="tx"?["T06","T07"]:["T18","T19"]):
          (side==="tx"?["T12","T13"]:["T4","T5"]));
        step([fareCheckBeams[opposite]]);
        assert.equal(activeLane().unpaidAlarm.track,owner,"The original sensor track must continue through the reversal");
        assert.equal(activeLane().unpaidAlarm.entrySide,side);
        assert.equal(activeLane().unpaidAlarm.side,opposite);
        assert.equal(fare.credits.length,creditCount);
        assert.equal(reverseSurplusAlarm(),false);
        assert(gateAudio().system,"A far-end reversal must sound even while credits remain");
        assert.match(byId("gate-error").textContent,/無札検知/);
        assert.equal(flapPositions[farPair(opposite)].to,1);
      }

      // Neither unfinished processing nor ordinary ticket errors turn a free person into a paid one.
      for(const error of ["unfinished","sequence"]){
        fixture(side);
        if(error==="unfinished")short("A",side);else read("A","sequence",side);
        measured(side,false);
        assert.equal(passenger.noTicket,false);assert.equal(activeLane().unpaidAlarm,null);
        exit(opposite);
        assert.equal(passenger.noTicket,false);assert.equal(activeLane().unpaidAlarm,null);
        assert.equal(fare.errorKind,null,"Free passage must also release a tracked IC error");
        assert.equal(simulationLog.filter(e=>e.message==="突破検知"||e.message==="突破警報開始").length,0);
        assert(simulationLog.some(e=>e.category==="通路"&&e.message==="通過"&&e.details.paid===false));
      }

      // A free passage leaves its unused credit as a timed surplus.
      fixture(side);read("A","sf",side);measured(side,false);exit(opposite);
      assert.equal(fare.credits.length,1);assert.equal(fare.surplus,true);
      assert.equal(fare.repeatCard,null,"A completed human passage releases repeat suppression even when its credit remains unused");
      handleFareClock(fare.surplusAt+1);
      assert.equal(fare.credits.length,0);assert.equal(fare.repeatCard,null);

      fixture(side);
      const exterior=activeLane();
      const returned=exterior.ticketHandler={side,phase:"reading",owner:passenger.magneticOwner,
        media:{type:"expired",kind:"adult",count:1}};
      magneticReadResult(exterior,returned,now());
      advanceMagneticHandlers(returned.readyAt,[exterior]);
      assert(fare.errorKind);
      exterior.ticketPickup={traveler:passenger};
      finishMagneticTake(exterior,returned,returned.readyAt);
      handleFareClock(now()+1999);
      assert.equal(fare.errorKind,"magnetic-expired","Early pickup does not shorten an outside rejection");
      handleFareClock(now()+2000);
      assert.equal(fare.errorKind,null,"Two seconds have elapsed and the rejected ticket has been taken");

      for(const takeFirst of [true,false])for(const enteredFirst of [true,false]){
        fixture(side);
        const lane=activeLane();
        fare.side=side;
        const prior=addFareCredit(fare,"adult","ICカード");
        markFareSurplus(fare);
        if(enteredFirst)step([boundaryBeams[side],lowerPassageBeams[side]]);
        const bad=lane.ticketHandler={side,phase:"reading",owner:passenger.magneticOwner,
          media:{type:"expired",kind:"adult",count:1}};
        magneticReadResult(lane,bad,now());
        advanceMagneticHandlers(bad.readyAt,[lane]);
        assert.equal(bad.phase,"ready");
        const error=fare.errorKind;
        assert(error?.startsWith("magnetic-"));
        const front=()=>eg7000MonitorContent(lane,side,"in",now()).art;
        if(eg)assert.equal(front(),"take-and-check");
        measured(side,false);
        assert.equal(fare.errorTrack,passage.traveler.id);
        const lamps=()=>[side,opposite].flatMap(face=>["window-led-high","window-led-low"].map(
          part=>windowIndicator(fare,face,part,now())));
        if(!eg)assert.deepEqual(lamps(),["red","blue","blue","red"]);
        if(eg)assert.equal(front(),"take-and-check");
        if(takeFirst){
          assert(removeReadyMagneticFromOutlet(lane,bad));
          handleFareClock(now());
        }
        assert.equal(fare.errorKind,error);
        assert.equal(fare.surplusAt,null);
        exit(opposite);
        if(!takeFirst){
          assert.equal(fare.errorKind,error);
          assert.equal(fare.surplusAt,null);
          assert(removeReadyMagneticFromOutlet(lane,bad));
          handleFareClock(now());
        }
        assert.equal(fare.errorKind,null);
        assert.equal(fare.credits[0],prior);
        if(!eg)assert.deepEqual(lamps(),["off","blue","blue","off"]);
        assert.equal(activeLane().unpaidAlarm,null);
        const deadline=now()+(eg?5000:3000);
        assert.equal(fare.surplusAt,deadline);
        handleFareClock(deadline-1);assert.equal(fare.credits.length,1);
        handleFareClock(deadline);assert.equal(fare.credits.length,0);
      }
      if(eg){
        fixture(side);
        const lane=activeLane();
        fare.side=side;
        addFareCredit(fare,"adult","ICカード");
        markFareSurplus(fare);
        const bad=lane.ticketHandler={side,phase:"reading",owner:passenger.magneticOwner,
          media:{type:"expired",kind:"adult",count:1}};
        magneticReadResult(lane,bad,now());
        advanceMagneticHandlers(bad.readyAt,[lane]);
        measured(side,true);
        assert.equal(eg7000MonitorContent(lane,side,"in",now()).art,"take-and-check");
        assert.equal(eg7000MonitorContent(lane,side,"out",now()).art,"expired-ticket");
        fixture(side);
        beginLaneReset(lane,now(),"試験");
        blockedThrough=new Set([lowerPassageBeams[side]]);
        finishLaneResets(now()+2100,[lane]);
        assert(lane.reset,"Raw beams must hold the reset while the tracker is suspended");
        blockedThrough.clear();
        passenger.x=0; passenger.z=0;
        finishLaneResets(now()+2500,[lane]);
        assert(lane.reset,"A body between beams still occupies the lane");
        passenger.x=.8;
        finishLaneResets(now()+2501,[lane]);
        assert.equal(lane.reset,null);
      }
    }
  `);
  // Reproduce the EG-7000 report's real through-beam trace after the unfinished read.
  if(process.env.GATE_MODEL==='eg7000'){
    const rows=JSON.parse(fs.readFileSync(require('node:path').join(__dirname,'fixtures/eg7000-unfinished-free-exit.json'),'utf8'));
    assert(rows.length>40);
    context.auditTrace=rows;
    context.runTrafficTest(`
      audit.fixture("rx");audit.short("A","rx");
      const blocked=new Set();const origin=auditTrace[0].ms;
      for(const row of auditTrace){
        row.shaded.forEach(id=>blocked.add(id));row.cleared.forEach(id=>blocked.delete(id));
        audit.step([...blocked],row.ms-origin<700?["R1-RX"]:[],performance.now()+600+row.ms-origin);
      }
      assert.equal(passenger.noTicket,false);
      assert.equal(activeLane().unpaidAlarm,null);
      assert(simulationLog.some(e=>e.category==="通路"&&e.message==="通過"&&e.details.paid===false));
      assert.equal(simulationLog.filter(e=>e.category==="警報").length,0);
    `);
    context.runTrafficTest(`
      stopPassenger();
      const pairA=standardPair("dual",0);
      const pairB=standardPair("dual",pairA[1].offset+cabinetWidth);
      layoutProject={cabinets:[...pairA,...pairB],settings:{}};
      positionLanes();activeLaneIndex=0;configureActiveLane();
      audit.fixture("tx");audit.measured("tx",true);audit.exit("rx");
      const alarmLane=activeLane();
      assert(alarmLane.unpaidAlarm?.breached);
      globalThis.backgroundAlarmLane=alarmLane;
      assert(chooseLane(0));
      assert(activeLane()!==alarmLane,"The test must switch to a different lane");
      assert(restingFlapClosed(alarmLane,"rx-end"));
      assert.equal(gateIndicatorState(performance.now(),alarmLane,"tx","led"),"stop");
      assert.equal(gateIndicatorState(performance.now(),alarmLane,"tx","ic"),"off");
    `);
    const background=context.backgroundAlarmLane;
    const first=background.unpaidAlarm.nextAt;
    advance(1900);
    assert.equal(background.unpaidAlarm.nextAt,first+1900);
    advance(35000);
    context.runTrafficTest('gateAudio(backgroundAlarmLane).system.source.onended()');
    assert.equal(context.backgroundAlarmLane.unpaidAlarm,null,'Switching the selected lane must not freeze its alarm');
  }
  console.log('正券保持中の処理未了再試行・閉扉抑止、逆進入の機種別チャイム・放送抑止、無償旅客の誤突破防止、入口遮光での再タッチ抑止維持、余りと正券消費を確認');
};
