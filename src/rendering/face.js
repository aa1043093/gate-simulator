function passengerFaceWidth(head,rise){
  const jaw=Math.max(0,-rise);
  return head.rx*(1+(.07*jaw-.22*jaw**2)*head.jaw+.07*Math.max(0,rise));
}
function passengerFaceRelief(x,y){
  const cheeks=.059*Math.exp(-((Math.abs(x)-.49)**2/.034+(y+.17)**2/.095));
  const sockets=.078*Math.exp(-((Math.abs(x)-.33)**2/.031+(y-.112)**2/.028));
  const chin=.113*Math.exp(-(x*x/.08+(y+.71)**2/.029));
  const bridge=.153*Math.exp(-(x*x/.026+(y+.035)**2/.113));
  const tip=.154*Math.exp(-(x*x/.025+(y+.222)**2/.010));
  const muzzle=.036*Math.exp(-(x*x/.12+(y+.43)**2/.058));
  return cheeks-sockets+chin+bridge+tip+muzzle;
}
function passengerFaceDepth(head,x,y){
  const rise=(y-head.center)/head.ry,side=x/passengerFaceWidth(head,rise);
  const depth=Math.sqrt(Math.max(0,1-side*side-rise*rise));
  const front=depth/Math.sqrt(Math.max(.00001,1-rise*rise));
  return -head.rz*(depth+front**7*passengerFaceRelief(side,rise));
}

function passengerHeadProfilesFor(head,longHair,uniform=false,style){
  const key=[head.rx,head.ry,head.rz,head.jaw,head.center,!!longHair,uniform,style].join("/");
  const cached=passengerHeadProfiles.get(key);
  if(cached){
    passengerHeadProfiles.delete(key);
    passengerHeadProfiles.set(key,cached);
    return cached;
  }
  if(passengerHeadProfiles.size>=192){
    const oldest=passengerHeadProfiles.keys().next().value;
    for(const mesh of passengerHeadProfiles.get(oldest).meshes??[]){
      gl.deleteBuffer(mesh.buffer);gl.deleteBuffer(mesh.elements);
    }
    passengerHeadProfiles.delete(oldest);
  }
  const hairline=b=>{
    const back=Math.max(0,Math.sin(b)),front=Math.max(0,-Math.sin(b));
    const temple=Math.exp(-(((front-.29)/.12)**2));
    const regular=.09-.56*Math.sin(b)-.13*Math.cos(2*b)-.17*temple-.21*back;
    if(style==="cropped")return regular+.11;
    if(style==="quiff")return regular+.12-.16*front+.10*Math.cos(3*b);
    if(style==="fringe")return regular-front*(.33+.055*Math.sin(9*b))-back*(longHair?.52:0);
    if(style==="wavy")return regular+.068*Math.sin(7*b)+.041*Math.sin(11*b);
    if(style==="part" || style==="side-swept")
      return regular+front*(-.12+.18*Math.cos(b)+.11*Math.sin(5*b))-(longHair?back*.54:0);
    if(style==="bob")return regular-.38*(1-front);
    if(style==="bun" || style==="ponytail")return regular+back*.12;
    return regular-(longHair?back*.56:0);
  };
  function shape(a,b,hair){
    const rise=Math.sin(a),vertical=Math.cos(a),side=Math.cos(b)*vertical,front=Math.sin(b)*vertical;
    const width=passengerFaceWidth(head,rise),brow=Math.max(0,-Math.sin(b));
    const face=front-brow**7*passengerFaceRelief(side,rise);
    const skullBack=front>0?front*(1+.10*(1-Math.max(0,-rise))):face;
    const cover=hair?(uniform?.025:style==="cropped"?.055:.117+
      (style==="quiff"?.23*brow*vertical:0)+.046*Math.sin(8*b+2*a)*vertical+.03*Math.cos(14*b-3*a)*vertical):0;
    return [width*side*(1+cover),head.center+head.ry*(rise+Math.max(0,rise)*cover*.80),
      head.rz*skullBack*(1+cover)];
  }
  const slices=48;
  const profile=[29,11].map((rows,index)=>{
    const points=Array.from({length:slices},(_,column)=>{
      const b=2*Math.PI*column/slices,low=index?hairline(b):-Math.PI/2;
      return Array.from({length:rows+1},(_,row)=>shape(low+(Math.PI/2-low)*row/rows,b,!!index));
    });
    return points.map((column,i)=>column.map((point,row)=>{
      if(row===rows || !row&&!index)return {point,normal:[0,row===rows?1:-1,0]};
      const tangent=sub(points[(i+1)%slices][row],points[(i+slices-1)%slices][row]);
      const up=sub(column[Math.min(row+1,rows)],column[Math.max(0,row-1)]);
      return {point,normal:unit(cross(up,tangent))};
    }));
  });
  passengerHeadProfiles.set(key,profile);
  return profile;
}

