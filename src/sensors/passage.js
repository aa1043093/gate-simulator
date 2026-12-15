// Direction follows changes in the longitudinal span of the shaded beams.
// The extra low beams can be the last ones to clear on a wide lane.
// Only installed pairs contribute samples. An outer beam alone never starts a track.
const widePassageSensors=model.extras.wide_housing?.sensors??[];
const orderedPassageSensors=[...model.extras.beams.filter(beam=>beam.receiver),...widePassageSensors]
  .sort((a,b)=>a.start[0]-b.start[0]);
const passageStations=new Map(orderedPassageSensors.map(beam=>[beam.id,beam.start[0]]));
const heightBeamStations=new Map(model.extras.beams.filter(beam=>beam.display_end).map(beam=>[beam.id,beam.start[0]]));
const heightStations=[...new Set(heightBeamStations.values())].sort((a,b)=>a-b);
// The first height-sensor zone ends halfway to the next mounted station.
// A return must have reached a through beam beyond that entrance zone.
const entranceZoneEnd={
  tx:(heightStations.at(-1)+heightStations.at(-2))/2,
  rx:(heightStations[0]+heightStations[1])/2,
};
const pastEntranceZone=(side,station)=>side==="tx"?station<entranceZoneEnd.tx:station>entranceZoneEnd.rx;
const meetsHeightRule=(rule,tx,rx)=>rule==="or"?tx||rx:tx&&rx;
const {boundaryBeams,lowerPassageBeams,terminalBeams:standardTerminalBeams,decisionBeams,decisionEndBeams,
  reverseHeightPairs,decisionHeightPair,forwardHeightPairs,fareCheckBeams}=model.extras.passage;
const terminalBeams=Object.fromEntries(Object.entries(standardTerminalBeams).map(([side,ids])=>
  [side,[...ids,...widePassageSensors.filter(beam=>(beam.start[0]>0)===(side==="tx")).map(beam=>beam.id)]]));
const heightSensorIds={tx:[],rx:[]};
for(const beam of model.extras.beams)if(beam.display_end)heightSensorIds[beam.emitter.toLowerCase()].push(beam.id);
let sensorTravelerSerial=0;

function newSensorTraveler(session,tracks=[]){
  const occupied=new Set(tracks.filter(track=>!track.done).map(track=>track.handle));
  let handle=1;
  while(occupied.has(handle))handle++;
  // The live handle is reusable. Keep a separate identity for pending fare
  // errors and recorded events, which may outlive that handle's assignment.
  return {id:sensorTravelerSerial++,handle,session,credit:null,creditSide:null,violation:null,done:false};
}

function newPassage(){
  return {side:null,exitFringe:null,previous:new Set(),paid:false,decided:false,lowerSeen:false,decisionSeen:false,decisionEndSeen:false,
    heightSeen:{tx:false,rx:false},heightLogic:{or:false,and:false},heightChecked:false,innerSeen:false,reverseArmed:false,
    paidCandidate:false,fareCheckSeen:false,returnCheckSeen:false,returnPaid:false,judgedSide:null,shadedSpan:null,travelSide:null,traveler:null,position:null};
}

// Position states are derived from the installed sensor map, not actor positions.
// JP2005004285A supplies the transition/edge-tracking principle. The groups,
// lower-beam requirement and gap tolerance below are simulator
// assumptions for EG40 and EG-7000. Neither the physical pairings used in
// their controllers nor their recognition timing have been verified.
const flapTrackingHeights=orderedPassageSensors.filter(beam=>beam.row==="flap").map(beam=>beam.start[1]);
const flapTrackingSplitHeight=(Math.min(...flapTrackingHeights)+Math.max(...flapTrackingHeights))/2;
const lowerTrackingBeams=new Set(orderedPassageSensors.filter(beam=>beam.row!=="window" &&
  (beam.row!=="flap" || beam.start[1]<=flapTrackingSplitHeight)).map(beam=>beam.id));
const positionStations=orderedPassageSensors.filter(beam=>beam.row==="window").map(beam=>beam.start[0]);
const sensorStatus=new Map(orderedPassageSensors.map(beam=>[beam.id,
  positionStations.reduce((best,x,index)=>Math.abs(x-beam.start[0])<Math.abs(positionStations[best]-beam.start[0])?index:best,0)]));
