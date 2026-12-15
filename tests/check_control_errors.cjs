module.exports=({context,assert,assertRecording,advance})=>{
 const family=process.env.GATE_MODEL==="eg7000" || process.env.GATE_MODEL==="eg30";
 context.assert=assert;
 context.runTrafficTest(`
   if(shinkansenOperator){
     const card={balance:1800,balanceMode:"normal",inside:false,conventionalInside:true};
     assert.equal(evaluateShinkansenIC(card,"tx","adult",false,1700).response,"missing-shinkansen");
     card.shinkansenProduct=shinkansenOperator==="east"?"go":"ex";
     const entry=evaluateShinkansenIC(card,"tx","adult",true,1700);
     assert.equal(entry.debit,testFares.adult);
     card.balance-=entry.debit;
     card.inside=true;
     card.shinkansenEntryProduct=entry.product;
     card.shinkansenProduct="none";
     const exit=evaluateShinkansenIC(card,"rx","adult",true,1700);
     assert.equal(exit.response,shinkansenOperator==="east"?"balance":"sf");
     card.balance=1700;
     assert.equal(evaluateShinkansenIC(card,"rx","adult",true,1700).debit,shinkansenOperator==="east"?1700:0);
     if(shinkansenOperator==="east"){
       card.shinkansenEntryProduct="eticket";
       assert.equal(evaluateShinkansenIC(card,"rx","adult",false,1700).debit,0);
     }else{
       card.shinkansenEntryProduct="go";
       assert.equal(evaluateShinkansenIC(card,"rx","adult",false,1700).response,"missing-shinkansen");
     }
   }
 `);
 context.runTrafficTest(`
  function fixture(side){
   stopPassenger();chooseLane(layoutLanes.length-1);laneMode=activeLane().mode="both";
   activeLane().reset=null;activeLane().ticketHandler=null;byId("passenger-entry").value=side;
   if(shinkansenOperator){
    for(const card of Object.values(cards)){
     card.shinkansenProduct="frex";card.shinkansenEntryProduct=null;
    }
   }
   byId("height-rule").value="and";startPassenger();stopGateAudio(activeLane());prepareChime();
  }
  function frame(ids,height=[]){
   blockedThrough=new Set(ids);
   processSensorFrame(blockedThrough,new Map(height.map(id=>[id,{state:"detected"}])),performance.now());
  }
  function read(side,response){
   assert(beginCardRead(fare,side,"adult",performance.now(),response==="unfinished"?"sf":response,"A"));
   if(response==="unfinished"){
    fare.read.trackId=readerTrackedTraveler(side)?.id??null;
    releaseGateCardRead(performance.now()+50);
   }
   else fare.read.trackId=readerTrackedTraveler(side)?.id??null;
  }
  const result=()=>({kind:fare.errorKind,until:fare.errorMinimumUntil,noTicket:passenger.noTicket,
    pending:fare.errorSoundPending,track:fare.errorTrack,sound:gateAudio().system?.kind,
    electronic:[...gateSoundOutput(activeLane(),"ic").sources].filter(source=>source.buffer.sampleRate===touchSampleRate &&
      source.buffer.samples.length===282*touchSamplesPerMs).length,
    monitor:byId("gate-error").textContent,ic:operationIndicator(byId("passenger-entry").value,"ic",performance.now())});
  globalThis.errorTest={fixture,frame,read,result,
   predecessor(){return addFareCredit(fare,"adult","ICカード");},
   predecessorExits(credit){
    consumeFareCredit(fare,credit,performance.now());
    handleFareClock(performance.now());
   },
   enter(side){frame([boundaryBeams[side],lowerPassageBeams[side]]);},
   retreat(side){frame([boundaryBeams[side]]);frame([]);},
   decide(side){
    const eg=model.extras.source_revision===26,r=eg?(side==="tx"?"R5":"R1"):(side==="tx"?"R1":"R3"),h=[r,r+"-RX"];
    frame([boundaryBeams[side],lowerPassageBeams[side]],h);
    frame(eg?(side==="tx"?["T20","T21"]:["T04","T05"]):(side==="tx"?["T3","T4"]:["T13","T14"]),h);
    frame([fareCheckBeams[side]],h);
   }};
  if(typeof eg40Buttons!=="undefined"){
   for(const side of laneSides){
    for(const mode of ["both",side==="tx"?"entry":"exit"]){
     fixture(side);
     const lane=activeLane(),now=performance.now(),end=now+fareFlapCloseMs;
     lane.mode=mode;
     fare.side=side;
     const child=addFareCredit(fare,"child","きっぷ");
     assert(operatingRoofLamp(side,"top-white",now));
     consumeFareCredit(fare,child,now);
     assert.equal(eg40MonitorContent(lane,side,now),null);
     assert.equal(operatingWindowIndicator(lane,side,"window-led-low",now),"off");
     assert.equal(operatingRoofLamp(side,"top-white",end-1),mode!=="both");
     assert(!operatingRoofLamp(oppositeSide(side),"top-white",now));
     advanceFare(fare,end,true);
     assert.equal(operatingRoofLamp(side,"top-white",end),mode!=="both");
     advanceFare(fare,end+1,false);
     assert(!operatingRoofLamp(side,"top-white",end+1));
     assert.equal(restingFlapClosed(lane,farPair(side)),mode!=="both");
     consumeFareCredit(fare,addFareCredit(fare,"child","ICカード"),end+2);
     addFareCredit(fare,"adult","ICカード");
     assert(!operatingRoofLamp(side,"top-white",end+3));
    }
   }
   fixture("tx");
   const buttons=eg40Buttons.filter(button=>button.type==="reset" && button.position==="rest");
   for(const side of laneSides){
    const pair=buttons.filter(button=>button.side===side);
    assert.equal(pair.length,2);
    assert(pair[0].accessor.min[0]*pair[1].accessor.min[0]<0);
   }
   const picks=[];drawEg40Buttons(performance.now(),picks);
   const reset=picks.find(pick=>pick.type==="reset" && pick.lane===activeLane() && pick.key.endsWith("-outlet"));
   assert(reset);
   assert(picks.some(pick=>pick.lane===reset.lane && pick.key===reset.key.replace("-outlet","-inlet")));
   assert(!picks.some(pick=>pick.type==="reset" && physicalCabinets.some(cabinet=>
     ["aux","secondary"].includes(cabinet.role) && pick.key.startsWith(cabinet.id+"-"))));
   const lane=activeLane(), state=lane.fare, now=performance.now();
   const lead=addFareCredit(state,"adult","ICカード");state.side="tx";
   addFareCredit(state,"child","きっぷ");
   startFareError(state,"tx","balance",now);
   assert.equal(eg40MonitorContent(lane,"tx",now).title,"通行可");
   assert.equal(eg40MonitorContent(lane,"rx",now),null);
   consumeFareCredit(state,lead,now);
   assert.equal(eg40MonitorContent(lane,"tx",now+49),null);
   assert.equal(eg40MonitorContent(lane,"tx",now+50).title,"こども");
   consumeFareCredit(state,state.credits[0],now+51);
   assert.equal(eg40MonitorContent(lane,"tx",now+101).title,"残高不足");
   clearFareError(state);
   lane.unpaidAlarm={side:"tx",entrySide:"tx",kind:"no-ticket",track:{credit:null}};
   assert.equal(eg40MonitorContent(lane,"tx",now+102).title,"乗車券を確認");
   addFareCredit(state,"adult","ICカード");state.side="rx";
   assert.equal(eg40MonitorContent(lane,"tx",now+102),null);
   state.credits.length=0;
   pressEg40Button(reset);
   assert(activeLane().reset);
   assert.equal(eg40CreditScreens.length,2);
  }
  if(typeof eg7000MonitorContent!=="undefined"){
   for(const side of laneSides){
    fixture(side);
    const lane=activeLane(), opposite=oppositeSide(side), now=performance.now();
    let clock=now;
    const screen=(position,face=side)=>eg7000MonitorContent(lane,face,position,clock)?.art??null;
    const laneType=byId("station-gate-type");
    const previousLaneType=laneType.value;
    lane.ticketOutlets={};
    assert.deepEqual(passengerScreens.filter(item=>item.side===side).map(item=>item.position),["in","out"]);
    assert.equal(screen("out"),null);
    laneType.value="direct";
    assert.equal(screen("in"),"insert-fare-and-express");
    laneType.value="transfer";
    assert.equal(screen("in"),"insert-all");
    laneType.value="direct";

    read(side,"sf");
    assert.equal(screen("in"),"insert-fare-and-express","IC keeps the standby display while reading");
    assert.equal(screen("out"),null);
    handleFareClock(now+150);
    assert.equal(screen("in"),"advance");
    assert.equal(screen("out"),"balance-only");
    assert.equal(screen("out",opposite),null);
    const result=eg7000MonitorContent(lane,side,"out",now);
    assert.match(result.balance,/^[0-9]+$/);
    const svg=eg7000LcdMarkup(result);
    assert.match(svg,/#b7e4ed/);
    assert.match(svg,/class="ink"/);
    assert(!svg.includes("undefined"));

    for(const art of ["take-ticket","take-and-check","take-receipt","ic-only"]){
      const markup=eg7000LcdMarkup({art});
      const ids=new Set([...markup.matchAll(/ id="([^"]+)"/g)].map(match=>match[1]));
      for(const [,id] of markup.matchAll(/(?:href="#|url\\(#)([a-z0-9.-]+)/g))
        assert(ids.has(id),art+" missing "+id);
      assert.equal((markup.match(/data-part="monitor-glass"/g)??[]).length,1);
      assert(art==="ic-only"?ids.has("ic-reader"):ids.has("pickup-gate-lamps"));
      assert(!markup.includes("<image") && !markup.includes("undefined"));
    }

    const track=newSensorTraveler(newPassage());
    track.session.side=side;
    track.credit=fare.credits[0];
    passage.traffic={tracks:[track]};
    const beam=passageStations.get(decisionBeams[side]), dir=side==="tx"?1:-1;
    track.session.position={frontX:beam+dir*.08};
    assert.equal(screen("in"),"advance");
    track.session.position.frontX=beam-dir*.02;
    track.session.decided=true;
    assert.equal(screen("in"),"advance","Free passage keeps the entrance instruction");
    track.session.paid=true;
    assert.equal(screen("in"),"insert-fare-and-express");
    assert.equal(screen("out"),"balance-only");
    const lead=track.credit;
    const next=addFareCredit(fare,"child","きっぷ");
    next.ticketType="pass";
    consumeFareCredit(fare,lead,now);
    assert.equal(screen("in"),"take-ticket");
    assert.equal(screen("out"),null);
    assert.equal(eg7000MonitorContent(lane,side,"out",now+49),null);
    clock=now+50;
    assert.equal(screen("out"),side==="rx"?"thank-you":null);
    assert(!operatingRoofLamp(side,"top-white",now+399));
    assert.equal(operatingWindowIndicator(lane,side,"window-led-low",now),"blue");

    lane.mode=side==="tx"?"entry":"exit";
    assert.equal(fare.credits.length,1);
    assert.equal(screen("in"),"take-ticket");
    assert.equal(screen("out"),side==="rx"?"thank-you":null,"A debit advances ticket information in both modes");
    assert(operatingRoofLamp(side,"top-white",now+400));
    assert.equal(operatingWindowIndicator(lane,side,"window-led-low",now),"blue");
    const fresh=addFareCredit(fare,"adult","ICカード");
    assert.equal(screen("in"),"take-ticket","A later IC does not replace the current ticket information");
    assert(shinkansenVisibleCredits(fare,lane.mode).includes(fresh));
    lane.mode="both";
    consumeFareCredit(fare,next,now+1);
    consumeFareCredit(fare,fresh,now+2);
    assert.equal(screen("in"),"insert-fare-and-express");
    assert.equal(screen("out"),null,"Dual operation extinguishes the result immediately");
    assert.equal(operatingRoofLamp(side,"top-white",now),false);
    assert.equal(operatingWindowIndicator(lane,side,"window-led-low",now),"off");

    laneType.value="transfer";
    const product=shinkansenOperator==="east"?"eticket":"ex";
    const previous=addFareCredit(fare,"adult","ICカード");
    Object.assign(previous,{transfer:true,side});
    applyShinkansenCredit(previous,{product,debit:0},{balance:1534},null,now);
    assert.equal(screen("out"),"balance-ticketless");
    assert.equal(eg7000MonitorContent(lane,side,"out",now).balance,"1534");
    if(side==="rx"){
      assert.equal(eg7000CreditContent({ticketType:"single",transfer:true},side),null);
      assert.equal(eg7000CreditContent({transfer:true},side).art,"ic-result");
    }
    lane.mode=side==="tx"?"entry":"exit";
    consumeFareCredit(fare,previous,now+3);
    const retained=fare.closeAt;
    assert.equal(screen("out"),"balance-ticketless");
    const media={type:"pass",kind:"adult",count:1,entry:side==="rx"?{}:null};
    const ticket=lane.ticketHandler={phase:"reading",side,media};
    track.credit=null;
    requestUnpaidAlarm({side,traveler:track},now+4);
    assert.equal(screen("in"),"processing");
    assert.equal(screen("out"),"balance-ticketless","Provisional closure retains the previous result");
    handleFareClock(retained+1);
    assert.equal(screen("out"),"balance-ticketless","The previous timer cannot blank a new read");
    lane.returnTicketGate=true;
    const motor=laneFlapMotion(lane)[farPair(side)];
    commandFlap(motor,1,true);
    magneticReadResult(lane,ticket,now+10);
    assert.equal(eg7000MonitorContent(lane,side,"out",now+59),null);
    clock=now+60;
    lane.unpaidAlarm=null;
    track.violation=null;
    lane.mode="both";
    assert.equal(screen("in"),"processing","A paid track already beyond the entrance is still waiting for pickup");
    assert.equal(screen("out"),"ticket-1");
    track.credit=ticket.credit;
    track.session.paid=false;
    assert.equal(screen("in"),"take-ticket");
    track.session.paid=true;
    assert.equal(screen("in"),"processing");
    assert.equal(screen("out"),"ticket-1");
    advanceMagneticHandlers(ticket.readyAt,[lane]);
    assert.equal(lane.ticketOutlets[side],ticket);
    assert(!canRead(side) && ticketShutterClosed(lane,side));
    assert(removeReadyMagneticFromOutlet(lane,ticket));
    commandFlap(motor,0);
    assert(!restingFlapClosed(lane,farPair(side)));
    assert(!canRead(side) && ticketShutterClosed(lane,side),"Pickup initiates opening but does not unlock the reader");
    assert.equal(screen("in"),"processing");
    for(let frame=0;frame<120 && motor.value;frame++){
      assert(!canRead(side) && ticketShutterClosed(lane,side));
      advanceFlapMotor(motor,ticket.readyAt+frame*16);
    }
    assert.equal(motor.value,0);
    assert(canRead(side) && !ticketShutterClosed(lane,side));
    assert.equal(screen("in"),"insert-all");
    lane.returnTicketGate=false;
    laneType.value="direct";
    assert.equal(screen("out"),"ticket-1","Removing the paper leaves the returned count on the LCD");
    consumeFareCredit(fare,ticket.credit,now+11,lane.mode);
    assert.equal(screen("out"),null);
    if(side==="rx"){
      const collect=lane.ticketHandler={phase:"reading",side,media:{type:"single",count:1,kind:"adult",entry:{}}};
      magneticReadResult(lane,collect,now+12);
      assert.equal(lane.ticketHandler,null);
      assert.equal(screen("in"),"take-ticket");
      assert.equal(screen("out"),"thank-you");
      consumeFareCredit(fare,collect.credit,now+13);
    }

    const admissionSetting=side==="tx"?"admissionShutterEntry":"admissionShutterExit";
    const previousAdmissionSetting=lane[admissionSetting];
    lane[admissionSetting]=true;
    const admission=addFareCredit(fare,"adult","入場券");
    Object.assign(admission,{side,ticketType:"admission",returnedTicketCount:1});
    track.credit=admission;
    track.session.position.frontX=beam+dir*.08;
    assert.equal(screen("in"),"take-ticket");
    assert(ticketShutterClosed(lane,side));
    assert(!canRead(side));
    track.session.position.frontX=beam-dir*.02;
    assert.equal(screen("in"),"processing");
    assert.equal(screen("out"),"ticket-1");
    const exit={side,exitSide:opposite,traveler:track,completed:true,lowerSeen:true,paid:true};
    finishSensorTraveler(exit,now+20);
    assert.equal(screen("in"),"insert-fare-and-express");
    assert.equal(screen("out"),null);
    assert(!ticketShutterClosed(lane,side));
    assert(canRead(side));
    const retreat=addFareCredit(fare,"adult","入場券");
    Object.assign(retreat,{side,ticketType:"admission",returnedTicketCount:1});
    track.done=false;
    track.credit=retreat;
    assert.equal(screen("in"),"processing");
    finishSensorTraveler({...exit,exitSide:side,completed:false},now+21);
    assert.equal(screen("in"),"insert-fare-and-express");
    assert(!ticketShutterClosed(lane,side));
    assert(fare.credits.includes(retreat),"Retreat releases the shutter while retaining the credit");
    consumeFareCredit(fare,retreat,now+22);
    lane[admissionSetting]=previousAdmissionSetting;

    track.done=false;
    track.credit=null;
    track.session.position.frontX=beam+dir*.08;
    startFareError(fare,side,"multiple-cards",now,track.id);
    assert.equal(screen("in"),"too-many-ic");
    assert.equal(screen("out"),"too-many-ic");
    track.session.position.frontX=beam-dir*.02;
    assert.equal(screen("in"),"other-lane");
    assert.equal(screen("out"),"too-many-ic");
    assert.equal(track.violation??null,null);
    assert(recordBreakthrough({side,exitSide:opposite,traveler:track,paid:true,completed:true},now+23,passenger));
    assert(lane.unpaidAlarm?.breached);
    assert.equal(gateAudio(lane).system?.kind,"error");
    track.done=true;
    assert.equal(screen("in"),"other-lane","The entrance warning survives the breached track leaving");
    assert.equal(screen("out"),"too-many-ic");
    lane.unpaidAlarm=null;
    stopGateAudio(lane);
    track.done=false;
    clearFareError(fare);
    track.session.position.frontX=beam+dir*.08;
    const expired=lane.ticketHandler={phase:"reading",side,trackId:track.id,media:{type:"expired",kind:"adult",count:1}};
    magneticReadResult(lane,expired,now+30);
    assert.equal(screen("in"),"take-and-check");
    assert.equal(screen("out"),"expired-ticket");
    expired.phase="taken";
    assert.equal(screen("in"),"take-and-check","Keep the traced gate illustration after pickup");
    assert(!eg7000Lcd.screens["check-display"]);
    assert(eg7000LcdMarkup(eg7000MonitorContent(lane,side,"in",now)).includes("ticket-gate-pickup-alert"));
    assert.equal(screen("out"),"expired-ticket");
    track.session.position.frontX=beam-dir*.02;
    assert.equal(screen("in"),"other-lane");
    assert.equal(screen("out"),"expired-ticket");
    clearFareError(fare);
    lane.ticketHandler=null;

    startFareError(fare,side,"sequence",now);
    fare.errorDetail="no-entry";
    assert.equal(screen("out"),"ic-no-entry");
    lane.reset={};
    assert.equal(screen("in"),null);
    lane.reset=null;
    laneType.value=previousLaneType;
   }
  }
 `);
 const e=context.errorTest;
 for(const side of ["tx","rx"]){
  if(family)for(const overlapping of [false,true]){
   e.fixture(side);
   context.runTrafficTest(`
     const side=${JSON.stringify(side)},lane=activeLane(),now=performance.now();
     lane.mode=laneMode=side==="tx"?"entry":"exit";
     const screen=end=>eg7000MonitorContent(lane,side,end,now);
     const prior=screen("in");
     fare.side=side;
     const leader=addFareCredit(fare,"adult","きっぷ");
     Object.assign(leader,{side,returnedTicketCount:1,ticketType:"single"});
     const traveler={id:490,session:{paid:true,decisionSeen:true,side}};
     if(${overlapping})requestUnpaidAlarm({side,traveler},now,"no-ticket",leader);
     assert.equal(screen("out").art,"ticket-1");
     consumeFareCredit(fare,leader,now,lane.mode);
     if(!${overlapping}){
       assert.equal(screen("out").art,"ticket-1");
       requestUnpaidAlarm({side,traveler},now);
     }
     advanceUnpaidAlarm(now);
     assert.equal(screen("out")?.art,"tickets-missing","A confirmed no-ticket alarm must replace the held result");
     assert.equal(screen("in").art,"other-lane");
     assert(pressGateDiagnosticSwitch(lane,side,"in"));
     assert.equal(screen("in").art,"tickets-missing");
     lane.unpaidAlarm=null;
     assert.deepEqual(screen("in"),prior,"No custom diagnostic panel when clear");
     assert.equal(screen("out"),null,"An old result must not reappear after the alarm");
     gateDiagnosticDisplays.delete(lane);
   `);
  }
  e.fixture(side);
  context.runTrafficTest(`
    const side=${JSON.stringify(side)},lane=activeLane(),now=performance.now();
    lane.mode=laneMode=side==="tx"?"entry":"exit";
    const green=(time,face=side)=>operatingRoofLamp(face,"top-green",time);
    const east=shinkansenOperator==="east";
    const tap=(kind,id,time)=>{
      assert(beginCardRead(fare,side,kind,time,"sf",id));
      assert(advanceFare(fare,time+150,true).includes("read"));
      return fare.repeatCredit;
    };
    const first=tap("adult","A",now);
    assert.equal(green(now+150),east);
    assert(!green(now+150,oppositeSide(side)));
    const child=tap("child","B",now+200);
    assert.equal(green(now+350),east);
    consumeFareCredit(fare,first,now+400,lane.mode);
    const white=time=>operatingRoofLamp(side,"top-white",time);
    assert.equal(displayedFareCredit(fare,now+449),null);
    assert.equal(displayedFareCredit(fare,now+450),child);
    for(const elapsed of [0,49,50,399]){
      assert(!green(now+400+elapsed));
      assert(!white(now+400+elapsed));
    }
    assert.equal(green(now+800),east);
    assert(white(now+800));
    const paper=addFareCredit(fare,"child","きっぷ",now+900);
    paper.ticketType="single";
    assert(white(now+900));
    presentReturnedTicket(fare,paper,now+950);
    assert(!green(now+950));
    assert(!white(now+1349));
    assert(white(now+1350));
    assert(!green(now+1350));
    consumeFareCredit(fare,child,now+1400,lane.mode);
    assert(white(now+1400),"Spending a right without changing the ticket must not restart the lamp gap");
    consumeFareCredit(fare,paper,now+1500,lane.mode);
    const last=tap("child","C",now+1600);
    assert(!white(now+2149));
    assert.equal(green(now+2150),east);
    assert(white(now+2150));
    lane.mode="both";
    consumeFareCredit(fare,last,now+2200,lane.mode);
    assert(!green(now+2200) && !white(now+2200));
    addFareRight(fare);
    assert(!green(now+2700) && !white(now+2700));
  `);
 }

 for(const side of ["tx","rx"]){
   e.fixture(side);
   context.runTrafficTest(`
     const side=${JSON.stringify(side)},lane=activeLane(),now=performance.now();
     const oldType=byId("station-gate-type").value;
     byId("station-gate-type").value=shinkansenOperator?"transfer":"direct";
     lane.ticketOutlets={};
     lane.mode=laneMode=side==="tx"?"entry":"exit";
     const mode=byId("magnetic-face"),previous=mode.value;
     mode.value="front";
     const sheet={type:shinkansenOperator?"single":"pass",count:1,kind:"adult",
        entry:side==="tx"?null:{network:"shinkansen"},serial:452,selected:true};
     fare.side=side;
     const lead=addFareCredit(fare,"adult","ICカード");
     const last=addFareCredit(fare,"adult","きっぷ");
     Object.assign(last,{side,returnedTicketCount:2,ticketType:"single"});
     consumeFareCredit(fare,lead,now);
     consumeFareCredit(fare,last,now+1);
     let clock=now+49;
     const screen=position=>eg7000MonitorContent(lane,side,position,clock)?.art;
     if(shinkansenOperator){
       assert.equal(screen("out"),undefined,"The last debit does not shorten the 50 ms changeover");
       clock=now+50;
       assert.equal(screen("out"),"ticket-2","The final one-way passenger retains the display after overlapping reads");
     }
     const point=magneticPoint(lane,side,"inlet");
     passenger.x=point[0]-gateX(lane);
     passenger.z=0;
     passenger.phone=false;
     passenger.magneticInventory=[sheet];
     selectMagneticBatch(passenger);
     const start=fare.closeAt-180;
     insertMagnetic(start);
     const ticket=lane.ticketHandler;
     assert(ticket && ticket.media.sheets[0]===sheet);
     assert.equal(ticket.readyAt+magneticReturnMs,start+700);
     for(const dt of [0,136,184,411,568]){
       const at=clock=start+dt;
       advanceMagneticHandlers(at,[lane]);
       handleFareClock(at);
       if(shinkansenOperator){
         assert.equal(screen("in"),"processing");
         assert.equal(screen("out"),"ticket-2","The previous timeout cannot blank an in-progress ticket");
       }
     }
     // No frame fell exactly on the read/return transition.
     advanceMagneticHandlers(start+701,[lane]);
     clock=start+701;
     assert.equal(ticket.phase,"ready");
     assert.equal(ticket.readyAt,start+700);
     assert.equal(lane.ticketOutlets[side],ticket);
     assert.equal(ticket.credit.returnedTicketCount,1);
     if(shinkansenOperator){
       assert.equal(screen("out"),"ticket-1");
       assert.equal(sheet.entry.network,side==="tx"?"shinkansen":"conventional");
       assert.equal(sheet.exit,null);
     }
     lane.ticketPickup={traveler:passenger,ticket};
     finishMagneticTake(lane,ticket);
     assert.equal(passenger.magneticInventory[0],sheet);
     consumeFareCredit(fare,ticket.credit,start+1010,lane.mode);
     if(shinkansenOperator){
       assert.equal(screen("out"),"ticket-1");
       const end=fare.closeAt;
       advanceFare(fare,end-1,false);
       assert.equal(screen("out"),"ticket-1");
       advanceFare(fare,end,false);
       assert.equal(screen("out"),undefined);
     }
     if(hasPhysicalFlap(lane,farPair(side))){
       const priorMode=lane.returnTicketGate;
       lane.returnTicketGate=true;
       const leader=addFareCredit(fare,"adult","きっぷ");
       leader.awaitingPickup=false;
       const later=lane.ticketHandler={phase:"reading",side,media:{type:"pass",kind:"adult",count:1,entry:side==="rx"?{}:null}};
       assert.equal(restingFlapClosed(lane,farPair(side)),false,"A new read must not trap the preceding paid passenger");
       magneticReadResult(lane,later,start+7300);
       advanceMagneticHandlers(later.readyAt,[lane]);
       assert.equal(restingFlapClosed(lane,farPair(side)),false,"The next ticket is waiting behind a paid passenger");
       consumeFareCredit(fare,leader,start+7650,lane.mode);
       assert.equal(restingFlapClosed(lane,farPair(side)),true);
       assert(removeReadyMagneticFromOutlet(lane,later));
       assert.equal(restingFlapClosed(lane,farPair(side)),false);
       consumeFareCredit(fare,later.credit,start+7900,lane.mode);
       lane.returnTicketGate=priorMode;
     }
     mode.value=previous;
     byId("station-gate-type").value=oldType;
   `);
 }
 if(family)context.runTrafficTest(`
   for(const types of [["single","express"],["combined"],["single","express","connecting-base","connecting-express"]]){
     const lane=activeLane(),sheets=types.map((type,serial)=>({serial,type,entry:{network:"shinkansen"},kind:"adult",count:1}));
     const ticket=lane.ticketHandler={side:"rx",phase:"reading",transfer:true,media:{...sheets[0],count:sheets.length,sheets}};
     magneticReadResult(lane,ticket,performance.now());
     assert(!ticket.errorKind);
     assert.deepEqual(ticket.media.sheets,types.length===4?sheets.slice(2):[sheets[0]]);
     for(const sheet of sheets){
       if(ticket.media.sheets.includes(sheet))assert.equal(sheet.entry.network,"conventional");
       else assert.equal(sheet.exit.network,"shinkansen");
     }
     assert.equal(ticket.credit.ticketCount,types.length);
     assert.equal(ticket.credit.returnedTicketCount,ticket.media.sheets.length);
     consumeFareCredit(fare,ticket.credit,performance.now());
     lane.ticketHandler=null;
   }
 `);
 for(const side of ["tx","rx"]){
   e.fixture(side);
   context.runTrafficTest(`
     const lane=activeLane(),side=${JSON.stringify(side)},now=performance.now();
     lane.ticketOutlets={};
     const front=()=>stationUseShinkansen?eg7000MonitorContent(lane,side,"in",now)?.art:null;
     const rear=()=>stationUseShinkansen?eg7000MonitorContent(lane,side,"out",now):eg40MonitorContent(lane,side,now);
     const standby=front();
     fare.side=side;
     const manual=addFareRight(fare);
     markFareSurplus(fare);
     assert.deepEqual(Object.keys(manual),["serial"]);
     assert.equal(front(),standby);
     assert.equal(rear(),null);
     assert.equal(operatingWindowIndicator(lane,side,"window-led-low",now),stationUseShinkansen?"off":"blue");
     assert.equal(restingFlapClosed(lane,farPair(side)),false);
     const first=Object.assign(addFareCredit(fare,"child","ICカード"),{side,balanceText:"1200円"});
     const second=Object.assign(addFareCredit(fare,"adult","ICカード"),{side,balanceText:"800円"});
     assert.equal(roofLampCredit(lane),first);
     assert.equal(announceChildAtHead(fare),true);
     assert.equal(announceChildAtHead(fare),false);
     assert.equal(consumeFareCredit(fare,manual,now),true);
     assert.equal(roofLampCredit(lane),second);
     assert.equal(displayedFareCredit(fare,now+50),second);
     const ticket=lane.ticketHandler={side,phase:"reading",media:{type:"pass",kind:"child",count:1,entry:side==="rx"?{}:null}};
     magneticReadResult(lane,ticket,now+100);
     advanceMagneticHandlers(ticket.readyAt,[lane]);
     assert.equal(ticket.phase,"ready");
     assert.equal(fare.credits.length,3);
     if(stationUseShinkansen){
       assert.equal(eg7000MonitorContent(lane,side,"out",now+149),null);
       assert.equal(eg7000MonitorContent(lane,side,"out",now+150).art,"ticket-1");
     }else assert.equal(displayedFareCredit(fare,now+100),ticket.credit);
     assert.equal(displayedFareCredit(fare,now+150),ticket.credit);
     assert(removeReadyMagneticFromOutlet(lane,ticket));
     for(const credit of [first,second]){
       assert(consumeFareCredit(fare,credit,ticket.readyAt+10));
       assert.equal(displayedFareCredit(fare,ticket.readyAt+10),ticket.credit);
       assert.equal(roofLampCredit(lane),ticket.credit);
     }
     assert(consumeFareCredit(fare,ticket.credit,ticket.readyAt+20));
     assert.equal(fare.ticketInfo.length,0);
     assert.equal(rear(),null);
     addFareRight(fare);
     assert.equal(front(),standby);
     assert.equal(rear(),null);
     discardResetCredits(fare);
   `);
   e.fixture(side);
   context.runTrafficTest(`
     const lane=activeLane(),side=${JSON.stringify(side)},now=performance.now();
     lane.ticketOutlets={};lane.returnTicketGate=false;
     const ticket=lane.ticketHandler={side,phase:"reading",owner:passenger.magneticOwner,
       media:{type:"pass",kind:"adult",count:1,entry:side==="rx"?{}:null}};
     magneticReadResult(lane,ticket,now);
     advanceMagneticHandlers(ticket.readyAt,[lane]);
     stopGateAudio(lane);
     assert.equal(ticket.phase,"ready");
     const rear=t=>stationUseShinkansen?eg7000MonitorContent(lane,side,"out",t):eg40MonitorContent(lane,side,t);
     const result=rear(ticket.readyAt);
     assert(result);
     for(const elapsed of [0,5000,10000,29999,30000,30500,60000]){
       const t=ticket.readyAt+elapsed;
       advanceFare(fare,t,false);
       advanceMagneticHandlers(t,[lane]);
       assert.equal(fare.errorKind,elapsed<30000?null:"magnetic-detection");
       assert.equal(fare.surplusAt,null);
       assert.equal(fare.credits.length,1);
       assert.equal(restingFlapClosed(lane,farPair(side)),false);
       assert.equal(gateAudio(lane).system?.kind,undefined);
       assert.equal(gateAudio(lane).detection??null,null);
       assert.deepEqual(rear(t),result);
       assert.equal(operatingWindowIndicator(lane,side,"window-led-low",t),"blue");
       if(elapsed>=30000){
         assert.equal(operatingWindowIndicator(lane,side,"window-led-high",t),elapsed===30500?"off":"red");
         if(stationUseShinkansen)assert.equal(eg7000MonitorContent(lane,side,"in",t).art,"other-lane");
       }
     }
     const end=ticket.readyAt+60100;
     if(side==="rx"){
       // Pick it up from outside without spending the approval.
       assert(removeReadyMagneticFromOutlet(lane,ticket));
       advanceFare(fare,end,false);
       assert.equal(fare.errorKind,null);
       assert.equal(fare.credits.length,1);
       assert.equal(fare.surplusAt,end+surplusTimeoutMs);
       advanceFare(fare,fare.surplusAt,false);
       assert.equal(fare.credits.length,0);
       assert.equal(rear(end+surplusTimeoutMs),null);
     }else{
       assert(consumeFareCredit(fare,ticket.credit,end));
       advanceMagneticHandlers(end,[lane]);
       assert.equal(restingFlapClosed(lane,farPair(side)),true);
       assert.equal(gateAudio(lane).system?.kind,"error");
       assert(removeReadyMagneticFromOutlet(lane,ticket));
       advanceFare(fare,end+10,false);
       assert.equal(fare.errorKind,null);
     }
   `);
 }

 for(const side of ["tx","rx"]){
   e.fixture(side);
   context.runTrafficTest(`
     const lane=activeLane(), side=${JSON.stringify(side)}, now=performance.now();
     fare.side=side;
     const credit=addFareCredit(fare,"adult","ICカード");
     startFareError(fare,side,"unfinished",now);
     assert.equal(restingFlapClosed(lane,farPair(side)),false);
     consumeFareCredit(fare,credit,now+100);
     assert.equal(restingFlapClosed(lane,farPair(side)),true);
     assert.equal(restingFlapClosed(lane,farPair(oppositeSide(side))),false);
   if(hasLaneMagneticReader(lane,oppositeSide(side)))assert(ticketShutterClosed(lane,oppositeSide(side)));
     if(!stationUseShinkansen){
       const nearSide=side==="tx"?"tx":"rx";
       assert.equal(windowIndicator(fare,nearSide,"window-led-high",now+100),"red");
       assert.equal(windowIndicator(fare,nearSide,"window-led-high",now+275),"off");
       assert.equal(windowIndicator(fare,nearSide,"window-led-low",now+100),"off");
     }
     triggerRainbow({side},now+101);
     assert.equal(!!rainbow,!stationUseShinkansen);
   `);
 }
 if(family){
   for(const forgotten of [false,true]){
     e.fixture("tx");
     context.runTrafficTest(`
       const lane=activeLane(), now=performance.now(), forgotten=${forgotten};
       lane.mode=laneMode="entry";
       lane.ticketOutlets={};
       lane.exSlips=[];
       fare.side="tx";
       const credit=addFareCredit(fare,"adult","ICカード");
       credit.side="tx";
       const screen=()=>eg7000MonitorContent(lane,"tx","out",now)?.art??null;
       issueStationExSlip(lane,passenger,now,"tx",credit);
       advanceMagneticHandlers(now+370,[lane]);
       const slip=lane.ticketOutlets.tx;
       advanceMagneticHandlers(slip.readyAt,[lane]);
       assert.equal(screen(),"ic-receipt");
       if(!forgotten){
         assert(removeReadyMagneticFromOutlet(lane,slip));
         assert.equal(screen(),"ic-receipt");
       }
       consumeFareCredit(fare,credit,slip.readyAt+1);
       const closesAt=fare.closeAt;
       assert.equal(screen(),"ic-receipt");
       if(forgotten){
         flagUnclaimedExSlip(lane,passenger,slip.readyAt+1);
         assert.equal(screen(),"check-ticket");
         assert.equal(restingFlapClosed(lane,farPair("tx")),false);
         assert(removeReadyMagneticFromOutlet(lane,slip));
       }
       assert.equal(screen(),forgotten?null:"ic-receipt");
       assert.equal(fare.closeAt,closesAt);
       assert.equal(restingFlapClosed(lane,farPair("tx")),false);
       if(!forgotten){
         const traveler=newSensorTraveler(newPassage());
         traveler.session.side="tx";
         requestUnpaidAlarm({side:"tx",traveler},slip.readyAt+10);
         assert.equal(screen(),"tickets-missing");
         assert.equal(restingFlapClosed(lane,farPair("tx")),true);
         lane.unpaidAlarm=null;
         assert.equal(screen(),null);
         assert.equal(restingFlapClosed(lane,farPair("tx")),true);
       }
     `);
   }
   for(const retreat of [false,true]){
     e.fixture("tx");
     context.runTrafficTest(`
       const lane=activeLane(), now=performance.now();
       const makeCredit=balance=>Object.assign(addFareCredit(fare,"adult","ICカード"),
         {side:"tx",balanceText:balance+"円"});
       lane.mode=laneMode="entry";
       byId("station-gate-type").value="direct";
       lane.ticketOutlets={};
       fare.side="tx";
       const first=makeCredit("1000"), surplus=makeCredit("2000");
       consumeFareCredit(fare,first,now);
       assert(beginCardRead(fare,"tx","adult",now,"sf"));
       advanceFare(fare,now+cardProcessingMs,false);
       const fresh=fare.credits.at(-1);
       fresh.balanceText="3000円";
       const screen=()=>eg7000MonitorContent(lane,"tx","out",now+500);
       assert.equal(screen().balance,"2000","Second IC remains displayed while later reads queue");
       const valid=lane.ticketHandler={side:"tx",phase:"reading",media:{type:"pass",kind:"adult",count:1}};
       magneticReadResult(lane,valid,now+200);
       assert.equal(screen().art,"ticket-1");
       advanceMagneticHandlers(valid.readyAt,[lane]);
       assert(removeReadyMagneticFromOutlet(lane,valid));
       assert.equal(screen().art,"ticket-1");
       consumeFareCredit(fare,surplus,now+350);
       consumeFareCredit(fare,fresh,now+351);
       const bad=lane.ticketHandler={side:"tx",phase:"reading",media:{type:"expired",kind:"adult",count:1}};
       bad.owner=Symbol();
       magneticReadResult(lane,bad,now+400);
       assert.equal(serviceFareErrorSound(lane),false);
       assert.equal(screen().art,"expired-ticket");
       assert.equal(windowIndicator(fare,"tx","window-led-high",now+400),"red");
       assert.equal(windowIndicator(fare,"tx","window-led-low",now+400),"blue");
       assert.equal(restingFlapClosed(lane,farPair("tx")),false);
       assert(fare.errorSoundPending);
       if(${retreat}){
         advanceMagneticHandlers(bad.readyAt,[lane]);
         assert(removeReadyMagneticFromOutlet(lane,bad));
         advanceFare(fare,bad.readyAt+1,true,false,true);
         assert.equal(eg7000MonitorContent(lane,"tx","in",bad.readyAt+1).art,"take-and-check");
         advanceFare(fare,bad.readyAt+2,false);
         assert.equal(fare.errorKind,null);
         assert(fare.credits.includes(valid.credit));
         assert.equal(screen().art,"ticket-1");
       }else{
         advanceMagneticHandlers(bad.readyAt,[lane]);
         flagDepartedMagnetic(lane,{magneticOwner:bad.owner},"tx",bad.readyAt);
         assert.equal(bad.phase,"ready");
         assert(!bad.retractForSuccessor);
         assert.equal(serviceFareErrorSound(lane),false);
         consumeFareCredit(fare,valid.credit,now+600);
         assert(!bad.unclaimed && bad.deferredError);
         assert.equal(windowIndicator(fare,"tx","window-led-low",now+600),"red");
         assert.equal(restingFlapClosed(lane,farPair("tx")),true);
         serviceFareErrorSound(lane);
         assert.equal(gateAudio(lane).system?.kind,"error");
         const track={id:91,session:{side:"tx"},violation:{side:"tx",kind:"no-ticket"}};
         assert(recordBreakthrough({traveler:track,side:"tx",exitSide:"rx",paid:true,completed:true},now+700,null));
         assert.equal(lane.unpaidAlarm.kind,"fare-error");
         assert.equal(lane.unpaidAlarm.fareError,"magnetic-expired");
         advanceFare(fare,now+2599,false);
         assert.equal(fare.errorKind,"magnetic-expired");
         advanceFare(fare,now+2600,false);
         assert.equal(screen().art,"expired-ticket");
         assert.equal(fare.errorKind,"magnetic-expired");
         lane.unpaidAlarm=null;
         advanceMagneticHandlers(bad.readyAt+29999,[lane]);
         assert.equal(fare.errorKind,"magnetic-expired");
         assert.equal(bad.phase,"ready");
         assert(removeReadyMagneticFromOutlet(lane,bad));
         advanceFare(fare,bad.readyAt+30000,false);
         assert.equal(fare.errorKind,null);
         assert.equal(screen(),null);
         assert.equal(restingFlapClosed(lane,farPair("tx")),true);
       }
     `);
   }
 }
 e.fixture("tx");
 context.runTrafficTest(`
   byId("magnetic-kind").value="admission";
   assert.equal(issueMagneticTicket("tx").type,"admission");
   assert.equal(issueMagneticTicket("tx").entry,null);
   assert(issueMagneticTicket("rx").entry);
   assert.equal(issueMagneticTicket("tx").count,1);
   const original=issueMagneticTicket("tx");
   const lane=activeLane();
   const ticket={side:"tx",phase:"reading",media:original};
   magneticReadResult(lane,ticket,performance.now());
   assert.equal(fare.credits[0].display,"入場券");
   lane.ticketHandler=null;
   stopGateAudio(lane);
 `);
 e.fixture("tx");
 context.runTrafficTest(`
   const lane=activeLane();
   lane.ticketOutlets={};
   syncMagneticShutters([lane]);
   const mask=lane.ticketShutters;
   const closes=laneSides.filter((side,index)=>hasLaneMagneticReader(lane,side) && !(mask & (1<<index)));
   assert(closes.length);
   stopGateAudio(lane);
   passageErrorChime();
   const old=gateAudio(lane).system.source;
   resetGateLane(lane,"試験");
   assert(old.stopped);
   const closed=[...gateSoundOutput(lane,"shutter").sources].filter(source=>
     source.buffer===recordingBuffer(chimeContext,"shutter-close"));
   assert.deepEqual(closed.map(source=>source.gateSide),closes);
   for(const source of closed){
     const inlet=magneticPoint(lane,source.gateSide,"inlet");
     assert.deepEqual(["X","Y","Z"].map(axis=>source.output["position"+axis].value),
       inlet.map(coordinate=>coordinate*cabinetLengthCm/100));
   }
   assert.equal(gateAudio(lane).system?.kind,stationUseShinkansen?"reset-announcement":undefined);
   assert.equal(lane.reset.endsAt-lane.reset.startedAt,2000);
   finishLaneResets(lane.reset.startedAt+1999);
   assert(lane.reset);
   finishLaneResets(lane.reset.endsAt);
   assert.equal(lane.reset,null);
 `);
 for(const side of ["tx","rx"]){
   e.fixture(side);
   context.runTrafficTest(`
     const lane=activeLane(),side=${JSON.stringify(side)},now=performance.now();
     lane.ticketOutlets={};
     syncMagneticShutters([lane]);
     const reader=readCandidate(passenger,side);
     assert(reader);
     Object.assign(passenger,{x:reader.position[0],z:reader.position[2]});
     cards[byId("card-id").value].inside=side==="rx";
     startPassengerTap();
     assert.equal(fare.read?.side,side);
     assert.equal(lane.ticketShutters,3,"Both shutters close as the reader starts, while standing outside");
     assert.equal(passage.side,null);
     handleFareClock(now+cardProcessingMs);
     assert.equal(lane.ticketShutters,side==="tx"?2:1,"Only the credited side reopens on approval");
     endPassengerTap();
   `);
 }
 e.fixture("tx");
 context.runTrafficTest(`
   const lane=activeLane(),now=performance.now();
   syncMagneticShutters([lane]);
   startFareError(fare,"tx","balance",now);
   syncMagneticShutters([lane]);
   const shutter=gateSoundOutput(lane,"shutter");
   const closing=[...shutter.sources].filter(source=>source.buffer===recordingBuffer(chimeContext,"shutter-close"));
   assert.equal(closing.length,2);
   const beforeReset=shutter.sources.size;
   passageErrorChime();
   const warning=gateAudio(lane).system.source;
   resetGateLane(lane,"試験");
   assert(warning.stopped);
   assert(closing.every(source=>!source.stopped),"Reset must not interrupt closing shutters even during an error");
   assert.equal(shutter.sources.size,beforeReset,"Already closed shutters do not play again");
   finishLaneResets(lane.reset.endsAt);
 `);
 e.fixture("tx");
 context.runTrafficTest(`
   const lane=activeLane(),now=performance.now();
   startFareError(fare,"tx","unfinished",now);
   syncMagneticShutters([lane]);
   assert.equal(lane.ticketShutters,3);
   const shutter=gateSoundOutput(lane,"shutter");
   const previous=new Set(shutter.sources);
   passageErrorChime();
   const warning=gateAudio(lane).system.source;
   resetGateLane(lane,"試験");
   assert(warning.stopped);
   assert.equal(lane.ticketShutters,3);
   assert.deepEqual([...shutter.sources].filter(source=>!previous.has(source)).map(source=>source.gateSide),[]);
   finishLaneResets(lane.reset.endsAt);
 `);
 for(const side of ['tx','rx']){
  e.fixture(side);e.read(side,'unfinished');advance(100);e.enter(side);e.retreat(side);
  assert.equal(e.result().kind,null);
  assert.match(e.result().monitor,/IC処理中/);
  advance(399);assert.equal(e.result().electronic,0,"Keep the reader delay on a brief entry and retreat");
  advance(1);assert.equal(e.result().electronic,1,"The five electronic pulses survive an early exit");
  assert.equal(e.result().kind,"unfinished","A departure while reading does not cancel the later error");
  assert.equal(e.result().track,null,"Do not retain the departed track at confirmation");
  assert.equal(e.result().sound,family?"error":undefined);
  advance(1999);assert.equal(e.result().kind,"unfinished");
  advance(1);assert.equal(e.result().kind,null,"An error confirmed outside clears on its normal timeout");
  for(const response of ['declined','sequence','balance','unfinished']){
   const start=()=>{e.fixture(side);e.read(side,response);advance(response==='unfinished'?500:150);assert.equal(e.result().kind,response);};
   start();advance(1999);assert.equal(e.result().kind,response);advance(1);assert.equal(e.result().kind,null);
   assert.equal(e.result().monitor,'エラーなし');assert.equal(e.result().ic,'blue');
   start();e.enter(side);advance(2500);assert.equal(e.result().kind,response);
   e.retreat(side);assert.equal(e.result().kind,null,'Leaving after the original deadline clears in that sensor frame');
   start();e.enter(side);advance(500);e.retreat(side);
   assert.equal(e.result().kind,null,"An observed exit takes precedence over the outside timeout");
   e.fixture(side);e.enter(side);e.read(side,response);advance(response==="unfinished"?500:150);
   assert.notEqual(e.result().track,null);e.retreat(side);
   assert.equal(e.result().kind,null,"An IC fare error originating inside clears on exit");
  }
  for(const response of ["balance","unfinished"])for(const exit of ["through","retreat","gap"]){
   e.fixture(side);
   context.runTrafficTest(`
    const side=${JSON.stringify(side)},kind=${JSON.stringify(response)},now=performance.now();
    const lane=activeLane();
    fare.side=side;addFareRight(fare);markFareSurplus(fare);
    Object.assign(passenger,{x:side==="tx"?.18:-.18,z:0});
    if(${exit!=="gap"})errorTest.decide(side);
    assert(beginCardRead(fare,side,"adult",now,kind==="unfinished"?"sf":kind,"A"));
    fare.read.magneticOwner=passenger.magneticOwner;
    associateGateCardRead(fare.read);
    if(kind==="unfinished")releaseGateCardRead(now+50);
   `);
   advance(500);
   assert.equal(e.result().track==null,exit==="gap");
   advance(5100);
   assert.equal(e.result().kind,response,"The surplus holder is still in the aisle");
   assert.equal(e.result().sound,undefined);
   context.runTrafficTest(`
    const side=${JSON.stringify(side)},through=${exit==="through"};
    const to=through?oppositeSide(side):side;
    passenger.x=to==="tx"?.8:-.8;
    assert.equal(fare.credits.length,1);
    if(${exit!=="gap"}){
      errorTest.frame([boundaryBeams[to]]);
      errorTest.frame([]);
    }
    handleFareClock(performance.now());
    assert.equal(fare.credits.length,through?0:1);
   `);
   if(exit==="through"){
    context.runTrafficTest(`
      const pair=farPair(${JSON.stringify(side)}),now=performance.now();
      assert.equal(flapPositions[pair].to,1);
      advanceFlaps(now);advanceFlaps(now+650);
      assert.equal(flapPositions[pair].value,1);
    `);
    advance(1999);assert.equal(e.result().kind,response);
    advance(1);
   }
   assert.equal(e.result().kind,null);
  }
  // A disappearing track alone is not an exit. The owner remains inside
  // even if the leader leaves or the player's body is briefly unobserved.
  e.fixture(side);e.enter(side);
  context.runTrafficTest(`
    const side=${JSON.stringify(side)},now=performance.now();
    Object.assign(passenger,{x:side==="tx"?.22:-.22,z:0});
    fare.side=side;addFareRight(fare);markFareSurplus(fare);
    assert(beginCardRead(fare,side,"adult",now,"sf","A"));
    fare.read.magneticOwner=passenger.magneticOwner;
    associateGateCardRead(fare.read);
    releaseGateCardRead(now+50);
  `);
  advance(500);
  e.frame([]);
  advance(3100);
  assert.equal(e.result().kind,"unfinished");
  context.runTrafficTest(`
    const now=performance.now(),pair=farPair(${JSON.stringify(side)});
    assert.equal(flapPositions[pair].to,0);
    consumeFareCredit(fare,fare.credits[0],now);
    handleFareClock(now);
    assert.equal(flapPositions[pair].to,1);
    advanceFlaps(now);advanceFlaps(now+650);
    assert.equal(flapPositions[pair].value,1);
  `);
  advance(2100);assert.equal(e.result().kind,"unfinished");
  context.runTrafficTest('passenger.x=.8');
  advance(1);assert.equal(e.result().kind,null);
  for(const outcome of ["exit","retreat","retry"]){
   e.fixture(side);
   const first=e.predecessor(),second=e.predecessor();
   e.enter(side);e.read(side,"unfinished");advance(499);
   assert.equal(e.result().electronic,0);
   advance(1);
   assert.equal(e.result().kind,"unfinished");
   assert.equal(e.result().sound,undefined);
   assert.equal(e.result().electronic,1,"IC feedback is independent of the two preceding credits");
   e.predecessorExits(first);
   advance(2600);
   assert.equal(e.result().sound,undefined);
   assert.equal(e.result().electronic,1);
   if(outcome==="retreat")e.retreat(side);
   if(outcome==="retry"){e.read(side,"sf");advance(150);}
   e.predecessorExits(second);
   assert.equal(e.result().electronic,1,"Do not replay the reader buzzer on credit consumption");
   assert.equal(e.result().sound,outcome==="exit" && family?"error":undefined);
   if(outcome==="exit" && family){
    context.runTrafficTest("gateAudio().system.source.onended()");
    advance(499);assert.equal(e.result().sound,undefined);
    advance(1);assert.equal(e.result().sound,"retap-announcement");
   }else{
    advance(600);assert.equal(e.result().sound,undefined);
   }
  }
  if(family)for(const [response,art] of [["balance","ic-insufficient"],["unfinished","touch-again"],
    ["declined","ic-staff"],["multiple-cards","too-many-ic"],["sequence",side==="rx"?"ic-no-entry":"ic-staff"]]){
    e.fixture(side);
    context.runTrafficTest(`
      const lane=activeLane(),side=${JSON.stringify(side)},now=performance.now();
      const screen=(end,s=side)=>eg7000MonitorContent(lane,s,end,now);
      fare.side=side;
      const lead=Object.assign(addFareCredit(fare,"adult","きっぷ",now),{side,ticketType:"single",returnedTicketCount:2});
      const rear=screen("out");
      assert.equal(rear.art,"ticket-2");
      errorTest.read(side,${JSON.stringify(response)});
      const confirmed=now+${response==="unfinished"?500:150};
      handleFareClock(confirmed-1);
      assert.equal(screen("in").art,"take-ticket");
      handleFareClock(confirmed);
      assert.equal(screen("in").art,${JSON.stringify(art)});
      assert.equal(screen("in",oppositeSide(side)),null);
      assert.deepEqual(screen("out"),rear);
      assert(!gateAudio().system && !restingFlapClosed(lane,farPair(side)));
      consumeFareCredit(fare,lead,confirmed+1,lane.mode);
      handleFareClock(confirmed+1);
      assert.equal(screen("out").art,${JSON.stringify(art)});
      assert.equal(screen("in").art,${JSON.stringify(art)});
    `);
  }
  for(const response of ["balance","unfinished"])for(const delay of [400,1900,2000,2300]){
   e.fixture(side);
   const leader=e.predecessor();
   e.read(side,response);advance(response==="unfinished"?500:150);
   assert.equal(e.result().pending,true);assert.equal(e.result().sound,undefined);
   const deadline=e.result().until;
   if(delay<2000){
    advance(delay);e.predecessorExits(leader);
    assert.equal(e.result().sound,response==="balance" || family?"error":undefined);
    assert.equal(e.result().until,deadline);
    advance(1999-delay);
   }else advance(1999);
   assert.equal(e.result().kind,response);
   advance(1);assert.equal(e.result().kind,null);
   if(delay<2000 && e.result().sound==="error"){
    context.runTrafficTest("gateAudio().system.source.onended()");
    advance(500);
    assert.equal(e.result().sound,undefined,"A chime ending after clearance cannot start an announcement");
   }
   if(delay>=2000){
    if(delay>2000)advance(delay-2000);
    e.predecessorExits(leader);
    assert.equal(e.result().sound,undefined);
    assert(!e.result().pending);
   }
  }
  let leader;
  e.fixture(side);leader=e.predecessor();e.enter(side);e.read(side,'balance');advance(150);
  e.retreat(side);assert.equal(e.result().kind,null);e.predecessorExits(leader);
  assert.equal(e.result().sound,undefined,"Leaving before the leader must cancel the deferred chime");

  e.fixture(side);leader=e.predecessor();e.enter(side);e.read(side,'balance');advance(150);
  e.predecessorExits(leader);assert.equal(e.result().sound,'error');
  e.retreat(side);assert.equal(e.result().kind,null);
  assert.equal(e.result().sound,'error',"A started chime finishes despite a subsequent exit");
  if(!family){
    e.fixture(side);
    context.runTrafficTest(`
      const lane=activeLane(),side=${JSON.stringify(side)};
      fare.side=side;
      const prior=addFareCredit(fare,"child","ICカード");
      errorTest.read(side,"unfinished");
      const now=performance.now()+500;
      handleFareClock(now);
      const check=(at,count)=>{
        const windows=laneSides.flatMap(s=>["low","center","high"].map(zone=>
          operatingWindowIndicator(lane,s,"window-led-"+zone,at)));
        assert.equal(windows.filter(color=>color==="red").length,count);
        for(const s of laneSides)assert(!operatingRoofLamp(s,"top-red",at,lane),
          "EG40 retry blink alone cannot light the roof, including on the dark half-cycle");
      };
      check(now,2);check(now+275,0);
      assert(operatingRoofLamp(side,"top-white",now,lane),"Keep the prior child's independent indicator");
      consumeFareCredit(fare,prior,now+400,lane.mode);
      handleFareClock(now+550);
      check(now+550,4);check(now+825,0);
      beginLaneReset(lane,now+900,"試験");
      assert(!operatingRoofLamp(side,"top-red",now+900,lane),"Reset must not capture a phantom red alarm");
    `);
  }
  e.fixture(side);e.read(side,'unfinished');advance(500);
  context.runTrafficTest(`
   const side=${JSON.stringify(side)}, lane=activeLane();
   const start=fare.errorStartedAt;
   for(const [elapsed,color] of [[0,"red"],[275,"off"],[550,"red"]]){
     assert.equal(gateIndicatorState(start+elapsed,lane,side,"ic"),color);
     assert.equal(operatingRoofLamp(side,"top-red",start+elapsed,lane),!!stationUseShinkansen,
       "Only Shinkansen gates signal the short read itself as a roof alarm");
   }
   assert.equal(monitorLaneState(lane,activeLaneIndex).status,"","The board stays clear before an unfinished traveler triggers the flap");
   assert.equal(flapPositions[farPair(side)].to,1);
   if(stationUseShinkansen)assert.equal(gateAudio().system.kind,"error");
  `);
  assert.equal(e.result().electronic,1,"The reader emits its own sound alongside any gate warning");
  e.decide(side);
  const unfinishedIsSensorWarning=!context.runTrafficTest("stationUseShinkansen");
  assert.equal(e.result().noTicket,unfinishedIsSensorWarning);assert.equal(e.result().kind,'unfinished');
  assert.equal(e.result().ic,'red');advance(275);assert.equal(e.result().ic,'off');
  advance(275);assert.equal(e.result().ic,'red');
  advance(2200);assert.equal(e.result().kind,'unfinished');assert.equal(e.result().noTicket,unfinishedIsSensorWarning);
  e.retreat(side);assert.equal(e.result().kind,null);assert.equal(e.result().noTicket,false);
  e.fixture(side);e.read(side,'unfinished');advance(500);e.decide(side);
  context.runTrafficTest(`
    const side=${JSON.stringify(side)}, lane=activeLane(), now=performance.now();
    const alarm=lane.unpaidAlarm, flap=flapPositions[farPair(side)];
    assert(alarm?.afterUnfinished);
    assert(operatingRoofLamp(side,"top-red",now,lane),"A visible passage alarm turns the roof red");
    assert.equal(flap.to,1,"The unpaid decision commands the far flap to close");
    const monitorClips=monitorEg40Clips.size;
    if(observedEg40Monitor && flap.value<1)assert.equal(monitorLaneState(lane,activeLaneIndex).status,"");
    advanceFlaps(now);
    advanceFlaps(now+650);
    assert.equal(flap.value,1,"The retry starts after the flap completed closing");
    if(hasLaneMagneticReader(lane,oppositeSide(side)))assert(ticketShutterClosed(lane,oppositeSide(side)));
    if(observedEg40Monitor){
      assert.equal(monitorLaneState(lane,activeLaneIndex).status,"処理未了");
      assert.equal(monitorEg40Clips.size,monitorClips,"An unfinished incident does not play the monitor warning");
      assert.equal(gateAudio(lane).system?.kind,"error","Advancing into the EG40 lane after an unfinished read starts the gate chime");
      const original=flap.value;
      flap.value=.71;
      alarm.held=true;
      assert.equal(monitorLaneState(lane,activeLaneIndex).status,"処理未了","The recorded incident remains visible through a transient flap or sensor change");
      flap.value=original;
      alarm.held=false;
    }
    assert.equal(canRead(oppositeSide(side)),false,"The opposite reader stays interlocked");
    const reader=readCandidate(passenger,side);
    Object.assign(passenger,{x:reader.position[0],z:reader.position[2]});
    cards[byId("card-id").value].inside=side==="rx";
    byId("card-response").value="sf";
    startPassengerTap();
    assert.equal(fare.read?.trackId,alarm.track.id,"The real touch control retries the unfinished read while the alarm is active");
    assert.equal(flap.to,1,"Reading alone does not reopen the flap");
    handleFareClock(now+cardProcessingMs);
    assert.equal(fare.errorKind,null);
    assert.equal(lane.unpaidAlarm,null);
    assert.equal(alarm.track.violation,null);
    assert.equal(alarm.track.credit,fare.credits[0]);
    assert.equal(flap.to,0,"Successful retry reopens the flap");
    assert.equal(fare.credits.length,1);
    endPassengerTap();
  `);
  e.fixture(side);e.decide(side);
  context.runTrafficTest(`assert(!canRead(${JSON.stringify(side)}),"An ordinary unpaid alarm still blocks the reader");`);
  context.runTrafficTest(`
    const side=${JSON.stringify(side)},now=performance.now(),state=newFareState();
    startFareError(state,side,"unfinished",now);
    const colors=(at)=>laneSides.flatMap(face=>["low","center","high"].map(zone=>
      windowIndicator(state,face,"window-led-"+zone,at)));
    assert.equal(colors(now).filter(color=>color==="red").length,4);
    assert.equal(colors(now+275).filter(color=>color==="red").length,stationUseShinkansen?4:0);
    addFareCredit(state,"adult","ICカード");state.side=side;
    assert.equal(colors(now).filter(color=>color==="red").length,2);
    assert.equal(colors(now+275).filter(color=>color==="blue").length,2);
  `);
  e.fixture(side);
  context.runTrafficTest(`
    const side=${JSON.stringify(side)},lane=activeLane();
    lane.mode=laneMode=side==="tx"?"exit":"entry";
    applyStandby(true);
    assert.equal(flapPositions[farPair(oppositeSide(side))].value,1);
    errorTest.decide(side);
    assert.equal(lane.unpaidAlarm.side,side);
    assert.equal(flapPositions[farPair(side)].to,1);
    assert.equal(flapPositions[farPair(oppositeSide(side))].to,0);
  `);
 }
 e.fixture("tx");
 context.runTrafficTest(`
   const lane=activeLane(),now=performance.now(),side="tx";
   playRainbowSound(side,lane);
   const playing=gateAudio(lane).rainbow,source=playing.source;
   startFareError(fare,side,"sequence",now);
   assert(operatingRoofLamp(side,"top-red",now,lane) && operatingRoofLamp(side,"top-red",now+rainbowOnMs,lane));
   assert(!operatingRoofLamp(side,"top-white",now,lane));
   assert.equal(gateAudio(lane).rainbow,playing);
   assert(!source.stopped);
   source.onended();
   assert(!gateAudio(lane).rainbow);
 `);
 e.fixture("tx");
 context.runTrafficTest(`
   const lane=activeLane(),now=performance.now(),side="tx",point=magneticPoint(lane,side,"return");
   const ticket={phase:"ready",side,slot:"return",owner:passenger.magneticOwner,errorKind:"magnetic-blank",
     media:{type:"blank",kind:"adult",count:1}};
   Object.assign(passenger,{x:point[0]-gateX(lane),z:clamp(point[2]-lane.offset,-lane.width/2+.06,lane.width/2-.06)});
   startFareError(fare,side,ticket.errorKind,now);
   fare.magneticErrorTicket=lane.ticketOutlets[side]=ticket;
   takeMagnetic(now);
   advanceMagneticHandlers(now+100,[lane]);
   assert.equal(ticket.phase,"taken");
   assert.equal(fare.errorKind,"magnetic-blank","本人が通路内にいる間はきっぷを取ってもエラーを保持する");
   assert(model.extras.station_shinkansen?eg7000MonitorContent(lane,side,"out",now)?.error:
     eg40MonitorContent(lane,side,now)?.background==="#791b22");
   passenger.x=-.72;
   handleFareClock(now+200);
   assert.equal(fare.errorKind,null);
 `);
 for(const [type,kind,voice] of [["unsupported","magnetic-unsupported","ticket-unsupported-announcement"],
   ...(family?[["receipt","magnetic-combine","combine-announcement"]]:[])]){
   e.fixture("rx");
   context.runTrafficTest(`
     const lane=activeLane(), now=performance.now(), side="rx";
     lane.ticketOutlets={};
     const media={type:${JSON.stringify(type)},entry:null,count:1,kind:"adult"};
     const ticket=lane.ticketHandler={side,phase:"reading",readyAt:now,owner:passenger.magneticOwner,media};
     advanceMagneticHandlers(now,[lane]);
     assert.equal(fare.errorKind,${JSON.stringify(kind)});
     assert.equal(fare.credits.length,0);
     assert.equal(ticket.phase,"returning");
     assert.equal(gateAudio(lane).system.kind,"error");
     gateAudio(lane).system.source.onended();
   `);
   advance(500);
   assert.equal(e.result().sound,voice);
 }
 if(!family){
   for(const side of ["tx","rx"]){
     e.fixture(side);
     context.runTrafficTest(`
       const lane=activeLane(), now=performance.now(), side=${JSON.stringify(side)};
       lane.ticketOutlets={};
       const retained=addFareCredit(fare,"adult","ICカード");
       const media={type:"receipt",entry:null,exit:null,count:1,kind:"adult"};
       const ticket=lane.ticketHandler={side,phase:"reading",readyAt:now,owner:passenger.magneticOwner,media};
       advanceMagneticHandlers(now,[lane]);
       advanceMagneticHandlers(ticket.readyAt,[lane]);
       assert.equal(lane.ticketOutlets[side],ticket);
       assert.equal(ticket.phase,"ready");
       assert.equal(fare.errorKind,null);
       assert.equal(fare.credits.length,1);
       assert.equal(fare.credits[0],retained);
       assert.equal(media.entry,null);
       assert.equal(media.exit,null);
       assert(!flagUnclaimedMagnetic(lane,passenger,{side,completed:true},now));
       assert(!hasMagneticWarning(lane));
       assert.equal(gateAudio(lane).system,null);
       assert.equal(gateAudio(lane).announcements.length,0);
     `);
   }
 }
 for(const successor of ["none","pickup","ic-reading","ic-credit","magnetic"]){
   e.fixture("tx");
   context.runTrafficTest(`
     const lane=activeLane(), now=performance.now(), scenario=${JSON.stringify(successor)};
     const lead={side:"tx",slot:"return",phase:"ready",owner:passenger.magneticOwner,media:{type:"single",kind:"adult",count:1}};
     lane.ticketOutlets={tx:lead};
     if(scenario==="ic-reading")beginCardRead(fare,"tx","adult",now,"sf","B");
     if(scenario==="ic-credit")addFareCredit(fare,"adult","ICカード").side="tx";
     const next={side:"tx",slot:"return",phase:"waiting-outlet",owner:Symbol(),media:{type:"single",kind:"adult",count:1}};
     if(scenario==="magnetic")lane.ticketHandler=next;
     const warning=flagUnclaimedMagnetic(lane,passenger,{side:"tx",completed:true},now);
     assert.equal(warning,scenario==="none" || scenario==="pickup");
     if(warning){
       assert(magneticPickupLocked(lane));
       for(const side of laneSides){
         assert(!canRead(side));
         if(hasLaneMagneticReader(lane,side))assert(ticketShutterClosed(lane,side));
         assert.equal(operationIndicator(side,"led",now),"stop");
       }
       assert.equal(restingFlapClosed(lane,farPair("tx")),!stationUseShinkansen);
       assert(!restingFlapClosed(lane,farPair("rx")));
       if(scenario==="pickup"){
         lane.ticketPickup={ticket:lead,traveler:passenger,at:now+85};
         advanceMagneticHandlers(now+85,[lane]);
         assert(passenger.magneticInventory.some(sheet=>sheet===lead.media));
       }else{
         advanceMagneticHandlers(now+magneticUnclaimedMs,[lane]);
         assert(magneticPickupLocked(lane),"Retraction must finish before either direction reopens");
         advanceMagneticHandlers(now+magneticUnclaimedMs+magneticReturnMs,[lane]);
       }
       assert(!magneticPickupLocked(lane));
       assert(laneSides.every(side=>canRead(side)));
     }else{
       assert.equal(lead.phase,"retracting");
       assert(!hasMagneticWarning(lane));
       assert.equal(gateAudio(lane).announcements.length,0);
       assert.equal(gateAudio(lane).system,null);
       advanceMagneticHandlers(lead.readyAt,[lane]);
       assert(!lane.ticketOutlets.tx);
       if(scenario==="magnetic"){
         assert.equal(next.phase,"returning");
         advanceMagneticHandlers(next.readyAt,[lane]);
         assert.equal(lane.ticketOutlets.tx,next);
       }
     }
   `);
 }
 e.fixture("tx");
 context.runTrafficTest(`
   const lane=activeLane(),point=magneticPoint(lane,"tx","inlet");
   lane.ticketOutlets={};
   const keep={type:"pass",count:1,kind:"adult",selected:false};
   const insert={type:"single",count:1,kind:"adult",selected:true,entry:null};
   passenger.magneticInventory=[keep,insert];
   Object.assign(passenger,{x:point[0],z:clamp(point[2]-lane.offset,-lane.width/2,lane.width/2)});
   selectMagneticBatch(passenger);
   insertMagnetic(performance.now());
   assert.deepEqual(lane.ticketHandler.media.sheets,[insert]);
   assert.deepEqual(passenger.magneticInventory,[keep]);
 `);
 e.fixture("tx");
 context.runTrafficTest(`
   const lane=activeLane(),reader=readCandidate(passenger,"tx"),now=performance.now();
   lane.ticketOutlets={};
   passenger.selectedCards=new Set(["A","B"]);
   byId("card-response").value="sf";
   const histories=[cards.A.history.length,cards.B.history.length];
   const balances=[cards.A.balance,cards.B.balance];
   Object.assign(passenger,{x:reader.position[0],z:reader.position[2]});
   fare.repeatCard="A";
   startPassengerTap();
   assert.deepEqual(fare.read.cardIds,["A","B"]);
   assert.equal(fare.read.response,"multiple-cards");
   handleFareClock(now+cardProcessingMs);
   assert.equal(fare.errorKind,"multiple-cards");
   assert.equal(fare.credits.length,0);
   assert.deepEqual([cards.A.history.length,cards.B.history.length],histories);
   assert.deepEqual([cards.A.balance,cards.B.balance],balances);
 `);
 e.fixture("tx");
 context.runTrafficTest(`
   const lane=activeLane(), now=performance.now();
   lane.ticketOutlets={};
   byId("magnetic-kind").value="admission";
   byId("magnetic-entry-record").value="none";
   const [first]=issueMagneticSheets("tx");
   byId("magnetic-entry-record").value="entered";
   const [second]=issueMagneticSheets("tx");
   assert.notEqual(first.serial,second.serial);
   assert.equal(first.entry,null);
   const prior=second.entry;
   assert(prior);
   first.selected=second.selected=true;
   passenger.magneticInventory=[first,second];
   selectMagneticBatch(passenger);
   const inlet=magneticPoint(lane,"tx","inlet");
   Object.assign(passenger,{x:inlet[0],z:clamp(inlet[2]-lane.offset,-lane.width/2,lane.width/2)});
   insertMagnetic(now);
   const ticket=lane.ticketHandler;
   assert.equal(ticket.media.count,2);
   advanceMagneticHandlers(ticket.readyAt,[lane]);
   assert.equal(fare.errorKind,"magnetic-batch");
   assert.equal(fare.credits.length,0);
   assert.equal(first.entry,null);
   assert.equal(second.entry,prior);
   assert.deepEqual(ticket.media.sheets,[first,second]);
   byId("magnetic-entry-record").value="auto";
 `);
 if(!family){
   e.fixture("tx");
   context.runTrafficTest(`
     const lane=activeLane(), inlet=magneticPoint(lane,"tx","inlet");
     byId("magnetic-kind").value="blank";
     passenger.magneticInventory=issueMagneticSheets("tx");
     selectMagneticBatch(passenger);
     Object.assign(passenger,{x:inlet[0],z:clamp(inlet[2]-lane.offset,-lane.width/2,lane.width/2)});
     insertMagnetic(performance.now());
     const ticket=lane.ticketHandler;
     advanceMagneticHandlers(ticket.readyAt,[lane]);
     assert.equal(fare.errorKind,"magnetic-blank");
     assert.equal(monitorLaneState(lane,activeLaneIndex).status,"白紙券");
     assert.equal(fare.credits.length,0);
     byId("magnetic-kind").value="admission";
   `);
 }
 if(family){
   for(const [gate,side,returns] of [["transfer","tx",true],["transfer","rx",true],["direct","rx",false]]){
     e.fixture(side);
     context.runTrafficTest(`
       const lane=activeLane(), now=performance.now(), side=${JSON.stringify(side)};
       byId("station-gate-type").value=${JSON.stringify(gate)};
       lane.ticketOutlets={};
       const origin=side==="tx"?"conventional":"shinkansen";
       const entry={lane:1,at:12345,network:origin};
       const sheet={type:"admission",kind:"adult",entry,exit:null,count:1};
       if(stationIsTransfer()){
         assert.equal(magneticBatchError({...sheet,entry:null},side),"magnetic-sequence");
         assert.equal(magneticBatchError({...sheet,entry:{...entry,network:side==="tx"?"shinkansen":"conventional"}},side),"magnetic-sequence");
       }
       const media={...sheet,sheets:[sheet]};
       const ticket=lane.ticketHandler={side,phase:"reading",media};
       magneticReadResult(lane,ticket,now);
       assert.equal(fare.errorKind,null);
       assert.equal(fare.credits.length,1);
       if(${returns}){
         assert.equal(ticket.phase,"returning");
         assert.equal(media.sheets[0],sheet);
         assert.equal(sheet.entry.network,side==="tx"?"shinkansen":"conventional");
         assert.equal(sheet.exit,null);
         advanceMagneticHandlers(ticket.readyAt,[lane]);
         assert.equal(lane.ticketOutlets[side],ticket);
       }else{
         assert.equal(lane.ticketHandler,null);
         assert.equal(media.sheets.length,0);
         assert(!lane.ticketOutlets[side]);
       }
     `);
   }
   e.fixture("tx");
   context.runTrafficTest(`
     const lane=activeLane(), now=performance.now();
     const sheet=(type,kind="adult",entry=null)=>({type,kind,entry,count:1});
     const batch=(...sheets)=>({...sheets[0],sheets,count:sheets.length});
     assert.equal(magneticBatchError(batch(sheet("admission"),sheet("single")),"tx"),"magnetic-batch");
     assert.equal(magneticBatchError(batch(sheet("pass"),sheet("express")),"tx"),"magnetic-batch");
     assert.equal(magneticBatchError(batch(sheet("single"),sheet("express","child")),"tx"),"magnetic-batch");
     assert.equal(magneticBatchError(batch(sheet("express")),"tx"),"magnetic-incomplete");
     assert.equal(magneticBatchError(batch(sheet("single"),sheet("express","adult",{})),"tx"),"magnetic-sequence");
     assert.equal(magneticBatchError(batch(sheet("combined"),sheet("receipt")),"tx"),null);
     const valid=batch(sheet("single"),sheet("express"),sheet("connecting-base"),sheet("connecting-express"));
     lane.ticketOutlets={};
     const ticket=lane.ticketHandler={side:"tx",phase:"reading",media:valid};
     magneticReadResult(lane,ticket,now);
     assert.equal(fare.errorKind,null);
     assert.equal(fare.credits.length,1);
     assert.equal(fare.credits[0].ticketCount,4);
     assert(valid.sheets.every(item=>item.entry));
     assert.equal(ticket.phase,"returning");
   `);
   for(const [kind,name] of Object.entries({
     error:"pinpon","unpaid-announcement":"unpaid","retap-announcement":"retap","staff-announcement":"staff",
     "balance-announcement":process.env.GATE_MODEL==="eg30"?"eg30-balance":"balance","multiple-cards-announcement":"multiple-cards",
     "missing-shinkansen-announcement":"missing-shinkansen","ticket-check-announcement":"ticket-check",
     "ticket-unsupported-announcement":"ticket-unsupported","route-unavailable-announcement":"route-unavailable",
     "route-other-announcement":"route-other","combine-announcement":"combine","jam-announcement":"wait",
     "ticket-female":"ticket-female","ticket-male":"ticket-male",
   })){
     assertRecording(context.runTrafficTest(`recordingBuffer(chimeContext,${JSON.stringify(kind)})`),`${name==="balance"?"eg7000":name==="eg30-balance"?"eg30":"shinkansen"}/${name}.wav`);
   }
   for(const [response,voice] of [["multiple-cards","multiple-cards-announcement"],
     ["missing-shinkansen","missing-shinkansen-announcement"],["balance","balance-announcement"]]){
     e.fixture("tx");e.enter("tx");e.read("tx",response);advance(150);
     assert.equal(e.result().kind,response);
     assert.equal(e.result().sound,"error");
     context.runTrafficTest("gateAudio().system.source.onended()");
     advance(499);assert.equal(e.result().sound,undefined);
     advance(1);assert.equal(e.result().sound,voice);
     assert.equal(context.runTrafficTest("fare.credits.length"),0);
   }
   for(const [type,voice] of [["invalid","staff-announcement"],["combine","combine-announcement"],
     ["unsupported","ticket-unsupported-announcement"]]){
     e.fixture("tx");
     context.runTrafficTest(`
       const lane=activeLane();
       magneticReadResult(lane,{side:"tx",phase:"reading",media:{type:${JSON.stringify(type)},count:1,kind:"adult"}},
         performance.now());
       assert.equal(fare.credits.length,0);
       assert.equal(gateAudio().system.kind,"error");
       gateAudio().system.source.onended();
     `);
     advance(500);assert.equal(e.result().sound,voice);
   }
   e.fixture("tx");
   context.runTrafficTest(`
     const lane=activeLane(),now=performance.now();
     const ticket={side:"tx",phase:"returning",slot:"return",readyAt:now+100,
       owner:passenger.magneticOwner,media:{type:"single",kind:"adult",count:1}};
     lane.ticketHandler=ticket;
     assert(!flagUnclaimedMagnetic(lane,passenger,{side:"tx",completed:false},now));
     assert(flagUnclaimedMagnetic(lane,passenger,{side:"tx",completed:true},now));
     assert.equal(gateAudio(lane).system,null);
     assert.equal(gateAudio(lane).announcements.length,0);
   `);
   advance(100);
   assert.equal(e.result().sound,"error");
   context.runTrafficTest(`
     const lane=activeLane(),now=performance.now();
     assert.equal(eg7000MonitorContent(lane,"tx","out",now).art,"check-ticket");
     flagUnclaimedMagnetic(lane,passenger,{side:"tx",completed:true},now);
     assert.equal(gateAudio(lane).announcements.length,0,"Only one warning is queued per forgotten ticket");
     gateAudio(lane).system.source.onended();
   `);
   advance(499);assert.equal(e.result().sound,undefined);
   advance(1);assert.equal(e.result().sound,"ticket-check-announcement");
   const checkingTicket=context.runTrafficTest("gateAudio().system.source");
   advance(1700);
   assert.equal(context.runTrafficTest("activeLane().ticketOutlets.tx"),undefined,"The forgotten ticket is retracted on schedule");
   assert(!checkingTicket.stopped,"Retraction does not cut off the announcement");
   checkingTicket.onended();
   for(const [mode,voice] of [["stop","route-other-announcement"],["exit","route-unavailable-announcement"]]){
     e.fixture("tx");
     context.runTrafficTest(`
       const reader=readCandidate(passenger,"tx");
       Object.assign(passenger,{x:reader.position[0],z:reader.position[2]});
       laneMode=activeLane().mode=${JSON.stringify(mode)};
       startPassengerTap();
       assert.equal(fare.read,null);
     `);
     assert.equal(e.result().sound,voice);
   }
   e.fixture('tx');e.enter('tx');
   context.runTrafficTest(`
     assert(playSystemAnnouncement("staff-announcement"));
     globalThis.originalVoice=gateAudio().system.source;
   `);
   e.read('tx','unfinished');advance(500);
   assert.equal(e.result().electronic,1,"An active voice must never delay the electronic tone");
   context.runTrafficTest(`
     const lane=activeLane(),ticket={side:"tx",phase:"ready"};
     lane.ticketOutlets={tx:ticket};
     playTicketPickupVoice(lane,ticket);
     assert.equal(gateAudio().system.source,originalVoice);
     assert(!originalVoice.stopped);
     assert.deepEqual(gateAudio().announcements.map(item=>item.kind),["error","ticket-female"]);
     originalVoice.onended();
   `);
   advance(1);
   assert.equal(e.result().sound,'error');
   context.runTrafficTest('gateAudio().system.source.onended()');
   advance(499);assert.equal(e.result().sound,undefined);
   advance(1);assert.equal(e.result().sound,'retap-announcement');
   context.runTrafficTest('gateAudio().system.source.onended()');
   advance(1);assert.equal(e.result().sound,'ticket-female');
   context.runTrafficTest(`
     const lane=activeLane(),now=performance.now();
     const calling=gateAudio(lane).system.source;
     startFareError(fare,"tx","magnetic-jam",now);
     serviceJamAudio(lane,now);
     assert.equal(gateAudio(lane).system.source,calling);
     assert(!calling.stopped);
     calling.onended();
   `);
   advance(1);assert.equal(e.result().sound,'jam-announcement');
   e.fixture('tx');e.enter('tx');e.read('tx','unfinished');advance(500);
   assert.equal(e.result().sound,'error');
   context.runTrafficTest('gateAudio().system.source.onended()');
   advance(500);assert.equal(e.result().sound,'retap-announcement');
   context.runTrafficTest('gateAudio().system.source.onended()');
   e.decide('tx');
   assert.equal(e.result().sound,undefined,"閉扉しても同じ処理未了でチャイムを鳴らし直さない");
   advance(family?4999:2999);assert.equal(e.result().sound,undefined);
   advance(1);assert.equal(e.result().sound,'retap-announcement');
   e.retreat('tx');
   context.runTrafficTest('gateAudio().system.source.onended()');
   advance(3500);assert.equal(e.result().sound,undefined,"退出後は案内を繰り返さない");
 }
 e.fixture('tx');
 context.runTrafficTest(`
   const lane=activeLane(),now=performance.now();
   lane.mode="both";
   const ticket={side:"tx",phase:"ready",readyAt:now,slot:"return",media:{type:"pass"}};
   lane.ticketOutlets={tx:ticket};
   addFareCredit(fare,"adult","ICカード");
   assert(playSystemAnnouncement("unpaid-announcement"));
   const prior=gateAudio(lane).system.source;
   advanceMagneticHandlers(now+29999,[lane]);
   assert(!fare.errorKind);
   const fault=now+30000;
   advanceMagneticHandlers(fault,[lane]);
   assert.equal(fare.errorKind,"magnetic-detection");
   assert.equal(gateAudio(lane).system.source,prior);
   assert.equal(windowIndicator(fare,"tx","window-led-low",fault+500),"blue");
   for(const [elapsed,on] of [[0,true],[499,true],[500,false],[999,false],[1000,true]]){
     assert.equal(windowIndicator(fare,"tx","window-led-high",fault+elapsed),on?"red":"off");
     assert.equal(operatingRoofLamp("tx","top-red",fault+elapsed),on);
   }
   assert.equal(gateAudio(lane).detection??null,null);
   assert.equal(gateBlockedSide(lane),null);
   if(stationUseShinkansen){
     assert.equal(eg7000MonitorContent(lane,"tx","in",fault).art,"other-lane");
     assert.equal(eg7000MonitorContent(lane,"tx","out",fault).art,"ic-result");
     assert.equal(eg7000MonitorContent(lane,"rx","in",fault),null);
   }
   consumeFareCredit(fare,fare.credits[0],fault+1000);
   assert.equal(windowIndicator(fare,"tx","window-led-low",fault+1000),"red");
   assert.equal(restingFlapClosed(lane,farPair("tx")),true);
   if(stationUseShinkansen){
     for(const [side,position] of [["tx","in"],["tx","out"],["rx","in"]])
       assert.equal(eg7000MonitorContent(lane,side,position,fault).art,"other-lane");
     assert.equal(eg7000MonitorContent(lane,"rx","out",fault),null);
   }
   advanceMagneticHandlers(fault+1000,[lane]);
   prior.onended();
   assert.equal(gateAudio(lane).system.kind,"error");
   if(!stationUseShinkansen)assert.equal(gateAudio(lane).system.source.loop,true);
   gateAudio(lane).system.source.onended();
   advanceSystemAnnouncement(lane,performance.now()+500);
   assert.equal(gateAudio(lane).system.kind,stationUseShinkansen?"route-other-announcement":"error");
   gateAudio(lane).system.source.onended();
   if(stationUseShinkansen)assert.equal(gateAudio(lane).announcements[0].at,performance.now()+5000);
   assert(removeReadyMagneticFromOutlet(lane,ticket));
   advanceFare(fare,fault+1050,true);
   advanceMagneticHandlers(fault+1060,[lane]);
   advanceSystemAnnouncement(lane,performance.now()+5001);
   assert(!gateAudio(lane).system,"抜き取り直後に警報が再始動しない");
   advanceFare(fare,fault+1100,false);
   advanceSystemAnnouncement(lane,performance.now()+5001);
   assert(!fare.errorKind);
   assert(!gateAudio(lane).system);
 `);
 e.fixture('tx');
 const jamWait=context.runTrafficTest(`
   const lane=activeLane(),now=performance.now();
   lane.ticketHandler={side:"tx",phase:"reading",media:{type:"jam"}};
   magneticReadResult(lane,lane.ticketHandler,now);
   assert(operatingRoofLamp("tx","top-red",now));
   assert(!operatingRoofLamp("tx","top-red",now+500));
   assert(operatingRoofLamp("tx","top-red",now+1000));
   assert.equal(windowIndicator(fare,"tx","window-led-low",now),stationUseShinkansen?"off":"red");
   const sound=stationUseShinkansen?"jam-announcement":"error";
   assert.equal(gateAudio(lane).system.kind,sound);
   globalThis.firstJamSound=gateAudio(lane).system.source;
   const gap=stationUseShinkansen?recordingDuration(sound)+5000:1900;
   assert.equal(gateAudio(lane).jam.nextAt,now+gap);
   gap;
 `);
 advance(jamWait);
 context.runTrafficTest(`
   const lane=activeLane();
   const sound=gateAudio(lane).system.source;
   assert.notEqual(sound,firstJamSound);
   resetGateLane(lane,"試験");
   assert(sound.stopped);
   assert.equal(gateAudio(lane).system?.kind,stationUseShinkansen?"reset-announcement":undefined);
   finishLaneResets(lane.reset.endsAt,[lane]);
   assert.equal(fare.errorKind,null);
 `);
 e.fixture('tx');
 context.runTrafficTest(`
   const lane=activeLane(),now=performance.now();
   laneMode=lane.mode="entry";
   fare.side="tx";
   const credit=addFareCredit(fare,"adult","ICカード");
   assert(!operatingRoofLamp("tx","top-green",now),"A credit without an IC read does not light the green lamp");
   consumeFareCredit(fare,credit,now);
   const grace=stationUseShinkansen?5000:3000;
   assert.equal(fare.closeAt,now+grace);
   assert.equal(displayedFareCredit(fare,now),stationUseShinkansen?credit:null);
   assert.equal(restingFlapClosed(lane,"rx-end"),false);
   handleFareClock(now+grace-1);
   assert.equal(restingFlapClosed(lane,"rx-end"),false);
   handleFareClock(now+grace);
   assert.equal(restingFlapClosed(lane,"rx-end"),true);
   fare.side="tx";
   addFareCredit(fare,"adult","ICカード");
   updateFareOccupancy(fare,now,false);
   assert.equal(fare.surplusAt,now+(stationUseShinkansen?5000:4000));
 `);
 context.runTrafficTest(`
  if(typeof resetButtonMeshes!=="undefined"){
   stopPassenger();
   const a=newCabinet("aux","tx",0);
   const b=newCabinet("center","rx",cabinetWidth+standardClearance);
   const c=newCabinet("main","rx",2*(cabinetWidth+standardClearance));
   layoutProject={cabinets:[a,b,c],settings:{}};
   positionLanes();
   assert(layoutLanes.every(lane=>lane.valid));
   for(const cabinet of physicalCabinets){
    for(const end of ["entry","exit"]){
     const meshes=resetButtonMeshes.filter(button=>button.side===cabinet.front && button.end===end);
     assert.equal(meshes.length,4,"Upper and lower buttons both have a rim and a face");
     const lane=resetLaneForCabinet(cabinet,end);
     assert(lane?.valid);
     layoutLanes.forEach(item=>{item.reset=null;});
     resetGateLane(lane,"筐体ボタン");
     assert.deepEqual(layoutLanes.filter(item=>item.reset),[lane]);
    }
   }
  }
 `);
 context.runTrafficTest(`
  resetLayoutDraft();
  for(let i=0;i<3;i++)addLayoutLane("dual");
  commitLayoutDraft();
  for(const side of ["tx","rx"])for(const takeFirst of [true,false]){
   errorTest.fixture(side);
   const lane=activeLane(),now=performance.now();
   fare.side=side;
   const lead=Object.assign(addFareCredit(fare,"adult","ICカード",now),{side});
   const t=newSensorTraveler(newPassage());
   Object.assign(t.session,{side,lowerSeen:true,credit:lead});
   t.credit=lead;
   passage.traffic={tracks:[t]};
   const ticket=lane.ticketHandler={phase:"reading",side,owner:passenger.magneticOwner,media:{type:"expired",kind:"adult",count:1}};
   magneticReadResult(lane,ticket,now);
   assert.equal(fare.errorKind,"magnetic-expired");
   assert.equal(fare.errorTrack,null);
   assert(fare.errorSoundPending);
   assert.equal(gateBlockedSide(lane),null);
   assert(!gateAudio(lane).system);
   advanceMagneticHandlers(ticket.readyAt,[lane]);
   assert.equal(ticket.phase,"ready");
   const lamps=()=>["window-led-high","window-led-low"].map(part=>operatingWindowIndicator(lane,side,part,ticket.readyAt));
   assert.deepEqual(lamps(),["red","blue"]);
   if(takeFirst){
     // Only the ticket disappears. No new person enters or clears the lane.
     assert(fareOccupied());
     assert(removeReadyMagneticFromOutlet(lane,ticket));
     handleFareClock(ticket.readyAt);
     assert.equal(fare.errorKind,"magnetic-expired");
     handleFareClock(now+1999);
     assert.equal(fare.errorKind,"magnetic-expired");
     handleFareClock(now+2000);
     assert.equal(fare.errorKind,null);
     assert(fare.credits.includes(lead));
     assert.equal(fare.errorSoundPending,false);
   }
   t.done=true;
   const spentAt=now+2200;
   consumeFareCredit(fare,lead,spentAt,lane.mode);
   handleFareClock(spentAt);
   assert.equal(gateAudio(lane).system?.kind,takeFirst?undefined:"error");
   if(!takeFirst){
     assert.deepEqual(lamps(),["red","red"]);
     assert.equal(ticket.phase,"ready");
     assert(removeReadyMagneticFromOutlet(lane,ticket));
     handleFareClock(spentAt+1999);
     assert.equal(fare.errorKind,"magnetic-expired");
     assert(restingFlapClosed(lane,farPair(side)));
     handleFareClock(spentAt+2000);
     assert.equal(fare.errorKind,null);
   }
  }
  for(const side of ["tx","rx"]){
    errorTest.fixture(side);
    const lane=activeLane(), now=performance.now();
    errorTest.read(side,"unfinished");
    handleFareClock(now+500);
    const indicators=()=>[side,oppositeSide(side)].flatMap(s=>
      ["led","ic"].map(part=>gateIndicatorState(now+500,lane,s,part)));
    const before=indicators();
    assert.deepEqual(before,["stop","red","stop","off"]);
    assert(chooseLane(0));
    assert.notEqual(activeLane(),lane);
    assert.deepEqual(indicators(),before);
    advanceIdleLanes(now+2499);
    assert.equal(lane.fare.errorKind,"unfinished");
    advanceIdleLanes(now+2500);
    assert.equal(lane.fare.errorKind,null);
  }
 `);
 // A second batch may be read before the first ticket is removed.
 // Exercise the same pickup and transport clock as player and station mode.
 for(const side of ["tx","rx"])for(const rejected of [false,true])for(const missed of [false,true]){
   e.fixture(side);
   context.runTrafficTest(`
     const lane=activeLane(),now=performance.now(),side=${JSON.stringify(side)};
     const rejected=${rejected},missed=${missed};
     lane.ticketOutlets={};
     function feed(owner,kind,type,at){
       const media={type,kind,count:1,entry:side==="rx"?{network:"shinkansen"}:null};
       const ticket=lane.ticketHandler={owner,phase:"reading",side,transfer:false,media,readyAt:at};
       advanceMagneticHandlers(at,[lane]);
       return ticket;
     }
     const first=feed(passenger.magneticOwner,"adult","pass",now);
     advanceMagneticHandlers(first.readyAt,[lane]);
     const next=feed(Symbol(),"child",rejected?"expired":"pass",now+800);
     assert.equal(next.phase,"waiting-outlet");
     assert.equal(fare.credits.length,rejected?1:2);
     assert.equal(fare.ticketInfo.length,1);
     assert.equal(displayedFareCredit(fare,now+810),first.credit);
     assert.equal(fare.errorKind,null);
     assert(!fare.errorSoundPending);
     assert.equal(lane.ticketOutlets[side],first);
     const takeAt=now+1100;
     if(missed){
       consumeFareCredit(fare,first.credit,takeAt,lane.mode);
       flagDepartedMagnetic(lane,passenger,side,takeAt);
       assert.equal(first.phase,"retracting");
       assert(!first.unclaimed && first.retractForSuccessor);
     }else lane.ticketPickup={traveler:passenger,ticket:first,at:takeAt};
     const free=missed?first.readyAt:takeAt;
     advanceMagneticHandlers(free-1,[lane]);
     assert.equal(fare.errorKind,null);
     assert.equal(next.phase,"waiting-outlet");
     advanceMagneticHandlers(free,[lane]);
     assert.equal(first.phase,missed?"retracted":"taken");
     assert.equal(next.phase,"returning");
     assert.equal(next.startedAt,free);
     if(rejected){
       assert.equal(fare.errorKind,"magnetic-expired");
       assert.equal(fare.errorStartedAt,free);
       assert.equal(fare.magneticErrorTicket,next);
       assert.equal(fareErrorHeld(fare),!missed);
     }else{
       assert.equal(fare.errorKind,null);
       assert.equal(fare.ticketInfo.length,1);
       assert.equal(displayedFareCredit(fare,free+50),next.credit);
       assert.equal(roofLampCredit(lane),next.credit);
     }
     advanceMagneticHandlers(free+magneticReturnMs,[lane]);
     assert.equal(lane.ticketOutlets[side],next);
     assert.equal(next.phase,"ready");
     assert.equal(lane.ticketHandler,null);
     assert.equal(fare.credits.length,2-Number(missed)-Number(rejected));
   `);
 }
 // The holder of a rejected IC can pass on an unreserved surplus. This
 // starts an outside interval; a different rider spending a credit does not.
 if(!family)context.runTrafficTest(`
   window.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
   window.speechSynthesis={getVoices:()=>[{lang:"ja-JP",localService:true}],
     speak(speech){this.current=speech;},cancel(){this.current=null;}};
 `);
 for(const side of ["tx","rx"])for(const response of ["balance","unfinished"]){
  for(const surplus of [false,true]){
   e.fixture(side);
   if(surplus)context.runTrafficTest(`
     fare.side=${JSON.stringify(side)};
     addFareRight(fare);markFareSurplus(fare);
   `);
   e.read(side,response);advance(response==="balance"?150:500);
   if(surplus){
    e.decide(side);
    advance(2300);
    assert.equal(e.result().kind,response);
    assert.equal(e.result().sound,undefined);
    context.runTrafficTest(`
      const side=${JSON.stringify(side)},lane=activeLane(),now=performance.now();
      assert.equal(fare.credits.length,1);
      assert.equal(gateBlockedSide(),null);
      errorTest.frame([boundaryBeams[oppositeSide(side)]]);
      errorTest.frame([]);
      assert.equal(fare.credits.length,0);
      assert(!lane.unpaidAlarm);
      assert.equal(flapPositions[farPair(side)].to,1);
      assert.equal(fare.errorMinimumUntil,now+2000);
      const lamps=ms=>["high","center","low"].map(zone=>operatingWindowIndicator(lane,side,"window-led-"+zone,now+ms));
      if(fare.errorKind==="unfinished" && !stationUseShinkansen){
        assert.deepEqual(lamps(0),["red","red","off"]);
        assert.deepEqual(lamps(275),["off","off","off"]);
        assert.deepEqual(lamps(550),lamps(0));
      }else if(fare.errorKind==="balance")assert.deepEqual(lamps(0),["red","red","red"]);
    `);
   }
   const quiet=response==="unfinished" && !family;
   assert.equal(e.result().sound,quiet?undefined:"error");
   const elapsed=quiet?0:Math.ceil(context.runTrafficTest('recordingDuration("error")'))+45;
   if(!quiet){
    advance(elapsed);
    context.runTrafficTest("gateAudio().system.source.onended()");
    assert.equal(e.result().sound,response==="unfinished"?"retap-announcement":"balance-announcement");
    if(!family)context.runTrafficTest('assert.match(window.speechSynthesis.current.text,/残額/)');
   }
   advance(1999-elapsed);assert.equal(e.result().kind,response);
   advance(1);assert.equal(e.result().kind,null);
   if(!quiet){
    assert.equal(e.result().sound,response==="unfinished"?"retap-announcement":"balance-announcement");
    context.runTrafficTest(`
      const audio=gateAudio();
      if(audio.system.speech)audio.system.speech.onend({type:"end"});
      else audio.system.source.onended();
      assert.equal(audio.announcements.length,0);
    `);
   }
  }
 }
 if(!family)for(const side of ["tx","rx"]){
   e.fixture(side);
   context.runTrafficTest(`
     const lane=activeLane(),side=${JSON.stringify(side)},now=performance.now();
     lane.ticketOutlets={};
     const feed=(type,owner,at)=>{
       const media={type,entry:side==="rx"?{}:null,count:1,kind:"adult"};
       const item=lane.ticketHandler={side,owner,media,phase:"reading",readyAt:at};
       advanceMagneticHandlers(at,[lane]);
       return item;
     };
     const receipt=feed("receipt",Symbol(),now);
     advanceMagneticHandlers(receipt.readyAt,[lane]);
     assert.equal(receipt.phase,"ready");
     assert(!hasMagneticWarning(lane));
     const next=feed("pass",passenger.magneticOwner,now+7500);
     assert.equal(next.phase,"waiting-outlet");
     assert.equal(receipt.phase,"retracting");
     advanceMagneticHandlers(receipt.readyAt,[lane]);
     assert.equal(next.phase,"returning");
     advanceMagneticHandlers(next.readyAt,[lane]);
     assert.equal(lane.ticketOutlets[side],next);
     assert.equal(lane.ticketHandler,null);
     assert.equal(fare.credits.length,1);
     assert.equal(gateAudio().system,null);
     lane.ticketPickup={traveler:passenger,ticket:next,at:next.readyAt+100};
     advanceMagneticHandlers(now+31000,[lane]);
     assert.equal(next.phase,"taken");
     assert.equal(fare.errorKind,null);
     assert(!hasMagneticWarning(lane));
   `);
   for(const take of [false,true]){
     e.fixture(side);
     context.runTrafficTest(`
       const lane=activeLane(),side=${JSON.stringify(side)},now=performance.now();
       const ticket={side,owner:passenger.magneticOwner,phase:"ready",slot:"return",readyAt:now,
         media:{type:"pass",kind:"adult",count:1}};
       lane.ticketOutlets={[side]:ticket};
       assert(flagDepartedMagnetic(lane,passenger,side,now));
       assert(!flagDepartedMagnetic(lane,passenger,side,now+10));
       assert.equal(monitorLaneState(lane,activeLaneIndex).status,"取り忘れ");
       assert.equal(eg40MonitorContent(lane,side,now).caption,"お確かめください");
       assert.equal(eg40MonitorContent(lane,oppositeSide(side),now),null);
       assert.equal(gateAudio().system.kind,"error");
       assert.equal(gateAudio().announcements.length,0);
       if(${take}){
         lane.ticketPickup={traveler:passenger,ticket,at:now+85};
         advanceMagneticHandlers(now+85,[lane]);
       }
       gateAudio().system.source.onended();
     `);
     advance(500);
     assert.equal(e.result().sound,take?undefined:"ticket-check-announcement");
     if(!take)context.runTrafficTest(`
       assert.match(window.speechSynthesis.current.text,/乗車券をお確かめください/);
       gateAudio().system.speech.onend({type:"end"});
     `);
     advance(1700);
     context.runTrafficTest(`
       const lane=activeLane();
       assert(!magneticPickupLocked(lane));
       assert.equal(monitorLaneState(lane,activeLaneIndex).status,"");
       assert.equal(eg40MonitorContent(lane,${JSON.stringify(side)},performance.now()),null);
     `);
   }
 }
 if(!family)context.runTrafficTest('delete window.SpeechSynthesisUtterance;delete window.speechSynthesis;');
 console.log('両方向のICエラー発生から2秒、本人の退出、先行者の通過と券のみの抜き取り、号機切替、閉扉後の再タッチを確認');
};
