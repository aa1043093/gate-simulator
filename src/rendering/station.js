function stationFixturePose(item){
  const angle=stationFixtureAngle(item);
  return [Math.cos(angle),Math.sin(angle),item.x,item.z];
}
function stationFixturePoint(item,[x,y,z]){
  const [c,s,tx,tz]=stationFixturePose(item);
  return [tx+c*x+s*z,y,tz-s*x+c*z];
}
function stationPortalFootprints(fixtures=stationFixtures){
  return Object.entries(fixtures).flatMap(([id,item])=>{
    const kind=stationFixtureKind(id);
    if(!isStationPortal(kind))return [];
    const [depth,width]=stationPortalSize(kind,item.level);
    const landing=stationPortalLanding(kind,item.level);
    return [-depth-landing,.85].flatMap(x=>[-width,width].map(z=>{
      const [px,,pz]=stationFixturePoint(item,[x*stationMeters,0,z*stationMeters]);
      return {x:px,z:pz};
    }));
  });
}

function stationDescendingGuards(id,item){
  const kind=stationFixtureKind(id);
  if(!["stairs","escalator"].includes(kind) || item.level!=="below")return null;
  const cacheKey="descending-guards:"+id;
  if(stationNavigationCache.has(cacheKey))return stationNavigationCache.get(cacheKey);
  const [depth,width]=stationPortalSize(kind,item.level),pose=stationFixturePose(item);
  const [c,s]=pose,front=0,back=-depth-stationPortalLanding(kind,item.level);
  const guards=[-1,1].map(hand=>{
    let exposed=[[back,front]];
    const [x,,z]=stationFixturePoint(item,[0,0,hand*width*stationMeters]);
    for(const [otherId,other] of Object.entries(stationFixtures)){
      const otherKind=stationFixtureKind(otherId);
      if(otherId===id || other.level!=="below" || !["stairs","escalator"].includes(otherKind))continue;
      const [oc,os]=stationFixturePose(other),alignment=c*oc+s*os;
      if(Math.abs(alignment)<.99999)continue;
      const [otherDepth,otherWidth]=stationPortalSize(otherKind,other.level);
      const [a,,b]=stationFixturePoint(other,[0,0,-hand*Math.sign(alignment)*otherWidth*stationMeters]);
      if(Math.abs(s*(a-x)+c*(b-z))>.006*stationMeters)continue;
      const near=(c*(a-x)-s*(b-z))/stationMeters;
      const far=near-Math.sign(alignment)*(otherDepth+stationPortalLanding(otherKind,other.level));
      const low=Math.min(near,far),high=Math.max(near,far);
      exposed=exposed.flatMap(([start,end])=>{
        if(high<=start || low>=end)return [[start,end]];
        return [[start,Math.max(start,low)],[Math.min(end,high),end]].filter(([a,b])=>b-a>.035);
      });
    }
    return exposed.map(range=>range.map(value=>Number(value.toFixed(3))));
  });
  stationNavigationCache.set(cacheKey,guards);
  return guards;
}

// Reserve the wall cap and clearance even on a shared edge. The moving
// treads, skirt, handrail and adjacent stair posts then have distinct spans.
const stationRailInset=stationPortalGuardThickness+.078;
const stationSkirtHalfWidth=.060;
const stationTreadInset=stationRailInset+stationSkirtHalfWidth;

function stationEscalatorReturn(materials,box,end,base,height,a,b){
  const direction=end===0?1:-1;
  const radius=.205,x=end+direction*.088,y=base+height-radius;
  const stub=(extension,low,high,inset,material)=>{
    const tip=end+direction*extension;
    box([Math.min(end,tip),low,a+inset],[Math.max(end,tip),high,b-inset],material);
  };
  stub(.166,base,base+.465,0,"steel");
  stub(.133,base+.465,y-radius+.029,.008,"recess");
  stub(.088,y-radius+.029,y+radius-.024,.026,"cladding");
  stub(.088,y+radius-.024,y+radius+.024,.018,"edge");
  // A closed steel newel with a continuous flat rubber band around the nose.
  const point=(angle,r,z)=>[(x+direction*r*Math.sin(angle))*stationMeters,
    (y+r*Math.cos(angle))*stationMeters,z*stationMeters];
  for(let i=0;i<12;i++){
    const t=i*Math.PI/12,u=(i+1)*Math.PI/12;
    for(const side of [-1,1]){
      const z=side===1?b-.026:a+.026,w=side===1?b-.018:a+.018;
      const [p,q]=side===direction?[u,t]:[t,u];
      for(const v of [point(0,0,z),point(p,radius-.024,z),point(q,radius-.024,z)])
        materials.cladding.push(...v,0,0,side);
      appendQuad(materials.edge,[point(p,radius-.024,w),point(p,radius+.024,w),
        point(q,radius+.024,w),point(q,radius-.024,w)],[0,0,side]);
    }
    for(const sign of [-1,1]){
      const r=radius+sign*.024,[p,q]=sign===direction?[t,u]:[u,t];
      appendQuad(materials.edge,[point(p,r,b-.018),point(q,r,b-.018),
        point(q,r,a+.018),point(p,r,a+.018)],
        [sign*direction*Math.sin((p+q)/2),sign*Math.cos((p+q)/2),0]);
    }
  }
}

function stationPortalMesh(kind,level="above",guards=null){
  const key="portal:"+kind+":"+level+":"+JSON.stringify(guards);
  if(stationFacilityMeshes.has(key))return stationFacilityMeshes.get(key);
  const [depth,width]=stationPortalSize(kind,level),materials={};
  const landing=stationPortalLanding(kind,level);
  const colors={
    structure:[.64,.64,.59,1],edge:[.145,.16,.17,1],steel:[.71,.74,.73,1],
    cladding:[.55,.59,.61,1],recess:[.10,.14,.16,1],accent:[.41,.59,.62,1],warning:[.95,.72,.12,1],
  };
  const box=(min,max,material)=>appendBox(materials[material]??=[],{
    min:min.map(value=>value*stationMeters),max:max.map(value=>value*stationMeters)});
  box([-.07,0,-width],[.46,.015,width],"edge");
  box([.18,.015,-width+.10],[.43,.020,width-.10],"warning");
  for(let row=0;row<4;row++)for(let z=-width+.135;z<width-.11;z+=.061){
    const x=.211+row*.061;
    box([x-.011,.020,z-.011],[x+.011,.025,z+.011],"steel");
  }
  if(kind==="entrance" || kind==="elevator"){
    const lift=kind==="elevator";
    const height=lift?2.30:2.48,head=height-.26;
    box([-depth,0,-width+.17],[-depth+.05,head,width-.17],lift?"structure":"recess");
    box([-depth,head,-width],[0,height,width],"structure");
    box([-.024,head+.075,-width+.23],[.018,height-.065,width-.23],"accent");
    for(const hand of [-1,1]){
      const [a,b]=[hand*(width-.17),hand*width].sort((a,b)=>a-b);
      box([-depth,0,a],[0,head,b],"structure");
      box([-.068,0,a],[.014,head,b],"steel");
    }
    if(lift){
      for(const hand of [-1,1]){
        const [a,b]=[hand*(width-.34),hand*(width-.17)].sort((a,b)=>a-b);
        box([-.095,.02,a],[-.045,head,b],"steel");
      }
      box([.014,.99,width-.145],[.041,1.23,width-.057],"edge");
      box([.041,1.13,width-.122],[.047,1.17,width-.080],"accent");
      box([-depth,.005,-width],[-.03,.024,width],"edge");
    }
  }else{
    const escalator=kind==="escalator";
    const steps=18,run=depth/steps;
    const rise=(level==="below"?-1:1)*stationPortalRise/steps;
    if(!escalator)for(let index=0;index<steps;index++){
      const front=-index*run,top=index*rise+.024;
      box([front-run,top-Math.abs(rise)-.09,-width],[front,top,width],"structure");
      box([front-.059,top,-width+.11],[front,top+.009,width-.11],"steel");
      box([front-.047,top+.009,-width+.11],[front-.012,top+.012,width-.11],
        index===0 || index===steps-1?"warning":"edge");
      box([front-run+.006,top,-width+.11],[front-.064,top+.003,width-.11],"structure");
      box([front-.064,top,-width+.11],[front-.059,top+.003,width-.11],"recess");
      box([front-.001,top-.055,-width+.10],[front+.002,top-.037,width-.10],"edge");
    }
    const final=rise*steps;
    box([-depth-landing,final-.13,-width],[-depth,final,width],"structure");
    if(level==="below"){
      box([-depth-landing-stationPortalGuardThickness,final,-width],[-depth-landing,0,width],"structure");
      const back=-depth-landing;
      const sides=guards??[[[back,0]],[[back,0]]];
      const guard=(from,to,left,right)=>{
        box([from,-.05,left],[to,1.01,right],"structure");
        box([from,1.01,Math.max(-width,left-.007)],[to,1.065,Math.min(width,right+.007)],"steel");
      };
      guard(back-stationPortalGuardThickness,back,-width,width);
      sides.forEach((segments,index)=>{
        const [left,right]=index===0?[-width,-width+stationPortalGuardThickness]:[width-stationPortalGuardThickness,width];
        for(const [from,to] of segments){
          box([from,final,left],[to,0,right],"structure");
          guard(from,to,left,right);
        }
      });
    }
    for(const hand of [-1,1]){
      const center=hand*(width-stationRailInset);
      const slope=final/depth;
      if(escalator){
        const a=center-stationSkirtHalfWidth,b=center+stationSkirtHalfWidth,height=.89;
        const rail=(bottom,top,material,inset=0)=>{
          const vertices=materials[material]??=[];
          const start=vertices.length;
          box([-depth,bottom,a+inset],[0,top,b-inset],material);
          for(let i=start;i<vertices.length;i+=6){
            vertices[i+1]-=vertices[i]*slope;
            const normal=unit([vertices[i+3]+vertices[i+4]*slope,vertices[i+4],vertices[i+5]]);
            vertices[i+3]=normal[0];vertices[i+4]=normal[1];vertices[i+5]=normal[2];
          }
        };
        rail(-.34,.16,"steel");
        rail(-.29,-.24,"recess",-.002);
        rail(.06,.10,"edge",-.004);
        rail(.155,.184,"warning",-.002);
        rail(.184,.23,"steel",.008);
        rail(.23,height-.064,"cladding",.026);
        rail(.245,.257,"steel",.024);
        rail(height-.064,height-.024,"steel",.023);
        rail(height-.024,height+.024,"edge",.018);
        for(let i=3;i<steps;i+=3){
          const x=-i*run;
          box([x-.004,.257-x*slope,a+.024],[x+.004,height-.064-x*slope,b-.024],"recess");
        }
        for(const end of [0,-depth])stationEscalatorReturn(materials,box,end,-end*slope,height,a,b);
      }else{
        for(const lift of [.64,.93]){
          const handrail=(x,y)=>[x*stationMeters,y*stationMeters,center*stationMeters];
          appendTube(materials.steel,handrail(0,lift),handrail(-depth,final+lift),.022*stationMeters,true);
          appendTube(materials.steel,handrail(0,lift),handrail(.24,lift),.022*stationMeters,true);
          appendTube(materials.steel,handrail(.24,lift),handrail(.24,lift-.10),.022*stationMeters,true);
        }
        for(let index=0;index<steps;index+=2){
          const x=-(index+.5)*run;
          box([x-.024,index*rise,center-.024],[x+.024,.93-x*slope,center+.024],"steel");
        }
      }
    }
  }
  const meshes=Object.entries(materials).map(([material,data])=>
    ({...upload(new Float32Array(data),colors[material],stationFacilities[kind]),finish:material==="steel" || material==="cladding"?1:0}));
  stationFacilityMeshes.set(key,meshes);
  return meshes;
}
function drawStationEscalatorSteps(item,time){
  const [depth,width]=stationPortalSize("escalator",item.level),run=depth/18;
  const key="escalator-tread:"+item.level;
  if(!stationFacilityMeshes.has(key)){
    // All treads share the same fractional travel, batched by material.
    const half=width-stationTreadInset-.005;
    const blocks=[];
    for(let i=0;i<18;i++){
      const x=-i*run,y=(item.level==="below"?-1:1)*i*stationPortalRise/18;
      blocks.push([[x-run,y-.23,-half],[x+.003,y,half],concoursePaint.slate],
        [[x-.032,y,-half],[x+.002,y+.007,half],concoursePaint.ochre]);
      for(const side of [-1,1]){
        const z=side*(half-.022);
        blocks.push([[x-run,y,z-.015],[x-.032,y+.007,z+.015],concoursePaint.ochre]);
      }
      for(let z=-half+.065;z<half-.055;z+=.034)
        blocks.push([[x-run,y,z],[x-.032,y+.004,z+.009],concoursePaint.ink]);
    }
    stationFacilityMeshes.set(key,stationBlockMeshes(blocks,"エスカレーター踏段"));
  }
  const below=item.level==="below",towardFar=(item.travel!=="down")!==below;
  const phase=(time/1000*.57*depth/Math.hypot(depth,stationPortalRise))%run;
  const shift=towardFar?phase:run-phase;
  const [c,s]=stationFixturePose(item);
  const [x,y,z]=stationFixturePoint(item,[-shift*stationMeters,
    (below?-1:1)*(shift/depth)*stationPortalRise*stationMeters,0]);
  for(const mesh of stationFacilityMeshes.get(key))draw(mesh,[c,s,x,z,y]);
  schedule();
}
function drawStationLiftDoors(id,item,time){
  const key="elevator-door";
  if(!stationFacilityMeshes.has(key)){
    const vertices=[];
    appendBox(vertices,{min:[-.029,0,-.24].map(v=>v*stationMeters),max:[.006,2.04,.24].map(v=>v*stationMeters)});
    stationFacilityMeshes.set(key,upload(new Float32Array(vertices),[.62,.66,.67,1],"エレベーター扉"));
  }
  const ride=stationPortalTrips.get(id)?.find(ride=>time>=ride.boardAt && time<=ride.endsAt);
  const opensAt=ride?.arriving?ride.exitAt:ride?.boardAt,closesAt=ride?.arriving?ride.endsAt:ride?.moveAt;
  const open=ride?smoothWalletStep(clamp(Math.min(time-opensAt,closesAt-time)/400,0,1)):0;
  const [c,s]=stationFixturePose(item);
  for(const side of [-1,1]){
    const [x,,z]=stationFixturePoint(item,[0,0,side*(.24+open*.47)*stationMeters]);
    draw(stationFacilityMeshes.get(key),[c,s,x,z]);
  }
}
function placeStationBoardOnCounter(){
  const board=stationFixtureDraft.board??stationFixtureForm();
  if(!board)return;
  const counters=stationCounters(stationFixtureDraft);
  if(!counters.length)return;
  const distance=counter=>Math.hypot(counter.x-board.x,counter.z-board.z);
  const [id,counter]=counters.reduce((best,next)=>distance(next[1])<distance(best[1])?next:best);
  const {x,z,side,yaw}=counter;
  writeStationFixtureDraft("board",{x,z,side,yaw:normalizeStationYaw(yaw+180),height:stationCounterHeight,
    ...(observedEg7000Monitor?{pitch:stationBoardPitch(board.pitch)}:{})});
  byId("station-facility-status").textContent=stationFixtureLabel(id)+"に監視盤を載せました。";
  readStationFixture();
}

