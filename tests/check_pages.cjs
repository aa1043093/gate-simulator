const {chromium}=require("playwright"),http=require("node:http"),fs=require("node:fs"),assert=require("node:assert/strict");
(async()=>{
  const browser=await chromium.launch({channel:"chrome",headless:true,args:["--enable-unsafe-swiftshader"]});
  let server;
  try{
    let url=process.argv[2];
    if(!url){
      server=http.createServer((req,res)=>{
        const file=req.url.split("?")[0].replace(/^\/gate-simulator\//,"")||"index.html";
        if(!/^(index|eg40|eg7000|eg30)\.html$/.test(file)){res.writeHead(404);res.end();return;}
        res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});
        fs.createReadStream(__dirname+"/../dist/site/"+file).pipe(res);
      });
      await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
      url="http://127.0.0.1:"+server.address().port+"/gate-simulator/";
    }
    const p=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:844,height:390}});
    const errors=[],requests=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('response',r=>{if(r.request().resourceType()==="document")requests.push([r.status(),r.url()])});
    p.setDefaultTimeout(50000);
    await p.goto(url,{waitUntil:'domcontentloaded'});
    for(const model of ["eg40","eg7000","eg30"]){
      if(model!=="eg40")await p.locator("#tab-"+model).tap();
      const panel=p.locator("#panel-"+model);
      await panel.locator('iframe').waitFor();
      await p.locator("#panel-"+model+":not([aria-busy])").waitFor();
      const f=p.frameLocator("#panel-"+model+" iframe");
      assert(await f.locator("body.phone").isVisible());
      assert.equal(await f.locator("#station-group-count").count(),1);
      assert.equal(await f.locator("#party-door-list").count(),1);
      assert.equal(await f.locator("#station-counter-style option[value=glass]").count(),1);
      assert.equal(await f.getByText("範囲で解除",{exact:true}).count(),0);
      const surfaces=await f.locator("#layout-surface,#layout-surface-inside")
        .evaluateAll(nodes=>nodes.map(select=>Array.from(select.options,o=>o.value)));
      assert.equal(surfaces.length,2);
      assert(surfaces[0].length>1);
      assert.deepEqual(surfaces[0],surfaces[1]);
      await f.locator("#monitor-open").evaluate(el=>el.click());
      if(model==="eg40"){
        await f.locator("#monitor-route-tab").tap();
        const reset=f.locator("#monitor-reset-enable"),apply=f.locator("#monitor-apply-route");
        for(const enabled of [true,false]){
          await reset.tap();
          assert.equal(await reset.getAttribute("aria-pressed"),String(enabled));
          const a=await reset.boundingBox(),b=await apply.boundingBox(),label=await f.locator("#monitor-reset-label").boundingBox();
          assert(Math.abs(a.y-b.y)<1 && Math.abs(a.height-b.height)<1);
          assert(Math.abs(label.y+label.height/2-(a.y+a.height/2))<1.5);
          assert.equal(label.x+label.width/2<a.x+a.width/2,enabled);
          assert(b.x+b.width<=844 && b.y+b.height<=390);
        }
      }
      await f.locator("#monitor-settings-tab").tap();
      const switches=f.locator("#monitor-detection-options button");
      const numbers=await switches.evaluateAll(items=>items.map(b=>parseInt(b.getAttribute("aria-label"))));
      assert(numbers.length>0 && numbers.every((n,i)=>!i || n>numbers[i-1]));
      const first=switches.first(),checked=await first.getAttribute("aria-checked");
      await first.tap();
      assert.notEqual(await first.getAttribute("aria-checked"),checked);
      await f.locator("#monitor-settings-cancel").tap();
      await f.locator("#monitor-close").tap();
      await f.locator("#touch-start").tap();
      await f.locator("#touch-ic").waitFor();
      assert(await f.locator("#scene").isVisible());
      const stick=await f.locator("#touch-stick").boundingBox(),ic=await f.locator("#touch-ic").boundingBox();
      assert(stick.x<120 && ic.x>600 && ic.y+ic.height<390);
      if(model==="eg40"){
        assert.equal(requests.length,2);
        await p.screenshot({path:"/tmp/gate-pages-landscape.png"});
        // Exercise the native path, then an embedded browser denying fullscreen.
        const toggle=f.locator("#fullscreen-toggle");
        await toggle.tap();
        await f.locator('#fullscreen-toggle[aria-pressed="true"]').waitFor();
        assert(await f.locator("#touch-nav").isHidden());
        await toggle.tap();
        await f.locator('#fullscreen-toggle[aria-pressed="false"]').waitFor();
        await toggle.evaluate(button=>{
          Object.defineProperty(button.ownerDocument,"fullscreenEnabled",{configurable:true,value:false});
        });
        await toggle.tap();
        await p.locator("body.viewer-expanded").waitFor();
        assert(await p.locator(".model-nav").isHidden());
        assert(await f.locator("#touch-nav").isHidden());
        const expanded=await f.locator("#simulation-screen").boundingBox();
        assert.deepEqual(expanded,{x:0,y:0,width:844,height:390});
        assert((await f.locator("#touch-stick").boundingBox()).y>stick.y);
        await p.setViewportSize({width:390,height:844});
        await p.waitForTimeout(350);
        assert((await f.locator("#touch-stick").boundingBox()).y>450);
        await toggle.tap();
        await p.locator(".model-nav").waitFor();
        assert(await f.locator("#touch-nav").isVisible());
        assert(await f.locator("#touch-ic").isVisible());
        await p.setViewportSize({width:844,height:390});
      }
      await f.locator("#touch-start").tap();
      console.log(model,"OK");
    }
    if(!await p.locator("#save-settings").isVisible())await p.locator("#file-menu").tap();
    const [download]=await Promise.all([p.waitForEvent("download"),p.locator("#save-settings").tap()]);
    await p.locator("#settings-file").setInputFiles({name:download.suggestedFilename(),
      mimeType:"application/json",buffer:fs.readFileSync(await download.path())});
    await p.locator("#settings-result").filter({hasText:"3機種の設定を読み込みました"}).waitFor({timeout:7000});
    await p.locator("#settings-result").waitFor({state:"hidden",timeout:5500});
    console.log("settings round trip OK");
    console.log(requests,errors);assert.deepEqual(errors,[]);
  }finally{if(server)server.close();await browser.close()}
})();
