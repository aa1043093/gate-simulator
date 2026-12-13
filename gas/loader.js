const modelParts=__COUNTS__;
function requestPart(model,index){
  return new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(new Error("読み込みがタイムアウトしました。")),90000);
    google.script.run
      .withSuccessHandler(value=>{clearTimeout(timeout);resolve(value)})
      .withFailureHandler(error=>{clearTimeout(timeout);reject(new Error(error.message||"データを取得できません。"))})
      .getModelPart(model,index);
  });
}

function decodePart(data){
  if(typeof Uint8Array.fromBase64==="function")return Uint8Array.fromBase64(data);
  const text=atob(data),bytes=new Uint8Array(text.length);
  for(let i=0;i<text.length;i++)bytes[i]=text.charCodeAt(i);
  return bytes;
}

// A model is split on Base64 boundaries. Only one is unpacked at a time,
// including when users export settings for all three models.
async function modelHtml(model,title,panel){
  if(typeof DecompressionStream!=="function")
    throw new Error("このブラウザでは圧縮データを展開できません。最新版のChromeまたはSafariをお試しください。");
  const count=modelParts[model],parts=new Array(count);
  let received=0,next=0,failed=false;
  function update(){panel.dataset.loading=title+" を読み込んでいます… "+received+" / "+count}
  update();
  async function worker(){
    while(!failed && next<count){
      const index=next++;
      try{
        parts[index]=decodePart(await requestPart(model,index));
        received++;
        update();
      }catch(error){failed=true;throw error}
    }
  }
  await Promise.all([worker(),worker(),worker()]);
  panel.dataset.loading=title+" の3D画面を準備しています…";
  const stream=new Blob(parts).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

let pendingLoad=Promise.resolve();
function loadModel(tab){
  const model=modelKey(tab);
  if(modelFrames.has(model))return modelFrames.get(model);
  const panel=document.getElementById(tab.getAttribute("aria-controls"));
  panel.setAttribute("aria-busy","true");
  panel.dataset.loading=tab.textContent+" の読み込み待ち…";
  panel.replaceChildren();
  const ready=pendingLoad.then(async()=>{
    const html=await modelHtml(model,tab.textContent,panel);
    return new Promise((resolve,reject)=>{
      const frame=document.createElement("iframe");
      frame.title=tab.textContent+" シミュレータ";
      frame.allowFullscreen=true;
      frame.allow="fullscreen";
      frame.dataset.layout=layoutChoice.value;
      const timer=setTimeout(()=>reject(new Error("3D画面の起動がタイムアウトしました。")),60000);
      frame.addEventListener("load",()=>{
        clearTimeout(timer);
        const settings=frame.contentWindow?.simulatorSettings;
        if(settings)resolve(settings);
        else reject(new Error("画面を起動できませんでした。WebGLが利用できるか確認してください。"));
      },{once:true});
      frame.srcdoc=html;
      panel.append(frame);
    });
  }).catch(error=>{
    modelFrames.delete(model);
    const box=document.createElement("div"),msg=document.createElement("p"),retry=document.createElement("button");
    box.className="load-failure";
    msg.textContent=tab.textContent+" を開けません。"+error.message;
    retry.textContent="もう一度試す";
    retry.onclick=()=>selectModel(tab);
    box.append(msg,retry);
    panel.replaceChildren(box);
    throw error;
  }).finally(()=>panel.removeAttribute("aria-busy"));
  pendingLoad=ready.catch(()=>{});
  modelFrames.set(model,ready);
  return ready;
}
