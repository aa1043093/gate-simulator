function passengerHeadTransform(p,upper,head,pitch=0){
  if(p.posture==="stoop" && p.figure?.curvature)pitch+=.30*p.figure.curvature;
  // Keep the gaze on the path as the upper body turns sideways.
  const yaw=(p.headTurn??0)-.68*(p.twist??0);
  if(!yaw && !pitch)return upper;
  const c=Math.cos(yaw),s=Math.sin(yaw);
  const cp=Math.cos(pitch),sp=Math.sin(pitch),pivot=head.center-head.ry*.86;
  const rotate=([x,y,z])=>{
    const depth=z*cp+y*sp;
    return [c*x+s*depth,y*cp-z*sp,c*depth-s*x];
  };
  return {vector:value=>upper.vector(rotate(value)),
    point:([x,y,z])=>{
      const [a,b,d]=rotate([x,y-pivot,z]);
      return upper.point([a,b+pivot,d]);
    }};
}

function walletFaceForHeading(facing){
  const forward=-Math.cos(facing),right=-Math.sin(facing);
  return (Math.abs(forward)>Math.abs(right)?forward:right)<0?"tx":"rx";
}
function steerWallet(p){
  if(p.walletSide && !p.cardHeld && !p.magneticReach){
    const side=walletFaceForHeading(p.facing);
    if(side!==p.walletSide)p.walletEarlyDirection=0;
    p.walletSide=side;
  }
}
function profileTopOverSpan(profile,low,high){
  let top=-Infinity;
  for(let i=1;i<profile.length;i++){
    const [x0,,y0]=profile[i-1],[x1,,y1]=profile[i];
    if(x1<low || x1===x0)continue;
    if(x0>high)break;
    const at=x=>y0+(y1-y0)*(x-x0)/(x1-x0);
    top=Math.max(top,at(Math.max(x0,low)),at(Math.min(x1,high)));
  }
  return top;
}
function keepWalletAboveHousing(center,fromZ){
  const [x,y,z]=center,[halfWidth,halfHeight,halfDepth]=walletHalfSize;
  fromZ??=z;
  let clearY=y;
  // The wallet spans the width of the deck in front of the recessed window.
  // Let its bottom ride over the highest solid part under that footprint.
  for(const {profile,z0,z1,sign} of stationLaneContext?.housing??opticalCabinets){
    if(Math.max(z,fromZ)+halfDepth<=z0 || Math.min(z,fromZ)-halfDepth>=z1)continue;
    const top=profileTopOverSpan(profile,x*sign-halfWidth,x*sign+halfWidth);
    clearY=Math.max(clearY,top+halfHeight+.0003);
  }
  return [x,clearY,z];
}
function walletGuide(p){
  const sensors=(stationLaneContext?.reflective??activeReflection??[])
    .filter(beam=>beam.emitter.toLowerCase()===p.walletSide).map(beam=>beam.start).sort((a,b)=>a[0]-b[0]);
  let x=p.x;
  const leaning=!!upperBodyTilts[p.posture];
  if(sensors.length && leaning){
    const right=sensors.findIndex(sensor=>sensor[0]>=x);
    const left=right<0?sensors.at(-1):sensors[Math.max(0,right-1)];
    const next=right<0?left:sensors[right];
    const fraction=left===next?0:(x-left[0])/(next[0]-left[0]);
    const sensorY=left[1]+(next[1]-left[1])*fraction;
    const {hip,collar}=passengerDimensions(p);
    const axis=passengerPlacement(p).vector(upperBodyTransform(p).vector([0,1,0]));
    x+=axis[0]*clamp((sensorY-hip)/axis[1],0,collar-hip);
  }
  return {sensors,x,leaning};
}
function walletGuideX(p,leadVelocity=0,running=false,guide=walletGuide(p)){
  const {sensors,x,leaning}=guide;
  if(!sensors.length || p.walletMode!=="points")return x;
  const direction=Math.sign(leadVelocity);
  for(let i=1;i<sensors.length;i++){
    const a=sensors[i-1][0],b=sensors[i][0],gap=b-a;
    const margin=Math.min(1.2/cabinetLengthCm,gap*.08);
    // Cut into the next stroke before the midpoint while leaving time to
    // hold at the sensor. EG-7000 uses the same lead at walking speeds.
    const lead=direction?Math.min(gap*(running ? .31 : .24),
      Math.abs(leadVelocity)*walletPointTravelMs(a,b,running)*(running ? .00080 : .00063)):0;
    // The moving torso already provides an approach direction while leaning.
    // Use the deadband for stationary poses, where it prevents chattering.
    const hold=leaning && direction?0:(p.walletPoint===a?margin:p.walletPoint===b?-margin:0);
    const boundary=(a+b)/2+hold-direction*lead;
    if(x<boundary)return a;
  }
  return sensors.at(-1)[0];
}
function walletPositionX(p){
  return p.walletMotion?.x??(p.walletMode==="points"?p.walletPoint:null)??walletGuideX(p);
}
const closelySpacedWalletPoints=!!model.extras.wallet_fast_points;
const walletContactMs=model.extras.wallet_follows_window_top?360:335;
const smoothWalletStep=t=>t*t*(3-2*t);
function walletPointTravelMs(from,to,running=false){
  // Smoothstep peaks at 1.5 times the average hand speed.
  const peakSpeed=running?(closelySpacedWalletPoints?660:550):(closelySpacedWalletPoints?455:350);
  const minimumMs=running?(closelySpacedWalletPoints?63:82):(closelySpacedWalletPoints?86:120);
  return Math.max(minimumMs,Math.abs(to-from)*cabinetLengthCm*1.5/peakSpeed*1000);
}
function advanceWalletMotion(p,elapsed,time,longitudinalVelocity=null){
  if(!p.walletSide || (p.walletMode!=="points"&&!p.walletMotion))return false;
  const running=p.jogging && Math.abs(longitudinalVelocity)>.01;
  const guide=walletGuide(p);
  const leanOffset=guide.x-p.x;
  const leanShift=leanOffset-(p.walletLeanOffset??leanOffset);
  p.walletLeanOffset=leanOffset;
  const leanVelocity=elapsed && Math.abs(leanShift)>1e-6?clamp(leanShift/elapsed,-.65,.65):0;
  const torsoVelocity=(longitudinalVelocity??0)+leanVelocity;
  const leadVelocity=(running||closelySpacedWalletPoints||guide.leaning||leanVelocity)?torsoVelocity:0;
  const restPoint=walletGuideX(p,0,running,guide);
  let target=leadVelocity?walletGuideX(p,leadVelocity,running,guide):restPoint;
  if(p.walletMode==="points"){
    // Finish a point selected early when the passenger slows down. Reversing
    // along the lane releases that selection immediately.
    const direction=p.walletEarlyDirection;
    if(direction && torsoVelocity*direction>=0 && (target-p.walletPoint)*direction<0){
      target=p.walletPoint;
    }else if(direction && (!leadVelocity || target!==p.walletPoint || restPoint===p.walletPoint)){
      p.walletEarlyDirection=0;
    }
    if(longitudinalVelocity===0 && !leanVelocity)target=p.walletPoint??target;
    if(p.walletPoint!==target){
      const from=p.walletMotion?.x??p.walletPoint??target;
      p.walletEarlyDirection=leadVelocity && target!==restPoint?Math.sign(leadVelocity):0;
      p.walletPoint=target;
      p.walletMotion=from!==target?{x:from,from,startedAt:time,duration:walletPointTravelMs(from,target,running)}:null;
      if(p.walletMotion){schedule();return false;}
    }
    const motion=p.walletMotion;
    if(!motion)return false;
    const before=motion.x;
    const progress=clamp((time-motion.startedAt)/motion.duration,0,1);
    if(running){
      const faster=walletPointTravelMs(motion.from,target,true);
      if(faster<motion.duration){
        motion.startedAt=time-progress*faster;
        motion.duration=faster;
      }
    }
    const t=smoothWalletStep(progress);
    motion.x=motion.from+(target-motion.from)*t;
    if(t<1)schedule();
    else p.walletMotion=null;
    return motion.x!==before;
  }
  const motion=p.walletMotion;
  const before=motion.x;
  const remaining=target-before;
  if(remaining){
    const maxSpeed=(running?410:closelySpacedWalletPoints?325:265)/cabinetLengthCm;
    const acceleration=(running?3400:closelySpacedWalletPoints?2500:1950)/cabinetLengthCm;
    const targetSpeed=Math.sign(remaining)*Math.min(maxSpeed,Math.sqrt(2*acceleration*Math.abs(remaining)));
    const speed=motion.speed+clamp(targetSpeed-motion.speed,-acceleration*elapsed,acceleration*elapsed);
    const distance=(motion.speed+speed)*elapsed/2;
    if(Math.sign(distance)===Math.sign(remaining) && Math.abs(distance)>=Math.abs(remaining)){
      motion.x=target;
      motion.speed=0;
    }else{
      motion.x+=distance;
      motion.speed=speed;
    }
  }
  if(motion.x!==target)schedule();
  else p.walletMotion=null;
  return motion.x!==before;
}
function walletWindowTarget(p,shoulder){
  const lane=activeLane();
  if(Math.abs(p.z)>=lane.width/2)return null;
  const side=p.walletSide, inward=side==="tx"?1:-1;
  const ports=lane.pairs.filter(pair=>pair.row==="window")
    .map(pair=>{const [x,y,z]=pair[side].point;return [x-gateX(lane),y,z];}).sort((a,b)=>a[0]-b[0]);
  if(!ports.length)return null;
  const x=clamp(walletPositionX(p),ports[0][0],ports.at(-1)[0]);
  const right=ports.findIndex(port=>port[0]>=x);
  const a=ports[Math.max(0,right-1)],b=ports[right];
  const fraction=a===b?0:(x-a[0])/(b[0]-a[0]);
  const face=lane.faceData[side];
  const housing=model.extras.optical_housing;
  // The optical ray starts inside the aisle. Press the wallet against the
  // actual face behind that point, allowing only a small drawing tolerance.
  const window=face.cabinet.offset-lane.offset+inward*(cabinetWidth/2-(face.rear?0:housing.deck_depth));
  let center=[x,a[1]+(b[1]-a[1])*fraction,window+inward*(walletHalfSize[2]+.00006)];
  if(model.extras.wallet_follows_window_top){
    const profile=model.extras.optical_housing.rim;
    const sign=lane.faceData[side].cabinet.front==="tx"?1:-1;
    const top=profileTopOverSpan(profile,x*sign-walletHalfSize[0],x*sign+walletHalfSize[0]);
    center[1]=Math.max(center[1],top-walletHalfSize[1]);
  }
  center=keepWalletAboveHousing(center);
  const grip=[x,center[1],center[2]+inward*(walletHalfSize[2]+p.height*.020)];
  return {grip,center,side,laneOffset:lane.offset,reach:Math.hypot(...sub(grip,shoulder))/p.height};
}
function advanceWalletContact(p,time,runningVelocity=0){
  const previous=p.walletContact;
  if(!p.walletSide){
    p.walletContact=null;
    return !!previous?.weight;
  }
  const shape=passengerDimensions(p);
  const upper=upperBodyTransform(p);
  const shoulder=upper.point([shape.shoulder*.89,shape.collar-p.height*.041,0]);
  const shoulderPosition=passengerPlacement(p).point(shoulder);
  const candidate=walletWindowTarget(p,shoulderPosition);
  const elapsed=previous?clamp((time-previous.startedAt)/(previous.duration??walletContactMs),0,1):0;
  const weight=previous?previous.from+(previous.to-previous.from)*elapsed:0;
  const sameWindow=candidate&&previous&&candidate.side===previous.target.side&&
    candidate.laneOffset===previous.target.laneOffset;
  const holding=sameWindow&&previous.to===1;
  // Position selects entry and release. The weight of the gesture then changes
  // with time, including when the passenger stops near the window.
  const armReach=(shape.upperArmLength+shape.forearmLength)/p.height;
  let reach=candidate?.reach;
  if(candidate&&!holding&&runningVelocity){
    const offset=sub(candidate.grip,shoulderPosition);
    const predictedX=offset[0]-runningVelocity*.055;
    reach=Math.min(reach,Math.hypot(predictedX,offset[1],offset[2])/p.height);
  }
  const canHold=candidate&&(!weight||sameWindow)&&reach<=armReach*(holding?1.04:1);
  const to=canHold?1:0;
  if(canHold||weight>0){
    const target=canHold?candidate:previous.target;
    p.walletContact=previous?.to===to?{...previous,target,weight}:
      {target,from:weight,to,startedAt:time,weight,duration:walletContactMs*(runningVelocity ? .68 : 1)};
    if(weight!==to)schedule();
  }else p.walletContact=null;
  return (previous?.weight??0)!==weight;
}
function passengerWalletContact(p){
  const state=p.walletContact;
  if(!state?.weight)return null;
  const {center,grip,side,laneOffset}=state.target;
  const shift=laneOffset-activeLane().offset;
  return {center:[center[0],center[1],center[2]+shift],grip:[grip[0],grip[1],grip[2]+shift],side,weight:state.weight};
}
function limitJointBend(axis,direction,maximum){
  const cosine=dot(axis,direction);
  if(cosine>=Math.cos(maximum))return direction;
  const projected=sub(direction,axis.map(value=>value*cosine));
  const tangent=Math.hypot(...projected)>1e-6?unit(projected):
    unit(cross(axis,Math.abs(axis[2])<.9?[0,0,1]:[1,0,0]));
  return axis.map((value,i)=>value*Math.cos(maximum)+tangent[i]*Math.sin(maximum));
}
const armElbowLimit=150*Math.PI/180;
function restingArm(p,shape,upper,shoulder,side,armSwing){
  const swing=armSwing*side/p.height*(p.figure?.swing??1);
  if(p.npcMotion){
    const run=p.gaitRun??0;
    const fold=Math.abs(p.twist??0);
    const lift=clamp((p.gaitStep??0)/(p.height*.34),0,1);
    // The forearm trails the shoulder on the backswing. Weight on the
    // supporting foot softens the free elbow while the loaded arm hangs.
    const load=side===(p.idleSide??1)?1:-1;
    const rest=(p.idleStance??0)*(1-lift);
    const lag=side*Math.sin(p.walk)*lift*.13;
    const arc=swing*(.81+.46*run)*(1-fold);
    const abduction=.142+.038*lift-.14*fold+.032*load*rest;
    const upperAngle=arc-.116-.09*run+.04*load*rest;
    const lowerAngle=arc+.23+lag+.76*run+.65*fold+.18*Math.max(0,arc)+(.10-.14*load)*rest;
    const armAxis=(a,b)=>upper.vector(unit([side*b,-Math.cos(a),-Math.sin(a)]));
    const upperAxis=armAxis(upperAngle,abduction);
    const lowerAxis=armAxis(lowerAngle,-.03-.17*run-.22*fold);
    const elbow=shoulder.map((v,i)=>v+shape.upperArmLength*upperAxis[i]);
    const wrist=elbow.map((v,i)=>v+shape.forearmLength*lowerAxis[i]);
    return {elbow,wrist};
  }
  const upperAxis=unit(upper.vector([side*.105,-1,-swing*(p.jogging?.95:.40)]));
  const lowerAxis=unit(upper.vector([side*.075,-1,-.10-swing*(p.jogging?1.1:.49)-(p.jogging?.48:0)]));
  const elbow=shoulder.map((v,i)=>v+shape.upperArmLength*upperAxis[i]);
  const wrist=elbow.map((v,i)=>v+shape.forearmLength*lowerAxis[i]);
  return {elbow,wrist};
}
function armToward(shoulder,target,shape,upper,side,preferred,limitShoulder=false,posteriorTilt=null){
  const upperLength=shape.upperArmLength,lowerLength=shape.forearmLength;
  const offset=sub(target,shoulder),span=Math.hypot(...offset);
  const down=upper.vector([0,-1,0]),outer=upper.vector([side,0,0]),back=upper.vector([0,0,1]);
  const axis=span>1e-8?offset.map(v=>v/span):down;
  const minimum=Math.sqrt(upperLength**2+lowerLength**2+2*upperLength*lowerLength*Math.cos(armElbowLimit));
  // Reserve a little elbow flex on long reaches so the elbow responds
  // smoothly as a planted hand approaches the end of its range.
  const maximum=(upperLength+lowerLength)*(posteriorTilt===null?1:.975);
  const distance=clamp(span,minimum,maximum);
  const projection=(distance**2+upperLength**2-lowerLength**2)/(2*distance);
  const radius=Math.sqrt(Math.max(0,upperLength**2-projection**2));
  const project=vector=>sub(vector,axis.map(v=>v*dot(axis,vector)));
  let bend=project(preferred);
  if(posteriorTilt!==null){
    // The bend stays on the rear half of the wrist axis. Tilting the torso
    // must not reinterpret sideways or upward as the direction of the elbow.
    const rear=cross(axis,[side,0,0]);
    if(Math.hypot(...rear)>1e-6){
      const behind=unit(rear),lateral=cross(behind,axis);
      const towardBack=Math.max(.23,dot(preferred,behind));
      const towardSide=dot(preferred,lateral);
      let angle=clamp(Math.atan2(towardSide,towardBack)+posteriorTilt,-1.43,1.43);
      // Avoid folding the elbow into the ribs when the hand is almost
      // beneath the shoulder. Keep this restraint weak at full reach.
      const spread=side*lateral[0]*radius;
      if(spread>1e-7 && side*axis[0]<.35){
        const room=-upperLength*.06-side*axis[0]*projection;
        const minimum=Math.asin(clamp(room/spread,-.94,.94));
        angle+=smoothWalletStep(clamp((.35-side*axis[0])/.30,0,1))*Math.max(0,minimum-angle);
      }
      bend=behind.map((v,i)=>v*Math.cos(angle)+lateral[i]*Math.sin(angle));
    }
  }
  if(Math.hypot(...bend)<1e-7)bend=project(Math.abs(dot(axis,back))<.9?back:outer);
  const normal=unit(bend);
  let humerus=axis.map((v,i)=>(v*projection+normal[i]*radius)/upperLength);
  if(limitShoulder){
    const outward=clamp(dot(humerus,outer),-.14,.55);
    const swing=clamp(Math.atan2(dot(humerus,back),dot(humerus,down)),-.19,.76);
    const vertical=Math.sqrt(1-outward**2);
    const lowered=down.map((v,i)=>(v*Math.cos(swing)+back[i]*Math.sin(swing))*vertical+outer[i]*outward);
    humerus=limitJointBend([0,-1,0],lowered,Math.acos(.36));
  }
  const elbow=shoulder.map((v,i)=>v+humerus[i]*upperLength);
  const toHand=sub(shoulder.map((v,i)=>v+axis[i]*distance),elbow);
  const lower=limitJointBend(humerus,Math.hypot(...toHand)>1e-8?unit(toHand):axis,armElbowLimit);
  return {elbow,wrist:elbow.map((v,i)=>v+lower[i]*lowerLength)};
}
function passengerWalletArm(p,shape,upper,placement,shoulder,rest,contact,reader,reach){
  const h=p.height,weight=smoothWalletStep(contact?.weight??0);
  const side=contact?.side??p.walletSide,inward=side==="tx"?1:-1;
  const origin=placement.point(shoulder),lane=activeLane();
  const carryOffset=placement.vector([0,-shape.handLength*.40,-walletHalfSize[2]]);
  const neutral=placement.point(rest.wrist).map((v,i)=>v+carryOffset[i]);
  const carry=[...neutral];
  const alongside=smoothWalletStep(clamp((.68-Math.abs(p.x))/.16,0,1));
  const nearHousing=alongside>0 && Math.abs(p.z)<lane.width/2;
  if(nearHousing){
    // Keep the hanging hand on the aisle side before raising it over the deck.
    const clearance=-lane.width/2+walletHalfSize[2]+shape.forearm*1.2;
    carry[2]+=inward*alongside*Math.max(0,clearance-inward*carry[2]);
    const aisle=origin[2]*inward+lane.width/2;
    const tuck=smoothWalletStep(clamp((-.01-aisle/h)/.12,0,1));
    const deck=keepWalletAboveHousing([carry[0],carry[1],inward*(-lane.width/2-.01)],carry[2])[1];
    carry[1]+=alongside*tuck*Math.max(0,deck-carry[1]);
  }
  let offset=carryOffset,center=carry;
  if(contact){
    const {center:target,grip}=contact;
    const windowOffset=sub(target,grip);
    const advance=smoothWalletStep(clamp((weight-.23)/.77,0,1));
    offset=carryOffset.map((v,i)=>v+(windowOffset[i]-v)*weight);
    center=carry.map((v,i)=>v+(target[i]-v)*(i===2?advance:weight));
    const lift=smoothWalletStep(clamp(weight/.50,0,1));
    const settle=smoothWalletStep(clamp((weight-.72)/.28,0,1));
    const overDeck=keepWalletAboveHousing(target,carry[2])[1]+h*.014;
    center[1]=carry[1]+(overDeck-carry[1])*lift+(target[1]-overDeck)*settle;
  }
  if(nearHousing)center=keepWalletAboveHousing(center);
  const wanted=placement.local(sub(center,offset));
  const aisle=origin[2]*inward+lane.width/2;
  const near=smoothWalletStep(clamp((.11-aisle/h)/.13,0,1));
  const away=placement.localVector([0,0,inward]);
  const bend=upper.vector([.25,-.73,.96]).map((v,i)=>v+away[i]*near*.69);
  const carryWrist=placement.local(sub(carry,carryOffset));
  const start=carry.every((v,i)=>v===neutral[i])?rest:armToward(shoulder,carryWrist,shape,upper,1,bend,true);
  let arm=start;
  if(weight>0){
    const planted=placement.local(contact.grip);
    const rearPole=upper.vector([.25,-1,.55]).map((v,i)=>v+away[i]*near*.36);
    const held=armToward(shoulder,planted,shape,upper,1,rearPole,false,.04-near*.18);
    if(weight===1)arm=held;
    else{
      // The upper arm follows one arc from the carrying pose to the rear
      // elbow. Only the forearm aims at the lifted grip on the way in.
      const startUpper=unit(sub(start.elbow,shoulder)),heldUpper=unit(sub(held.elbow,shoulder));
      const upperDirection=unit(startUpper.map((v,i)=>v+(heldUpper[i]-v)*weight));
      const elbow=shoulder.map((v,i)=>v+upperDirection[i]*shape.upperArmLength);
      const aim=sub(wanted,elbow),startLower=unit(sub(start.wrist,start.elbow)),heldLower=unit(sub(held.wrist,held.elbow));
      const guidance=startLower.map((v,i)=>v+(heldLower[i]-v)*weight);
      const room=Math.hypot(...aim)/shape.forearmLength;
      const follow=smoothWalletStep(clamp(room,0,1));
      const mixed=aim.map((v,i)=>v*follow+guidance[i]*shape.forearmLength*(1-follow));
      const desired=Math.hypot(...mixed)>1e-7?unit(mixed):startLower;
      const lower=limitJointBend(upperDirection,desired,armElbowLimit);
      arm={elbow,wrist:elbow.map((v,i)=>v+lower[i]*shape.forearmLength)};
    }
  }
  if(reach){
    const tap=armToward(shoulder,reader,shape,upper,1,bend,true);
    const mixAxis=(from,to)=>unit(from.map((v,i)=>v+(to[i]-v)*reach));
    const upperDirection=mixAxis(unit(sub(arm.elbow,shoulder)),unit(sub(tap.elbow,shoulder)));
    const lowerDirection=limitJointBend(upperDirection,
      mixAxis(unit(sub(arm.wrist,arm.elbow)),unit(sub(tap.wrist,tap.elbow))),armElbowLimit);
    const elbow=shoulder.map((v,i)=>v+upperDirection[i]*shape.upperArmLength);
    arm={elbow,wrist:elbow.map((v,i)=>v+lowerDirection[i]*shape.forearmLength)};
    offset=offset.map((v,i)=>v+(carryOffset[i]-v)*reach);
  }
  let wrist=placement.point(arm.wrist);
  if(nearHousing&&contact&&!reach){
    const elbow=placement.point(arm.elbow),length=shape.forearmLength;
    let forearm=unit(sub(wrist,elbow));
    const point=()=>elbow.map((v,i)=>v+forearm[i]*length+offset[i]);
    const facingAisle=[0,0,inward];
    // Stop the solid wallet at the glass and above the deck. The forearm
    // rotates at the elbow while its length stays fixed.
    const wallLimit=(contact.center[2]-offset[2]-elbow[2])*inward/length;
    const clipDirection=(axis,minimum)=>{
      if(dot(forearm,axis)>=minimum)return;
      const angle=Math.acos(clamp(minimum,-1,1));
      forearm=limitJointBend(axis,forearm,angle);
    };
    clipDirection(facingAisle,wallLimit);
    const atHand=point(),aboveDeck=keepWalletAboveHousing(atHand);
    if(aboveDeck[1]>atHand[1]){
      const deckLimit=(aboveDeck[1]-offset[1]-elbow[1])/length;
      clipDirection([0,1,0],deckLimit);
      clipDirection(facingAisle,wallLimit);
      // If the two limits both bind, keep both components on their planes.
      if(forearm[1]<deckLimit && deckLimit**2+wallLimit**2<1){
        const along=Math.sqrt(1-deckLimit**2-wallLimit**2);
        forearm=[(Math.sign(forearm[0])||1)*along,deckLimit,wallLimit*inward];
      }
    }
    wrist=elbow.map((v,i)=>v+forearm[i]*length);
  }
  const wallet=wrist.map((v,i)=>v+offset[i]);
  return {...arm,wrist:placement.local(wrist),wallet,gripDirection:placement.localVector(offset),gripWeight:weight*(1-reach)};
}
function passengerBounds(time,p=passenger){
  const {vector:rotate,point:place}=passengerPlacement(p);
  const upper=upperBodyTransform(p,passengerContactMotion(p,time));
  const clothing=passengerGarment(p).material;
  const box=({start,end,radius,mesh})=>{
    const delta=sub(end,start), axis=unit(delta);
    const across=unit(cross(axis,Math.abs(axis[0])>.9?[0,1,0]:[1,0,0]));
    const half=Math.hypot(...delta)/2;
    const [depth,width]=Array.isArray(radius)?radius:[radius,radius];
    return {center:place(start.map((v,i)=>(v+end[i])/2)),material:mesh==="clothing"?clothing:null,
      axes:[rotate(across),rotate(axis),rotate(cross(axis,across))],
      min:[-depth,-half,-width],max:[depth,half,width]};
  };
  const parts=passengerLimbs(p,time,upper,null,false).flatMap(limb=>{
    if(limb.wallet)return {center:limb.wallet,axes:[[1,0,0],[0,1,0],[0,0,1]],
      min:walletHalfSize.map(value=>-value),max:walletHalfSize,material:walletMaterial};
    if(!limb.rings)return box(limb);
    return limb.rings.slice(1).map((ring,i)=>{
      const previous=limb.rings[i];
      return box({start:previous.point,end:ring.point,mesh:limb.mesh,
        radius:ring.radius.map((value,j)=>(value+previous.radius[j])/2)});
    });
  });
  const head=passengerDimensions(p).head, headPose=passengerHeadTransform(p,upper,head,passengerConversationPose(p,time).pitch);
  parts.push({center:place(headPose.point([0,head.center,0])),
    axes:[[1,0,0],[0,1,0],[0,0,1]].map(axis=>rotate(headPose.vector(axis))),
    min:[-head.rx,-head.ry,-head.rz],max:[head.rx,head.ry,head.rz]});
  if(p.baggage)parts.push(...stationBaggageBounds(p));
  if(p.raisedBag){
    const {panels,straps}=heldTote(p,upper);
    const center=place([0,0,0]), axes=[[1,0,0],[0,1,0],[0,0,1]].map(rotate);
    panels.forEach(({min,max})=>parts.push({center,axes,min,max,material:heldToteCloth}));
    straps.forEach(strap=>parts.push({...box(strap),material:heldToteStrap}));
  }
  return {parts:optics.boundParts(parts),anchor:[p.x,p.z],transmission:0,reflectance:65};
}
function addFollowingPassenger(){
  if(!isOperating() || !passenger || followingPassengers.length>=3 || activeLane().reset)return;
  const ahead=followingPassengers.at(-1)??passenger;
  const spacing=(Math.max(0,Number(byId("follower-gap").value)||0)+24)/cabinetLengthCm;
  const sign=passenger.side==="tx"?1:-1;
  followingPassengers.push({...ahead,x:ahead.x+sign*spacing,magneticOwner:Symbol(),
    cardHeld:false,cardAt:null,cardUpAt:null,magneticReach:null,magneticPaper:false,walletSide:null,walk:0,gaitStep:0,
    completed:false,flapContact:null});
  logEvent("旅客","後続旅客を追加",{gapCm:Math.max(0,Number(byId("follower-gap").value)||0)});
  syncControlAvailability();
  updateSimulation();
  schedule();
}

function stepFollowingPassengers(elapsed){
  let ahead=passenger,moved=false;
  const sign=passenger.side==="tx"?1:-1;
  const spacing=(Math.max(0,Number(byId("follower-gap").value)||0)+24)/cabinetLengthCm;
  for(const traveler of followingPassengers){
    const target=ahead.x+sign*spacing;
    const delta=target-traveler.x;
    const step=Math.sign(delta)*Math.min(Math.abs(delta),.31*elapsed);
    let distance=0;
    if(Math.abs(step)>.00001){
      const next=traveler.x+step*flapStepFraction(traveler,traveler.x+step,traveler.z,elapsed);
      if(canWalkAt(next,traveler.z)){
        distance=Math.abs(next-traveler.x);
        traveler.x=next;
        traveler.facing=step<0?Math.PI/2:-Math.PI/2;
      }
      schedule();
    }
    const stepping=advancePassengerGait(traveler,distance,elapsed);
    if(stepping)schedule();
    moved ||= stepping || distance>0;
    ahead=traveler;
  }
  return moved;
}

