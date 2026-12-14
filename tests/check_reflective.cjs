module.exports=({context,elements,assert,advance})=>{
  const run=context.runTrafficTest;
  context.assert=assert;
  assert.equal(elements["reflect-model"].value,"legacy");
  const optics=run("optics");
  const beam={start:[0,.2,-.18],nominalHalfWidth:.18};
  const settings={mode:"limited",axisCount:1,pitch:20,yaw:0,threshold:25,min:10,max:32};
  function panel(distance,{reflectance=65,gloss=0,tilt=0}={}){
    const a=tilt*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
    return {parts:[{center:[0,.2+distance*Math.tan(Math.PI/9),-.18+distance+.01],
      axes:[[1,0,0],[0,c,s],[0,-s,c]],min:[-.09,-.2,-.01],max:[.09,.2,.01],
      material:{reflectance,gloss,roughness:.13}}]};
  }
  const near=optics.reflective(beam,settings,panel(.025));
  for(const tilt of [-69,-13,0,24,71]){
    const plain={...panel(.18,{tilt}),transmission:0};
    const bounded={...plain,parts:optics.boundParts(plain.parts.map(part=>({...part})))};
    for(const dx of [-.31,-.08,0,.08,.31]){
      const ray={...beam,start:[dx,.2,-.18],end:[-dx,.3,.18]};
      assert.deepEqual(optics.through(ray,bounded),optics.through(ray,plain));
      assert.deepEqual(optics.reflective(ray,settings,bounded),optics.reflective(ray,settings,plain));
    }
  }
  const middle=optics.reflective(beam,settings,panel(.18));
  const distant=optics.reflective(beam,settings,panel(.42));
  assert.equal(near.state,"dead");
  assert.equal(middle.state,"detected");
  assert.equal(distant.state,"weak");
  assert(middle.received>near.received && middle.received>distant.received);
  assert.equal(optics.reflective(beam,settings,panel(.18,{reflectance:8})).state,"weak");
  const weak=optics.reflective(beam,settings,panel(.18,{reflectance:20}));
  assert.equal(weak.state,"weak");
  assert.equal(optics.reflective(beam,settings,panel(.18,{reflectance:20}),[],middle).state,"detected");
  const shinyTilted=optics.reflective(beam,settings,panel(.18,{gloss:1,tilt:-20}));
  const shinyUpright=optics.reflective(beam,settings,panel(.18,{gloss:1}));
  assert(shinyTilted.received>shinyUpright.received+20);
  const tri={...settings,mode:"triangulation",threshold:10};
  const triNear=optics.reflective(beam,tri,panel(.22));
  const triFar=optics.reflective(beam,tri,panel(.42));
  assert(triNear.near>triNear.far && triNear.state==="detected");
  assert(triFar.near<triFar.far && triFar.received>tri.threshold && triFar.state==="far");

  const axes=optics.reflectiveAxes(beam,{...settings,axisCount:3});
  const opposite=optics.reflectiveAxes({...beam,start:[0,.2,.18]},{...settings,axisCount:3});
  const focus=axis=>axis.origin.map((position,i)=>position+axis.direction[i]*axis.focusDistance);
  for(const axis of axes){
    const target=focus(axis),paired=focus(opposite.find(other=>other.channel===axis.channel));
    assert(target.every((value,i)=>Math.abs(value-paired[i])<1e-8));
    assert(Math.abs(target[1]-(.2+.18*Math.tan(Math.PI/9)))<1e-8);
  }
  assert(focus(axes[0])[2]<focus(axes[1])[2] && focus(axes[1])[2]<focus(axes[2])[2]);
  const wide=optics.reflectiveAxes({...beam,start:[0,.2,-.25]},{...settings,axisCount:3});
  assert(Math.abs(wide[1].direction[1]-axes[1].direction[1])<1e-8);

  function change(id,value,type="change"){
    const element=elements[id];
    element.value=value;
    element.listeners[type]({target:element});
  }
  run(`
    const previouslyVisible=byId("sensor-beams").checked;
    byId("sensor-beams").checked=true;
    const reflected=byId("reflective").checked;
    byId("reflective").checked=true;
    for(const mode of ["legacy","limited","triangulation"]){
      byId("reflect-model").value=mode;
      updateSimulation(false);
      const background=buildIdleOptics(activeLane()).filter(mesh=>mesh.tag==="reflective");
      const selected=[opticalMeshes.near,opticalMeshes.reflection,opticalMeshes.reflectionHit].filter(mesh=>mesh.count);
      assert.equal(background.length,selected.length);
      background.forEach((mesh,index)=>{
        assert.deepEqual(meshVertices.get(mesh.buffer),meshVertices.get(selected[index].buffer),mode);
        gl.deleteBuffer(mesh.buffer);
      });
    }
    byId("sensor-beams").checked=previouslyVisible;
    byId("reflective").checked=reflected;
  `);
  change("reflect-model","limited");
  change("beam-choice",process.env.GATE_MODEL==="eg7000"?"R3":"R2");
  const center=run("activeReflection.find(beam=>beam.id===choice.value)");
  change("object-height",84);
  change("object-x",center.start[0]*100,"input");
  elements["object-on"].checked=true;
  elements["object-on"].listeners.input({target:elements["object-on"]});
  assert.match(elements["reflect-result"].textContent,/光軸 1.*光軸 2.*光軸 3/);
  const measured=()=>run("previousReflection.get(choice.value).received");
  assert(measured()>0,"test object must return light in the active rendered lane");
  change("object-reflectance",0);
  assert.equal(measured(),0);
  change("reflect-axes","single");
  assert.equal(run("previousReflection.get(choice.value).channels.length"),1);
  change("reflect-model","triangulation");
  assert.match(elements["reflect-result"].textContent,/近 .*遠 /);
  run(`
    const originalLane=activeLane();
    const originalIndex=activeLaneIndex;
    let otherIndex=layoutLanes.findIndex(lane=>lane.valid && lane!==originalLane);
    if(otherIndex<0){
      resetLayoutDraft();
      addLayoutLane("dual");
      assert(commitLayoutDraft());
      otherIndex=layoutLanes.findIndex(lane=>lane.valid && lane.id!==originalLane.id);
    }
    const snapshots=meshes=>meshes.filter(mesh=>mesh.count).map(mesh=>meshVertices.get(mesh.buffer));
    byId("sensor-beams").checked=true;
    byId("through").checked=true;
    byId("reflective").checked=true;
    updateSimulation(false);
    function drawnBeams(){
      const rays=[];
      const draw=drawSensorBeam;
      drawSensorBeam=(mesh,pose)=>{
        if(mesh.count)rays.push({pose,vertices:meshVertices.get(mesh.buffer)});
      };
      try{drawPreviewOptics();}
      finally{drawSensorBeam=draw;}
      return rays;
    }
    const drawnBefore=drawnBeams();
    const before=snapshots(Object.values(opticalMeshes));
    const targetPose=meshVertices.get(targetMesh.buffer);
    byId("layout-active").value=String(otherIndex);
    byId("layout-active").listeners.change();
    assert.equal(activeLaneIndex,otherIndex);
    assert.equal(testObjectLaneId,originalLane.id);
    assert.equal(currentObject(0),null);
    assert.deepEqual(meshVertices.get(targetMesh.buffer),targetPose);
    assert.deepEqual(drawnBeams(),drawnBefore);
    const after=buildIdleOptics(layoutLanes.find(lane=>lane.id===originalLane.id));
    assert.deepEqual(snapshots(after),before);
    after.forEach(mesh=>gl.deleteBuffer(mesh.buffer));
    byId("layout-active").value=String(originalIndex);
    byId("layout-active").listeners.change();
    assert.equal(activeLane().id,originalLane.id);
    assert.deepEqual(snapshots(Object.values(opticalMeshes)),before);
  `);

  change("reflect-model","limited");
  change("pitch",15);
  change("threshold",52);
  assert.equal(run("reflectiveSettings(activeReflection.find(beam=>beam.id===choice.value)).pitch"),15);
  run(`
    const settings=reflectiveProfile(selectedLane());
    const id=choice.value;
    assert.equal(settings.overrides[id].pitch,15);
    assert(!Object.hasOwn(settings.overrides[id],"yaw"),"Individual settings inherit unedited common fields");
    settings.common.yaw=3;
    assert.equal(reflectiveSettings({id}).yaw,3);
    saveOpticalSettings();
    settings.overrides[id].pitch=37;
    settings.common.yaw=0;
    restoreOpticalSettings();
    assert.equal(reflectiveSettings({id}).pitch,15);
    assert.equal(reflectiveSettings({id}).yaw,3);
    settings.common.yaw=0;
    saveOpticalSettings();
  `);

  assert.equal(run(`reflectiveSettings(activeReflection.find(beam=>beam.id===choice.value),
    {width:laneWidthKind(activeLane())==="wide"?standardClearance:wideClearance}).pitch`),37);
  elements["object-on"].checked=false;
  elements["passenger-start"].listeners.click({target:elements["passenger-start"]});
  run(`
    passenger.x=activeReflection.find(beam=>beam.id===choice.value).start[0];
    passenger.z=0;
    passenger.height=.92;
    passenger.facing=0;
    globalThis.reflectiveFrames=[];
    globalThis.originalSamplePassage=samplePassage;
    samplePassage=(state,blocked,heightSensors,rule)=>{
      reflectiveFrames.push([...heightSensors.tx,...heightSensors.rx]);
      return originalSamplePassage(state,blocked,heightSensors,rule);
    };
  `);
  change("passenger-clothing","shirt");
  const matte=measured();
  change("passenger-clothing","denim");
  const low=measured();
  assert(matte>low+5,`matte ${matte}, low ${low}`);
  change("threshold",Math.round((matte+low)/2));
  assert.equal(run("reflectiveFrames.at(-1).includes(choice.value)"),false);
  change("passenger-clothing","shirt");
  assert(run("reflectiveFrames.at(-1).includes(choice.value)"));
  run("samplePassage=originalSamplePassage");

  for(const centimeters of [60,148,230]){
    const connected=run(`
      (() => {
        const height=${centimeters}/cabinetLengthCm;
        const person={...passenger,height,posture:"upright"};
        const [torso,neck]=passengerLimbs(person,0);
        const {head}=passengerDimensions(person);
        return neck.rings[0].point[1]<torso.end[1] && neck.rings.at(-1).point[1]>head.center-head.ry;
      })()
    `);
    assert(connected,"neck must extend into both the torso and the head");
  }
  const head=()=>run("passengerBounds(0).parts.at(-1).center");
  const feet=()=>run('JSON.stringify(passengerLimbs(passenger,0).filter(part=>part.mesh==="trousers"))');
  const uprightHead=head(), uprightFeet=feet(), uprightEye=run("eyePosition(0)");
  change("passenger-posture","bow-right");
  const bowHead=head(), bowEye=run("eyePosition(0)");
  assert(bowHead[0]>uprightHead[0] && bowHead[2]<uprightHead[2] && bowHead[1]<uprightHead[1]);
  assert(bowEye[0]>uprightEye[0] && bowEye[2]<uprightEye[2] && bowEye[1]<uprightEye[1]);
  assert.equal(feet(),uprightFeet);
  const poseBeam={start:[-.7,bowHead[1],bowHead[2]],end:[.7,bowHead[1],bowHead[2]]};
  const shaded=()=>optics.through(poseBeam,run("passengerBounds(0)")).blocked;
  assert(shaded());
  run("drawPassenger(0)");
  assert.equal(run("lastPassengerMesh[1]"),"bow-right");
  change("passenger-posture","arch-back");
  const archedHead=head();
  assert(archedHead[2]>uprightHead[2] && archedHead[1]<uprightHead[1]);
  assert.equal(feet(),uprightFeet);
  change("passenger-posture","upright");
  assert.equal(shaded(),false);
  assert.deepEqual(head(),uprightHead);
  const proportions=run(`
    [60,148,200].map(cm=>{
      const height=cm/cabinetLengthCm;
      const size=passengerDimensions({height});
      return [size.hip/height,2*size.head.ry/height,size.shoulder];
    })
  `);
  assert(proportions[0][0]<proportions[1][0] && proportions[1][0]<proportions[2][0]);
  assert(proportions[0][1]>proportions[1][1] && proportions[1][1]>proportions[2][1]);
  assert(proportions[2][2]>proportions[1][2]);
  for(const [key,pose] of [["z","bow-right"],["x","arch-back"],["v","upright"]]){
    context.window.listeners.keydown({key:"Process",code:"Key"+key.toUpperCase(),preventDefault(){}});
    assert.equal(run("passenger.posture"),pose);
    assert.equal(elements["passenger-posture"].value,pose);
  }
  change("passenger-clothing","tee");
  run("drawPassenger(0)");
  const teeColor=run("humanMeshes.clothing.color");
  const teeSleeves=run("passengerLimbs(passenger,0).filter(part=>part.mesh==='clothing').length");
  change("passenger-clothing","leather");
  run("drawPassenger(0)");
  assert.notDeepEqual(run("humanMeshes.clothing.color"),teeColor);
  assert(run("passengerLimbs(passenger,0).filter(part=>part.mesh==='clothing').length")>teeSleeves);
  assert(run("humanMeshes.hair.count>0 && humanMeshes.shoes.count>0"));

  change("reflect-model","legacy");
  assert.equal(run("previousReflection.get(choice.value).channels"),undefined);
  run(`
    stopPassenger();
    chooseLane(layoutLanes.length-1);
    byId("passenger-entry").value="tx";
    startPassenger();
    passenger.height=1.65*100/cabinetLengthCm;
    passenger.z=-activeLane().width*.40;
    const windowBeams=throughBeams.filter(beam=>beam.row==="window").sort((a,b)=>b.start[0]-a.start[0]);
    passenger.x=.96;
    updateSimulation();
    globalThis.walletTest={
      position:()=>passengerLimbs(passenger,performance.now()).find(limb=>limb.wallet)?.wallet,
      shadows:index=>{
        const target=passengerBounds(performance.now());
        target.parts=target.parts.filter(part=>part.material===walletMaterial);
        return optics.through(windowBeams[index],target,opticalCabinets).blocked;
      },
      move:index=>{
        passenger.x=index===null?.96:windowBeams[index].start[0];
        advanceWalletContact(passenger,performance.now());
        updateSimulation();
      },
    };
  `);
  context.window.listeners.keydown({key:"g",code:"KeyG",preventDefault(){}});
  assert.equal(elements["passenger-wallet"]["aria-pressed"],"true");
  advance(160);
  assert.equal(run("passenger.walletContact"),null,"The wallet is carried normally away from the window");
  context.walletTest.move(0);
  const stoppedAt=run("passenger.x");
  assert.equal(run("passenger.walletContact.weight"),0);
  assert(!context.walletTest.shadows(0),"Contact starts from the carried pose");
  const contactMs=run("walletContactMs");
  const checkWalletArm=()=>run(`
    const limbs=passengerLimbs(passenger,performance.now());
    const {arm,wallet}=limbs.at(-1);
    const shape=passengerDimensions(passenger);
    // The sleeve starts at the rendered shoulder, including the clothing offset.
    const shoulder=limbs.findLast(limb=>limb.mesh==="clothing" && limb.surface && !limb.joined).start;
    assert(Math.abs(Math.hypot(...sub(arm.elbow,shoulder))-shape.upperArmLength)<1e-8);
    assert(Math.abs(Math.hypot(...sub(arm.wrist,arm.elbow))-shape.forearmLength)<1e-8);
    if(model.extras.wallet_follows_window_top)
      assert(wallet[1]>=keepWalletAboveHousing(wallet)[1]-.003,"The wallet clears the raised housing through the lift");
  `);
  context.assert=assert;
  checkWalletArm();
  advance(contactMs/4);
  checkWalletArm();
  advance(contactMs/4);
  assert.equal(run("passenger.x"),stoppedAt);
  assert.equal(run("passenger.walletContact.weight"),.5);
  checkWalletArm();
  advance(contactMs/4);
  checkWalletArm();
  advance(contactMs/4);
  assert.equal(run("passenger.x"),stoppedAt);
  assert.equal(run("passenger.walletContact.weight"),1);
  assert(context.walletTest.shadows(0),"The wallet must intersect the real window beam");
  const atWindow=context.walletTest.position();
  context.walletTest.move(2);
  assert(context.walletTest.position()[0]<atWindow[0]);
  assert(context.walletTest.shadows(2));
  assert(!context.walletTest.shadows(0));
  context.walletTest.move(0);
  run("drawPassenger(performance.now()); startPassengerTap();");
  assert(run("passenger.cardHeld && humanMeshes.wallet.count>0"));
  advance(86);
  assert(!context.walletTest.shadows(0),"Holding IC at the reader must lift the wallet off the window");
  assert.equal(elements["passenger-wallet"]["aria-pressed"],"true");
  run("endPassengerTap()");
  advance(170);
  assert(context.walletTest.shadows(0),"The same arm must return the wallet after the tap");
  context.walletTest.move(null);
  advance(contactMs/2);
  assert.equal(run("passenger.walletContact.weight"),.5,"Release also continues while standing still");
  advance(contactMs/2);
  assert.equal(run("passenger.walletContact"),null);
  elements["passenger-wallet"].listeners.click();
  assert.equal(elements["passenger-wallet"]["aria-pressed"],"false");
  assert.equal(context.walletTest.position(),undefined);

  change("view-mode","first");
  advance(100);
  const beforeTurn=run("testObject");
  run("rotateView(57,0)");
  advance(16);
  assert.notEqual(run("testObject"),beforeTurn,"A first-person turn must resample the body's sensor geometry");
  assert(run("passenger.facing===firstView.azimuth"));
  run("passenger.z=activeLane().width*.12; firstView.azimuth=Math.PI/2; faceFirstPersonDirection();");
  context.window.listeners.keydown({key:"g",code:"KeyG",preventDefault(){}});
  assert.equal(run("passenger.walletSide"),"tx","Heading must win even when the other cabinet is closer");
  run("firstView.azimuth=-Math.PI/2; faceFirstPersonDirection();");
  assert.equal(run("passenger.walletSide"),"rx","Turning around must switch the selected side");
  if(process.env.GATE_MODEL==="eg7000"){
    assert(run(`
      passenger.x=0;
      passenger.walletContact=null;
      advanceWalletContact(passenger,performance.now()-walletContactMs);
      advanceWalletContact(passenger,performance.now());
      const part=passengerBounds(performance.now()).parts.find(part=>part.material===walletMaterial);
      const roof=model.extras.optical_housing.rim.filter(([x])=>Math.abs(x)<walletHalfSize[0]);
      (part.center[2]>0 && part.center[1]+part.max[1]>=Math.max(...roof.map(([, ,top])=>top)));
    `),"The wallet must reach the actual upper edge of the window");
    for(const side of ["tx","rx"]){
      const position=run(`
        const side=${JSON.stringify(side)}, direction=side==="tx"?1:-1;
        const lane=activeLane(), face=lane.faceData[side];
        const sign=face.cabinet.front==="tx"?1:-1;
        const raisedDeckX=.21*sign;
        const [width,height,depth]=walletHalfSize;
        passenger.z=-direction*lane.width*.37;
        passenger.facing=direction*Math.PI/2;
        steerWallet(passenger);
        passenger.x=raisedDeckX;
        passenger.walletContact=null;
        advanceWalletContact(passenger,performance.now()-walletContactMs);
        advanceWalletContact(passenger,performance.now());
        const wallet=passengerBounds(performance.now()).parts.find(part=>part.material===walletMaterial);
        const [x,y,z]=wallet.center;
        const {deck,rim}=model.extras.optical_housing;
        const deckTop=profileTopOverSpan(deck,x*sign-width,x*sign+width);
        const windowTop=profileTopOverSpan(rim,x*sign-width,x*sign+width);
        const coverUnderWallet=opticalCabinets.some(part=>part.profile===deck && z+depth>part.z0 && z-depth<part.z1);
        ({bottom:y-height,top:y+height,deckTop,windowTop,coverUnderWallet});
      `);
      assert(position.coverUnderWallet,"The test wallet must overlap the raised cover footprint");
      assert(position.bottom>position.deckTop,"The wallet must clear the raised cover across its entire width");
      assert(position.top>position.windowTop,"The cover can lift the wallet above the window edge");
    }
  }
  context.window.listeners.keydown({key:"h",code:"KeyH",preventDefault(){}});
  assert.equal(elements["passenger-wallet"]["aria-pressed"],"false");
  assert.equal(elements["passenger-wallet-points"]["aria-pressed"],"true");
  context.assert=assert;
  run(`
    function renderedShoulder(){
      return passengerLimbs(passenger,0).findLast(limb=>limb.mesh==="clothing" && limb.surface && !limb.joined).start;
    }
    function walletTarget(){
      const target=passengerBounds(performance.now());
      target.parts=target.parts.filter(part=>part.material===walletMaterial);
      return target;
    }
    function walletCenterAt(x,mode="points"){
      passenger.x=x;
      passenger.walletMode=mode;
      passenger.walletPoint=null;
      passenger.walletMotion=null;
      passenger.walletContact=null;
      advanceWalletContact(passenger,performance.now()-walletContactMs);
      advanceWalletContact(passenger,performance.now());
      return walletTarget().parts[0].center;
    }
    for(const side of laneSides){
      const direction=side==="tx"?1:-1;
      passenger.facing=direction*Math.PI/2;
      passenger.z=-direction*activeLane().width*.28;
      steerWallet(passenger);
      const sensors=activeReflection.filter(beam=>beam.emitter.toLowerCase()===side)
        .sort((a,b)=>direction*(b.start[0]-a.start[0]));
      for(const [index,sensor] of sensors.entries()){
        const [x]=sensor.start;
        walletCenterAt(x);
        const wallet=walletTarget();
        assert(Math.abs(wallet.parts[0].center[0]-x)<1e-8);
        const opticalRay={start:sensor.start,end:sensor.display_end};
        assert(optics.through(opticalRay,wallet,opticalCabinets).blocked,"The wallet reaches the actual sensor ray");
        const slideAtSensor=walletCenterAt(x,"slide");
        for(const drift of [-2.5,2.5]){
          assert(Math.hypot(...sub(walletCenterAt(x+drift/cabinetLengthCm),slideAtSensor))<1e-7,
            "The wallet stays at the sensor as the passenger moves a little farther");
        }
        if(index===sensors.length-1)continue;
        const next=sensors[index+1].start[0];
        passenger.walletMode="points";
        passenger.walletPoint=x;
        passenger.x=x+(next-x)*.51;
        advanceWalletMotion(passenger,.016,0);
        assert.equal(walletPositionX(passenger),x,"The hand holds at the boundary");
        passenger.x=x+(next-x)*.65;
        advanceWalletMotion(passenger,.016,16);
        assert.equal(walletPositionX(passenger),x,"Crossing starts the animation at the old point");
        const travel=walletPointTravelMs(x,next);
        advanceWalletMotion(passenger,.013,16+travel/2);
        assert(Math.abs(walletPositionX(passenger)-(x+next)/2)<1e-8,"The hand advances while the body is stopped");
        passenger.x=x+(next-x)*.95;
        assert(Math.abs(walletPositionX(passenger)-(x+next)/2)<1e-8,"Body position does not advance the animation");
        advanceWalletMotion(passenger,.06,16+travel);
        assert.equal(walletPositionX(passenger),next);
        passenger.x=x+(next-x)*.3;
        advanceWalletMotion(passenger,.016,32+travel);
        assert.equal(walletPositionX(passenger),next,"Reversing starts from the held point");
        advanceWalletMotion(passenger,.12,32+2*travel);
        assert.equal(walletPositionX(passenger),x);
        const dx=next-x,velocity=Math.sign(dx)*.88;
        passenger.walletPoint=x;
        passenger.walletMotion=null;
        passenger.x=x+dx*.43;
        passenger.jogging=true;
        assert.equal(walletGuideX(passenger),x,"A walking passenger holds this point");
        advanceWalletMotion(passenger,1/60,500,velocity);
        assert.equal(passenger.walletPoint,next,"A runner starts before the midpoint");
        assert.equal(walletPositionX(passenger),x,"The faster stroke still starts at the held position");
        const dashTravel=passenger.walletMotion.duration;
        assert(dashTravel<travel,"The dash stroke is faster over the same distance");
        passenger.jogging=false;
        advanceWalletMotion(passenger,1/60,500+dashTravel/2,0);
        assert(Math.abs(walletPositionX(passenger)-(x+next)/2)<1e-8);
        advanceWalletMotion(passenger,1/60,501+dashTravel,0);
        assert.equal(walletPositionX(passenger),next,"Stopping mid-stroke still completes the selected point");
        passenger.x=x+dx*.32;
        advanceWalletMotion(passenger,1/60,530+dashTravel,-velocity);
        assert.equal(passenger.walletPoint,x,"Reversing releases the early point");
        passenger.walletPoint=x;
        passenger.walletMotion=null;
        passenger.walletEarlyDirection=0;
        passenger.x=x+dx*.47;
        advanceWalletMotion(passenger,1/60,1000,Math.sign(dx)*.31);
        assert.equal(passenger.walletPoint,closelySpacedWalletPoints?next:x,
          "EG-7000 also leads the next point at walking speed");
        if(closelySpacedWalletPoints){
          const duration=passenger.walletMotion.duration;
          advanceWalletMotion(passenger,1/60,1000+duration/2,0);
          assert(Math.abs(walletPositionX(passenger)-(x+next)/2)<1e-8);
          advanceWalletMotion(passenger,1/60,1001+duration,0);
          assert.equal(walletPositionX(passenger),next);
        }
        passenger.walletMotion=null;
        passenger.walletEarlyDirection=0;
      }
      passenger.x=0;
      passenger.z=0;
      passenger.walletMode="slide";
      passenger.posture="bow-right";
      const shape=passengerDimensions(passenger),upper=upperBodyTransform(passenger);
      const placement=passengerPlacement(passenger);
      const shoulder=renderedShoulder();
      const contact=walletWindowTarget(passenger,placement.point(shoulder));
      const sensor=activeReflection.find(beam=>beam.emitter.toLowerCase()===side && beam.start[0]===0);
      const rise=upper.vector([0,1,0])[1];
      const bodyAtSensor=placement.point(upper.point([0,shape.hip+(sensor.start[1]-shape.hip)/rise,0]));
      assert(contact && -direction*contact.center[0]>.005);
      assert(Math.abs(contact.center[0]-bodyAtSensor[0])<1e-8,"The wallet aligns with the torso at the sensor height");
      const wrist=placement.local(contact.grip);
      passenger.walletContact={target:contact,weight:1};
      const pose=passengerLimbs(passenger,0).at(-1).arm;
      const {elbow}=pose;
      assert(Math.hypot(...sub(pose.wrist,wrist))<1e-8);
      assert(Math.abs(Math.hypot(...sub(elbow,shoulder))-shape.upperArmLength)<1e-8);
      assert(Math.abs(Math.hypot(...sub(wrist,elbow))-shape.forearmLength)<1e-8);
      for(const [from,to] of [[shoulder,elbow],[elbow,wrist]]){
        const origin=placement.point(from),delta=sub(placement.point(to),origin);
        assert.equal(optics.firstCabinetHit(origin,unit(delta),Math.hypot(...delta),opticalCabinets),null);
      }
      for(const posture of ["upright","bow-right"]){
        passenger.posture=posture;
        
        for(const lateral of [0,.28]){
          passenger.z=-direction*activeLane().width*lateral;
          let previousElbow=null;
          for(let sample=-264;sample<=264;sample++){
            passenger.x=sample/800;
            const lean=upperBodyTransform(passenger),up=lean.vector([0,1,0]);
            const armStart=renderedShoulder();
            const place=passengerPlacement(passenger);
            const held=walletWindowTarget(passenger,place.point(armStart));
            assert(held && held.reach<=.34);
            passenger.walletContact={target:held,weight:1};
            const {elbow:nextElbow,wrist:nextWrist}=passengerLimbs(passenger,0).at(-1).arm;
            const upperArm=sub(nextElbow,armStart);
            assert(upperArm[1]<=-shape.upperArmLength*.28 && dot(upperArm,up)<0,
              "The elbow stays below the shoulder");
            if(previousElbow)assert(Math.hypot(...sub(nextElbow,previousElbow))<.015,
              "The elbow does not swing sideways when the hand advances: "+[side,posture,lateral,passenger.x]);
            for(const [from,to] of [[armStart,nextElbow],[nextElbow,nextWrist]]){
              const origin=place.point(from),delta=sub(place.point(to),origin);
              assert.equal(optics.firstCabinetHit(origin,unit(delta),Math.hypot(...delta),opticalCabinets),null,
                "Arm clearance: "+[side,posture,lateral,passenger.x,from===armStart?"upper":"forearm"]);
            }
            previousElbow=nextElbow;
          }
        }
      }
      passenger.posture="upright";
      passenger.z=-direction*activeLane().width*.28;
      passenger.walletMode="points";
    }
    for(const side of laneSides){
      const direction=side==="tx"?-1:1;
      const actor={...passenger,walletSide:side,walletMode:"points",walletMotion:null,
        walletLeanOffset:null,walletEarlyDirection:0,jogging:false,posture:"upright",
        facing:-direction*Math.PI/2,z:0};
      const points=walletGuide(actor).sensors.map(([x])=>x);
      const [from,to]=direction<0?[points[2],points[1]]:[points[0],points[1]];
      const midpoint=(from+to)/2;
      actor.walletPoint=from;
      actor.x=midpoint-direction*.009;
      advanceWalletMotion(actor,1/60,0,0);
      assert.equal(walletPositionX(actor),from);
      actor.posture="bow-right";
      advanceWalletMotion(actor,1/60,17,0);
      assert.equal(actor.walletPoint,to,"A forward shift of the torso starts the reach while the feet are stationary");
      assert.equal(walletPositionX(actor),from,"Changing posture does not jump the hand");
      const duration=actor.walletMotion.duration;
      advanceWalletMotion(actor,1/60,17+duration/2,0);
      assert(Math.abs(walletPositionX(actor)-midpoint)<1e-8);
      advanceWalletMotion(actor,1/60,18+duration,0);
      assert.equal(walletPositionX(actor),to);

      // Follow the bowed torso's crossing of the midpoint when walking.
      actor.walletPoint=from;
      actor.walletEarlyDirection=0;
      const beforeMidpoint=midpoint-direction*.009;
      for(let i=0;i<5;i++)actor.x+=beforeMidpoint-walletGuide(actor).x;
      actor.walletLeanOffset=walletGuide(actor).x-actor.x;
      assert.equal(walletGuideX(actor),from);
      advanceWalletMotion(actor,1/60,300,direction*.31);
      assert.equal(actor.walletPoint,to,"The leaning reach starts before the torso crosses the midpoint");
      assert.equal(walletPositionX(actor),from);
    }
    // The hand must actually remain on the selected sensor as the shoulder
    // moves or turns. A correct guide coordinate alone does not prove contact.
    for(const side of laneSides)for(const posture of ["upright","bow-right"]){
      const inward=side==="tx"?1:-1;
      passenger.posture=posture;
      passenger.walletSide=side;
      passenger.walletMode="points";
      for(const heading of [65,90,115])for(const fraction of [.05,.23,.36]){
        passenger.facing=inward*heading*Math.PI/180;
        passenger.z=-inward*activeLane().width*fraction;
        for(const sensor of activeReflection.filter(beam=>beam.emitter.toLowerCase()===side)){
          passenger.walletPoint=sensor.start[0];
          passenger.walletMotion=null;
          for(const drift of [-.055,0,.055]){
            passenger.x=sensor.start[0]+drift;
            passenger.walletContact=null;
            advanceWalletContact(passenger,0);
            advanceWalletContact(passenger,walletContactMs);
            const pose=passenger.walletContact;
            assert(pose?.weight===1,"The reachable sensor enters the contact pose");
            const wallet=walletTarget();
            assert(Math.hypot(...sub(wallet.parts[0].center,pose.target.center))<.1/cabinetLengthCm,
              "The rendered wallet remains seated at the selected point");
            const face=activeLane().faceData[side];
            const window=face.cabinet.offset-activeLane().offset+
              inward*(cabinetWidth/2-(face.rear?0:model.extras.optical_housing.deck_depth));
            const gap=inward*(wallet.parts[0].center[2]-window)-walletHalfSize[2];
            assert(gap>=-1e-7 && gap<.1/cabinetLengthCm,"The broad face of the wallet touches the window");
            const ray={start:sensor.start,end:sensor.display_end};
            assert(optics.through(ray,wallet,opticalCabinets).blocked,"The wallet intersects the sensor ray");
          }
        }
      }
    }
    passenger.posture="upright";
    passenger.facing=passenger.walletSide==="tx"?Math.PI/2:-Math.PI/2;
    passenger.x=1;
    passenger.z=0;
    passenger.jogging=false;
    passenger.walletContact=null;
    const activeWalletSide=passenger.walletSide;
    passenger.walletSide=null;
    // Use the joints that are actually rendered on both arms in a long-sleeve shirt.
    passenger.clothing="shirt";
    const empty=passengerLimbs(passenger,performance.now());
    passenger.walletSide=activeWalletSide;
    assert.equal(walletTarget().parts.length,1);
    const carrying=passengerLimbs(passenger,performance.now());
    const armLengths=limbs=>limbs.flatMap((part,index)=>part.cardPoint?[
      Math.hypot(...sub(limbs[index-1].start,limbs[index-2].start)),
      Math.hypot(...sub(part.cardPoint,limbs[index-1].start)),
    ]:[]);
    const {upperArmLength,forearmLength}=passengerDimensions(passenger);
    for(const mode of [empty,carrying]){
      const lengths=armLengths(mode);
      const expected=[upperArmLength,forearmLength,upperArmLength,forearmLength];
      assert.equal(lengths.length,expected.length);
      lengths.forEach((length,i)=>assert(Math.abs(length-expected[i])<1e-8,
        "Both arms use the same lengths with and without the wallet"));
    }
    assert(Math.hypot(...sub(carrying.at(-1).arm.wrist,empty.at(-1).cardPoint))<1e-8,
      "The wallet hangs from the lowered arm away from the window");
    // Check the joints used by rendering, including entry/exit and oblique
    // approaches. A constrained elbow must never drive the grip past the glass.
    for(const side of laneSides)for(const posture of ["upright","bow-right"]){
      const inward=side==="tx"?1:-1;
      passenger.posture=posture;
      passenger.walletSide=side;
      for(const heading of [65,90,115]){
        passenger.facing=inward*heading*Math.PI/180;
        passenger.z=-inward*activeLane().width*.28;
        const shape=passengerDimensions(passenger);
        for(const x of [-.52,-.2,0,.2,.52]){
          passenger.x=x;
          const shoulder=renderedShoulder();
          const place=passengerPlacement(passenger),target=walletWindowTarget(passenger,place.point(shoulder));
          if(!target || target.reach>.36)continue;
          let previous=null;
          for(let frame=0;frame<=40;frame++){
            passenger.walletContact={target,weight:frame/40};
            const {arm,wallet}=passengerLimbs(passenger,0).at(-1);
            assert((wallet[2]-target.center[2])*inward>=-1e-8,"The grip stays on the aisle side of the glass");
            assert(Math.abs(Math.hypot(...sub(arm.elbow,shoulder))-shape.upperArmLength)<1e-7);
            assert(Math.abs(Math.hypot(...sub(arm.wrist,arm.elbow))-shape.forearmLength)<1e-7);
            const upperAxis=unit(sub(arm.elbow,shoulder)),lowerAxis=unit(sub(arm.wrist,arm.elbow));
            assert(upperAxis[1]<0,"Elbow remains below the shoulder during the approach: "+[side,posture,heading,x,frame,upperAxis[1]]);
            assert(dot(upperAxis,lowerAxis)>=Math.cos(armElbowLimit)-1e-7);
            if(previous)assert(Math.hypot(...sub(arm.elbow,previous))<passenger.height*.07,
              "Elbow switched branches: "+[side,posture,heading,x,frame]);
            previous=arm.elbow;
          }
        }
      }
    }
    passenger.posture="upright";
    passenger.walletSide=activeWalletSide;
    passenger.facing=activeWalletSide==="tx"?Math.PI/2:-Math.PI/2;
    passenger.z=(activeWalletSide==="tx"?-1:1)*activeLane().width*.28;
    const current=activeReflection.find(beam=>beam.emitter.toLowerCase()===passenger.walletSide).start[0];
    const towardCenter=-Math.sign(current)||1;
    const slideX=current+towardCenter*3/cabinetLengthCm;
    walletCenterAt(current);
    passenger.x=slideX;
    togglePassengerWallet("slide");
    assert(Math.abs(walletTarget().parts[0].center[0]-current)<1e-7,"Switching to slide starts at the current position");
    globalThis.walletModeProbe={current,slideX,position:()=>walletTarget().parts[0].center[0]};
  `);
  const {current,slideX,position}=context.walletModeProbe;
  advance(16);
  assert(position()!==current && position()!==slideX);
  for(let elapsed=0;elapsed<500;elapsed+=16)advance(16);
  assert(Math.abs(position()-slideX)<1e-7);
  context.window.listeners.keydown({key:"h",code:"KeyH",preventDefault(){}});
  assert(Math.abs(position()-slideX)<1e-7,"Switching to snap starts at the current position");
  advance(16);
  assert(position()!==current && position()!==slideX);
  for(let elapsed=0;elapsed<500;elapsed+=16)advance(16);
  assert(Math.abs(position()-current)<1e-7);
  elements["passenger-wallet-points"].listeners.click();
  assert.equal(elements["passenger-wallet-points"]["aria-pressed"],"false");
  assert.equal(context.walletTest.position(),undefined);
  console.log("姿勢キー、財布の遮光、センサ間と沿わせ・吸着の切替時に手が連続して動くことを確認");
  console.log("Reflective optics: aperture overlap, material/angle, hysteresis, split photodiode, paired axes, and simulator controls passed.");
};
