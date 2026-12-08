/* A reading session starts at a native grain. Following a document link keeps
 * that grain as the return point, including for links to another subject. */
(function(root){
 'use strict';
 const roleNames={distilled:'提炼版',notes:'笔记',raw:'原文',page:'收录页面'};
 const readable=p=>p.available!==false&&typeof p.text==='string';
 const openable=p=>readable(p)||p.deferred===true;
 const rank=p=>({distilled:0,notes:1,raw:2}[p.role]??3);
 function el(tag,text,cls){
  const n=document.createElement(tag);
  if(text!=null)n.textContent=text;
  if(cls)n.className=cls;
  return n;
 }
 function button(text,action){
  const b=el('button',text);b.type='button';b.onclick=action;return b;
 }
 function plainPath(path){
  const parts=[];
  for(const part of path.split('/')){
   if(part==='..'){if(!parts.length)return '';parts.pop();}
   else if(part&&part!=='.')parts.push(part);
  }
  return parts.join('/').normalize('NFC');
 }
 function decode(value){try{return decodeURIComponent(value);}catch{return value;}}
 function create(host,fixture,{real,prioritizeText=false,onBack,backText=()=>'← 返回鱼中',onMode}){
  const materials=new Map(fixture.materials.map(m=>[m.id,m]));
  const choices=new Map(),history=[];
  let entries=null,current=null,main=null,side=null,columns=null,nav=null,toggle=null;

  // Some original sources belong to more than one material. Prefer the
  // current material, and only follow another material when the match is unique.
  function documentTarget(raw,page){
   if(!raw||raw[0]==='#'||/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(raw))return null;
   if(!entries){
    entries=[];
    for(const m of materials.values())for(const p of m.representations){
     if(p.path&&(openable(p)||fixture.loadMaterial&&!m.hydrated))entries.push({m,p,path:plainPath(p.path)});
    }
   }
   const i=raw.indexOf('#'),name=decode(i<0?raw:raw.slice(0,i)),hash=i<0?'':decode(raw.slice(i+1));
   const dir=(page.path||'').split('/').slice(0,-1).join('/');
   const relative=plainPath((dir&&!name.startsWith('/')?dir+'/':'')+name),absolute=plainPath(name);
   const exact=value=>entries.filter(e=>e.path===value||e.path===value+'.md');
   let matches=relative?exact(relative):[];
   if(!matches.length&&absolute)matches=exact(absolute);
   if(!matches.length&&!name.includes('/'))matches=entries.filter(e=>{
    const file=e.path.split('/').pop();
    return file===name||file===name+'.md'||e.p.title===name;
   });
   const local=matches.filter(e=>e.m===current);
   const target=local.length===1?local[0]:matches.length===1?matches[0]:null;
   return target&&{...target,hash};
  }
  function defaultPage(m){
   const pages=m.representations,chosen=choices.get(m.id);
   return pages.find(p=>p.id===chosen&&openable(p))||
    pages.filter(openable).sort((a,b)=>rank(a)-rank(b))[0]||pages[0];
  }
  function alternatives(){
   if(!main?.page)return [];
   return current.representations.filter(p=>openable(p)&&p.id!==main.page.id&&
    (main.page.role!=='page'||p.role!=='page')).sort((a,b)=>(a.role==='raw'?0:1)-(b.role==='raw'?0:1));
  }
  function jumpTo(heading,pane){
   if(heading)pane.scrollTop+=heading.getBoundingClientRect().top-pane.getBoundingClientRect().top-12;
  }
  function findHeading(headings,hash){
   return headings.find(h=>h.id===hash||h.id.replace(/^lake-md-\d+-/,'')===hash||h.textContent.trim()===hash);
  }
  function follow(target){
   history.push({m:current,p:main.page,scroll:main.el.scrollTop,other:side?.page,otherScroll:side?.el.scrollTop});
   show(target.m,target.p,{hash:target.hash});
  }
  function backInReader(){
   const previous=history.pop();
   show(previous.m,previous.p,previous);
  }
  function controls(pane,pages){
   const group=el('div',null,'xp-page-tools'),p=pane.page;
   if(!p)return group;
   const label=el('span',roleNames[p.role]||roleNames.page,'xp-version-label');
   if(pages.length>1){
    const select=el('select');
    select.setAttribute('aria-label',pane===main?'选择收录页面':'对照版本');
    const value=q=>real?q.id:q.role;
    for(const q of pages){
     const name=q.role==='page'?q.label:
      pages.filter(v=>v.role===q.role).length>1?roleNames[q.role]+' · '+(q.label||q.title||q.path):roleNames[q.role];
     const option=el('option',name||q.label);option.value=value(q);option.title=q.path||'';select.append(option);
    }
    select.value=value(p);
    select.onchange=()=>{
     const next=pages.find(q=>value(q)===select.value);
     const previousMain=main.page;
     if(pane===main)choices.set(current.id,next.id);
     paint(pane,next);
     if(pane===main){
      const others=alternatives();
      if(side&&!others.length)closeCompare();
      else if(side)paint(side,others.find(q=>q.id===side.page.id)||others.find(q=>q.id===previousMain.id)||others[0]);
      updateToggle();
     }
     pane.el.querySelector('select')?.focus({preventScroll:true});
    };
    const choice=el('label',null,'xp-version-choice');
    label.textContent=select.selectedOptions[0]?.textContent||label.textContent;
    choice.append(label,select);group.append(choice);
   }else group.append(label);
   return group;
  }
  function paint(pane,p,opts={}){
   pane.page=p;
   const column=pane.el,tools=controls(pane,pane===main?current.representations:alternatives());
   const content=el('div',null,'xp-markdown');
   column.replaceChildren(tools,content);column.scrollTop=0;
   if(p&&fixture.loadMaterial&&(!current.hydrated||p.deferred&&!readable(p))){
    const m=current;
    column.setAttribute('aria-busy','true');content.append(el('p','正在读取这份资料…'));
    const pending=m.hydrated?fixture.loadVersion(m.id,p.id):fixture.loadMaterial(m.id);
    pending.then(async()=>{
     entries=null;
     if(current!==m||!column.contains(content))return;
     let version=opts.useDefault?defaultPage(m):m.representations.find(v=>v.id===p.id)||defaultPage(m);
     if(version?.deferred&&!readable(version)){
      await fixture.loadVersion(m.id,version.id);
      if(current!==m||!column.contains(content))return;
      version=m.representations.find(v=>v.id===version.id);
     }
     paint(pane,version,opts);
     updateToggle();
     if(opts.compare)openCompare(opts.other,opts.otherScroll);
    }).catch(()=>{
     if(current!==m||!column.contains(content))return;
     column.removeAttribute('aria-busy');
     content.replaceChildren(el('p','资料暂未读到，目录未改变。'),button('重试',()=>paint(pane,p,opts)));
    });
    return;
   }
   if(!p||!readable(p)||!p.text.trim()){
    column.removeAttribute('aria-busy');
    content.append(el('p',!p?'当前快照没有此资料的收录页面。':
     readable(p)?'此收录页面暂无正文。':fixture.contentStatus==='revision-mismatch'?'正文与目录版本不一致，请刷新知识库快照。':'此页面的正文未包含在当前快照中。'));
    return;
   }
   column.setAttribute('aria-busy','true');
   const materialId=current.id;
   const rendered=root.LakeMarkdown.render(p.text,{
    prioritizeText,
    imageUrl:raw=>fixture.imageUrl?.(p,raw)??null,
    prepareImages:fixture.loadImages&&!p.images?()=>fixture.loadImages(materialId,p):null,
    linkUrl:raw=>documentTarget(raw,p)?'#xp-document':null,
    openLink:raw=>{
     const target=documentTarget(raw,p);
     if(!target)return false;
     follow(target);return true;
    }
   });
   content.append(rendered);
   if(p.path)column.append(el('p',p.path,'xp-meta xp-page-source'));
   Promise.resolve(rendered.ready).then(()=>{
    if(!column.contains(content))return;
    column.removeAttribute('aria-busy');
    const headings=[...content.querySelectorAll('h1,h2,h3,h4,h5,h6')];
    if(headings.length>1){
     const menu=el('details',null,'xp-chapters'),list=el('div');
     menu.append(el('summary','章节'),list);
     for(const h of headings){
      const go=button(h.textContent,()=>{menu.open=false;jumpTo(h,column);});
      go.style.setProperty('--level',Number(h.tagName[1])-1);list.append(go);
     }
     tools.append(menu);
    }
    if(opts.hash)jumpTo(findHeading(headings,opts.hash),column);
    else if(opts.scroll)column.scrollTop=opts.scroll;
   });
  }
  function updateToggle(){
   const canCompare=alternatives().length>0;
   if(!canCompare){toggle?.remove();toggle=null;return;}
   if(!toggle){toggle=button('',()=>side?closeCompare():openCompare());nav.append(toggle);}
   toggle.textContent=side?'收起对照':'展开版本对照';
   toggle.setAttribute('aria-expanded',String(!!side));
  }
  function openCompare(other,scroll){
   const pages=alternatives();if(!pages.length||side)return;
   side={el:el('article')};side.el.setAttribute('aria-label','对照正文');columns.append(side.el);
   host.classList.add('comparing');paint(side,pages.find(p=>p.id===other?.id)||pages[0],{scroll});
   updateToggle();onMode(true);
  }
  function closeCompare(){
   if(!side)return;
   side.el.remove();side=null;host.classList.remove('comparing');updateToggle();onMode(false);
   toggle?.focus({preventScroll:true});
  }
  function show(m,p,opts={}){
   current=m;side=null;toggle=null;host.classList.remove('comparing');
   const header=el('header',null,'xp-reader-heading');
   nav=el('nav');nav.append(button(backText(),onBack));
   if(history.length)nav.append(button('上一份资料',backInReader));
   header.append(el('h1',m.title),nav);
   columns=el('div',null,'xp-reading-columns');
   main={el:el('article')};main.el.setAttribute('aria-label','阅读正文');columns.append(main.el);
   host.replaceChildren(header,columns);paint(main,p,opts);updateToggle();
   if(opts.other||opts.compare)openCompare(opts.other,opts.otherScroll);
   if(!side)onMode(false);
  }
  return {
   open(id,compare){const m=materials.get(id);if(!m)return;history.length=0;show(m,defaultPage(m),{compare,useDefault:true});},
   closeCompare
  };
 }
 root.LakeFishReader={create};
})(globalThis);