const sensorGroups=(()=>{
  const groups=[];
  const windows=orderedPassageSensors.filter(beam=>beam.row==="window");
  const add=(a,b,role)=>{
    if(!a||!b)return;
    groups.push({id:role+":"+a.id+"+"+b.id,signals:[a.id,b.id],role,
      low:Math.min(sensorStatus.get(a.id),sensorStatus.get(b.id)),
      high:Math.max(sensorStatus.get(a.id),sensorStatus.get(b.id))});
  };
  for(let i=1;i<windows.length;i++)add(windows[i-1],windows[i],"adjacent-window");
  const pitch=Math.max(...windows.slice(1).map((beam,i)=>beam.start[0]-windows[i].start[0]));
  const outsideWindow=orderedPassageSensors.filter(beam=>beam.row!=="window");
  for(const beam of outsideWindow){
    const nearest=windows.reduce((best,item)=>!best || Math.abs(item.start[0]-beam.start[0])<Math.abs(best.start[0]-beam.start[0])?item:best,null);
    add(beam,nearest,"cross-level");
    const next=outsideWindow.find(item=>item.start[0]>beam.start[0] && Math.abs(item.start[1]-beam.start[1])<1e-5);
    if(next && next.start[0]-beam.start[0]<=pitch*2)add(beam,next,
      lowerTrackingBeams.has(beam.id)?"adjacent-lower":"adjacent-upper-flap");
  }
  return groups;
})();
function detectedPositionGroups(blocked){
  return sensorGroups.filter(group=>group.signals.every(id=>blocked.has(id)));
}
const maximumTrackedBodySpan=.55;
function coherentPositionRanges(ranges,previous,side){
  const ordered=[...ranges].sort((a,b)=>a.low-b.low || a.high-b.high);
  const clusters=[];
  for(const range of ordered){
    const cluster=clusters.at(-1);
    if(!cluster || range.low>cluster.high+1)clusters.push({low:range.low,high:range.high,ranges:[range]});
    else{cluster.high=Math.max(cluster.high,range.high);cluster.ranges.push(range);}
  }
  const compact=[];
  for(const cluster of clusters){
    if(positionStations[cluster.high]-positionStations[cluster.low]<=maximumTrackedBodySpan){
      compact.push(cluster);
      continue;
    }
    for(const first of cluster.ranges){
      const limit=positionStations[first.low]+maximumTrackedBodySpan;
      const members=cluster.ranges.filter(range=>range.low>=first.low && positionStations[range.high]<=limit);
      if(members.length)compact.push({low:first.low,high:Math.max(...members.map(range=>range.high)),ranges:members});
    }
  }
  if(compact.length<2)return compact[0]?.ranges??[];
  const expected=previous?(previous.low+previous.high)/2:side==="tx"?positionStations.length-1:0;
  const score=cluster=>{
    const continuity=previous?cluster.ranges.reduce((sum,range)=>
      sum+Number(range.signals.some(id=>previous.signals.includes(id))),0):0;
    const gap=Math.max(cluster.low-expected,expected-cluster.high,0);
    return continuity*4-gap*.75+cluster.ranges.length*.25;
  };
  return compact.reduce((best,cluster)=>score(cluster)>score(best)?cluster:best).ranges;
}
function updatePositionStates(state,blocked){
  const previous=state.position;
  const active=detectedPositionGroups(blocked);
  const raw=[...blocked].map(id=>sensorStatus.get(id)).filter(index=>index!==undefined);
  if(!raw.length)return;
  // A confirmed person may remain visible only to the lower sensors (e.g. a child).
  // Isolated upper-window signals alone cannot establish a new position.
  let ranges=active.map(group=>({low:group.low,high:group.high,signals:group.signals,id:group.id}));
  if(state.lowerSeen){
    for(const id of blocked){
      if(lowerTrackingBeams.has(id))ranges.push({low:sensorStatus.get(id),high:sensorStatus.get(id),signals:[id],id:"lower:"+id});
    }
  }
  if(!ranges.length)return;
  let accepted=ranges,corrected=false;
  if(previous){
    accepted=ranges.filter(range=>range.low<=previous.high+1 && range.high>=previous.low-1);
    // Grow only through connected, supported states. A distant hand or bag
    // must not extend the person's front while the body remains detected.
    if(accepted.length){
      let low=Math.min(...accepted.map(range=>range.low)),high=Math.max(...accepted.map(range=>range.high));
      const linked=new Set(accepted);
      let grew=true;
      while(grew){
        grew=false;
        for(const range of ranges){
          if(linked.has(range) || range.low>high+1 || range.high<low-1)continue;
          linked.add(range);low=Math.min(low,range.low);high=Math.max(high,range.high);grew=true;
        }
      }
      accepted=[...linked];
    }else{
      const stillDetected=previous.signals.some(id=>blocked.has(id));
      if(stillDetected)return;
      // Patent-style correction after the tracked support disappears. This
      // handles coalesced samples without treating an isolated jump as motion.
      const nearest=ranges.reduce((best,range)=>!best || Math.max(previous.low-range.high,range.low-previous.high,0)<
        Math.max(previous.low-best.high,best.low-previous.high,0)?range:best,null);
      accepted=[nearest];corrected=true;
    }
  }
  accepted=coherentPositionRanges(accepted,previous,state.side);
  if(!accepted.length)return;
  const low=Math.min(...accepted.map(range=>range.low)),high=Math.max(...accepted.map(range=>range.high));
  const signals=[...new Set(accepted.flatMap(range=>range.signals))];
  const locations=signals.map(id=>passageStations.get(id));
  const lowX=Math.min(...locations),highX=Math.max(...locations);
  if(previous){
    const lowShift=low-previous.low,highShift=high-previous.high;
    if(lowShift<0 && highShift<=0)state.travelSide="rx";
    else if(highShift>0 && lowShift>=0)state.travelSide="tx";
  }
  const towardInside=state.travelSide==="rx";
  state.position={low,high,front:towardInside?low:high,rear:towardInside?high:low,
    frontX:towardInside?lowX:highX,rearX:towardInside?highX:lowX,
    previous:previous?{low:previous.low,high:previous.high,front:previous.front,rear:previous.rear}:null,
    groups:accepted.map(range=>range.id),signals,corrected,
    transitions:previous?[low-previous.low,high-previous.high]:[0,0]};
  state.innerSeen ||= pastEntranceZone(state.side,positionStations[state.side==="tx"?low:high]);
  state.shadedSpan=[positionStations[low],positionStations[high]];
}
function positionSupports(state,id){
  const status=sensorStatus.get(id),position=state.position;
  return !!position && status>=position.low && status<=position.high;
}
function positionObserved(state,blocked){
  return !!state.position && state.position.signals.some(id=>blocked.has(id));
}

