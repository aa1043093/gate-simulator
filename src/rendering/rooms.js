// The walkable room is modelled in desk coordinates. Glazing is submitted
// after opaque objects so the clerk and travellers remain visible through it.
function stationGlassBoothMesh(item){
  const {back,front,half,opening,aisle,wall,ratio,deskHalf}=glassBoothSize(item);
  const alloy=[.63,.65,.64,1],trim=[.29,.33,.34,1],ink=[.09,.13,.15,1];
  const oak=[.76,.55,.34,1],grain=[.57,.39,.23,1],stone=[.85,.82,.74,1];
  const glass=[.61,.77,.79,.098],light=[1,.976,.84,1],paper=[.97,.97,.94,1];
  const green=[.016,.44,.34,1],blue=[.09,.32,.52,1],umber=[.295,.15,.125,1];
  const blocks=[],roof=[];
  const box=(x,X,y,Y,z,Z,color)=>blocks.push([[x,y,z],[X,Y,Z],color]);
  // Fascia, plinth, side panes and cladding behind the service desk.
  for(const [a,b] of [[back,back+.085],[front-wall,front]]){
    box(a,b,0,.135,-half,half,alloy);
    box(a,b,.135,2.21,-half,half,a===back?stone:glass);
    box(a,b,2.21,2.27,-half,half,trim);
    box(a,b,2.27,2.72,-half,half,umber);
    box(a-.006,b+.006,2.72,2.75,-half,half,alloy);
  }
  for(const z of [-1.28,-.63,.63,1.28].map(z=>z*ratio))box(front-.09,front+.004,.13,2.22,z-.019,z+.019,alloy);
  box(front-.09,front+.004,1.01,1.026,-half,half,trim);
  box(front-.09,front+.004,1.035,1.047,-half,half,light);
  for(const hand of [-1,1]){
    const a=hand*half,b=a-hand*.10,z=Math.min(a,b),Z=Math.max(a,b);
    const stripe=(x,X,y,Y,color)=>box(x,X,y,Y,z,Z,color);
    for(const [low,high] of [[back,aisle-opening/2],[aisle+opening/2,front]]){
      stripe(low,high,0,.13,alloy);
      box(low,high,.13,2.21,z+.037,Z-.037,glass);
      stripe(low,high,1.02,1.038,trim);
      stripe(low,high,1.04,1.056,light);
    }
    for(const x of [back+.04,-.59,aisle-opening/2-.035,aisle+opening/2+.035,front-.04])
      stripe(x-.038,x+.038,0,2.26,alloy);
    stripe(back,front,2.19,2.27,trim);
    stripe(back,front,2.27,2.72,umber);
    stripe(back,front,2.72,2.75,alloy);
    box(aisle-opening/2-.11,aisle+opening/2+.11,2.083,2.22,z-.08,Z+.08,alloy);
    box(aisle-.125,aisle+.125,2.115,2.173,z-.096,Z+.096,ink);
    stripe(aisle-opening/2,aisle+opening/2,.001,.009,trim);
    // Illuminated task lighting and cabinet behind the clerk.
    const span=(l,r)=>hand>0?[l*ratio,r*ratio]:[-r*ratio,-l*ratio];
    box(back+.085,back+.268,.09,.82,...span(.12,1.82),stone);
    for(const k of [.14,.55,.96,1.37]){
      box(back+.267,back+.273,.095,.806,...span(k,k+.008),alloy);
      box(back+.272,back+.286,.69,.71,...span(k+.12,k+.27),trim);
    }
    for(let n=0;n<6;n++){
      const w=1.245+n*.072;
      box(back+.1,back+.264,.86,1.11+.02*(n%3),...span(w,w+.066),[blue,stone,trim][n%3]);
      box(back+.264,back+.269,.91,1.065,...span(w+.009,w+.056),light);
    }
    box(back+.08,back+.29,.82,.855,...span(.1,1.84),alloy);
    box(back+.09,back+.125,1.08,1.78,...span(.33,1.19),trim);
    box(back+.124,back+.13,1.10,1.76,...span(.35,1.17),paper);
    box(back+.13,back+.134,1.62,1.75,...span(.35,1.17),blue);
    for(let i=0;i<5;i++)box(back+.131,back+.134,1.15+i*.09,1.17+i*.09,...span(.41,.99),trim);
    roof.push([[-.98,2.64,hand*1.18*ratio-.09],[front-.42,2.68,hand*1.18*ratio+.09],light]);
  }
  // Timber counter with inset toe-kick, vertical slats, till, receipt
  // printer, forms, work mat, a privacy screen and task lighting.
  box(-.225,.181,.018,.137,-deskHalf+.02,deskHalf-.02,trim);
  box(-.22,.208,.137,.95,-deskHalf,deskHalf,oak);
  const slats=Math.floor((deskHalf-.03)/.063);
  for(let i=-slats;i<=slats;i++)box(.208,.211,.137,.947,i*.063-.003,i*.063+.003,grain);
  box(.208,.215,.894,.927,-deskHalf,deskHalf,light);
  box(-.24,.24,.953,1,-deskHalf,deskHalf,stone);
  box(.24,.26,.95,.993,-deskHalf,deskHalf,alloy);
  box(-.05,.221,1,1.012,-.30,.28,green);
  box(.04,.175,1.012,1.017,-.20,.01,paper);
  box(.061,.068,1.017,1.022,-.168,-.027,blue);
  // Move the monitor, forms and screen inward with the worktop ends.
  // Their own dimensions and the clear opening of each door stay independent.
  const inset=1.13-deskHalf;
  box(-.19,.08,1,1.034,-.97+inset,-.59+inset,trim);
  box(-.076,-.018,1.032,1.31,-.83+inset,-.73+inset,alloy);
  box(-.068,.001,1.188,1.53,-1.06+inset,-.53+inset,ink);
  box(-.073,-.068,1.21,1.506,-1.033+inset,-.56+inset,blue);
  box(-.11,.15,1,1.173,.31,.52,stone);
  box(-.126,.07,1.17,1.179,.34,.49,ink);
  for(let i=0;i<4;i++)box(-.05,.19,1+.022*i,1.022+.022*i,.55,.55+.22*ratio,i===1?blue:paper);
  box(-.18,.24,1,1.03,1.066-inset,1.109-inset,alloy);
  box(-.17,.235,1.03,1.59,1.073-inset,1.085-inset,glass);
  roof.push([[back,2.68,-half],[front,2.75,half],stone]);
  // Shallow seams distinguish the individual fascia panels.
  for(const h of [-half,half]){
    for(const x of [-1.51,-.58,.35,front-.19])box(x,x+.007,2.276,2.715,h-.004,h+.004,trim);
  }
  const meshes=stationBlockMeshes(blocks,"ガラス張り有人改札");
  for(const part of meshes)if(part.color===alloy)part.finish=1;
  for(const part of stationBlockMeshes(roof,"有人改札天井"))meshes.push({...part,officeRoof:true});
  const label=stationGateLabel("counter",.218,.44,.70,-.48,.48);
  if(label.artwork)meshes.push({...label.mesh,plate:label.artwork});
  return meshes;
}

