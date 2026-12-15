function passengerLimbs(p,time,upperBody=upperBodyTransform(p,passengerContactMotion(p,time)),recordedWallet=null,drape=true){
  const h=p.height,shape=passengerDimensions(p),armSwing=Math.cos(p.walk)*(p.gaitStep??0);
  const lean=upperBody.point;
  const {hip,head,shoulder,depth,thigh,calf,ankle}=shape;
  const collar=shape.collar+(drape?h*(p.uniform?.012:.025):0);
  const garment=passengerGarment(p),bulk=drape?(garment.bulk??1):1;
  const impact=passengerContactMotion(p,time);
  const mix=(a,b,t)=>a+(b-a)*t;
  const ring=(point,depth,width=depth)=>({point,radius:[depth,width]});
  const overcoat=drape && p.clothing==="coat";
  const drop=overcoat && !p.seated?p.figure?.coatLength??0:0;
  const torsoBase=hip-h*(.023+(drape?(garment.hem??0)+drop:0));
  const skirt=drape && p.figure?.skirt && !p.seated && !p.uniform;
  const legFit=drape && p.figure?.looseFit && !p.uniform?1.27:1;
  const uniformHem=drape && p.uniform && p.uniformStyle!=="summer";
  const torso=[
    ring(lean([0,torsoBase,0]),depth*(overcoat?1.22+drop*2:uniformHem?1.09:1.02)*bulk,shoulder*(overcoat?1.09:uniformHem?.98:1.02)*bulk),
    ring(lean([0,mix(torsoBase,collar,.34),0]),depth*(overcoat?.96:uniformHem?.90:.82)*bulk,
      shoulder*(overcoat?.91:uniformHem?.89:p.figure?.longHair?.825:.88)*bulk),
    ring(lean([0,mix(torsoBase,collar,.68),-h*.003]),depth*bulk,shoulder*.957*bulk),
    ring(lean([0,drape?collar-h*.017:mix(torsoBase,collar,.87),0]),depth*.86*bulk,shoulder*(drape?.939:.952)*bulk),
    ring(lean([0,collar,0]),depth*.61,shoulder*.395),
  ];
  const limbs=[
    {start:torso[0].point,end:torso.at(-1).point,rings:torso,axes:upperBody,mesh:"clothing"},
    {mesh:"skin",axes:upperBody,rings:[
      ...(drape?[
        // Interpolate up from the collar, keeping the nape tangent to the skull.
        ring(lean([0,collar-h*.015,head.rz*.07]),head.rz*.50,head.rx*.65),
        ring(lean([0,collar,head.rz*.085]),head.rz*.459,head.rx*.586),
        ring(lean([0,mix(collar,head.center,.23),head.rz*.11]),head.rz*.435,head.rx*.55),
        ring(lean([0,mix(collar,head.center,.45),head.rz*.12]),head.rz*.45,head.rx*.55),
        ring(lean([0,mix(collar,head.center,.66),head.rz*.106]),head.rz*.49,head.rx*.565),
      ]:[
        ring(lean([0,collar-h*.018,0]),head.rz*.52,head.rx*.57),
        ring(lean([0,collar+h*.009,-head.rz*.07]),head.rz*.42,head.rx*.47),
        ring(lean([0,head.center-head.ry*.64,-head.rz*.12]),head.rz*.44,head.rx*.49),
      ]),
    ]},
  ];
  const placement=passengerPlacement(p);
  const cardTarget=placement.local([p.reader[0],p.reader[1]+.012,p.reader[2]]);
  const phone=passengerPhonePose(p,time);
  const bag=p.raisedBag?heldTote(p,upperBody):null;
  const upperArm=shape.upperArm*(drape?(garment.sleeve??1):1),forearm=shape.forearm;
  for(const side of [-1,1]){
    const foot=p.seated?{z:-39/cabinetLengthCm,lift:0}:passengerFootfall(p,side);
    const {base,ankle:heel,knee,toe}=passengerLeg(p,shape,side,foot);
    const between=(a,b,t)=>a.map((value,i)=>mix(value,b[i],t));
    if(drape && !p.seated && torsoBase<hip && !p.figure?.skirt){
      // The line at the garment hem must enclose both moving thighs. Its
      // height and width stay fixed while the fabric follows the stride.
      const hem=torso[0],down=upperBody.vector([0,-1,0]);
      const t=clamp(dot(sub(hem.point,base),down)/Math.max(.05,dot(sub(knee,base),down)),0,1);
      const thighAtHem=between(base,knee,t);
      const front=dot(sub(thighAtHem,hem.point),upperBody.vector([0,0,1]));
      hem.radius[0]=Math.max(hem.radius[0],(Math.abs(front)+thigh)*1.15);
    }
    if(skirt && side<0){
      // Fit the hem to both knees so the cloth opens along the stride.
      const other=passengerLeg(p,shape,1,passengerFootfall(p,1));
      const pelvis=between(base,other.base,.5),knees=between(knee,other.knee,.5);
      const delta=Math.abs(knee[2]-other.knee[2])*.60;
      // Sew the waist to the actual garment hem. Independent ellipses
      // at the pelvis intersected visibly when turning or taking a step.
      const waist=torso[0],skirtEnd=between(pelvis,knees,.99);
      const flare=p.clothing==="coat"?1.09:1.21;
      const hipPoint=between(waist.point,skirtEnd,.23);
      const width=Math.max(shoulder*flare,waist.radius[1]*1.08);
      const hemDepth=Math.max(depth*1.12+delta,waist.radius[0]*1.03);
      const bias=clamp((p.strideSide??0)*.27+(p.bank??0),-.22,.22);
      skirtEnd[0]-=h*bias*.065;
      limbs.push({mesh:"trousers",axes:upperBody,rings:[
        ring(waist.point,waist.radius[0]*.993,waist.radius[1]*.993),
        ring(hipPoint,mix(waist.radius[0],hemDepth,.31),mix(waist.radius[1],width,.28)),
        ring(between(hipPoint,skirtEnd,.52),mix(waist.radius[0],hemDepth,.67),mix(waist.radius[1],width,.64)),
        ring(skirtEnd,hemDepth,width),
      ]});
    }
    limbs.push({mesh:skirt?"skin":"trousers",rings:skirt?[
      ring(between(base,knee,.68),calf*.88),ring(knee,calf*.85),
      ring(between(knee,heel,.33),calf*.95,calf*.82),
      ring(between(knee,heel,.85),ankle*.78,ankle*.73),ring(heel,ankle*.86,ankle*.79)
    ]:[
      ring(base,thigh*.89,thigh*.94),
      ring(between(base,knee,.44),thigh*.97,thigh*.93),
      ring(knee,calf*1.02*legFit,calf*.92*legFit),
      ring(between(knee,heel,.32),calf*legFit,calf*.91*legFit),
      ring(between(knee,heel,.89),ankle*1.13*legFit,ankle*1.06*legFit),
      ring(heel,ankle*1.21*legFit,ankle*1.15*legFit),
    ]});
    const shoe=([dy,dz])=>[heel[0],heel[1]+dy*Math.cos(toe)-dz*Math.sin(toe),heel[2]+dy*Math.sin(toe)+dz*Math.cos(toe)];
    limbs.push({mesh:"shoes",rings:[
      ring(shoe([p.seated?-.027:-h*.024+.001,-h*.042]),h*.077,ankle*1.20),
      ring(shoe([p.seated?-.020:-h*.0072,-h*.042]),h*.078,ankle*1.21),
      ring(shoe([h*.015,-h*.015]),h*.048,ankle*1.01),
    ]});
    const shoulderPoint=[side*shoulder*.89,collar-h*.041,0];
    const upperArmStart=lean(shoulderPoint);
    const rest=restingArm(p,shape,upperBody,upperArmStart,side,armSwing);
    const baggageGrip=p.baggage?stationBaggageGrip(p,side):null;
    const holdsTote=side===-1 && bag;
    const brace=impact && p.contactPose.side===side && !p.cardHeld && !p.magneticReach && !p.walletSide && !p.stationGesture?
      impact.hands*h:0;
    const grip=baggageGrip && placement.local(baggageGrip);
    const hand=holdsTote?bag.grip:grip??(brace?
      [rest.wrist[0]-side*brace*.036,rest.wrist[1]+brace*.09,rest.wrist[2]-brace*.06]:rest.wrist);
    const approach=p.cardAt===null?0:clamp((time-p.cardAt)/85,0,1);
    const retreat=p.cardUpAt===null?1:1-clamp((time-p.cardUpAt)/160,0,1);
    const reach=side===(p.mediaHand??1)?approach*retreat:0;
    const carriesWallet=side===1 && !!p.walletSide;
    const arm=carriesWallet?(recordedWallet??passengerWalletArm(p,shape,upperBody,placement,upperArmStart,
      rest,passengerWalletContact(p),cardTarget,reach)):null;
    const holdingPhone=side===phone.hand && !baggageGrip;
    const handoff=phone.transfer && (holdingPhone || !phone.pocket)?{point:placement.point(lean(phone.pocket?
      [side*h*.105,h*.51,.012]:[side*h*.023,h*.63,-h*.155])),weight:phone.transfer}:null;
    const ambient=!reach && !carriesWallet && !baggageGrip && !holdsTote?
      handoff??(holdingPhone?{point:placement.point(lean([side*h*.125,h*.68,-h*.17])),weight:p.phoneLook??0}:
        passengerAmbientArm(p,time,side,placement)):null;
    const gesture=(p.stationGesture?.side??1)===side && !reach && !carriesWallet?
      p.stationGesture??ambient:ambient;
    const aim=gesture?placement.local(gesture.point):null;
    if(aim && gesture.grip){
      const toward=unit(sub(aim,upperArmStart));
      for(let i=0;i<3;i++)aim[i]-=toward[i]*shape.handLength*.16;
    }
    const mediaDirection=p.magneticReach && reach?sub(cardTarget,upperArmStart):null;
    const towardReader=mediaDirection && Math.hypot(...mediaDirection)>.0001?unit(mediaDirection):null;
    const wristTarget=towardReader?cardTarget.map((value,index)=>
      value-(shape.handLength*.6+.027*stationMeters)*towardReader[index]):cardTarget;
    const target=hand.map((value,i)=>aim?mix(value,aim[i],gesture.weight):mix(value,wristTarget[i],reach));
    // Solve to the closed palm, then recover the wrist along the same
    // forearm. The fingers stay wrapped around the moving handle.
    const hold=grip && p.baggage==="suitcase"?1-reach:0;
    const bend=upperBody.vector([side*(.12+.16*hold),-1+.63*hold,holdsTote?.85:.43+.64*hold]);
    const fingers=shape.handLength*mix(.61,.39,hold);
    const size=hold?{...shape,forearmLength:shape.forearmLength+fingers*.43*hold}:shape;
    const {elbow,wrist}=arm??(hand===rest.wrist&&!reach&&!aim?rest:armToward(upperArmStart,target,size,upperBody,side,bend));
    if(hold)for(let i=0;i<3;i++)wrist[i]=mix(elbow[i],wrist[i],shape.forearmLength/size.forearmLength);
    const forearmMesh=garment.longSleeves?"clothing":"skin";
    const cuff=elbow.map((value,i)=>mix(value,wrist[i],garment.longSleeves?.88:1));
    const sleeveEnd=garment.longSleeves?elbow:upperArmStart.map((value,i)=>mix(value,elbow[i],.60));
    const upperAxis=unit(sub(elbow,upperArmStart)),forearmAxis=unit(sub(wrist,elbow));
    const elbowAxis=unit(upperAxis.map((v,i)=>v+forearmAxis[i]));
    const along=(from,to,t)=>from.map((v,i)=>mix(v,to[i],t));
    const profile=(point,axis,radius)=>({point,axis,radius});
    // Round the sleeve cap over the shoulder joint. Its top stays
    // attached to the clavicle even when the hand reaches forward.
    const upperRings=[
      profile(lean([side*shoulder*.752,collar-h*.021,0]),upperBody.vector([side*.72,-.694,0]),upperArm*.50),
      profile(lean([side*shoulder*.863,collar-h*.026,0]),upperBody.vector([side*.46,-.888,0]),upperArm*.86),
      profile(lean([side*shoulder*.895,collar-h*.041,0]),upperBody.vector([side*.13,-.992,0]),upperArm*1.045),
      profile(along(upperArmStart,elbow,.14),upperAxis,upperArm),
    ];
    const elbowRing=profile(elbow,elbowAxis,forearm*(garment.longSleeves?1.12:.89));
    const cuffRing=profile(cuff,forearmAxis,forearm*(garment.longSleeves?.82:.63));
    const lowerRings=[elbowRing,profile(along(elbow,wrist,.26),forearmAxis,forearm*(garment.longSleeves?1.17:.97)),cuffRing];
    if(garment.longSleeves){
      limbs.push({start:upperArmStart,end:elbow,radius:upperArm,mesh:"clothing",
        surface:[...upperRings,profile(along(upperArmStart,elbow,.70),upperAxis,upperArm*.83),...lowerRings]});
      limbs.push({start:elbow,end:cuff,radius:forearm,mesh:forearmMesh,joined:true});
    }else{
      const hem=profile(sleeveEnd,upperAxis,upperArm*.82);
      limbs.push({start:upperArmStart,end:sleeveEnd,radius:upperArm,mesh:"clothing",surface:[...upperRings,hem]});
      limbs.push({start:sleeveEnd,end:elbow,radius:upperArm*.85,mesh:"skin",surface:[hem,...lowerRings]});
      limbs.push({start:elbow,end:cuff,radius:forearm,mesh:forearmMesh,joined:true});
    }
    const gripDirection=arm?unit(arm.gripDirection):forearmAxis;
    const wantedWrist=forearmAxis.map((value,i)=>mix(value,gripDirection[i],(arm?.gripWeight??0)*.74));
    const wristAim=Math.hypot(...wantedWrist)>1e-7?unit(wantedWrist):forearmAxis;
    const wristSpan=arm?limitJointBend(forearmAxis,wristAim,Math.PI/3):wristAim;
    const showing=gesture?.presentation && gesture.weight>.06?gesture.presentation:null;
    const relaxed=drape && !reach && !holdingPhone && !baggageGrip && !arm?.gripWeight && !showing;
    const span=hold?fingers:shape.handLength*mix(relaxed?.84:.61,.27,arm?.gripWeight??gesture?.gripClosed??0);
    const start=garment.longSleeves?cuff:wrist.map((v,i)=>v-wristSpan[i]*forearm*.2);
    const tip=wrist.map((v,i)=>v+wristSpan[i]*span);
    if(relaxed){
      tip[0]-=side*h*.016;
      tip[2]+=h*.010;
    }
    const palm=along(wrist,tip,.43),knuckles=along(wrist,tip,.70);
    if(hold)tip[2]-=shape.handLength*.16*hold;
    if(relaxed){
      palm[0]+=side*h*.009;
      palm[2]-=h*.006;
      knuckles[0]+=side*h*.010;
      knuckles[2]-=h*.004;
    }
    limbs.push({start,end:tip,radius:forearm*.70,mesh:"skin",
      armJoints:{side,elbow,wrist,palm,tip,radius:forearm,offer:showing?gesture.weight:0},
      surface:[profile(start,forearmAxis,forearm*.58),profile(wrist,wristSpan,forearm*.56),
        {...profile(palm,wristSpan,forearm*.85),oval:.63},
        {...profile(knuckles,wristSpan,forearm*.73),oval:.57},
        {...profile(tip,wristSpan,forearm*.48),oval:.54}],
      card:showing==="card" || !p.hideMedia && reach>0 && (p.magneticReach || !p.phoneTap) && (!carriesWallet || !p.magneticReach),
      phone:holdingPhone && {palm,axis:wristSpan,radius:forearm*.71,side,
        raised:Math.max(p.phoneLook??0,reach,phone.transfer,showing==="phone"?gesture.weight:0)},cardPoint:wrist,
      stationPaper:showing==="paper" || side===(p.phone?-(p.phoneHand??1):1) && !!p.staffPaper,
      stationPoint:gesture?.pointing?{start:knuckles,end:tip,axis:wristSpan}:null});
    if(arm)limbs.push({wallet:arm.wallet,arm});
  }
  return limbs;
}
let lastPassengerMesh=null;
const stationPassengerMeshes=new Map();
let stationRenderEye=null;
function reuseStationPose(p,pose,time,cache){
  if(!cache?.state || !stationRenderEye || replay.frame || p.stationRole || p.magneticReach ||
    p.cardHeld || p.cardAt!=null || p.walletSide || p.stationGesture || p.phoneTransfer ||
    p.contactPose || p.ambientCue || p.stationUtterance || p.raisedBag || p.posture!=="upright")return false;
  const [x,y,z]=stationRenderEye;
  const distance=Math.hypot(pose[2]-x,pose[3]-z,(pose[4]??0)+p.height*.6-y)/stationMeters;
  if(distance<5)return false;
  // Stagger only the rebuilding of local vertices. World position, heading,
  // gait, the optical body and collision checks continue on every tick.
  const interval=distance<9?1000/30:distance<16?50:1000/15;
  const phase=((p.number??0)*.618033989)%1;
  return Math.floor(cache.built/interval+phase)===Math.floor(time/interval+phase);
}
function pruneStationPassengerMeshes(time){
  prunePassengerHeads(time===Infinity);
  for(const [actor,entry] of stationPassengerMeshes){
    if(time-entry.seen<1500)continue;
    if(entry.buffer)gl.deleteBuffer(entry.buffer);
    stationPassengerMeshes.delete(actor);
  }
}

