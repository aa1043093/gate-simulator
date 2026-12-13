let resetButtonView=null;

function resetLaneForCabinet(cabinet,end){
  const connected=layoutLanes.filter(lane=>lane.valid &&
    laneSides.some(side=>lane.faceData[side].cabinet===cabinet && lane.faceData[side].profile));
  const front=connected.find(lane=>lane.faceData[cabinet.front].cabinet===cabinet);
  if(front && (front.mode==="both" || front.mode===end))return front;
  return connected.find(lane=>lane.mode==="both" || lane.mode===end)??front??connected[0];
}

function drawResetButtons(picking=false){
  for(const cabinet of physicalCabinets){
    const offset=gateRenderPose(cabinet,facePose({cabinet,side:cabinet.front}));
    for(const {side,end,mesh} of resetButtonMeshes){
      if(side!==cabinet.front)continue;
      if(picking){
        const lane=resetLaneForCabinet(cabinet,end);
        if(lane)draw({...mesh,color:[(layoutLanes.indexOf(lane)+1)/255,0,0,1]},offset,true);
      }else draw(mesh,offset);
    }
  }
}

// Read a single pixel of button IDs with the cabinet depth already populated,
// so a button hidden behind another cabinet cannot trigger a reset.
const resetButtonPicker=gl.createFramebuffer();
const resetButtonColor=gl.createTexture();
const resetButtonDepth=gl.createRenderbuffer();
gl.bindTexture(gl.TEXTURE_2D,resetButtonColor);
gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
gl.bindTexture(gl.TEXTURE_2D,null);
gl.bindRenderbuffer(gl.RENDERBUFFER,resetButtonDepth);
gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,1,1);
gl.bindFramebuffer(gl.FRAMEBUFFER,resetButtonPicker);
gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,resetButtonColor,0);
gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,resetButtonDepth);
const resetButtonPickerReady=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
gl.bindFramebuffer(gl.FRAMEBUFFER,null);

canvas.addEventListener("dblclick",event=>{
  if(!resetButtonPickerReady || !resetButtonView || !isOperating() ||
     event.button!==0 || document.pointerLockElement===canvas)return;
  const rect=canvas.getBoundingClientRect();
  const w=canvas.width,h=canvas.height;
  const x=Math.floor((event.clientX-rect.left)*w/rect.width);
  const y=h-1-Math.floor((event.clientY-rect.top)*h/rect.height);
  if(x<0 || y<0 || x>=w || y>=h)return;

  gl.bindFramebuffer(gl.FRAMEBUFFER,resetButtonPicker);
  gl.viewport(-x,-y,w,h);
  gl.uniformMatrix4fv(viewProjection,false,resetButtonView);
  gl.disable(gl.DITHER);
  gl.clearColor(0,0,0,1);
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  gl.colorMask(false,false,false,false);
  drawCabinetMeshes();
  for(const lane of [...layoutLanes,...detachedFaces])withGateDrawing(lane,()=>drawSvgSurfaces(lane));
  gl.colorMask(true,true,true,true);
  drawResetButtons(true);
  const pixel=new Uint8Array(4);
  gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  gl.viewport(0,0,w,h);
  gl.enable(gl.DITHER);
  if(pixel[0])resetGateLane(layoutLanes[pixel[0]-1],"筐体ボタン");
});
