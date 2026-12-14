module.exports=({context,assert})=>{
  context.assert=assert;
  context.runTrafficTest(`
    {
      const roster=Array.from({length:128},(_,i)=>createStationClerk("test-"+i,"guard",{},332));
      assert(new Set(roster.map(p=>p.figure.jaw)).size>100);
      assert.equal(new Set(roster.map(p=>p.figure.stationFeminine)).size,2);
      const person=roster[0];
      assert.deepEqual(person.figure,createStationClerk(person.id,"guard",{},332).figure);
      const head=passengerDimensions(person).head;
      const profile=passengerHeadDetailVertices(head,person.figure,true);
      assert.equal(profile,passengerHeadDetailVertices(head,person.figure,true));
      for(const part of profile.geometry)assert(part.vertices.every(Number.isFinite));
      const depth=y=>-passengerFaceDepth(head,0,head.center+head.ry*y);
      assert(depth(-.25)>depth(-.5) && depth(-.5)>depth(-.84));
    }
    {
      const fixture={x:1.6,z:1.1,length:1.18,yaw:0,opening:"backward",swingDegrees:65};
      const door=decodeStationFixtures({fenceDoor:fixture},true).fenceDoor;
      assert.equal(door.swingDegrees,65);
      stationFixtures.fenceDoor=door;
      const gate=stationFenceDoorState("fenceDoor");
      assert(toggleStationFenceDoor("fenceDoor"));
      assert(!gate.motion && gate.remote && !stationTraffic.size);
      for(let i=0;i<35;i++)stepStationGateClock(i*25);
      assert(Math.abs(gate.angle+65*Math.PI/180)<1e-6);
      assert(!gate.remote);
      assert(toggleStationFenceDoor("fenceDoor"));
      for(let i=35;i<70;i++)stepStationGateClock(i*25);
      assert.equal(gate.angle,0);
      assert(!gate.authorized);
      stationGateTime=null;
      stationFenceStates.clear();
      delete stationFixtures.fenceDoor;
      stationNavigationCache.clear();
    }
    const height={tx:[],rx:[]};
    for(const side of ["tx","rx"])for(const delay of [66,400]){
      const track=newPassage();
      const step=(beams,at)=>samplePassage(track,new Set(beams),height,"and",at);
      step([boundaryBeams[side]],0);
      step([],33);
      assert.equal(track.side,null);
      step([terminalBeams[side][1]],55);
      step([terminalBeams[side][1],lowerPassageBeams[side]],33+delay);
      assert.equal(track.side,delay===66?side:null);
      if(track.side)assert.equal(track.travelSide,oppositeSide(side));
    }
    {
      const blocks=[{x:0,z:0,c:1,s:0,left:-.3,right:.3,low:-.3,high:.3}];
      const walker={x:-1,z:.12},other={x:-1,z:-.12};
      const graph=stationCornerGraph(blocks);
      const a=stationHallWaypoint(walker,1,.12,blocks);
      const b=stationHallWaypoint(other,1,-.12,blocks);
      assert.equal(stationCornerGraph(blocks),graph);
      assert(a.z>.3 && b.z<-.3,"経路を共有しても各自の位置から回り込む側を選ぶ");
      assert.notEqual(stationCornerGraph([...blocks]),graph);
      assert.equal(stationHallWaypoint(walker,1,.12,[]).x,1);
    }
    for(const wall of [false,true]){
      const m=stationMeters,dt=.04;
      const a={x:-.38*m,z:0,facing:-Math.PI/2},b={x:.38*m,z:0,facing:Math.PI/2};
      const clear=(x,z)=>!wall || z>=-1e-8;
      for(let i=0;i<60;i++){
        for(const [actor,sign,other] of [[a,1,b],[b,-1,a]]){
          const before={...actor};
          const [x,z]=stationResolveBodyContact(actor,actor.x,actor.z,
            actor.x+sign*dt*m,actor.z*.95,[other],dt,40*i,clear,true);
          assert(clear(x,z));
          assert(Math.hypot(x-before.x,z-before.z)<=.05*m);
          assert(Math.hypot(x-other.x,z-other.z)>.26*m);
          Object.assign(actor,{x,z});
        }
      }
      assert(a.x>.5*m && b.x<-.5*m,"対面で止まらず、壁際でも相手の空けた側を通る");
    }
    const near=stationCrossingForecast(1,1,1,-1,.3,1.2);
    assert(near && near.crossing && near.time===1);
    assert(!stationCrossingForecast(1,1,1,1,.3,1.2));
    const station={lane:activeLane()},p=makeStationActor("tx",{figure:"man",baggage:""});
    const start=gateLocalPoint(station.lane,.96,0);
    p.routeStrategy="inspect";
    const cost=cue=>stationRouteCost(station,p,start.z,0,start,cue);
    assert(cost({count:3,headway:2.5})>cost({count:3,headway:.72,flow:true}));
    byId("station-environment").value="interior";
    drawStationEnvironment([1,.5,0]);
    const built=stationInterior;
    assert(built.parts.length>10 && built.parts.every(part=>part.count>0));
    drawStationEnvironment([0,10,0]);
    assert.equal(built,stationInterior);
    byId("station-environment").value="simple";
    drawStationEnvironment([0,10,0]);
    assert(stationCounterMesh("standard").length<16);
    const office=stationCounterMesh("office");
    assert(office.some(mesh=>mesh.officeRoof));
    assert.equal(stationCounterMesh("office"),office);
    assert.deepEqual(stationCounterFootprint({style:"office"})[1],[-2,-.24,-1.55,1.55]);
    const custom=decodeStationDecor({surface:"check",ceiling:5.5,paving:"custom",paths:[[1,2,3,4],[3,4,3,4]]});
    assert.equal(stationPavingPaths(custom,false,[],layoutFrame(layoutProject)).length,2);
    assert.throws(()=>decodeStationDecor({...custom,ceiling:0}));
    assert.throws(()=>decodeStationDecor({...custom,paths:[[0,Infinity,0,0]]}));
    assert.equal(decodeStationDecor().surface,"auto");
    const item={level:"below",yaw:0,x:0,z:0};
    drawStationEscalatorSteps(item,500);
    assert.equal(stationFacilityMeshes.get("escalator-tread:below").length,3);
    for(const level of ["above","below"])assert(stationPortalMesh("escalator",level).every(part=>part.color[3]===1));
    const crowd=Array.from({length:24},(_,i)=>makeStationActor("tx",{figure:i%2?"woman":"man",baggage:"",phone:false}));
    const frames=24;
    let updates=0;
    stationRenderEye=[12*stationMeters,.5,0];
    for(let i=0;i<frames;i++)for(const p of crowd){
      advancePassengerGait(p,p.speed/60,1/60);
      const t=1000+i*1000/60;
      drawPassenger(t,false,p,0);
      if(stationPassengerMeshes.get(p).built===t)updates++;
    }
    const total=crowd.length*frames;
    assert(updates<total*.55 && updates>total*.25);
    console.log("遠景の歩行姿勢更新",updates,"/",total);
    const actor=crowd[0];
    actor.cardHeld=true;
    advancePassengerGait(actor,actor.speed/60,1/60);
    drawPassenger(1384,false,actor,0);
    assert.equal(stationPassengerMeshes.get(actor).built,1384);
    assert(ensureStationRuntime());
    const runtime=stationTraffic.get(activeLane().id);
    const rider=makeStationActor("tx",{figure:"man",wheelchair:true});
    const companion=makeStationCompanion(rider);
    rider.clearedGate=true;
    assert(Number.isFinite(companion.queueOffset));
    Object.assign(companion,gateLocalPoint(runtime.lane,1.04,companion.queueOffset));
    stationDestinations.push({p:companion,state:"arrival",target:runtime.lane.id});
    stepStationConcourse(performance.now(),.04);
    assert(runtime.queues.tx.includes(companion),"先に通過した車いす利用者の付き添いも列に合流できる");
    assert(!stationDestinations.some(it=>it.p===companion));
    {
      byId("station-mix-enabled").checked=true;
      byId("station-season").value="summer";
      byId("station-staff-uniform").value="season";
      assert.equal(stationStaffUniformFor({}),"summer");
      assert.equal(stationTravelPurposes.length,12);
      for(const [i,purpose] of stationTravelPurposes.entries()){
        stationTravelPurposes.forEach((_,j)=>{byId("station-share-"+j).value=i===j?"3.5":"0";});
        const p=stationNextArrival("tx",{...readStationProfile(),errors:0});
        assert.equal(p.purpose,purpose);
        assert.equal(p.season,"summer");
        if(purpose==="admission")assert.equal(p.magneticTicket.type,"admission");
        if(purpose==="pupil")assert.equal(p.kind,"child");
        if(purpose==="senior")assert(p.figure.stoop);
      }
      byId("station-share-11").value="0";
      assert.equal(stationComposition(),null);
      byId("station-season").value="winter";
      assert.equal(stationStaffUniformFor({}),"jacket");
    }
    {
      const positions={rear:[-2.4,0],left:[-1.32,1.95],right:[-1.32,-1.95]};
      assert.deepEqual(stationOfficeEntries({entries:[]}),["rear"]);
      for(const side of Object.keys(positions)){
        const office={x:0,z:0,yaw:90,style:"office",entries:[side],doors:true};
        stationFixtures.counter=office;
        stationNavigationCache.clear();
        const point=([x,z])=>stationFixturePoint(office,[x*stationMeters,0,z*stationMeters]);
        const [cx,,cz]=point([-1.32,0]);
        for(const [wall,position] of Object.entries(positions)){
          const [x,,z]=point(position);
          assert.equal(stationClearSegment(x,z,cx,cz,stationEquipmentObstacles(actor,true)),side===wall);
          assert(!stationClearSegment(x,z,cx,cz,stationEquipmentObstacles(actor,false)));
        }
      }
      delete stationFixtures.counter;
      stationNavigationCache.clear();
      for(const yaw of [0,90,180,270]){
        const fixture={yaw,opening:"forward"};
        const signed=stationFenceSwingSign(fixture,-1);
        assert.equal(signed,stationFenceSwingSign(fixture,1));
        assert.equal(signed,yaw<180?1:-1);
        fixture.opening="backward";
        assert.equal(stationFenceSwingSign(fixture,1),-signed);
        fixture.opening="both";
        assert.equal(stationFenceSwingSign(fixture,-1),-stationFenceSwingSign(fixture,1));
      }
    }
    {
      const portal={id:"stairs",lateral:0};
      const trip={portal,arriving:true,stairs:{distance:.2}};
      stationDestinations.push({portalTrip:trip});
      assert(!stationStairClear(portal,true));
      assert(stationStairClear({...portal,lateral:.52},false));
      trip.stairs.distance=2;
      assert(stationStairClear(portal,true));
      assert(!stationStairClear(portal,false));
      stationDestinations.pop();
      assert(stationStairClear(portal,false));
    }
    for(const level of ["above","below"]){
      const m=stationMeters,dir=level==="above"?1:-1,side=dir>0?"rx":"tx";
      const fixture={x:-3*dir,z:stationCenter(),yaw:dir>0?0:180,side,level};
      stationFixtures.elevator=fixture;
      stationNavigationCache.clear();
      const before=stationTime;
      stationTime=0;
      const make=(side,i)=>makeStationActor(side,{figure:"man",baggage:"",wheelchair:i===0,phone:false});
      const entry=stationPortalPoints(make(side),side,true)[0];
      const exit=stationPortalPoints(make(side),side,false)[0];
      const incoming=Array.from({length:4},(_,i)=>startStationPortalTrip(
        {p:make(side,i),returning:i===3},i===3?exit:entry,true,0));
      assert.equal(incoming[3].portalTrip.portal.lateral,entry.lateral,"復路も乗車列の反対側に降りる");
      const car=incoming[0].portalTrip.lift;
      assert(!stationLiftArrivalFits("elevator",0));
      const waiting=Array.from({length:5},(_,i)=>{
        const p=make(oppositeSide(side),i);
        Object.assign(p,{x:exit.x+.65*i*m*dir,z:exit.z,passed:true});
        return {p,state:"depart",x:stationApronX(-dir,stationDepth-.08),z:p.z};
      });
      const obstruction={p:Object.assign(make(side),{x:entry.x,z:entry.z})};
      stationDestinations.push(...incoming,...waiting,obstruction);
      for(let i=0;i<1100 && waiting.some(item=>!item.done);i++){
        stationTime+=50;
        if(stationTime>car.exitAt+2500)obstruction.done=true;
        refreshStationPeople();
        for(const item of stationDestinations){
          if(item.done || item===obstruction)continue;
          if(item.portalTrip)placeStationPortalTraveler(item,stationTime,.05);
          else if(waiting.includes(item))walkStationToExit(item,item.x,item.z,.05);
          else{
            const p=item.p;
            walkStationHall(p,fixture.x+2*dir,p.z,.05);
            if((p.x-fixture.x)*dir>1.35)item.done=true;
          }
        }
        if(stationTime===3000){
          const head=waiting[0].p,other=waiting[1].p;
          assert.equal(head.liftPosition,"landing");
          assert(stationWalkingPeople(other,true).includes(head));
          assert(stationPeopleInBounds(other,head.x,head.z,head.x,head.z,.1).some(e=>e.person===head));
          assert(stationWalkingBlocked(other,other.x,other.z,head.x,head.z,[head]));
          for(const a of waiting)for(const b of waiting)if(a!==b)
            assert(Math.hypot(a.p.x-b.p.x,a.p.z-b.p.z)>.40*m,"乗車待ちの身体が重ならない");
        }
        if(stationTime===car.exitAt+2500){
          assert(car.hold>0 && incoming.every(item=>item.portalTrip),"降り口が塞がっている間は車内で待つ");
        }
        stationPeopleGrid=null;
      }
      assert(incoming.every(item=>item.done) && waiting.every(item=>item.done),"降車後に定員を超える乗車列も次の便で解消");
      stationDestinations.splice(stationDestinations.indexOf(incoming[0]),incoming.length+waiting.length+1);
      stationPortalTrips.clear();
      delete stationFixtures.elevator;
      stationNavigationCache.clear();
      stationTime=before;
    }
    // Opposing streams in an open hall, with no gate or queue to wait for.
    {
      stationSeed=334;
      const m=stationMeters;
      for(const dir of [-1,1])for(let row=0;row<4;row++)for(let j=0;j<4;j++){
        const p=makeStationActor(dir>0?"tx":"rx",{figure:"man",baggage:j%3?"":"suitcase",bad:false});
        const x=1.75+(j-1.5)*.64*m,z=stationCenter()-dir*(1.35+row*.65)*m;
        Object.assign(p,{x,z,facing:dir>0?Math.PI:0});
        stationDestinations.push({p,state:"depart",x,z:stationCenter()+dir*4.1*m});
      }
      for(let frame=0;frame<900 && stationDestinations.some(it=>!it.done);frame++){
        stationTime+=50;
        refreshStationPeople();
        for(const it of stationDestinations){
          if(it.done)continue;
          const {p,x,z}=it,px=p.x,pz=p.z;
          walkStationHall(p,x,z,.05);
          assert(Math.hypot(p.x-px,p.z-pz)<.14*m,"一歩で瞬間移動しない");
          it.done=Math.abs(p.z-z)<.18*m;
        }
        stationPeopleGrid=null;
      }
      assert.equal(stationDestinations.filter(it=>!it.done).length,0,"対向する集団が全員通り抜ける");
    }
  `);
};