function drawPassenger(time,firstPerson=false,p=passenger,offset=activeLane().offset,depth=p===passenger?gateX(activeLane()):0,
  lane=p.station?.lane??p.queuedIn?.lane??(p===passenger?activeLane():null)){
  const pose=gateRenderPose(lane,[Math.cos(p.facing),Math.sin(p.facing),p.x+depth,p.z+offset]);
  if(p.sceneLift)pose.push(p.sceneLift);
  const prior=p.npcMotion && !firstPerson?stationPassengerMeshes.get(p):null;
  if(prior?.headMatrix && reuseStationPose(p,pose,time,prior)){
    prior.seen=time;
    drawPassengerHead(p,pose,null,0,prior.headMatrix);
    drawPassengerAppearance(p,pose,prior.meshes);
    return;
  }
  const reach=p.cardAt===null?0:clamp((time-p.cardAt)/85,0,1)*
    (p.cardUpAt===null?1:1-clamp((time-p.cardUpAt)/160,0,1));
  const phonePose=passengerPhonePose(p,time);
  const meshState=[p.height,p.posture,p.postureBlend,p.clothing,p.walk,p.gaitStep,p.gaitRun,p.pivotWeight,p.bank,p.twist,p.thrust,p.strideSide,firstPerson,reach,p.magneticReach,p.magneticPaper,p.hideMedia,p.figure,p.running,p.jogging,p.seated,p.baggage,p.caseHand,p.npcMotion,p.headTurn,p.uniform,p.uniformStyle,p.phone,p.phoneLook,phonePose.hand,phonePose.transfer,p.mediaHand];
  if(p.magneticReach==="insert")meshState.push(time<p.cardAt+85);
  const {mouth,pitch}=passengerConversationPose(p,time);
  const impact=passengerContactMotion(p,time);
  if(mouth || pitch || impact)meshState.push(mouth,pitch,impact?.roll,impact?.pitch,impact?.hands);
  if(p.stationGesture || p.staffPaper || p.serviceBend)meshState.push(p.stationGesture,p.staffPaper,p.serviceBend,p.x,p.z,p.facing);
  if(p.idleStance)meshState.push(p.idleStance,p.idleSide);
  if(p.idleHand)meshState.push(p.idleHand,p.x,p.z,p.facing);
  if(p.ambientCue && time<p.ambientCue.at+p.ambientCue.seconds*1000)meshState.push(p.ambientCue,Math.floor(time/25));
  if(p.baggage)meshState.push(p.facing-(p.baggageFacing??p.facing),p.caseOffset,p.casePull,p.caseGrip);
  if(p.raisedBag)meshState.push("bag");
  if(reach>0)meshState.push(p.x,p.z,p.facing,...p.reader);
  if(p.walletSide)meshState.push(p.walletSide,p.walletMode,p.walletMotion?.x,p.walletPoint,p.walletContact?.weight,
    p.walletContact?.target.center[0],p.walletContact?.target.laneOffset,p.x,p.z,p.facing,activeLane().id,activeLane().width);
  let cached=null;
  if(p.npcMotion && !firstPerson){
    cached=prior;
    if(!cached){
      cached={meshes:{},state:null};
      stationPassengerMeshes.set(p,cached);
    }
    cached.seen=time;
  }
  const meshes=cached?.meshes??humanMeshes;
  const gpuHead=!!cached && p.posture!=="arch-back";
  // Simplify only sub-pixel details. Logical joints, personal space and
  // optical silhouettes always use the same full body.
  const distant=gpuHead && !replay.frame && stationRenderEye!=null &&
    Math.hypot(stationRenderEye[0]-pose[2],stationRenderEye[2]-pose[3],
      stationRenderEye[1]-p.height*.65-(pose[4]??0))>5.5*stationMeters;
  const blink=gpuHead && !distant?passengerBlink(p,time):0;
  meshState.push(distant,blink,distant?0:p.eyeTurn);
  const previous=cached?cached.state:lastPassengerMesh;
  if(!previous || meshState.length!==previous.length ||
    meshState.some((value,index)=>value!==previous[index])){
    updatePassengerMeshes(time,firstPerson,p,null,meshes,gpuHead,cached,distant,blink);
    if(cached){cached.state=meshState;cached.built=time;}
    else lastPassengerMesh=meshState;
  }
  const captured=captureReplayActor(p,pose);
  if(captured)replay.suppressMesh=true;
  if(gpuHead)cached.headMatrix=drawPassengerHead(p,pose,impact,pitch);
  else if(cached)cached.headMatrix=null;
  drawPassengerAppearance(p,pose,meshes);
  if(captured)replay.suppressMesh=false;
}
function drawPassengerAppearance(p,pose,meshes=humanMeshes){
  const garment=passengerGarment(p);
  const outfit=p.uniform?null:stationWardrobe[p.outfit];
  const cloth=outfit?garment.color.map((value,index)=>index===3?1:value*.25+outfit.tone[index]*.75):garment.color;
  const trim=outfit && p.clothing!=="stripe"?garment.trim.map((value,index)=>index===3?1:value*.54+outfit.tone[index]*.46):garment.trim;
  const skin=p.figure?.skinColor??[.95,.72,.56,1];
  const colors={lips:[skin[0]*.99,skin[1]*.79,skin[2]*.82,1],eyes:[.86,.851,.82,1],pupils:[.135,.092,.073,1],
    facialHair:[.235,.172,.154,1],clothing:cloth,garmentTrim:trim,shoes:p.uniform?[.069,.071,.075,1]:outfit?.shoes??[.13,.105,.090,1],
    hair:p.figure?.hairColor??[.12,.085,.066,1],skin,
    trousers:p.uniform?[.086,.098,.136,1]:outfit?.trousers??p.figure?.trousers??[.14,.19,.30,1]};
  if(outfit)colors.uniformTie=p.figure?.scarf?[.67,.27,.22,1]:p.figure?.style==="school"?[.51,.18,.19,1]:[.14,.26,.44,1];
  for(const [name,mesh] of Object.entries(meshes)){
    if(!mesh.count)continue;
    mesh.color=colors[name]??mesh.color;
    mesh.finish=name==="skin"?6:name==="hair"?8:
      name==="clothing" || name==="trousers" || name==="uniformShirt"?7:0;
    draw(mesh,pose);
  }
}
const passengerProfileCircles=new Map([8,12,16,24,32].map(slices=>[slices,
  Array.from({length:slices},(_,i)=>{
    const angle=i*Math.PI*2/slices;
    return [Math.cos(angle),Math.sin(angle)];
  })]));

