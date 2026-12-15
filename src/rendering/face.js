// Horizontal contours from chin to crown, in units of the head radii.
// The mandible and the back of the skull have independent profiles. Interpolate
// each between profile landmarks, including at the mouth and nape.
const headContours=[
  // height, half width, front, back
  [-1,0,.545,-.545],[-.977,.21,.698,-.37],[-.933,.366,.785,-.146],
  [-.867,.49,.835,.065],[-.782,.617,.855,.263],[-.69,.731,.881,.48],
  [-.58,.827,.886,.691],[-.48,.888,.891,.865],[-.34,.951,.895,1.016],
  [-.15,.994,.892,1.074],
  [.04,1,.902,1.09],[.23,.988,.95,1.064],[.43,.953,.909,1.005],
  [.66,.831,.774,.879],[.84,.613,.546,.63],[.955,.351,.298,.34],[1,0,0,0]
];
function headContour(head,y){
  let i=1;
  while(i<headContours.length-1 && y>headContours[i][0])i++;
  const a=headContours[i-1],b=headContours[i];
  const prev=headContours[i-2]??a,next=headContours[i+1]??b;
  const span=b[0]-a[0],t=clamp((y-a[0])/span,0,1),u=1-t;
  const curve=k=>a[k]*u*u*(1+2*t)+b[k]*t*t*(1+2*u)+span*t*u*(
    u*(b[k]-prev[k])/(b[0]-prev[0])-t*(next[k]-a[k])/(next[0]-a[0]));
  return {width:curve(1)*(1+(1-head.jaw)*Math.max(0,-y)*.48),front:curve(2),back:curve(3)};
}
function passengerFaceRelief(x,y,nose){
  const a=Math.abs(x);
  const bump=(cx,cy,u,v)=>Math.exp(-((a-cx)**2/u+(y-cy)**2/v));
  const cheek=.071*bump(.51,-.186,.078,.045)-.015*bump(.57,-.48,.042,.039);
  const sockets=.043*bump(.381,-.018,.054,.015);
  const brow=.043*bump(.377,.112,.076,.016);
  const bridge=.154*bump(0,-.149,.019,.047)+.106*bump(0,-.278,.022,.007);
  const wing=.098*bump(.147,-.31,.005,.0036)-.021*bump(.218,-.305,.002,.003);
  const muzzle=.022*bump(.085,-.456,.029,.023)-.016*bump(.29,-.498,.007,.019);
  const chin=.024*bump(0,-.808,.112,.012)-.014*bump(0,-.679,.064,.004);
  return cheek+brow-sockets+nose*(bridge+wing)+muzzle+chin;
}
function headContourZ(head,ring,side,rise,sine){
  const face=sine<0?sine**4*passengerFaceRelief(side,rise,head.nose):0;
  return head.rz*((ring.back-ring.front+(ring.back+ring.front)*sine)*.5-face);
}
function passengerFaceDepth(head,x,y){
  const rise=(y-head.center)/head.ry,side=x/head.rx,ring=headContour(head,rise);
  return headContourZ(head,ring,side,rise,-Math.sqrt(Math.max(0,1-(side/Math.max(.001,ring.width))**2)));
}

// These latitudes place edges at the brow, nasal tip, alae, lip and jaw.
// Two orbital patches and one oral patch share their perimeter with the skull.
const faceRows=[-1,-.98,-.948,-.90,-.84,-.78,-.751,-.696,-.621,-.545,-.464,-.389,
  -.342,-.317,-.29,-.264,-.234,-.201,-.165,-.096,-.019,.054,.127,.19,.29,.41,.53,.65,.74,.82,.895,.95,.986,1];