const stationMonitorFace=observedEg40Monitor?
  {x:.116*stationMeters,halfWidth:.128*stationMeters,width:800,height:500,tilt:62*Math.PI/180}:
  observedEg7000Monitor?{halfWidth:.152*stationMeters,width:800,height:500,physicalAspect:4/3,tilt:42*Math.PI/180}:
  {x:.13*stationMeters,halfWidth:.29*stationMeters,width:800,height:500,tilt:30*Math.PI/180};
const stationMonitorNormal=[Math.cos(stationMonitorFace.tilt),Math.sin(stationMonitorFace.tilt),0];
const stationMonitorUp=[-stationMonitorNormal[1],stationMonitorNormal[0],0];
const stationMonitorRise=2*stationMonitorFace.halfWidth/(stationMonitorFace.physicalAspect??
  stationMonitorFace.width/stationMonitorFace.height);
const stationMonitorBack=-.22*stationMeters,stationMonitorLip=.026*stationMeters;
function stationMonitorElevation(pitch){
  return observedEg7000Monitor?stationBoardPitch(pitch)*Math.PI/180:stationMonitorFace.tilt;
}
const eg7000MonitorPivot={x:-.026,y:.168,offset:.035};
const eg7000MonitorHousing={low:-.045,top:.031,left:.038,right:.072,back:-.071,front:.006,
  keyOffset:.043,speakerOffset:.038,speakerRise:.014};
function stationMonitorPoint(distance,rise,z,height,pitch){
  if(observedEg7000Monitor){
    const angle=stationMonitorElevation(pitch),c=Math.cos(angle),s=Math.sin(angle);
    distance+=eg7000MonitorPivot.offset*stationMeters;
    rise-=stationMonitorRise/2;
    return [eg7000MonitorPivot.x*stationMeters+distance*c-rise*s,
      (height+eg7000MonitorPivot.y)*stationMeters+distance*s+rise*c,z];
  }
  return [stationMonitorFace.x+distance*stationMonitorNormal[0]+rise*stationMonitorUp[0],
    observedEg40Monitor?(height+.066)*stationMeters+distance*stationMonitorNormal[1]+rise*stationMonitorUp[1]:
      height*stationMeters+(distance-stationMonitorBack)*stationMonitorNormal[1]+(rise+stationMonitorLip)*stationMonitorUp[1],z];
}

const stationMonitorFootprint=observedEg40Monitor?
  {front:.144*stationMeters,back:-.160*stationMeters,halfWidth:.175*stationMeters}:
  {front:stationMonitorPoint(0,-stationMonitorLip,0,0)[0],
    back:stationMonitorPoint(stationMonitorBack,stationMonitorRise+stationMonitorLip,0,0)[0],
    halfWidth:stationMonitorFace.halfWidth+stationMonitorLip};
function stationBoardFootprint(pitch){
  if(!observedEg7000Monitor)return stationMonitorFootprint;
  const m=stationMeters,{low,top,right,back,front}=eg7000MonitorHousing;
  const project=(depth,rise)=>stationMonitorPoint(depth*m,rise,0,0,pitch)[0];
  return {front:Math.max(.084*m,project(front,low*m)),
    back:Math.min(-.120*m,project(back,stationMonitorRise+top*m)),
    halfWidth:stationMonitorFace.halfWidth+right*m};
}
function stationMonitorSpeakerPoint(board){
  if(observedEg7000Monitor){
    const {front,speakerRise,speakerOffset}=eg7000MonitorHousing;
    return stationFixturePoint(board,stationMonitorPoint(front*stationMeters,speakerRise*stationMeters,
      -stationMonitorFace.halfWidth-speakerOffset*stationMeters,board.height,board.pitch));
  }
  if(!observedEg40Monitor)return [board.x,(board.height+.15)*stationMeters,board.z];
  return stationFixturePoint(board,[-.124*stationMeters,(board.height+.128)*stationMeters,.10*stationMeters]);
}