function stationDoorMesh(door){
  const {slide}=door,width=door.width/stationMeters;
  const key=slide?"booth-automatic-door:"+width.toFixed(2):"office-swing-door";
  if(stationFacilityMeshes.has(key))return stationFacilityMeshes.get(key);
  const alloy=[.58,.62,.62,1],ink=[.12,.15,.16,1],ivory=[.89,.87,.80,1];
  const blocks=[];
  const slab=(d,y,Y,z,Z,paint)=>blocks.push([[-d,y,z],[d,Y,Z],paint]);
  if(slide){
    slab(.012,.105,2.04,0,width,[.57,.76,.80,.112]);
    slab(glassBooth.rail,0,.113,0,width,alloy);
    slab(glassBooth.rail,2.024,2.085,0,width,alloy);
    slab(.025,.11,2.03,0,.038,alloy);
    slab(.025,.11,2.03,width-.045,width,alloy);
    slab(glassBooth.rail,.11,2.03,width-.01,width,ink);
    slab(.019,1.02,1.039,.038,width-.045,ink);
  }else{
    slab(.024,.012,.995,0,width,ivory);
    slab(.024,.995,1.88,0,.124,ivory);
    slab(.024,.995,1.88,width-.124,width,ivory);
    slab(.024,1.88,2.06,0,width,ivory);
    slab(.012,.99,1.88,.124,width-.124,[.32,.51,.60,.41]);
    for(const y of [.99,1.844])slab(.027,y,y+.036,.112,width-.112,alloy);
    for(const z of [.115,width-.146])slab(.027,1,1.86,z,z+.031,alloy);
    slab(.022,1.276,1.31,.14,width-.14,[.08,.24,.45,1]);
    slab(.027,.016,.137,0,width,alloy);
    for(const y of [.16,1.03,1.86])slab(.031,y,y+.106,-.014,.019,alloy);
    slab(.036,.85,1.055,width-.124,width-.064,ink);
    slab(.073,.972,1.001,width-.108,width-.075,alloy);
    for(const d of [-.07,.07])blocks.push([[d-.012,.968,width-.222],[d+.012,1.006,width-.076],alloy]);
  }
  const meshes=stationBlockMeshes(blocks,slide?"有人通路自動ドア":"駅務室外開き扉");
  for(const part of meshes)if(part.color===alloy)part.finish=1;
  if(slide)for(const side of [-1,1]){
    const label=stationGateLabel("automatic",side*.029,1.17,1.376,.205,width-.205);
    if(label.artwork)meshes.push({...label.mesh,plate:label.artwork});
  }
  stationFacilityMeshes.set(key,meshes);
  return meshes;
}

function drawStationRoomDoors(glass){
  for(const door of stationRoomDoors()){
    for(const part of stationDoorMesh(door)){
      if(part.color[3]<1)glass.push({part,pose:door.pose});
      else draw(part,door.pose,!!part.plate,1,part.plate);
    }
  }
}