const faceLoops=[
  {cx:31,cy:20,w:4,side:-1},{cx:41,cy:20,w:4,side:1},{cx:36,cy:9,w:6,side:0}
];
function eyeContour(head,side,u,v,ring){
  const [width,upper,lower,lift]=ring;
  const x=side*head.spacing+width*u;
  const y=-.019+.009*side*u+(v>0?upper:lower)*v*(1-.31*u*u-.08*side*u);
  const px=head.rx*x,py=head.center+head.ry*y;
  return [px,py,passengerFaceDepth(head,px,py)-head.rz*lift*(1-.45*u*u)];
}
function mouthContour(head,u,v,ring){
  const [width,upper,lower,lift]=ring;
  const cupid=1-.27*Math.exp(-u*u/.035);
  const x=head.rx*width*u,y=head.center+head.ry*(-.521+.006*u*u+
    (v>0?upper*cupid:lower)*v*(1-.32*u*u));
  return [x,y,passengerFaceDepth(head,x,y)-head.rz*lift*(1-.87*u*u)];
}
function joinFaceLoops(head,vertices,indices,patch){
  const {cx,cy,w,side}=patch;
  // Begin at the right canthus / corner of the mouth. Walk up, left, down
  // and right so every loop shares the same ordering and vertex count.
  const edge=[];
  let i=cx+w,j=cy;
  for(const [dx,dy,n] of [[0,1,2],[-1,0,w*2],[0,-1,4],[1,0,w*2],[0,1,2]]){
    for(let k=0;k<n;k++){edge.push(i*faceRows.length+j);i+=dx;j+=dy;}
  }
  const count=edge.length,at=id=>vertices.slice(id*6,id*6+3);
  const layers=side?
    [[.246,.115,.111,.002],[.217,.081,.080,.013],[.197,.062,.058,.031],
      [.179,head.eyeHeight,head.eyeHeight*.78,.042],[.14,.03,.023,.036]]:
    [[.373,.103,.122,.004],[.313,.067,.086,.015],[.275,.044,.052,.034],
      [.238,.023,.026,.044],[.197,.009,.011,.032]];
  let outer=edge;
  for(const layer of layers){
    const ring=[];
    for(let k=0;k<count;k++){
      const a=2*Math.PI*k/count,u=Math.cos(a),v=Math.sin(a);
      const pt=side?eyeContour(head,side,u,v,layer):mouthContour(head,u,v,layer);
      ring.push(vertices.length/6);
      vertices.push(...pt,0,0,0);
    }
    for(let k=0;k<count;k++){
      const next=(k+1)%count;
      const normal=unit(cross(sub(at(outer[k]),at(ring[k])),sub(at(ring[(k+count-1)%count]),at(ring[next]))));
      const pos=ring[k]*6;
      for(let d=0;d<3;d++)vertices[pos+3+d]=normal[d];
      indices.push(outer[k],ring[k],ring[next],outer[k],ring[next],outer[next]);
    }
    outer=ring;
  }
  const center=vertices.length/6;
  vertices.push(...(side?eyeContour(head,side,0,0,layers.at(-1)):mouthContour(head,0,0,layers.at(-1))),0,0,-1);
  for(let k=0;k<count;k++)indices.push(outer[k],center,outer[(k+1)%count]);
}