function activeSensorTravelers(state){
  return state.traffic?.tracks.filter(traveler=>!traveler.done)??(state.traveler?[state.traveler]:[]);
}

function recognizedSensorPosition(state){
  return state.lowerSeen?state.position:null;
}

function lastTerminalBeam(state,side){
  return terminalBeams[side].find(id=>state.previous.has(id)) ??
    (state.exitFringe===side?state.previous.values().next().value:null);
}

function sampleTraveler(state,blocked,heightSensors,rule,reentry=null){
  const events=[];
  let traveler=state.traveler;
  const previous=state.previous;
  const sideAtBoundary=Object.keys(boundaryBeams).find(side=>blocked.has(boundaryBeams[side]));
  if(!state.side && (sideAtBoundary || reentry)){
    state.side=sideAtBoundary??reentry;
    state.exitFringe=null;
    state.paid=false;
    state.heightSeen={tx:false,rx:false};
    state.heightLogic={or:false,and:false};
    state.heightChecked=false;
    state.decided=false;
    state.lowerSeen=false;
    state.decisionSeen=false;
    state.decisionEndSeen=false;
    state.innerSeen=false;
    state.reverseArmed=false;
    state.paidCandidate=false;
    state.fareCheckSeen=false;
    state.returnCheckSeen=false;
    state.judgedSide=null;
    state.returnPaid=false;
    state.shadedSpan=null;
    state.position=null;
    state.travelSide=state.side==="tx"?"rx":"tx";
    traveler=state.traveler=newSensorTraveler(state);
    events.push({type:"enter",side:state.side,beam:sideAtBoundary?boundaryBeams[state.side]:lowerPassageBeams[state.side]});
  }
  if(state.side){
    state.lowerSeen ||= [...blocked].some(id=>lowerTrackingBeams.has(id));
    const reverseHeightPair=reverseHeightPairs[state.side];
    const bothAtFarPair=heightSensors.tx.includes(reverseHeightPair) &&
      heightSensors.rx.includes(reverseHeightPair+"-RX");
    state.reverseArmed ||= bothAtFarPair;
    updatePositionStates(state,blocked);
    const returning=state.innerSeen && state.travelSide===state.side;
    const opposite=state.side==="tx"?"rx":"tx";
    const reverseDirection=state.reverseArmed && returning;
    const ends=Object.keys(terminalBeams).filter(side=>lastTerminalBeam(state,side));
    // When both ends clear in one sample, use this body's last measured
    // direction. Enumeration order must not turn a passage into a retreat.
    const exitSide=ends.length===1?ends[0]:ends.find(side=>side===state.travelSide);
    const leaving=!blocked.size && exitSide;
    // A trailing wheel or foot can still shade an inner flap beam after
    // the outer pair has cleared. Carry the measured end forward only
    // while that same shadow stays connected inside this end zone.
    const leaveBeam=leaving && lastTerminalBeam(state,exitSide);
    state.exitFringe=exitSide && state.innerSeen && blocked.size &&
      [...blocked].every(id=>!pastEntranceZone(exitSide,passageStations.get(id))) &&
      [...blocked].some(id=>previous.has(id))?exitSide:null;
    const txDetected=heightSensors.tx.length>0,rxDetected=heightSensors.rx.length>0;
    if(!state.decided || !state.paid){
      state.heightSeen.tx ||= txDetected;
      state.heightSeen.rx ||= rxDetected;
      // Compute AND/OR before accumulating history. Left and right seen
      // at different times must never become a simultaneous AND.
      state.heightLogic.or ||= txDetected || rxDetected;
      state.heightLogic.and ||= heightSensors.tx.some(pair=>heightSensors.rx.includes(pair+"-RX"));
    }
    const heightQualifies=pair=>meetsHeightRule(rule,
      heightSensors.tx.includes(pair),heightSensors.rx.includes(pair+"-RX"));
    const fareCheckBeam=fareCheckBeams[state.side];
    const returnCheckBeam=fareCheckBeams[opposite];
    // Height can qualify at an earlier station. The through beam at the
    // fare-check position determines when the gate acts on that result.
    state.paidCandidate=!returning &&
      (state.paidCandidate || (positionObserved(state,blocked) && forwardHeightPairs[state.side].some(heightQualifies)));
    state.fareCheckSeen=!returning && (state.fareCheckSeen || blocked.has(fareCheckBeam) && positionSupports(state,fareCheckBeam));
    state.returnCheckSeen=reverseDirection && (state.returnCheckSeen || blocked.has(returnCheckBeam) && positionSupports(state,returnCheckBeam));
    state.returnPaid=returning && (state.returnPaid ||
      (reverseDirection ? state.returnCheckSeen : positionObserved(state,blocked) && heightQualifies(decisionHeightPair)));
    const beam=decisionBeams[state.side];
    state.decisionSeen ||= blocked.has(beam) && positionSupports(state,beam);
    const endBeam=decisionEndBeams?.[state.side];
    if(endBeam && state.decisionSeen)state.decisionEndSeen ||= blocked.has(endBeam) && positionSupports(state,endBeam);
    const measured=state.decisionSeen && (endBeam ? state.decisionEndSeen && !blocked.has(endBeam) :
      !blocked.has(beam));
    const {tx,rx}=state.heightSeen;
    if(!state.decided && recognizedSensorPosition(state) && state.decisionSeen && positionObserved(state,blocked)){
      if(!state.heightChecked && state.heightLogic.or && !state.heightLogic.and){
        state.heightChecked=true;
        events.push({type:"height-check",side:state.side,beam,
          singleHeightSide:tx&&rx?"alternating":tx?"tx":"rx",heightLogic:{...state.heightLogic}});
      }
    }
    const forwardPaid=state.paidCandidate && state.fareCheckSeen;
    const canDecide=recognizedSensorPosition(state) && (!state.decided || !state.paid ||
      (reverseDirection && state.judgedSide!==opposite));
    const forwardDecision=canDecide && !returning &&
      (forwardPaid || (!state.decided && !state.paidCandidate && measured));
    const returnDecision=canDecide && state.returnPaid && (!reverseDirection || state.returnCheckSeen);
    const decisionSide=returnDecision && reverseDirection?opposite:state.side;
    if(!leaving && (forwardDecision || returnDecision)){
      state.decided=true;
      state.judgedSide=decisionSide;
      state.paid=forwardPaid || returnDecision;
      const source=returnDecision?(reverseDirection?returnCheckBeam:decisionHeightPair):forwardPaid?fareCheckBeam:beam;
      events.push({type:"decision",side:decisionSide,entrySide:state.side,paid:state.paid,beam:source,
        heightSeen:{tx,rx},heightLogic:{...state.heightLogic},returning:returnDecision,
        reverseHeightPair:returnDecision && state.reverseArmed ? reverseHeightPair : undefined});
    }
    // At the end of the passage either the boundary beam or its neighboring
    // window beam can be the last one to clear. Ignore gaps elsewhere.
    if(leaving){
      events.push({type:"leave",side:state.side,exitSide,paid:state.paid,credit:traveler?.credit??state.credit??null,
        lowerSeen:state.lowerSeen,judgedSide:state.judgedSide,
        completed:state.decided && exitSide!==state.side,beam:leaveBeam});
      state.side=null;
      state.paid=false;
      state.decided=false;
      state.lowerSeen=false;
      state.decisionSeen=false;
      state.decisionEndSeen=false;
      state.returnPaid=false;
      state.credit=null;
      state.traveler=null;
    }
  }
  state.previous=blocked;
  return events.map(event=>({...event,traveler}));
}

