module.exports=({context,assert})=>{
  context.assert=assert;
  context.runTrafficTest(`
    {
      const savedTime=stationTime;
      for(const mode of ["exchange","idle","close"]){
        stationStaff.clear();
        Object.assign(stationFixtures,{attendant:{x:1.85,z:mode==="idle"?0:1,yaw:0},guard:{x:1.85,z:-1,yaw:180}});
        syncStationStaff();
        const a=stationStaff.get("attendant"),b=stationStaff.get("guard");
        a.z=mode==="idle"?0:mode==="close"?-.13:-1;
        b.z=mode==="close"?.13:1;
        a.returning=mode!=="idle";
        b.returning=true;
        let separation=Infinity,shift=0,finished=false;
        for(let f=0;f<260;f++){
          stationTime=10+40*f;
          refreshStationPeople();
          stepStationStaff(stationTime,.04);
          separation=Math.min(separation,Math.hypot(a.z-b.z,a.x-b.x));
          shift=Math.max(shift,Math.abs(a.x-a.home.x));
          if(Math.hypot(a.z-a.home.z,a.x-a.home.x)+Math.hypot(b.z-b.home.z,b.x-b.home.x)<.001){
            finished=true;
            break;
          }
        }
        assert(finished,"Both workers must reach their posts ("+mode+")");
        const minimum=mode==="exchange"?.48:.25;
        assert(separation>minimum*stationMeters,"Use shoulder clearance when the aisle is free ("+mode+")");
        assert(shift>.21*stationMeters,"Even a stationary worker steps out of the way ("+mode+")");
      }
      {
        const m=stationMeters;
        stationStaff.clear();
        stationFixtures.attendant={x:1.7,z:0,yaw:0,side:"tx",patrol:false};
        delete stationFixtures.guard;
        syncStationStaff();
        const watcher=stationStaff.get("attendant");
        const walker=makeStationActor("tx",{figure:"man",baggage:"",bad:false});
        const item={p:walker,state:"walk"};
        stationDestinations.push(item);
        const initial=watcher.facing;
        let shift=0;
        for(const clearance of [.49,0]){
          for(let i=0;i<85;i++){
            stationTime+=40;
            Object.assign(walker,{x:watcher.home.x+(.83-i*.042)*m,z:clearance*m,facing:Math.PI/2,
              hallMotion:{x:-1.05*m,z:0,at:stationTime}});
            refreshStationPeople();
            adjustStationPost(watcher,watcher.home,stationTime,.04);
            shift=Math.max(shift,Math.abs(watcher.z-watcher.home.z)/m);
            assert.equal(watcher.facing,initial,"A lateral step must not spin the attendant");
          }
          if(clearance)assert.equal(shift,0,"A passerby clearing the shoulders should not displace the attendant");
        }
        assert(shift>.1 && shift<.33);
        assert(Math.abs(watcher.z-watcher.home.z)<.01*m);
        stationDestinations.splice(stationDestinations.indexOf(item),1);
        stationPeopleGrid=null;
      }
      // There is no room to pass inside this 60 cm opening. The first
      // reachable space is outside one of the two ends.
      const m=stationMeters,center=1.43;
      stationStaff.clear();
      stationFixtures.attendant={x:center,z:2.25*m,yaw:180};
      stationFixtures.guard={x:center,z:-2.25*m,yaw:180};
      syncStationStaff();
      const workers=[stationStaff.get("attendant"),stationStaff.get("guard")];
      const walls=[-1,1].map(dir=>stationObstacle(stationWalkingRadius(workers[0]),
        [1,0,center+dir*.40*m,0],[-.1,.1,-1.09,1.09].map(v=>v*m)));
      const home=p=>Math.hypot(p.x-p.home.x,p.z-p.home.z)<.035*m;
      let backed=false;
      for(const p of workers){p.z=-p.home.z;p.returning=true;}
      for(let f=0;f<380 && !workers.every(home);f++){
        stationTime=10+40*f;
        refreshStationPeople();
        for(const p of workers){
          if(home(p))continue;
          const x=p.x,z=p.z;
          walkStationHallDirect(p,p.home.x,p.home.z,.04,false,walls);
          if(stationBackingUp(p) && (p.z-z)*Math.cos(p.facing)>.01*m)backed=true;
          assert(stationClearSegment(x,z,p.x,p.z,walls));
        }
      }
      assert(backed && workers.every(home),"A staff member steps back and yields outside the narrow passage");
      delete stationFixtures.attendant;
      delete stationFixtures.guard;
      stationStaff.clear();
      stationPeopleGrid=null;
      stationTime=savedTime;
    }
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
      const outlines=new Set();
      const traveler={...person,uniform:false,figure:{...person.figure,longHair:true,mask:false,glasses:false}};
      for(const hairStyle of Object.keys(stationHaircuts)){
        const [,hair]=passengerHeadDetailVertices(head,{...traveler.figure,hairStyle},false).geometry;
        assert(hair.vertices.every(Number.isFinite));
        assert(hair.triangles.every(i=>6*i<hair.vertices.length));
        outlines.add(hair.vertices.reduce((sum,v,i)=>sum+v*(i%6<3?i:0),0));
      }
      assert.equal(outlines.size,Object.keys(stationHaircuts).length);
      const open=passengerFacialFeatures(traveler,head,false,0);
      assert(open[1].length && !passengerFacialFeatures(traveler,head,false,0,1)[1].length);
      assert.equal(open,passengerFacialFeatures(traveler,head,false,0));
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
      const oldTime=stationTime;
      for(const yaw of [0,90])for(const opening of ["forward","backward"])for(const from of [1,-1]){
        const leaf=stationFixtures.fenceDoor={x:2.2,z:.3,length:1.18,yaw,opening,swingDegrees:90};
        stationNavigationCache.clear();
        const id="fenceDoor",state=stationFenceDoorState(id),m=stationMeters;
        const [c,s]=stationFenceDoorPose(id,leaf),[x,,z]=stationFenceHandle(id,leaf);
        const operator=createStationClerk("sample","attendant",{
          x:x+(from*c*.34-s*.30)*m,z:z-(from*s*.34+c*.30)*m,yaw:0,side:"tx"});
        for(const opening of [true,false]){
          assert(setStationFenceDoor(id,opening,operator,true));
          const target=state.target;
          let reached=false;
          for(let step=0;state.motion && step<210;step++){
            stationTime=(stationTime??0)+25;
            stepStationFenceMotion(id,state,stationTime,.025);
            if(!reached && state.motion?.reached!=null){
              if(opening && state.motion.pull)assert((operator.x-x)*s+(operator.z-z)*c>0,"Move to the latch side before pulling");
              reached=true;
            }
          }
          assert(reached && !state.motion && !operator.fenceMotion);
          assert.equal(state.angle,target);
        }
      }
      stationTime=oldTime;
      stationFenceStates.clear();
      stationNavigationCache.clear();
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
    {
      const before=stationTime,seed=stationSeed,serial=stationSerial,m=stationMeters;
      stationTime=10;
      const p=makeStationActor("tx",{figure:"woman",baggage:"",phone:false});
      Object.assign(p,{x:1.6,z:0,facing:0});
      const start=p.walk;
      let turning=0;
      for(let i=0;i<130;i++){
        stationTime+=40;
        walkStationActor(p,1.6,1.6*m,.04,false,1,[]);
        if(p.pivotWeight>.45 && p.walk!==start && p.z<.1*m)turning++;
      }
      assert(turning>3 && Math.abs(p.z-1.6*m)<.02*m,"Steps into an about-face from rest");
      for(const side of ["tx","rx"])for(const caseHand of [-1,1]){
        const actor=makeStationActor(side,{figure:caseHand===1?"woman":"man",baggage:"suitcase",largeCase:true,caseHand,phone:false});
        const dir=side==="tx"?1:-1;
        const lane={width:.58*m};
        let wide=0,largest=0,near=0;
        Object.assign(actor,{x:2*dir,z:dir*caseHand*-.027*m});
        for(let i=0;i<90;i++){
          actor.x-=.021*dir;
          stationTime+=40;
          advanceStationBaggage(actor,.021,.04,lane);
          advancePassengerGait(actor,.021,.04);
          if(Math.abs(actor.x)>.95)wide=Math.max(wide,Math.abs(actor.caseOffset));
          const {palm}=passengerLimbs(actor,stationTime).find(limb=>limb.armJoints?.side===caseHand).armJoints;
          const grip=stationBaggageGrip(actor,caseHand);
          largest=Math.max(largest,Math.hypot(...sub(passengerPlacement(actor).point(palm),grip)));
          if(Math.abs(actor.x)<.5){
            const [box]=stationBaggageBounds(actor);
            near=Math.max(near,Math.abs(box.center[2]+box.axes[0][2]*.32*m*caseHand));
          }
        }
        assert(wide>.085*m && near<lane.width/2 && largest<.012*m,"Case clears the cabinet while the palm keeps its grip");
      }
      for(const figure of ["man","woman","olderMan","olderWoman"])for(const caseHand of [-1,1]){
        const actor=makeStationActor("tx",{figure,baggage:"suitcase",caseHand,largeCase:caseHand>0,phone:false});
        // A newly spawned passenger can have to wait before taking a first step.
        advancePassengerGait(actor,0,.04);
        assert(Number.isFinite(actor.casePull),"A stationary case has a valid pose before its first movement");
        let maxGap=0;
        for(let i=0;i<26;i++){
          stationTime+=55;
          actor.facing+=i<13?.20:-.17;
          actor.hallMotion={x:-.45*Math.sin(actor.facing),z:-.45*Math.cos(actor.facing),at:stationTime};
          advanceStationBaggage(actor,.025,.055,null);
          advancePassengerGait(actor,.025,.055);
          const palm=passengerLimbs(actor,stationTime).find(l=>l.armJoints?.side===caseHand).armJoints.palm;
          const grip=stationBaggageGrip(actor,caseHand);
          const gap=Math.hypot(...sub(passengerPlacement(actor).point(palm),grip));
          maxGap=Math.max(maxGap,gap);
        }
        assert(maxGap<.004*m,"The suitcase pivots around the hand during turns ("+figure+", "+caseHand+")");
      }
      stationTime=before;
      stationSeed=seed;
      stationSerial=serial;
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
    assert.equal(custom.surfaceInside,"check","Legacy floor designs cover both sides");
    const newFloor=decodeStationDecor({...custom,surfaceInside:"slate"});
    assert.equal(newFloor.surface,"check");
    assert.equal(newFloor.surfaceInside,"slate");
    assert.throws(()=>decodeStationDecor({...custom,surfaceInside:"unsupported"}));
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
        const doors=stationRoomDoors();
        assert.equal(doors.length,1);
        const door=doors[0],[c,s,x,z]=door.pose;
        const r=.33*stationMeters;
        const crossing=[door.x-r*c,door.z+r*s,door.x+r*c,door.z-r*s,actor];
        assert(stationRoomDoorBlocks(...crossing));
        const visitor={x:door.x+c*r,z:door.z-s*r,manual:true};
        stationDestinations.push({p:visitor});
        for(let i=1;i<=20;i++)advanceStationRoomDoors(i*40,.04);
        assert.equal(door.t,1);
        const [a,b,X,Z]=door.pose;
        assert(Math.hypot(x-X,z-Z)<1e-8,"The hinge is stationary");
        assert(b*c-a*s<-.999,"Every door opens outward");
        assert(!stationRoomDoorBlocks(...crossing));
        stationDestinations.pop();
        for(let i=21;i<80;i++)advanceStationRoomDoors(i*40,.04);
        assert.equal(door.t,0);
        assert(stationRoomDoorBlocks(...crossing));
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
      assert.equal(car.occupied,6,"車椅子のスペースと一般客3人分");
      assert(stationLiftArrivalFits("elevator",0,3));
      assert(!stationLiftArrivalFits("elevator",0,3,1));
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
          const waitingOffsets=waiting.slice(1).map(item=>(item.p.hallExit.waitPoint.z-fixture.z)/m);
          assert(waitingOffsets.every(z=>Math.abs(z)>.64),"昇降口の正面を降車客に空ける");
          assert(Math.max(...waitingOffsets)-Math.min(...waitingOffsets)>1.3,"左右に分散して待つ");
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
      const group=Array.from({length:9},(_,i)=>startStationPortalTrip({p:make(side,i+1)},entry,true,0));
      const shared=group[0].portalTrip.lift;
      assert(group.every(r=>r.portalTrip.lift===shared) && shared.riders===9);
      assert(!stationLiftArrivalFits("elevator",0),"満員なら次の便を待つ");
      stationPortalTrips.clear();
      stationFixtures.stairs={...fixture,z:fixture.z+2.15*m};
      stationNavigationCache.clear();
      const light={...make(side,1),speed:1.35*m,purpose:"commute",largeCase:false,figure:{stoop:false}};
      const routes=stationPortalPoints(light,side,false);
      const stairs=routes.find(q=>q.kind==="stairs");
      assert(stairs && stationPortalEffort(light,stairs,2,false,0)<stationPortalEffort(light,exit,1,false,0),
        "身軽なら近くの階段がエレベーターより早い");
      assert(stationPortalPoints(make(side,0),side,false).every(q=>q.kind!=="stairs"));
      delete stationFixtures.stairs;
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
    finishStation();
  `);
  context.runTrafficTest(`
    if(layoutLanes.length===1){resetLayoutDraft();addLayoutLane("dual");assert(commitLayoutDraft());}
    let time=performance.now();
    const legacy={counter:{style:"glass",x:0,z:0,yaw:90}};
    assert.equal(decodeStationFixtures(legacy,true).counter.glassWidth,1.76);
    assert.equal(decodeStationFixtures(legacy,true).counter.glassLength,4.20);
    assert.equal(glassBoothSize({}).gap,1.30);
    assert.equal(glassBoothSize({}).half,1.80);
    let earlyApproaches=0;
    for(const [width,length] of [[1.20,3.4],[1.30,3.6],[1.80,4.2]])for(const yaw of [90,270]){
      const end=yaw===90?physicalCabinets.at(-1).offset:physicalCabinets[0].offset;
      const sign=yaw===90?1:-1;
      const counter={style:"glass",glassWidth:width,glassLength:length,x:0,z:end+sign*(cabinetWidth/2+(.37+width)*stationMeters),
        side:"tx",yaw,clerk:true,staffed:true,gate:"swing"};
      stationFixtures.counter=decodeStationFixtures({counter},true).counter;
      const edge=stationCounterEdge(stationFixtures.counter);
      assert(Math.abs(edge.gap/stationMeters-width)<1e-6);
      const outer=stationCounterFootprint(stationFixtures.counter)[0][1];
      assert(Math.abs(outer-width-.32)<1e-6);
      assert(Math.abs(glassBoothWalls(counter)[2][1]-outer)<1e-6);
      updateStationEquipment();
      const doors=stationRoomDoors();
      assert.equal(doors.length,2);
      for(const door of doors){
        assert(Math.abs(door.z-edge.z)<1e-6);
        assert(Math.abs(Math.abs(door.x-edge.x)/stationMeters-length/2-glassBooth.track)<1e-6);
        assert(Math.abs(door.width/stationMeters-Math.min(width-.16,1.16))<1e-6);
      }
      assert(ensureStationRuntime());
      for(const side of ["tx","rx"])for(const mode of ["suitcase","wheelchair","return"]){
        const p=makeStationActor(side,{figure:"woman",wheelchair:mode==="wheelchair",magnetic:true,bad:mode==="return",phone:mode==="suitcase",baggage:mode==="suitcase"?mode:""});
        const contact=stationAssistanceTarget(side,{p,staffedOnly:true});
        Object.assign(p,{x:side==="tx"?2.24:-2.24,z:stationCenter()});
        const item=staffedStationDestination(p,contact);stationDestinations.push(item);
        const doors=stationRoomDoors(),opened=new Set();
        let served=false,presented=false;
        for(let i=0;i<780;i++){
          stepStationSlice(time+=40);
          if(item.state==="service")served=true;
          if(p.stationGesture?.presentation==="paper" && p.stationGesture.weight>.8){
            assert.notEqual(p.stationGesture.side,p.caseHand);
            const hand=passengerLimbs(p,time).find(l=>l.stationPaper);
            if(hand){
              assert(!hand.phone,"The passenger puts away a phone before showing the ticket");
              presented=true;
            }
          }
          for(const door of doors)if(door.t===1)opened.add(door);
          if(item.done && doors.every(d=>d.t===0))break;
        }
        assert(presented && !p.stationGesture?.presentation,"A visitor presents their ticket before leaving the counter");
        assert(served && item.done,"A visitor must leave the glazed booth after being assisted");
        assert.equal(!!p.passed,mode!=="return");
        assert.equal(opened.size,mode==="return"?1:2);
        assert(doors.every(door=>door.t===0),"Both entrances must close fully");
      }
      if(width===1.30){
        assert(ensureStationRuntime());
        const p=makeStationActor("tx",{figure:"man",magnetic:false,bad:false,baggage:""});
        const lane=layoutLanes.find(lane=>lane.valid && stationLaneSupports(lane,p));
        assert(lane,"道案内先の改札を用意");
        Object.assign(p,{x:2.24,z:stationCenter()});
        const item={p,state:"walk",counterId:"counter",resumeArrival:lane.id};
        stationDestinations.push(item);
        let advised=false;
        for(let frame=0;frame<900 && !item.done;frame++){
          stepStationSlice(time+=40);
          if(item.state==="service"){advised=true;assert(!item.offer);}
        }
        assert(advised && item.done && item.target===lane.id && !item.resumeArrival,
          "行き先を聞いた旅客は窓口を出て改札に戻る");
        for(let i=0;i<240;i++)stepStationSlice(time+=40);
      }
      // Two opposing queues can push a traveler toward the parked leaf.
      // Crossing the swing gate alone does not prove the route is clear.
      const visitors=[];
      let overlappingApproach=false;
      for(let frame=0;frame<2700;frame++){
        if(frame<8*44 && frame%44===0){
          const side=visitors.length%2?"rx":"tx";
          const p=makeStationActor(side,{figure:frame%3?"woman":"man",wheelchair:visitors.length===3,
            magnetic:true,bad:false,baggage:frame%3?"suitcase":""});
          const contact=stationAssistanceTarget(side,{p,staffedOnly:true});
          Object.assign(p,{x:side==="tx"?2.24:-2.24,z:stationCenter()});
          const visit=staffedStationDestination(p,contact);
          visitors.push(visit);
          stationDestinations.push(visit);
        }
        stepStationSlice(time+=40);
        for(const entering of visitors){
          const {p}=entering,sign=p.side==="tx"?1:-1;
          if(!entering.approachingWindow || !(sign*p.hallMotion?.x < -.12*stationMeters))continue;
          if(visitors.some(v=>v.state==="depart" && v.p.side!==p.side &&
            Math.abs(v.p.x-edge.x)<length*.5*stationMeters))overlappingApproach=true;
        }
        if(visitors.length===8 && visitors.every(it=>it.done))break;
      }
      assert(visitors.every(it=>it.done && it.p.passed),"Both queues must leave the booth and reach the edge of the hall");
      if(width===1.80 && overlappingApproach)earlyApproaches++;
      finishStation();
    }
    assert(earlyApproaches>0,"往来に余裕があるときも退出完了を待っている");
  `);
  context.runTrafficTest(`
    // A train unloads into a crossing stream. Count substantial changes of
    // side over 280 ms windows rather than measuring single-frame jitter.
    resetLayoutDraft();
    for(let i=0;i<6;i++)addLayoutLane("dual");
    commitLayoutDraft();
    stationWorldSize={"station-world-depth":"10","station-world-margin":"8"};
    stationNavigationCache.clear();
    stationSeed=57173;
    const m=stationMeters,x0=4.25*m,z0=stationCenter(),crowd=[];
    for(let arm=0;arm<4;arm++)for(let j=-1;j<=1;j++)for(let row=0;row<5;row++){
      const angle=arm*Math.PI/2,dx=Math.cos(angle),dz=Math.sin(angle);
      const span=1.7+row*.735,lateral=j*.635;
      const p=makeStationActor(arm===0?"tx":"rx",{figure:"man",baggage:(arm+j+1+row)%4===2?"suitcase":"",
        wheelchair:false,magnetic:false,running:false,phone:false,bad:false,forcedPass:false});
      Object.assign(p,{x:x0+m*(span*dx-lateral*dz),z:z0+m*(span*dz+lateral*dx),
        facing:Math.atan2(dx,dz),speed:(1.05+.5*stationRandom())*m});
      crowd.push({p,dx,dz,x:x0-m*(2.06*dx+lateral*dz),z:z0-m*(2.06*dz-lateral*dx),ox:p.x,oz:p.z,stall:0});
    }
    stationDestinations.push(...crowd);
    let turns=0,longest=0,remaining=crowd.length;
    for(let frame=1;frame<=625 && remaining;frame++){
      stationTime=frame*40;
      refreshStationPeople();
      for(const it of crowd){
        if(it.done)continue;
        const {p,dx,dz}=it;
        walkStationHallDirect(p,it.x,it.z,.04,true,[]);
        if((p.x-x0)*dx+(p.z-z0)*dz < -1.54*m){it.done=true;remaining--;}
        if(frame%7)continue;
        const vx=(p.x-it.ox)/m,vz=(p.z-it.oz)/m;
        const side=dx*vz-dz*vx;
        it.stall=Math.hypot(vx,vz)<.042?it.stall+.28:0;
        longest=Math.max(longest,it.stall);
        if(Math.abs(side)>.075){
          if(it.side*side<0)turns++;
          it.side=side;
        }
        it.ox=p.x;it.oz=p.z;
      }
    }
    assert.equal(remaining,0,"四方向の交差流が解消しない");
    assert(longest<4,"障害物のない交差部で停止し続けている");
    assert(turns<120,"頻繁に左右の回避を繰り返している");
    stationDestinations.length=0;
    stationPeopleGrid=null;
  `);
};