// Office coordinates are in metres. The front desk is the origin shared
// by the service target, staff home, console and gate hinges.
function stationOfficeMesh(item={}){
  const entries=stationOfficeEntries(item);
  const hasSide=sign=>entries.includes(sign>0?"left":"right");
  const shell=[],roof=[],curves=new Map(),m=stationMeters;
  const stone=[.82,.79,.68,1],wall=[.91,.89,.82,1],metal=[.65,.68,.69,1],shadow=[.27,.29,.29,1];
  const glass=[.44,.74,.86,.18],ink=[.11,.17,.21,1],blue=[.065,.29,.55,1],light=[1,.99,.87,1];
  const box=(x,X,y,Y,z,Z,color)=>shell.push([[x,y,z],[X,Y,Z],color]);
  // Glazing and brushed metal return around the two front corners.
  function corner(side,y,Y,paint,r=.255){
    if(!curves.has(paint))curves.set(paint,[]);
    const out=curves.get(paint);
    for(let i=0;i<10;i++){
      const a=i*Math.PI/20,b=a+Math.PI/20;
      const pt=(t,h)=>[(-.024+r*Math.cos(t))*m,h*m,side*(1.29+r*Math.sin(t))*m];
      const arc=[pt(a,y),pt(a,Y),pt(b,Y),pt(b,y)];
      appendQuad(out,side>0?arc:arc.reverse(),[Math.cos((a+b)/2),0,side*Math.sin((a+b)/2)]);
    }
  }
  for(const [y,Y,color] of [[0,.11,shadow],[.11,.14,metal],[.14,.985,stone],[.985,1.025,metal],
      [2.08,2.10,shadow],[2.1,2.255,metal],[2.255,2.28,shadow],[2.28,2.70,wall],[2.70,2.73,metal]]){
    box(.14,.231,y,Y,-1.29,1.29,color);
    for(const sign of [-1,1]){
      const z=sign*1.5;
      if(y<2.08 && hasSide(sign)){
        box(-2,-1.84,y,Y,z-.045,z+.045,color);
        box(-.80,-.024,y,Y,z-.045,z+.045,color);
      }else box(-2,-.024,y,Y,z-.045,z+.045,color);
      corner(sign,y,Y,color);
    }
  }
  for(const side of [-1,1]){
    const z=side*1.50;
    const sideDoor=hasSide(side),post=sideDoor?-.78:-1.05;
    if(sideDoor){
      box(-2,-1.84,1.025,2.08,z-.045,z+.045,wall);
      box(-1.89,-1.84,0,2.1,z-.056,z+.056,metal);
    }else box(-2,post,1.025,2.08,z-.045,z+.045,wall);
    box(post,-.024,1.025,2.08,z-.013,z+.013,glass);
    box(post-.018,post+.02,sideDoor?0:1.025,2.08,z-.05,z+.05,metal);
    box(post+.02,-.024,1.32,1.37,z-.048,z+.048,blue);
    corner(side,1.025,2.08,glass,.236);
    corner(side,1.32,1.37,blue);
    const span=(a,b)=>side>0?[a,b]:[-b,-a];
    box(.185,.203,1.025,2.08,...span(.46,1.29),glass);
    box(.204,.232,1.32,1.37,...span(.46,1.29),blue);
    for(const v of [.46,1.276])box(.153,.244,1.01,2.09,...span(v-.017,v+.017),metal);
    for(const v of [.48,.89,1.27])box(.23,.234,.14,.985,...span(v,v+.006),shadow);
    box(-2,-1.91,0,2.7,...span(.52,1.55),wall);
    box(-2.012,-1.9,0,2.17,...span(.515,.56),metal);
    box(-1.93,-1.89,.02,.12,...span(.52,1.55),shadow);
    if(sideDoor)continue;
    // Framed side notice with timetable stripes.
    const face=sign=>side*(1.556+sign);
    const sheet=(x,X,y,Y,depth,col)=>box(x,X,y,Y,Math.min(face(depth),face(depth+.006)),Math.max(face(depth),face(depth+.006)),col);
    sheet(-1.84,-1.19,1,1.96,0,shadow);
    sheet(-1.82,-1.21,1.02,1.94,.008,light);
    sheet(-1.80,-1.23,1.75,1.91,.016,blue);
    for(let i=0;i<6;i++)sheet(-1.76,-1.27,1.13+i*.099,1.16+i*.099,.016,i===3?blue:metal);
  }
  if(!entries.includes("rear"))box(-2,-1.91,0,2.1,-.52,.52,wall);
  box(-2,-1.89,2.12,2.71,-.54,.54,wall);
  box(-2,-1.88,2.08,2.14,-.55,.55,metal);
  box(-.24,.27,.97,1,-1.29,1.29,metal);
  // Open service bay between the two glazed side lights, below the transom.
  box(.185,.203,1.98,2.08,-.44,.44,glass);
  box(.153,.244,1.954,1.986,-.455,.455,metal);
  box(.237,.34,1.001,1.017,-.44,.44,ink);
  box(.218,.323,1.018,1.027,-.26,.10,[.09,.47,.44,1]);
  box(.215,.26,1.03,1.36,.48,.923,metal);
  box(.22,.25,2.315,2.623,-.68,.68,shadow);
  box(.25,.254,2.334,2.61,-.66,.66,[.41,.54,.65,1]);
  // Desk terminal, folders, partition trim and illuminated sign.
  box(-.06,.117,1.02,1.05,-1,-.6,ink);
  box(.012,.04,1.05,1.23,-.84,-.77,metal);
  box(-.035,.068,1.19,1.51,-1.06,-.555,shadow);
  box(-.037,-.035,1.208,1.49,-1.04,-.57,blue);
  for(let j=0;j<4;j++)box(-.16,.075,1.003+j*.026,1.029+j*.026,.67,1.10,[light,metal,light,blue][j]);
  box(.19,.50,2.27,2.67,.28,1.49,shadow);
  box(.493,.51,2.294,2.648,.31,1.46,light);
  roof.push([[-2,2.71,-1.54],[.05,2.79,1.54],wall],[[-1.24,2.684,-.95],[-.94,2.71,.95],light]);
  const meshes=stationBlockMeshes(shell,"駅務室");
  for(const [color,data] of curves)meshes.push(upload(new Float32Array(data),color,"駅務室コーナー"));
  for(const part of meshes)if(part.color===metal)part.finish=1;
  for(const part of stationBlockMeshes(roof,"駅務室天井"))meshes.push({...part,officeRoof:true});
  for(const label of [stationGateLabel("office",.512,2.297,2.645,.312,1.458),stationGateLabel("counter",.261,1.10,1.24,.49,.915)])
    if(label.artwork)meshes.push({...label.mesh,plate:label.artwork});
  return meshes;
}

function stationCounterMesh(style,item={}){
  const key="counter:"+style+(style==="office"?stationOfficeEntries(item).join():
    style==="glass"?":"+glassAisleWidth(item.glassWidth)+":"+glassRoomLength(item.glassLength):"");
  if(stationFacilityMeshes.has(key))return stationFacilityMeshes.get(key);
  if(style==="office" || style==="glass"){
    const parts=style==="glass"?stationGlassBoothMesh(item):stationOfficeMesh(item);
    stationFacilityMeshes.set(key,parts);
    return parts;
  }
  const halfWidth=stationCounterStyles[style], top=stationCounterHeight;
  const desk=style==="window"?[.55,.59,.59,1]:[.74,.70,.63,1];
  const panel=[.54,.53,.48,1],trim=[.22,.28,.29,1],metal=[.49,.55,.56,1];
  const blocks=stationCounterFootprint({style}).flatMap(([x0,x1,z0,z1])=>[
    [[x0+.035,.065,z0+.025],[x1-.035,top-.05,z1-.025],panel],
    [[x0,top-.05,z0],[x1,top,z1],desk],
    [[x0+.045,0,z0+.033],[x1-.045,.065,z1-.033],trim],
  ]);
  blocks.push(
    [[.207,.70,-halfWidth+.025],[.22,.755,halfWidth-.025],metal],
    [[.22,.13,-halfWidth+.046],[.223,.695,halfWidth-.046],[.67,.67,.62,1]],
    ...[-1,1].map(side=>[[.195,.065,side*halfWidth-.027],[.224,top-.05,side*halfWidth+.027],metal]),
    [[-.14,top,halfWidth*.41],[.015,top+.026,halfWidth*.77],trim],
    [[-.14,top+.024,halfWidth*.38],[-.114,top+.247,halfWidth*.79],trim],
    [[-.113,top+.053,halfWidth*.41],[-.108,top+.226,halfWidth*.76],[.18,.36,.38,1]],
    [[-.064,top+.002,-halfWidth*.56],[.083,top+.013,-halfWidth*.12],metal],
  );
  if(style==="window"){
    const glass=[.57,.66,.65,.14],steel=[.48,.53,.53,1];
    const base=[.48,.46,.41,1];
    blocks[0][2]=base;
    blocks.push(
      [[.179,.06,-halfWidth+.048],[.196,.92,halfWidth-.048],steel],
      [[.146,2.05,-halfWidth],[.205,2.118,halfWidth],trim],
      ...[-halfWidth+.014,halfWidth-.060].map(z=>
        [[.146,top,z],[.205,2.05,z+.047],trim]),
      // One upper pane keeps the clerk visible over the transaction slot.
      [[.168,1.36,-halfWidth+.061],[.183,2.05,halfWidth-.060],glass],
      ...[-.125,.28].map(z=>[[.146,top,z],[.205,1.36,z+.047],trim]),
      [[.168,1.017,-halfWidth+.061],[.183,1.36,-.125],glass],
      [[.168,1.017,.327],[.183,1.36,halfWidth-.060],glass],
      [[.146,1.323,-.125],[.205,1.364,.327],steel],
      [[.176,top-.091,-halfWidth+.011],[.207,top-.014,halfWidth-.011],[.31,.33,.32,1]],
    );
  }
  // Recessed change tray, receipt pad, speaker grille and service indicator.
  const charcoal=[.095,.13,.16,1],paper=[.91,.91,.84,1];
  blocks.push(
    [[-.052,top+.013,-halfWidth*.53],[.073,top+.016,-halfWidth*.15],charcoal],
    [[-.041,top+.016,-halfWidth*.47],[.045,top+.019,-halfWidth*.22],[.27,.53,.48,1]],
    [[-.142,top,.011],[.003,top+.019,.114],paper],
    [[-.108,top+.019,.022],[-.099,top+.021,.097],trim],
    [[.054,top,.15],[.13,top+.118,.242],metal],
    [[.13,top+.094,.18],[.133,top+.103,.213],[.17,.93,.53,1]],
    [[.223,.54,-halfWidth+.05],[.229,.625,halfWidth-.05],[.03,.43,.43,1]],
    [[.223,.515,-halfWidth+.05],[.229,.53,halfWidth-.05],metal]
  );
  for(let i=0;i<6;i++)blocks.push([[.13,top+.018+i*.011,.16],[.132,top+.023+i*.011,.232],charcoal]);
  for(let z=-halfWidth+.15;z<halfWidth-.07;z+=.15)
    blocks.push([[.223,.133,z],[.225,.51,z+.003],metal]);
  // Front reveal, stainless kick strip, payment tray and receipt terminal.
  blocks.push(
    [[.224,.066,-halfWidth+.03],[.233,.126,halfWidth-.03],metal],
    [[.224,.127,-halfWidth+.03],[.23,.134,halfWidth-.03],charcoal],
    [[.222,top-.077,-halfWidth+.032],[.237,top-.052,halfWidth-.032],trim],
    [[.235,top-.012,-halfWidth],[.242,top,halfWidth],metal],
    [[.042,top+.002,-.119],[.225,top+.012,.105],trim],
    [[.05,top+.012,-.111],[.217,top+.015,.097],[.19,.39,.34,1]],
    [[.042,top+.012,-.119],[.225,top+.024,-.111],metal],
    [[.042,top+.012,.097],[.225,top+.024,.105],metal],
    [[.131,top+.055,.159],[.135,top+.062,.234],charcoal],
    [[.135,top+.056,.172],[.159,top+.059,.221],paper],
    [[.229,.535,-.307],[.233,.70,.307],trim]
  );
  if(style==="window"){
    // Customer-side talk grille, service opening sill and illuminated lintel.
    blocks.push(
      [[.18,1.355,-.092],[.216,1.393,.29],metal],
      [[.18,1.429,.021],[.204,1.561,.159],trim],
      [[.204,1.437,.029],[.207,1.553,.151],metal],
      [[.173,2.037,-halfWidth+.054],[.211,2.06,halfWidth-.054],paper],
      [[.185,1.015,-.125],[.238,1.029,.326],metal]
    );
    for(let row=0;row<8;row++)blocks.push([[.207,1.45+row*.012,.048],[.209,1.455+row*.012,.132],charcoal]);
  }
  const meshes=stationBlockMeshes(blocks,stationFacilities.counter);
  for(const part of meshes)if(part.color===metal)part.finish=1;
  const plate=stationGateLabel("counter",.234,.542,.693,-.30,.30);
  if(plate.artwork)meshes.push({...plate.mesh,plate:plate.artwork});
  stationFacilityMeshes.set(key,meshes);
  return meshes;
}

const stationMonitorMask=gl.getUniformLocation(program,"stationMonitorAperture");
const stationMonitorAperture=upload(new Float32Array(),[0,0,0,0],"監視盤画面");
const stationBoardPaint=observedEg40Monitor?[
  [.78,.79,.78,1],[.17,.19,.21,1],[.26,.29,.30,1],[.19,.21,.21,1],[.63,.66,.65,1],
]:observedEg7000Monitor?[
  [.20,.22,.25,1],[.54,.58,.63,1],[.079,.25,.61,1],[.033,.057,.091,1],
  [.09,.14,.24,1],[.67,.72,.75,1],[.52,.63,.69,.20],
]:[[.09,.14,.18,1],[.08,.10,.14,1]];
const stationBoardMeshes=stationBoardPaint.map(color=>
  upload(new Float32Array(),color,stationFacilities.board));
