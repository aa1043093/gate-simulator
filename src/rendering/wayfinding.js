// Signs share a mipmapped texture per wall, independent of the number of
// bays. Local +x is to the right when facing the wall at negative z.
function stationWallGuides(bounds,side,pitch,first,bays,z,wall,transfer){
  const m=stationMeters,canvas=document.createElement("canvas");
  canvas.width=mobileLayout?1024:2048;
  canvas.height=canvas.width/2;
  const ctx=canvas.getContext("2d");
  if(typeof ctx?.fillText!=="function" || typeof gl.createTexture!=="function")return null;
  const ink="#182931",green=shinkansenOperator==="central"?"#163f7e":"#00745a";
  const text=(label,x,y,size,color=ink,bold=false)=>{
    ctx.fillStyle=color;
    ctx.font=(bold?"bold ":"")+size+"px sans-serif";
    ctx.fillText(label,x,y);
  };
  const fill=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
  const origin=2048/2,boardWidth=2.26,boardHeight=.91,offset=6;
  ctx.scale(canvas.width/2048,canvas.height/1024);
  ctx.save();
  ctx.translate(origin,offset);
  ctx.scale(2048*boardWidth/(960*pitch),1);
  ctx.translate(-480,0);
  fill(-6,-4,972,392,"#f8f8f4");
  fill(-6,-4,972,62,green);
  text("構内案内図",24,42,35,"#fff",true);
  text("Station Map",224,41,25,"#fff");
  text("●",749,40,26,"#fd5547");
  text("現在地",785,40,21,"#fff",true);
  text("You are here",862,40,15,"#fff");

  // Fit the edited concourse to the board at a uniform scale. One side is
  // rotated by 180 degrees, so approaching from the other wall still reads
  // correctly. The position markers are separate, one for each actual bay.
  const {depth,lateral:[left,right]}=bounds,mid=(left+right)/2;
  const scale=Math.min(612/(2*depth),268/(right-left));
  const screen=(x,z)=>[334-side*x*scale,217-side*(z-mid)*scale];
  const polygon=(points,color)=>{
    ctx.fillStyle=color;
    ctx.beginPath();
    for(const [x,z] of points)ctx.lineTo(...screen(x,z));
    ctx.closePath();ctx.fill();
  };
  const gx=334-depth*scale,gy=217-(right-left)*scale/2;
  fill(gx-3,gy-3,depth*2*scale+6,(right-left)*scale+6,"#93a4ac");
  fill(gx,gy,depth*2*scale,(right-left)*scale,"#fae9bc");
  const interior="#d0e6f1";
  const boundary=stationBoundarySections(physicalCabinets,stationFixtures,[left,right]);
  polygon([[-depth,left],...boundary.flatMap(({from,to})=>
    [from,to].map(edge=>[(edge.inside+edge.outside)/2,edge.z])),[-depth,right]],interior);
  const palette={gate:"#213b49",counter:"#007d61",stairs:"#4377a0",escalator:"#4377a0",
    elevator:"#795e98",entrance:"#e4952c",settlement:"#ba5065",fence:"#61686e",fenceDoor:"#919ba0"};
  const mark=({x,z,c,s,halfDepth,halfWidth},kind)=>{
    const a=Math.max(halfDepth,1.15/scale),b=Math.max(halfWidth,1.15/scale);
    polygon([[-a,-b],[a,-b],[a,b],[-a,b]].map(([u,v])=>[x+c*u+s*v,z-s*u+c*v]),palette[kind]);
  };
  for(const cabinet of physicalCabinets)mark(stationCabinetPlacementBox(cabinet),"gate");
  for(const [id,item] of Object.entries(stationFixtures)){
    const kind=stationFixtureKind(id);
    if(!palette[kind])continue;
    for(const box of stationFixturePlacementBoxes(id,item))mark(box,kind);
  }
  const zones=transfer?(stationUseShinkansen?["新幹線","在来線"]:["JR線","他社線"]):["改札内","改札外"];
  const legend=[[interior,zones[0]],["#fae9bc",zones[1]],[palette.gate,"自動改札"],[palette.counter,"有人窓口"],
    [palette.stairs,"階段・エスカレーター"],[palette.elevator,"エレベーター"],[palette.entrance,"出入口"],[palette.settlement,"精算機"]];
  legend.forEach(([color,label],i)=>{
    fill(686,79+i*36,25,22,color);text(label,724,98+i*36,22);
  });
  ctx.restore();
  ctx.save();
  ctx.translate(origin,406);
  const width=side>0?2.46:2.30;
  ctx.scale(2048*width/(1120*pitch),1);
  fill(-570,-4,1140,104,side>0?green:"#285772");
  text(side>0?"きっぷうりば":"コインロッカー",-501,69,59,"#fff",true);
  text(side>0?"Tickets":"Coin Lockers",-44,69,42,"#fff");
  text(side>0?"IC チャージ":"手荷物一時預け",291,64,30,"#fff");

  ctx.restore();
  ctx.translate(origin,516);
  ctx.scale(2048/(1000*pitch),500/(side>0?1000:1920));
  stationWallEquipment(ctx,side,green,fill,text);
  const texture=stationSignTexture(canvas,true),labels=[];
  const board=(type,w,bottom,height,inset,y,rows)=>{
    const data=[],normal=[0,0,-side],z0=z+side*inset;
    for(let i=0;i<bays;i++){
      if((i%3===0)!==type)continue;
      const x=first+i*pitch;
      const point=(a,b)=>[(x+a*w)*m,(bottom+height*b)*m,z0*m];
      appendQuad(data,[point(-.5,0),point(.5,0),point(.5,1),point(-.5,1)],normal);
      if(!type){
        const [u,v]=screen(x*m,z*m);
        const px=x-side*(u/960-.5)*w,py=bottom+height*(1-v/384);
        const pz=z0-side*.006;
        wall.push([[px-.018,py-.018,pz-.002],[px+.018,py+.018,pz+.002],[.98,.15,.10,1]]);
      }
    }
    if(!data.length)return;
    const u=[-side/(pitch*m),0,0,.5+side*first/pitch];
    const v=[0,-rows/(1024*height*m),0,(y+rows*(1+bottom/height))/1024];
    labels.push({mesh:upload(new Float32Array(data),concoursePaint.light,"構内案内"),artwork:{texture,u,v}});
  };
  board(false,boardWidth,1.09,boardHeight,.544,offset,384);
  board(true,width,side>0?1.89:2.085,.22,side>0?.325:.080,406,96);
  if(side>0)board(true,2.40,.86,1,.105,516,500);
  else board(true,2.34,.11,1.92,.106,516,500);
  return {texture,labels};
}

