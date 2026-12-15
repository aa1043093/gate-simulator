// Dimensions relative to the desk, in metres. The two entrances share a
// centreline with the staffed gate, including when docked on the other end.
const glassBooth={back:-1.60,desk:.24,wall:.08,track:.032,rail:.026,
  minLength:3.40,maxLength:4.20,defaultLength:3.60,legacyLength:4.20,
  minWidth:1.20,maxWidth:1.80,defaultWidth:1.30,legacyWidth:1.76};
function glassAisleWidth(width){
  const {minWidth,maxWidth,defaultWidth}=glassBooth;
  return Number.isFinite(width)?Math.round(clamp(width,minWidth,maxWidth)*100)/100:defaultWidth;
}
function glassRoomLength(length){
  const {minLength,maxLength,defaultLength}=glassBooth;
  return Number.isFinite(length)?Math.round(clamp(length,minLength,maxLength)*10)/10:defaultLength;
}
function glassBoothSize(counter){
  // Measure from the counter lip to the inside of the glass. The frame
  // needs a jamb on either side even at the narrowest setting.
  const gap=glassAisleWidth(counter.glassWidth),{desk,wall}=glassBooth;
  const length=glassRoomLength(counter.glassLength),ratio=length/glassBooth.legacyLength;
  return {...glassBooth,half:length/2,ratio,deskHalf:stationDeskHalfWidth("glass",length),
    gap,aisle:desk+gap/2,front:desk+gap+wall,
    opening:Math.min(1.16,Math.round((gap-.16)*100)/100)};
}
const glassDeskYaw=angle=>Math.sin(angle*Math.PI/180)<-1e-6?270:90;
function glassBoothWalls(counter){
  const {back,front,half,aisle,opening,track,rail,wall,ratio,deskHalf}=glassBoothSize(counter);
  const walls=[[-.24,.26,-deskHalf,deskHalf],[back,back+.085,-half,half],[front-wall,front,-half,half],
    [back+.085,back+.29,-1.84*ratio,1.84*ratio]];
  for(const sign of [-1,1]){
    const z=sign*(half-.05);
    walls.push([back,aisle-opening/2,z-.05,z+.05],[aisle+opening/2,front,z-.05,z+.05]);
    // Even fully open, the glass leaf rests outside the wall. Plan around
    // its frame and the exposed end so a turn cannot catch on the jamb.
    const pocket=sign*(half+track);
    walls.push([aisle-1.5*opening-rail,aisle-.5*opening+rail,pocket-rail,pocket+rail]);
  }
  return walls;
}
function stationRoomDoors(){
  let doors=stationNavigationCache.get("room-doors");
  if(doors)return doors;
  doors=[];
  function append(item,slide,u,v,yaw,width){
    const angle=stationFixtureAngle(item)+yaw,c=Math.cos(angle),s=Math.sin(angle);
    const [x,,z]=stationFixturePoint(item,[u*stationMeters,0,v*stationMeters]);
    const door={item,slide,x,z,angle,c,s,width:width*stationMeters,t:0,hold:0};
    door.pose=stationRoomDoorPose(door);
    doors.push(door);
  }
  for(const [,item] of stationCounters(stationFixtures)){
    if(item.style==="glass"){
      const {aisle,half,track,opening}=glassBoothSize(item);
      for(const side of [-1,1])append(item,true,aisle,side*(half+track),Math.PI/2,opening);
    }else if(item.style==="office" && item.doors){
      for(const side of stationOfficeEntries(item)){
        if(side==="rear")append(item,false,-1.965,0,0,1.04);
        else{
          const sign=side==="left"?1:-1;
          append(item,false,-1.32,sign*1.50,sign*Math.PI/2,1.04);
        }
      }
    }
  }
  stationNavigationCache.set("room-doors",doors);
  return doors;
}
function stationRoomDoorPose(door){
  const {c,s,x,z,slide,width,t,angle}=door;
  const origin=width*(.5+(slide?t:0));
  // Local -X always points outside a staff room. Rotate around the jamb.
  const turn=angle-(slide?0:t*Math.PI/2);
  return [Math.cos(turn),Math.sin(turn),x-origin*s,z-origin*c];
}
function advanceStationRoomDoors(now,dt){
  for(const door of stationRoomDoors()){
    const {x,z,c,s,slide}=door;
    const visitors=stationPeopleInBounds(stationPeopleGrid?null:{},x,z,x,z,2.25*stationMeters);
    if(!stationPeopleGrid && passenger && !stationPlayer)visitors.push({...stationPassengerScenePoint(passenger),person:passenger});
    const near=visitors.some(entry=>{
      const person=entry.person??entry;
      if(!slide && !(person.stationRole || person.manual || person===passenger || person===stationPlayer))return false;
      const dx=(entry.x-x)/stationMeters,dz=(entry.z-z)/stationMeters;
      const along=c*dx-s*dz,across=s*dx+c*dz;
      return Math.abs(across)<(slide?.87:.74) && (slide?Math.abs(along)<1.26:along> -1.72 && along<.91);
    });
    if(near)door.hold=now+(slide?720:560);
    const opening=near || now<door.hold;
    const next=clamp(door.t+dt*(opening?(slide?2.2:1.85):-1.28),0,1);
    if(next!==door.t){
      door.t=next;
      door.pose=stationRoomDoorPose(door);
    }
    if(door.t!==Number(opening) || !near && opening)schedule();
  }
}
function stationRoomDoorBlocks(x,z,tx,tz,p){
  for(const door of stationRoomDoors()){
    const reach=door.width*1.5+.45*stationMeters;
    if(Math.max(x,tx)<door.x-reach || Math.min(x,tx)>door.x+reach ||
       Math.max(z,tz)<door.z-reach || Math.min(z,tz)>door.z+reach)continue;
    if(!stationPanelClear(x,z,tx,tz,door.pose,door.width,(p?stationWalkingRadius(p):.185*stationMeters)+(door.slide?glassBooth.rail:.024)*stationMeters))return true;
  }
  return false;
}