const trackingWindows=model.extras.beams.filter(beam=>beam.row==="window" && beam.receiver)
  .sort((a,b)=>a.start[0]-b.start[0]).map(beam=>beam.id);
const allowedTrackingGap=model.extras.tailgate_allowed_gap??0;

// Attach the outer wide-lane beam after the adjoining flap beams, regardless
// of the sampling order or travel direction.
const auxiliaryTrackingBeams=orderedPassageSensors.filter(beam=>beam.row!=="window")
  .sort((a,b)=>Math.abs(a.start[0])-Math.abs(b.start[0])).map(beam=>beam.id);
function shadedTravelerGroups(blocked){
  const groups=[];
  let current=null,last=-Infinity;
  for(const [index,id] of trackingWindows.entries()){
    if(!blocked.has(id))continue;
    if(!current || index-last>allowedTrackingGap+1){
      current={ids:new Set(),low:passageStations.get(id),high:passageStations.get(id),windows:0};
      groups.push(current);
    }
    current.ids.add(id);
    current.high=passageStations.get(id);
    current.windows++;
    last=index;
  }
  for(const id of auxiliaryTrackingBeams){
    if(!blocked.has(id))continue;
    const x=passageStations.get(id);
    if(x===undefined)continue;
    const distance=item=>Math.max(item.low-x,x-item.high,0);
    let group=groups.reduce((best,item)=>distance(item)<=.09 && (!best || distance(item)<distance(best))?item:best,null);
    if(!group){
      group={ids:new Set(),low:x,high:x,windows:0};
      groups.push(group);
    }
    group.ids.add(id);
    group.low=Math.min(group.low,x);
    group.high=Math.max(group.high,x);
  }
  return groups.sort((a,b)=>a.low-b.low);
}