// The two profile builders share the same interleaved XYZ + normal layout.
// Emit directly into the batch without spread/slice temporaries per triangle.
function emitSurfaceVertex(out,v,n=v,i=3){
  out.push(v[0],v[1],v[2],n[i],n[i+1],n[i+2]);
}
function surfaceStrip(out,a,b,c,d){
  emitSurfaceVertex(out,a);emitSurfaceVertex(out,b);emitSurfaceVertex(out,c);
  emitSurfaceVertex(out,a);emitSurfaceVertex(out,c);emitSurfaceVertex(out,d);
}
function surfaceCap(out,point,a,b,normal){
  emitSurfaceVertex(out,point,normal,0);
  emitSurfaceVertex(out,a,normal,0);
  emitSurfaceVertex(out,b,normal,0);
}
function appendLimbSurface(out,rings,sides=12){
  const circle=passengerProfileCircles.get(sides);
  const first=rings[0].axis;
  const reference=Math.abs(first[0])>.83?[0,0,1]:[1,0,0];
  let side=unit(cross(first,reference));
  const rows=rings.map(({point,axis,radius,oval=1})=>{
    const projection=dot(axis,side);
    const perpendicular=sub(side,axis.map(v=>v*projection));
    side=Math.hypot(...perpendicular)>1e-6?unit(perpendicular):unit(cross(axis,Math.abs(axis[1])>.9?[1,0,0]:[0,1,0]));
    const depth=cross(axis,side);
    return circle.map(([cos,sin])=>{
      const sweep=sin*oval;
      const tangent=sin/oval,inv=oval===1?1:1/Math.sqrt(cos*cos+tangent*tangent);
      return [point[0]+radius*(side[0]*cos+depth[0]*sweep),point[1]+radius*(side[1]*cos+depth[1]*sweep),
        point[2]+radius*(side[2]*cos+depth[2]*sweep),
        (side[0]*cos+depth[0]*tangent)*inv,(side[1]*cos+depth[1]*tangent)*inv,(side[2]*cos+depth[2]*tangent)*inv];
    });
  });
  for(let row=1;row<rows.length;row++)for(let i=0;i<sides;i++){
    const j=(i+1)%sides;
    const a=rows[row-1][i],b=rows[row-1][j],c=rows[row][j],d=rows[row][i];
    surfaceStrip(out,a,b,c,d);
  }
  const start=rings[0],end=rings.at(-1),lastRow=rows.at(-1);
  const startNormal=start.axis.map(v=>-v);
  for(let i=0;i<sides;i++){
    const j=(i+1)%sides;
    surfaceCap(out,start.point,rows[0][j],rows[0][i],startNormal);
    surfaceCap(out,end.point,lastRow[i],lastRow[j],end.axis);
  }
}

