module.exports=({context,vm,elements,assert,assertRecording,advance})=>{
  context.assert=assert;
  context.runTrafficTest(`
    const eg7000=model.extras.source_revision===26;
    function fixture(){
      stopPassenger("試験");
      chooseLane(layoutLanes.length-1);
      laneMode=activeLane().mode="both";
      byId("passenger-entry").value="tx";
      byId("height-rule").value="and";
      startPassenger();
      gateAudio().system=null;
      gateAudio().rainbow=null;
      rainbow=null;
      prepareChime();
    }
    const step=(beams,height=[])=>processSensorFrame(new Set(beams),
      new Map(height.map(id=>[id,{state:"detected"}])),performance.now());
    const read=(id,response="sf",side="tx")=>{
      assert(beginCardRead(fare,side,"adult",performance.now(),response,id));
      fare.read.trackId=passage.traffic?.tracks.filter(track=>!track.done && !track.credit).at(-1)?.id??null;
      handleFareClock(performance.now()+150);
    };
    const entry=boundaryBeams.tx, lower=lowerPassageBeams.tx;
    const middle=eg7000?["M1","T13","T14"]:["T-L3","T7","T8"];
    const outer=eg7000?["T20","T21"]:["T3","T4"];
    const first=eg7000?"R5":"R1";
    const heightPair=[first,first+"-RX"];
    const full=()=>{step([entry,lower],heightPair);step(outer,heightPair);step(middle);};
    globalThis.verifyTraffic={
      fixture,step,read,full,
      state:()=>({credits:fare.credits.length,error:fare.errorKind,repeat:fare.repeatCard,
        noTicket:passenger.noTicket,alarm:activeLane().unpaidAlarm,
        windows:["low","center","high"].flatMap(zone=>["tx","rx"].map(side=>operationIndicator(side,"window-led-"+zone,performance.now())))}),
    };
    for(const side of laneSides){
      fixture();
      read("A","sf",side);
      const credit=fare.credits[0];
      const trackAtEnd=(entrySide,paid)=>{
        const track=newSensorTraveler(newPassage());
        const exitSide=oppositeSide(entrySide);
        const end=passageStations.get(exitSide==="rx"?trackingWindows[0]:trackingWindows.at(-1));
        Object.assign(track,{low:end,high:end,primary:paid,entered:true});
        Object.assign(track.session,{side:entrySide,travelSide:exitSide,traveler:track,
          paid,decided:true,lowerSeen:true,judgedSide:entrySide});
        return track;
      };
      const paid=trackAtEnd(side,true),other=trackAtEnd(oppositeSide(side),false);
      passage.traffic={tracks:[paid,other]};
      passage.previous=new Set([boundaryBeams.tx,boundaryBeams.rx]);
      assignFareCredit(paid,credit,side);
      step([]);
      assert.equal(fare.credits.length,0,"Clearing both terminal sensors must settle the credited exit on "+side);
      assert(paid.done && other.done);
    }
    fixture();
    read("A");
    assert.equal(beginCardRead(fare,"tx","adult",performance.now(),"sequence","A"),false);
    assert.equal(fare.credits.length,1);
    finishFarePass(fare,true,performance.now());
    assert(beginCardRead(fare,"tx","adult",performance.now(),"sequence","A"));
    handleFareClock(performance.now()+150);
    assert.equal(fare.errorKind,"sequence");
    assert.equal(beginCardRead(fare,"tx","adult",performance.now(),"sequence","A"),false);
    assert(gateAudio().system);
    const errorAudio=gateAudio().system;
    passageErrorChime();
    assert.equal(gateAudio().system,errorAudio,"System errors must not overlap or restart");
    cardChime("declined");
    assert.equal(gateAudio().system,errorAudio,"IC electronic tone has a separate channel");

    fixture();
    step([entry]);
    assert(beginCardRead(fare,"tx","adult",performance.now(),"sf","A"));
    releaseCardRead(fare,performance.now()+50);
    handleFareClock(performance.now()+500);
    assert.equal(fare.errorKind,"unfinished");
    assert.equal(fare.repeatCard,null,"An unfinished read must not latch the card");
    assert(beginCardRead(fare,"tx","adult",performance.now()+600,"sf","A"),
      "An unfinished read can be retried without leaving the passage");
    releaseCardRead(fare,performance.now()+650);
    assert.equal(canRead("rx"),false,"A short retry must retain the opposing interlock");
    handleFareClock(performance.now()+1100);
    assert(beginCardRead(fare,"tx","adult",performance.now()+1200,"sf","A"));
    handleFareClock(performance.now()+1350);
    assert.equal(fare.credits.length,1);
    assert.equal(fare.errorKind,null);

    fixture();
    assert(beginCardRead(fare,"tx","adult",performance.now(),"sf","A"));
    releaseCardRead(fare,performance.now()+50);
    handleFareClock(performance.now()+500);
    assert.equal(fare.errorMinimumUntil,fare.errorStartedAt+2000);
    assert(beginCardRead(fare,"tx","adult",performance.now()+600,"sf","A"),
      "The two-second outside timeout must not block an unfinished retry");

    function ignoredGesture(expectedVoice=null){
      passenger.x=.40;passenger.z=0;
      const state={read:fare.read,credits:fare.credits.length,error:fare.errorKind,audio:gateAudio().system,
        shutter:ticketShutterClosed(activeLane(),"tx")};
      syncControlAvailability();
      assert.equal(byId("passenger-tap").disabled,false);
      startPassengerTap();
      assert(passenger.cardHeld,"Even an ignored IC presentation must move the hand and card");
      assert.equal(fare.read,state.read);
      endPassengerTap();
      assert.equal(passenger.cardHeld,false);
      assert.equal(fare.read,state.read,"An ignored gesture must not release another pending read");
      assert.equal(fare.credits.length,state.credits);
      assert.equal(fare.errorKind,state.error);
      if(expectedVoice)assert.equal(gateAudio().system?.kind,expectedVoice);
      else assert(gateAudio().system===state.audio,"An ignored touch must leave existing audio intact");
      assert.equal(ticketShutterClosed(activeLane(),"tx"),state.shutter);
    }
    fixture();
    byId("card-id").value="A";
    read("A");
    ignoredGesture();
    fixture();
    step([entry,lower],[first]);step(outer,[first]);step(middle,[first]);step([decisionBeams.tx],[first]);
    assert(rainbow,"The same sensor sequence must start rainbow when no error exists");
    fixture();
    read("A","sequence");
    ignoredGesture();
    step([entry,lower],[first]);step(outer,[first]);step(middle,[first]);step([decisionBeams.tx],[first]);
    assert.equal(rainbow,null,"A sensor-only height check during an IC error must not start rainbow");
    assert.equal(gateAudio().rainbow,null);
    fixture();
    activeLane().ticketHandler={phase:"reading",side:"tx",readyAt:Infinity,media:{kind:"adult"}};
    ignoredGesture();
    activeLane().ticketHandler=null;
    laneMode=activeLane().mode="stop";
    ignoredGesture(eg7000?"route-other-announcement":null);
    laneMode=activeLane().mode="both";
    beginLaneReset(activeLane(),performance.now(),"試験");
    ignoredGesture();
    activeLane().reset=null;

    fixture();
    assert(beginCardRead(fare,"tx","adult",performance.now(),"sf","B"));
    ignoredGesture();
    assert(fare.read,"Presenting A must not release an in-progress B read");

    fixture();
    full();
    assert(passenger.noTicket);
    step([...outer,lower],[first]);step(middle,[first]);
    assert.equal(rainbow,null,"A no-ticket error must not start rainbow");
    assert.equal(gateAudio().rainbow,null);

    fixture();
    read("A");
    read("B","sequence");
    assert.equal(fare.errorKind,"sequence");
    assert.equal(fare.errorSoundPending,true);
    assert.equal(gateAudio().system,null,"A remaining credit defers the system error");
    assert.equal(ticketShutterClosed(activeLane(),"tx"),true);
    full();
    assert.equal(passenger.noTicket,false,"A normal IC error must not create a no-ticket alarm");
    assert(windowIndicator(fare,"tx","window-led-low",performance.now())==="blue");
    fare.credits.length=0;
    handleFareClock(performance.now()+200);
    assert(gateAudio().system);
    assert(["tx","rx"].every(side=>["low","center","high"].every(zone=>
      operationIndicator(side,"window-led-"+zone,performance.now())==="red")));

    fixture();
    activeLane().ticketHandler={phase:"reading",side:"tx",readyAt:Infinity,media:{kind:"adult"}};
    full();
    assert.equal(passenger.noTicket,true);
    assert.equal(gateAudio().system,null);
    assert(verifyTraffic.state().windows.every(color=>color==="off"),"Handler operation must not light red lamps");
    assert.equal(byId("gate-error").getAttribute?.("data-error")??byId("gate-error")["data-error"],"false");
    activeLane().ticketHandler=null;
    advanceUnpaidAlarm(performance.now());
    assert(gateAudio().system,"An ongoing no-ticket condition becomes audible after transport stops");

    fixture();
    fare.credits.push({kind:"adult"});
    fare.side="rx";fare.surplus=true;
    const lane=activeLane();
    if(eg7000){
      assert.equal(eg7000MonitorContent(lane,"tx","in",performance.now()),null);
      assert.equal(eg7000MonitorContent(lane,"tx","out",performance.now()),null);
    }
    full();
    assert.equal(passenger.noTicket,true);
    if(eg7000){
      assert.equal(gateAudio().system?.kind,"error");
      assert.equal(eg7000MonitorContent(lane,"tx","in",performance.now()).art,"other-lane");
      assert.equal(eg7000MonitorContent(lane,"tx","out",performance.now()),null);
      gateAudio().system.source.onended();
      advancePassageWarning(lane,performance.now()+1200);
      assert.equal(gateAudio().system,null);
      assert.equal(lane.unpaidAlarm.announcement,undefined);
    }else assert.equal(gateAudio().system,null);
    assert.equal(byId("gate-error").textContent,"エラーなし");
    assert(verifyTraffic.state().windows.every(color=>color==="red"));

    for(const side of ["tx","rx"]){
      fixture();
      if(side==="rx"){
        byId("passenger-entry").value="rx";
        startPassenger();
      }
      read("A","sf",side);
      const nearHeight=eg7000?(side==="tx"?"R5":"R1"):(side==="tx"?"R1":"R3");
      step([boundaryBeams[side],lowerPassageBeams[side]],[nearHeight,nearHeight+"-RX"]);
      step(side==="tx"?outer:(eg7000?["T04","T05"]:["T13","T14"]));
      step([fareCheckBeams[side]]);
      const farHeight=eg7000?(side==="tx"?"R1":"R5"):(side==="tx"?"R3":"R1");
      const farZone=eg7000?(side==="tx"?["T02","T03"]:["T22","T23"]):
        (side==="tx"?["T14","T15"]:["T2","T3"]);
      step(farZone,[farHeight,farHeight+"-RX"]);
      step(side==="tx"?(eg7000?["T06","T07"]:["T12","T13"]):(eg7000?["T18","T19"]:["T4","T5"]));
      const reverse=side==="tx"?"rx":"tx";
      step([fareCheckBeams[reverse]]);
      assert.equal(passenger.noTicket,true);
      assert.equal(passenger.blockSide,reverse);
      assert.equal(fare.credits.length,1);
      assert.equal(reverseSurplusAlarm(),false,"An ongoing credited passage reversing is not a fresh opposite entry");
      assert(gateAudio().system,"A credited traveler reversing at the far end must sound the warning");
      assert.match(byId("gate-error").textContent,/無札検知/);
      step([boundaryBeams[side]]);
      step([]);
      assert.equal(fare.credits.length,0,"A credited traveler who leaves after reversing consumes the assigned credit");
      assert(passenger.noTicket,"Crossing the prohibited exit retains the error after a reversal");
    }

    fixture();
    const groupCount=beams=>shadedTravelerGroups(new Set(beams)).length;
    if(eg7000){
      assert.equal(groupCount(["T10","T11","T13","T14"]),1);
      assert.equal(groupCount(["T09","T10","T13","T14"]),2);
    }else{
      assert.equal(groupCount(["T6","T7","T8","T9"]),1);
      assert.equal(groupCount(["T6","T7","T9","T10"]),2);
    }
    // Two initially distinct silhouettes merge before the exit and never
    // expose a clear terminal beam between them. Use only optical inputs.
    for(const side of laneSides)for(const wide of [false,true])for(const [stride,rate] of [[.02,.45],[.06,.52]]){
      fixture();
      read("A","sf",side);read("B","sf",side);
      const [firstCredit,secondCredit]=fare.credits;
      const sign=side==="tx"?1:-1;
      const sensors=orderedPassageSensors.filter(b=>wide || !widePassageSensors.includes(b));
      let firstId,secondId,observedHandover=false;
      for(let frame=0;frame*stride<=1.55;frame++){
        const travel=frame*stride,front=sign*(.54-travel);
        const rear=front+sign*Math.max(.18,.62-travel*rate);
        const hit=(x,radius)=>Math.min(Math.abs(front-x),Math.abs(rear-x))<radius;
        const blocked=sensors.filter(b=>hit(b.start[0],.095)).map(b=>b.id);
        const heights=[...heightBeamStations].filter(([,x])=>hit(x,.12)).map(([id])=>id);
        step(blocked,heights);
        const travelers=liveSensorTravelers();
        assert(travelers.length<=2);
        if(travelers.length===1 && !firstId)firstId=travelers[0].id;
        if(travelers.length===2){
          assert(travelers.some(t=>t.id===firstId));
          secondId??=travelers.find(t=>t.id!==firstId).id;
        }
        if(fare.credits.length===1){
          assert.equal(fare.credits[0],secondCredit);
          assert.equal(travelers.length,1);
          assert.equal(travelers[0].id,secondId);
          assert.equal(travelers[0].credit,secondCredit);
          observedHandover=true;
        }else if(fare.credits.length===2)assert.equal(fare.credits[0],firstCredit);
        if(frame===Math.round(.94/stride)){
          for(let j=0;j<12;j++)step(blocked,heights);
          assert.equal(fare.credits.length,2,"Stopped overlapping travelers are not departures");
        }
      }
      assert(observedHandover);
      assert.equal(liveSensorTravelers().length,0);
      assert.equal(fare.credits.length,0);
      assert(!activeLane().unpaidAlarm);
    }
    // Also sample the actual animated limbs, including the follower's
    // longer stride as they close the gap. No explicit beam masks here.
    for(const side of laneSides){
      fixture();
      byId("passenger-entry").value=side;
      startPassenger();
      const sign=side==="tx"?1:-1,start=performance.now();
      fare.side=side;
      addFareCredit(fare,"adult","1");
      const second=addFareCredit(fare,"adult","2");
      passenger.x=sign*.65;
      addFollowingPassenger();
      const tail=followingPassengers[0];
      assert.notEqual(tail.magneticOwner,passenger.magneticOwner);
      let sawSecond=false;
      for(let i=0;i<82;i++){
        const x=.65-i*.02,y=x+Math.max(.18,.62-i*.009);
        for(const [p,pos] of [[passenger,x],[tail,y]]){
          const distance=Math.abs(sign*pos-p.x);
          p.x=sign*pos;
          advancePassengerGait(p,distance,.025);
        }
        updateSimulation(false,start+25*i);
        if(fare.credits.length===1){
          sawSecond=true;
          assert.equal(fare.credits[0],second);
        }
      }
      assert(sawSecond && !fare.credits.length && !liveSensorTravelers().length);
    }
    function runFollowers(creditCount,errorFollower=null,side="tx",oneWay=false,busySpeaker=false){
      fixture();
      if(side==="rx"){
        byId("passenger-entry").value="rx";
        startPassenger();
      }
      if(oneWay)laneMode=activeLane().mode=side==="tx"?"entry":"exit";
      const shortRead=errorFollower==="unfinished";
      const rear=()=>eg7000MonitorContent(activeLane(),side,"out",performance.now())?.art;
      const reflect=id=>id.replace(/^T([0-9]+)$/u,(_,n)=>"T"+(17-Number(n)))
        .replace(/^T-L([0-9]+)$/u,(_,n)=>"T-L"+(7-Number(n)))
        .replace(/^F([0-9]+)([RL])$/u,(_,n,end)=>"F"+n+(end==="R"?"L":"R"))
        .replace(/^R([13])/u,(_,n)=>"R"+(4-Number(n)));
      const sample=(beams,height=[])=>side==="tx"?step(beams,height):step(beams.map(reflect),height.map(reflect));
      read("A","sf",side);
      if(creditCount===2)read("B","sf",side);
      sample([entry,lower],heightPair);sample(outer,heightPair);sample(middle);
      const trace=eg7000?[
      [["T11","T12","T20","T21"],["R4","R4-RX"]],
      [["T09","T10","T17","T18"],["R4","R4-RX"]],
      [["T07","T08","T15","T16"],["R4","R4-RX"]],
      [["T05","T06","T13","T14","M1"],["R3","R3-RX"]],
    ]:[
      [["T9","T10","T3","T4","T-L1"],["R1","R1-RX"]],
      [["T11","T12","T5","T6","T-L2"],["R1","R1-RX"]],
      [["T13","T14","T7","T8","T-L3"],["R2","R2-RX"]],
    ];
      for(const [index,[beams,height]] of trace.entries()){
        sample(beams,height);
        if(shortRead && index===0){
          const now=performance.now();
          assert(beginCardRead(fare,side,"adult",now,"sf","B"));
          associateGateCardRead(fare.read);
          releaseGateCardRead(now+50);
          handleFareClock(now+500);
          assert.equal(fare.errorKind,"unfinished");
          assert.equal(gateAudio().system,null);
        }else if(errorFollower && index===0)read("B",errorFollower);
      }
      const unpaid=creditCount===1 && !errorFollower;
      assert.equal(passenger.noTicket,unpaid || shortRead && !eg7000);
      if(eg7000 && (unpaid || shortRead)){
        assert(rear() && !["tickets-missing","touch-again"].includes(rear()));
        if(shortRead)assert.equal(eg7000MonitorContent(activeLane(),side,"in",performance.now()).art,"touch-again");
        assert.equal(gateAudio().announcements.length,0);
      }
      if(unpaid)assert(activeLane().unpaidAlarm.held);
      assert.equal(gateAudio().system,null);
      if(!errorFollower){
        const colors=verifyTraffic.state().windows;
        if(unpaid && observedEg40Monitor){
          assert.deepEqual(colors,side==="tx"?["blue","red","off","off","red","blue"]:
            ["red","blue","off","off","blue","red"],"Only the two entry-end lamps turn red while the last credit is in use");
          assert(!restingFlapClosed(activeLane(),farPair(side)));
          assert.equal(byId("gate-error").textContent,"エラーなし");
          assert.equal(monitorSensorError(activeLane()),null);
        }else assert(colors.every(color=>color!=="red"));
      }
      if(busySpeaker)playRainbowSound(side);
      const terminal=boundaryBeams.rx;
      sample(eg7000?["T01","T02",terminal,"T11","T12"]:["T15","T16",terminal,"T9","T10"]);
      sample(eg7000?["T09","T10"]:["T11","T12"]);
      assert.equal(fare.credits.length,creditCount-1,"The leading credit must be consumed while the follower is still inside");
      if(unpaid)assert.equal(activeLane().unpaidAlarm.held,false);
      if(eg7000 && (unpaid || shortRead)){
        assert.equal(rear(),shortRead?"touch-again":"tickets-missing");
        assert.equal(gateAudio().system?.kind,"error");
        assert.equal(gateAudio().announcements.length,0,"Only one warning for the following traveler");
      }
      if(unpaid || errorFollower){
        if(busySpeaker)assert(!gateAudio().system && gateAudio().rainbow);
        else assert(gateAudio().system);
        assert(verifyTraffic.state().windows.every(color=>color==="red"));
      }else assert.equal(gateAudio().system,null);
      if(unpaid && observedEg40Monitor){
        assert(restingFlapClosed(activeLane(),farPair(side)));
        assert.equal(flapPositions[farPair(side)].to,1);
        assert(!restingFlapClosed(activeLane(),farPair(oppositeSide(side))));
        assert.match(byId("gate-error").textContent,/無札検知/);
        assert(monitorSensorError(activeLane()));
      }
      if(shortRead){
        assert.equal(fare.errorKind,"unfinished");
      }else if(errorFollower){
        assert.equal(fare.errorKind,"sequence","The leading traveler must not clear the follower's IC error");
        assert.equal(passenger.noTicket,false);
        assert.equal(beginCardRead(fare,"tx","adult",performance.now(),"sequence","B"),false,
          "The leading traveler must not release the follower's repeat-card latch");
      }else if(creditCount===2){
        assert.equal(beginCardRead(fare,"tx","adult",performance.now(),"sequence","B"),false);
      }
      globalThis.unpaidAudio=gateAudio().system?.source;
      sample([terminal,...(eg7000?["T01","T02"]:["T15","T16"])]);
      step([]);
      assert.equal(fare.credits.length,0);
      if(errorFollower && !model.extras.breakthrough_alarm){
        assert.equal(fare.errorKind,errorFollower);
        assert.equal(fare.errorMinimumUntil,performance.now()+2000);
      }else assert.equal(fare.errorKind,null);
      if(busySpeaker){
        const lane=activeLane(),audio=gateAudio();
        assert(lane.unpaidAlarm.breached && !lane.unpaidAlarm.sounded);
        audio.rainbow.source.onended();
        assert.equal(audio.system?.kind,"error","The pending chime survives a quick exit");
        assert(lane.unpaidAlarm.sounded);
        audio.system.source.onended();
        advanceUnpaidAlarm(performance.now()+100);
        assert.equal(audio.system,null,"Do not start a second chime on breakthrough");
        if(shortRead)assert(!lane.unpaidAlarm.announcement);
      }
      globalThis.tailgateAlarm=activeLane().unpaidAlarm;
    }
    runFollowers(2);
    runFollowers(1,"sequence");
    runFollowers(1,"unfinished","tx",true);
    runFollowers(1,null,"tx",true);
    if(observedEg40Monitor){
      runFollowers(1,null,"rx");
      for(const side of ["tx","rx"])for(const error of [null,"unfinished"])runFollowers(1,error,side,false,true);
    }
    runFollowers(1);
  `);
  const breakthroughAlarm=context.runTrafficTest("model.extras.breakthrough_alarm");
  if(breakthroughAlarm){
    assert(context.tailgateAlarm.breached);
    const firstPulse=context.tailgateAlarm.nextAt;
    assert.equal(firstPulse,context.tailgateAlarm.breakthroughAt+1900);
    context.runTrafficTest('startPassenger({keepCredits:true}); verifyTraffic.step([boundaryBeams.tx]); assert(passenger.noTicket);');
    advance(1899);
    assert.equal(context.tailgateAlarm.nextAt,firstPulse);
    advance(1);
    assert.equal(context.tailgateAlarm.nextAt,firstPulse+1900);
    assert.equal(context.unpaidAudio.stopped,true,"The unpaid recording stops before breakthrough starts");
    advance(32300);
    const lastPing=context.runTrafficTest('gateAudio().system.source');
    advance(800);
    assert(context.verifyTraffic.state().alarm);
    assert.equal(context.runTrafficTest('gateAudio().system.source'),lastPing);
    assert(!lastPing.stopped);
    advance(530);
    lastPing.onended();
    assert.equal(context.verifyTraffic.state().noTicket,false);
    assert.equal(context.verifyTraffic.state().alarm,null);
  }else{
    assert.equal(context.tailgateAlarm.silentUntil,context.tailgateAlarm.breakthroughAt+3000);
    advance(2999);
    assert(context.verifyTraffic.state().noTicket);
    advance(1);
    assert.equal(context.verifyTraffic.state().noTicket,false);
  }
  // The owner of a rejected batch can still consume the previous surplus.
  // Exercise actual beam decisions, transport and audio, not a direct counter edit.
  for(const rejected of ["expired","unsupported"])context.runTrafficTest(`
    const {fixture,full,step}=verifyTraffic;
    fixture();
    const lane=activeLane(),now=performance.now();
    const rejectedType=${JSON.stringify(rejected)};
    fare.side="tx";
    const credit=Object.assign(addFareCredit(fare,"adult","ICカード"),{side:"tx"});
    markFareSurplus(fare);
    const bad=lane.ticketHandler={owner:passenger.magneticOwner,side:"tx",phase:"reading",
      media:{type:rejectedType,kind:"adult",count:1}};
    magneticReadResult(lane,bad,now);
    advanceMagneticHandlers(bad.readyAt,[lane]);
    assert.equal(bad.phase,"ready");
    assert(!gateAudio(lane).system);
    full();
    assert.equal(fare.credits[0],credit);
    assert(!gateAudio(lane).system);
    assert(!lane.unpaidAlarm);
    step([boundaryBeams.rx]);
    step([]);
    assert.equal(fare.credits.length,0);
    assert.equal(bad.phase,"ready");
    assert.equal(lane.ticketOutlets.tx,bad);
    assert.equal(gateAudio(lane).system?.kind,"error");
    assert.equal(windowIndicator(fare,"tx","window-led-low",now),"red");
    assert.equal(windowIndicator(fare,"tx","window-led-high",now),"red");
    assert(!lane.unpaidAlarm);
    assert(removeReadyMagneticFromOutlet(lane,bad));
    gateAudio(lane).system.source.onended();
    const voice=rejectedType==="unsupported"?"ticket-unsupported-announcement":
      stationUseShinkansen?"staff-announcement":undefined;
    if(voice)assert(gateAudio(lane).announcements.some(item=>item.kind===voice));
    else {
      assert(!recordings["staff-announcement"] && !recordings["ticket-staff-announcement"]);
      assert.equal(gateAudio(lane).announcements.length,0);
    }
    advanceSystemAnnouncement(lane,now+499);
    assert(!gateAudio(lane).system);
    advanceSystemAnnouncement(lane,now+500);
    assert.equal(gateAudio(lane).system?.kind,voice);
    handleFareClock(now+1999);
    assert.equal(fare.errorKind,bad.errorKind);
    assert(restingFlapClosed(lane,farPair("tx")));
    handleFareClock(now+2000);
    assert.equal(fare.errorKind,null);
    fixture();
  `);
  context.runTrafficTest(`
    for(const from of laneSides){
      const to=oppositeSide(from),boundary=boundaryBeams[to],inner=lowerPassageBeams[to];
      const state=newPassage();
      const step=(...ids)=>samplePassage(state,new Set(ids),{tx:[],rx:[]},"and");
      // An unaccompanied inner shadow is not an exit.
      assert.equal(step(inner).length,0);
      step(boundaryBeams[from],lowerPassageBeams[from]);
      step(...trackingWindows.slice(9,12));
      step(boundary,inner);
      for(let i=0;i<24;i++){
        assert(!step(inner).some(event=>event.type==="leave"));
        assert.equal(state.side,from);
      }
      const departure=step().filter(event=>event.type==="leave");
      assert.equal(departure.length,1,"The trailing suitcase wheel leaves on the last clear frame");
      assert.equal(departure[0].exitSide,to);
      assert.equal(departure[0].beam,inner);
      assert.equal(state.side,null);
      assert.equal(step().length,0);
      // A reversal away from the end must discard that evidence.
      step(boundaryBeams[from],lowerPassageBeams[from]);
      step(...trackingWindows.slice(9,12));
      step(boundary,inner);
      step(inner);
      step(...trackingWindows.slice(9,12));
      assert(!step().some(event=>event.type==="leave"));
    }
  `);
  // Single travelers must retain the warning after an unauthorized exit too.
  for(const side of ["tx","rx"]){
    for(const fareError of [false,true]){
      context.runTrafficTest(`
        const eg7000=model.extras.source_revision===26;
        const outer=eg7000?["T20","T21"]:["T3","T4"];
        verifyTraffic.fixture();
        byId("passenger-entry").value=${JSON.stringify(side)};
        startPassenger();
        const from=${JSON.stringify(side)},to=from==="tx"?"rx":"tx";
        const near=eg7000?(from==="tx"?"R5":"R1"):(from==="tx"?"R1":"R3");
        if(${fareError})verifyTraffic.read("A","sequence",from);
        verifyTraffic.step([boundaryBeams[from],lowerPassageBeams[from]],[near,near+"-RX"]);
        verifyTraffic.step(from==="tx"?outer:(eg7000?["T04","T05"]:["T13","T14"]));
        verifyTraffic.step([fareCheckBeams[from]]);
        assert.equal(passenger.noTicket,${!fareError});
        verifyTraffic.step([boundaryBeams[to]]);
        verifyTraffic.step([]);
        assert(passenger.completed);
        assert(activeLane().unpaidAlarm?.breached,"A single unpaid or rejected traveler retains the warning on exit");
        assert.equal(passenger.noTicket,${!fareError},"A fare-error breakthrough does not become a no-ticket classification");
        globalThis.singleAlarm=activeLane().unpaidAlarm;
      `);
      if(breakthroughAlarm){
        assert.equal(context.singleAlarm.nextAt,context.singleAlarm.breakthroughAt+1900);
        advance(35000);
        context.runTrafficTest('gateAudio().system.source.onended()');
        assert.equal(context.verifyTraffic.state().alarm,null);
        assert.equal(context.verifyTraffic.state().noTicket,false);
      }else{
        const duration=fareError?2000:3000;
        assert.equal(context.singleAlarm.silentUntil,context.singleAlarm.breakthroughAt+duration);
        assert(!Number.isFinite(context.singleAlarm.nextAt),"EG40は次の突破警報を予約しない");
        advance(duration-1);
        assert(context.verifyTraffic.state().alarm);
        advance(1);
        assert.equal(context.verifyTraffic.state().alarm,null);
      }
    }
    context.runTrafficTest(`
      const eg7000=model.extras.source_revision===26;
      verifyTraffic.fixture();
      byId("passenger-entry").value=${JSON.stringify(side)};startPassenger();
      const near=eg7000?(${JSON.stringify(side)}==="tx"?"R5":"R1"):(${JSON.stringify(side)}==="tx"?"R1":"R3");
      verifyTraffic.step([boundaryBeams[${JSON.stringify(side)}],lowerPassageBeams[${JSON.stringify(side)}]],[near,near+"-RX"]);
      verifyTraffic.step([fareCheckBeams[${JSON.stringify(side)}]]);
      verifyTraffic.step([boundaryBeams[${JSON.stringify(side)}]]);
      verifyTraffic.step([]);
      assert.equal(activeLane().unpaidAlarm,null,"Retreating through the entry must clear the error without breakthrough");
      assert.equal(passenger.noTicket,false);
    `);
  }
  if(context.runTrafficTest("Boolean(model.extras.admission_return_sensor)")){
    context.runTrafficTest(`
      const count=()=>simulationLog.filter(event=>event.message==="入場券処理後の引き返し").length;
      const begin=type=>{
        verifyTraffic.fixture();
        const lane=activeLane();
        const ticket={side:"tx",phase:"reading",media:{type,kind:"adult",count:1}};
        lane.ticketHandler=ticket;
        magneticReadResult(lane,ticket,performance.now());
        assert.equal(fare.credits[0].ticketType,type);
        lane.ticketHandler=null;
        verifyTraffic.step(["F1R","F2R","T24","T23"]);
      };
      const nearOutside=["T23","T22"], nearInside=["T21","T20"], deep=["T18","T17"];
      const before=count();
      begin("admission");
      verifyTraffic.step(nearOutside);
      assert.equal(count(),before);
      verifyTraffic.step(nearInside);
      verifyTraffic.step(deep);
      assert.equal(count(),before,"Normal entry does not trigger an alert");
      verifyTraffic.step(nearInside);
      assert.equal(count(),before,"A retreat which is still beyond R5 does not trigger");
      verifyTraffic.step(nearOutside);
      assert.equal(count(),before+1);
      assert(gateAudio().rainbow);
      verifyTraffic.step(nearOutside);
      assert.equal(count(),before+1);
      begin("single");
      verifyTraffic.step(nearOutside);verifyTraffic.step(nearInside);verifyTraffic.step(deep);
      verifyTraffic.step(nearInside);verifyTraffic.step(nearOutside);
      assert.equal(count(),before+1,"Ordinary railway tickets do not trigger the admission-ticket alert");
    `);
    for(const side of ["tx","rx"]){
      context.runTrafficTest(`
        const from=${JSON.stringify(side)}, to=from==="tx"?"rx":"tx";
        const mirror=id=>{
          if(from==="tx")return id;
          if(id.startsWith("T"))return "T"+String(25-Number(id.slice(1))).padStart(2,"0");
          if(id.startsWith("M"))return id==="M1"?"M2":"M1";
          return id.slice(0,-1)+(id.endsWith("L")?"R":"L");
        };
        // The capture predates the correction of the flap-sensor labels.
        const currentId=id=>id.replace(/^F([1-4])/,(_,n)=>"F"+({1:2,2:1,3:4,4:3}[n]));
        const step=(beams,height)=>verifyTraffic.step(beams.map(id=>mirror(currentId(id))),height);
        verifyTraffic.fixture();
        byId("passenger-entry").value=from;
        startPassenger();
        step(["F2R"]);
        step(["F1R","F3R","T22","T23"]);
        for(let index=22;index>=14;index--){
          step(["T"+index,"T"+(index-1)]);
        }
        step(["T15","T14","T13","M1"],["R3"]);
        step(["T15","T14","T13","M1"],["R3","R3-RX"]);
        assert(passenger.noTicket);
        assert(gateAudio().rainbow,"The log begins with rainbow audio before the no-ticket warning");
        finishRainbowSound();
        assert(activeLane().unpaidAlarm.sounded);
        step(["T13","T12","M1","M2"]);
        for(let index=12;index>=5;index--){
          step(["T"+String(index).padStart(2,"0"),"T"+String(index-1).padStart(2,"0")]);
        }
        // Replay the exit order in the log, including T01 and F2L clearing before F4L.
        step(["T04","T03","T02","F1L","F3L"]);
        step(["T03","T02","T01","F1L","F3L","F4L"]);
        step(["T02","T01","F1L","F2L","F3L","F4L"]);
        step(["T02","T01","F2L","F3L","F4L"]);
        step(["T02","T01","F2L","F4L"]);
        step(["T01","F2L","F4L"]);
        step(["T01","F4L"]);
        step(["F4L"]);
        assert.equal(passage.side,from,"An exit sensor is still shaded");
        assert(!activeLane().unpaidAlarm.breached);
        step([]);
        assert.equal(passage.side,null,"The outer flap beam can be the last to clear");
        assert(passenger.completed);
        const exit=simulationLog.findLast(event=>event.category==="通路" && event.message==="通過");
        assert.equal(exit.details.exitSide,to);
        assert.equal(exit.details.beam,mirror(currentId("F4L")));
        globalThis.loggedPassageAlarm=activeLane().unpaidAlarm;
        assert(loggedPassageAlarm.breached);
      `);
      assert.equal(context.loggedPassageAlarm.nextAt,context.loggedPassageAlarm.breakthroughAt+1900);
      advance(35000);
      context.runTrafficTest('gateAudio().system.source.onended()');
      assert.equal(context.verifyTraffic.state().alarm,null);
      assert.equal(context.verifyTraffic.state().noTicket,false);
      context.runTrafficTest('assert.equal(byId("gate-error").textContent,"エラーなし");');
    }
    console.log("EG-7000の突破警報が即時に始まり、1.9秒周期で鳴り、35秒の目安を過ぎても最後のピンポンが終わるまで解除されないことを確認");
  }else{
    context.runTrafficTest(`
      verifyTraffic.fixture();
      const step=verifyTraffic.step;
      const lane=activeLane();
      const before=simulationLog.filter(event=>event.message==="入場券処理後の引き返し").length;
      const admission={side:"tx",phase:"reading",media:{type:"admission",kind:"adult",count:1}};
      magneticReadResult(lane,admission,performance.now());
      assert.equal(fare.credits[0].display,"入場券");
      step([boundaryBeams.tx,lowerPassageBeams.tx]);
      step(["T3","T4"]);step(["T6","T7"]);step(["T3","T4"]);
      step([boundaryBeams.tx]);step([]);
      assert.equal(simulationLog.filter(event=>event.message==="入場券処理後の引き返し").length,before);
      assert.equal(gateAudio().rainbow,null);
      verifyTraffic.fixture();
      const pass=(side,entry,exit,window,outerHeight,far,returning=false)=>{
        const [a,b]=entry,[c,d]=exit;
        step([a,b],[outerHeight,outerHeight+"-RX"]);
        const id=passage.traveler.id;
        step([fareCheckBeams[side]]);
        assert(passenger.noTicket);
        assert.equal(activeLane().unpaidAlarm.side,"rx","戻った方向に無札を出さない");
        assert(restingFlapClosed(lane,farPair("rx")) && !restingFlapClosed(lane,farPair("tx")));
        step([c,d,window]);
        step([c,d]);
        step([d]);
        assert.equal(passage.side,side,"Continue following while F3 is shaded");
        step([]);
        assert.equal(passage.side,null,"F3 last to clear must release the completed track");
        if(returning)assert(!passenger.noTicket && !activeLane().unpaidAlarm,"元の側へ退出すると異常表示を解除する");
        else assert(passenger.noTicket && activeLane().unpaidAlarm?.silentUntil>performance.now(),
          "突破しても引き返さなければEG40の異常表示は3秒残る");
        const leave=simulationLog.findLast(event=>event.category==="通路" && event.message===(returning?"引き返し":"通過"));
        assert.equal(leave.details.exitSide,far);
        assert.equal(leave.details.beam,d);
        return id;
      };
      const first=pass("rx",["F1L","F3L"],["F1R","F3R"],"T1","R3","tx");
      const next=pass("tx",["F1R","F3R"],["F1L","F3L"],"T16","R1","rx",true);
      assert.notEqual(first,next,"Walking back in starts a distinct sensor track");
      assert(chooseLane(activeLaneIndex-1,true),"A completed track must not lock lane changes");
    `);
    console.log("EG40でログのようにF3が最後に透光しても、両方向で退出・再進入・通路の切り替えが可能");
  }
  context.runTrafficTest(`
    const {fixture,step,full}=verifyTraffic;
    function playWarning(){
      full();
      assert.equal(gateAudio().system?.kind,"error");
      return gateAudio().system.source;
    }
    globalThis.unpaidVoiceTest={
      start(bilingual=false){
        fixture();
        if(bilingual)recordings["unpaid-announcement-en"]=recordings["unpaid-announcement"];
        else delete recordings["unpaid-announcement-en"];
        playWarning().onended();
      },
      end(){gateAudio().system.source.onended();},
      retreat(){step([boundaryBeams.tx]);step([]);},
      reset(){resetGateLane(activeLane(),"試験");},
      kind(){return gateAudio().system?.kind??null;},
      buffer(){return gateAudio().system?.source.buffer;},
    };
  `);
  const voice=context.unpaidVoiceTest;
  const gap=(ms,kind)=>{
    assert.equal(voice.kind(),null);
    advance(ms-1);
    assert.equal(voice.kind(),null);
    advance(1);
    assert.equal(voice.kind(),kind);
  };
  voice.start();
  gap(500,"unpaid-announcement");
  assertRecording(voice.buffer(),context.runTrafficTest("model.extras.station_shinkansen")?"shinkansen/unpaid.wav":"eg40/announcement_clean_mono.wav");
  voice.end();
  gap(context.runTrafficTest("model.extras.station_shinkansen")?5000:3000,"unpaid-announcement");
  voice.end();
  voice.retreat();
  advance(3000);
  assert.equal(voice.kind(),null,"Leaving during the repeat gap cancels the announcement");

  voice.start(true);
  gap(500,"unpaid-announcement");
  voice.end();
  gap(500,"unpaid-announcement-en");
  voice.end();
  gap(context.runTrafficTest("model.extras.station_shinkansen")?5000:3000,"unpaid-announcement");
  voice.retreat();
  voice.end();
  advance(500);
  assert.equal(voice.kind(),null,"Leaving during Japanese suppresses the next English clip");

  voice.start();
  voice.retreat();
  advance(500);
  assert.equal(voice.kind(),null,"Leaving during the first gap cancels the first announcement");

  voice.start();
  voice.reset();
  advance(500);
  assert.notEqual(voice.kind(),"unpaid-announcement","Reset cancels a pending no-ticket announcement");
  advance(2100);
  context.runTrafficTest(`
    const {fixture,step,full}=verifyTraffic;
    const playWarning=()=>{full();assert.equal(gateAudio().system?.kind,"error");return gateAudio().system.source;};
    fixture();
    const exited=playWarning();
    step([boundaryBeams.tx]);step([]);
    exited.onended();
    assert.equal(gateAudio().system,null,"No announcement starts after the traveler leaves");

    fixture();
    startFareError(fare,"tx","unfinished",performance.now());
    assert.equal(gateAudio().system,null,"An unfinished read without a passage decision remains quiet at the gate speaker");
    playWarning().onended();
    assert.equal(activeLane().unpaidAlarm.announcement,undefined,"An unfinished read must not queue the ordinary announcement");

    fixture();
    const cabinet=activeLane().faceData[activeLane().readerSides.entry].cabinet;
    const icOnly=cabinet.icOnly;
    cabinet.icOnly=true;
    playWarning().onended();
    assert.equal(activeLane().unpaidAlarm.announcement,undefined,"An IC-only reader should not ask for a magnetic ticket");
    cabinet.icOnly=icOnly;

    fixture();
    if(model.extras.source_revision!==26){
      step(["F1L"]);step(["F1L","T16"]);step(["F1L","T16","T15"]);step(["F1L","T15"]);
      assert.equal(liveSensorTravelers().length,1,"A short split at the entrance must not create a second traveler");
    }
    fixture();
    const now=performance.now();
    step([boundaryBeams.tx,lowerPassageBeams.tx]);
    step([fareCheckBeams.tx]);
    addFareCredit(fare,"adult","ICカード");fare.side="tx";
    startFareError(fare,"tx","magnetic-sequence",now);
    fare.magneticErrorTicket={owner:passenger.magneticOwner,phase:"taken"};
    assert(fareOccupied());
    processSensorFrame(new Set(),new Map(),now);
    recoverUnobservedPassage(now+trackingClearMs-1);
    assert(fareOccupied());
    recoverUnobservedPassage(now+trackingClearMs);
    assert.equal(passage.side,null);
    assert.equal(fare.credits.length,1,"Lost track cleanup cannot count a passage or charge a credit");
    handleFareClock(now+2000);
    assert.equal(fare.errorKind,null);
    handleFareClock(now+trackingClearMs+surplusTimeoutMs);
    assert.equal(fare.credits.length,0);
  `);
  context.runTrafficTest(`
    stopPassenger();
    const cabinets=standardPair("dual",0);
    cabinets[1].offset=cabinetWidth+wideClearance;
    assert(commitLayoutProject({cabinets,settings:{}}));
    chooseLane(0);
    const lane=activeLane();
    assert(lane.nativeWide);
    for(const side of laneSides){
      const dir=side==="tx"?1:-1,other=oppositeSide(side);
      const extra=widePassageSensors.find(b=>Math.sign(b.start[0])===-dir).id;
      assert(lowerTrackingBeams.has(extra) && terminalBeams[other].includes(extra));
      lane.mode=laneMode="both";
      byId("passenger-entry").value=side;
      startPassenger();
      let previous=new Set(),leave=null;
      for(let n=0;n<500;n++){
        passenger.x=(.72-n*.003)*dir;
        passenger.moving=true;
        advancePassengerGait(passenger,.003,.05);
        const time=performance.now()+n*50;
        updateSimulation(false,time);
        advanceUnpaidAlarm(time);
        advanceFlaps(time);
        if(previous.has(extra) && !blockedThrough.size && n>250){
          assert(!passage.side && !liveSensorTravelers().length,"No delayed track at the wide exit");
          assert(lane.unpaidAlarm?.breached,"The wide exit completed even at a very low speed");
          leave=time;
          break;
        }
        previous=blockedThrough;
      }
      assert(leave,"The simulated body really interrupted the extra beam");
      stopPassenger();
      lane.unpaidAlarm=null;
      startPassenger();
      const step=beams=>processSensorFrame(new Set(beams),new Map(),performance.now());
      const outer=widePassageSensors.find(b=>Math.sign(b.start[0])===dir).id;
      step([outer]);
      assert(!passage.side,"An isolated outer beam cannot create an arriving passenger");
      step([outer,boundaryBeams[side],lowerPassageBeams[side]]);
      startFareError(fare,side,"sequence",performance.now());
      fare.errorTrack=passage.traveler.id;
      step([outer]);
      assert.equal(passage.side,side);
      step([]);
      assert.equal(passage.side,null);
      assert(!lane.unpaidAlarm?.breached,"Turning back cannot register a breakthrough");
      assert(!fare.errorKind || fare.errorTravelerLeft,"The error receives the departure immediately");
      stopPassenger();
    }
    const pair="tx-end",motion=flapPositions[pair],leaf=movingFlaps.find(f=>f.wide && f.side==="tx" && f.pair===pair);
    const p={height:1.7*stationMeters,facing:Math.PI/2};
    Object.assign(motion,newFlapMotion(.42));
    const pose=laneLeafPose(lane,leaf,motion);
    const x=pose.x+pose.dx*.84,z=pose.z+pose.dz*.84;
    assert(laneFlapBlocksSegment(lane,{x:x-.02,z},{x:x+.02,z}));
    assert(!laneFlapBlocksSegment(lane,{x:pose.x-.02,z:0},{x:pose.x+.02,z:0}));
    const sweep=(from,to)=>laneFlapStepFraction(lane,from,to,.04,p,null);
    assert.equal(sweep({x:pose.x-.02,z:0},{x:pose.x+.02,z:0}),1);
    assert(sweep({x:x-.03,z},{x,z})<1);
    assert(sweep({x,z:z+.03},{x,z:z-.03})<1,"Moving sideways into a tilted leaf contacts it");
    assert(sweep({x:x-.02,z:z+.02},{x:x+.02,z:z-.02})<1,"A diagonal path uses both coordinates");
    assert.equal(sweep({x:x+.01,z},{x:x+.04,z}),1,"Stepping away must not add load");
    advanceFlapFlex(lane,motion,100);
    assert(motion.flex.tx && !motion.flex.rx);
    commandFlap(motion,1);
    for(let at=140;at<=1440;at+=40){advanceFlapMotor(motion,at);advanceFlapFlex(lane,motion,at);}
    assert.equal(motion.value,1);
    assert.equal(motion.flex.tx,0,"A previous contact cannot keep a flap half-open");
    assert(Math.abs(laneLeafPose(lane,leaf,motion).dx)<1e-8);
    commandFlap(motion,0);
    for(let at=1480;at<=2480;at+=40){advanceFlapMotor(motion,at);advanceFlapFlex(lane,motion,at);}
    assert.equal(motion.value,0);
    assert(Math.abs(laneLeafPose(lane,leaf,motion).dz)<1e-8);
    assert.equal(sweep({x:x-.03,z},{x:x+.03,z}),1,"A stowed flap cannot block the old path");
  `);
  console.log("通常無札の案内間隔、日英の切替、日本語のみの繰り返し、退出・リセット時の停止を確認");
};
