/* Bind the existing natural-swimming fish to Solomon's read-only catalog.
 * Artistic particles remain material; page IDs form a separate knowledge layer.
 */
(function(root){'use strict';
 // Indices match the existing material selector and the ribbon shader's coatId.
 const coatNames=['mineral','kohaku','showa','utsuri','ogon','thirteen','whitecap','jade','comet','calico','shusui','ochiba','hariwake','reed'];
 const solitaryCoats=[1,4,10,13,12,3,0,8,2];
 function hash(text){let n=2166136261;for(const c of text){n^=c.codePointAt(0);n=Math.imul(n,16777619)}return n>>>0;}
 function createKnowledgeLayout(catalog,displayCoats){
  if(!catalog||catalog.version!==1)throw Error('知识目录不可用，请重新导出目录快照');
  const directories=new Map(catalog.directories.map(n=>[n.id,n])),pages=new Map(catalog.pages.map(p=>[p.id,p]));
  function domains(node){const found=new Set(),seen=new Set(),todo=[...node.parentIds];while(todo.length){const id=todo.shift();if(seen.has(id))continue;seen.add(id);const n=directories.get(id);if(!n)throw Error('目录包含无效上级');if(n.role==='domain')found.add(n.id);else todo.push(...n.parentIds);}return [...found].sort();}
  const subjects=[...catalog.subjects].sort((a,b)=>a.id.localeCompare(b.id)),ranked=[...subjects].sort((a,b)=>b.materialCount-a.materialCount||a.id.localeCompare(b.id)),tiers=new Map(subjects.map(s=>[s.id,2]));
  const max=ranked[0]?.materialCount||0,largeLimit=Math.min(2,Math.floor(subjects.length/8)||1),mediumLimit=Math.min(4,Math.ceil(subjects.length*.16));let large=0,medium=0;
  for(const s of ranked){if(s.materialCount>=Math.max(8,max*.5)&&large<largeLimit){tiers.set(s.id,0);large++;}else if(s.materialCount>=Math.max(4,max*.12)&&medium<mediumLimit){tiers.set(s.id,1);medium++;}}
  const bindings=subjects.map(s=>({key:s.id,role:'subject',title:s.title,path:s.path,domainIds:domains(s),pageIds:[...s.pageIds],materialIds:[...s.materialIds],pageCount:s.pageCount,materialCount:s.materialCount,tier:tiers.get(s.id)}));
  for(const s of [...catalog.solitary].sort((a,b)=>a.id.localeCompare(b.id)))bindings.push({...s,key:s.id,role:'solitary',tier:2,materialIds:[s.materialId]});
  const domainOrder=new Map(catalog.domains.map((d,i)=>[d.id,i])),groups=new Map();let nextGroup=catalog.domains.length;
  for(const b of bindings){b.groupKey=b.role==='subject'?(b.domainIds[0]||'subject:'+b.key):'solitary:'+b.key;if(!groups.has(b.groupKey))groups.set(b.groupKey,domainOrder.has(b.groupKey)?domainOrder.get(b.groupKey):nextGroup++);if(b.pageIds.some(id=>!pages.has(id)))throw Error('鱼绑定了不存在的知识页');}
  const grouped=[...groups.keys()].filter(k=>bindings.some(b=>b.groupKey===k&&b.role==='subject')).sort((a,b)=>(groups.get(a)-groups.get(b))||a.localeCompare(b));
  const totalSubjects=subjects.length,totalWeight=totalSubjects+Math.max(0,grouped.length-1)*1.3;let cursor=0;
  const progress=new Map();for(const key of grouped){const members=bindings.filter(b=>b.groupKey===key).sort((a,b)=>a.key.localeCompare(b.key));for(const [i,b]of members.entries())progress.set(b.key,.18+.64*(cursor+i+.5)/Math.max(1,totalWeight));cursor+=members.length+1.3;}
  return bindings.map((b,id)=>{
   const seed=hash(b.key),preview=displayCoats?coatNames.indexOf(displayCoats[b.key]):-1;
   const coatId=b.role==='solitary'?solitaryCoats[seed%solitaryCoats.length]:preview>=0?preview:seed%coatNames.length;
   return{id,tier:b.tier,group:groups.get(b.groupKey),coat:coatNames[coatId],coatId,progress:progress.get(b.key)??(.17+(seed%10000)/10000*.69),lane:(b.role==='solitary'?.13:.065)*Math.sin(seed*.00001),knowledge:b};
  });
 }
 function fitDomainCoats(layout,pigments){
  const alternatives=coatNames.filter(name=>!pigments.coolOnly(name));
  for(const row of layout){
   const {groupKey,key,role}=row.knowledge;
   const rgb=role==='subject'?pigments.forDomain(groupKey)?.rgb:null;
   if(!rgb)continue;
   const seed=hash(key),compatible=pigments.compatible(row.coat,rgb);
   let candidates=alternatives;
   if(pigments.redInk(rgb)){
    if(pigments.redPatterns.includes(row.coat))continue;
    // Keep an occasional compatible original for variety, consistently for this subject.
    if(compatible&&(seed>>>8)%4===3)continue;
    candidates=pigments.redPatterns;
   }else if(compatible)continue;
   row.coat=candidates[seed%candidates.length];
   row.coatId=coatNames.indexOf(row.coat);
  }
 }
 function connectKnowledgeLake(catalog,layout,fish){
  const byKey=new Map(layout.map(row=>[row.knowledge.key,row])),pageById=new Map(catalog.pages.map(p=>[p.id,p])),domainById=new Map(catalog.domains.map(d=>[d.id,d]));let selected=null,panel,label,detail,list,button,frame=0,box={width:innerWidth,height:innerHeight};
  for(const f of fish)f.knowledge=layout[f.id].knowledge;
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
  function select(key){if(!byKey.has(key))return false;selected=key;if(detail){renderDetail();detail.scrollIntoView({block:'nearest'});}if(list)for(const row of list.querySelectorAll('[data-knowledge-key]')){const on=row.dataset.knowledgeKey===key;row.setAttribute('aria-pressed',String(on));row.classList.toggle('selected',on);}return true;}
  function renderDetail(){const b=byKey.get(selected)?.knowledge;detail.replaceChildren();if(!b){detail.append(el('p','选择一条鱼，核对它对应的知识内容。'));return;}detail.append(el('h3',b.title),el('p',`${b.role==='subject'?'专题鱼':'独游资料'} · ${b.domainIds.map(id=>domainById.get(id)?.title).filter(Boolean).join(' / ')||'待归类'} · ${b.materialCount}份资料 / ${b.pageCount}个知识页`));const pageList=el('ul');for(const id of b.pageIds){const p=pageById.get(id),li=el('li',p.title);li.dataset.pageId=id;li.title=p.path;pageList.append(li);}const nodeList=el('details');nodeList.append(el('summary','查看'+b.pageCount+'个知识页'),pageList);detail.append(nodeList);label.textContent=b.title+' · '+b.pageCount+'页';label.dataset.knowledgeKey=b.key;}
  function mount(){
   const nav=document.querySelector('.motion-controls'),figure=document.querySelector('canvas[aria-label="代码绘制的矿物颜料鱼"]').parentElement;if(!nav)return;
   const style=el('style');style.textContent=`.knowledge-panel{width:min(375px,calc(100vw - 24px));padding:16px;overflow:auto;z-index:12}.knowledge-panel h2{font-size:17px;margin:0 0 8px}.knowledge-panel h3{font-size:13px;margin:16px 0 7px}.knowledge-panel p{font-size:12px;line-height:1.6;color:#aebdca}.knowledge-panel .knowledge-summary{color:#d1dfeb}.knowledge-fish-row{display:flex;width:100%;justify-content:space-between;gap:8px;text-align:left;margin:4px 0;padding:8px;border:1px solid #9eb6c320;border-radius:6px;background:#0b1b2c99;color:#ccdae3;font-size:12px}.knowledge-fish-row span:first-child{min-width:0;overflow-wrap:anywhere}.knowledge-fish-row.selected{color:#e4ebdf;border-color:#d1d8ab99;background:#31424e99}.knowledge-fish-row span:last-child{white-space:nowrap;color:#90a9bc;font-size:11px}.knowledge-panel details>summary{cursor:pointer;line-height:2;color:#bccedc;font-size:13px}.knowledge-panel ul{padding-left:17px;font-size:12px;line-height:1.8;color:#c1d0da}.knowledge-panel li{margin:5px 0;overflow-wrap:anywhere}.knowledge-fish-label{position:absolute;left:0;top:0;z-index:4;pointer-events:none;padding:5px 8px;border-left:2px solid #d2d9bd;background:#07121ce3;border-radius:3px;color:#dce4d7;font-size:11px;white-space:nowrap;max-width:85%;overflow:hidden;text-overflow:ellipsis;box-shadow:0 2px 12px #0004}.knowledge-fish-label[hidden]{display:none}.knowledge-panel .knowledge-close{float:right;padding:3px 7px}.knowledge-panel .knowledge-note{font-size:11px;color:#8aa2b5}`;document.head.append(style);
   button=el('button','目录匹配');button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','knowledge-fish-panel');nav.append(button);
   panel=el('div',undefined,'code-scene-controls knowledge-panel');panel.id='knowledge-fish-panel';panel.hidden=true;panel.setAttribute('aria-label','知识库与鱼群匹配');
   const close=el('button','收起','knowledge-close');close.onclick=()=>{panel.hidden=true;button.setAttribute('aria-expanded','false')};panel.append(close,el('h2','知识库 · 鱼群匹配'));
   const t=catalog.totals;panel.append(el('p',`${t.domains}个领域 · ${t.subjects}条专题鱼 · ${t.solitaryFish}条独游鱼`,'knowledge-summary'),el('p',`${t.pages}个知识页，按来源及项目身份去重为${t.materials}份资料。鱼的体型按去重资料量匹配。`));
   list=el('div');const tierLabel=['大','中','小'];function rows(target,members){for(const b of members){const row=el('button',undefined,'knowledge-fish-row');row.type='button';row.dataset.knowledgeKey=b.key;row.setAttribute('aria-pressed','false');row.append(el('span',b.title),el('span',`${tierLabel[b.tier]} · ${b.materialCount}份 / ${b.pageCount}页`));row.onclick=()=>select(b.key);target.append(row);}}
   for(const d of catalog.domains){const group=el('details');group.open=true;const members=layout.map(r=>r.knowledge).filter(b=>b.role==='subject'&&b.domainIds.includes(d.id));group.append(el('summary',`${d.title} · ${members.length}条专题鱼 · ${d.materialCount}份资料`));rows(group,members);list.append(group);}
   const solitary=layout.map(r=>r.knowledge).filter(b=>b.role==='solitary');if(solitary.length){const group=el('details');group.open=true;group.append(el('summary',`独游资料 · ${solitary.length}条小鱼`));rows(group,solitary);list.append(group);}panel.append(list);
   detail=el('div');detail.setAttribute('aria-label','所选鱼对应的知识页');panel.insertBefore(detail,list);
   if(catalog.warnings.length){const warnings=el('details');warnings.append(el('summary',`${catalog.warnings.length}条原目录链接提示`));const ul=el('ul');for(const w of catalog.warnings)ul.append(el('li',w));warnings.append(ul);panel.append(warnings);}
   panel.append(el('p','目录快照：'+new Date(catalog.snapshot.capturedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})+'。刷新目录需重新运行只读导出。','knowledge-note'),el('p','知识页拥有独立节点身份；鱼身细粒仍是绘画材质。本轮先核对目录匹配。','knowledge-note'));
   document.querySelector('main').append(panel);label=el('div',undefined,'knowledge-fish-label');label.hidden=true;figure.append(label);renderDetail();
   function fit(){const r=figure.getBoundingClientRect();box={width:r.width,height:r.height};const top=Math.max(14,document.querySelector('main>header').getBoundingClientRect().bottom+10);panel.style.top=top+'px';panel.style.maxHeight=Math.max(120,innerHeight-top-14)+'px';}
   new ResizeObserver(fit).observe(figure);fit();button.onclick=()=>{fit();panel.hidden=!panel.hidden;button.setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)for(const p of document.querySelectorAll('.code-scene-controls'))if(p!==panel)p.hidden=true;};
   document.querySelector('h1').textContent='知识湖 · 正式目录';document.querySelector('figcaption').textContent=`${t.domains}个领域 · ${t.subjects}专题 · ${t.solitaryFish}独游 · ${t.pages}知识页`;
   const status=document.querySelector('.tail-status');if(status)status.textContent=layout.length+'条 · 已匹配知识库';
   if(!layout.length){panel.append(el('p','知识库尚无可展示内容，导入资料并更新目录后即可生成鱼群。'));panel.hidden=false;button.setAttribute('aria-expanded','true');}
  }
  queueMicrotask(mount);
  function update(footprints){frame++;if(!label||!selected){if(label)label.hidden=true;return;}const row=byKey.get(selected),p=footprints.find(p=>p.id===row.id)?.center;if(!p||p.x<.025||p.x>.96||p.y<.04||p.y>.95){label.hidden=true;return;}label.hidden=false;const x=Math.max(8,Math.min(box.width-185,p.x*box.width+12)),y=p.y*box.height-25;label.style.transform=`translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;}
  const review={select,snapshot:()=>({totals:catalog.totals,selected,frames:frame,bindings:layout.map(r=>({instanceId:r.id,group:r.group,tier:r.tier,coat:r.coat,...r.knowledge})),pages:catalog.pages,revision:catalog.hierarchy.revision})};root.lakeKnowledgeReview=review;
  return{update,select};
 }
 const api={createKnowledgeLayout,fitDomainCoats,connectKnowledgeLake};if(typeof module!=='undefined'&&module.exports)module.exports=api;else Object.assign(root,api);
})(globalThis);