let stationBoardMeshKey=null;
function stationBoardMesh(height,pitch){
  const key=height+":"+stationBoardPitch(pitch);
  if(stationBoardMeshKey===key)return stationBoardMeshes;
  stationBoardMeshKey=key;
  const {halfWidth:z}=stationMonitorFace;
  const point=(distance,rise,width)=>stationMonitorPoint(distance,rise,width,height,pitch);
  const angle=stationMonitorElevation(pitch),normal=[Math.cos(angle),Math.sin(angle),0];
  const face=[];
  appendQuad(face,[point(0,0,-z),point(0,stationMonitorRise,-z),point(0,stationMonitorRise,z),point(0,0,z)],normal);
  updateMesh(stationMonitorAperture,face);
  if(observedEg40Monitor || observedEg7000Monitor){
    const parts=observedEg7000Monitor?eg7000StationBoardParts(height,pitch):eg40StationBoardParts(height);
    for(const [index,mesh] of stationBoardMeshes.entries())updateMesh(mesh,parts[index]);
    return stationBoardMeshes;
  }
  const bezel=z+stationMonitorLip;
  const boxes=[
    {min:[stationMonitorBack,-stationMonitorLip,-bezel],max:[-.003,stationMonitorRise+stationMonitorLip,bezel]},
    {min:[-.003,0,-z],max:[-.001,stationMonitorRise,z]},
  ];
  for(const [index,box] of boxes.entries()){
    const vertices=[];
    appendBox(vertices,box);
    for(let i=0;i<vertices.length;i+=6){
      const [x,y,z,nx,ny,nz]=vertices.slice(i,i+6);
      vertices.splice(i,6,...point(x,y,z),nx*stationMonitorNormal[0]+ny*stationMonitorUp[0],
        nx*stationMonitorNormal[1]+ny*stationMonitorUp[1],nz);
    }
    updateMesh(stationBoardMeshes[index],vertices);
  }
  return stationBoardMeshes;
}

const eg7000BoardKeys=observedEg7000Monitor?[
  {text:"異常",level:.99,offColor:[.61,.52,.53,1],onColor:[1,.25,.29,1]},
  {text:"緊急",level:.80,offColor:[.49,.52,.55,1]},
  {text:"停止",level:.60,offColor:[.72,.73,.71,1]},
  {text:"切替",level:.41,offColor:[.30,.92,.49,1],onColor:[.36,1,.54,1]},
].map(key=>({...key,mesh:upload(new Float32Array(),key.offColor,"EG-7000監視盤 "+key.text),
  lettering:upload(new Float32Array(),[.13,.16,.18,1],"EG-7000監視盤 "+key.text+"の文字")})):[];

function stationBoardLetterRows(text){
  const canvas=document.createElement("canvas");
  const width=canvas.width=64,height=canvas.height=32;
  const ctx=canvas.getContext("2d");
  if(typeof ctx?.getImageData!=="function")return [];
  ctx.font="bold 25px sans-serif";
  ctx.textAlign="center";
  ctx.textBaseline="middle";
  ctx.fillText(text,width/2,height/2);
  const data=ctx.getImageData(0,0,width,height)?.data,rows=[];
  if(!data)return rows;
  for(let y=0;y<height;y++){
    let x=0;
    const ink=x=>x<width && data[4*(y*width+x)+3]>108;
    while(x<width){
      if(!ink(x)){x++;continue;}
      const left=x++;
      while(ink(x))x++;
      rows.push([left/width,x/width,y/height,(y+1)/height]);
    }
  }
  return rows;
}

function eg7000StationBoardParts(height,pitch){
  const parts=stationBoardPaint.map(()=>[]);
  const [stand,shell,blue,bezel,wells,metal,cover]=parts;
  const m=stationMeters,w=stationMonitorFace.halfWidth/m,h=stationMonitorRise/m;
  const angle=stationMonitorElevation(pitch),normal=[Math.cos(angle),Math.sin(angle),0];
  const up=[-normal[1],normal[0],0];
  const point=(d,r,z)=>stationMonitorPoint(d*m,r*m,z*m,height,pitch);
  const plane=(mesh,d,r0,r1,z0,z1)=>appendQuad(mesh,
    [point(d,r0,z0),point(d,r1,z0),point(d,r1,z1),point(d,r0,z1)],normal);
  const panelBox=(mesh,min,max)=>{
    const vertices=[];
    appendBox(vertices,{min,max});
    for(let i=0;i<vertices.length;i+=6){
      const [x,y,z,nx,ny,nz]=vertices.slice(i,i+6);
      mesh.push(...point(x,y,z),nx*normal[0]+ny*up[0],nx*normal[1]+ny*up[1],nz);
    }
  };
  const foot=(x,y,z)=>[x*m,(height+y)*m,z*m];
  appendTube(stand,foot(-.018,0,0),foot(-.018,.013,0),[.102*m,.093*m],true);
  const {x:pivotX,y:pivotY}=eg7000MonitorPivot;
  appendBox(stand,{min:foot(-.059,.010,-.046),max:foot(.015,pivotY-.008,.046)});
  appendTube(metal,foot(pivotX,pivotY,-.070),foot(pivotX,pivotY,.070),.021*m,true);

  const {low,top,left,right,back,front,keyOffset,speakerOffset,speakerRise}=eg7000MonitorHousing;
  const high=h+top,z0=-w-right,z1=w+left,trim=.004;
  const caseRim=(depth,edge,inset)=>[
    point(depth,low+edge,z0+inset),point(depth,low+edge,z1-inset),
    point(depth,high-edge,z1-inset),point(depth,high-edge,z0+inset),
  ];
  const rims=[caseRim(back,.012,.013),caseRim(back+.014,.005,.004),caseRim(-.009,.001,0)];
  appendQuad(shell,rims[0],normal.map(value=>-value));
  for(let i=1;i<rims.length;i++)for(let j=0;j<4;j++){
    const next=(j+1)%4;
    const a=rims[i-1][j],b=rims[i][j],c=rims[i][next],d=rims[i-1][next];
    appendQuad(shell,[a,b,c,d],unit(cross(sub(b,a),sub(c,a))));
  }
  panelBox(metal,[-.009,low,z0],[-.003,high,z1]);
  panelBox(blue,[-.003,low,z0],[front,low+.002,z1]);
  panelBox(blue,[-.003,high-.002,z0],[front,high,z1]);
  panelBox(blue,[-.003,low+.002,z0],[front,high-.002,z0+.002]);
  panelBox(blue,[-.003,low+.002,z1-.002],[front,high-.002,z1]);
  // The recessed black border separates the glass from the coloured face.
  plane(bezel,-.001,0,h,-w,w);
  plane(bezel,front-.001,-trim,0,-w-trim,w+trim);
  plane(bezel,front-.001,h,h+trim,-w-trim,w+trim);
  plane(bezel,front-.001,0,h,-w-trim,-w);
  plane(bezel,front-.001,0,h,w,w+trim);
  const speakerZ=-w-speakerOffset,pitchHole=.0049,halfGrid=pitchHole*2.5;
  const s0=speakerRise-halfGrid,s1=speakerRise+halfGrid,a0=speakerZ-halfGrid,a1=speakerZ+halfGrid;
  for(const [r0,r1,left,right] of [
    [low,-trim,-w-trim,z1],[h+trim,high,-w-trim,z1],[-trim,h+trim,w+trim,z1],
    [low,s0,z0,-w-trim],[s1,high,z0,-w-trim],[s0,s1,z0,a0],[s0,s1,a1,-w-trim],
  ])plane(blue,front,r0,r1,left,right);
  const rim=.00145,depth=.0031;
  for(let row=0;row<5;row++)for(let column=0;column<5;column++){
    const r=speakerRise+(row-2)*pitchHole,z=speakerZ+(column-2)*pitchHole;
    const circle=Array.from({length:8},(_,i)=>{
      const a=i*Math.PI/4,x=Math.cos(a),y=Math.sin(a);
      const extent=pitchHole/2/Math.max(Math.abs(x),Math.abs(y));
      return {grid:point(front,r+x*extent,z+y*extent),lip:point(front,r+x*rim,z+y*rim),
        inside:point(front-depth,r+x*rim*.66,z+y*rim*.66)};
    });
    const center=point(front-depth,r,z);
    for(const [i,p] of circle.entries()){
      const next=circle[(i+1)%circle.length];
      appendQuad(blue,[p.grid,next.grid,next.lip,p.lip],normal);
      const inward=unit(cross(sub(next.lip,p.lip),sub(p.inside,p.lip)));
      appendQuad(wells,[p.lip,next.lip,next.inside,p.inside],inward);
      for(const vertex of [center,p.inside,next.inside])wells.push(...vertex,...normal);
    }
  }

  for(const key of eg7000BoardKeys){
    const r=h*key.level,z=-w-keyOffset,size=.0105;
    panelBox(bezel,[front,r-.013,z-.013],[front+.003,r+.013,z+.013]);
    const capDepth=front+.007;
    panelBox(metal,[front+.003,r-size,z-size],[capDepth,r+size,z+size]);
    const keyFace=[];
    plane(keyFace,capDepth+.0002,r-size,r+size,z-size,z+size);
    updateMesh(key.mesh,keyFace);
    key.letterRows??=stationBoardLetterRows(key.text);
    const lettering=[];
    for(const [left,right,top,bottom] of key.letterRows)
      plane(lettering,capDepth+.0004,r+(.5-bottom)*.012,r+(.5-top)*.012,
        z+(.5-right)*.020,z+(.5-left)*.020);
    updateMesh(key.lettering,lettering);
    if(key.text==="緊急"){
      const edge=.0155;
      for(const [r0,r1,z0,z1] of [
        [r-edge,r+edge,z-edge,z-edge+.003],[r-edge,r+edge,z+edge-.003,z+edge],
        [r-edge,r-edge+.003,z-edge,z+edge],[r+edge-.004,r+edge,z-edge,z+edge],
      ])panelBox(bezel,[front+.001,r0,z0],[front+.015,r1,z1]);
      appendTube(metal,point(front+.015,r+edge,z-edge),point(front+.015,r+edge,z+edge),.0018*m,true);
      panelBox(cover,[front+.015,r-edge+.0015,z-edge+.0015],[front+.017,r+edge-.002,z+edge-.0015]);
    }
  }
  return parts;
}

function eg7000BoardFault(){
  return layoutLanes.some(lane=>lane.valid && !lane.reset &&
    (lane.fare?.errorSide && lane.fare.errorKind || monitorSensorError(lane)));
}

