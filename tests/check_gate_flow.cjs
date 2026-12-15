module.exports=({context,assert})=>{
 context.assert=assert;
 context.runTrafficTest(`
   // Run the real motor, passenger, detector, magnetic transport and LCD
   // together. The slower second read must reproduce an actual closure.
   resetLayoutDraft();
   for(let i=0;i<3;i++)addLayoutLane("dual");
   commitLayoutDraft();
   byId("station-gate-type").value=shinkansenOperator?"transfer":"direct";
   assert(ensureStationRuntime());
   stationOperating=true;
   stationSeed=1288;
   stationTime=0;
   const station=[...stationTraffic.values()].find(s=>hasLaneMagneticReader(s.lane,"tx"));
   const lane=station.lane,side="tx",riders=[];
   lane.mode="entry";
   lane.returnTicketGate=!shinkansenOperator;
   // The same physical leaves must allow an ordinary stop, incidental
   // contact when the stopping distance is too short, and a deliberate push.
   const pair=farPair(side), motor=station.flaps[pair];
   assert(hasPhysicalFlap(lane,pair));
   for(const [label,meters,speed,delay,forced] of [
     ["walking",1.14,1.16,310,false],["late",.28,1.85,630,false],["pushing",1.14,1.16,310,true]
   ]){
     const p=makeStationActor(side,{figure:"man",baggage:"",forcedPass:forced,phone:false,bad:false});
     Object.assign(p,{phase:forced?"push":"cross",x:barrierX[pair]+meters*stationMeters,z:0,facing:Math.PI/2,
       speed:speed*stationMeters,moveSpeed:speed*stationMeters,reactionMs:delay,queuedIn:station});
     station.actors.push(p);
     commandFlap(motor,1,true);
     let touched=false;
     withStationLane(station,()=>{
       for(let i=0;i<70 && p.x>barrierX[pair]-.2;i++){
         stationTime+=20;
         walkBetweenTravelers(station,p,p.x-.54,0,.02,1,true);
         if(p.flapContact)touched=true;
       }
     },p);
     assert.equal(touched,label!=="walking",label+" physical contact");
     assert.equal(p.pushedFlap===pair,forced,label+" pushed through");
     assert.equal(p.x<barrierX[pair],forced,label+" final position");
     if(!forced)assert.equal(p.moveSpeed,0,label+" braking");
     station.actors.splice(station.actors.indexOf(p),1);
     commandFlap(motor,0,true);
   }
   let held=0,braked=0;
   for(let frame=0;frame<270;frame++){

     if(frame===0 || frame===65 || frame===105){
       const p=makeStationActor(side,{magnetic:true,phone:false,bad:false,count:frame===65?maxMagneticBatch:1,
         figure:"man",baggage:"",hurry:false});
       Object.assign(p,{speed:1.45*stationMeters,stopAtReader:false,forcedPass:false,leavePaperBehind:false});
       // A former queue's deadline must not fire in the new queue.
       p.queueProgress={at:stationTime-12000,remaining:.01};
       p.queueExit=true;
       enqueueStationActor(station,p);
       assert.equal(p.queueProgress,null);
       assert.equal(p.queueExit,false);
       riders.push(p);
     }

     stepStationSlice(stationTime+40);
     const display=end=>eg7000MonitorContent(lane,side,end,stationTime)?.art;
     const pending=lane.ticketHandler;
     if(shinkansenOperator && pending?.phase==="reading" && lane.unpaidAlarm && lane.unpaidAlarm.side===side){
       assert.equal(display("in"),"processing");
       assert.equal(display("out"),"ticket-1");
       if(station.flaps[farPair(side)].value>.98){
         held++;
         if(riders[1].moveSpeed<.01)braked++;
       }
     }
     if(shinkansenOperator && pending?.phase==="returning" && pending.media.count===4){
       assert.equal(display("out"),stationTime<pending.startedAt+50?undefined:"ticket-4");
     }
     for(const p of riders)assert(!p.pushedFlap);
   }
   if(shinkansenOperator)assert(held>10 && braked>5,"The traveler must stop during an actual provisional closure");
   assert(riders.every(p=>p.clearedGate && p.magneticTicket),JSON.stringify(riders.map(p=>[p.x,p.phase,!!p.magneticTicket,p.clearedGate,p.passed])));
   if(shinkansenOperator)assert.equal(eg7000MonitorContent(lane,side,"out",stationTime).art,"ticket-1");
 `);
};