function appendBodyProfile(out,rings,axes,slices=16){
  const vector=axes?.vector??(value=>value);
  const right=vector([1,0,0]),up=vector([0,1,0]),forward=vector([0,0,1]);
  const top=rings.at(-1),bottom=rings[0],circle=passengerProfileCircles.get(slices);
  const rows=rings.map(({point,radius:[depth,width]},index)=>{
    const first=rings[Math.max(0,index-1)],last=rings[Math.min(index+1,rings.length-1)];
    const rise=dot(sub(last.point,first.point),up);
    const taperX=Math.abs(rise)>1e-7?-(last.radius[1]-first.radius[1])/(width*rise):0;
    const taperZ=Math.abs(rise)>1e-7?-(last.radius[0]-first.radius[0])/(depth*rise):0;
    return circle.map(([cos,sin])=>{
      const x=width*cos,z=depth*sin;
      const u=cos/width,v=taperX*cos*cos+taperZ*sin*sin,w=sin/depth;
      const inv=1/Math.sqrt(u*u+v*v+w*w);
      const a=u*inv,b=v*inv,c=w*inv;
      return [
        point[0]+right[0]*x+forward[0]*z,point[1]+right[1]*x+forward[1]*z,point[2]+right[2]*x+forward[2]*z,
        right[0]*a+up[0]*b+forward[0]*c,right[1]*a+up[1]*b+forward[1]*c,right[2]*a+up[2]*b+forward[2]*c,
      ];
    });
  });
  const ascending=bottom.point[1]<top.point[1],down=up.map(value=>-value),lastRow=rows.at(-1);
  const bottomNormal=ascending?down:up,topNormal=ascending?up:down;
  for(let i=0;i<slices;i++){
    const next=(i+1)%slices;
    for(let j=1;j<rings.length;j++){
      const p=rows[j-1][i],q=rows[j-1][next];
      const r=rows[j][next],s=rows[j][i];
      if(ascending)surfaceStrip(out,p,s,r,q);
      else surfaceStrip(out,p,q,r,s);
    }
    const first=ascending?i:next,second=ascending?next:i;
    surfaceCap(out,bottom.point,rows[0][first],rows[0][second],bottomNormal);
    surfaceCap(out,top.point,lastRow[second],lastRow[first],topNormal);
  }
}
// Wrap both shoulder straps around the posed garment, not the bare torso.
function appendPackStraps(out,{rings,axes}){
  const front=axes.vector([0,0,-1]);
  for(const side of [-1,1]){
    let prior;
    for(const [index,center,width,back] of [[1,.96,.038,0],[2,.67,.12,0],[3,.61,.115,0],
        [3,.61,.115,.56],[3,.61,.115,1.27],[2,.67,.12,1.95]]){
      const {point,radius:[depth,radius]}=rings[index];
      const row=[center-width,center+width].map(u=>{
        const y=back>0 && back<1.3?.014*stationMeters:0;
        const delta=axes.vector([side*u*radius,y,depth*(back-Math.sqrt(1-u*u))-.004*stationMeters]);
        return point.map((v,i)=>v+delta[i]);
      });
      if(prior)appendQuad(out,[prior[0],prior[1],row[1],row[0]],front);
      prior=row;
    }
  }
}