// Discard construction rings once the indexed surfaces are built.
// Evict only between frames. A crowd larger than the cache target must
// never cause its own visible faces to be rebuilt on every frame.
let portraitFrame=0;
function prunePassengerHeads(clear=false){
  for(const [key,profile] of passengerHeadProfiles){
    if(!clear && (passengerHeadProfiles.size<=192 || profile.frame===portraitFrame))break;
    for(const mesh of profile.meshes??[]){
      gl.deleteBuffer(mesh.buffer);
      gl.deleteBuffer(mesh.elements);
    }
    passengerHeadProfiles.delete(key);
  }
  portraitFrame++;
}
function passengerHeadColumns(head,longHair,uniform,style){
  const hairline=b=>{
    const back=Math.max(0,Math.sin(b)),front=Math.max(0,-Math.sin(b));
    const lateral=Math.cos(b),centered=style==="curtain" || style==="layered";
    const parted=centered || style==="part" || style==="side-swept";
    const part=centered?.03:style==="part"?.27:-.39;
    const temple=.21*Math.exp(-(((front-.255)/.126)**2));
    const nape=longHair?.84:.69;
    const regular=.035-nape*Math.pow(back,.62)+.64*front-temple+.108*Math.exp(-((back-.125)**2)/.019);
    if(uniform)return regular+.035+(style==="bun"?.05*back:style==="part"?-.19*front*(1-lateral):.04*front);
    if(longHair){
      const [part,rise]=stationHaircuts[style]??stationHaircuts.part;
      return regular+front*(rise-.615+.055*Math.exp(-((lateral-part)**2/.05)))-.05*back;
    }
    if(style==="cropped")return regular-.11*front+.023*Math.sin(9*b);
    if(style==="quiff")return regular-.063*front+.066*lateral;
    if(parted){
      const swept=lateral-part,fall=style==="layered"?.39:style==="curtain"?.354:.282;
      return regular+front*(-fall+.204*Math.exp(-((swept+.048)**2/.067))+
        .072*Math.sin(5*swept)+.024*Math.sin(15*b+.43));
    }
    if(style==="wavy")return regular-.28*front+.072*Math.sin(6*b)+.021*Math.sin(11*b);
    return regular-.385*front+.019*Math.sin(12*b);
  };
  function shape(a,b,hair,ring){
    const rise=Math.sin(a),vertical=Math.cos(a);
    ring??=headContour(head,rise);
    const side=Math.cos(b)*ring.width,brow=Math.max(0,-Math.sin(b));
    const z=headContourZ(head,ring,side,rise,Math.sin(b));
    const short=uniform || style==="cropped",tied=style==="ponytail" || style==="low-tail" || style==="bun";
    const part=style==="part"?.27:style==="side-swept"?-.39:style==="curtain" || style==="layered"?.03:2;
    const crest=Math.exp(-((side-part)**2/.013))*brow;
    const lift=style==="quiff"?.18:style==="wavy"?.105:.064;
    const flow=.017*Math.sin(8*b+2*a)+.014*Math.cos(14*b-3*a);
    const cover=!hair?0:short?.035:tied?.072:.106+vertical*(brow*lift+flow-.073*crest)+
      Math.max(0,rise)*.036*Math.sin(2*b+.9)*vertical;
    return [head.rx*side*(1+cover),head.center+head.ry*(rise+.063*Math.max(0,(-rise-.63)/.37)**2+Math.max(0,rise)*cover*.88),
      z*(1+cover)];
  }
  const slices=48;
  return [faceRows.length-1,11].map((rows,index)=>{
    const rings=index?null:faceRows.map(y=>headContour(head,y));
    const points=Array.from({length:slices},(_,column)=>{
      // Concentrate skin samples around the nose, eyelids and lips.
      const angle=2*Math.PI*column/slices;
      const b=index?angle:angle-.40*Math.cos(angle),low=index?hairline(b):-Math.PI/2;
      return Array.from({length:rows+1},(_,row)=>shape(index?low+(Math.PI/2-low)*row/rows:Math.asin(faceRows[row]),b,!!index,rings?.[row]));
    });
    return points.map((column,i)=>column.map((point,row)=>{
      if(row===rows || !row&&!index)return {point,normal:[0,row===rows?1:-1,0]};
      const tangent=sub(points[(i+1)%slices][row],points[(i+slices-1)%slices][row]);
      const up=sub(column[Math.min(row+1,rows)],column[Math.max(0,row-1)]);
      return {point,normal:unit(cross(up,tangent))};
    }));
  });
}

