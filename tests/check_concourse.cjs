module.exports=({context,assert})=>{
  context.assert=assert;
  context.runTrafficTest(`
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
  `);
};