function appendGarmentDetails(out,torso,kind){
  const {rings,axes}=torso;
  const forward=axes.vector([0,0,-1]),right=axes.vector([1,0,0]);
  // Interpolate the garment section once before projecting it onto the
  // body. Shared edges use the same points at seams and around stripes.
  function clothSection(level){
    const i=Math.floor(level),a=rings[i],b=rings[Math.min(i+1,rings.length-1)],t=level-i;
    if(!t)return a;
    return {point:a.point.map((v,j)=>v+(b.point[j]-v)*t),
      radius:a.radius.map((v,j)=>v+(b.radius[j]-v)*t)};
  }
  function clothPoint(point,x,z){
    return [point[0]+right[0]*x+forward[0]*z,point[1]+right[1]*x+forward[1]*z,
      point[2]+right[2]*x+forward[2]*z];
  }
  function onCloth(level,x){
    const {point,radius}=clothSection(level);
    return clothPoint(point,radius[1]*x,radius[0]*Math.sqrt(1-x*x)+.0011);
  }
  function strip(from,to,x,width){
    for(let ring=from+1;ring<=to;ring++){
      appendQuad(out,[onCloth(ring-1,x-width),onCloth(ring-1,x+width),
        onCloth(ring,x+width),onCloth(ring,x-width)],forward);
    }
  }
  function trimTriangle(points){for(const [ring,x] of points)out.push(...onCloth(ring,x),...forward);}
  function band(from,to,left=-.94,right=.94){
    const pieces=Math.ceil((right-left)*7);
    for(let part=0;part<pieces;part++){
      const a=left+(right-left)*part/pieces,b=left+(right-left)*(part+1)/pieces;
      appendQuad(out,[onCloth(from,a),onCloth(from,b),onCloth(to,b),onCloth(to,a)],forward);
    }
  }
  function buttons(from,to,count,x=0){
    for(let index=0;index<count;index++){
      const y=from+(to-from)*index/Math.max(1,count-1);
      const point=onCloth(y,x);
      appendTube(out,point,point.map((value,i)=>value+.0015*forward[i]),.0031,true);
    }
  }
  function around(from,to){
    const circle=passengerProfileCircles.get(16);
    const rim=({point,radius})=>circle.map(([x,z])=>
      clothPoint(point,(radius[1]+.001)*x,(radius[0]+.001)*z));
    const bottom=rim(clothSection(from)),top=rim(clothSection(to));
    const angles=passengerProfileCircles.get(32);
    for(let i=0;i<16;i++){
      const j=(i+1)%16,[x,z]=angles[2*i+1];
      const normal=[right[0]*x+forward[0]*z,right[1]*x+forward[1]*z,right[2]*x+forward[2]*z];
      appendQuad(out,[bottom[i],bottom[j],top[j],top[i]],normal);
    }
  }
  if(kind==="fieldJacket" || kind==="gilet"){
    strip(0,4,0,.024);
    for(const side of [-1,1]){
      const [lo,hi]=side<0?[-.78,-.35]:[.35,.78];
      if(kind==="fieldJacket"){
        band(2.71,2.85,lo,hi);
        band(.82,.96,lo,hi);
        buttons(2.62,2.62,1,side*.55);
      }else{
        strip(3,4,side*.67,.035);
        band(1.08,1.17,lo,hi);
      }
    }
    band(3.85,3.98,-.34,.34);
    return;
  }
  if(kind==="cardigan"){
    band(.12,2.2,-.023,.023);
    for(const side of [-1,1]){
      const edge=(level,u)=>onCloth(level,side*u);
      // Follow the changing cross-section, including the notch in the lapel.
      for(const [lo,a,b,hi,c,d] of [[2,.035,.11,3,.27,.59],[3,.27,.59,3.24,.31,.48],
        [3.24,.31,.56,4,.45,.72]]){
        for(let j=0;j<3;j++){
          const u=j/3,v=(j+1)/3;
          appendQuad(out,[edge(lo,a+(b-a)*u),edge(lo,a+(b-a)*v),
            edge(hi,c+(d-c)*v),edge(hi,c+(d-c)*u)],forward);
        }
      }
      band(1.21,1.28,side<0?-.78:.37,side<0?-.37:.78);
    }
    buttons(.51,2.0,kind==="blazer"?2:4,kind==="coat"?-.18:.035);
    if(kind==="coat")buttons(.51,2.0,4,.18);
    return;
  }
  if(kind==="stripe" || kind==="puffer"){
    for(const level of [.33,.83,1.34,1.85,2.36,2.83])around(level,level+(kind==="stripe"?.14:.025));
    if(kind==="puffer")strip(0,4,0,.022);
    band(3.62,3.77,-.45,.45);
    return;
  }
  if(kind==="polo"){
    band(3.22,3.97,-.055,.055);
    trimTriangle([[4,-.10],[3.83,-.54],[3.38,-.27]]);
    trimTriangle([[4,.10],[3.83,.54],[3.38,.27]]);
    buttons(3.36,3.85,2);
    return;
  }
  if(kind==="sweatshirt" || kind==="wool" || kind==="tee"){
    band(3.67,3.94,-.61,.61);
    if(kind!=="tee")band(.02,.24);
    return;
  }
  if(kind==="shirt" || kind==="denim"){
    strip(0,4,0,.023);
    trimTriangle([[4,0],[4,-.54],[2,-.27]]);
    trimTriangle([[4,.54],[4,0],[2,.27]]);
    if(kind==="denim"){
      for(const x of [-.53,.53]){
        strip(2,3,x-.17,.014);
        strip(2,3,x+.17,.014);
      }
    }
  }else if(kind==="leather" || kind==="nylon"){
    strip(0,4,0,.032);
    strip(1,2,-.65,.025);
    strip(1,2,.65,.025);
  }else if(kind==="hoodie"){
    strip(2,4,-.24,.024);
    strip(2,4,.24,.024);
    const top=rings.at(-1).point;
    const height=Math.hypot(...sub(rings.at(-1).point,rings[0].point));
    const up=axes.vector([0,1,0]);
    const from=top.map((value,i)=>value-forward[i]*.031-up[i]*height*.16);
    const to=from.map((value,i)=>value+up[i]*height*.21);
    appendTube(out,from,to,[height*.12,height*.19],true);
  }
}
function appendUniformDetails(meshes,torso,style,distant=false){
  const {rings,axes}=torso;
  const front=axes.vector([0,0,-1]),side=axes.vector([1,0,0]);
  function point(level,x,lift){
    const lower=Math.floor(level),upper=Math.min(rings.length-1,lower+1),fraction=level-lower;
    const at=({point,radius:[depth,width]})=>point.map((value,index)=>value+side[index]*width*x+
      front[index]*(depth*Math.sqrt(1-x*x)+lift));
    const a=at(rings[lower]),b=at(rings[upper]);
    return a.map((value,index)=>value+(b[index]-value)*fraction);
  }
  function panel(mesh,rows,lift=.0016){
    const out=meshes[mesh];
    for(let index=1;index<rows.length;index++){
      const [bottom,left,right]=rows[index-1],[top,nextLeft,nextRight]=rows[index];
      const across=Math.max(1,Math.ceil(Math.max(right-left,nextRight-nextLeft)*(distant?4:8)));
      const vertical=Math.max(1,Math.ceil((top-bottom)*(distant?1:3)));
      const levels=Array.from({length:vertical+1},(_,index)=>index/vertical);
      for(let ring=Math.floor(bottom)+1;ring<top;ring++)levels.push((ring-bottom)/(top-bottom));
      levels.sort((a,b)=>a-b);
      const at=(u,v)=>point(bottom+(top-bottom)*v,
        left+(nextLeft-left)*v+u*((right-left)*(1-v)+(nextRight-nextLeft)*v),lift);
      for(let y=1;y<levels.length;y++)for(let x=0;x<across;x++){
        const u=x/across,v=levels[y-1],w=(x+1)/across,t=levels[y];
        if(t-v<1e-6)continue;
        appendQuad(out,[at(u,v),at(w,v),at(w,t),at(u,t)],front);
      }
    }
  }
  const patch=(mesh,low,high,left,right,lift)=>panel(mesh,[[low,left,right],[high,left,right]],lift);
  const button=(mesh,level,x,radius)=>{
    const on=point(level,x,.0018),top=on.map((value,index)=>value+front[index]*.0021);
    appendTube(meshes[mesh],on,top,radius*stationMeters,true);
  };
  if(style==="business"){
    panel("uniformShirt",[[2.08,0,0],[3,-.30,.30],[4,-.49,.49]],.0025);
    for(const hand of [-1,1]){
      const row=(y,a,b)=>[y,...(hand===1?[a,b]:[-b,-a])];
      panel("uniformShirt",[row(3.41,.17,.17),row(3.83,.035,.38),row(4,.13,.49)],.0038);
    }
    panel("uniformTie",[[2.18,0,0],[2.45,-.08,.08],[3.53,-.063,.063],[3.96,-.13,.13]],.0032);
    for(const hand of [-1,1]){
      const row=(y,a,b)=>[y,...(hand>0?[a,b]:[-b,-a])];
      panel("garmentTrim",[row(1.96,.03,.04),row(2.88,.26,.57),row(3.10,.32,.48),row(3.16,.32,.56),row(4,.46,.73)],.002);
    }
    button("garmentTrim",1.79,0,.006);
    button("garmentTrim",1.28,0,.006);
    return;
  }
  if(style==="sport"){
    for(const hand of [-1,1]){
      const row=(y,x)=>[y,x*hand-.041,x*hand+.041];
      panel("uniformShirt",[row(2.1,.9),row(2.8,.56),row(3.34,.29),row(4,.45)],.002);
    }
    return;
  }
  if(style==="scarf"){
    patch("uniformTie",3.6,4,-.80,.80,.004);
    panel("uniformTie",[[1.68,.16,.47],[2.8,.22,.55],[3.72,.09,.40]],.0043);
    patch("uniformStripe",1.8,1.91,.18,.47,.0047);
    return;
  }
  if(style==="summer"){
    patch("garmentTrim",.09,3.76,-.032,.044);
    patch("uniformBadge",.01,.30,-.91,.91,.0023);
    patch("uniformMetal",.07,.25,-.13,.13,.0032);
    for(const level of [.59,1.29,1.95,2.48,3.03])button("uniformMark",level,0,.010);
    for(const x of [-1,1]){
      const [left,right]=[x*.25,x*.63].sort((a,b)=>a-b);
      patch("uniformShirt",1.91,2.79,left,right,.0024);
      patch("garmentTrim",2.57,2.68,left,right,.0032);
      patch("garmentTrim",1.91,1.95,left+.04,right-.04,.0032);
      patch("garmentTrim",1.99,2.53,left+.04,left+.070,.0032);
      patch("uniformBadge",3.32,3.50,x<0?-.92:.68,x<0?-.68:.92,.0025);
      patch("uniformMetal",3.38,3.44,x<0?-.86:.74,x<0?-.74:.86,.0035);
    }
  }else{
    panel("uniformShirt",[[2.09,0,0],[2.37,-.16,.16],[3.24,-.38,.38],[3.83,-.61,.61],[4,-.70,.70]]);
    for(const hand of [-1,1]){
      const row=(level,a,b)=>[level,...[a*hand,b*hand].sort((x,y)=>x-y)];
      panel(style==="vest"?"uniformShirt":"uniformLapels",[
        row(2.10,0,0),row(2.37,.14,.17),row(2.76,.241,.38),row(3.28,.37,.68),row(3.60,.41,.50),row(4,.42,.66)
      ],.0031);
      const [left,right]=[hand*.36,hand*.71].sort((a,b)=>a-b);
      patch("uniformLapels",1.15,1.39,left,right,.0031);
      patch("uniformBadge",1.15,1.19,left,right,.0033);
    }
    for(const level of [.64,1.22,2.0])button("uniformMetal",level,.045,.014);
    patch("uniformBadge",.035,2.13,-.016,.008,.0021);
    if(style==="jacket"){
      panel("uniformTie",[[2.14,0,0],[2.38,-.088,.088],[3.18,-.086,.086],[3.45,-.11,.11],[3.64,-.072,.072]],.0039);
      for(const level of [2.49,2.74,2.99,3.22]){
        panel("uniformStripe",[[level,-.075,-.075],[level+.036,-.075,.002],[level+.093,-.002,.075],
          [level+.135,.075,.075]],.0042);
      }
      for(const hand of [-1,1])button("uniformMetal",3.63,hand*.50,.0065);
    }
  }
  patch("uniformBadge",2.88,3.09,.34,.71,.0042);
  patch("uniformMark",2.96,2.991,.39,.66,.0048);
}

