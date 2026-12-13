const logStorageKey="eg40-simulation-log-v1";
const maxLogEntries=1000;
const logSession=new Date().toISOString();
let simulationLog=[];
let logLaneNumber=null;
let logCopyRequest=0;
let logSaveTimer=null;
try{
  const saved=JSON.parse(localStorage.getItem(logStorageKey));
  if(Array.isArray(saved))simulationLog=saved.slice(-maxLogEntries)
    .filter(entry=>typeof entry?.at==="string" && typeof entry.category==="string" && typeof entry.message==="string");
}catch{}

const logPanel=byId("simulation-log-panel");
function refreshSimulationLog(){
  byId("simulation-log-count").textContent="（"+simulationLog.length+"件）";
  if(!logPanel.open)return;
  byId("simulation-log-text").value=simulationLog.slice(-120).reverse().map(entry=>
    entry.at.slice(11,23)+"Z　"+entry.category+"　"+entry.message+
    (entry.details?"　"+JSON.stringify(entry.details):"")
  ).join("\n");
}

function saveSimulationLog(){
  clearTimeout(logSaveTimer);
  logSaveTimer=null;
  try{
    localStorage.setItem(logStorageKey,JSON.stringify(simulationLog));
    return true;
  }catch{
    byId("simulation-log-note").textContent="ブラウザに履歴を残せません。再読み込み前にJSONを保存してください。";
    return false;
  }
}
function logEvent(category,message,details){
  if(logLaneNumber!==null)details={...details,lane:logLaneNumber};
  simulationLog.push({at:new Date().toISOString(),session:logSession,ms:Math.round(performance.now()),
    category,message,details});
  if(simulationLog.length>maxLogEntries)simulationLog.shift();
  if(logSaveTimer===null)logSaveTimer=setTimeout(saveSimulationLog,250);
  refreshSimulationLog();
}

window.addEventListener("pagehide",()=>{if(logSaveTimer!==null)saveSimulationLog();});
logPanel.addEventListener("toggle",refreshSimulationLog);
const serializeSimulationLog=()=>JSON.stringify({format:"eg40-simulation-log-v1",entries:simulationLog},null,2);
byId("simulation-log-copy").addEventListener("click",async()=>{
  const request=++logCopyRequest;
  const json=serializeSimulationLog();
  const status=byId("simulation-log-copy-status");
  const field=byId("simulation-log-copy-text");
  status.textContent="";
  try{
    await navigator.clipboard.writeText(json);
  }catch{
    if(request!==logCopyRequest)return;
    field.hidden=false;
    field.value=json;
    field.select();
    let copied=false;
    try{copied=document.execCommand("copy");}catch{}
    if(!copied){
      status.textContent="下に選択したJSONを ⌘C／Ctrl+C でコピーしてください。";
      return;
    }
  }
  if(request!==logCopyRequest)return;
  field.hidden=true;
  field.value="";
  status.textContent="ログのJSONをコピーしました。";
  byId("simulation-log-copy").focus({preventScroll:true});
});
byId("simulation-log-clear").addEventListener("click",()=>{
  simulationLog.length=0;
  logCopyRequest++;
  const field=byId("simulation-log-copy-text");
  const status=byId("simulation-log-copy-status");
  field.value="";
  field.hidden=true;
  status.textContent=saveSimulationLog()?"動作ログをクリアしました。":
    "画面の動作ログをクリアしました。ブラウザの保存履歴を消去できませんでした。";
  refreshSimulationLog();
});
byId("simulation-log-save").addEventListener("click",()=>{
  const url=URL.createObjectURL(new Blob([serializeSimulationLog()],{type:"application/json"}));
  const link=document.createElement("a");
  link.href=url;
  link.download="EG40-動作ログ-"+new Date().toISOString().replace(/[:.]/g,"-")+".json";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
});
window.addEventListener("error",event=>{
  logEvent("実行エラー",event.message||"実行エラー",{line:event.lineno,stack:event.error?.stack});
});
window.addEventListener("unhandledrejection",event=>{
  logEvent("実行エラー",String(event.reason),{stack:event.reason?.stack});
});
logEvent("シミュレーション","起動");
