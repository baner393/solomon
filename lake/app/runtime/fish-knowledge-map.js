/* Linked radial overview inspired by Matt Blanco's Exploring Hidden Worlds.
 * The model contains only the topic's own documents and explicit document pairs. */
(function(root){
 'use strict';
 const ns='http://www.w3.org/2000/svg';
 const svg=(tag,attrs={})=>{
  const el=document.createElementNS(ns,tag);
  for(const [key,value] of Object.entries(attrs))el.setAttribute(key,String(value));
  return el;
 };
 const html=(tag,cls,text)=>{
  const el=document.createElement(tag);el.className=cls;
  if(text!=null)el.textContent=text;
  return el;
 };
 const sameEdge=(a,b)=>a===b||!!(a&&b&&((a.from===b.from&&a.to===b.to)||(a.from===b.to&&a.to===b.from)));
 const normalize=s=>s.normalize('NFKC').toLocaleLowerCase().trim();
 let serial=0;
 function arrange(records,neighbors){
  // Keep connected components contiguous. Within each component visit the most
  // connected document first, and follow real links to order its neighbours.
  const source=[...records.values()];
  const sort=(a,b)=>neighbors.get(b.id).size-neighbors.get(a.id).size||
   a.title.localeCompare(b.title,'zh-Hans')||String(a.id).localeCompare(String(b.id));
  const visited=new Set(),groups=[];
  for(const seed of source.sort(sort)){
   if(visited.has(seed.id))continue;
   const group=[],stack=[seed];
   while(stack.length){
    const n=stack.pop();if(visited.has(n.id))continue;
    visited.add(n.id);group.push(n);
    const next=[...neighbors.get(n.id)].map(id=>records.get(id)).sort(sort);
    for(let i=next.length-1;i>=0;i--)if(!visited.has(next[i].id))stack.push(next[i]);
   }
   groups.push(group);
  }
  const slots=source.length+groups.filter(g=>g.length>1).length*.7;
  let start=0;
  for(const group of groups){
   for(let i=0;i<group.length;i++){
    const n=group[i],angle=(start+i)/slots*Math.PI*2-Math.PI*.76;
    const degree=neighbors.get(n.id).size;
    const radius=source.length===1?0:1-Math.min(.25,.035*Math.max(0,degree-1));
    n.angle=angle;n.x=108+84*radius*Math.cos(angle);n.y=70+53*radius*Math.sin(angle);
   }
   start+=group.length+(group.length>1?.7:0);
  }
  return groups;
 }
 function create({host,onLocate,onHover,onPreview}){
  const element=html('section','xp-fish-map');
  element.hidden=true;element.setAttribute('aria-label','鱼内资料图');
  const heading=html('div','xp-map-heading'),title=html('span','xp-map-label','资料图');
  const find=html('button','xp-map-find','查找');find.type='button';find.setAttribute('aria-label','按名称查找资料');
  const search=html('input','xp-map-search');search.type='search';search.autocomplete='off';search.placeholder='资料名称';
  search.setAttribute('aria-label','查找资料名称');search.setAttribute('role','combobox');search.setAttribute('aria-autocomplete','list');
  const close=html('button','xp-map-close','×');close.type='button';close.setAttribute('aria-label','收起名称查找');
  heading.append(title,find,search,close);
  const stage=html('div','xp-map-stage');
  const chart=svg('svg',{viewBox:'0 0 216 140',role:'group','aria-label':'资料节点，左右方向键浏览，回车定位到鱼身'});
  const results=html('div','xp-map-results');results.id='xp-map-results-'+(++serial);results.setAttribute('role','listbox');results.setAttribute('aria-label','匹配的资料');
  search.setAttribute('aria-controls',results.id);find.setAttribute('aria-controls',results.id);
  const detail=html('div','xp-map-detail');
  stage.append(chart,results);element.append(heading,stage,detail);host.append(element);
  let records=new Map(),neighbors=new Map(),edges=[],ordered=[],roving=null;
  let pointer=null,keyboard=null,external=null,externalEdge=null,picked=null,local=null,searching=false,cursor=-1,matches=[];
  const hoverParts=new WeakMap();
  let lastMouseX=null,lastMouseY=null;
  function describe(){
   const id=external,edge=externalEdge;
   const adjacent=neighbors.get(id);
   for(const n of ordered){
    n.el.classList.toggle('is-active',n.id===id&&!edge);
    n.el.classList.toggle('is-related',edge?n.id===edge.from||n.id===edge.to:!!adjacent?.has(n.id));
    n.el.classList.toggle('is-picked',n.id===picked);
    n.el.setAttribute('aria-pressed',String(n.id===picked));
   }
   for(const pair of edges){
    pair.el.classList.toggle('is-active',sameEdge(pair,edge));
    pair.el.classList.toggle('is-related',!edge&&(pair.from===id||pair.to===id));
   }
   const names=edge?[records.get(edge.from)?.title,records.get(edge.to)?.title].filter(Boolean):
    [records.get(id??picked)?.title].filter(Boolean);
   const text=names.join(' · ');
   if(detail.title!==text||detail.classList.contains('is-pair')!==!!edge){
    detail.classList.toggle('is-pair',!!edge);detail.title=text;detail.replaceChildren();
    for(const name of names){const label=html('span','xp-map-detail-name',name);label.title=name;detail.append(label);}
   }
  }
  function sendAttention(){
   const next=pointer??keyboard;
   if(next?.id===local?.id&&sameEdge(next?.edge,local?.edge))return;
   local=next;
   if(onHover)onHover(local?.id??null,local?.edge??null);
   else setAttention(local?.id??null,local?.edge??null,picked);
  }
  function bindHover(el,part){
   hoverParts.set(el,part);
   el.addEventListener('pointerenter',e=>{if(e.pointerType!=='mouse'){pointer=part;sendAttention();}});
   el.addEventListener('pointerleave',e=>{if(e.pointerType!=='mouse'&&pointer===part){pointer=null;sendAttention();}});
   el.addEventListener('focus',()=>{if(el.matches(':focus-visible')){keyboard=part;sendAttention();}});
   el.addEventListener('blur',()=>{if(keyboard===part){keyboard=null;sendAttention();}});
  }
  // Opening search or returning from the reader can put another element under
  // a stationary cursor. Only mouse movement should steer the fish camera.
  element.addEventListener('pointermove',e=>{
   if(e.pointerType!=='mouse'||e.buttons||e.clientX===lastMouseX&&e.clientY===lastMouseY)return;
   lastMouseX=e.clientX;lastMouseY=e.clientY;
   const part=hoverParts.get(e.target.closest('[data-material-id],.xp-map-edge'))??null;
   if(part===pointer)return;
   pointer=part;sendAttention();
   if(part?.id!=null)onPreview?.(part.id);
  });
  element.addEventListener('pointerleave',e=>{
   if(e.pointerType!=='mouse')return;
   lastMouseX=e.clientX;lastMouseY=e.clientY;
   pointer=null;sendAttention();
  });
  function setRoving(id){
   if(roving!==id)records.get(roving)?.el.setAttribute('tabindex','-1');
   roving=id;records.get(id)?.el.setAttribute('tabindex','0');
  }
  function setSearch(open,restore=false){
   searching=open;element.classList.toggle('is-searching',open);
   search.hidden=close.hidden=results.hidden=!open;chart.style.display=open?'none':'';
   title.hidden=find.hidden=open;find.setAttribute('aria-expanded',String(open));search.setAttribute('aria-expanded',String(open));
   pointer=keyboard=null;sendAttention();
   if(open){search.value='';listMatches();search.focus();}
   else{results.replaceChildren();matches=[];search.removeAttribute('aria-activedescendant');if(restore)find.focus();}
  }
  function choose(id){
   if(!records.has(id))return;
   const fromSearch=searching;
   if(fromSearch)setSearch(false);
   setRoving(id);onLocate?.(id);
   if(fromSearch)records.get(id).el.focus({preventScroll:true});
  }
  function submitEdge(layer,pair){
   const a=records.get(pair.from),b=records.get(pair.to);
   const bend=.21,cx=(a.x+b.x)*.5*(1-bend)+108*bend,cy=(a.y+b.y)*.5*(1-bend)+70*bend;
   const d='M'+a.x+' '+a.y+'Q'+cx+' '+cy+' '+b.x+' '+b.y;
   const g=svg('g',{class:'xp-map-edge','data-from':a.id,'data-to':b.id});
   const hit=svg('path',{class:'xp-map-edge-hit',d}),ink=svg('path',{class:'xp-map-edge-ink',d});
   g.append(ink,hit);layer.append(g);pair.el=g;
   bindHover(g,{id:null,edge:{from:a.id,to:b.id}});
  }
  function submitNode(layer,n){
   const g=svg('g',{class:'xp-map-node',transform:'translate('+n.x+' '+n.y+')',role:'button',tabindex:-1,
    'data-material-id':n.id,'aria-label':'定位资料 '+n.title,'aria-pressed':false});
   const radius=2.6+Math.min(1.25,neighbors.get(n.id).size*.16);
   g.append(svg('circle',{class:'xp-map-node-hit',r:7}),svg('circle',{class:'xp-map-ring',r:radius+2.8}),
    svg('circle',{class:'xp-map-core',r:radius}));
   layer.append(g);n.el=g;bindHover(g,{id:n.id,edge:null});
   g.addEventListener('click',()=>choose(n.id));
   g.addEventListener('keydown',e=>{
    if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(n.id);return;}
    const index=ordered.indexOf(n),len=ordered.length;
    const next={ArrowRight:(index+1)%len,ArrowLeft:(index+len-1)%len,Home:0,End:len-1}[e.key];
    if(next!=null){e.preventDefault();pointer=null;setRoving(ordered[next].id);ordered[next].el.focus();}
   });
  }
  function setTopic(materials,relations){
   setSearch(false);external=externalEdge=picked=roving=null;
   records=new Map();neighbors=new Map();edges=[];chart.replaceChildren();
   for(const m of materials){
    if(m.id==null||records.has(m.id))continue;
    const n={id:m.id,title:String(m.title||m.id)};records.set(n.id,n);neighbors.set(n.id,new Set());
   }
   for(const {from,to} of relations){
    if(!records.has(from)||!records.has(to)||from===to||neighbors.get(from).has(to))continue;
    neighbors.get(from).add(to);neighbors.get(to).add(from);edges.push({from,to});
   }
   const groups=arrange(records,neighbors);ordered=groups.flat();
   const arcs=svg('g',{class:'xp-map-arcs','aria-hidden':true}),lines=svg('g'),dots=svg('g');chart.append(arcs,lines,dots);
   for(const group of groups){
    if(group.length<3)continue;
    const first=group[0].angle-.07,last=group.at(-1).angle+.07;
    const point=a=>[108+94*Math.cos(a),70+61*Math.sin(a)].join(' ');
    arcs.append(svg('path',{d:'M'+point(first)+'A94 61 0 '+(last-first>Math.PI?1:0)+' 1 '+point(last)}));
   }
   for(const e of edges)submitEdge(lines,e);
   for(const n of ordered)submitNode(dots,n);
   if(ordered.length)setRoving(ordered[0].id);
   describe();
  }
  function setAttention(id=null,edge=null,selection=null){
   if(id===external&&sameEdge(edge,externalEdge)&&selection===picked)return;
   external=id;externalEdge=edge;picked=selection;describe();
  }
  function markResult(i){
   cursor=i;
   [...results.querySelectorAll('.xp-map-result')].forEach((b,j)=>b.setAttribute('aria-selected',String(i===j)));
   if(i>=0){
    const b=results.children[i];search.setAttribute('aria-activedescendant',b.id);b.scrollIntoView({block:'nearest'});
    keyboard={id:matches[i].id,edge:null};
   }else{search.removeAttribute('aria-activedescendant');keyboard=null;}
   sendAttention();
  }
  function listMatches(){
   const q=normalize(search.value);
   matches=ordered.filter(m=>normalize(m.title).includes(q));
   results.replaceChildren();pointer=null;cursor=-1;
   matches.forEach((m,i)=>{
    const b=html('button','xp-map-result',m.title);b.type='button';b.id=results.id+'-'+i;b.dataset.materialId=m.id;
    b.setAttribute('role','option');b.setAttribute('aria-selected','false');
    bindHover(b,{id:m.id,edge:null});b.addEventListener('click',()=>choose(m.id));results.append(b);
   });
   if(!matches.length)results.append(html('span','xp-map-empty','未找到资料'));
   markResult(-1);
  }
  find.onclick=()=>setSearch(true);close.onclick=()=>setSearch(false,true);
  search.addEventListener('input',listMatches);
  search.addEventListener('keydown',e=>{
   if(e.isComposing)return;
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();if(!matches.length)return;pointer=null;
    markResult(cursor<0?(e.key==='ArrowDown'?0:matches.length-1):(cursor+(e.key==='ArrowDown'?1:-1)+matches.length)%matches.length);
   }else if(e.key==='Enter'&&matches.length){e.preventDefault();choose(matches[Math.max(0,cursor)].id);}
  });
  element.addEventListener('keydown',e=>{
   if(e.isComposing)return;
   if(e.key==='Escape'&&searching){e.preventDefault();e.stopPropagation();setSearch(false,true);}
   else if(e.key==='/'&&!searching){e.preventDefault();e.stopPropagation();setSearch(true);}
  });
  function setVisible(on){
   if(on===!element.hidden)return;
   if(!on)setSearch(false);element.hidden=!on;
  }
  setSearch(false);
  return {element,setVisible,setTopic,setAttention};
 }
 root.LakeFishKnowledgeMap={create};
})(globalThis);
