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
    canvas.width=1024;canvas.height=256;
    const ctx=canvas.getContext("2d");
    if(typeof ctx?.fillText!=="function" || typeof ctx.roundRect!=="function" || typeof gl.createTexture!=="function")return null;
    ctx.scale(1,canvas.height/192);
    const entry=face>0;
    const central=shinkansenOperator==="central";
    const panel=central?"#123e80":"#007b46";
    ctx.fillStyle=entry?panel:"#ffda35";ctx.fillRect(0,0,1024,192);
    ctx.fillStyle=entry?(central?"#f5801d":"#b9db44"):"#171e22";ctx.fillRect(0,0,1024,12);
    ctx.fillStyle=entry?"#fffef5":"#151b20";
    ctx.font="bold 125px sans-serif";ctx.fillText("↑",44,138);
    ctx.font="bold 71px sans-serif";
    const train=central?"東海道・山陽新幹線":stationUseShinkansen?"東北・上越・北陸新幹線":"JR線";
    const heading=transfer?(entry?train+"のりかえ口":stationUseShinkansen?"在来線のりかえ口":"他社線のりかえ口"):(entry?train+" 改札口":"中央出口");
    ctx.fillText(heading,195,98,615);
    ctx.font="35px sans-serif";
    const line=central?"Tokaido / Sanyo Shinkansen":stationUseShinkansen?"Tohoku / Joetsu / Hokuriku Shinkansen":"JR Lines";
    ctx.fillText(transfer?(entry?line+" Transfer":stationUseShinkansen?"Transfer to JR Lines":"Transfer to Other Lines"):(entry?line+" Gates":"Central Exit"),199,155,610);
    ctx.fillRect(830,27,3,138);
    // Direction-specific train / concourse pictograms.
    if(entry){
      ctx.beginPath();ctx.roundRect(880,30,96,109,22);ctx.fill();
      ctx.fillStyle=panel;
      ctx.fillRect(890,58,76,42);ctx.fillRect(912,41,32,8);
      for(const x of [900,956]){ctx.beginPath();ctx.arc(x,119,7,0,Math.PI*2);ctx.fill();}
      ctx.fillStyle="#fffef5";ctx.lineWidth=9;ctx.strokeStyle=ctx.fillStyle;
      for(const dir of [-1,1]){ctx.beginPath();ctx.moveTo(928+dir*24,137);ctx.lineTo(928+dir*46,164);ctx.stroke();}
    }else{
      ctx.fillRect(872,32,67,128);ctx.fillStyle="#ffd64b";ctx.fillRect(884,43,56,105);
      ctx.fillStyle="#171e22";ctx.font="bold 92px sans-serif";ctx.fillText("→",901,128);
    }
    texture=stationSignTexture(canvas);
    stationGateLabelTextures.set(key,texture);
  }
  const m=stationMeters,z=1.6*m,x=face*.071*m,y=2.53*m,h=.6*m;
  const data=[];
  appendQuad(data,[[x,y,-z],[x,y+h,-z],[x,y+h,z],[x,y,z]],[face,0,0]);
  return {mesh:upload(new Float32Array(data),concoursePaint.light,"改札案内"),
    artwork:{texture,u:[0,0,-face/(2*z),.5],v:[0,-1/h,0,1+y/h]}};
}
const stationSurfaces={
  ivory:[[.85,.84,.79,1],2],slate:[[.25,.27,.29,1],3],
  sand:[[.78,.70,.57,1],4],check:[[.76,.77,.76,1],5],
};
function decodeStationDecor(input){
  if(input==null)return {surface:"auto",surfaceInside:"auto",ceiling:null,paving:"auto",paths:[]};
  const {surface,surfaceInside=surface,ceiling,paving,paths}=input;
  if([surface,surfaceInside].some(key=>key!=="auto" && !Object.hasOwn(stationSurfaces,key)) ||
     ceiling!==null && (!Number.isFinite(ceiling) || ceiling<3.5 || ceiling>18) ||
     !["auto","custom","none"].includes(paving) || !Array.isArray(paths) || paths.length>512 ||
     !paths.every(p=>Array.isArray(p) && p.length===4 && p.every(v=>Number.isFinite(v) && Math.abs(v)<500)))
    settingsFailed("駅レイアウト");
  return {surface,surfaceInside,ceiling,paving,paths:paths.map(p=>[...p])};
}
let stationDecor=decodeStationDecor(),stationInterior=null;
function stationSignGroups(lanes){
  const groups=new Map();
  for(const lane of lanes){
    if(!lane.valid)continue;
    const pose=gateRenderPose(lane,gatePose(lane));
    const key=pose.slice(0,2).map(n=>n.toFixed(4)).join()+":"+Math.round((pose[0]*pose[2]-pose[1]*pose[3])/stationMeters*10);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(pose);
  }
  return Array.from(groups.values(),poses=>{
    const [c,s]=poses[0];
    const [x,z]=[2,3].map(axis=>poses.reduce((a,pose)=>a+pose[axis],0)/poses.length);
    return {c,s,x,z,span:Math.max(...poses.map(p=>Math.hypot(p[2]-x,p[3]-z)))+.55*stationMeters};
  });
}
// The automatic plan and the mesh use the same centrelines. Custom marks
// stay fixed in world coordinates when the bank of gates is rotated.
function stationPavingPaths(decor,interior,lanes,frame,fixtures=stationFixtures){
  if(decor.paving==="none")return [];
  if(decor.paving==="custom")return decor.paths.map(([x,z,a,b])=>{
    const p=layoutFramePoint(frame,x,z,true),q=layoutFramePoint(frame,a,b,true);
    return [p.x,p.z,q.x,q.z];
  });
  if(!interior)return [];
  const paths=[];
  for(const {c,s,x,z,span} of stationSignGroups(lanes)){
    const point=(u,v)=>[x+c*u+s*v,z-s*u+c*v];
    for(const face of [-1,1]){
      const u=face*(.5+1.08*stationMeters);
      paths.push([...point(u,-span),...point(u,span)],
        [...point(u,0),...point(u+face*3.75*stationMeters,0)],[...point(u,0),...point(u,0)]);
    }
  }
  // The threshold is a decision point. A manual paving plan overrides
  // these links just as it does the main bank of gates.
  const crosswalks=paths.filter(([x,z,a,b])=>Math.abs(z-b)>Math.abs(x-a));
  for(const [,room] of stationCounters(fixtures)){
    if(room.style!=="glass")continue;
    const edge=stationCounterEdge(room),{half}=glassBoothSize(room);
    for(const side of [-1,1]){
      const x=edge.x+side*(half+.44)*stationMeters,z=edge.z;
      const choices=crosswalks.flatMap(([u,v,a,b])=>[[u,v],[a,b]])
        .filter(([u])=>side*(u-edge.x)>0)
        .sort(([a,b],[c,d])=>Math.hypot(x-a,z-b)-Math.hypot(x-c,z-d));
      const target=choices[0];
      if(target && Math.hypot(target[0]-x,target[1]-z)<2.2*stationMeters){
        const [u,v]=target;
        paths.push([x,z,x,v],[x,v,u,v],[x,v,x,v]);
      }
      paths.push([x,z,x,z]);
    }
  }
  return paths;
}
let stationPaving=null;
function drawStationPaving(bounds,interior){
  if(stationPaving?.bounds!==bounds || stationPaving.decor!==stationDecor || stationPaving.interior!==interior){
    for(const part of stationPaving?.parts??[])gl.deleteBuffer(part.buffer);
    const parts=[],base=[],ribs=[],m=stationMeters;
    const openings=stationFloorOpenings().map(stationOpeningPlanes);
    const {depth,lateral:[left,right]}=bounds;
    const planes=[p=>depth-p[0],p=>depth+p[0],p=>p[2]-left,p=>right-p[2]];
    for(const [x,z,a,b] of stationPavingPaths(stationDecor,interior,layoutLanes,layoutFrame(layoutProject))){
      const len=Math.hypot(a-x,b-z),dot=len<.001;
      const c=dot?1:(a-x)/len,s=dot?0:(b-z)/len;
      const emit=(out,points,y)=>{
        let poly=points.map(([u,v])=>[x+c*u-s*v,y,z+s*u+c*v]);
        for(const plane of planes)poly=clipStationFloor(poly,plane,1);
        if(poly.length>2)appendStationFloor(out,poly,openings);
      };
      const w=.15*m;
      const strip=(out,u,end,v,r,y)=>emit(out,[[u,v-r],[u,v+r],[end,v+r],[end,v-r]],y);
      strip(base,dot?-w:0,dot?w:len,0,w,dot?-.0025:-.004);
      if(dot){
        for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){
          const points=[];
          for(let k=0;k<8;k++){
            const t=-k*Math.PI/4;
            points.push([(.055*i+.013*Math.cos(t))*m,(.055*j+.013*Math.sin(t))*m]);
          }
          emit(ribs,points,-.0018);
        }
      }else for(const side of [-3,-1,1,3])strip(ribs,0,len,side*.035*m,.014*m,-.0031);
    }
    for(const [data,color] of [[base,[1,.73,.05,1]],[ribs,[.86,.52,.025,1]]])
      if(data.length)parts.push(upload(new Float32Array(data),color,"点字ブロック"));
    stationPaving={bounds,decor:stationDecor,interior,parts};
  }
  for(const part of stationPaving.parts)draw(part);
}
function buildStationInterior(bounds,transfer){
  const {depth,lateral:[left,right]}=bounds,m=stationMeters;
  const d=depth/m,l=left/m,r=right/m;
  const high=Object.entries(stationFixtures).some(([id,item])=>
    ["stairs","escalator"].includes(stationFixtureKind(id)) && item.level!=="below");
  const h=stationDecor.ceiling??(high?5.85:3.95);
  const walls=[],ceiling=[],lights=[],signs=[],floor=[],parts=[];
  const lightGrid=new Float32Array([-d+1.785,l+1.235,h-.265,1]);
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
          // Reader, help button, inlets and separate change trays.
          panel(u+.19,u+.335,1.43,1.54,.067,.11,"blue");
          panel(u+.205,u+.32,1.457,1.523,.056,.069,"ink");
          panel(u+.243,u+.31,1.342,1.392,.052,.11,"ochre");
          for(const [a,b,paint] of [[-.30,-.13,"ochre"],[-.12,.07,"teal"],[.185,.321,"steel"]]){
            panel(u+a,u+b,1.07,1.154,.061,.115,paint);
            panel(u+a+.013,u+b-.013,1.094,1.138,.05,.065,"ink");
          }
          for(const [a,b] of [[-.28,-.052],[.002,.30]]){
            panel(u+a,u+b,.91,.98,.074,.11,"ink");
            panel(u+a,u+b,.894,.919,.018,.106,"slate");
            panel(u+a,u+b,.917,.929,.008,.024,"steel");
          }
          panel(u-.35,u+.35,.82,.87,.008,.15,"slate");
          panel(u-.33,u+.33,.23,.77,.125,.14,"porcelain");
        }
      }else if(i%3===0){
        // Lockers with a full-height luggage compartment in the last bay.
        panel(c-1.18,c+1.18,.02,2.31,.115,.68,"slate");
        panel(c-1.17,c+1.17,2.075,2.31,.085,.12,"ink");
        for(let col=0;col<6;col++){
          const u=c-1.17+col*.39;
          let top=2.03;
          for(const height of stationLockerHeights(col)){
            const y=top-.185;
            panel(u+.036,u+.138,y,y+.062,.073,.115,"ink");
            panel(u+.046,u+.077,y+.018,y+.048,.059,.076,"light");
            panel(u+.093,u+.114,y-.065,y+.036,.043,.078,"steel");
            top-=height/1000;
          }
        }
      }else{
        panel(c-1.18,c+1.18,1.04,2.05,.58,.68,"slate");
        panel(c-1.13,c+1.13,1.09,2,.55,.58,"light");
        for(const a of [-.78,.78])panel(c+a-.045,c+a+.045,.01,.43,.13,.6,"slate");
        for(let j=0;j<5;j++)panel(c-1.15,c+1.15,.43,.49,.07+j*.11,.17+j*.11,"wood");
      }
    }
    add(floor,[-d,-.025,Math.min(z,z+side*.7)],[d,0,Math.max(z,z+side*.7)],"steel");
    const guide=stationWallGuides(bounds,side,pitch,-d+pitch/2,bays,z,wall,transfer);
    walls.push({side,z:z*m,guide,meshes:stationBlockMeshes(wall,"コンコース側壁")});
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
  for(let z=lightGrid[1]-.135;z<r;z+=2.6)for(let x=lightGrid[0]-.875;x+1.75<d;x+=2.4){
    add(ceiling,[x,h-.25,z],[x+1.75,h-.18,z+.27],"slate");
    for(const a of [.03,.15])add(lights,[x+.04,h-.265,z+a],[x+1.71,h-.25,z+a+.09],"light");
  }
  for(const {c,s,x,z} of stationSignGroups(layoutLanes)){
    const frame=[];
    add(frame,[-.07,2.5,-1.63],[.07,3.16,1.63],"ink");
    for(const a of [-1.12,1.12])add(frame,[-.022,3.16,a],[.022,h,a+.043],"steel");
    signs.push({pose:[c,s,x,z],meshes:stationBlockMeshes(frame,"案内板"),labels:[-1,1].map(face=>concourseSign(face,transfer)).filter(Boolean)});
  }
  const base=stationBlockMeshes(floor,"壁際");
  if(transfer && stationUseShinkansen && stationDecor.surfaceInside==="auto"){
    // The pale stone continues under the cabinets as far as their end.
    // Clip both finish strips at the same stair openings as the main floor.
    const trim=[],apron=[],openings=stationFloorOpenings().map(stationOpeningPlanes);
    for(const lane of layoutLanes){
      if(!lane.valid)continue;
      const half=(lane.width+cabinetWidth)/2;
      const corner=(x,z)=>{
        const point=gateLocalPoint(lane,x,z);
        return [point.x,-.006,point.z];
      };
      const strip=(data,a,b)=>appendStationFloor(data,
        [corner(a,-half),corner(a,half),corner(b,half),corner(b,-half)],openings);
      strip(apron,-.50-.092*m,0);
      strip(trim,-.50-.22*m,-.50-.092*m);
    }
    if(apron.length)base.push({...upload(new Float32Array(apron),[.805,.787,.744,1],"改札機下の敷石"),finish:2},
      upload(new Float32Array(trim),[.699,.46,.349,1],"敷石の縁"));
  }
  const roof=stationBlockMeshes(ceiling,"格天井"),lit=stationBlockMeshes(lights,"天井照明");
  parts.push(...ends.flatMap(w=>w.meshes),...base,...roof,...lit,...walls.flatMap(w=>[...w.meshes,...(w.guide?.labels??[]).map(l=>l.mesh)]),
    ...signs.flatMap(s=>[...s.meshes,...s.labels.map(l=>l.mesh)]));
  return {bounds,transfer,decor:stationDecor,ends,base,roof,lit,walls,signs,parts,height:h*m,lightGrid};
}
function drawStationEnvironment(eye){
  const interior=byId("station-environment").value==="interior";
  const bounds=liveStationWorldBounds(),transfer=stationIsTransfer();
  if(interior){
    if(stationInterior?.bounds!==bounds || stationInterior.transfer!==transfer || stationInterior.decor!==stationDecor){
      for(const part of stationInterior?.parts??[])gl.deleteBuffer(part.buffer);
      for(const wall of stationInterior?.walls??[])if(wall.guide)releaseReplayTexture(wall.guide.texture);
      stationInterior=buildStationInterior(bounds,transfer);
    }
    gl.uniform4fv(hallLightGrid,stationInterior.lightGrid);
  }else gl.uniform4f(hallLightGrid,0,0,0,0);
  const stone=transfer && stationUseShinkansen;
  const surfaces=[stationDecor.surface,stationDecor.surfaceInside];
  for(const [i,mesh] of floors.entries()){
    const custom=stationSurfaces[surfaces[i]];
    if(custom)draw({...mesh,color:custom[0],finish:custom[1]});
    else if(interior){
      const color=i===0?[.80,.79,.74,1]:stone?[.205,.226,.243,1]:[.68,.72,.71,1];
      draw({...mesh,color,finish:stone && i===1?3:2});
    }else{draw(mesh);draw(floorGrids[i]);}
  }
  if(!interior && surfaces.includes("auto"))draw(floorBoundary);
  drawStationPaving(bounds,interior);
  if(!interior)return;
  const {base,roof,lit,walls,signs,height}=stationInterior;
  for(const mesh of base)draw(mesh);
  for(const {side,meshes} of stationInterior.ends)if(eye[0]*side<bounds.depth)for(const mesh of meshes)draw(mesh);
  for(const {side,z,meshes,guide} of walls)if((eye[2]-z)*side<0){
    for(const mesh of meshes)draw(mesh);
    if(guide)for(const {mesh,artwork} of guide.labels)draw(mesh,fixedPose,true,1,artwork);
  }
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
