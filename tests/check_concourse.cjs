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
  `);
};
