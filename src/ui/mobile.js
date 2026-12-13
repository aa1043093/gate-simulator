// Touch is an input to the same movement and transaction code as the keyboard.
// Per-pointer ownership allows steering, looking and holding an IC card together.
if(window.matchMedia && window.MutationObserver){
  const body=document.body,stick=byId("touch-stick"),thumb=byId("touch-thumb");
  const layoutMedia=window.matchMedia("(max-width: 760px), (pointer: coarse) and (max-width: 1180px)");
  const pages=[...byId("touch-nav").querySelectorAll("button")];
  const taps=byId("touch-ic"),original=byId("passenger-start");
  let stickId=null,icId=null,preference="auto";
  const fingers=new Map();
  function resetStick(){
    stickId=null;
    Object.assign(touchStick,{forward:0,lateral:0,target:null});
    thumb.style.transform="";
    schedule();
  }
  function stopCard(){
    if(icId===null)return;
    icId=null;
    taps.setAttribute("aria-pressed","false");
    endPassengerTap();
  }
  function release(){
    resetStick();
    stopCard();
    if(fingers.size)pointer=null;
    fingers.clear();
  }
  window.releaseMobileInput=release;
  const closeMenus=()=>{for(const el of byId("view-toolbar").querySelectorAll("details"))el.open=false;};
  function sheet(name){
    release();
    closeMenus();
    body.dataset.sheet=name;
    for(const page of pages)page.setAttribute("aria-pressed",String(page.dataset.sheet===name));
    if(name==="station" || name==="settings"){
      if(name==="station")showSettingsPage("station");
      else if(settingsPage==="station")showSettingsPage("run");
      const aside=workspace.querySelector("aside");
      aside.scrollTop=name==="station"?aside.querySelector(".settings-head").offsetHeight:0;
      byId("settings-"+settingsPage).scrollIntoView({block:"nearest",inline:"nearest"});
    }
    schedule();
  }
  for(const page of pages)page.onclick=()=>sheet(body.dataset.sheet===page.dataset.sheet?"play":page.dataset.sheet);
  function reflect(){
    if(!mobileLayout)return;
    const active=!byId("traveler-actions").hidden;
    body.toggleAttribute("data-playing",active);
    if(!active)body.removeAttribute("data-media");
    if(touchStick.target && touchStick.target!=="camera" && touchStick.target!==passenger)resetStick();
    if(!active)stopCard();
    byId("touch-start").textContent=active?"操作終了":"旅客を操作";
    byId("touch-media").setAttribute("aria-pressed",String(body.hasAttribute("data-media")));
    byId("touch-next").hidden=!active || byId("passenger-next").disabled;
    for(const [proxy,target] of [["start","passenger-start"],["ic","passenger-tap"],["insert","magnetic-insert"],
        ["take","magnetic-take"],["dash","passenger-dash"]]){
      const source=byId(target),button=byId("touch-"+proxy);
      button.disabled=source.disabled;
      if(proxy==="dash")button.setAttribute("aria-pressed",source.getAttribute("aria-pressed"));
    }
    const lane=byId("layout-active"),direction=byId("lane-status");
    byId("touch-state").textContent=[lane,direction].map(s=>s.selectedOptions[0]?.textContent).filter(Boolean).join(" ・ ");
    stick.setAttribute("aria-label",active?"旅客の移動":"カメラの移動");
  }
  const watcher=new MutationObserver(reflect);
  window.setSimulatorLayout=value=>{
    preference=value;
    mobileLayout=value==="mobile" || value==="auto" && layoutMedia.matches;
    body.classList.toggle("phone",mobileLayout);
    byId("local-layout").value=value;
    watcher.disconnect();
    if(mobileLayout){
      watcher.observe(byId("traveler-controls"),{subtree:true,attributes:true,attributeFilter:["hidden","disabled","aria-pressed"]});
      watcher.observe(byId("layout-active"),{childList:true});
      reflect();
    }
    if(mobileLayout)sheet("play");
    else{
      release();
      delete body.dataset.sheet;
    }
    fitSettings();
  };
  const localChoice=byId("local-layout");
  localChoice.onchange=()=>{
    try{localStorage.setItem("gate-layout-ui",localChoice.value);}catch{}
    window.setSimulatorLayout(localChoice.value);
  };
  layoutMedia.addEventListener("change",()=>window.setSimulatorLayout(preference));
  let initialLayout=window.frameElement?.dataset.layout;
  if(!initialLayout)try{initialLayout=localStorage.getItem("gate-layout-ui");}catch{}
  window.setSimulatorLayout(initialLayout||"auto");
  for(const id of ["layout-active","lane-status"])byId(id).addEventListener("change",reflect);
  for(const [name,id] of [["start","passenger-start"],["next","passenger-next"],["dash","passenger-dash"],
      ["insert","magnetic-insert"],["take","magnetic-take"]]){
    byId("touch-"+name).onclick=()=>{byId(id).click();reflect();};
  }
  byId("touch-media").onclick=()=>{body.toggleAttribute("data-media");reflect();};
  for(const id of ["passenger-start","station-start","station-wave-now","station-group-now","station-group-random","replay-open"]){
    byId(id).addEventListener("click",()=>{if(mobileLayout)sheet("play");});
  }
  byId("view-toolbar").addEventListener("click",e=>{
    if(!mobileLayout)return;
    for(const d of byId("view-toolbar").querySelectorAll("details"))if(!d.contains(e.target))d.open=false;
    if(body.dataset.sheet!=="play")sheet("play");
  });
  document.addEventListener("keydown",event=>{if(mobileLayout && event.key==="Escape" && !document.querySelector("dialog[open]"))sheet("play");});
  function moveStick(e){
    if(e.pointerId!==stickId)return;
    const rect=stick.getBoundingClientRect(),r=rect.width*.32;
    const x=e.clientX-rect.left-rect.width/2,y=e.clientY-rect.top-rect.height/2;
    const len=Math.hypot(x,y),scale=r/Math.max(len,r);
    thumb.style.transform="translate("+x*scale+"px,"+y*scale+"px)";
    const strength=clamp((len/r-.13)/.87,0,1)/Math.max(len,.01);
    touchStick.forward=-y*strength;
    touchStick.lateral=x*strength;
    schedule();
  }
  stick.onpointerdown=e=>{
    if(stickId!==null || e.button!==0 || replay.view || stationRespawn || passenger?.stationHeldBy || monitorIsModal())return;
    e.preventDefault();
    stickId=e.pointerId;
    stick.setPointerCapture(e.pointerId);
    touchStick.target=passenger||"camera";
    if(passenger){
      cancelManualFenceMotion(passenger);
      lastMotionTime=null;
      passenger.travelHeading=null;
    }
    moveStick(e);
  };
  stick.onpointermove=moveStick;
  taps.onpointerdown=e=>{
    if(icId!==null || e.button!==0 || taps.disabled)return;
    e.preventDefault();
    icId=e.pointerId;
    taps.setPointerCapture(icId);
    startPassengerTap();
    taps.setAttribute("aria-pressed",String(!!passenger?.cardHeld));
  };
  taps.onkeydown=e=>{if(!e.repeat && [" ","Enter"].includes(e.key)){e.preventDefault();startPassengerTap();}};
  taps.onkeyup=e=>{if([" ","Enter"].includes(e.key))endPassengerTap();};
  for(const type of ["pointercancel","pointerup","lostpointercapture"]){
    stick.addEventListener(type,e=>{if(stickId===e.pointerId)resetStick();});
    taps.addEventListener(type,e=>{if(icId===e.pointerId)stopCard();});
    canvas.addEventListener(type,e=>{
      if(!fingers.delete(e.pointerId))return;
      pointer=fingers.size===1?[...fingers.values()][0]:null;
    });
  }
  window.addEventListener("blur",release);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)release();});
  window.addEventListener("orientationchange",release);
  byId("touch-console").oncontextmenu=e=>e.preventDefault();
  canvas.addEventListener("pointerdown",e=>{
    if(!mobileLayout)return;
    closeMenus();
    if(body.dataset.sheet!=="play"){sheet("play");sceneControlPressPoint=null;e.stopImmediatePropagation();return;}
    if(e.pointerType!=="touch")return;
    fingers.set(e.pointerId,{id:e.pointerId,x:e.clientX,y:e.clientY});
    canvas.setPointerCapture(e.pointerId);
    if(fingers.size>1){pointer=null;sceneControlPressPoint=null;e.stopImmediatePropagation();}
  },true);
  canvas.addEventListener("pointermove",e=>{
    const point=fingers.get(e.pointerId);
    if(!point)return;
    const [a,b]=fingers.values();
    const distance=()=>Math.hypot(a.x-b.x,a.y-b.y);
    const before=b?distance():0;
    if(!b){
      fingers.set(e.pointerId,{id:e.pointerId,x:e.clientX,y:e.clientY});
      return;
    }
    point.x=e.clientX;point.y=e.clientY;
    const after=distance();
    if(before>5 && after>5)zoomView(clamp(before/after,.7,1.4));
    e.stopImmediatePropagation();
  },true);
}