function passengerHeadDetailVertices(head,figure,uniform){
  const profile=passengerHeadProfilesFor(head,figure?.longHair,uniform,figure?.hairStyle);
  if(profile.geometry)return profile;
  const [skinHead,hairHead]=profile.geometry=profile.map(columns=>{
    const vertices=[],triangles=[];
    const rows=columns[0].length;
    for(const column of columns)for(const {point,normal} of column)vertices.push(...point,...normal);
    for(let column=0;column<columns.length;column++){
      const next=(column+1)%columns.length;
      for(let row=0;row<rows-1;row++){
        const a=column*rows+row,b=next*rows+row;
        triangles.push(a,a+1,b+1,a,b+1,b);
      }
    }
    return {vertices,triangles};
  });
  const skin=[],hair=[];
  for(const side of [-1,1]){
    const {rx,ry,rz,center}=head;
    const anchor=[side*rx*.966,center-ry*.091,-rz*.072];
    const ear=([x,y,z])=>[anchor[0]+side*rx*x,anchor[1]+ry*y,anchor[2]+rz*z];
    const outline=[[0,-.23,.012],[.065,-.145,-.071],[.124,.029,-.056],[.105,.188,.003],[.015,.205,.097],[-.025,.055,.13],[0,-.17,.095]];
    for(let i=0;i<outline.length;i++){
      const a=ear(outline[i]),b=ear(outline[(i+1)%outline.length]),inner=ear([.029,.01,.035]);
      const normal=unit(cross(sub(side>0?b:a,inner),sub(side>0?a:b,inner)));
      const triangle=side>0?[inner,b,a]:[inner,a,b];
      for(const vertex of triangle)skin.push(...vertex,...normal);
    }
  }
  const style=figure?.hairStyle,{rx,ry,rz,center}=head;
  if(!uniform && style!=="cropped"){
    // Taper overlapping locks from the crown past the hairline. Build
    // these once in head-local space, not once per frame or per expression.
    const columns=profile[1],n=columns.length;
    const part=style==="part" || style==="side-swept";
    const close=style==="bun" || style==="ponytail";
    for(let i=0;i<n;i++){
      const b=2*Math.PI*i/n;
      const front=Math.max(0,-Math.sin(b));
      const wave=Math.sin(i*4.7);
      const length=.046+.039*wave+(close?0:front*(style==="fringe"?.096:.050));
      const sweep=(part?(Math.cos(b)<.34?-.21:.105):.046*wave)*(1+front);
      const point=(column,row,t,offset)=>{
        const {point:[x,y,z],normal:[nx,ny,nz]}=columns[(i+column+n)%n][row];
        const a=sweep*t,co=Math.cos(a),si=Math.sin(a);
        const width=1+offset;
        return [width*(x*co-z*si),y-ry*length*t*t,width*(z*co+x*si),
          nx*co-nz*si,ny-.21*t,nz*co+nx*si];
      };
      const a=point(0,5,0,0),c=point(2,5,0,0);
      const l=point(0,1,.51,.015),mid=point(1,1,.51,.067),r=point(2,1,.51,.015);
      const tip=point(1,0,1,.024);
      surfaceStrip(hair,l,a,c,mid);
      surfaceStrip(hair,mid,c,r,tip);
      hair.push(...l,...mid,...tip);
    }
  }
  if(style==="ponytail" || style==="bun"){
    const root=[0,center+ry*.10,rz*.95],tail=style==="ponytail";
    const mid=[rx*.05,center-ry*(tail?.37:-.27),rz*(tail?1.31:1.34)];
    const tip=[rx*.16,center-ry*(tail?1.42:-.20),rz*(tail?1.18:1.48)];
    appendTube(hair,root,mid,[rz*.26,rx*.43],true);
    appendTube(hair,mid,tip,[rz*.22,rx*.31],true);
  }else if(figure?.longHair){
    // A continuous curved fall over the nape, with a tapered uneven hem.
    const length=style==="bob"?1.05:style==="layered"?1.72:1.42;
    let previous;
    for(let row=0;row<=4;row++){
      const t=row/4,current=[];
      for(let i=0;i<=20;i++){
        const a=(i/20-.5)*3.74;
        const wave=.036*Math.sin(16*a+t*2)+.028*Math.cos(8*a-t);
        const width=1.035+wave+.055*Math.sin(t*Math.PI)-.11*t*t;
        const hem=length-.26*a*a/3+.045*Math.sin(10*a)+.043*Math.cos(5*a);
        const nx=Math.sin(a),nz=Math.cos(a);
        current.push([rx*nx*width,center+ry*(.09*(1-t)-hem*t),rz*(nz*width+.17*t),nx,0,nz]);
        if(previous && i)surfaceStrip(hair,previous[i-1],previous[i],current[i],current[i-1]);
      }
      previous=current;
    }
  }
  for(const [geometry,detail] of [[skinHead,skin],[hairHead,hair]]){
    const base=geometry.vertices.length/6;
    for(let i=0;i<detail.length/6;i++)geometry.triangles.push(base+i);
    geometry.vertices.push(...detail);
    geometry.vertices=Float32Array.from(geometry.vertices);
    geometry.triangles=Uint16Array.from(geometry.triangles);
  }
  return profile;
}