const stationLockerHeights=col=>col===5?[452,528,940]:[466,474,490,490];
// Front panels of the three recessed machines and the locker bank. The
// protruding handles, change trays and card bezels stay in the wall mesh.
function stationWallEquipment(ctx,side,accent,fill,text){
  const white="#f9fcff";
  const metal=ctx.createLinearGradient(0,0,740,0);
  for(const [at,color] of [[0,"#94a1a5"],[.17,"#c6ced1"],[.47,"#d8dfe0"],[.8,"#b6c0c4"],[1,"#8e9aa0"]])metal.addColorStop(at,color);
  if(side<0){
    ctx.translate(-1170,0);
    fill(0,0,2340,1920,"#34434a");
    let number=1;
    for(let col=0;col<6;col++){
      ctx.save();ctx.translate(col*390,0);
      const heights=stationLockerHeights(col);
      let top=0;
      for(const h of heights){
        fill(6,top+6,378,h-12,metal);
        fill(8,top+8,374,5,white);
        fill(16,top+17,355,63,!top?"#285772":"#80939d");
        text(String(number++).padStart(2,"0"),31,top+65,45,white,true);
        fill(257,top+30,93,32,"#ebf0f0");
        for(let v=0;v<4;v++)fill(120,top+h-77+v*13,180,5,"#80929b");
        top+=h;
      }
      ctx.restore();
    }
    return;
  }
  for(let unit=0;unit<3;unit++){
    ctx.save();ctx.translate(-1200+unit*800,0);
    fill(0,0,800,1000,"#27313a");
    fill(16,0,768,1000,metal);
    fill(34,12,732,109,unit===0?accent:"#185586");
    text(unit===0?"指定席券売機":"きっぷ・チャージ",69,85,57,white,true);
    text(["01","02","03"][unit],648,88,63,white,true);
    fill(36,143,728,844,"#222f38");
    fill(238,206,488,396,"#060f16");
    fill(265,225,435,346,"#e5efed");
    fill(265,225,435,67,"#094d82");
    text("ご希望のボタンを押してください",283,266,25,white,true);
    for(const [i,label] of ["乗車券","指定席","自由席","定期券","お受取り","チャージ"].entries()){
      const x=279+(i%2)*205,y=310+Math.floor(i/2)*85;
      fill(x,y,198,70,i%2?"#188663":"#1073a1");
      text(label,x+19,y+48,32,white,true);
    }
    text("きっぷ・カード",338,684,24,white,true);
    text("紙 幣",576,684,26,white,true);
    text("硬 貨",90,686,29,white,true);
    text("IC",109,294,44,"#7ad9ff",true);
    text("呼出",97,570,26,white);
    fill(72,855,656,100,"#56636b");
    fill(106,855,292,18,"#68e2a0");
    fill(452,855,221,18,"#f9bc44");
    ctx.restore();
  }
}