// Part, exposed forehead, fall at the temple, side length and curl.
// Values use head radii, so the fringe follows each person's brow and jaw.
const stationHaircuts={
  "swept-bob":[-.56,.58,.22,1.03,-.11],
  bob:[.30,.51,.26,.96,-.16],
  lob:[-.22,.65,.37,1.47,-.06],
  layered:[.14,.59,.28,1.78,.06],
  part:[.51,.64,.30,1.57,-.04],
  curtain:[-.05,.55,.19,1.38,-.09],
  "long-part":[.02,.71,.40,1.91,-.025],
  wave:[-.42,.68,.31,1.65,.105],
  "short-wave":[.45,.60,.34,.79,.11],
  fringe:[-.29,.24,.21,1.22,-.07],
  ponytail:[.31,.69,.48,0,0],
  "low-tail":[-.28,.54,.28,0,0],
  bun:[.18,.73,.55,0,0],
};
// All panels share indices and are uploaded with the cached head mesh.
// A strand starts on the parting, wraps around the brow and ends at
// the temple or cheek. Adjacent panels overlap at their tapered edges.
function hairSurface(mesh,rows,cols,point){
  const {vertices,triangles}=mesh;
  for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
    const index=vertices.length/6;
    vertices.push(...point(i/rows,j/cols));
    if(!i || !j)continue;
    const top=index-cols-1;
    triangles.push(top-1,top,index,top-1,index,index-1);
  }
}
function appendPartedHair(mesh,{rx,ry,rz,center},style){
  const [part,rise,fall,length,curl]=stationHaircuts[style]??stationHaircuts.part;
  const tied=!length;
  for(const side of [-1,1]){
    const heavy=side*part<0;
    const sweep=heavy?Math.abs(part):0;
    const curlEnd=style==="curtain"?.46:tied?.28:Math.min(.91,length*.69);
    hairSurface(mesh,14,8,(t,v)=>{
      const w=Math.sin(t*Math.PI),arc=smoothWalletStep(t);
      const a=part*(1-t)+side*((1.31+.48*v)*Math.sin(1.49*t)+.055*v*w);
      const edge=rise*(1-t)+fall*t-(.066+.19*sweep)*w+(.026+.044*sweep)*Math.sin(6*t);
      const lock=clamp((t-.69)/.31,0,1);
      const tips=.038*Math.sin(20*v+side)+.014*Math.sin(39*v);
      const y=edge+(.92-edge)*v*(1-arc*.77)-lock*lock*(curlEnd+fall+tips)+.09*w*v;
      const fit=1-.42*Math.max(0,y-.12)**2;
      const radius=fit*(1.095+.06*w+.014*Math.sin(v*24+5*t))+.035*arc+curl*.36*lock;
      const x=Math.sin(a)*(radius-.11*lock*lock),z=-Math.cos(a)*radius-.13*lock;
      return [rx*x,center+ry*y,rz*z,x+.064*Math.cos(v*20)*Math.cos(a),.86*Math.max(0,y)-.05,z];
    });
    // Keep individual tips visible below the main sweep, and turn them
    // back toward the side of the face instead of slicing across the brow.
    const bangs=style==="fringe",curtain=style==="curtain" || style==="layered";
    // Shorter strands following the temple stay loose even in a ponytail.
    if(tied || curtain)hairSurface(mesh,9,3,(t,u)=>{
      const wave=Math.sin(Math.PI*t);
      const a=1.02+.28*t+.045*wave+(u-.5)*(.11-.085*t);
      const y=.41-(tied?.72:.97)*t+.072*u*t;
      const r=1.08+.048*wave-.085*t*t;
      const x=side*Math.sin(a)*r,z=-Math.cos(a)*r-.072*t;
      return [rx*x,center+ry*y,rz*z,x,-.12,z+.12*(u-.5)];
    });
    const bands=bangs?6:tied?2:4;
    for(let k=0;k<bands;k++){
      const u=k/(bands-1),long=k===bands-1;
      const end=bangs && !long?part*(1-u)+side*(.09+u):side*(1.01+.32*u);
      hairSurface(mesh,12,4,(t,v)=>{
        const w=Math.sin(Math.PI*t),root=part+side*.07*u;
        const width=(tied?.056:bangs?.192:.126)*(.27+1.2*w)*(1-t**3);
        const spread=side*width*(v-.5);
        const turn=bangs?.77*t+.23*t*t:1-(1-t)**1.51;
        const a=root+(end-root)*turn+spread;
        const tip=bangs && !long?.14+.045*Math.cos(6*k+side*k):
          long?-(tied?.26:curlEnd+.15):.072-.34*u;
        const y0=bangs?.52:rise+.13+.09*u;
        const y=y0+(tip-y0)*t**(long?2.55:1.65)-
          w*(bangs?.132:tied?.074:curtain?.32:.124+.27*sweep)*(1-u*.72)+.02*Math.cos(8*t+k);
        const swell=.023*Math.sin(v*Math.PI);
        const r=(1-.43*Math.max(0,y-.12)**2)*(1.10+.102*w+swell)-.14*t**4;
        const x=Math.sin(a)*r,z=-Math.cos(a)*r-.088*t*t;
        return [rx*x,center+ry*y,rz*z,x+.44*(v-.5)*Math.cos(a),.87*y,z+.17*(v-.5)];
      });
    }
  }
}
function appendLooseHair(mesh,{rx,ry,rz,center},style){
  const [, , ,length,curl]=stationHaircuts[style]??stationHaircuts.part;
  const wavy=style==="wave" || style==="short-wave";
  hairSurface(mesh,9,32,(t,u)=>{
    const a=(u-.5)*4.21,flank=Math.abs(Math.sin(a)),flow=12*a+3*t;
    const bend=wavy?.083*Math.sin(t*9+3*a):.018*Math.sin(flow);
    const edge=length-.12*a*a/3+.052*Math.sin(8*a)+.038*Math.cos(11*a);
    const y=.34*(1-t)-edge*t;
    const width=1.114+.095*Math.sin(Math.PI*t)+flank*bend+curl*t*t+
      .047*Math.exp(-((y+.16)**2)/.072);
    const x=Math.sin(a)*width,z=Math.cos(a)*(width+.035)+.055*t-.14*Math.max(0,flank-.74)*t;
    return [rx*x,center+ry*y,rz*z,x+.05*Math.cos(flow),.12-.17*t,z+.092*Math.sin(flow)];
  });
}