function appendStationCap(meshes,head,pose,rounded=false){
  const rise=head.ry,base=head.center+rise*.385;
  const ring=(y,x,z)=>({point:pose.point([0,base+y*rise,0]),radius:[head.rz*z,head.rx*x]});
  const rows=rounded?[[0,1.012,1.02],[.34,1.065,1.07],[.62,.99,1.00],[.83,.71,.74],[.94,.36,.45],[.97,.13,.17]]:
    [[0,1.005,1.017],[.26,1.016,1.026],[.35,1.145,1.075],[.63,1.30,1.12],[.78,1.196,1.09],[.84,.88,.88],[.86,.34,.42]];
  appendBodyProfile(meshes.cap,rows.map(args=>ring(...args)),pose,32);
  appendBodyProfile(meshes.capBand,[ring(.135,1.026,1.035),ring(.178,1.030,1.039)],pose,32);
  const point=(angle,reach,thickness=0)=>pose.point([Math.sin(angle)*head.rx*reach,
    base-rise*((reach-1)*(.16+.10*Math.cos(angle)))+thickness,-Math.cos(angle)*head.rz*reach]);
  const normal=pose.vector([0,1,0]);
  const arc=rounded?Math.PI*2:2.24;
  for(let index=0;index<24;index++){
    const a=(index/24-.5)*arc,b=((index+1)/24-.5)*arc;
    const brim=angle=>rounded?1.20:1.04+.49*Math.max(0,1-(angle/(arc/2))**2);
    const edgeA=point(a,brim(a)),edgeB=point(b,brim(b));
    appendQuad(meshes.capVisor,[point(a,1.00),edgeA,edgeB,point(b,1.00)],normal);
    const edge=pose.vector([Math.sin((a+b)/2),0,-Math.cos((a+b)/2)]);
    appendQuad(meshes.capVisor,[edgeA,point(a,brim(a),-.0027),point(b,brim(b),-.0027),edgeB],edge);
  }
  const y=base+rise*(rounded?.49:.55),z=-head.rz*(rounded?1.04:1.105);
  const scale=rise*.122,crest=(angle,r)=>pose.point([Math.cos(angle)*r,y+Math.sin(angle)*r,z-.001]);
  for(let ray=0;ray<16;ray++){
    const angle=Math.PI*ray/8,next=Math.PI*(ray+1)/8;
    meshes.capBadge.push(...pose.point([0,y,z-.0023]),...pose.vector([0,0,-1]),
      ...crest(angle,scale*(ray%2?.66:1)),...pose.vector([0,0,-1]),
      ...crest(next,scale*(ray%2?1:.66)),...pose.vector([0,0,-1]));
  }
}

const passengerHeadProfiles=new Map();