function drawPassengerHead(p,pose,impact,pitch,matrix=null){
  const {head}=passengerDimensions(p);
  const profile=passengerHeadDetailVertices(head,p.figure,!!p.uniform);
  profile.meshes??=profile.geometry.map(({vertices,triangles})=>{
    const mesh=upload(vertices,[1,1,1,1],"旅客の頭部");
    mesh.elements=gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,mesh.elements);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,triangles,gl.STATIC_DRAW);
    mesh.count=triangles.length;
    return mesh;
  });
  if(!matrix){
    const transform=passengerHeadTransform(p,upperBodyTransform(p,impact),head,pitch-.28*(p.phoneLook??0));
    matrix=[[1,0,0],[0,1,0],[0,0,1]].flatMap(axis=>[...transform.vector(axis),0]);
    matrix.push(...transform.point([0,0,0]),1);
  }
  gl.uniformMatrix4fv(headTransformMatrix,false,matrix);
  gl.uniform1i(headTransformEnabled,1);
  try{
    const [skin,hair]=profile.meshes;
    draw({...skin,finish:6,color:p.figure?.skinColor??[.95,.72,.56,1]},pose);
    draw({...hair,finish:8,color:p.figure?.hairColor??[.12,.085,.066,1]},pose);
  }finally{gl.uniform1i(headTransformEnabled,0);}
  return matrix;
}

