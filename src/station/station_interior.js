// Geometry is authored in metres, in the same local frame as station fixtures.
// A single buffer per finish keeps screw heads, seams and trim inexpensive.
function stationBlockMeshes(blocks,tag){
  const groups=new Map();
  for(const [min,max,color] of blocks){
    const key=color.join(",");
    if(!groups.has(key))groups.set(key,{vertices:[],color});
    appendBox(groups.get(key).vertices,{min:min.map(x=>x*stationMeters),max:max.map(x=>x*stationMeters)});
  }
  return Array.from(groups.values(),({vertices,color})=>upload(new Float32Array(vertices),color,tag));
}
const concoursePaint={
  porcelain:[.83,.82,.76,1],steel:[.64,.69,.70,1],slate:[.18,.23,.26,1],
  teal:[.025,.49,.46,1],ochre:[.99,.73,.12,1],ink:[.055,.086,.11,1],
  light:[1,.985,.89,1],blue:[.15,.41,.63,1],wood:[.72,.51,.32,1],
};
function concourseSign(face,transfer){
  const key="hall-"+face+"-"+transfer;
  let texture=stationGateLabelTextures.get(key);
  if(!texture){
    const canvas=document.createElement("canvas");
    canvas.width=1024;canvas.height=192;
    const ctx=canvas.getContext("2d");
    if(typeof ctx?.fillText!=="function" || typeof ctx.roundRect!=="function" || typeof gl.createTexture!=="function")return null;
    const entry=face>0;
    ctx.fillStyle=entry?"#12353e":"#ffd64b";ctx.fillRect(0,0,1024,192);
    ctx.fillStyle=entry?"#13a986":"#171e22";ctx.fillRect(0,0,16,192);
    ctx.fillStyle=entry?"#fffef5":"#151b20";
    ctx.font="bold 125px sans-serif";ctx.fillText("↑",44,138);
    ctx.font="bold 76px sans-serif";
    ctx.fillText(transfer?(entry?"新幹線のりかえ":"在来線のりかえ"):(entry?"中央改札":"中央出口"),202,92);
    ctx.font="35px sans-serif";
    ctx.fillText(transfer?(entry?"Shinkansen Transfer":"Local Lines Transfer"):(entry?"Central Gates":"Central Exit"),206,151);
    ctx.fillRect(830,27,3,138);
    // Direction-specific train / concourse pictograms.
    if(entry){
      ctx.beginPath();ctx.roundRect(880,30,96,109,22);ctx.fill();
      ctx.fillStyle="#12353e";
      ctx.fillRect(890,58,76,42);ctx.fillRect(912,41,32,8);
      for(const x of [900,956]){ctx.beginPath();ctx.arc(x,119,7,0,Math.PI*2);ctx.fill();}
      ctx.fillStyle="#fffef5";ctx.lineWidth=9;ctx.strokeStyle=ctx.fillStyle;
      for(const dir of [-1,1]){ctx.beginPath();ctx.moveTo(928+dir*24,137);ctx.lineTo(928+dir*46,164);ctx.stroke();}
    }else{
      ctx.fillRect(872,32,67,128);ctx.fillStyle="#ffd64b";ctx.fillRect(884,43,56,105);
      ctx.fillStyle="#171e22";ctx.font="bold 92px sans-serif";ctx.fillText("→",901,128);
    }
    texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
    for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    stationGateLabelTextures.set(key,texture);
  }
  const m=stationMeters,z=1.6*m,x=face*.071*m,y=2.53*m,h=.6*m;
  const data=[];
  appendQuad(data,[[x,y,-z],[x,y+h,-z],[x,y+h,z],[x,y,z]],[face,0,0]);
  return {mesh:upload(new Float32Array(data),concoursePaint.light,"改札案内"),
    artwork:{texture,u:[0,0,-face/(2*z),.5],v:[0,-1/h,0,1+y/h]}};
}
let stationInterior=null;
function buildStationInterior(bounds,transfer){
  const {depth,lateral:[left,right]}=bounds,m=stationMeters;
  const d=depth/m,l=left/m,r=right/m;
  const high=Object.entries(stationFixtures).some(([id,item])=>
    ["stairs","escalator"].includes(stationFixtureKind(id)) && item.level!=="below");
  const h=high?5.85:3.95;
  const walls=[],ceiling=[],lights=[],signs=[],floor=[],parts=[];
  const add=(list,min,max,finish)=>list.push([min,max,concoursePaint[finish]]);
  // Side walls are recessed beyond the walking area. The two ends stay open
  // for the existing entry / exit streams, including custom station layouts.
  for(const side of [-1,1]){
    const z=side<0?l:r,wall=[];
    const panel=(a,b,y,t,near,far,paint)=>add(wall,[a,y,z+side*(side<0?far:near)],[b,t,z+side*(side<0?near:far)],paint);
    panel(-d,d,-.03,h,.68,.76,"porcelain");
    panel(-d,d,0,.19,.62,.69,"slate");
    panel(-d,d,2.25,2.38,.625,.68,"teal");
    panel(-d,d,2.40,2.43,.62,.68,"steel");
    const bays=Math.max(2,Math.ceil(2*d/4.6)),pitch=2*d/bays;
    for(let i=0;i<=bays;i++){
      const x=-d+pitch*i;
      panel(x-.19,x+.19,0,h,.018,.68,"porcelain");
      panel(x-.195,x+.195,0,.27,.01,.67,"steel");
      panel(x-.193,x+.193,2.22,2.43,.01,.66,"teal");
      if(i===bays)continue;
      for(let j=1;j<6;j++)panel(x+j*pitch/6-.008,x+j*pitch/6+.008,.19,h,.66,.681,"steel");
      const c=x+pitch/2;
      if(i%3===0 && side>0){
        // A recessed bank of ticket machines. Keep their shells outside the
        // navigation envelope so no decorative counter blocks a real route.
        panel(c-1.26,c+1.26,.03,2.13,.36,.66,"slate");
        panel(c-1.24,c+1.24,1.89,2.11,.33,.36,"teal");
        for(const offset of [-.8,0,.8]){
          const u=c+offset;
          panel(u-.385,u+.385,.06,1.86,.14,.37,"steel");
          panel(u-.35,u+.35,.91,1.62,.09,.15,"ink");
          panel(u-.31,u+.14,1.18,1.55,.084,.1,"light");
          panel(u-.31,u+.14,1.48,1.55,.079,.085,"blue");
          for(let row=0;row<3;row++)for(let col=0;col<4;col++){
            const a=u-.29+col*.11,b=1.21+row*.085;
            panel(a,a+.09,b,b+.06,.076,.085,col===0?"teal":"steel");
          }
          panel(u+.19,u+.29,1.38,1.48,.055,.10,"ochre");
          panel(u+.215,u+.266,1.414,1.443,.049,.06,"ink");
          panel(u-.27,u+.27,.94,1.06,.056,.11,"teal");
          panel(u-.23,u+.23,.97,1.03,.049,.06,"ink");
          panel(u-.35,u+.35,.82,.88,.008,.15,"slate");
          panel(u-.33,u+.33,.23,.77,.125,.14,"porcelain");
        }
      }else if(i%3===0){
        // Coin lockers with two sizes of compartment and recessed locks.
        panel(c-1.18,c+1.18,.02,2.08,.115,.68,"slate");
        for(let col=0;col<6;col++)for(let row=0;row<4;row++){
          const u=c-1.16+col*.39,v=.11+row*.48;
          panel(u,u+.375,v,v+.46,.083,.12,row===3?"blue":"steel");
          panel(u+.04,u+.14,v+.25,v+.3,.062,.087,"ink");
          panel(u+.05,u+.09,v+.26,v+.29,.056,.062,"light");
        }
      }else{
        panel(c-1.18,c+1.18,1.04,2.05,.58,.68,"slate");
        panel(c-1.13,c+1.13,1.09,2,.55,.58,"light");
        for(let j=0;j<3;j++){
          const v=1.27+j*.25;
          panel(c-1,c+1,v,v+.033,.534,.555,["teal","blue","ochre"][j]);
          for(let k=-4;k<=4;k++)panel(c+k*.22-.024,c+k*.22+.024,v-.021,v+.054,.525,.54,"ink");
        }
        for(const a of [-.78,.78])panel(c+a-.045,c+a+.045,.01,.43,.13,.6,"slate");
        for(let j=0;j<5;j++)panel(c-1.15,c+1.15,.43,.49,.07+j*.11,.17+j*.11,"wood");
      }
    }
    add(floor,[-d,-.025,Math.min(z,z+side*.7)],[d,0,Math.max(z,z+side*.7)],"steel");
    walls.push({side,z:z*m,meshes:stationBlockMeshes(wall,"コンコース側壁")});
  }
  // Extend the visible hall past the spawn boundary. No walls or pillars
  // are placed inside the simulated walking surface.
  const ends=[];
  for(const side of [-1,1]){
    const end=[];
    const box=(a,b,y,t,z0,z1,paint)=>add(end,[side*(d+(side>0?a:b)),y,z0],[side*(d+(side>0?b:a)),t,z1],paint);
    box(0,4,-.09,-.008/m,l-.7,r+.7,"steel");
    box(4,4.12,-.1,h,l-.72,r+.72,"porcelain");
    box(3.89,4,0,.17,l-.7,r+.7,"slate");
    box(3.89,4,2.22,2.43,l-.7,r+.7,"teal");
    const count=Math.max(1,Math.round((r-l)/4.8)),pitch=(r-l)/count;
    for(let i=0;i<count;i++){
      const z=l+pitch*(i+.5),w=Math.min(pitch*.41,1.87);
      box(3.85,3.89,-.04,2.55,z-w,z+w,"ink");
      box(3.84,3.85,.02,2.17,z-w+.1,z+w-.1,"slate");
      box(3.80,3.85,2.24,2.46,z-w+.09,z+w-.09,side>0?"ochre":"blue");
      for(const a of [-1,1]){
        const u=z+a*(w-.17);
        box(3.76,3.85,0,2.18,u-.055,u+.055,"steel");
        box(2.75,3.78,.83,.87,u-.04,u+.04,"steel");
        box(2.75,2.8,0,.83,u-.04,u+.04,"steel");
      }
      for(let j=0;j<3;j++)box(2.93+j*.29,3.12+j*.29,0,.011,z-w+.21,z+w-.21,"ochre");
    }
    for(const z of [l-.67,r+.67])box(0,4,0,h,z-.06,z+.06,"porcelain");
    ends.push({side,meshes:stationBlockMeshes(end,"連絡通路")});
  }
  add(ceiling,[-d-4,h,l-.7],[d+4,h+.12,r+.7],"porcelain");
  for(let i=-d;i<d;i+=.61)add(ceiling,[i,h-.018,l-.7],[i+.016,h,r+.7],"steel");
  for(let i=-d+.4;i<d;i+=4.8)add(ceiling,[i,h-.2,l-.7],[i+.22,h,r+.7],"steel");
  for(let z=l+1.1;z<r;z+=2.6)for(let x=-d+.91;x+1.75<d;x+=2.4){
    add(ceiling,[x,h-.25,z],[x+1.75,h-.18,z+.27],"slate");
    for(const a of [.03,.15])add(lights,[x+.04,h-.265,z+a],[x+1.71,h-.25,z+a+.09],"light");
  }
  const groups=new Map();
  for(const lane of layoutLanes.filter(lane=>lane.valid)){
    const pose=gateRenderPose(lane,[1,0,gateX(lane),lane.offset]);
    const key=pose.slice(0,2).map(n=>n.toFixed(4)).join()+":"+Math.round((pose[0]*pose[2]-pose[1]*pose[3])/m*10);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(pose);
  }
  const openings=stationFloorOpenings().map(stationOpeningPlanes),tactile=[],ribs=[];
  for(const poses of groups.values()){
    const [c,s]=poses[0];
    const [x,z]=[2,3].map(axis=>poses.reduce((a,pose)=>a+pose[axis],0)/poses.length);
    const frame=[];
    add(frame,[-.07,2.5,-1.63],[.07,3.16,1.63],"ink");
    for(const a of [-1.12,1.12])add(frame,[-.022,3.16,a],[.022,h,a+.043],"steel");
    signs.push({pose:[c,s,x,z],meshes:stationBlockMeshes(frame,"案内板"),labels:[-1,1].map(face=>concourseSign(face,transfer)).filter(Boolean)});
    const point=(u,v,y)=>[x+(c*u+s*v)*m,y,z+(-s*u+c*v)*m];
    const stripe=(out,u,v,w,b,y)=>{
      const poly=[point(u,v,y),point(u,v+b,y),point(u+w,v+b,y),point(u+w,v,y)];
      if(poly.every(([a,,b])=>Math.abs(a)<depth && b>left && b<right))appendStationFloor(out,poly,openings);
    };
    const span=Math.max(...poses.map(p=>Math.hypot(p[2]-x,p[3]-z)))/m+.55;
    for(const face of [-1,1]){
      const u=face*(.5/m+1.08);
      stripe(tactile,u-.15,-span,.3,2*span,-.003);
      const path=face>0?u+.15:u-3.75;
      stripe(tactile,path,-.15,3.6,.3,-.003);
      for(let i=0;i<4;i++){
        stripe(ribs,u-.121+i*.07,-span,.031,span*2,-.002);
        stripe(ribs,path,-.12+i*.07,3.6,.031,-.002);
      }
    }
  }
  const base=stationBlockMeshes(floor,"壁際");
  for(const [data,paint] of [[tactile,"ochre"],[ribs,"wood"]])if(data.length)base.push(upload(new Float32Array(data),concoursePaint[paint],"誘導ブロック"));
  const roof=stationBlockMeshes(ceiling,"格天井"),lit=stationBlockMeshes(lights,"天井照明");
  parts.push(...ends.flatMap(w=>w.meshes),...base,...roof,...lit,...walls.flatMap(w=>w.meshes),...signs.flatMap(s=>[...s.meshes,...s.labels.map(l=>l.mesh)]));
  return {bounds,transfer,ends,base,roof,lit,walls,signs,parts,height:h*m};
}
function drawStationEnvironment(eye){
  if(byId("station-environment").value!=="interior"){
    for(const floor of floors)draw(floor);
    draw(floorGrid);draw(floorBoundary);
    return;
  }
  const bounds=liveStationWorldBounds(),transfer=stationIsTransfer();
  if(stationInterior?.bounds!==bounds || stationInterior.transfer!==transfer){
    for(const part of stationInterior?.parts??[])gl.deleteBuffer(part.buffer);
    stationInterior=buildStationInterior(bounds,transfer);
  }
  const {base,roof,lit,walls,signs,height}=stationInterior;
  const stone=transfer && stationUseShinkansen;
  const finishes=[[.80,.79,.74,1],stone?[.205,.226,.243,1]:[.68,.72,.71,1],[.54,.35,.28,1]];
  for(const [i,mesh] of floors.entries())draw({...mesh,color:finishes[i],finish:stone && i===1?3:2});
  for(const mesh of base)draw(mesh);
  for(const {side,meshes} of stationInterior.ends)if(eye[0]*side<bounds.depth)for(const mesh of meshes)draw(mesh);
  for(const {side,z,meshes} of walls)if((eye[2]-z)*side<0)for(const mesh of meshes)draw(mesh);
  if(eye[1]>=height-.28*stationMeters)return;
  for(const part of roof)draw(part);
  for(const part of lit)draw(part,fixedPose,true);
  for(const {pose,meshes,labels} of signs){
    for(const mesh of meshes)draw(mesh,pose);
    for(const {mesh,artwork} of labels)draw(mesh,pose,true,1,artwork);
  }
}

// One translucent draw for the visible crowd. Skip the open stairwells.
const concourseShadows=upload(new Float32Array(),[.045,.067,.084,.21],"旅客の足元");
function appendStationShadow(out,x,z,p){
  if(p.portalJourney || p.sceneLift)return;
  const width=(p.seated?.37:.23)*stationMeters,depth=width*1.38;
  const heading=p.facing??0,cos=Math.cos(heading),sin=Math.sin(heading);
  const y=-.001,circle=passengerProfileCircles.get(12);
  for(let i=0;i<12;i++){
    const [a,b]=circle[i],[c,d]=circle[(i+1)%12];
    const ax=width*a,az=depth*b,bx=width*c,bz=depth*d;
    out.push(x,y,z,0,1,0,x+cos*bx+sin*bz,y,z-sin*bx+cos*bz,0,1,0,
      x+cos*ax+sin*az,y,z-sin*ax+cos*az,0,1,0);
  }
}