function passengerHeadDetailVertices(head,figure,uniform){
  const style=figure?.hairStyle,longHair=!!figure?.longHair;
  const key=[head.rx,head.ry,head.rz,head.jaw,head.nose,head.spacing,head.eyeHeight,head.center,longHair,uniform,style].join("/");
  const cached=passengerHeadProfiles.get(key);
  if(cached){
    if(cached.frame!==portraitFrame){
      passengerHeadProfiles.delete(key);
      passengerHeadProfiles.set(key,cached);
      cached.frame=portraitFrame;
    }
    return cached;
  }
  const surfaces=passengerHeadColumns(head,longHair,uniform,style);
  const [skinHead,hairHead]=surfaces.map((columns,index)=>{
    const vertices=[],triangles=[];
    const rows=columns[0].length;
    for(const column of columns)for(const {point,normal} of column)vertices.push(...point,...normal);
    for(let column=0;column<columns.length;column++){
      const next=(column+1)%columns.length;
      for(let row=0;row<rows-1;row++){
        if(!index && faceLoops.some(({cx,cy,w})=>column>=cx-w && column<cx+w && row>=cy-2 && row<cy+2))continue;
        const a=column*rows+row,b=next*rows+row;
        triangles.push(a,a+1,b+1,a,b+1,b);
      }
    }
    if(!index)for(const patch of faceLoops)joinFaceLoops(head,vertices,triangles,patch);
    return {vertices,triangles};
  });
  const hair=[];
  // Share the helix vertices across adjacent faces, as on the skull.
  const {vertices,triangles}=skinHead;
  for(const side of [-1,1]){
    const {rx,ry,rz,center}=head;
    const ear=(a,r,depth)=>{
      const y=Math.cos(a),z=Math.sin(a);
      return [side*rx*depth,center+ry*(-.115+.243*r*y),rz*(.056+r*(.124*z+.036*y)),
        side*.84,(r<.69?-.42:.46)*y,(r<.69?-.56:.59)*z];
    };
    const rings=[[0,1.057],[.44,1.04],[.69,1.125],[.90,1.128],[1,1.067],[.89,.903]];
    const centerIndex=vertices.length/6,segments=16;
    vertices.push(...ear(0,...rings[0]));
    for(let i=1;i<rings.length;i++){
      const base=vertices.length/6;
      for(let j=0;j<segments;j++){
        vertices.push(...ear(side*Math.PI*2*j/segments,...rings[i]));
        const a=base+j,b=base+(j+1)%segments;
        if(i===1)triangles.push(centerIndex,a,b);
        else triangles.push(a-segments,a,b,a-segments,b,b-segments);
      }
    }
  }
  const {rx,ry,rz,center}=head;
  // Smooth overlapping ribbons follow the scalp and part. Round the hem
  // back toward the forehead instead of ending each lock in a detached spike.
  if(figure?.longHair && !uniform)appendPartedHair(hairHead,head,style);
  else if(!uniform && style!=="cropped"){
    const columns=surfaces[1],n=columns.length;
    const part=style==="side-swept"?-.39:style==="part"?.27:0;
    for(let i=0;i<n;i++){
      const at=(k,row,t,width,fall)=>{
        const angle=2*Math.PI*k/n,front=Math.max(0,-Math.sin(angle));
        const fringe=style==="fringe";
        const length=(.037+front*(fringe?.086:.119))*(.87+.14*Math.sin(10*angle));
        const sweep=(fringe?.07:.15*Math.tanh(5*(Math.cos(angle)-part)))*front;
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
  if(style==="bun"){
    // A low chignon tucked against the nape and clear of the cap brim.
    const bun=(a,b)=>{
      const x=Math.cos(a)*Math.cos(b),y=Math.sin(a),z=Math.cos(a)*Math.sin(b);
      return [rx*.415*x,center+ry*(.303*y-.234),rz*(1.016+.329*z),x,y,z];
    };
    for(let i=0;i<8;i++)for(let j=0;j<14;j++){
      const a=(i/8-.5)*Math.PI,b=j*Math.PI/7;
      surfaceStrip(hair,bun(a,b),bun(a+Math.PI/8,b),bun(a+Math.PI/8,b+Math.PI/7),bun(a,b+Math.PI/7));
    }
  }else if(style==="ponytail" || style==="low-tail"){
    const low=style==="low-tail";
    const rings=Array.from({length:9},(_,i)=>{
      const t=i/8;
      const width=rx*(.18+.22*Math.sin(Math.PI*t**.64)-.078*t);
      return {point:[rx*.12*t*t,center+ry*((low?-.37:.14)-1.35*t),
        rz*((low?.83:1.01)+.34*Math.sin(2.6*t)+.25*t)],radius:[width*.78,width]};
    });
    appendBodyProfile(hair,rings,null,12);
  }else if(figure?.longHair){
    appendLooseHair(hairHead,head,style);
  }
  const base=hairHead.vertices.length/6;
  for(let i=0;i<hair.length/6;i++)hairHead.triangles.push(base+i);
  hairHead.vertices.push(...hair);
  for(const geometry of [skinHead,hairHead]){
    geometry.vertices=Float32Array.from(geometry.vertices);
    geometry.triangles=Uint16Array.from(geometry.triangles);
  }
  const profile={geometry:[skinHead,hairHead],frame:portraitFrame};
  passengerHeadProfiles.set(key,profile);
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
  gl.uniform4f(portraitBounds,head.center,1/head.rx,1/head.ry,1/head.rz);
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
// A short closing stroke and a slower reopening. Keep it independent
// of the routing RNG, and skip all eyelid updates on distant figures.
function passengerBlink(p,time){
  const phase=p.blinkPhase??=(Math.imul(1+(p.number??0),2654435761)^
    Math.round(p.height*100000))>>>0;
  const t=(time+(phase>>>9)%5219)%(2430+phase%3053);
  if(t>=178)return 0;
  return Math.round(6*Math.min(1,t/60,(178-t)/98))/6;
}
function passengerFacialFeatures(p,head,distant,mouth,blink=0){
  const cached=restingFaces.get(p);
  const mask=p.figure?.mask,glasses=p.figure?.glasses;
  const glance=distant?0:p.eyeTurn??0,down=distant?0:Math.round((p.phoneLook??0)*3);
  if(!mouth && !blink && cached && cached.height===p.height && cached.figure===p.figure && cached.jaw===head.jaw &&
    cached.glance===glance && cached.down===down &&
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
  const front=[0,0,-1];
  for(const side of [-1,1]){
    const x=side*head.rx*head.spacing,y=head.center-head.ry*.019;
    const open=1-blink;
    const lid=[.18,head.eyeHeight*open,head.eyeHeight*.80*open,.044];
    const iris=[lid[0],lid[1],lid[2],.067];
    const center=eyeContour(head,side,0,0,[0,0,0,.059]);
    const drop=head.ry*head.eyeHeight*.47*blink;
    center[1]-=drop;
    const n=distant?12:24;
    let prev;
    for(let k=0;k<=n;k++){
      const a=2*Math.PI*k/n,u=Math.cos(a),v=Math.sin(a);
      const pt=eyeContour(head,side,u,v,lid);
      pt[1]-=drop*(1-u*u);
      if(prev){
        if(open)eyes.push(...center,...front,...pt,...front,...prev,...front);
        if(!distant && k<=n/2){
          const lift=q=>[q[0],q[1]+head.ry*.009,q[2]-head.rz*.006];
          appendQuad(facialHair,[prev,pt,lift(pt),lift(prev)],front);
        }
      }
      prev=pt;
    }
    // Clip the iris to the asymmetric lid aperture. Its top edge is
    // normally covered, including during a partial blink.
    if(open){
      const steps=distant?6:12;
      let upper,lower;
      for(let i=0;i<=steps;i++){
        const q=2*i/steps-1,u=q*.45-.006*side-.062*glance;
        const arc=Math.sqrt(1-q*q)*.055;
        const limit=Math.sqrt(1-u*u);
        const edge=v=>{
          const pt=eyeContour(head,side,u,v,iris);
          pt[1]-=drop*(1-u*u);
          return pt;
        };
        const focus=.006-.005*down;
        const hi=edge(clamp((arc+focus)/(head.eyeHeight*open),-limit,limit));
        const lo=edge(clamp((focus-arc)/(head.eyeHeight*.80*open),-limit,limit));
        if(i)appendQuad(pupils,[lower,lo,hi,upper],front);
        upper=hi;lower=lo;
      }
    }
    if(!distant && open>.6)facePatch(eyes,x-head.rx*(.027+.011*glance),y+head.ry*(.014-.005*down)-drop,head.rx*.016,head.ry*.010,head.rz*.079);
    const brow=p.figure?.browWidth??.023;
    const arc=(t,top)=>{
      const a=x+side*head.rx*(t*.428-.201);
      const b=y+head.ry*(.108+(p.figure?.browArch??.022)*Math.sin(Math.PI*t)-.008*t+
        top*brow*(.72+.26*Math.sin(t*Math.PI)-.69*t*t));
      return [a,b,passengerFaceDepth(head,a,b)-head.rz*.014];
    };
    const strokes=distant?3:7;
    for(let i=0;i<strokes;i++){
      const t=i/strokes,next=(i+1)/strokes;
      appendQuad(facialHair,[arc(t,0),arc(next,0),arc(next,1),arc(t,1)],front);
    }
  }
  if(p.figure?.glasses){
    const bridge=-passengerFaceDepth(head,head.rx*.106,head.center-.02*head.ry)/head.rz+.033;
    const rim=(x,y)=>[head.rx*x,head.center+head.ry*y,-head.rz*(bridge-.24*x*x)];
    const front=[0,0,-1];
    for(const side of [-1,1]){
      const loop=passengerProfileCircles.get(16);
      const lens=([a,b],scale)=>rim(side*.398+a*.303*scale,-.043+b*.139*scale);
      for(let i=0;i<loop.length;i++){
        const a=loop[i],b=loop[(i+1)%loop.length];
        appendQuad(pupils,[lens(a,.90),lens(b,.90),lens(b,1),lens(a,1)],front);
      }
      appendTube(pupils,rim(side*.701,-.043),[side*head.rx*1.058,head.center+.054*head.ry,head.rz*.085],.0015*stationMeters);
    }
    appendTube(pupils,rim(-.117,-.012),rim(.117,-.012),.0016*stationMeters);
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
    // Follow the vermilion border at rest, hinge the lower lip for speech.
    const lip=(u,v,lift)=>{
      const point=mouthContour(head,u,v,[p.figure?.lipWidth??.277,.033,.040,lift]);
      point[1]+=head.ry*(p.figure?.expression??0)*u*u;
      if(v<0)point[1]-=.105*head.ry*mouth*(1-u*u);
      return point;
    };
    for(const side of [-1,1]){
      if(!distant)facePatch(facialHair,head.rx*side*.122,head.center-head.ry*.337,head.rx*.029,head.ry*.008,.008*head.rz);
      let previous;
      const steps=distant?4:8;
      for(let j=0;j<=steps;j++){
        const a=Math.PI*.5*j/steps,u=side*Math.sin(a),v=Math.cos(a);
        const line=lip(u,.052*v,.058),low=lip(u,-.070*v,.058);
        const top=lip(u,v,.042),base=lip(u,-v,.042);
        if(previous){
          if(!distant){
            appendQuad(lips,[previous.line,line,top,previous.top],[0,.23,-.97]);
            appendQuad(lips,[previous.base,base,low,previous.low],[0,-.32,-.95]);
          }
          appendQuad(facialHair,[previous.low,low,line,previous.line],front);
        }
        previous={line,low,top,base};
      }
    }
  }
  const parts=[eyes,pupils,facialHair,lips];
  if(mouth || blink)return parts;
  const packed=parts.map(vertices=>new Float32Array(vertices));
  restingFaces.set(p,{height:p.height,figure:p.figure,jaw:head.jaw,uniform:p.uniform,mask,glasses,distant,glance,down,parts:packed});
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

function updatePassengerMeshes(time,firstPerson,p=passenger,recordedWallet=null,targetMeshes=humanMeshes,gpuHead=false,batch=null,distant=false,blink=0){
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
  if(!firstPerson)poseFacialFeatures(passengerFacialFeatures(p,head,distant,mouth,blink),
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
    if(limb.stationPaper)appendPassengerFareMedia(paper,limb.armJoints,true,pupils);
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

function appendPassengerFareMedia(out,{tip,wrist,side,offer=0},paper,ink=null){
  // Tip the printed face toward the clerk while retaining the grip point.
  const finger=unit(sub(tip,wrist));
  const length=offer?unit([finger[0]*(1-.34*offer),finger[1]*(1-offer)-.38*offer,finger[2]*(1-offer)-.92*offer]):finger;
  const palmNormal=unit([side*(.35-.30*offer),.82,.45]);
  const width=cross(palmNormal,length);
  const edge=unit(Math.hypot(...width)>.10?width:cross([0,0,1],length));
  const normal=cross(length,edge);
  const center=tip.map((value,index)=>value+normal[index]*.004*stationMeters);
  const end=paper && !stationUseShinkansen?.047:.075;
  appendHandObjectBox(out,center,edge,normal,length,[-.027,-.0005,-.010],[.027,.0006,end]);
  if(ink && offer){
    for(let i=0;i<3;i++){
      const x=.012-i*.009;
      appendHandObjectBox(ink,center,edge,normal,length,[x,.00065,.012],[x+.003,.00095,end-(i===2?.019:.009)]);
    }
  }
}

