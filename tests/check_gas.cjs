const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto'),zlib=require('node:zlib');
const {chromium}=require('playwright');
const dir=path.resolve(__dirname,'../dist/gate-simulator-gas');
let damage=false,requests=[];
const ctx=vm.createContext({
 console,DriveApp:{getFilesByName(name){
  assert.match(name,/^gate-[a-f0-9]{64}\.txt$/);
  const file=path.join(dir,"gate-data",name);
  let exists=fs.existsSync(file);
  return {hasNext:()=>exists,next(){exists=false;return {isTrashed:()=>false,getSize:()=>fs.statSync(file).size,
   getBlob:()=>({getDataAsString:()=>fs.readFileSync(file,'utf8')+(damage?'A':'')})}}};
 }},
 Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(algo,s,enc)=>[...new Int8Array(crypto.createHash(algo).update(s,enc).digest())]},
 HtmlService:{createHtmlOutput(html){return {html,setTitle(){return this},addMetaTag(name,content){this.html=this.html.replace('<head>','<head><meta name="'+name+'" content="'+content+'">');return this}}}}
});
vm.runInContext(fs.readFileSync(path.join(dir,'Code.gs'),'utf8'),ctx);
ctx.checkInstallation_();
for(const args of [['__proto__',0],['constructor',0],['eg40',-1],['eg40',vm.runInContext('DATA_.eg40.length',ctx)],['eg30',0.5],['eg30','0'],['../../private',1]])assert.throws(()=>ctx.getModelPart(...args));
damage=true;assert.throws(()=>ctx.getModelPart('eg40',0),/破損/);damage=false;
const sizes=vm.runInContext('Object.entries(DATA_).map(([name,a])=>[name,a.length])',ctx);
for(const [model,count] of sizes){
 const bytes=Buffer.from(Array.from({length:count},(_,i)=>ctx.getModelPart(model,i)).join(''),'base64');
 assert(zlib.gunzipSync(bytes).equals(fs.readFileSync(path.resolve(__dirname,'../dist/site',model+'.html'))));
}
(async()=>{
 const chrome=await chromium.launch({channel:"chrome",headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const p=await chrome.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(30000);
  const errors=[],other=[];
  p.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
  const html=ctx.doGet().html.replace('<head>',`<head><script>
    const google={script:{run:{withSuccessHandler(ok){return {withFailureHandler(fail){return {
     getModelPart(model,i){fetch('/data/'+model+'/'+i).then(async res=>{if(!res.ok)throw new Error('テストエラー');return res.text()}).then(ok,fail)}
    }}}}}}};
    </script>`);
  let fail=true;
  await p.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.href==='https://webapp.test/')return route.fulfill({contentType:"text/html; charset=utf-8",body:'<body style="margin:0"><iframe id="gas" style="width:100%;height:100%;border:none" sandbox="allow-scripts allow-same-origin allow-downloads allow-forms allow-popups allow-modals allow-top-navigation-by-user-activation" src="https://sandbox.test/"></iframe></body>'});
    if(u.href==='https://sandbox.test/')return route.fulfill({contentType:"text/html; charset=utf-8",body:html});
    const match=u.pathname.match(/^\/data\/(eg\d+)\/(\d+)$/);
    if(u.host==='sandbox.test'&&match){
     requests.push(match[1]);
     if(fail && match[2]==='1'){fail=false;return route.fulfill({status:503,body:"test"})}
     return route.fulfill({contentType:'text/plain',body:ctx.getModelPart(match[1],Number(match[2]))});
    }
    other.push(u.href.slice(0,80));return route.abort();
  });
  await p.goto('https://webapp.test/');
  const frame=p.frameLocator('#gas');
  await frame.getByText("もう一度試す").tap();
  for(const [model] of sizes){
    if(model!=='eg40')await frame.locator('#tab-'+model).tap();
    const f=frame.frameLocator('#panel-'+model+' iframe');
    await f.locator('#touch-start').tap();
    const ic=await f.locator('#touch-ic').boundingBox(),stick=await f.locator('#touch-stick').boundingBox();
    assert(ic.x>610 && stick.x<110);
    assert(await f.locator('#scene').isVisible());
    if(model==='eg40'){
      assert(requests.every(r=>r===model));
      const cdp=await p.context().newCDPSession(p);
      const point=(b,id)=>({id,x:b.x+b.width/2,y:b.y+b.height/2});
      const a=point(stick,1),b=point(ic,2);
      const touch=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
      await touch('touchStart',a);a.y-=50;await touch('touchMove',a);
      await f.getByText(/タッチできる位置です/).first().waitFor({state:'attached'});
      a.y+=50;await touch('touchMove',a);await touch('touchStart',a,b);
      await f.getByText(/IC読取完了/).first().waitFor({state:'attached'});
      await p.screenshot({path:path.join(__dirname,'../dist/gas-844.png')});
      await touch('touchEnd');
      await p.setViewportSize({width:390,height:844});await p.waitForTimeout(300);
      assert((await f.locator('#touch-stick').boundingBox()).y>460);
      await p.setViewportSize({width:844,height:390});
    }
    await f.locator('#touch-start').tap();
    console.log(model,'WebGL, touch OK');
  }
  await frame.locator('#file-menu').tap();
  const file=p.waitForEvent('download');
  await frame.locator('#save-settings').tap();
  const data=JSON.parse(fs.readFileSync(await (await file).path(),'utf8'));
  assert.deepEqual(Object.keys(data.models),['eg40','eg7000','eg30']);
  assert.deepEqual(errors,[]);assert.deepEqual(other,[]);
  console.log("All OK. No external requests.");
 }finally{await chrome.close()}
})();
