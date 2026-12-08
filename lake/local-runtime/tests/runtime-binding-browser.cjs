// Optional browser check for the synthetic runtime fixture; requires Node 22+ and Chromium.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawn}=require('node:child_process');
const chrome=process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'lake-runtime-browser-'));
const child=spawn(chrome,['--headless=new','--enable-unsafe-swiftshader','--use-angle=swiftshader',
 '--remote-debugging-port=0','--no-first-run','--no-default-browser-check',
 '--disable-background-networking','--no-proxy-server', '--window-size=1280,720',
 '--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=20000) {
 const until=Date.now()+ms;
 do {const value=await fn();if(value)return value;await pause(150);}while(Date.now()<until);
 throw Error('Browser acceptance timed out');
}
let ws;
(async()=>{
 const port=await until(()=>{try{return fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0];}catch{return null;}});
 const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 ws=new WebSocket(pages.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise((ok,fail)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',fail,{once:true});});
 let id=0, errors=[];
 const pending=new Map();
 ws.addEventListener('message',event=>{
  const m=JSON.parse(event.data),done=pending.get(m.id);
  if(done){pending.delete(m.id);m.error?done[1](Error(m.error.message)):done[0](m.result);}
  if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);
 });
 function call(method,params={}){const thisId=++id;return new Promise((ok,fail)=>{pending.set(thisId,[ok,fail]);ws.send(JSON.stringify({id:thisId,method,params}));});}
 async function page(expression){
  const out=await call('Runtime.evaluate',{expression,returnByValue:true});
  if(out.exceptionDetails)throw Error(out.exceptionDetails.exception?.description||out.exceptionDetails.text);
  return out.result.value;
 }
 await call('Runtime.enable');await call('Page.enable');
 if(process.argv[3]==='--read-first'){
  const held=[],atImages=[];
  await call('Network.enable');
  await call('Network.setBlockedURLs',{urls:['https://*']});
  await call('Fetch.enable',{patterns:[{urlPattern:'*/runtime/lake-water.js'},{urlPattern:'*stage=images*'}]});
  ws.addEventListener('message',event=>{
   const m=JSON.parse(event.data);
   if(m.method==='Fetch.requestPaused'){
    const target=m.params.request.url.includes('stage=images')?atImages:held;
    target.push(m.params.requestId);
   }
  });
  await call('Page.addScriptToEvaluateOnNewDocument',{source:"addEventListener('lake-loader-ready',()=>{window.testLakeReady=true;});"});
  const url=process.argv[2]+'/app/index.html?prototype=experience&data=real&variant=B';
  async function click(selector){
   const point=await until(()=>page('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e)return null;e.scrollIntoView({block:"nearest"});const r=e.getBoundingClientRect(),p={x:r.x+r.width/2,y:r.y+r.height/2};return r.width&&e.contains(document.elementFromPoint(p.x,p.y))?p:null;})()'));
   await call('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
   await call('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
  }
  const term='concepts/a.md';
  async function readDirectory(){
   await click('.xp-directory-trigger');
   await click('.xp-directory .xp-topic-row');
   await click('.xp-directory input');
   const title=await page('LakeExperienceReal.create(LakeKnowledgeCatalog).materials.find(m=>m.id==='+JSON.stringify(process.argv[4])+').title');
   await call('Input.insertText',{text:term});
   await click('.xp-directory .xp-material-result');
   await until(()=>page("Boolean(document.querySelector('.xp-reader:not([hidden]) .lake-markdown'))"));
   assert.equal(await page('document.querySelector(".xp-reader h1").textContent'),title);
   await until(()=>page("/only-first-demo|source-initial-content/.test(document.querySelector('.xp-reader .lake-markdown')?.textContent)"));
   assert.equal(await page('Boolean(window.lakeExperienceReview||window.testLakeReady)'),false);
   await page('window.activeTestReader=document.querySelector(".xp-reader article");true');
  }
  async function confirmBack(){
   assert.equal(await page('document.querySelector(".xp-reader:not([hidden]) article")===window.activeTestReader'),true);
   await click('.xp-reader-heading nav button');
   assert.equal(await page('document.querySelector(".xp-directory input").value'),term);
  }
  await call('Page.navigate',{url});
  await readDirectory();
  // Relation metadata is already requested even while the lake and all fish are unavailable.
  await until(()=>page('performance.getEntriesByType("resource").some(e=>new URL(e.name).pathname.endsWith("/relations")&&e.responseEnd>0)'));
  assert.equal(await page('Boolean(window.lakeExperienceReview||window.testLakeReady)'),false);
  await until(()=>atImages.length);
  assert.equal(await page('Boolean(document.querySelector(".xp-reader .xp-image-pending"))'),true);
  assert.equal(await page('Boolean(document.querySelector(".xp-reader img[src]"))'),false);
  await Promise.all(atImages.splice(0).map(requestId=>call('Fetch.continueRequest',{requestId})));
  await until(()=>page('Boolean(document.querySelector(".xp-reader article img[src]")?.naturalWidth)'));
  await until(()=>held.length);
  await Promise.all(held.splice(0).map(requestId=>call('Fetch.continueRequest',{requestId})));
  await until(()=>page('Boolean(window.testLakeReady)'),45000);
  assert.equal(await page('lakeExperienceReview.snapshot().fishCount'),2);
  await confirmBack();
  await call('Fetch.disable');
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`const context=HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext=function(kind,...args){return kind.startsWith('webgl')?null:context.call(this,kind,...args);};`});
  await call('Page.navigate',{url:url+'&noGpuFixture=1'});
  await readDirectory();
  await until(()=>page('Boolean(document.querySelector("#lake-loader")?.shadowRoot.querySelector("button:not([hidden])"))'));
  await confirmBack();
  assert.deepEqual(errors,[]);
  console.log('Chromium: directory and reader work before WebGL, state survives scene start, portrait without WebGL can still read');
  return;
 }

 await call('Page.navigate',{url:process.argv[2]+'/app/index.html?prototype=experience&data=real&variant=B'});
 await until(()=>page('Boolean(globalThis.lakeExperienceReview && lakeExperienceReview.snapshot().materialCount===1)'));
 const material=await page('LakeExperienceReal.create(LakeKnowledgeCatalog,LakeExperienceContent).materials[0].id');
 assert.equal(material,process.argv[3]);
 await page('(()=>{const row=lakeKnowledgeReview.snapshot().bindings.find(r=>r.materialIds.includes('+JSON.stringify(material)+'));lakeExperienceReview.select(row.instanceId,'+JSON.stringify(material)+');lakeExperienceReview.skip();return true})()');
 const marker=JSON.stringify('synthetic bridge marker 67be91');
 await until(()=>page('Boolean(document.querySelector(".xp-reader article")?.textContent.includes('+marker+'))'));
 await page('(()=>{const s=document.querySelector(".xp-reader article select");s.value=[...s.options].find(o=>o.value.startsWith("source-")).value;s.dispatchEvent(new Event("change",{bubbles:true}));return true;})()');
 await until(()=>page('Boolean(document.querySelector(".xp-reader article .xp-meta")?.textContent.includes("_raw.md") && document.querySelector(".xp-reader article")?.textContent.includes('+marker+'))'));
 await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await call('Page.reload',{ignoreCache:true});
 await until(()=>page('Boolean(globalThis.lakeExperienceReview && lakeExperienceReview.snapshot().materialCount===1)'));
 assert.equal(await page('LakeCatalogMode'), 'real');
 assert.deepEqual(errors,[]);
 console.log('Chromium: material opened, original selected and read; portrait reload passed, no JavaScript exceptions');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
 ws?.close();child.kill();await pause(500);try{const target=fs.realpathSync(profile),temp=fs.realpathSync(os.tmpdir());if(path.dirname(target)===temp&&path.basename(target).startsWith('lake-runtime-browser-'))fs.rmSync(target,{recursive:true,force:true});}catch{}
});