function drawEg7000BoardKeys(pose){
  const fault=eg7000BoardFault();
  for(const key of eg7000BoardKeys){
    const lit=key.text==="切替" || key.text==="異常" && fault;
    draw({...key.mesh,color:lit?key.onColor:key.offColor},pose,lit);
    draw(key.lettering,pose);
  }
}
function eg40StationBoardParts(height){
  const parts=stationBoardPaint.map(()=>[]);
  const [metal,glass,vents,base,hardware]=parts;
  const {front,back,halfWidth}=stationMonitorFootprint;
  const m=stationMeters,roundover=.008*m,outerZ=halfWidth-roundover;
  const point=(x,y)=>[x*m,(height+y)*m];
  const face=(rise,z,depth=0)=>stationMonitorPoint(depth,rise,z,height);
  const w=stationMonitorFace.halfWidth,h=stationMonitorRise;
  const lower=-.022*m,upper=h+.034*m,level=.0035*m;
  const faceLow=face(lower,0,level).slice(0,2);
  const faceHigh=face(upper,0,level).slice(0,2);
  const rearHigh=point(-.103,.161),rearLow=point(-.152,.093);
  const profile=[point(.133,0),[front,(height+.013)*m],[front,(height+.044)*m],
    point(.142,.052),point(.138,.057),faceLow,faceHigh,point(-.065,.164),
    point(-.077,.168),point(-.090,.167),rearHigh,rearLow,point(-.157,.079),
    [back,(height+.013)*m],point(-.149,0)];
  const center=point(-.022,.064);
  const segmentNormal=(a,b)=>unit([b[1]-a[1],a[0]-b[0],0]);
  const smoothNormal=(a,b)=>unit(a.map((value,index)=>value+b[index]));
  function shell(mesh,a,b,c,d){
    const normal=unit(cross(sub(b,a),sub(c,a)));
    if(d)appendQuad(mesh,[a,b,c,d],normal);
    else for(const p of [a,b,c])mesh.push(...p,...normal);
  }
  for(const [i,a] of profile.entries()){
    const b=profile[(i+1)%profile.length];
    if(a!==rearHigh && a!==faceLow){
      const curve=i>=2 && i<=4 || i>=6 && i<=9;
      const normal=segmentNormal(a,b);
      const n0=curve?smoothNormal(normal,segmentNormal(profile[i-1],a)):normal;
      const n1=curve?smoothNormal(normal,segmentNormal(b,profile[(i+2)%profile.length])):normal;
      const corners=[[...a,-outerZ],[...b,-outerZ],[...b,outerZ],[...a,outerZ]];
      const mesh=i===profile.length-1?base:metal;
      for(const j of [0,1,2,0,2,3])mesh.push(...corners[j],...(j===0 || j===3?n0:n1));
    }
    for(const side of [-1,1]){
      const z=side*outerZ;
      const taper=([x,y])=>[x+(center[0]-x)*.052,y+(center[1]-y)*.074,side*halfWidth];
      const pa=taper(a),pb=taper(b),pc=[...center,side*halfWidth];
      if(side>0){shell(metal,[...a,z],pa,pb,[...b,z]);shell(metal,pa,pc,pb);}
      else{shell(metal,[...a,z],[...b,z],pb,pa);shell(metal,pa,pb,pc);}
    }
  }

  const panel=(mesh,r0,r1,z0,z1,depth)=>{
    appendQuad(mesh,[face(r0,z0,depth),face(r1,z0,depth),face(r1,z1,depth),face(r0,z1,depth)],
      stationMonitorNormal);
  };
  const border=.0055*m;
  panel(metal,lower,-border,-outerZ,outerZ,level);
  panel(metal,h+border,upper,-outerZ,outerZ,level);
  panel(metal,-border,h+border,-outerZ,-w-border,level);
  panel(metal,-border,h+border,w+border,outerZ,level);
  const frame=[face(-border,-w-border,level),face(h+border,-w-border,level),
    face(h+border,w+border,level),face(-border,w+border,level)];
  const window=[face(0,-w),face(h,-w),face(h,w),face(0,w)];
  for(const [i,a] of frame.entries()){
    const j=(i+1)%frame.length;
    shell(glass,a,frame[j],window[j],window[i]);
  }
  panel(glass,0,h,-w,w,-.0015*m);

  const rearNormal=segmentNormal(rearHigh,rearLow);
  function rearPoint(t,z,depth=0){
    return [rearHigh[0]+(rearLow[0]-rearHigh[0])*t+rearNormal[0]*depth,
      rearHigh[1]+(rearLow[1]-rearHigh[1])*t+rearNormal[1]*depth,z];
  }
  function cover(mesh,t0,t1,z0,z1,depth=0){
    appendQuad(mesh,[rearPoint(t0,z0,depth),rearPoint(t1,z0,depth),rearPoint(t1,z1,depth),rearPoint(t0,z1,depth)],
      rearNormal);
  }
  // Recess the long ventilation slots into the wraparound rear cover.
  const pitch=.00725*m,slotWidth=.00235*m,slotCount=43,slotTop=.23,slotBottom=.69,recess=-.0038*m;
  let rail=-outerZ;
  cover(metal,0,slotTop,-outerZ,outerZ);
  cover(metal,slotBottom,1,-outerZ,outerZ);
  for(let index=0;index<slotCount;index++){
    const z0=(index-(slotCount-1)/2)*pitch-slotWidth/2,z1=z0+slotWidth;
    cover(metal,slotTop,slotBottom,rail,z0);
    cover(vents,slotTop,slotBottom,z0,z1,recess);
    const rim=[rearPoint(slotTop,z0),rearPoint(slotBottom,z0),rearPoint(slotBottom,z1),rearPoint(slotTop,z1)];
    const well=[rearPoint(slotTop,z0,recess),rearPoint(slotBottom,z0,recess),
      rearPoint(slotBottom,z1,recess),rearPoint(slotTop,z1,recess)];
    for(const [i,a] of rim.entries()){
      const j=(i+1)%rim.length;
      shell(hardware,a,rim[j],well[j],well[i]);
    }
    rail=z1;
  }
  cover(metal,slotTop,slotBottom,rail,outerZ);

  const box=(mesh,min,max)=>appendBox(mesh,{
    min:min.map((value,i)=>(value+(i===1?height:0))*m),
    max:max.map((value,i)=>(value+(i===1?height:0))*m),
  });
  for(const side of [-1,1]){
    for(let index=0;index<10;index++){
      const x=-.118+index*.0050,z=side*.1751;
      box(vents,[x,.059,z-.0002],[x+.0017,.086,z+.0002]);
    }
    box(base,[-.119,0,side*.135-.018],[-.076,.006,side*.135+.018]);
    box(base,[.076,0,side*.135-.018],[.119,.006,side*.135+.018]);
    box(hardware,[-.158,.079,side*.128-.019],[-.150,.085,side*.128+.019]);
  }
  box(vents,[-.159,.074,-.159],[-.157,.0755,.159]);
  for(const [z,width] of [[-.066,.037],[.013,.024],[.078,.026]]){
    box(hardware,[-.161,.026,z-width/2-.004],[-.156,.051,z+width/2+.004]);
    box(vents,[-.162,.031,z-width/2],[-.160,.046,z+width/2]);
  }
  return parts;
}
let stationMonitorScreen=null;

function drawStationMonitor(item,pose,m,eye){
  const surface=byId("station-monitor-surface");
  const {halfWidth,width,height}=stationMonitorFace;
  const corner=(rise,z)=>stationFixturePoint(item,stationMonitorPoint(0,rise,z,item.height,item.pitch));
  const topLeft=corner(stationMonitorRise,halfWidth);
  const project=([x,y,z])=>[0,1,3].map(i=>x*m[i]+y*m[i+4]+z*m[i+8]+m[i+12]);
  const origin=project(topLeft);
  const dx=project(corner(stationMonitorRise,-halfWidth)).map((value,i)=>(value-origin[i])/width);
  const dy=project(corner(0,halfWidth)).map((value,i)=>(value-origin[i])/height);
  const nearestDepth=origin[2]+Math.min(0,dx[2]*width)+Math.min(0,dy[2]*height);
  const [c,s]=pose;
  const tilt=stationMonitorElevation(item.pitch);
  const outward=[c*Math.cos(tilt),Math.sin(tilt),-s*Math.cos(tilt)];
  const towardViewer=outward.reduce((sum,value,i)=>sum+value*(eye[i]-topLeft[i]),0);
  surface.hidden=towardViewer<=0 || nearestDepth<=.026;
  if(surface.hidden)return;
  if(!stationMonitorScreen){
    const source=monitorElement("monitor-board").closest?.(".gate-monitor-screen");
    if(!source)return;
    const screen=source.cloneNode(true);
    for(const part of screen.querySelectorAll("[id]")){
      part.setAttribute("data-monitor-field",part.id);
      part.removeAttribute("id");
    }
    screen.style.width=width+"px";
    screen.style.height=height+"px";
    surface.replaceChildren(screen);
    stationMonitorScreen={screen,get:id=>screen.querySelector('[data-monitor-field="'+id+'"]')};
  }
  const {screen,get}=stationMonitorScreen;
  const columns=layoutLanes.map(lane=>lane.id).join(",");
  if(stationMonitorScreen.columns!==columns){
    buildMonitorColumns(get,false);
    stationMonitorScreen.columns=columns;
  }
  const operation=monitorOperation(), lanes=layoutLanes.map(monitorLaneState);
  const clock=monitorClockReading(new Date()).text;
  const state=JSON.stringify([columns,operation,lanes,clock,monitorEdit,monitorResetEnabled]);
  if(state!==stationMonitorScreen.state){
    renderMonitorScreen(get,operation,lanes);
    get("monitor-clock").textContent=clock;
    stationMonitorScreen.state=state;
  }
  // Use the camera's homogeneous coordinates for the live HTML screen.
  // The WebGL aperture preserves occlusion by cabinets and passengers.
  const pixelColumn=([x,y,w])=>[(x+w)*canvasWidth/(2*origin[2]),(w-y)*canvasHeight/(2*origin[2]),0,w/origin[2]];
  screen.style.transform="matrix3d("+[...pixelColumn(dx),...pixelColumn(dy),0,0,1,0,...pixelColumn(origin)].join(",")+")";
  gl.uniform1i(stationMonitorMask,1);
  draw(stationMonitorAperture,pose,true);
  gl.uniform1i(stationMonitorMask,0);
}


