const optics = (() => {
  const radians = degrees => degrees * Math.PI / 180;
  const length = vector => Math.hypot(...vector);
  const subtract = (a, b) => a.map((value, axis) => value - b[axis]);
  const step = (point, direction, distance) => point.map((value, axis) => value + direction[axis] * distance);
  const normalize = vector => vector.map(value => value / length(vector));
  const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const clamp01 = value => Math.max(0,Math.min(1,value));
  const matte = {reflectance:65,gloss:0,roughness:.35};

  function clip(interval,origin,speed,low,high) {
    if(Math.abs(speed)<1e-9)return origin>=low && origin<=high;
    const a=(low-origin)/speed,b=(high-origin)/speed;
    interval[0]=Math.max(interval[0],Math.min(a,b));
    interval[1]=Math.min(interval[1],Math.max(a,b));
    return interval[0]<=interval[1];
  }

  function firstCabinetHit(origin,direction,range,cabinets) {
    let closest=null;
    for(const {profile,z0,z1,sign,x:offset=0} of cabinets){
      const slab=[0,closest??range];
      if(!clip(slab,origin[2],direction[2],z0,z1))continue;
      const x=(origin[0]-offset)*sign,dx=direction[0]*sign;
      const x0=x+dx*slab[0],x1=x+dx*slab[1];
      const left=Math.min(x0,x1),right=Math.max(x0,x1);
      for(let i=1;i<profile.length;i++){
        const a=profile[i-1],b=profile[i];
        if(a[0]>right)break;
        if(b[0]<left || a[0]===b[0])continue;
        const interval=[slab[0],Math.min(slab[1],closest??range)];
        if(!clip(interval,x,dx,a[0],b[0]))continue;
        const low=(b[1]-a[1])/(b[0]-a[0]),high=(b[2]-a[2])/(b[0]-a[0]);
        if(clip(interval,origin[1]-a[1]-low*(x-a[0]),direction[1]-low*dx,0,Infinity) &&
           clip(interval,origin[1]-a[2]-high*(x-a[0]),direction[1]-high*dx,-Infinity,0)){
          closest=interval[0];
        }
      }
    }
    return closest;
  }

  function reachesBody(point,anchor,cabinets) {
    if(!anchor || !cabinets.length)return true;
    const from=[anchor[0],point[1],anchor[1]];
    const path=subtract(point,from),distance=length(path);
    // An animated limb can't carry a hit through the solid housing.
    return distance<1e-6 || firstCabinetHit(from,normalize(path),distance,cabinets)===null;
  }

  // A pose is sampled by many beams in the same frame. Bound each
  // oriented box once in the two axes along the cabinet. This also
  // handles luggage, whose origin need not be the centre of the box.
  function boundParts(parts){
    for(const part of parts){
      const {center,axes,min,max}=part;
      let left=center[0],right=left,low=center[1],high=low;
      for(let i=0;i<3;i++){
        const x=axes[i][0],y=axes[i][1];
        left+=x*(x<0?max[i]:min[i]);
        right+=x*(x<0?min[i]:max[i]);
        low+=y*(y<0?max[i]:min[i]);
        high+=y*(y<0?min[i]:max[i]);
      }
      part.envelope=[left-1e-7,right+1e-7,low-1e-7,high+1e-7];
    }
    return parts;
  }
  function outside(bounds,x,y,endX,endY){
    return bounds && (x<bounds[0] && endX<bounds[0] || x>bounds[1] && endX>bounds[1] ||
      y<bounds[2] && endY<bounds[2] || y>bounds[3] && endY>bounds[3]);
  }

  function firstHit(origin, direction, range, target, cabinets=[]) {
    if (!target) return null;
    if(target.targets){
      let closest=null;
      for(const body of target.targets){
        const hit=firstHit(origin,direction,closest??range,body,cabinets);
        if(hit!==null)closest=hit;
      }
      return closest;
    }
    if (target.parts) {
      let closest = null;
      const x=origin[0],y=origin[1],endX=x+direction[0]*range,endY=y+direction[1]*range;
      for(const part of target.parts){
        if(outside(part.envelope,x,y,endX,endY))continue;
        const hit=boxEntry(origin,direction,closest??range,part,part.axes);
        if(hit!==null && reachesBody(step(origin,direction,hit),target.anchor,cabinets))closest=hit;
      }
      return closest;
    }
    return boxEntry(origin,direction,range,target);
  }

  function boxEntry(origin,direction,range,target,basis=null){
    // Project onto each local axis only when needed. Keep the original
    // slab test and early exit without allocating transformed vectors.
    const center=target.center;
    const dx=basis?origin[0]-center[0]:0,dy=basis?origin[1]-center[1]:0,dz=basis?origin[2]-center[2]:0;
    let enter = 0, exit = range;
    for (let axis = 0; axis < 3; axis++) {
      const u=basis?.[axis];
      const p=u?u[0]*dx+u[1]*dy+u[2]*dz:origin[axis],v=u?dot(u,direction):direction[axis];
      const low = target.min[axis], high = target.max[axis];
      if (Math.abs(v) < 1e-9) {
        if (p < low || p > high) return null;
        continue;
      }
      const a = (low-p)/v, b = (high-p)/v;
      enter = Math.max(enter, Math.min(a,b));
      exit = Math.min(exit, Math.max(a,b));
      if (enter > exit) return null;
    }
    return enter;
  }

  function boxSurface(origin,direction,range,box) {
    const interval=[0,range];
    let normal=null;
    for(let axis=0;axis<3;axis++){
      const previous=interval[0];
      if(!clip(interval,origin[axis],direction[axis],box.min[axis],box.max[axis]))return null;
      if(interval[0]>previous){
        normal=[0,0,0];
        normal[axis]=-Math.sign(direction[axis]);
      }
    }
    return normal && {distance:interval[0],normal};
  }

  function firstSurface(origin,direction,range,target,cabinets){
    let closest=null;
    const x=origin[0],y=origin[1],endX=x+direction[0]*range,endY=y+direction[1]*range;
    for(const body of target.targets ?? [target]){
      for(const part of body.parts ?? [body]){
        if(outside(part.envelope,x,y,endX,endY))continue;
        const offset=part.axes?subtract(origin,part.center):origin;
        const localOrigin=part.axes?part.axes.map(axis=>dot(axis,offset)):origin;
        const localDirection=part.axes?part.axes.map(axis=>dot(axis,direction)):direction;
        const hit=boxSurface(localOrigin,localDirection,closest?.distance??range,part);
        if(!hit)continue;
        const point=step(origin,direction,hit.distance);
        if(!reachesBody(point,body.anchor,cabinets))continue;
        const normal=part.axes?part.axes.map((_,i)=>part.axes.reduce((sum,axis,j)=>sum+axis[i]*hit.normal[j],0)):hit.normal;
        closest={point,normal,distance:hit.distance,body,part,
          material:part.material??body.material??{...matte,reflectance:body.reflectance??65}};
      }
    }
    return closest;
  }

  const lensSpacing=.014, opticalTraceLimit=.8;
  const samples=[[0,0,.40],[-1,0,.15],[1,0,.15],[0,-1,.15],[0,1,.15]];
  const transmitSpread=Math.tan(radians(2.5));

  function reflectiveAxes(beam,settings){
    const inward=beam.start[2]<0?1:-1;
    const yaw=radians(settings.yaw), pitch=radians(settings.pitch);
    const half=beam.nominalHalfWidth??Math.abs(beam.start[2]);
    const focusRuns=settings.axisCount===3?[.64,1,1.36]:[1];
    return focusRuns.map((fraction,index)=>{
      const channel=settings.axisCount===3?(inward===1?index:2-index):1;
      const origin=step(beam.start,[1,0,0],(channel-1)*.005);
      // JP2002197494A: paired axes meet at the same nominal height at
      // different transverse positions. The mount angles stay fixed when the lane moves.
      const run=half*fraction, rise=half*Math.tan(pitch), along=run*Math.tan(yaw);
      const vector=[along,rise,inward*run];
      const direction=normalize(vector);
      const horizontal=normalize(cross([0,1,0],direction));
      const vertical=cross(direction,horizontal);
      const receiver=step(origin,horizontal,lensSpacing);
      const focus=step(origin,vector,1);
      const viewAxis=normalize(subtract(focus,receiver));
      const limit=step(origin,direction,settings.max/100);
      const limitView=subtract(limit,receiver);
      const split=dot(limitView,horizontal)/dot(limitView,direction);
      return {channel,origin,direction,horizontal,vertical,receiver,viewAxis,split,focusDistance:length(vector)};
    });
  }

  function reflectedEnergy(hit,ray,returnRay,returnDistance,acceptance){
    const incidence=clamp01(-dot(hit.normal,ray));
    const exit=clamp01(dot(hit.normal,returnRay));
    const mirrorRay=step(ray,hit.normal,2*incidence);
    const {reflectance,gloss,roughness}=hit.material;
    const alignment=clamp01(dot(mirrorRay,returnRay));
    const specular=Math.exp(-2*(1-alignment)/roughness**2);
    // Sample weights represent fractions of total emitted power. The return
    // has a relative scale, including projected area and receiver distance.
    return reflectance*incidence*((1-gloss)*exit+gloss*specular)*acceptance*
      (.24/Math.max(returnDistance,.035))**2;
  }

  function physicalChannel(settings,target,cabinets,axis,previous){
    const {channel,origin,direction,horizontal,vertical,receiver,viewAxis,split,focusDistance}=axis;
    const triangulation=settings.mode==="triangulation";
    // Limited-reflective acceptance comes from the overlap of the two
    // apertures; the distance-setting variant uses a wider receiver.
    const receiveSigma=radians(triangulation?15:3.3);
    let received=0,near=0,far=0,weightedDistance=0,nearest=null;
    let end=step(origin,direction,opticalTraceLimit);
    for(const [h,v,weight] of samples){
      const ray=normalize(step(step(direction,horizontal,h*transmitSpread),vertical,v*transmitSpread));
      const obstruction=firstCabinetHit(origin,ray,opticalTraceLimit,cabinets);
      const range=obstruction??opticalTraceLimit;
      const hit=target&&firstSurface(origin,ray,range,target,cabinets);
      if(h===0&&v===0)end=hit?.point??step(origin,ray,range);
      if(!hit)continue;
      nearest=Math.min(nearest??Infinity,hit.distance);
      const returnPath=subtract(receiver,hit.point), distance=length(returnPath);
      if(distance<1e-6)continue;
      const returnRay=normalize(returnPath);
      const view=returnRay.map(value=>-value);
      const angle=Math.acos(clamp01(dot(view,viewAxis)));
      if(angle>receiveSigma*3)continue;
      const offset=step(hit.point,returnRay,1e-5);
      if(firstCabinetHit(offset,returnRay,distance-2e-5,cabinets)!==null ||
         firstHit(offset,returnRay,distance-2e-5,target,cabinets)!==null)continue;
      const energy=weight*reflectedEnergy(hit,ray,returnRay,distance,Math.exp(-.5*(angle/receiveSigma)**2));
      received+=energy;
      weightedDistance+=hit.distance*energy;
      if(triangulation){
        // JP2910132B2: split the focused spot between two photodiode
        // areas. Their balance indicates spot position separately from total light.
        const imagePosition=dot(view,horizontal)/Math.max(1e-6,dot(view,direction));
        const nearFraction=clamp01(.5+(split-imagePosition)/.025);
        near+=energy*nearFraction;
        far+=energy*(1-nearFraction);
      }
    }
    const level=Math.min(100,received);
    const threshold=previous?Math.max(0,settings.threshold-3):settings.threshold;
    const withinRange=!triangulation || near>far;
    const detected=level>0 && level>=threshold && withinRange;
    const signalScale=received>0?level/received:0;
    let state="clear";
    if(nearest!==null){
      if(detected)state="detected";
      else if(triangulation && level>=threshold && !withinRange)state="far";
      else if(!triangulation && level===0 && nearest<focusDistance)state="dead";
      else state="weak";
    }
    return {channel,state,hit:received>0?weightedDistance/received:nearest,received:level,
      near:near*signalScale,far:far*signalScale,origin,end};
  }

  function physicalReflective(beam,settings,target,cabinets,previous){
    const axes=reflectiveAxes(beam,settings);
    const channels=axes.map(axis=>physicalChannel(settings,target,cabinets,axis,
      previous?.channels?.some(channel=>channel.channel===axis.channel && channel.state==="detected")));
    // The current gate logic consumes one signal per head. Preserve the
    // individual optical-channel results for inspection.
    const active=channels.filter(channel=>channel.state==="detected");
    const visible=channels.filter(channel=>channel.hit!==null);
    const best=(active.length?active:visible.length?visible:channels)
      .reduce((best,next)=>next.received>best.received?next:best);
    return {...best,channels,deadEnd:beam.start};
  }

  function through(beam, target, cabinets=[]) {
    const path = subtract(beam.end, beam.start);
    const distance = length(path), direction = normalize(path);
    const hit = firstHit(beam.start, direction, distance, target,cabinets);
    const received = hit === null ? 100 : target.transmission;
    return {
      blocked: received < 50,
      end: hit !== null && received === 0 ? step(beam.start, direction, hit) : beam.end,
    };
  }

  function reflective(beam, settings, target, cabinets=[], previous=null) {
    if(settings.mode==="limited" || settings.mode==="triangulation"){
      return physicalReflective(beam,settings,target,cabinets,previous);
    }
    const yaw = radians(settings.yaw), pitch = radians(settings.pitch);
    const inward = beam.start[2] < 0 ? 1 : -1;
    const direction = [Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch),
                       inward*Math.cos(yaw)*Math.cos(pitch)];
    const min = settings.min / 100, max = settings.max / 100;
    const cabinetHit=firstCabinetHit(beam.start,direction,max,cabinets);
    const hit = firstHit(beam.start,direction,cabinetHit??max,target,cabinets);
    let state = "clear", received = 0;
    if (hit !== null) {
      if (hit < min) state = "dead";
      else {
        // Relative return from the test block. Reference distance: 24% of case length.
        received = Math.min(100, target.reflectance * (0.24 / Math.max(hit,0.01)) ** 2);
        state = received >= settings.threshold ? "detected" : "weak";
      }
    }
    const end = hit ?? cabinetHit ?? max;
    return {
      state, hit, received,
      deadEnd: step(beam.start, direction, Math.min(min,end)),
      end: step(beam.start, direction, end),
    };
  }
  return {through, reflective, reflectiveAxes, firstCabinetHit, boundParts, matte};
})();
