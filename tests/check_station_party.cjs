module.exports=({context,assert})=>{
  context.assert=assert;
  const run=context.runTrafficTest;
  run(`
    if(layoutLanes.length===1){resetLayoutDraft();addLayoutLane("dual");assert(commitLayoutDraft());}
    const meters=stationMeters;
    const line=Array.from({length:5},(_,i)=>({x:1.28+.57*meters*i,z:activeLane().offset,bearing:0}));
    const queue=line.map((point,i)=>{
      const p=makeStationActor("tx",{figure:"man",magnetic:false,baggage:""});
      Object.assign(p,{x:point.x+(i?.38:0)*meters,z:point.z,reactionMs:180+55*i,
        moveSpeed:i?.81*meters:0,hallMotion:{x:i?-.81*meters:0,z:0,at:0}});
      return {p,queueIndex:i,lateralBias:0,gap:.57*meters};
    });
    const stoppedQueue={queue,queuePath:line};
    stationDestinations.push(...queue);
    let frontStoppedWhileTailMoving=false;
    for(let i=1;i<=88;i++){
      stationTime=i*40;
      refreshStationPeople();
      for(const item of queue.slice(1))stepStationPartyQueue(item,stoppedQueue,stationTime,.04);
      if(i>8 && Math.abs(queue[1].p.hallMotion.x)<.04*meters &&
        queue.at(-1).p.hallMotion.x<-.12*meters)frontStoppedWhileTailMoving=true;
    }
    assert(frontStoppedWhileTailMoving,"Braking travels toward the back of the queue");
    assert(queue[1].p.x<line[1].x-.035*meters,"Followers can close the gap instead of stopping at their original slot");
    stationDestinations.length=0;
    stationPeopleGrid=null;
    stationTime=null;
    const leaders=2;
    byId("station-group-type").value="school";
    const scenarios=[["tx",false,model.extras.station_shinkansen?26:120],["rx",false,26],["tx",true,26]];
    for(const [side,useFence,members] of scenarios){
      for(const [key,value] of [["count",members],["leaders",leaders]]){
        const field=byId("station-group-"+key);
        field.value=String(value);
        field.checkValidity=()=>true;
      }
      if(useFence || side==="rx"){
        const [low]=layoutBounds();
        const z=low-.66*stationMeters;
        stationFixtures.fenceDoor={...defaultStationFixture("fenceDoor"),x:stationBoundaryX(z),z,length:1.18,partyAllowed:useFence};
        stationNavigationCache.clear();
      }
      stationExtrasSeed=16179911;
      stationAccepting=false;
      assert(beginStationParty(side,true,false));
      const group=stationParty;
      if(!useFence){
        assert(group.lane);
        const ordered=[...stationTraffic.values()].map(station=>station.lane).sort((a,b)=>a.offset-b.offset);
        const ends=[ordered[0],ordered.at(-1)].filter(lane=>stationLaneDirection(lane,side));
        if(ends.length)assert(ends.includes(group.lane),"Use a bank end when it serves the party's direction");
      }
      group.intruderAt=null;
      assert.equal(Boolean(group.door),useFence);
      stationTime??=0;
      const start=stationTime;
      let widestGap=0,smallestGap=Infinity,peakWaiting=0,openedWithOperator=false;
      for(let time=40;time<=(members>100?320000:130000) && stationParty;time+=40){
        stepStationSlice(start+time);
        if(useFence && group.open && group.operator){
          assert.equal(stationFenceDoorState(group.id).angle,stationDoorRadians(group.door));
          openedWithOperator=true;
        }
        if(time%400)continue;
        const queue=group.queue;
        peakWaiting=Math.max(peakWaiting,queue.length);
        for(let i=1;i<queue.length;i++){
          const before=queue[i-1],after=queue[i];
          assert(before.p.number<after.p.number,"The approaching party has an ordered queue");
          if(before.readySince==null || after.readySince==null)continue;
          const gap=Math.hypot(after.p.x-before.p.x,after.p.z-before.p.z);
          widestGap=Math.max(widestGap,gap);
          smallestGap=Math.min(smallestGap,gap);
        }
      }
      assert(peakWaiting>=4,"The test must observe the party waiting in line");
      assert(widestGap-smallestGap>.08*stationMeters,"The distances between people in line must vary");
      assert.equal(group.crossed,members+leaders,"Every group member must clear "+(useFence?"the fence":"the automatic lane"));
      assert.equal(stationParty,null,"The route must be released when the group clears");
      if(useFence){
        assert(openedWithOperator,"A person must open the fence for the group");
        for(let i=0;i<500 && stationPartyClearances.size;i++)stepStationSlice(stationTime+40);
        assert.equal(stationFenceDoorState("fenceDoor").angle,0,"A person must close the fence after the group");
        delete stationFixtures.fenceDoor;
      }else{
        assert(!group.lane.stationGroupReserved);
        for(let i=0;i<500 && stationPartyClearances.size;i++)stepStationSlice(stationTime+40);
        assert(!group.lane.stationGroupOpening);
        assert(gateHumanDetectionEnabled(group.lane));
        delete stationFixtures.fenceDoor;
      }
      finishStation();
      stationNavigationCache.clear();
    }

    const [low]=layoutBounds();
    const z=low-.66*stationMeters;
    const door={...defaultStationFixture("fenceDoor"),x:stationBoundaryX(z),z,length:1.18};
    stationFixtures.fenceDoor=door;
    stationNavigationCache.clear();
    byId("station-group-count").value="9";
    byId("station-group-leaders").value="1";
    stationExtrasSeed=16179911;
    assert(beginStationParty("tx",true,false));
    const first=stationParty;
    assert.equal(first.door,door);
    first.intruderAt=null;
    const [c,s,x,hinge]=stationFenceDoorPose("fenceDoor",door,.06);
    const obstruction=makeStationActor("tx",{figure:"man",magnetic:false});
    const distance=door.length*stationMeters*.60;
    Object.assign(obstruction,{x:x+s*distance,z:hinge+c*distance});
    const blocker={p:obstruction,state:"walk",staffTask:true};
    stationDestinations.push(blocker);
    for(let i=0;i<2000 && stationParty===first;i++)stepStationSlice((stationTime??0)+40);
    assert(first.lane,"A fence that cannot open sends the same group to another usable entrance");
    assert.equal(first.crossed,first.total,"The rerouted party must finish instead of returning to spawn");

    stationDestinations.splice(stationDestinations.indexOf(blocker),1);
    assert(beginStationParty("tx",true,false),"A new call works during the same station operation");
    const next=stationParty;
    next.intruderAt=null;
    assert.equal(next.door,door);
    byId("station-group-count").value="6";
    assert(beginStationParty("tx",true,false),"A call during passage is accepted for the next arrival");
    assert.equal(stationParty,next);
    let last=null;
    for(let i=0;i<4000 && (stationParty || stationPartyRequest);i++){
      stepStationSlice(stationTime+40);
      if(stationParty && stationParty!==next){
        last=stationParty;
        last.intruderAt=null;
      }
    }
    assert.equal(next.crossed,10);
    assert.equal(last?.crossed,7,"The queued call uses its own group size and completes");
    assert.equal(stationParty,null);
    assert.equal(stationPartyRequest,null);

    assert.equal(last.door,door);
    const doorway=makeStationActor("tx",{figure:"man",magnetic:false});
    Object.assign(doorway,last.point(0,0));
    const lingering={p:doorway,state:"walk",staffTask:true};
    stationDestinations.push(lingering);
    stepStationSlice(stationTime+40);
    assert(stationPartyClearances.has("fenceDoor"),"The previous group's door cannot close while occupied");
    assert(!stationFenceDoorState("fenceDoor").motion);
    assert(beginStationParty("tx",true,false),"Waiting to close the door must not prevent another arrival");
    const following=stationParty;
    following.intruderAt=null;
    stationDestinations.splice(stationDestinations.indexOf(lingering),1);
    for(let i=0;i<2000 && stationParty;i++)stepStationSlice(stationTime+40);
    assert.equal(following.crossed,7);
    finishStation();

    const scale=stationMeters;
    stationFixtures.fenceDoor=door;
    stationFenceStates.delete("fenceDoor");
    Object.assign(stationFenceDoorState("fenceDoor"),{angle:.12,target:.12});
    stationFixtures.attendant={...defaultStationFixture("attendant"),side:"tx",yaw:0,patrol:false,
      x:door.x+.76*scale,z:door.z-.12*scale};
    for(const [side,dir] of [["tx",1],["rx",-1]]){
      const layout={side,x:door.x+dir*3.5*scale,yaw:dir>0?180:0,level:"below"};
      stationFixtures[side==="tx"?"stairs":"stairs-2"]={...defaultStationFixture("stairs"),...layout,z:door.z+2.2*scale};
      stationFixtures[side==="tx"?"escalator":"escalator-2"]={...defaultStationFixture("escalator"),...layout,
        z:door.z+4.5*scale,travel:side==="tx"?"up":"down"};
    }
    stationNavigationCache.clear();
    const students=model.extras.station_shinkansen?100:56;
    byId("station-group-count").value=String(students);
    byId("station-group-leaders").value="2";
    stationExtrasSeed=16179911;
    assert(beginStationParty("tx",true,false));
    const school=stationParty,staff=stationStaff.get("attendant");
    school.intruderAt=null;
    assert.equal(school.door,door);
    assert.equal(school.doors[0].openAngle,Math.PI/2,"A partially open leaf is opened fully before admitting a new group");
    assert(staff);
    const arrivals=new Set(),departures=new Set();
    let steppedAside=false,admittedBeforeClear=false;
    for(let i=0;i<9500 && (stationParty || stationPartyClearances.size ||
      stationDestinations.some(({p})=>p.stationPartyPermit===school));i++){
      stepStationSlice((stationTime??0)+40);
      if(school.open && school.operator===staff && stationPartyFlowClear(school,staff))steppedAside=true;
      if(school.open && !steppedAside && school.channels?.some(channel=>channel.entrants.length))admittedBeforeClear=true;
      for(const {p,portalTrip} of stationDestinations){
        if(p.stationPartyPermit!==school || !portalTrip)continue;
        assert.equal(portalTrip.portal.kind,"stairs");
        (portalTrip.arriving?arrivals:departures).add(p.number);
      }
    }
    assert(school.operator===staff,"The station employee opens the door");
    assert(steppedAside && !admittedBeforeClear,"The station employee steps out of the party's path");
    assert.equal(school.crossed,students+2,"All members cross even with an employee at the door");
    assert.equal(arrivals.size,students+2);
    assert.equal(departures.size,students+2);
    assert(!stationParty && !stationPartyClearances.size);
    assert.equal(stationFenceDoorState("fenceDoor").angle,0);
    finishStation();
  `);
  run(`
    for(const id of Object.keys(stationFixtures))delete stationFixtures[id];
    const S=stationMeters;
    for(const side of laneSides){
      const [left,right]=layoutBounds();
      const first={...defaultStationFixture("fenceDoor"),x:0,z:left-.86*S,length:1.2,yaw:0};
      stationFixtures.fenceDoor={...first,z:right+.78*S,partyAllowed:false};
      stationFixtures["fenceDoor-2"]=first;
      stationFixtures["fenceDoor-3"]={...first,x:1.82*S};
      stationNavigationCache.clear();
      const sets=stationPartyDoorSets(decodeStationFixtures(stationFixtures,true));
      assert.equal(sets.length,2);
      assert(validStationPartyDoors(sets));
      assert(!stationPartyRouteEnabled(sets[0]));
      sets[1].doors[0].door.partyAllowed=false;
      assert(!validStationPartyDoors(sets),"Cannot select half of a double fence");
      sets[1].doors[1].door.partyAllowed=false;
      assert(validStationPartyDoors(sets),"No enabled doors means automatic lane passage");
      stationExtrasSeed=16179911;
      stationAccepting=false;
      byId("station-group-count").value="10";
      byId("station-group-leaders").value="1";
      assert(beginStationParty(side,true,false));
      const group=stationParty,opened=new Set();
      group.intruderAt=null;
      assert.equal(group.doors.length,2);
      assert.equal(group.doors[0].id,side==="tx"?"fenceDoor-3":"fenceDoor-2");
      for(let i=0;i<2500 && (stationParty || stationPartyClearances.size);i++){
        stepStationSlice((stationTime??0)+40);
        for(const {id,gate,openAngle} of group.doors){
          if(gate.motion?.actor && gate.motion.opening)opened.add(id);
          if(stationParty && group.open)assert.equal(gate.angle,openAngle);
        }
        assert.equal(stationFenceDoorState("fenceDoor").angle,0);
      }
      assert.equal(opened.size,2);
      assert.equal(group.crossed,11);
      assert(!stationParty && !stationPartyClearances.size);
      assert(group.doors.every(({gate})=>!gate.angle && !gate.motion));
      finishStation();
    }
  `);
  console.log("団体が間隔の異なる列を作り、両方向の自動改札と柵の扉から全員通過することを確認");
};
