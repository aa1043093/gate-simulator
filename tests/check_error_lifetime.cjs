const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const api=vm.runInNewContext(fs.readFileSync(__dirname+'/../src/tickets/fare.js','utf8')+
 '\n({newFareState,beginCardRead,releaseCardRead,advanceFare,releaseFareTraveler,addFareCredit,consumeFareCredit,displayedFareCredit})',
 {model:{extras:{}}});
for(const side of ['tx','rx'])for(const response of ['declined','sequence','balance','unfinished']){
 function error(){
  const s=api.newFareState();api.beginCardRead(s,side,'adult',0,response==='unfinished'?'sf':response,'A');
  if(response==='unfinished')api.releaseCardRead(s,50);
  const at=response==='unfinished'?500:150;
  api.advanceFare(s,at,false);assert.equal(s.errorKind,response);
  assert.equal(s.errorMinimumUntil,at+2000);return {s,at};
 }
 {
  const {s,at}=error();api.advanceFare(s,at+1999,false);assert.equal(s.errorKind,response);
  api.advanceFare(s,at+2000,false);assert.equal(s.errorKind,null);
 }
 {
  const {s,at}=error();
  s.errorTrack=1;
  api.advanceFare(s,at+1000,true);api.advanceFare(s,at+2500,true);
  assert.equal(s.errorKind,response);
  assert.equal(api.releaseFareTraveler(s,2),false);
  assert.equal(api.releaseFareTraveler(s,1),true);
  assert.equal(s.errorKind,null);
 }
 {
  const {s,at}=error();
  s.errorTrack=1;
  assert.equal(api.releaseFareTraveler(s,1),true);
  assert.equal(s.errorKind,null);
 }
 {
  const {s,at}=error();
  api.advanceFare(s,at+1999,true);
  assert.equal(s.errorKind,response);
  api.advanceFare(s,at+2000,true);
  assert.equal(s.errorKind,null,"Another person still occupying the passage cannot extend an outside error");
 }
 if(response==="unfinished")for(const short of [false,true]){
  const {s,at}=error();
  assert(api.beginCardRead(s,side,"adult",at+1900,"balance","B"));
  if(short)api.releaseCardRead(s,at+1950);
  api.advanceFare(s,at+2000,false);
  assert.equal(s.errorKind,null,"Starting a retry does not extend the first timeout");
  const next=at+(short?2400:2050);
  api.advanceFare(s,next,false);
  assert.equal(s.errorKind,short?"unfinished":"balance");
  assert.equal(s.errorMinimumUntil,next+2000);
 }
}
{
 const state=api.newFareState();
 const first=api.addFareCredit(state,"adult","ICカード");
 const second=api.addFareCredit(state,"child","きっぷ");
 api.addFareCredit(state,"adult","定期券");
 assert.equal(api.displayedFareCredit(state,20),first);
 api.consumeFareCredit(state,first,500);
 assert.equal(api.displayedFareCredit(state,500),null);
 assert.equal(api.displayedFareCredit(state,549),null);
 assert.equal(api.displayedFareCredit(state,550),second);
 api.advanceFare(state,4499,false);
 assert.equal(state.credits.length,2);
 api.advanceFare(state,4500,false);
 assert.equal(state.credits.length,0);
 assert.equal(api.displayedFareCredit(state,4500),null);
}
console.log('両方向のICエラー寿命、正券モニタの50ms消灯、複数の余りを1回の猶予で消去することを確認');
