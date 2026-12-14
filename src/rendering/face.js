// Each facial feature samples the same skull as the indexed head mesh.
// Progressively move the lower jaw forward as the cranium tapers into the neck.
function passengerFaceWidth(head,rise){
  const jaw=Math.max(0,-rise);
  return head.rx*(1+.045*Math.max(0,rise)+.095*jaw-(.20*head.jaw)*jaw**2);
}
function faceAxis(rise){
  const t=clamp((-rise-.20)/.80,0,1);
  return .50*t*t*(2-t);
}
function passengerFaceRelief(x,y){
  const a=Math.abs(x);
  const bump=(cx,cy,u,v)=>Math.exp(-((a-cx)**2/u+(y-cy)**2/v));
  const cheek=.060*bump(.48,-.164,.041,.067);
  const sockets=.072*bump(.389,.025,.042,.019);
  const brow=.052*bump(.326,.179,.064,.017);
  const nose=.104*bump(0,-.068,.014,.098)+.112*bump(0,-.227,.014,.009)+.052*bump(.13,-.254,.004,.005);
  const lips=.043*bump(0,-.462,.085,.039);
  const chin=.077*bump(0,-.756,.071,.019);
  return cheek+brow-sockets+nose+lips+chin;
}
function passengerFaceDepth(head,x,y){
  const rise=(y-head.center)/head.ry,side=x/passengerFaceWidth(head,rise);
  const depth=Math.sqrt(Math.max(0,1-side*side-rise*rise));
  const front=depth/Math.sqrt(Math.max(.00001,1-rise*rise));
  return -head.rz*(depth+faceAxis(rise)+front**5*passengerFaceRelief(side,rise));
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
    const lateral=Math.cos(b),centered=style==="curtain" || style==="layered";
    const parted=centered || style==="part" || style==="side-swept";
    const part=centered?.03:style==="part"?.27:-.39;
    const temple=.22*Math.exp(-(((front-.29)/.13)**2));
    const nape=longHair?.94:.72;
    const regular=.035-back*nape+.64*front-temple;
    if(uniform || style==="cropped")return regular+.045;
    if(style==="quiff")return regular+.082*front+.066*lateral;
    if(style==="ponytail" || style==="bun")return regular+.048*front;
    if(parted)return regular+front*(-.32+.31*Math.exp(-((lateral-part)**2/.045))+.055*Math.cos(7*b));
    if(style==="bob")return regular-.34*front-.19*(1-front);
    if(style==="wavy")return regular-.31*front+.053*Math.sin(8*b)+.028*Math.sin(11*b);
    return regular-.385*front+.019*Math.sin(12*b);
  };
  function shape(a,b,hair){
    const rise=Math.sin(a),vertical=Math.cos(a),side=Math.cos(b)*vertical,front=Math.sin(b)*vertical;
    const width=passengerFaceWidth(head,rise),brow=Math.max(0,-Math.sin(b));
    const face=front-brow**5*passengerFaceRelief(side,rise);
    const skullBack=(front>0?front*(1+.10*(1-Math.max(0,-rise))):face)-faceAxis(rise);
    const short=uniform || style==="cropped",tied=style==="ponytail" || style==="bun";
    const part=style==="part"?.27:style==="side-swept"?-.39:style==="curtain" || style==="layered"?.03:2;
    const crest=Math.exp(-((side-part)**2/.013))*brow;
    const lift=style==="quiff"?.18:style==="wavy"?.105:.064;
    const flow=.017*Math.sin(8*b+2*a)+.014*Math.cos(14*b-3*a);
    const cover=!hair?0:short?.035:tied?.072:.094+vertical*(brow*lift+flow-.064*crest);
    return [width*side*(1+cover),head.center+head.ry*(rise+Math.max(0,rise)*cover*.88),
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
    const anchor=[side*rx*.984,center-ry*.13,-rz*.099];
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
  // Smooth overlapping ribbons follow the scalp and part. Round the hem
  // back toward the forehead instead of ending each lock in a detached spike.
  if(!uniform && style!=="cropped"){
    const columns=profile[1],n=columns.length;
    const part=style==="side-swept"?-.39:style==="part"?.27:0;
    const tied=style==="bun" || style==="ponytail";
    for(let i=0;i<n;i++){
      const at=(k,row,t,width,fall)=>{
        const angle=2*Math.PI*k/n,front=Math.max(0,-Math.sin(angle));
        const fringe=style==="fringe" || style==="bob";
        const length=(tied?.018:.034+front*(fringe?.052:.07))*(.86+.14*Math.sin(19*angle));
        const sweep=(tied?0:fringe?.04:.10*Math.tanh(5*(Math.cos(angle)-part)))*front;
        const {point:[x,y,z],normal:[nx,ny,nz]}=columns[k%n][row];
        const a=sweep*t,c=Math.cos(a),s=Math.sin(a);
        return [width*(x*c-z*s),y-ry*length*fall,width*(z*c+x*s),
          nx*c-nz*s,ny-.13*fall,nz*c+nx*s];
      };
      const left=at(i,0,1,1.012,.86),right=at(i+1,0,1,1.012,.86);
      surfaceStrip(hair,left,at(i,4,0,1,0),at(i+1,4,0,1,0),right);
      surfaceStrip(hair,left,right,at(i+1,0,1,.89,1),at(i,0,1,.89,1));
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
        const width=1.07+wave*.56+.06*Math.sin(t*Math.PI)-.115*t*t;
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
    const center=transform.point([0,head.center,0]);
    matrix.push(...center.map((v,i)=>v-matrix[4+i]*head.center),1);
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

// Eye contours and brow curves lie on the local skull. Keep them in
// head space and reuse the quiet face until an expression or fit changes.
const restingFaces=new WeakMap();
function passengerFacialFeatures(p,head,distant,mouth){
  const cached=restingFaces.get(p);
  const mask=p.figure?.mask,glasses=p.figure?.glasses;
  if(!mouth && cached && cached.height===p.height && cached.jaw===head.jaw &&
    cached.uniform===p.uniform && cached.mask===mask && cached.glasses===glasses && cached.distant===distant)return cached.parts;
  const eyes=[],pupils=[],facialHair=[],lips=[];
  function facePatch(out,centerX,centerY,radiusX,radiusY,offset){
    const surface=(x,y)=>[x,y,passengerFaceDepth(head,x,y)-offset];
    const center=surface(centerX,centerY),normal=[0,0,-1];
    const rim=passengerProfileCircles.get(12).map(([c,s])=>
      surface(centerX+radiusX*c,centerY+radiusY*s));
    for(let i=0;i<rim.length;i++)
      out.push(...center,...normal,...rim[(i+1)%rim.length],...normal,...rim[i],...normal);
  }
  for(const x of [-head.rx*.377,head.rx*.377]){
    const y=head.center+head.ry*.024;
    facePatch(eyes,x,y,head.rx*.165,head.ry*.036,.0016);
    facePatch(pupils,x,y+head.ry*.004,head.rx*.065,head.ry*.038,.00195);
    if(!distant)facePatch(eyes,x-head.rx*.025,y+head.ry*.017,head.rx*.017,head.ry*.011,.0024);
    const side=Math.sign(x);
    if(distant){
      facePatch(facialHair,x,y+head.ry*.124,head.rx*.17,head.ry*.016,.0021);
      continue;
    }
    const stroke=(u,v,offset)=>{
      const a=x+side*head.rx*u,b=y+head.ry*v;
      return [a,b,passengerFaceDepth(head,a,b)-offset];
    };
    const front=[0,0,-1];
    for(const [h,w,dx,dz] of [[.107,.033,.207,.0015],[.023,.012,.169,.00215]]){
      const a=stroke(-dx,h-.005,dz),b=stroke(-dx*.4,h+.008,dz);
      const c=stroke(.045,h+.010,dz),end=stroke(dx,h-.02,dz);
      const peak=stroke(.045,h+w+.009,dz);
      appendQuad(facialHair,[a,b,stroke(-dx*.44,h+w+.004,dz),stroke(-dx,h+w*.41,dz)],front);
      appendQuad(facialHair,[b,c,peak,stroke(-dx*.44,h+w+.004,dz)],front);
      appendQuad(facialHair,[c,end,stroke(dx*.73,h+w*.6,dz),peak],front);
    }
  }
  if(p.figure?.glasses){
    const rim=(x,y)=>[head.rx*x,head.center+head.ry*y,-head.rz*(1.12-.14*x*x)];
    const front=[0,0,-1];
    for(const side of [-1,1]){
      const loop=passengerProfileCircles.get(16);
      const lens=([a,b],scale)=>rim(side*.36+a*.28*scale,.07+b*.151*scale);
      for(let i=0;i<loop.length;i++){
        const a=loop[i],b=loop[(i+1)%loop.length];
        appendQuad(pupils,[lens(a,.86),lens(b,.86),lens(b,1),lens(a,1)],front);
      }
      appendTube(pupils,rim(side*.63,.11),[side*head.rx*.97,head.center+.07*head.ry,0],.0015*stationMeters);
    }
    appendTube(pupils,rim(-.105,.095),rim(.105,.095),.0016*stationMeters);
  }
  if(p.figure?.mask && !p.uniform){
    const {rx,ry,rz,center}=head;
    const point=(x,y,z)=>[x*rx,center+y*ry,z*rz];
    for(const sign of [-1,1]){
      const ear=point(sign*.99,-.05,.01);
      const rim=(x,y,z)=>point(x*sign,y,z);
      const top=[rim(0,-.065,-1.147),rim(.48,-.13,-.97),rim(.805,-.17,-.605)];
      const fold=[rim(0,-.29,-1.212),rim(.47,-.34,-1.04),rim(.765,-.36,-.591)];
      const bottom=[rim(0,-.795,-.719),rim(.38,-.73,-.68),rim(.696,-.565,-.503)];
      for(let i=0;i<2;i++){
        const normal=[sign*(i?.73:.28),.03,i?-.68:-.96];
        appendQuad(eyes,[top[i],top[i+1],fold[i+1],fold[i]],normal);
        appendQuad(eyes,[fold[i],fold[i+1],bottom[i+1],bottom[i]],normal);
      }
      for(const edge of [top,bottom])appendTube(eyes,edge[2],ear,rx*.016);
    }
  }else{
    const y=head.center-head.ry*(p.uniform?.42+.031*mouth:.45+.039*mouth);
    if(!distant)for(const side of [-1,1]){
      facePatch(lips,head.rx*side*.082,head.center-head.ry*.269,head.rx*.036,head.ry*.011,.0011);
      facePatch(lips,head.rx*side*.077,y,head.rx*.151,head.ry*(.025+.052*mouth),.00086);
    }
    facePatch(pupils,0,y,head.rx*(.18-.035*mouth),head.ry*(.005+.079*mouth),.00112);
  }
  const parts=[eyes,pupils,facialHair,lips];
  if(mouth)return parts;
  const packed=parts.map(vertices=>new Float32Array(vertices));
  restingFaces.set(p,{height:p.height,jaw:head.jaw,uniform:p.uniform,mask,glasses,distant,parts:packed});
  return packed;
}

function poseFacialFeatures(parts,targets,pose,center){
  const X=pose.vector([1,0,0]),Y=pose.vector([0,1,0]),Z=pose.vector([0,0,1]);
  const origin=pose.point([0,center,0]);
  for(let k=0;k<parts.length;k++){
    const src=parts[k],out=targets[k];
    for(let i=0;i<src.length;i+=6){
      const x=src[i],y=src[i+1]-center,z=src[i+2],a=src[i+3],b=src[i+4],c=src[i+5];
      out.push(origin[0]+X[0]*x+Y[0]*y+Z[0]*z,origin[1]+X[1]*x+Y[1]*y+Z[1]*z,origin[2]+X[2]*x+Y[2]*y+Z[2]*z,
        X[0]*a+Y[0]*b+Z[0]*c,X[1]*a+Y[1]*b+Z[1]*c,X[2]*a+Y[2]*b+Z[2]*c);
    }
  }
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
  if(!firstPerson)poseFacialFeatures(passengerFacialFeatures(p,head,distant,mouth),
    [eyes,pupils,facialHair,lips],headPose,head.center);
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

