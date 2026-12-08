/* PROTOTYPE: three immersive layouts on the existing lake route.
 * ?prototype=experience&variant=A|B|C. Explicit data=real uses a local read-only snapshot.
 * Answers the stage-0 visual question; not the production data/navigation layer.
 */
(function(root){
 'use strict';
 const query=new URLSearchParams(location.search);
 if(query.get('prototype')!=='experience')return;
 const real=query.get('data')==='real',config=root.LAKE_EXPERIENCE_PROTOTYPE,fixture=real?root.LakeExperienceReal.create(root.LakeKnowledgeCatalog,root.LakeExperienceContent):root.LakeExperienceDemo,reviewMode=query.get('review')==='1';
 const originalLayout=root.createKnowledgeLayout;
 root.createKnowledgeLayout=catalog=>originalLayout(catalog,real?undefined:fixture.displayCoats).map(r=>{const tier=r.knowledge.materialCount>=12?0:r.knowledge.materialCount>=6?1:2;return{...r,tier,knowledge:{...r.knowledge,tier}};});
 for(const file of ['experience-prototype','fish-knowledge-map','fish-reader']){
  const link=document.createElement('link');link.rel='stylesheet';link.href='runtime/'+file+'.css';document.head.append(link);
 }
 document.documentElement.classList.add('xp-mode');
 const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),lerp=(a,b,t)=>a+(b-a)*t;
 const smooth=t=>{t=clamp(t);return t*t*(3-2*t);},out=t=>1-(1-clamp(t))**3;
 const angle=(a,b,t)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 function quaternion(m){
  const trace=m[0]+m[4]+m[8];let x,y,z,w,s;
  if(trace>0){s=Math.sqrt(trace+1)*2;w=s/4;x=(m[5]-m[7])/s;y=(m[6]-m[2])/s;z=(m[1]-m[3])/s;}
  else if(m[0]>m[4]&&m[0]>m[8]){s=Math.sqrt(1+m[0]-m[4]-m[8])*2;w=(m[5]-m[7])/s;x=s/4;y=(m[3]+m[1])/s;z=(m[6]+m[2])/s;}
  else if(m[4]>m[8]){s=Math.sqrt(1+m[4]-m[0]-m[8])*2;w=(m[6]-m[2])/s;x=(m[3]+m[1])/s;y=s/4;z=(m[7]+m[5])/s;}
  else{s=Math.sqrt(1+m[8]-m[0]-m[4])*2;w=(m[1]-m[3])/s;x=(m[6]+m[2])/s;y=(m[7]+m[5])/s;z=s/4;}
  return [x,y,z,w];
 }
 function blendRotation(a,b,t){
  let qa=quaternion(a),qb=quaternion(b),dot=qa.reduce((s,v,i)=>s+v*qb[i],0);
  if(dot<0){qb=qb.map(v=>-v);dot=-dot;}
  const theta=Math.acos(clamp(dot,-1,1)),den=Math.sin(theta);
  let q=dot>.9995?qa.map((v,i)=>lerp(v,qb[i],t)):qa.map((v,i)=>(v*Math.sin((1-t)*theta)+qb[i]*Math.sin(t*theta))/den);
  const length=Math.hypot(...q);q=q.map(v=>v/length);const[x,y,z,w]=q;
  return new Float32Array([1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w),2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w),2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y)]);
 }
 const splitStartup=real&&typeof root.LakeRuntimeRevision==='string';
 // Layout and paint the lake independently of the verified relation scan.
 // The first selected fish can use the already settled graph synchronously.
 if(splitStartup&&fixture.materials.length>1)fixture.loadRelations().catch(()=>{});
 let early=null;
 function createExperiencePrototype(bridge,layout=bridge.layout){
  let fish=bridge?.fish??[],schoolLabels=null;
  const byId=new Map(layout.map(r=>[r.id,r])),materials=new Map(fixture.materials.map(m=>[m.id,m]));
  let variant=['A','B','C'].includes(query.get('variant'))?query.get('variant'):'A';
  let selected=null,actor=null,start=null,phase='overview',phaseAge=0,lastTime=null,front=null,pending=null,pendingMaterial=null,footprints=[],hovered=null,presentation=null,returnStart=null,backgroundIds=[],swimmer=null,motionState=null;
  const motionTrace=[];
  let lastPointerX=null,lastPointerY=null;
  let orbitYaw=0,orbitPitch=0,orbitMatrix=null,orbitDrag=null,dragClick=null;
  const focusOrigin={x:.43,y:.49},zoomOffset={x:0,y:0},shownOffset={x:0,y:0};
  let picked=null,following=false,lensScale=1,locateZoom=1,hoverEdge=null,upperCaption=null;
  let cameraAim={...focusOrigin};
  const cameraVelocity={x:0,y:0,lens:0};
  let pendingPreview=null;
  let directoryQuery='',directoryDomain=null,directoryTopic=null,directReading=false;
  let opened=null,material=null,openOnArrival=null,hoverMaterial=null,focusMaterial=null,compare=false,reduce=matchMedia('(prefers-reduced-motion: reduce)').matches,zoom=1,queuedFrame=query.get('frame'),manual=false;
  const shell=el('div',undefined,'xp-shell');shell.dataset.xpUi='';document.body.append(shell);
  // Animate only the two decorative layers. An inherited root variable would
  // invalidate the knowledge reader, node captions and hidden controls too.
  const lakeShade=el('div',undefined,'xp-lake-shade'),interfaceShade=el('div',undefined,'xp-interface-shade');
  lakeShade.setAttribute('aria-hidden','true');interfaceShade.setAttribute('aria-hidden','true');
  document.querySelector('main').append(lakeShade);shell.prepend(interfaceShade);
  let lastPresence=null;
  function setPresence(value){
   if(value===lastPresence)return;lastPresence=value;
   const opacity=String(value);lakeShade.style.opacity=opacity;interfaceShade.style.opacity=opacity;
  }
  const frontCanvas=el('canvas',undefined,'xp-front-fish');frontCanvas.setAttribute('aria-hidden','true');document.body.append(frontCanvas);const frontContext=frontCanvas.getContext('2d');
  const header=el('header',undefined,'xp-masthead'),seal=el('span','湖','xp-seal'),name=el('span','知识湖','xp-lake-name'),demo=el('span','','xp-demo');
  const directoryButton=el('button','目录','xp-directory-trigger');directoryButton.type='button';
  directoryButton.onclick=()=>{
   if(directReading)returnToFish();
   else{directoryDomain=null;panel('directory');}
  };
  header.append(name,directoryButton);shell.append(header);
  const greeting=el('div');greeting.hidden=true;
  const domains=el('div',undefined,'xp-domains');shell.append(domains);
  const label=el('button',undefined,'xp-topic-label');label.hidden=true;label.onclick=()=>select(hovered);shell.append(label);
  const panelEl=el('section',undefined,'xp-directory xp-surface');panelEl.hidden=true;panelEl.setAttribute('aria-label','知识湖目录');shell.append(panelEl);
  const focus=el('section',undefined,'xp-focus');focus.hidden=true;shell.append(focus);
  const top=el('div',undefined,'xp-focus-heading'),eyebrow=el('p','','xp-eyebrow'),title=el('h1',''),meta=el('p','','xp-meta'),returnButton=el('button','归湖','xp-return');returnButton.setAttribute('aria-label','归湖');returnButton.title='归湖';returnButton.onclick=exit;
  const titlesButton=el('button','资料','xp-titles-trigger');titlesButton.onclick=()=>{focus.classList.toggle('show-titles');syncState();};top.append(title,titlesButton,returnButton);focus.append(top);
  const nodeLayer=el('div',undefined,'xp-nodes');focus.append(nodeLayer);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.classList.add('xp-relations');svg.setAttribute('aria-hidden','true');focus.prepend(svg);
  const relationInk=createFishRelationInk(svg,edge=>setAttentionInput(null,edge));
  const fishMap=LakeFishKnowledgeMap.create({host:focus,onLocate:locateMaterial,onPreview:id=>locateMaterial(id,true),onHover:(id,edge)=>{
   if(id!==pendingPreview)pendingPreview=null;
   relationInk.clearHover();setAttentionInput(id,edge);
  }});
  const materialList=el('aside',undefined,'xp-material-list xp-surface');materialList.setAttribute('aria-label','专题资料');focus.append(materialList);
  const reader=el('section',undefined,'xp-reader xp-surface');reader.hidden=true;reader.setAttribute('aria-label','资料阅读');shell.append(reader);
  const readingView=root.LakeFishReader.create(reader,fixture,{real,prioritizeText:splitStartup,onBack:returnToFish,
   backText:()=>directReading?'← 返回目录':'← 返回鱼中',onMode:value=>{
   compare=value;phase=value?'compare':'reading';syncState();
  }});
  const status=el('div','','xp-status');status.setAttribute('role','status');shell.append(status);
  const review=el('aside',undefined,'xp-review');review.dataset.xpUi='';
  const prev=el('button','‹'),variantLabel=el('span'),next=el('button','›'),frames=el('select'),play=el('button','播放选鱼'),skip=el('button','跳过'),stateText=el('span','','xp-state');
  prev.setAttribute('aria-label','上一种界面');next.setAttribute('aria-label','下一种界面');frames.setAttribute('aria-label','查看动作分镜');
  const frameNames={overview:'整湖',directory:'目录',depart:'发力脱群',breach:'破水跃出',approach:'游近屏前',brake:'制动侧转',focus:'正侧知识',reading:'资料阅读',compare:'版本对照',return:'跃回入水',connect:'接库界面'};
  for(const [key,name]of Object.entries(frameNames)){const option=el('option',name);option.value=key;frames.append(option);}
  frames.onchange=()=>seek(frames.value);prev.onclick=()=>changeVariant(-1);next.onclick=()=>changeVariant(1);
  play.onclick=()=>{manual=false;if(selected!==null){exit();pending=selected;}else select(layout[0]?.id);};skip.onclick=skipAnimation;
  review.append(el('span',real?'正式知识库预览':'设计样片','xp-prototype-tag'),prev,variantLabel,next,frames,play,skip,stateText);if(reviewMode)document.body.append(review);
  const domainButtons=new Map();for(const d of fixture.catalog.domains){const b=el('button',undefined,'xp-domain-label');b.append(el('span',d.title));b.onclick=()=>panel('directory',d.id);domains.append(b);domainButtons.set(d.id,b);}
  function attach(scene){
   bridge=scene;fish=scene.fish;
   schoolLabels=createSchoolLabels({buttons:domainButtons,domains:fixture.catalog.domains,layout,bridge});
   domains.hidden=false;if(reviewMode)review.hidden=false;
   window.addEventListener('lake-ink-ready',scene.requestFrame);
   if(splitStartup)window.dispatchEvent(new Event('lake-domain-labels-mounted'));
  }
  if(bridge)attach(bridge);else{domains.hidden=true;review.hidden=true;}
  function setVariant(value){variant=value;document.documentElement.dataset.xpVariant=variant;variantLabel.textContent=variant+' · '+config.variants.find(v=>v.id===variant).name;const u=new URL(location.href);u.searchParams.set('variant',variant);history.replaceState(null,'',u);bridge?.requestFrame();}
  function changeVariant(direction){const keys=['A','B','C'];setVariant(keys[(keys.indexOf(variant)+direction+3)%3]);}
  function announce(text){status.textContent=text;}
  function panel(kind,domainId){
   opened=opened===kind&&!domainId?null:kind;panelEl.hidden=!opened;
   if(domainId){directoryDomain=domainId;directoryTopic=null;}
   if(splitStartup&&opened==='directory')domainId=directoryDomain;directoryButton.setAttribute('aria-expanded',String(!!opened));
   syncState();
   if(!opened)return;
   panelEl.replaceChildren();const nav=el('div',undefined,'xp-panel-navigation');
   for(const [key,text]of [['directory','领域'],['changes','近况'],['connect','接入'],['settings','设置']]){const b=el('button',text);b.classList.toggle('active',opened===key);b.onclick=()=>{opened=null;panel(key);};nav.append(b);}
   const close=el('button','收起');close.onclick=()=>panel(opened);nav.append(close);panelEl.append(nav);
   if(kind==='directory'){

    const input=el('input');input.placeholder='查找';input.setAttribute('aria-label','查找领域专题资料');const list=el('div',undefined,'xp-directory-list');if(splitStartup)input.value=directoryQuery;panelEl.append(input,list);
    const render=()=>{const q=input.value.trim().toLowerCase();list.replaceChildren();
     const add=(group,r,domainTitle='')=>{const b=r.knowledge,matched=b.materialIds.filter(id=>{const m=materials.get(id);return m&&(m.title+' '+(m.representations??[]).map(p=>p.label+' '+(p.path??'')).join(' ')).toLowerCase().includes(q);});
      if(q&&!b.title.toLowerCase().includes(q)&&!domainTitle.toLowerCase().includes(q)&&!matched.length)return false;
      const row=el('button',undefined,'xp-topic-row'),membership=b.role==='solitary'?b.domainIds.map(id=>fixture.catalog.domains.find(d=>d.id===id)?.title).filter(Boolean).join('、'):'';
      row.append(el('span',b.title),el('small',b.materialCount+' 份资料'+(membership?' · '+membership:'')));row.onclick=()=>{
       if(splitStartup&&document.documentElement.dataset.ready!=='yes'){directoryTopic=directoryTopic===r.id?null:r.id;render();list.querySelector('[data-directory-topic="'+r.id+'"]')?.focus({preventScroll:true});return;}
       panel(opened);select(r.id);
      };row.dataset.directoryTopic=r.id;group.append(row);
      if(q||directoryTopic===r.id)for(const id of (q?matched:b.materialIds)){const m=materials.get(id),item=el('button',m.title,'xp-material-result');item.onclick=()=>{panel(opened);if(splitStartup)openFromDirectory(id);else select(r.id,id);};group.append(item);}return true;
     };
     for(const d of fixture.catalog.domains){if(domainId&&d.id!==domainId)continue;const group=el('section');group.append(el('h3',d.title));let any=false;
      for(const r of layout.filter(r=>r.knowledge.role==='subject'&&r.knowledge.domainIds.includes(d.id)))any=add(group,r,d.title)||any;
      if(any)list.append(group);
     }
     const solitary=layout.filter(r=>r.knowledge.role==='solitary'&&(!domainId||r.knowledge.domainIds.includes(domainId)));
     if(solitary.length){const group=el('section');group.append(el('h3','未归入专题'));let any=false;for(const r of solitary)any=add(group,r)||any;if(any)list.append(group);}
     if(!list.children.length)list.append(el('p','尚未找到这个名称。','xp-empty'));
    };input.oninput=()=>{directoryQuery=input.value;directoryTopic=null;render();};render();setTimeout(()=>{if(input.isConnected)input.focus();},30);
   }else if(kind==='connect'){
    if(real){panelEl.append(el('h2','Solomon 知识库'),el('p',fixture.catalog.domains.length+' 个领域 · '+fixture.catalog.subjects.length+' 个专题 · '+fixture.materials.length+' 份资料','xp-meta'),el('p','只读快照 · '+(fixture.snapshot.capturedAt??'时间未记录'),'xp-meta'));}
    else{panelEl.append(el('h2','接入 Solomon 知识库'));
     const input=el('input');input.value='/sources/my-solomon';input.setAttribute('aria-label','知识库目录示例');
     const b=el('button','预览接入后的湖','xp-primary');b.onclick=()=>{panel(opened);greeting.hidden=true;name.textContent='我的知识湖';announce('接入完成画面 · 合成演示');};panelEl.append(input,el('p','资料保留在自己的知识库中。','xp-meta'),b);}
   }else if(kind==='changes'){
    panelEl.append(el('h2','近况'));
    if(real)panelEl.append(el('p','当前快照 · '+(fixture.snapshot.capturedAt??'时间未记录'),'xp-meta'),el('p','尚未建立跨快照变化记录。','xp-meta'));
    else{for(const [text,detail]of [['交互叙事','新增 2 份资料'],['阅读札记','更新提炼版'],['工程笔记','整理 1 组重复资料']]){const row=el('button',undefined,'xp-topic-row');row.append(el('span',text),el('small',detail));row.onclick=()=>{panel(opened);select(layout.find(r=>r.knowledge.title===text)?.id);};panelEl.append(row);}panelEl.append(el('p','以上为变化回顾的合成示例。','xp-meta'));}
   }else{
    panelEl.append(el('h2','设置'));
    const row=el('label',undefined,'xp-setting'),check=el('input');check.type='checkbox';check.checked=reduce;check.onchange=()=>reduce=check.checked;row.append(check,el('span','减少进入与退出动效'));
    const calm=el('button','平息水面','xp-primary');calm.onclick=()=>bridge?.water()?.clear();panelEl.append(row,calm);
    const studio=el('a','鱼纹试色','xp-primary');studio.href='pigments.html'+(real?'?from=real':'');panelEl.append(studio);
   }
  }
  function topic(){return byId.get(selected)?.knowledge;}
  function select(id,materialId){
   if(!bridge||id===null||id===undefined||!byId.has(id))return;
   if(selected===id&&phase!=='return'){if(materialId){if(actor.experienceMaterials.visible)read(materialId);else openOnArrival=materialId;}return;}
   if(selected===id&&phase==='return'){pending=id;pendingMaterial=materialId||null;return;}
   if(selected!==null&&id!==selected){pending=id;pendingMaterial=materialId||null;exit();return;}
   if(splitStartup) root.LakeMarkdown.prepare().catch(()=>{});
   selected=id;openOnArrival=materialId||null;material=hoverMaterial=focusMaterial=null;compare=false;reader.hidden=true;opened=null;panelEl.hidden=true;greeting.hidden=true;zoom=1;label.hidden=true;hovered=null;motionTrace.length=0;
   orbitYaw=orbitPitch=0;orbitMatrix=null;
   picked=hoverEdge=null;following=false;lensScale=locateZoom=1;cameraAim={...focusOrigin};
   pendingPreview=null;cameraVelocity.x=cameraVelocity.y=cameraVelocity.lens=0;
   zoomOffset.x=zoomOffset.y=shownOffset.x=shownOffset.y=0;
   const f=fish.find(f=>f.id===id),p=bridge.screen(f),range=bridge.range(f),pose=bridge.pose(f);
   // The native record remains a moving return anchor, outside all lake interactions.
   f.experienceDetached=true;bridge.contacts.delete(id);f.depthAvoiding=false;f.depthAvoidRole=null;
   actor={...f,history:f.history.map(h=>({...h})),instanceBins:bridge.modelFor(f),pigmentBins:null,pigmentCamera:null,poseProjection:null};
   start={screen:p,range,pose,size:bridge.size(f),view:bridge.view(f),heading:f.heading};swimmer=LakeExperienceSwim.create({x:p.x,y:p.y,front:0},f.heading,{aspect:innerWidth/innerHeight});motionState=swimmer.state;focus.classList.remove('show-titles');phase='depart';phaseAge=0;lastTime=null;manual=false;front=null;
   const b=topic();eyebrow.textContent=fixture.catalog.domains.find(d=>b.domainIds.includes(d.id))?.title||'';title.textContent=b.title;meta.textContent='';focus.hidden=false;
   actor.experienceMaterials={ids:[...new Set(b.materialIds)],active:null,related:new Set(),visible:false};
   buildNodes();if(bridge.isFrozen())skipAnimation();else syncState();bridge?.requestFrame();
  }
  const nodes=new Map(),lines=[];
  const captionSizes=new ResizeObserver(entries=>{
   for(const entry of entries){
    const n=nodes.get(entry.target.parentElement?.dataset.materialId);
    if(n&&entry.contentRect.width&&(n.width!==entry.contentRect.width||n.height!==entry.contentRect.height)){
     n.width=entry.contentRect.width;n.height=entry.contentRect.height;
    }
   }
  });
  function buildNodes(){
   captionSizes.disconnect();
   nodeLayer.replaceChildren();svg.replaceChildren();materialList.replaceChildren();nodes.clear();lines.length=0;const b=topic();
   const heading=el('div',undefined,'xp-list-heading'),search=el('input');heading.append(el('span','鱼中所知'),el('small',b.materialCount+' 份'));search.placeholder='在此专题中查找';search.setAttribute('aria-label','查找专题资料');materialList.append(heading,search);
   const list=el('div');materialList.append(list);
   actor.experienceMaterials.ids.forEach((id,i)=>{
    const m=materials.get(id);
    const button=el('button',undefined,'xp-node');button.hidden=true;button.setAttribute('aria-label','打开资料 '+m.title);button.dataset.materialId=id;button.onclick=()=>read(id);
    const caption=el('span',m.title,'xp-node-title');button.append(caption);nodeLayer.append(button);
    const row=el('button',undefined,'xp-knowledge-row');row.dataset.materialId=id;row.append(el('small',String(i+1).padStart(2,'0')),el('span',m.title));row.onclick=()=>read(id);list.append(row);
    button.onpointerenter=row.onpointerenter=e=>{if(!followsScenePointer(e))setHoveredMaterial(id);};
    button.onpointerleave=row.onpointerleave=e=>{if(!followsScenePointer(e)&&hoverMaterial===id)setHoveredMaterial(null);};
    button.onfocus=row.onfocus=()=>{relationInk.clearHover();hoverEdge=hoverMaterial=null;focusMaterial=id;syncAttention();};
    button.onblur=row.onblur=()=>{if(focusMaterial===id)focusMaterial=null;syncAttention();};
    nodes.set(id,{button,row,title:m.title,caption});captionSizes.observe(caption);
   });
   search.oninput=()=>{const q=search.value.trim();for(const n of nodes.values())n.row.hidden=!!q&&!n.title.includes(q);};
   const prepared=fixture.cachedRelations?.();
   updateRelations(prepared??fixture.relations);
   if(!prepared&&fixture.loadRelations&&nodes.size>1){
    const target=actor;
    fixture.loadRelations().then(relations=>{
     if(actor!==target||phase==='return')return;
     updateRelations(relations);bridge?.requestFrame();
    }).catch(()=>{});
   }
  }
  function updateRelations(next){
   svg.replaceChildren();lines.length=0;
   for(const r of next){if(!nodes.has(r.from)||!nodes.has(r.to))continue;const line=document.createElementNS(svg.namespaceURI,'line');line.dataset.from=r.from;line.dataset.to=r.to;svg.append(line);lines.push({...r,element:line});}
   const relations=lines.map(({from,to})=>({from,to}));
   actor.experienceMaterials.relations=relations;
   actor.experienceMaterials.bindingKey=JSON.stringify([actor.experienceMaterials.ids,relations]);
   // Classify once per topic so the presentation stays steady as the fish bends and its particles move.
   const limits=config.denseKnowledge;
   const dense=nodes.size>=limits.minimumMaterials||lines.length>=limits.minimumRelations;
   actor.experienceMaterials.dense=dense;
   svg.classList.toggle('is-dense',dense);
   nodeLayer.classList.toggle('is-dense',dense);
   relationInk.rebuild(lines);
   fishMap.setTopic([...nodes].map(([id,n])=>({id,title:n.title})),lines);
  }
  function followsScenePointer(e){return e.pointerType==='mouse'&&phase==='focus';}
  function setAttentionInput(id,edge=null){
   id=id??null;
   if(hoverMaterial===id&&hoverEdge?.from===edge?.from&&hoverEdge?.to===edge?.to)return;
   hoverMaterial=id;hoverEdge=edge;syncAttention();
  }
  function setHoveredMaterial(id){setAttentionInput(id);}
  function locateMaterial(id,preview=false){
   if(phase!=='focus'||!nodes.has(id))return;
   pendingPreview=null;
   const positions=actor.experienceParticlePositions,point=positions?.get(id);
   if(!point){
    // A map can appear a frame before the GPU has published its first positions.
    if(preview)pendingPreview=id;
    else{following=false;read(id);}
    return;
   }
   if(following&&picked===id)return;
   picked=id;hoverMaterial=hoverEdge=focusMaterial=null;
   // Compose a close-up around the material while leaving the opposite end of
   // the fish in view. Use the live pose even when the user has rotated it.
   const visible=[point,...Array.from(positions.values()).filter(p=>p.weight>.15)];
   const xs=visible.map(p=>p.x),ys=visible.map(p=>p.y);
   const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
   const eccentricity=Math.min(1,Math.abs(2*point.x-left-right)/Math.max(.05,right-left));
   locateZoom=1.65-.28*eccentricity;
   const nextZoom=following?locateZoom:Math.max(zoom,locateZoom);
   const growth=nextZoom/(presentation.bodyLengthPx/(config.foreground.width*innerWidth));
   function frameAxis(center,lo,hi,minAim,maxAim){
    return clamp(lo<=hi?clamp(center,lo,hi):(lo+hi)/2,minAim,maxAim);
   }
   cameraAim={
    x:frameAxis(focusOrigin.x,.07+(point.x-left)*growth,.91-(right-point.x)*growth,.20,.76),
    y:frameAxis(focusOrigin.y,.13+(point.y-top)*growth,.80-(bottom-point.y)*growth,.33,.62)
   };
   zoom=nextZoom;following=true;
   relationInk.clearHover();syncAttention();bridge?.requestFrame();
  }
  function syncAttention(){
   if(!actor)return;
   const edge=phase==='focus'?hoverEdge:null;
   const active=phase==='focus'?(edge?null:hoverMaterial??focusMaterial??picked):material;
   const m=actor.experienceMaterials,related=m.related;
   m.active=active;m.edgeEnds=new Set(edge?[edge.from,edge.to]:[]);related.clear();
   for(const line of lines){
    if(line.from===active)related.add(line.to);
    if(line.to===active)related.add(line.from);
   }
   for(const [id,n]of nodes){
    n.button.classList.toggle('highlight',id===active);
    n.button.classList.toggle('is-related',m.edgeEnds.has(id)||related.has(id));
    n.button.classList.toggle('is-named',id===active||m.edgeEnds.has(id));
    n.row.classList.toggle('highlight',id===active);
    n.button.classList.toggle('selected',id===picked);
   }
   fishMap.setAttention(active,edge,picked);
  }
  function openArrivalMaterial(){
   const id=openOnArrival;openOnArrival=null;
   if(id&&nodes.has(id))read(id);
  }
  function openFromDirectory(id){
   directReading=true;reader.hidden=false;
   readingView.open(id,false);reader.querySelector('button')?.focus({preventScroll:true});
   bridge?.requestFrame();
  }
  function returnToFish(){
   if(directReading){
    directReading=false;reader.hidden=true;compare=false;phase=selected===null?'overview':'focus';
    opened=null;panel('directory');bridge?.requestFrame();return;
   }
   phase='focus';reader.hidden=true;compare=false;hoverEdge=hoverMaterial=focusMaterial=null;syncState();
   const target=nodes.get(material)?.button;
   if(target&&!target.hidden)target.focus({preventScroll:true});
  }
  function read(id){
   if(!nodes.has(id))return;
   picked=material=id;hoverEdge=null;reader.hidden=false;readingView.open(id,false);
   reader.querySelector('button')?.focus({preventScroll:true});bridge?.requestFrame();
  }
  function exit(){if(selected===null||phase==='return')return;returnStart=presentation;swimmer=LakeExperienceSwim.create({x:presentation?.p.x??start.screen.x,y:presentation?.p.y??start.screen.y,front:motionState?.front??0},motionState?.heading??start.heading,{aspect:innerWidth/innerHeight,velocity:motionState?.vx!==undefined?{x:motionState.vx,y:motionState.vy,front:motionState.vf}:undefined});reader.hidden=true;compare=false;phase='return';phaseAge=0;manual=false;lastTime=null;
   if(bridge.isFrozen())skipAnimation();else syncState();
   bridge?.requestFrame();
  }
  function finishReturn(){const real=fish.find(f=>f.id===selected);if(real){delete real.experienceDetached;delete real.experienceAnchor;}bridge.contacts.delete(selected);selected=null;actor=null;front=null;picked=hoverEdge=null;following=false;lensScale=1;phase='overview';phaseAge=0;focus.hidden=true;reader.hidden=true;material=null;compare=false;nodes.clear();lines.length=0;syncState();if(pending!==null){const next=pending,m=pendingMaterial;pending=null;pendingMaterial=null;select(next,m);}}
  function skipAnimation(){if(selected===null)return;if(phase==='return'){land();finishReturn();}else{phase='focus';phaseAge=0;manual=true;openArrivalMaterial();syncState();}}
  function syncState(){
   if(phase!=='focus')endOrbitDrag();
   const visible=['focus','reading','compare'].includes(phase),listOpen=phase==='focus'&&focus.classList.contains('show-titles');
   fishMap.setVisible(phase==='focus'&&!listOpen&&!opened);
   document.documentElement.dataset.xpState=phase;frames.value=phase in frameNames?phase:'focus';stateText.textContent=(frameNames[phase]||phase)+(real?' · 正式知识库':' · 合成资料');
   focus.classList.toggle('show-knowledge',visible);materialList.inert=!listOpen;nodeLayer.inert=phase!=='focus';titlesButton.setAttribute('aria-expanded',String(listOpen));
   if(actor){actor.experienceMaterials.visible=visible;syncAttention();}
  }
  function land(){const real=fish.find(f=>f.id===selected);if(real){const p=bridge.screen(real);bridge.water()?.drop(p.x,p.y,2.3,-.18);}}
  function seek(value,subjectKey,materialKey){
   manual=false;opened=null;panelEl.hidden=true;
   if(['overview','directory','connect'].includes(value)){if(selected!==null)finishReturn();phase='overview';if(value!=='overview')panel(value);syncState();return;}
   if(selected===null)select(layout.find(r=>r.knowledge.key===subjectKey)?.id??layout[0]?.id);
   if(value==='reading'||value==='compare'){
    material=picked=nodes.has(materialKey)?materialKey:topic().materialIds[0];
    reader.hidden=false;readingView.open(material,value==='compare');manual=true;
   }
   else{if(value==='return')returnStart={p:{x:config.foreground.x,y:config.foreground.y},mix:1};phase=value;reader.hidden=true;manual=true;phaseAge=['depart','breach','approach','brake'].includes(value)?config.durations[value]*.52:value==='return'?config.durations.return*.55:0;}
   syncState();bridge?.requestFrame();
  }
  function inverseScreen(p,m,aspect){const lakeY=(p.y-.035*(1-m))/(.82+.18*m),s=.86+.20*(.035+.82*lakeY),scale=lerp(s,1,m);return{x:.5+(p.x-.5)/scale/(bridge.zoom()*bridge.arc()),y:.5+(lakeY-.5)/(bridge.zoom()*bridge.arc())};}
  function projectedBodyLength(size,distance){
   return 1435*Math.min(innerWidth/1815,innerHeight/1202)*.984*bridge.zoom()*(10/distance)*size;
  }
  // Exact critically damped step. Retain velocity when the mouse skims from
  // one map point to the next, including a reversal before the first arrival.
  function cameraStep(axis,error,dt,rate){
   const velocity=cameraVelocity[axis],decay=Math.exp(-rate*dt);
   const slope=velocity-rate*error;
   cameraVelocity[axis]=(velocity-rate*slope*dt)*decay;
   return error*(1-decay)+slope*dt*decay;
  }
  function prepare(aspect,time){
   const dt=lastTime===null?0:clamp(time-lastTime,0,.1);lastTime=time;if(!manual)phaseAge+=dt;
   if(queuedFrame&&(!splitStartup||!opened&&!directReading)&&time>.08){const f=queuedFrame;queuedFrame=null;seek(f,query.get('subject'),query.get('material'));}
   if(actor){
    const real=fish.find(f=>f.id===selected),reading=['reading','compare'].includes(phase),returning=phase==='return';
    let target={x:reading?config.foreground.readX:focusOrigin.x,y:reading?config.foreground.readY:focusOrigin.y,front:1,heading:0};
    if(returning)target={...bridge.screen(real),front:0,heading:real.heading};
    let state;
    if(manual){const order=['depart','breach','approach','brake'],i=order.indexOf(phase),m=i>=0?[.04,.35,.70,.92][i]:returning?.45:1;
     state={x:lerp(start.screen.x,target.x,m),y:lerp(start.screen.y,target.y,m),front:m,heading:i>=0?lerp(start.heading,0,m):0,speed:.15,effort:i>=0?.85:.16,turn:0,braking:0,age:2,settled:true};
    }else state=swimmer.step(dt*(reduce?5:1),target,returning);
    motionState=state;let mix=smooth(state.front),p={x:state.x,y:state.y};
    if(returning&&state.front<.025&&Math.hypot(p.x-target.x,p.y-target.y)<.017&&state.age>.7&&!manual){land();finishReturn();return fish;}
    if(!returning&&!reading&&!manual&&phase!=='focus'){const next=state.settled?'focus':state.front<.16?'depart':state.front<.5?'breach':state.front<.88?'approach':'brake';if(next!==phase){phase=next;if(phase==='focus')openArrivalMaterial();syncState();}}
    if(!manual&&state.front<.26&&state.age>.28&&Math.floor(state.age*7)!==actor.lastStroke){actor.lastStroke=Math.floor(state.age*7);bridge.water()?.drop(p.x,p.y,.55,-.045*state.effort);}
    if(!returning&&!actor.breached&&state.front>.28){actor.breached=true;bridge.water()?.drop(p.x,p.y,1.1,-.13);}
    const tracking=following&&phase==='focus'&&picked!=null;
    const response=manual&&picked==null?1:1-Math.exp(-5*dt);
    const lastPoint=tracking&&actor.experienceParticlePositions?.get(picked);
    // Dolly the perspective camera. Use feedback from the real, deformed vertex;
    // the fish continues swimming and can change depth even after arrival.
    const lensTarget=tracking?Math.min(zoom,locateZoom):1;
    lensScale+=cameraStep('lens',lensTarget-lensScale,dt,10);
    if(!returning){
     if(tracking){
      const visible=lastPoint&&lastPoint.weight>.12;
      shownOffset.x+=cameraStep('x',visible?clamp(cameraAim.x-lastPoint.x,-.36,.36):0,dt,12);
      shownOffset.y+=cameraStep('y',visible?clamp(cameraAim.y-lastPoint.y,-.36,.36):0,dt,12);
      zoomOffset.x=shownOffset.x;zoomOffset.y=shownOffset.y;
     }else{
      cameraVelocity.x=cameraVelocity.y=0;
      shownOffset.x=lerp(shownOffset.x,reading?0:zoomOffset.x,response);
      shownOffset.y=lerp(shownOffset.y,reading?0:zoomOffset.y,response);
     }
     p.x+=shownOffset.x;p.y+=shownOffset.y;
    }
    const raw=inverseScreen(p,mix,aspect),base=bridge.size(real),distance=1/lerp(1/start.range.distance,lensScale/6.8,mix);
    const wantedWidth=(reading?config.foreground.readWidth:config.foreground.width)*innerWidth;
    const fit=wantedWidth/projectedBodyLength(1,6.8);
    // Reading changes the goal gradually; size follows the same damped response.
    const wantedSize=returning&&returnStart?.size?lerp(base,returnStart.size,mix/Math.max(.001,returnStart.mix)):lerp(base,fit*(reading?1:zoom/(tracking?lensTarget:lensScale)),mix);
    const size=lerp(actor.experiencePresentation?.size??base,wantedSize,response);
    presentation={p,mix,size,distance,dt,bodyLengthPx:projectedBodyLength(size,distance)};
    actor.x=raw.x;actor.y=raw.y;actor.heading=state.heading;actor.phase+=dt*Math.PI*2*(.6+state.effort*2.3+state.speed*2);
    actor.amp=.016+.085*state.effort;actor.effort=state.effort;actor.spread=clamp(.30+state.braking*.5+(1-state.speed)*.2,.2,.95);actor.turnRate=state.turn;actor.height=0;actor.pitch=0;
    const normalPose=FishPose.orientation({...actor,heading:state.heading},start.view,{aspect,arc:bridge.arc(),focalRatio:start.range.focalRatio,weight:1,roll:config.camera.rollDegrees*Math.PI/180});
    const theta=state.heading-.20,c=Math.cos(theta),s=Math.sin(theta);
    const targetPose={matrix:new Float32Array([c,s,0,-s,c,0,0,0,1])};
    actor.experiencePose={matrix:blendRotation(normalPose.matrix,targetPose.matrix,mix),heading:state.heading,view:lerp(start.view,0,mix)};
    actor.experienceOrbit=orbitMatrix&&(!returning||mix>=.999?orbitMatrix:blendRotation(FishPose.identity,orbitMatrix,mix));
    actor.experiencePresentation={front:mix,view:lerp(start.view,0,mix),size,bank:clamp(state.turn*.10,-.24,.24),range:{...start.range,weight:1,distance,sortDistance:distance,centerScale:10/distance},depth:lerp(real.depth,0,mix)};
    actor.depth=lerp(real.depth,.05,mix);actor.poseProjection=null;actor.pigmentCamera=null;
    actor.history.push({time,x:actor.x,y:actor.y,heading:actor.heading,phase:actor.phase,effort:actor.effort,speed:state.speed,actionDrive:state.effort,height:0,pitch:0});while(actor.history.length>241)actor.history.shift();
    motionTrace.push({time,phase,...state,bodyPhase:actor.phase,nativePhase:real.phase,amplitude:actor.amp});if(motionTrace.length>500)motionTrace.shift();
    front=mix>.015?actor:null;
    setPresence(mix);
   }else setPresence(0);
   const background=fish.map(f=>f.id===selected?actor:f).filter(f=>f!==front);backgroundIds=background.map(f=>f.id);return background;
  }
  function capture(canvas){
   let resized=false;
   if(frontCanvas.width!==canvas.width){frontCanvas.width=canvas.width;resized=true;}
   if(frontCanvas.height!==canvas.height){frontCanvas.height=canvas.height;resized=true;}
   if(!front){if(capture.hasFrame&&!resized)frontContext.clearRect(0,0,canvas.width,canvas.height);capture.hasFrame=false;return;}
   if(!resized)frontContext.clearRect(0,0,canvas.width,canvas.height);
   frontContext.drawImage(canvas,0,0);capture.hasFrame=true;
  }
  function update(points){
   footprints=points;
   schoolLabels?.update(points.filter(p=>p.id!==selected),selected===null,selected===null?[]:[selected]);
   if(hovered!==null&&selected===null){const p=points.find(p=>p.id===hovered);if(p){label.textContent=byId.get(hovered).knowledge.title;label.style.left=clamp(p.center.x*innerWidth+15,8,innerWidth-180)+'px';label.style.top=p.center.y*innerHeight-32+'px';}}
  }
  // Only the material under inspection needs a name on the fish. Its hit area
  // stays at the exact GPU position, while the lettering follows with damping.
  function updateCaption(n,p,active,above){
   if(!active){n.labelPosition=null;return;}
   const w=n.width||n.caption.offsetWidth,h=n.height||n.caption.offsetHeight;
   const x=p.x*innerWidth,y=p.y*innerHeight;
   const dx=clamp(x-w*.5,6,Math.max(6,innerWidth-w-6));
   const dy=clamp(above?y-h-12:y+15,4,Math.max(4,innerHeight-h-6));
   let pos=n.labelPosition;
   // Pigment disappears briefly at its transport seam. Restart the label there
   // instead of trailing lettering across the whole body when the vertex wraps.
   if(!pos||p.weight<.15){
    n.labelPosition=pos={x:dx,y:dy};
   }else{
    const follow=1-Math.exp(-14*presentation.dt);
    pos.x=lerp(pos.x,dx,follow);pos.y=lerp(pos.y,dy,follow);
   }
   const onScreen=p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
   n.caption.style.setProperty('--xp-caption-ink',onScreen?String(p.weight):'0');
   n.caption.style.pointerEvents=onScreen&&p.weight>.15?'':'none';
   n.caption.style.transform='translate3d('+pos.x.toFixed(2)+'px,'+pos.y.toFixed(2)+'px,0)';
  }
  function updateParticles(){
   if(!actor?.experienceMaterials.visible)return;
   const positions=actor.experienceParticlePositions;
   if(pendingPreview!=null&&phase==='focus'&&positions?.has(pendingPreview))locateMaterial(pendingPreview,true);
   // Only a hovered relation can show two names. Keep one above the pair
   // until the two labels have room to sit below their grains again.
   if(hoverEdge&&positions?.has(hoverEdge.from)&&positions.has(hoverEdge.to)){
    const {from,to}=hoverEdge,a=positions.get(from),b=positions.get(to),n=nodes.get(from),m=nodes.get(to);
    if(upperCaption!==from&&upperCaption!==to)upperCaption=null;
    const margin=upperCaption?24:6;
    const overlap=Math.abs(a.x-b.x)*innerWidth<((n.width??0)+(m.width??0))*.5+margin
      &&Math.abs(a.y-b.y)*innerHeight<Math.max(n.height??0,m.height??0)+margin;
    upperCaption=overlap?(upperCaption??(a.y<=b.y?from:to)):null;
   }else upperCaption=null;
   for(const [id,n]of nodes){
    const p=positions?.get(id);n.button.hidden=!p;
    updateCaption(n,p,!!p&&phase==='focus'&&n.button.classList.contains('is-named'),upperCaption===id);
    if(!p)continue;
    n.button.style.left=p.x*innerWidth+'px';n.button.style.top=p.y*innerHeight+'px';
    // Even the corners of two square hit boxes must leave each grain its own target.
    let hitSize=24;
    for(const [otherId,q]of positions){
     if(otherId===id)continue;
     const distance=Math.max(Math.abs(p.x-q.x)*innerWidth,Math.abs(p.y-q.y)*innerHeight);
     hitSize=Math.min(hitSize,distance);
    }
    n.button.style.setProperty('--xp-hit-size',Math.max(1,hitSize)+'px');
   }
   const m=actor.experienceMaterials;
   relationInk.update(positions,{width:innerWidth,height:innerHeight,bodyLengthPx:presentation.bodyLengthPx,dt:presentation.dt,
    dense:m.dense,active:m.active,picked:hoverEdge?null:picked,edge:hoverEdge,fade:config.relationFade,enabled:phase==='focus'});
  }
  function particleSnapshot(){
   const semantic=actor?.experienceMaterials,positions=actor?.experienceParticlePositions;
   return {picked,edge:hoverEdge?{from:hoverEdge.from,to:hoverEdge.to}:null,cameraAim:{...cameraAim},cameraDistance:presentation?.distance??null,active:semantic?.active??null,dense:!!semantic?.dense,zoom,orbit:{yaw:orbitYaw,pitch:orbitPitch},bodyLengthPx:presentation?.bodyLengthPx??0,visible:!!semantic?.visible,points:semantic?.visible&&positions?Array.from(positions,([materialId,p])=>({materialId,particleId:p.particleId,x:p.x,y:p.y,weight:p.weight??1})):[],render:actor?.experienceParticleStats??null};
  }
  function endOrbitDrag(){
   if(!orbitDrag)return;
   const {target,id}=orbitDrag;orbitDrag=null;
   if(target.hasPointerCapture(id))target.releasePointerCapture(id);
   document.documentElement.classList.remove('xp-orbit-drag');
  }
  window.addEventListener('pointerdown',e=>{
   if(!e.isPrimary||e.button!==0)return;
   dragClick=null;
   if(phase!=='focus'||opened||!panelEl.hidden||orbitDrag||e.target.closest('.xp-fish-map,.xp-reader,.xp-masthead,.xp-directory,.xp-focus-heading,.xp-material-list,.xp-review,input,select,textarea,a'))return;
   const node=e.target.closest('.xp-node');
   if(!node&&e.target.closest('button,nav'))return;
   const target=node||focus;
   orbitDrag={target,id:e.pointerId,x:e.clientX,y:e.clientY,yaw:orbitYaw,pitch:orbitPitch,active:false};
   target.setPointerCapture(e.pointerId);
   if(!node){e.preventDefault();e.stopPropagation();}
  },true);
  window.addEventListener('pointermove',e=>{
   const drag=orbitDrag;if(!drag||e.pointerId!==drag.id)return;
   const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
   if(!drag.active){
    if(Math.hypot(dx,dy)<5)return;
    drag.active=true;following=false;relationInk.clearHover();document.documentElement.classList.add('xp-orbit-drag');
    setHoveredMaterial(null);
   }
   const rate=2*Math.PI/Math.max(320,Math.min(innerWidth,innerHeight));
   orbitYaw=drag.yaw+dx*rate;orbitPitch=drag.pitch+dy*rate;
   const c=Math.cos(orbitYaw),s=Math.sin(orbitYaw),a=Math.cos(orbitPitch),b=Math.sin(orbitPitch);
   // Screen Y points down; drag the near surface in the direction of the pointer.
   orbitMatrix=new Float32Array([c,-b*s,-a*s,0,a,-b,s,b*c,a*c]);
   bridge?.requestFrame();e.preventDefault();e.stopImmediatePropagation();
  },{capture:true,passive:false});
  window.addEventListener('pointerup',e=>{
   if(orbitDrag?.id!==e.pointerId)return;
   if(orbitDrag.active){dragClick=e.pointerId;e.preventDefault();e.stopPropagation();}
   endOrbitDrag();
  },true);
  window.addEventListener('click',e=>{
   if(dragClick!==null&&e.detail>0&&(e.pointerId==null||e.pointerId===dragClick)){
    e.preventDefault();e.stopImmediatePropagation();dragClick=null;
   }
  },true);
  for(const event of ['pointercancel','lostpointercapture'])window.addEventListener(event,e=>{
   if(orbitDrag?.id===e.pointerId)endOrbitDrag();
  },true);
  window.addEventListener('blur',endOrbitDrag);
  function hit(e){const x=e.clientX/innerWidth,y=e.clientY/innerHeight;return footprints.filter(p=>x>=p.bounds.minX-.012&&x<=p.bounds.maxX+.012&&y>=p.bounds.minY-.018&&y<=p.bounds.maxY+.018).sort((a,b)=>Math.hypot(a.center.x-x,a.center.y-y)-Math.hypot(b.center.x-x,b.center.y-y))[0]?.id??null;}
  window.addEventListener('pointerdown',e=>{if(e.target.closest('[data-xp-ui]')||e.target.closest('.xp-review'))return;if(selected!==null||directReading)return;const id=hit(e);if(id!==null){e.preventDefault();e.stopImmediatePropagation();select(id);}},true);
  window.addEventListener('pointermove',e=>{
   // A drifting hit area can leave a stationary mouse. Keep its references readable
   // until the reader moves the pointer, even if another grain passes underneath it.
   const moved=e.clientX!==lastPointerX||e.clientY!==lastPointerY;
   lastPointerX=e.clientX;lastPointerY=e.clientY;
   if(selected!==null){
    if(!moved||!followsScenePointer(e)||orbitDrag?.active||e.target.closest('.xp-fish-map'))return;
    const source=e.target.closest('.xp-node,.xp-knowledge-row');
    if(source||e.target.closest('button,input,select,nav,.xp-reader,.xp-directory,.xp-material-list,.xp-focus-heading,.xp-masthead')){
     relationInk.clearHover();setAttentionInput(source?.dataset.materialId??null);
    }else{
     const edge=relationInk.move(e.clientX,e.clientY);
     setAttentionInput(null,edge);
    }
    return;
   }
   if(e.target.closest('[data-xp-ui]'))return;
   hovered=hit(e);label.hidden=hovered===null;document.documentElement.classList.toggle('xp-over-fish',hovered!==null);
  });
  function releaseDensePointer(){
   lastPointerX=lastPointerY=null;
   relationInk.clearHover();setAttentionInput(null);
  }
  document.documentElement.addEventListener('pointerleave',releaseDensePointer);
  window.addEventListener('blur',releaseDensePointer);
  window.addEventListener('keydown',e=>{if(e.target.matches('input,textarea,select,[contenteditable]'))return;
   if(e.key==='Escape'){e.preventDefault();if(opened)panel(opened);else if(phase==='compare')readingView.closeCompare();else if(phase==='reading')returnToFish();else exit();}
   if(reviewMode&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){e.preventDefault();changeVariant(e.key==='ArrowLeft'?-1:1);}
   if(e.key==='/'){e.preventDefault();directoryButton.click();}
  });
  window.addEventListener('wheel',e=>{
   if(selected===null||phase!=='focus'||opened||e.target.closest('.xp-fish-map,.xp-material-list,.xp-directory,.xp-review,.xp-masthead,.xp-focus-heading'))return;
   e.preventDefault();
   const pixels=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?innerHeight:1);
   const next=clamp(zoom*Math.exp(-.0014*pixels),config.foreground.minZoom,config.foreground.maxZoom);
   if(next===zoom)return;
   // Above the opening scale, keep the part under the pointer in view. Below
   // it the whole fish fits, so zooming back out always returns it to its mark.
   const ratio=Math.max(1,next)/Math.max(1,zoom);
   const limit=(Math.max(1,next)-1)*config.foreground.width;
   const anchorX=clamp(e.clientX/innerWidth-focusOrigin.x,-config.foreground.width/2,config.foreground.width/2);
   const anchorY=clamp(e.clientY/innerHeight-focusOrigin.y,-.25,.25);
   zoomOffset.x=clamp(anchorX+(zoomOffset.x-anchorX)*ratio,-limit,limit);
   zoomOffset.y=clamp(anchorY+(zoomOffset.y-anchorY)*ratio,-limit*.48,limit*.48);
   following=false;zoom=next;bridge?.requestFrame();
  },{passive:false});
  setVariant(variant);syncState();
  function registerReview(){root.lakeExperienceReview={select,seek,exit,skip:skipAnimation,variant:setVariant,trace:()=>motionTrace.map(s=>({...s})),snapshot:()=>({prototype:true,fixture:real?'formal-solomon-snapshot':'synthetic-stage-0',dataSource:real?'real':'demo',catalogRevision:fixture.catalogRevision??fixture.catalog.snapshot?.revision??null,materialCount:fixture.materials.length,contentStatus:fixture.contentStatus??'demo',variant,phase,selected,material,compare,front:!!front,frontId:front?.id??null,backgroundIds,backgroundSimulationIds:fish.filter(f=>!f.experienceDetached).map(f=>f.id),domainCount:fixture.catalog.domains.length,fishCount:fish.length,nodeCount:nodes.size,manualFrame:manual,reviewMode,motion:motionState?{...motionState,bodyPhase:actor?.phase,amplitude:actor?.amp}:null})};
  root.lakeExperienceReview.particles=particleSnapshot;}
  if(bridge)registerReview();
  return {attach(scene){attach(scene);registerReview();},prepare,update,updateParticles,front:()=>front,capture,variant:()=>variant,holdResolution:()=>selected!==null};
 }
 root.createExperiencePrototype=bridge=>{
  if(!early)return createExperiencePrototype(bridge);
  early.attach(bridge);return early;
 };
 if(splitStartup){
  early=createExperiencePrototype(null,root.createKnowledgeLayout(root.LakeKnowledgeCatalog));
  document.documentElement.dataset.lakeReadFirst='';
 }
})(globalThis);