function updatePassengerMeshes(time,firstPerson,p=passenger,recordedWallet=null,targetMeshes=humanMeshes,gpuHead=false,batch=null,distant=false){
  const {head}=passengerDimensions(p);
  const clothes=[], garmentTrim=[], trousers=[], shoes=[], skin=[], hair=[], eyes=[], pupils=[], card=[], paper=[];
  const facialHair=[],lips=[];
  // Local +X is the right hand and local -Z is the face.
  const {mouth,pitch}=passengerConversationPose(p,time);
  const upper=upperBodyTransform(p,passengerContactMotion(p,time));
  const headPose=passengerHeadTransform(p,upper,head,pitch-.28*(p.phoneLook??0));
  if(!firstPerson && !gpuHead){
    const profile=passengerHeadDetailVertices(head,p.figure,!!p.uniform);
    for(const [index,out] of [skin,hair].entries()){
      const {vertices,triangles}=profile.geometry[index];
      const transformed=new Float32Array(vertices.length);
      for(let i=0;i<vertices.length;i+=6){
        transformed.set(headPose.point(vertices.subarray(i,i+3)),i);
        transformed.set(headPose.vector(vertices.subarray(i+3,i+6)),i+3);
      }
      for(const vertex of triangles)out.push(...transformed.subarray(vertex*6,vertex*6+6));
    }
  }
  function facePatch(out,centerX,centerY,radiusX,radiusY,offset){
    const surface=(x,y)=>[x,y,passengerFaceDepth(head,x,y)-offset];
    const center=headPose.point(surface(centerX,centerY)),normal=headPose.vector([0,0,-1]);
    const rim=passengerProfileCircles.get(12).map(([c,s])=>
      headPose.point(surface(centerX+radiusX*c,centerY+radiusY*s)));
    for(let i=0;i<rim.length;i++)
      out.push(...center,...normal,...rim[(i+1)%rim.length],...normal,...rim[i],...normal);
  }
  if(!firstPerson)for(const x of [-head.rx*.33,head.rx*.33]){
    const y=head.center+head.ry*.04;
    facePatch(eyes,x,y,head.rx*.164,head.ry*.038,.0029);
    facePatch(pupils,x,y+head.ry*.004,head.rx*.071,head.ry*.038,.0036);
    if(!distant)facePatch(eyes,x-head.rx*.025,y+head.ry*.017,head.rx*.017,head.ry*.011,.0041);
    const side=Math.sign(x);
    if(distant){
      facePatch(facialHair,x,y+head.ry*.124,head.rx*.17,head.ry*.016,.0021);
      continue;
    }
    const stroke=(u,v,offset)=>{
      const a=x+side*head.rx*u,b=y+head.ry*v;
      return headPose.point([a,b,passengerFaceDepth(head,a,b)-offset]);
    };
    const front=headPose.vector([0,0,-1]);
    for(const [h,w,dx,dz] of [[.118,.028,.198,.0021],[.027,.012,.167,.0037]]){
      const a=stroke(-dx,h-.005,dz),b=stroke(-dx*.4,h+.008,dz);
      const c=stroke(.045,h+.010,dz),end=stroke(dx,h-.02,dz);
      const peak=stroke(.045,h+w+.009,dz);
      appendQuad(facialHair,[a,b,stroke(-dx*.44,h+w+.004,dz),stroke(-dx,h+w*.41,dz)],front);
      appendQuad(facialHair,[b,c,peak,stroke(-dx*.44,h+w+.004,dz)],front);
      appendQuad(facialHair,[c,end,stroke(dx*.73,h+w*.6,dz),peak],front);
    }
  }
  if(!firstPerson && p.figure?.glasses){
    const rim=(x,y)=>headPose.point([head.rx*x,head.center+head.ry*y,-head.rz*(1.12-.14*x*x)]);
    const front=headPose.vector([0,0,-1]);
    for(const side of [-1,1]){
      const loop=passengerProfileCircles.get(16);
      const lens=([a,b],scale)=>rim(side*.36+a*.28*scale,.07+b*.151*scale);
      for(let i=0;i<loop.length;i++){
        const a=loop[i],b=loop[(i+1)%loop.length];
        appendQuad(pupils,[lens(a,.86),lens(b,.86),lens(b,1),lens(a,1)],front);
      }
      appendTube(pupils,rim(side*.63,.11),headPose.point([side*head.rx*.97,head.center+.07*head.ry,0]),.0015*stationMeters);
    }
    appendTube(pupils,rim(-.105,.095),rim(.105,.095),.0016*stationMeters);
  }
  if(!firstPerson && p.figure?.mask && !p.uniform){
    const {rx,ry,rz,center}=head;
    const point=(x,y,z)=>headPose.point([x*rx,center+y*ry,z*rz]);
    for(const sign of [-1,1]){
      const ear=point(sign*.99,-.05,.01);
      const rim=(x,y,z)=>point(x*sign,y,z);
      const top=[rim(0,-.065,-1.147),rim(.48,-.13,-.97),rim(.805,-.17,-.605)];
      const fold=[rim(0,-.29,-1.212),rim(.47,-.34,-1.04),rim(.765,-.36,-.591)];
      const bottom=[rim(0,-.795,-.719),rim(.38,-.73,-.68),rim(.696,-.565,-.503)];
      for(let i=0;i<2;i++){
        const normal=headPose.vector([sign*(i?.73:.28),.03,i?-.68:-.96]);
        appendQuad(eyes,[top[i],top[i+1],fold[i+1],fold[i]],normal);
        appendQuad(eyes,[fold[i],fold[i+1],bottom[i+1],bottom[i]],normal);
      }
      for(const edge of [top,bottom])appendTube(eyes,edge[2],ear,rx*.016);
    }
  }else if(!firstPerson){
    const y=head.center-head.ry*(p.uniform?.42+.031*mouth:.45+.039*mouth);
    if(!distant)for(const side of [-1,1]){
      facePatch(lips,head.rx*side*.092,head.center-head.ry*.266,head.rx*.040,head.ry*.012,.0022);
      facePatch(lips,head.rx*side*.075,y,head.rx*.153,head.ry*(.032+.052*mouth),.0018);
    }
    facePatch(pupils,0,y,head.rx*(.18-.035*mouth),head.ry*(.006+.089*mouth),.0022);
  }
  const wallet=[],walletEdge=[],heldBag=[],heldBagTrim=[];
  if(p.raisedBag){
    const {cloth,straps}=heldTote(p,upper);
    appendToteCloth(heldBag,heldBagTrim,cloth);
    straps.forEach(({start,end,radius})=>appendTube(heldBagTrim,start,end,radius,true));
  }
  const meshes={clothing:clothes,garmentTrim,trousers,shoes,skin,hair,eyes,pupils,card,paper,wallet,walletEdge,heldBag,heldBagTrim,
    phone:[],phoneScreen:[],cap:[],capVisor:[],capBadge:[],capBand:[],facialHair,lips,
    uniformShirt:[],uniformLapels:[],uniformTie:[],uniformStripe:[],uniformBadge:[],uniformMetal:[],uniformMark:[]};
  if(p.uniform && !firstPerson)appendStationCap(meshes,head,headPose,!!p.figure?.stationFeminine);
  const {local,localVector}=passengerPlacement(p);
  const limbs=passengerLimbs(p,time,upper,recordedWallet);
  for(const limb of limbs){
    if(limb.wallet){
      const [x,y,z]=limb.wallet,[width,height,depth]=walletHalfSize;
      appendBox(wallet,{min:[x-width,y-height,z-depth],max:[x+width,y+height,z+depth]});
      appendBox(walletEdge,{min:[x-width*.94,y+height*.53,z-depth-.0002],
        max:[x+width*.94,y+height*.60,z+depth+.0002]});
      for(const vertices of [wallet,walletEdge])for(let i=0;i<vertices.length;i+=6){
        const point=local(vertices.slice(i,i+3)),normal=localVector(vertices.slice(i+3,i+6));
        vertices.splice(i,6,...point,...normal);
      }
    }else if(limb.rings)appendBodyProfile(meshes[limb.mesh],limb.rings,limb.axes,distant?12:p.uniform?24:16);
    else if(limb.surface){
      const renderMesh=p.uniformStyle==="vest" && limb.mesh==="clothing"?"uniformShirt":limb.mesh;
      appendLimbSurface(meshes[renderMesh],limb.surface,distant?8:12);
      if(limb.mesh==="clothing"){
        const end=limb.surface.at(-1),before=limb.surface.at(-2);
        const cuff={point:end.point.map((value,i)=>value+(before.point[i]-value)*.13),axis:end.axis,
          radius:(end.radius+(before.radius-end.radius)*.13)*1.016};
        appendLimbSurface(garmentTrim,[cuff,{...end,radius:end.radius*1.018}],distant?8:12);
      }
    }
    else if(!limb.joined)appendTube(meshes[limb.mesh],limb.start,limb.end,limb.radius,limb.capped);
    if(!distant && limb.armJoints && !limb.phone && !limb.card && !limb.stationPoint){
      const {wrist,palm,side,radius}=limb.armJoints;
      const tip=palm.map((v,i)=>v+[-side*.30,0,-.84][i]*radius);
      appendTube(skin,wrist,tip,radius*.22,true);
    }
    if(limb.stationPoint){
      const {start,end,axis}=limb.stationPoint;
      appendTube(skin,start,end.map((value,index)=>value+axis[index]*.016*stationMeters),.008*stationMeters,true);
    }
    if(limb.stationPaper)appendPassengerFareMedia(paper,limb.armJoints,true);
    if(limb.phone)appendPassengerPhone(meshes,limb.phone);
    if(limb.card && (!p.magneticReach || p.magneticPaper || p.magneticReach==="insert" && time<p.cardAt+85)){
      appendPassengerFareMedia(p.magneticReach?paper:card,limb.armJoints,!!p.magneticReach);
    }
  }
  if(p.uniform)appendUniformDetails(meshes,limbs[0],p.uniformStyle??"jacket");
  else{
    appendGarmentDetails(garmentTrim,limbs[0],p.clothing??"shirt");
    if(p.baggage==="pack")appendPackStraps(pupils,limbs[0]);
    const accent=p.figure?.scarf?"scarf":p.clothing==="blazer" || p.clothing==="coat"?"business":p.figure?.style==="sport"?"sport":null;
    if(accent)appendUniformDetails(meshes,limbs[0],accent,distant);
  }
  if(batch){uploadPassengerBatch(batch,meshes);return;}
  for(const [name,data] of Object.entries(meshes)){
    if(!targetMeshes[name] && data.length){
      const {color,tag,mode}=humanMeshes[name];
      targetMeshes[name]={buffer:gl.createBuffer(),color,tag,mode,count:0};
    }
    const mesh=targetMeshes[name];
    if(mesh && (data.length || mesh.count))updateMesh(mesh,data);
  }
}