const stationGatePart=(min,max,color,tag)=>{
  const vertices=[];
  appendBox(vertices,{min:min.map(value=>value*stationMeters),max:max.map(value=>value*stationMeters)});
  return upload(new Float32Array(vertices),color,tag);
};
const stationGateLabelTextures=new Map();
function stationSignTexture(canvas,repeat=false){
  const texture=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,repeat?gl.REPEAT:gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  return texture;
}
function stationGateLabelTexture(kind){
  if(stationGateLabelTextures.has(kind))return stationGateLabelTextures.get(kind);
  const canvas=document.createElement("canvas");
  canvas.width=kind==="flap"?532:48;
  canvas.height=kind==="flap"?268:528;
  if(kind==="office" || kind==="staffed" || kind==="automatic"){canvas.width=780;canvas.height=230;}
  if(kind==="counter"){canvas.width=720;canvas.height=180;}
  const width=canvas.width,height=canvas.height;
  canvas.width=2**Math.ceil(Math.log2(width));
  canvas.height=2**Math.ceil(Math.log2(height));
  const ctx=canvas.getContext("2d");
  if(typeof ctx?.fillText!=="function")return null;
  ctx.scale(canvas.width/width,canvas.height/height);
  const central=shinkansenOperator==="central";
  if(kind==="staffed"){
    const accent=central?"#ed7511":"#138046";
    ctx.fillStyle="#fffdf1";ctx.fillRect(0,0,780,230);
    ctx.fillStyle=accent;ctx.fillRect(0,208,780,22);
    ctx.fillStyle=central?"#0d407d":accent;ctx.fillRect(20,19,162,170);
    ctx.fillStyle="#fff";ctx.font="bold 134px sans-serif";ctx.fillText("↓",34,146);
    ctx.fillStyle="#21282b";ctx.font="bold 80px sans-serif";ctx.fillText(central?"精算・ご案内":"有人改札口",214,104);
    ctx.font="39px sans-serif";ctx.fillText(central?"Fare Adjustment & Help":"Staffed Gate",218,166);
  }else if(kind==="automatic"){
    ctx.fillStyle="#ffc52b";ctx.fillRect(0,0,780,230);
    ctx.fillStyle="#262626";ctx.fillRect(20,20,170,190);
    ctx.fillStyle="#fff";ctx.font="bold 154px serif";ctx.fillText("?",65,164);
    ctx.fillStyle="#262626";ctx.font="bold 73px sans-serif";ctx.fillText("改札・ご案内",222,92);
    ctx.font="36px sans-serif";ctx.fillText("Staffed gate / Information",227,146);
    ctx.font="bold 38px sans-serif";ctx.fillText("自動ドア   Automatic door",227,199);
  }else if(kind==="office"){
    ctx.fillStyle="#fffce9";ctx.fillRect(0,0,780,230);
    ctx.fillStyle="#252d33";ctx.font="bold 93px sans-serif";ctx.fillText("改札口",451,151);
    ctx.font="bold 52px sans-serif";ctx.fillText("精算・ご案内",35,104);
    ctx.font="34px sans-serif";ctx.fillText("Fare adjustment",34,166);
    ctx.fillRect(397,34,3,162);
    ctx.fillStyle=central?"#ed7511":"#138046";ctx.fillRect(0,213,780,17);
  }else if(kind==="counter"){
    ctx.fillStyle="#143f50";ctx.fillRect(0,0,720,180);
    ctx.fillStyle="#ffb531";ctx.fillRect(0,0,12,180);
    ctx.fillStyle="#f5fafb";ctx.font="bold 70px sans-serif";ctx.fillText("ご案内",199,86);
    ctx.font="40px sans-serif";ctx.fillText("Information",202,144);
    ctx.beginPath();ctx.arc(103,90,63,0,2*Math.PI);ctx.fill();
    ctx.fillStyle="#143f50";ctx.font="bold 118px serif";ctx.fillText("?",74,132);
    ctx.fillStyle="#f5fafb";ctx.font="bold 102px sans-serif";ctx.fillText("↑",551,126);
  }else if(kind==="flap"){
    ctx.fillStyle="#eff0e9";
    ctx.fillRect(0,0,532,268);
    ctx.fillStyle="#252d33";
    ctx.beginPath();ctx.roundRect(25,57,145,145,15);ctx.fill();
    ctx.fillStyle="#fff";
    ctx.beginPath();ctx.arc(77,85,12,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle="#fff";ctx.lineWidth=8;ctx.lineJoin="round";ctx.lineCap="round";
    ctx.beginPath();ctx.moveTo(80,105);ctx.lineTo(91,147);ctx.lineTo(125,147);ctx.lineTo(146,178);
    ctx.lineTo(157,178);ctx.moveTo(85,123);ctx.lineTo(124,123);
    ctx.moveTo(67,119);ctx.bezierCurveTo(31,144,54,208,107,184);ctx.stroke();
    ctx.fillStyle="#223847";ctx.font="50px sans-serif";
    ctx.fillText("うらが",201,112);ctx.fillText("白色のきっぷ",201,182);
  }else{
    ctx.fillStyle="#e9c928";ctx.fillRect(0,0,48,528);
    ctx.fillStyle="#25251d";ctx.font="23px sans-serif";ctx.textAlign="center";
    [..."扉にご注意！かけこみはおやめください"].forEach((char,i)=>ctx.fillText(char,24,23+i*28));
  }
  const texture=stationSignTexture(canvas);
  stationGateLabelTextures.set(kind,texture);
  return texture;
}
function stationGateLabel(kind,x,y0,y1,z0,z1){
  const m=stationMeters,facing=Math.sign(x);
  const vertices=[];
  appendQuad(vertices,[[x,y0,z0],[x,y1,z0],[x,y1,z1],[x,y0,z1]].map(point=>point.map(value=>value*m)),[facing,0,0]);
  const mesh=upload(new Float32Array(vertices),[.91,.90,.81,1],"係員操作ゲートの案内表示");
  const texture=stationGateLabelTexture(kind);
  const u=[0,0,-facing/((z1-z0)*m),facing>0?z1/(z1-z0):-z0/(z1-z0)];
  const v=[0,-1/((y1-y0)*m),0,y1/(y1-y0)];
  return {mesh,artwork:texture?{texture,u,v}:null};
}
function stationGateHousing(hand){
  const key="staffed-gate-housing-"+hand;
  if(stationFacilityMeshes.has(key))return stationFacilityMeshes.get(key);
  const {from,to,depth,height}=stationGateHousingDimensions;
  const parts=[],labels=[];
  function panel(x0,x1,y0,y1,inner,outer,color,tag){
    const [z0,z1]=stationGateHousingZ(hand,inner,outer);
    parts.push(stationGatePart([Math.min(x0,x1),y0,z0],[Math.max(x0,x1),y1,z1],color,"係員操作ゲート "+tag));
  }
  const steel=[.68,.73,.75,1],cap=[.84,.87,.88,1],rim=[.75,.79,.81,1];
  const pocket=[.48,.54,.57,1],seam=[.32,.38,.41,1],base=[.17,.21,.24,1];
  const opening=.568,lower=.400,upper=.714;
  panel(from+.004,to-.004,0,.016,.004,depth-.004,base,"台座");
  panel(from,to,.016,.858,.024,depth,steel,"背面パネル");
  panel(from,to,.016,lower,0,.024,steel,"通路側の下板");
  panel(from,to,upper,.858,0,.024,rim,"通路側の上板");
  for(const end of [-1,1]){
    const [x0,x1]=end<0?[from,-opening]:[opening,to];
    panel(x0,x1,.016,.858,0,.024,rim,"端板");
    panel(end*(opening+.001),end*(opening+.0025),.016,.858,-.00035,.001,seam,"縦の折り目");
    panel(end*opening,end*(opening-.014),lower,upper,0,.024,rim,"戸袋の縁");
    const [z0,z1]=stationGateHousingZ(hand,.041,.059);
    labels.push(stationGateLabel("caution",end*(to+.0003),height-.332,height-.068,z0,z1));
  }
  panel(from,to,.858,height,0,depth,cap,"天板");
  panel(from+.005,to-.005,height,height+.0004,.005,.007,rim,"天板の縁");
  panel(from+.005,to-.005,height,height+.0004,depth-.007,depth-.005,rim,"天板の縁");
  panel(-opening,opening,lower,upper,.021,.024,pocket,"フラップの戸袋");
  panel(-opening+.014,opening-.014,upper-.008,upper,.001,.023,seam,"戸袋上部の折り返し");
  panel(-opening,opening,lower,lower+.015,0,.023,cap,"戸袋下部の折り返し");
  panel(-opening,opening,.0345,.036,0,.001,seam,"下部の折り目");
  panel(-.027,.027,.415,.708,.007,.022,seam,"軸受ブラケット");
  panel(-.021,.021,.415,.711,0,.015,cap,"軸の金属カバー");
  const result={parts,labels};
  stationFacilityMeshes.set(key,result);
  return result;
}

function appendStaffedLeaf(vertices){
  const m=stationMeters,{thickness,top,bottom,length}=stationGateLeaf;
  // The radius and lower tip chamfer follow the front-view outline.
  const outline=[[0,0],[0,.417],[.006,.434],[.023,length],[.193,length],
    [.209,.434],[.221,.416],[.262,.295],[.268,.271],[top-bottom,.257],[top-bottom,0]];
  const point=(face,index)=>[face*thickness/2*m,(top-outline[index][0])*m,outline[index][1]*m];
  for(let i=1;i+1<outline.length;i++){
    for(const face of [-1,1]){
      const order=face>0?[0,i,i+1]:[0,i+1,i];
      for(const index of order)vertices.push(...point(face,index),face,0,0);
    }
  }
  for(let i=0;i<outline.length;i++){
    const j=(i+1)%outline.length;
    const [dy,dz]=sub(outline[j],outline[i]);
    appendQuad(vertices,[point(-1,i),point(-1,j),point(1,j),point(1,i)],unit([0,dz,dy]));
  }
}

let stationPassageGeometry=null;
function stationPassageMesh(){
  if(stationPassageGeometry)return stationPassageGeometry;
  const tiles=[],leaf=[];
  const tile=.28*stationMeters,gap=.003*stationMeters;
  for(let row=-4;row<4;row++){
    const x=row*tile;
    appendQuad(tiles,[[x+gap,.002,-tile/2+gap],[x+gap,.002,tile/2-gap],
      [x+tile-gap,.002,tile/2-gap],[x+tile-gap,.002,-tile/2+gap]],[0,1,0]);
  }
  appendStaffedLeaf(leaf);
  const {thickness,top}=stationGateLeaf;
  stationPassageGeometry={
    floor:upload(new Float32Array(tiles),[.56,.42,.23,1],"staffed passage"),
    leaf:upload(new Float32Array(leaf),[.083,.108,.127,1],"係員操作ゲート 黒色フラップ"),
    labels:[-1,1].map(face=>stationGateLabel("flap",face*(thickness/2+.0003),top-.177,top-.043,.087,.353)),
  };
  return stationPassageGeometry;
}

const stationConsoleShell=(()=>{
  const vertices=[],front=-.237,rear=-.143,width=stationConsoleHalfWidth,bottom=stationCounterHeight;
  const point=(x,y,z)=>[x,y,z].map(value=>value*stationMeters);
  const top=(x,z)=>point(x,stationConsoleSurface(x),z);
  const low=(x,z)=>point(x,bottom,z);
  appendQuad(vertices,[top(front,-width),top(front,width),top(rear,width),top(rear,-width)],unit([-.47,1,0]));
  appendQuad(vertices,[low(front,-width),low(rear,-width),top(rear,-width),top(front,-width)],[0,0,-1]);
  appendQuad(vertices,[low(rear,width),low(front,width),top(front,width),top(rear,width)],[0,0,1]);
  appendQuad(vertices,[low(front,width),low(front,-width),top(front,-width),top(front,width)],[-1,0,0]);
  appendQuad(vertices,[low(rear,-width),low(rear,width),top(rear,width),top(rear,-width)],[1,0,0]);
  return upload(new Float32Array(vertices),[.78,.77,.69,1],"係員操作ゲートの操作卓");
})();
const stationConsoleSymbols=(()=>{
  const out=[];
  const mark=(x,z)=>[x,stationConsoleSurface(x)+.0018,z].map(value=>value*stationMeters);
  for(const button of [-1,1]){
    const x=-.163,z=button*stationConsoleSpacing;
    const base=z-button*.018,middle=z+button*.003,tip=z+button*.018;
    appendQuad(out,[mark(x-.005,base),mark(x+.005,base),mark(x+.005,middle),mark(x-.005,middle)],[-.37,.92,0]);
    const triangle=[mark(x-.010,middle),mark(x+.010,middle),mark(x,tip)];
    for(const point of button>0?triangle:triangle.reverse())out.push(...point,-.37,.92,0);
  }
  return upload(new Float32Array(out),[.08,.11,.12,1],"操作卓の左右矢印");
})();
function stationConsoleKey(center,pressed){
  const vertices=[],x=stationConsoleButtonX;
  const y=stationConsoleSurface(x)+(pressed?.006:.016);
  if(center){
    const bottom=(y-.007)*stationMeters,top=y*stationMeters;
    appendBox(vertices,{min:[(x-.016)*stationMeters,bottom,-.017*stationMeters],
      max:[(x+.016)*stationMeters,top,.017*stationMeters]});
  }else{
    appendTube(vertices,[x*stationMeters,(y-.010)*stationMeters,0],[x*stationMeters,y*stationMeters,0],
      .021*stationMeters,true);
  }
  const mesh=upload(new Float32Array(vertices),center?[.79,.80,.78,1]:[.085,.51,.29,1],
    center?"操作卓の閉ボタン":"操作卓の開ボタン");
  return mesh;
}
const stationConsoleKeys=[[-1,false],[0,true],[1,false]].map(([button,center])=>{
  const x=stationConsoleButtonX,y=stationConsoleSurface(x);
  const base=stationGatePart([x-.024,y-.008,-.025],[x+.024,y+.005,.025],[.12,.15,.14,1],"操作卓のボタン台座");
  return {button,base,rest:stationConsoleKey(center,false),down:stationConsoleKey(center,true)};
});
function stationConsoleButtonPose(counter,button){
  const [x,,z]=stationFixturePoint(counter,[0,0,((counter.consoleOffset??0)+button*stationConsoleSpacing)*stationMeters]);
  const angle=stationFixtureAngle(counter);
  return [Math.cos(angle),Math.sin(angle),x,z];
}
function drawStationConsole(passage,now,picks=null){
  const {id,counter}=passage;
  const gate=stationGateState(id),side=stationConsoleRight(passage),pose=stationConsoleButtonPose(counter,0);
  if(!picks){
    draw(stationConsoleShell,pose);
    draw(stationConsoleSymbols,pose);
  }
  for(const {button,base,rest,down} of stationConsoleKeys){
    const buttonPose=stationConsoleButtonPose(counter,button);
    const pressed=gate.pressed?.button===button && now-gate.pressed.at<180;
    const mesh=pressed?down:rest;
    if(picks){
      const color=picks.push({console:true,id,direction:button*side})/255;
      draw({...mesh,color:[color,0,0,1]},buttonPose,true);
    }else{
      draw(base,buttonPose);
      draw(mesh,buttonPose,pressed);
      if(pressed)schedule();
    }
  }
}
function pickStationConsoles(now,picks,occluders){
  for(const passage of stationPassages()){
    const {counter}=passage;
    if(!stationHasSwingGate(passage))continue;
    if(occluders){
      const pose=stationFixturePose(counter);
      for(const part of stationCounterMesh(counter.style,counter)){
        if(part.color[3]===1)draw(part,pose);
      }
      draw(stationConsoleShell,stationConsoleButtonPose(counter,0));
    }else drawStationConsole(passage,now,picks);
  }
}

function drawStationFence(id,fence,pose){
  const door=stationFixtureKind(id)==="fenceDoor",length=fence.length;
  const key="fence:"+id;
  let parts=stationFacilityMeshes.get(key);
  if(parts?.lengthValue!==length){
    if(parts)for(const part of [...parts.posts,...parts.rails])gl.deleteBuffer(part.buffer);
    const steel=[.63,.66,.66,1],bright=[.76,.78,.77,1],dark=[.24,.28,.29,1],rubber=[.11,.13,.14,1];
    const half=length/2;
    function tubing(start,end,radius,color,tag){
      const vertices=[];
      appendTube(vertices,start.map(value=>value*stationMeters),end.map(value=>value*stationMeters),radius*stationMeters,true);
      return upload(new Float32Array(vertices),color,tag);
    }
    const posts=[-half,half].flatMap(z=>[
      stationGatePart([-.054,0,z-.054],[.054,.017,z+.054],dark,"柵の固定金具"),
      tubing([0,.012,z],[0,1.03,z],.029,steel,"ステンレスの支柱"),
      tubing([0,1.01,z],[0,1.043,z],.031,bright,"柵の丸型キャップ"),
    ]);
    const from=door?.033:-half+.023,to=door?length-.033:half-.023;
    const floor=door?.12:.078;
    const rails=[
      tubing([0,1.00,from],[0,1.00,to],.021,bright,"柵の手すり"),
      stationGatePart([-.016,.823,from],[.016,.850,to],steel,"柵の上桟"),
      stationGatePart([-.016,floor,from],[.016,floor+.024,to],steel,"柵の下桟"),
    ];
    const bars=Math.max(2,Math.ceil((to-from)/.12));
    for(let index=0;index<=bars;index++){
      const z=from+(to-from)*index/bars;
      const width=index===0 || index===bars?.016:.0095;
      rails.push(stationGatePart([-.014,floor+.014,z-width],[.014,.842,z+width],steel,"柵の縦桟"));
    }
    if(door){
      rails.push(
        stationGatePart([-.036,.803,to-.144],[.036,.845,to-.025],dark,"柵の扉の取っ手"),
        stationGatePart([-.024,.57,to-.34],[.024,.755,to-.078],bright,"柵の扉の案内板"),
        stationGatePart([-.027,.712,to-.326],[.027,.74,to-.092],[.19,.40,.37,1],"柵の扉の案内板の帯")
      );
      for(const z of [to-.10,Math.max(.16,to-.44)]){
        rails.push(stationGatePart([-.026,.067,z-.021],[.026,.131,z+.021],dark,"柵の扉のキャスタ金具"),
          tubing([-.022,.042,z],[.022,.042,z],.041,rubber,"柵の扉の車輪"));
      }
    }
    parts={posts,rails,lengthValue:length};
    stationFacilityMeshes.set(key,parts);
  }
  for(const mesh of parts.posts)draw(mesh,pose);
  const leafPose=door?stationFenceDoorPose(id,fence):pose;
  for(const mesh of parts.rails)draw(mesh,leafPose);
}

function drawBoothPassageSigns(edge,counter){
  const {half}=glassBoothSize(counter);
  const key="glass-passage-sign:"+half;
  let parts=stationFacilityMeshes.get(key);
  if(!parts){
    const distance=half+.008;
    parts=stationBlockMeshes([[[distance,2.296,-.644],[distance+.035,2.692,.644],[.14,.16,.17,1]]],"自動ドア上部案内");
    const label=stationGateLabel("staffed",distance+.036,2.315,2.675,-.62,.62);
    if(label.artwork)parts.push({...label.mesh,plate:label.artwork});
    stationFacilityMeshes.set(key,parts);
  }
  for(const side of [-1,1])for(const part of parts)
    draw(part,[side,0,edge.x,edge.z],!!part.plate,1,part.plate);
}
function drawStaffedPassageSign(edge){
  const height=byId("station-environment").value==="interior" && stationInterior?stationInterior.height/stationMeters:3.44;
  let parts=stationFacilityMeshes.get("staffed-sign");
  if(parts?.height!==height){
    if(parts)for(const mesh of parts)gl.deleteBuffer(mesh.buffer);
    const steel=[.18,.2,.22,1];
    parts=stationBlockMeshes([[[-.073,2.21,-.63],[.073,2.61,.63],steel],
      ...[-.42,.42].map(z=>[[-.017,2.61,z-.018],[.017,height,z+.018],steel])],"有人通路案内");
    for(const face of [-1,1]){
      const label=stationGateLabel("staffed",face*.075,2.235,2.59,-.606,.606);
      if(label.artwork)parts.push({...label.mesh,plate:label.artwork});
    }
    parts.height=height;
    stationFacilityMeshes.set("staffed-sign",parts);
  }
  for(const part of parts)draw(part,[1,0,edge.x,edge.z],!!part.plate,1,part.plate);
}
function drawStationPassage(time,passages){
  if(!passages.length)return;
  const meshes=stationPassageMesh();
  for(const passage of passages){
    const {id,edge}=passage;
    draw(meshes.floor,[1,0,edge.x,edge.z]);
    if(passage.counter.style==="glass")drawBoothPassageSigns(edge,passage.counter);
    else drawStaffedPassageSign(edge);
    if(!stationHasSwingGate(passage))continue;
    const gate=stationGateState(id);
    for(const hand of [-1,1]){
      const z=stationHingeZ(edge,hand);
      const housing=stationGateHousing(hand),housingPose=[1,0,edge.x,z];
      for(const part of housing.parts)draw(part,housingPose);
      for(const {mesh,artwork} of housing.labels)draw(mesh,housingPose,false,1,artwork);
      const pose=stationGateLeafPose(edge,hand,gate);
      draw(meshes.leaf,pose);
      for(const {mesh,artwork} of meshes.labels)draw(mesh,pose,false,1,artwork);
    }
    drawStationConsole(passage,time);
  }
}

function stationViewPlanes(matrix){
  // Row 4 ± each clip-space axis. Keep planes in world coordinates.
  return [0,1,2].flatMap(axis=>[-1,1].map(sign=>{
    const [x,y,z,offset]=[0,4,8,12].map(index=>matrix[index+3]+sign*matrix[index+axis]);
    return {x,y,z,offset,scale:Math.hypot(x,y,z)};
  }));
}

// The shaft above and below the concourse is outside the visible floor.
// Cabin occupants still board and alight in the doorway at floor level.
function inLiftShaft(p){
  return p?.liftPosition==="car" && Math.abs(p.sceneLift)>0;
}
function stationTravelerVisible(planes,p,x,z){
  const center=p.height*.50+(p.sceneLift??0),radius=p.height+.85*stationMeters;
  return planes.every(plane=>plane.x*x+plane.y*center+plane.z*z+plane.offset>=-radius*plane.scale);
}

function drawStation(time,cameraMatrix,eye){
  stationRenderEye=eye;
  pruneStationPassengerMeshes(time);
  const passages=stationPassages();
  drawStationPassage(time,passages);
  const glass=[];
  if(!stationFixtures.board)byId("station-monitor-surface").hidden=true;
  drawStationRoomDoors(glass);
  for(const [id,item] of Object.entries(stationFixtures)){
    const kind=stationFixtureKind(id),pose=stationFixturePose(item);
    if(kind==="board"){
      for(const part of stationBoardMesh(item.height,item.pitch)){
        if(part.color[3]<1)glass.push({part,pose});
        else draw(part,pose);
      }
      if(observedEg7000Monitor)drawEg7000BoardKeys(pose);
      drawStationMonitor(item,pose,cameraMatrix,eye);
      const screen=(rise,z)=>stationFixturePoint(item,stationMonitorPoint(0,rise,z,item.height,item.pitch));
      offerSceneAction(cameraMatrix,id,"監視盤",screen(stationMonitorRise/2,0),()=>byId("monitor-open").click(),
        [0,stationMonitorRise].flatMap(y=>[-1,1].map(side=>screen(y,side*stationMonitorFace.halfWidth))));
    }else if(kind==="counter"){
      for(const part of stationCounterMesh(item.style,item)){
        if(part.officeRoof && eye[1]>2.70*stationMeters)continue;
        if(part.color[3]<1)glass.push({part,pose});
        else draw(part,pose,!!part.plate,1,part.plate);
      }
      for(let index=0;index<stationClerkCount(item);index++){
        const clerk=stationStaff.get(staffIdForCounter(id,index));
        if(clerk && !clerk.portalJourney?.edgeReturnAt)drawPassenger(stationStaffPausedAt??time,false,clerk,0);
      }
    }else if(kind==="settlement"){
      drawSettlement(id,item,cameraMatrix,time);
    }else if(isStationPortal(kind)){
      for(const part of stationPortalMesh(kind,item.level,stationDescendingGuards(id,item))){
        if(part.color[3]<1)glass.push({part,pose});else draw(part,pose);
      }
      if(kind==="escalator")drawStationEscalatorSteps(item,time);
      if(kind==="elevator")drawStationLiftDoors(id,item,stationTime??time);
    }else if(isStationFence(kind)){
      drawStationFence(id,item,pose);
      if(kind==="fenceDoor"){
        const actor=stationPlayer??(passenger?.manual?passenger:null);
        const position=actor?stationPassengerScenePoint(actor):null;
        const handle=stationFenceHandle(id,item);
        if(!position || Math.hypot(position.x-handle[0],position.z-handle[2])<=.76*stationMeters){
          const [cos,sin,x,z]=stationFenceDoorPose(id,item), length=item.length*stationMeters;
          const hinge=(h,along)=>[x+sin*along,h*stationMeters,z+cos*along];
          offerSceneAction(cameraMatrix,id,"柵の扉",handle,()=>toggleStationFenceDoor(id,actor),
            [.12,1.03].flatMap(h=>[0,length].map(along=>hinge(h,along))));
        }
      }
    }else{
      const staff=stationStaff.get(id);
      if(!staff?.portalJourney?.edgeReturnAt && !inLiftShaft(staff))drawPassenger(stationStaffPausedAt??time,false,staff,0);
    }
  }
  const viewPlanes=replay.frame?null:stationViewPlanes(cameraMatrix);
  const shadows=byId("station-environment").value==="interior"?[]:null;
  if(shadows)for(const staff of stationStaff.values())if(!inLiftShaft(staff))appendStationShadow(shadows,staff.x,staff.z,staff);
  for(const station of stationTraffic.values()){
    const offset=station.lane.offset;
    for(const line of [station.actors,station.queues.tx,station.queues.rx])for(const actor of line){
      const {x,z}=gateLocalPoint(station.lane,actor.x,actor.z);
      if(viewPlanes && !stationTravelerVisible(viewPlanes,actor,x,z))continue;
      if(shadows)appendStationShadow(shadows,x,z,actor);
      if(actor.walletSide)withStationLane(station,()=>drawPassenger(time,false,actor,offset,gateX(station.lane),station.lane),actor);
      else drawPassenger(time,false,actor,offset,gateX(station.lane),station.lane);
      drawStationBaggage(actor,offset,gateX(station.lane),station.lane);
    }
  }
  for(const {p} of stationDestinations){
    if(inLiftShaft(p) || (viewPlanes && !stationTravelerVisible(viewPlanes,p,p.x,p.z)))continue;
    if(shadows)appendStationShadow(shadows,p.x,p.z,p);
    drawPassenger(time,false,p,0);
    drawStationBaggage(p,0);
  }
  if(shadows?.length){
    updateMesh(concourseShadows,shadows);
    glass.unshift({part:concourseShadows,pose:fixedPose});
  }
  if(glass.length){
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    for(const {part,pose} of glass)draw(part,pose);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
}

const stationClerk={height:168/cabinetLengthCm,posture:"upright",clothing:"denim",uniform:true,reader:[0,0,0],z:0,
  walk:0,cardAt:null,cardUpAt:null,hideMedia:true};

function drawStationBeams(){
  for(const station of stationTraffic.values()){
    const showThrough=!!replay.frame||showSensorBeams("through");
    const showReflective=!!replay.frame||showSensorBeams("reflective");
    if(!showThrough && !showReflective)continue;
    if(!station.meshes)station.meshes=Object.fromEntries(Object.keys(opticalMeshes).map(key=>
      [key,upload(new Float32Array(),opticalMeshes[key].color,opticalMeshes[key].tag)]));
    if(station.drawnSample!==station.lastSample || station.showThrough!==showThrough || station.showReflective!==showReflective){
      Object.assign(station,{drawnSample:station.lastSample,showThrough,showReflective});
      const vertices=emptyOpticalVertices();
      if(showThrough)appendThroughRays(vertices,station.rays);
      if(showReflective)for(const beam of station.reflective){
        const reading=station.reflection.get(beam.id);
        if(!reading)continue;
        appendReflectiveRays(vertices,beam,reading);
      }
      for(const [name,mesh] of Object.entries(station.meshes))updateMesh(mesh,vertices[name]);
    }
    for(const mesh of Object.values(station.meshes))drawSensorBeam(mesh,gateRenderPose(station.lane,gatePose(station.lane)));
  }
}

const stationStaffMayReset=()=>stationStaffPausedAt==null && byId("station-reset-policy").value!=="prohibited";

function toggleStationStaffPause(){
  const now=stationTime??performance.now();
  if(stationStaffPausedAt==null){
    stationStaffPausedAt=now;
    releaseStationWitness();
    byId("station-speech").hidden=true;
  }else{
    const elapsed=now-stationStaffPausedAt;
    const delay=(record,fields)=>{
      if(!record)return;
      for(const field of fields)if(Number.isFinite(record[field]))record[field]+=elapsed;
    };
    for(const staff of stationStaff.values()){
      delay(staff,["returnSince","patrolAt","stayAtPostUntil"]);
      delay(staff.job,["deadline","until","at","checkAt","touchAt","visibilityAt","obscuredAt","calledAt"]);
      delay(staff.job?.incident,["pursuitUntil","retryAt"]);
      delay(staff.crossing,["retryAt","deadline","phaseAt"]);
      delay(staff.portalJourney,["edgeReturnAt"]);
      delay(staff.portalJourney?.portalTrip,["at"]);
      delay(staff.portalJourney?.portalTrip?.escalator,["at"]);
      delay(staff.stationUtterance,["at","until"]);
      delay(staff.consolePress,["until"]);
    }
    stationStaffPausedAt=null;
  }
  const paused=stationStaffPausedAt!=null,button=byId("station-staff-pause");
  button.setAttribute("aria-pressed",String(paused));
  button.textContent=paused?"駅員の動作を再開":"駅員の動作を一時停止";
  schedule();
}

function setupStation(){
  byId("station-environment").addEventListener("change",()=>schedule());
  setupStationExtras();
  byId("station-staff-pause").addEventListener("click",toggleStationStaffPause);
  for(const id of ["station-staff-uniform","station-season"])byId(id).addEventListener("change",()=>{
    updateStationProfile();
    for(const staff of stationStaff.values())staff.uniformStyle=stationStaffUniformFor(staff);
    schedule();
  });
  if(stationUseShinkansen){
    if(!stationCustomSettings){
      byId("station-ticket-rate").value="46";
      byId("station-pass-rate").value=shinkansenOperator==="east"?"68":"88";
      byId("station-error-rate").value="2.0";
    }
    byId("gate-type-transfer-option").textContent="乗換改札（在来線⇔新幹線）";
    byId("station-ic-share-label").textContent=shinkansenOperator==="east"?"ICのうち新幹線eチケット（%）":"ICのうちEX予約（%）";
    byId("station-ex-scenario").hidden=shinkansenOperator!=="central";
    byId("station-ex-forgotten-scenario").hidden=shinkansenOperator!=="central";
    byId("station-four-scenario").hidden=false;
    byId("station-ex-totals").hidden=shinkansenOperator!=="central";
  }
  for(const id of ["station-clock","station-day","station-clock-time"]){
    byId(id).addEventListener("change",()=>{updateStationProfile();updateStationStatus();schedule();});
  }
  for(const [i] of stationTravelPurposes.entries()){
    byId("station-share-"+i).addEventListener("input",()=>{
      byId("station-mix-enabled").checked=true;
      updateStationProfile();
    });
  }
  byId("station-mix-enabled").addEventListener("change",()=>updateStationProfile());
  byId("credit-add").addEventListener("click",()=>{
    const lane=selectedLane(),side=byId("credit-direction").value==="rx"?"rx":"tx";
    const status=byId("credit-note");
    if(!stationLaneDirection(lane,side) || !lane.fare || lane.reset || lane.pendingMode!=null){
      status.textContent="対象通路の運転方向と稼働状態を確認してください。";
      return;
    }
    const state=lane.fare;
    if(state.errorKind || state.read || pendingUnfinished(state) || state.credits.length && state.side!==side){
      status.textContent="処理中・エラー中・逆方向の正券があるときは追加できません。";
      return;
    }
    const now=stationTraffic.size?stationTime??performance.now():performance.now();
    addFareRight(state);
    state.side=side;
    markFareSurplus(state);
    const tracking=stationTraffic.get(lane.id)?.passage??(lane===activeLane()?passage:null);
    updateFareOccupancy(state,now,!!tracking?.side);
    status.textContent=laneNumber(lane)+"号機　"+stationSideLabel(side)+"からの正券　計"+state.credits.length+"件";
    logEvent("通過テスト",status.textContent,{side});
    if(lane===activeLane()){applyStandby();updateCreditDisplay();}
    schedule();
  });
  const editStationProfile=()=>{
    byId("station-clock").value="custom";
    updateStationProfile(readStationProfile(),true);
    updateStationStatus();
    schedule();
  };
  for(const id of stationProfileControls){
    byId(id).addEventListener("input",editStationProfile);
    byId(id).addEventListener("change",editStationProfile);
  }
  byId("station-gate-type").addEventListener("change",()=>{
    updateStationGateType();
    updateCardDisplay();
    updateStationProfile();
    updateStationStatus();
    schedule();
  });
  updateStationGateType();
  updateStationProfile();
  stationCustomSettings??=stationProfileControls.map(id=>byId(id).value);
  const resetPolicy=byId("station-reset-policy");
  resetPolicy.addEventListener("change",()=>{
    try{localStorage.setItem(stationResetPolicyKey,resetPolicy.value);}catch{}
    schedule();
  });
  window.addEventListener("storage",event=>{
    if(event.key!==stationResetPolicyKey)return;
    resetPolicy.value=event.newValue==="prohibited"?"prohibited":"allowed";
    schedule();
  });
  const crossingPolicy=byId("station-crossing-policy");
  const loadCrossingPolicy=value=>{crossingPolicy.value=["door","push","reset","stay"].includes(value)?value:"auto";};
  const refreshCrossings=()=>{
    for(const staff of stationStaff.values()){
      staff.crossingRetry=null;
      staff.crossingCheckAt=0;
      if(staff.crossing?.phase==="approach")endStationStaffCrossing(staff);
    }
    schedule();
  };
  crossingPolicy.addEventListener("change",()=>{
    try{localStorage.setItem(stationCrossingPolicyKey,crossingPolicy.value);}catch{}
    refreshCrossings();
  });
  window.addEventListener("storage",event=>{
    if(event.key!==stationCrossingPolicyKey)return;
    loadCrossingPolicy(event.newValue);
    refreshCrossings();
  });
  byId("station-start").addEventListener("click",startStation);
  byId("station-wave-now").addEventListener("click",()=>enqueueStationWave());
  for(const id of ["station-wave-enabled","station-wave-interval"])
    byId(id).addEventListener("change",()=>{stationNextWaveAt=null;});
  byId("station-respawn").addEventListener("click",resumeStationPlayer);
  byId("station-stop").addEventListener("click",stopStationInflux);
  byId("station-finish").addEventListener("click",finishStation);
  byId("station-add-scenario").addEventListener("click",addStationScenario);
  byId("station-traveler-link").addEventListener("click",()=>{
    showSettingsPage("run");
    byId("passenger-entry").focus();
  });
  setupStationLayout();
  updateStationStatus();
}