// Keep an arriving signal at the outer flap separate from an exiting track.
// The usual lower-sensor and progression checks still govern fare decisions.
const groupSupportsTraveler=(group,side)=>group.windows>=2 || standardTerminalBeams[side].some(id=>group.ids.has(id));
function groupAheadOf(group,side,span){
  return side==="tx"?group.high<span.low:group.low>span.high;
}
function oppositeGroupEntry(group,side,previous,positions){
  const opposite=side==="tx"?"rx":"tx";
  const boundary=boundaryBeams[opposite];
  if(!group.ids.has(boundary) || previous.has(boundary))return null;
  const x=passageStations.get(boundary);
  // Attribute a new opposite-end beam to the existing track when its last
  // position was already approaching that exit. Only an independent arrival
  // outside those spans establishes a track arriving from the other side.
  return positions.some(({low,high})=>x>=low-.20 && x<=high+.20)?null:opposite;
}
function sharedTrackingSignals(session,group){
  const before=session.previous.size?session.previous:session.position?.signals??[];
  let overlap=0;
  for(const id of before)if(group.ids.has(id))overlap++;
  return overlap;
}

// Once two shadows join, the old midpoint is no longer stationary.
// Fit the measured spans to the moving shadow. At the exit only the
// trailing edge is observable, so preserve the following bodies' widths
// and let the leading span shrink to zero as it leaves the lane.
function assignJoinedShadow(group,matches,assignments){
  const side=matches[0].session.side;
  if(!side || !matches.every(t=>t.session.side===side))return false;
  const direction=side==="tx"?-1:1;
  const order=direction===1?matches:[...matches].reverse();
  const pitch=(positionStations.at(-1)-positionStations[0])/(positionStations.length-1);
  const rear=direction===1?group.low:group.high;
  const exit=oppositeSide(side);
  const clipped=lastTerminalBeam(order.at(-1).session,exit) &&
    terminalBeams[exit].some(id=>group.ids.has(id));
  let total=0;
  const cuts=order.map(track=>{
    track.contactWidth??=Math.max(2*pitch,track.high-track.low+pitch);
    return total+=track.contactWidth;
  });
  const scale=clipped?1:(group.high-group.low+pitch)/total;
  for(const id of group.ids){
    const offset=direction*(passageStations.get(id)-rear)+pitch/2;
    const index=cuts.findIndex(cut=>offset<cut*scale);
    assignments.get(order[index<0?order.length-1:index]).add(id);
  }
  return true;
}