function uploadPassengerBatch(batch,meshes){
  const parts=Object.entries(meshes);
  const size=parts.reduce((total,[,vertices])=>total+vertices.length,0);
  if(!size)return;
  batch.buffer??=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,batch.buffer);
  if(!batch.data || batch.data.length<size){
    batch.data=new Float32Array(Math.max(size,Math.ceil((batch.data?.length??0)*1.25)));
    gl.bufferData(gl.ARRAY_BUFFER,batch.data,gl.DYNAMIC_DRAW);
  }
  let offset=0;
  for(const [name,vertices] of parts){
    const existing=batch.meshes[name];
    if(!vertices.length){if(existing)existing.count=0;continue;}
    const mesh=existing??(batch.meshes[name]={...humanMeshes[name],buffer:batch.buffer});
    mesh.first=offset/6;
    mesh.count=vertices.length/6;
    batch.data.set(vertices,offset);
    offset+=vertices.length;
  }
  gl.bufferSubData(gl.ARRAY_BUFFER,0,batch.data.subarray(0,size));
}

function appendPassengerPhone(meshes,{palm,axis,radius,side,raised}){
  const normal=unit([side*(1-.78*raised),.13+.85*raised,.12+.34*raised]);
  const project=vector=>vector.map((value,index)=>value-normal[index]*dot(vector,normal));
  const inPlane=project(axis);
  const length=unit(Math.hypot(...inPlane)>.12?inPlane:project([0,0,-1]));
  const width=cross(normal,length);
  const halfThickness=.0045*stationMeters;
  const center=palm.map((value,index)=>value+normal[index]*(radius+halfThickness)+length[index]*.012*stationMeters);
  appendHandObjectBox(meshes.phone,center,width,normal,length,[-.036,-.0045,-.074],[.036,.0045,.074]);
  appendHandObjectBox(meshes.phoneScreen,center,width,normal,length,[-.031,.0045,-.066],[.031,.0051,.066]);
  const grip=palm.map((value,index)=>value+normal[index]*radius*.56+width[index]*(side*.025*stationMeters));
  const thumb=grip.map((value,index)=>value+normal[index]*.015*stationMeters-width[index]*(side*.008*stationMeters));
  appendTube(meshes.skin,grip,thumb,.0075*stationMeters,true);
}

function appendPassengerFareMedia(out,{tip,wrist,side},paper){
  const length=unit(sub(tip,wrist));
  const palmNormal=unit([side*.35,.82,.45]);
  const width=cross(palmNormal,length);
  const edge=unit(Math.hypot(...width)>.10?width:cross([0,0,1],length));
  const normal=cross(length,edge);
  const center=tip.map((value,index)=>value+normal[index]*.004*stationMeters);
  appendHandObjectBox(out,center,edge,normal,length,[-.027,-.0005,-.010],[.027,.0006,paper?.044:.072]);
}