function samplePassage(state,blocked,heightSensors,rule,now=performance.now()){
  const previous=state.previous;
  const groups=shadedTravelerGroups(blocked);
  let traffic=state.traffic;
  if(!traffic && state.side && state.decided && groups.length===1){
    const entrance=state.side,exit=entrance==="tx"?"rx":"tx";
    const clearedExit=lastTerminalBeam(state,exit) && !terminalBeams[exit].some(id=>blocked.has(id));
    const entranceGroup=groups[0].ids.has(boundaryBeams[entrance]) &&
      (entrance==="tx"?groups[0].low>entranceZoneEnd.tx:groups[0].high<entranceZoneEnd.rx);
    if(clearedExit && entranceGroup){
      // The departing person's beams cleared in the same sample in which
      // a separate body shaded the faraway entrance.
      return [...sampleTraveler(state,new Set(),heightSensors,rule),...sampleTraveler(state,blocked,heightSensors,rule)];
    }
  }
  if(!traffic && state.side && state.lowerSeen && groups.length>1){
    const ordered=state.side==="tx"?groups:[...groups].reverse();
    const primary={...state};
    const primaryGroup=ordered.reduce((best,group)=>{
      const support=item=>sharedTrackingSignals(state,item);
      const distance=item=>{
        const slots=[...item.ids].map(id=>sensorStatus.get(id));
        return state.position?Math.max(state.position.low-Math.max(...slots),Math.min(...slots)-state.position.high,0):0;
      };
      return !best || support(group)>support(best) || (support(group)===support(best) && distance(group)<distance(best))?group:best;
    },null);
    const entrySides=new Map(ordered.map(group=>{
      const entry=oppositeGroupEntry(group,state.side,previous,[primaryGroup]);
      const gap=state.side==="tx"?primaryGroup.low-group.high:group.low-primaryGroup.high;
      // A leading low object (a stroller, for example) reaches the exit
      // before the paid body. Require upper-window evidence to split a
      // nearby signal into an independent traveler coming the other way.
      const continuesExit=state.decided && state.traveler?.credit && group.windows<2 && gap>=0 && gap<.39;
      return [group,continuesExit?null:entry];
    }));
    const primaryFront=state.side==="tx"?primaryGroup.low:primaryGroup.high;
    const primaryPastEntrance=pastEntranceZone(state.side,primaryFront);
    // The same person's legs can keep a door beam shaded while the body
    // moves to a separate window beam. Require more evidence in that zone.
    const candidates=ordered.filter(group=>group===primaryGroup || entrySides.get(group) ||
      (groupSupportsTraveler(group,state.side) && (primaryPastEntrance || group.ids.size>1) &&
        (!groupAheadOf(group,state.side,primaryGroup) || [...group.ids].some(id=>lowerTrackingBeams.has(id)))));
    if(candidates.length>1){
      const tracks=[primary.traveler];
      traffic={tracks:candidates.map(group=>{
        const isPrimary=group===primaryGroup;
        const session=isPrimary?primary:newPassage();
        if(!isPrimary){
          session.side=entrySides.get(group)??state.side;
          session.travelSide=session.side==="tx"?"rx":"tx";
        }
        const traveler=isPrimary?session.traveler:newSensorTraveler(session,tracks);
        if(!isPrimary)tracks.push(traveler);
        session.traveler=traveler;
        updatePositionStates(session,group.ids);
        return Object.assign(traveler,{primary:isPrimary,session,low:group.low,high:group.high});
      })};
    }
    if(traffic)state.traffic=traffic;
  }
  if(!traffic){
    // A leading foot may leave the outer beam before the other leg reaches
    // the next beam. Keep only a short direction hint, never a phantom track.
    const hint=state.entryHint;
    const resumed=hint && now>=hint.at && now-hint.at<=160 && blocked.has(lowerPassageBeams[hint.side]) &&
      terminalBeams[hint.side].some(id=>blocked.has(id))?hint.side:null;
    if(hint && (resumed || now-hint.at>160 || now<hint.at || Object.values(boundaryBeams).some(id=>blocked.has(id))))
      state.entryHint=null;
    const entrance=state.side;
    const interrupted=entrance && !state.innerSeen && !state.decided && !blocked.size &&
      previous.has(boundaryBeams[entrance]);
    const events=sampleTraveler(state,blocked,heightSensors,rule,resumed);
    if(interrupted && !state.side)state.entryHint={side:entrance,at:now};
    return events;
  }
  const events=[];
  const tracks=traffic.tracks.filter(track=>!track.done).sort((a,b)=>a.low-b.low);
  // Use the overlap between consecutive sets of dark beams (JP5305562B2).
  // When both tracks share a group, retain the prior longitudinal order.
  const assignments=new Map(tracks.map(track=>[track,new Set()]));
  const boundaries=tracks.slice(1).map((track,index)=>{
    const left=tracks[index];
    return ((left.session.position?.high??sensorStatus.get([...left.session.previous].at(-1))??0)+
      (track.session.position?.low??positionStations.length-1))/2;
  });
  const overlaps=groups.map(group=>tracks.filter(track=>sharedTrackingSignals(track.session,group)>0));
  // If an exit clears on the very frame the follower reaches the inner
  // flap, the follower is the sole match. Do not give their new signals
  // to the departing track just because there is one fewer group.
  const distinct=groups.length>=tracks.length || groups.length>=tracks.filter(track=>{
    const exit=oppositeSide(track.session.side);
    return !lastTerminalBeam(track.session,exit) || terminalBeams[exit].some(id=>blocked.has(id));
  }).length;
  // A fast follower can cover the leader's previous position in a single
  // frame. Preserve the order of separate, still-supported shadows.
  const orderedPairs=groups.length===tracks.length && tracks.length>1 &&
    tracks.every((track,i)=>track.session.side===tracks[0].session.side && overlaps[i].includes(track));
  for(const [groupIndex,group] of groups.entries()){
    const matches=overlaps[groupIndex];
    if(orderedPairs){
      const track=tracks[groupIndex];
      delete track.contactWidth;
      assignments.set(track,group.ids);
      continue;
    }
    if(matches.length>1 && matches.every(track=>overlaps.every(other=>other===matches || !other.includes(track))) &&
       assignJoinedShadow(group,matches,assignments))continue;
    for(const track of matches)delete track.contactWidth;
    const match=distinct && matches.length===1 &&
      overlaps.filter(candidates=>candidates.includes(matches[0])).length===1?matches[0]:null;
    for(const id of group.ids){
      const index=boundaries.findIndex(boundary=>sensorStatus.get(id)<=boundary);
      const track=match??tracks[index<0?tracks.length-1:index];
      if(track)assignments.get(track).add(id);
    }
  }
  for(const track of tracks){
    track.contacts=tracks.filter(other=>other!==track && groups.some(group=>
      group.low<=track.high && group.high>=track.low && group.low<=other.high && group.high>=other.low))
      .map(other=>other.handle);
  }

  for(const group of groups){
    const entrySide=groups.length>tracks.length?oppositeGroupEntry(group,state.side,previous,tracks):null;
    const atEntrance=entrySide || terminalBeams[state.side].some(id=>group.ids.has(id));
    const leadingWindows=!atEntrance && tracks.length && tracks.every(track=>groupAheadOf(group,state.side,track)) &&
      ![...group.ids].some(id=>lowerTrackingBeams.has(id));
    const padding=atEntrance ? .09 : 0;
    const overlap=tracks.some(track=>group.high+padding>=track.low && group.low-padding<=track.high);
    if(overlap || leadingWindows || (!entrySide && !groupSupportsTraveler(group,state.side)) || (!atEntrance && groups.length<=tracks.length))continue;
    const side=entrySide??state.side;
    const session=newPassage();
    Object.assign(session,{side,travelSide:side==="tx"?"rx":"tx"});
    const track=Object.assign(newSensorTraveler(session,traffic.tracks),{primary:false,low:group.low,high:group.high});
    session.traveler=track;
    traffic.tracks.push(track);
    assignments.set(track,group.ids);
    for(const assigned of assignments.values())if(assigned!==group.ids)for(const id of group.ids)assigned.delete(id);
  }
  for(const track of traffic.tracks){
    if(track.done)continue;
    const shaded=assignments.get(track)??new Set();
    if(shaded.size){
      const positions=[...shaded].map(id=>passageStations.get(id));
      track.low=Math.min(...positions);
      track.high=Math.max(...positions);
    }
    if(!track.primary && [...shaded].some(id=>lowerTrackingBeams.has(id)))track.session.lowerSeen=true;
    const localHeight=Object.fromEntries(Object.entries(heightSensors).map(([side,sensors])=>[side,sensors.filter(id=>{
      const x=heightBeamStations.get(id);
      return x>=track.low-.055 && x<=track.high+.055;
    })]));
    if(!track.primary && !track.entered && track.session.lowerSeen){
      track.entered=true;
      events.push({type:"enter",side:track.session.side,beam:null,track,traveler:track,following:true});
    }
    const observed=sampleTraveler(track.session,shaded,localHeight,rule);
    // A shared exit beam can clear between frames after two nearby
    // tracked bodies have merged into one shaded span.
    const atExit=side=>side==="rx"?track.low<=passageStations.get(trackingWindows[0]):
      track.high>=passageStations.get(trackingWindows.at(-1));
    const clearedExit=[track.session.travelSide,track.session.travelSide==="rx"?"tx":"rx"]
      .find(side=>side && atExit(side) && terminalBeams[side].some(id=>previous.has(id) && !blocked.has(id)));
    if(!shaded.size && track.session.side && clearedExit &&
      !observed.some(event=>event.type==="leave")){
      observed.push({type:"leave",side:track.session.side,exitSide:clearedExit,
        paid:track.session.paid,credit:track.session.credit??null,
        lowerSeen:track.session.lowerSeen,judgedSide:track.session.judgedSide,
        completed:track.session.decided && clearedExit!==track.session.side,
        beam:terminalBeams[clearedExit].find(id=>previous.has(id))});
      track.session.side=null;
    }
    for(const event of observed){
      events.push({...event,track,traveler:track});
      if(event.type==="leave")track.done=true;
    }
  }
  const live=traffic.tracks.filter(track=>!track.done);
  const activeHandles=new Set(live.map(track=>track.handle));
  for(const track of live)if(track.contacts)track.contacts=track.contacts.filter(handle=>activeHandles.has(handle));
  const principal=live.find(track=>track.primary)??live[0];
  if(principal){
    traffic.tracks=live;
    Object.assign(state,principal.session,{traffic,previous:blocked});
  }
  else{
    Object.assign(state,newPassage(),{previous:blocked});
    delete state.traffic;
  }
  return events;
}
