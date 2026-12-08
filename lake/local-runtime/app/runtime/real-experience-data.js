/* Read-only view over registered materials and their evidenced reading versions. */
(function(root){'use strict';
 const compare=(a,b)=>a<b?-1:a>b?1:0;
 const versionOrder={distilled:0,notes:1,raw:2,page:3};
 function representation(page,body){
  const available=!!body&&body.path===page.path&&typeof body.text==='string';
  const role=available&&Object.hasOwn(versionOrder,body.role)?body.role:'page';
  return {id:page.id,role,label:page.title,title:page.title,path:page.path,kind:page.kind,available,
   text:available?body.text:null,sha256:available?body.sha256??null:null,images:available?body.images??null:null};
 }
 function imageUrl(page,raw){
  if(!page?.images||typeof raw!=='string')return null;
  let keys=[raw];
  try{keys.push(decodeURI(raw),encodeURI(raw));}catch{/* A literal filename can contain a percent sign. */}
  for(const key of keys){
   const name=Object.hasOwn(page.images,key)&&page.images[key];
   if(typeof name==='string'&&/^[a-f0-9]{64}\.(?:png|jpg|webp|gif|avif|bmp|svg)$/.test(name))return '../data/experience-content.assets/'+name;
  }
  return null;
 }
 // Keep the cited page identities even when several representations and both
 // citation directions collapse into one visible material-to-material line.
 function materialRelations(pages,registeredLinks){
  const edges=new Map();
  for(const link of registeredLinks){
   if(!link||!['related-field','related-section'].includes(link.kind))continue;
   const a=pages.get(link.fromPage),b=pages.get(link.toPage);
   if(!a||!b||a.materialId===b.materialId)continue;
   const [from,to]=[a.materialId,b.materialId].sort(compare),key=JSON.stringify([from,to]);
   if(!edges.has(key))edges.set(key,{from,to,kind:'explicit-page-link',evidence:[]});
   edges.get(key).evidence.push({fromPage:a.id,toPage:b.id,kind:link.kind});
  }
  return [...edges.values()].sort((a,b)=>compare(a.from,b.from)||compare(a.to,b.to));
 }
 function create(catalog,content){
  if(catalog?.version!==1||!Array.isArray(catalog.pages))throw Error('正式知识目录不可用');
  const revision=catalog.snapshot?.revision??catalog.hierarchy?.revision??null,contentRevision=content?.snapshot?.revision??null;
  const lazy=!content&&typeof root.LakeRuntimeRevision==='string';
  const contentStatus=lazy?'on-demand':content?.version!==1||!Array.isArray(content.pages)?'missing':contentRevision!==revision?'revision-mismatch':'ready';
  const bodies=new Map();if(contentStatus==='ready')for(const page of content.pages){if(bodies.has(page.id))throw Error('正文快照包含重复页面身份');bodies.set(page.id,page);}
  const sourcesByMaterial=new Map();
  if(contentStatus==='ready'){
   const sources=new Map((content.sourcePages??[]).map(p=>[p.id,p]));
   for(const {pageId,materialId} of content.materialSources??[]){
    const source=sources.get(pageId);
    if(!source||bodies.has(pageId))continue;
    if(!sourcesByMaterial.has(materialId))sourcesByMaterial.set(materialId,new Map());
    sourcesByMaterial.get(materialId).set(pageId,representation(source,source));
   }
  }
  const grouped=new Map(),seen=new Set();
  for(const page of catalog.pages){
   if(!page.id||!page.materialId||seen.has(page.id))throw Error('正式知识目录包含无效页面身份');seen.add(page.id);
   if(!grouped.has(page.materialId))grouped.set(page.materialId,[]);grouped.get(page.materialId).push(page);
  }
  const materials=[...grouped].sort(([a],[b])=>compare(a,b)).map(([id,pages])=>{
   pages=[...pages].sort((a,b)=>(a.kind==='knowledge'?0:1)-(b.kind==='knowledge'?0:1)||compare(a.path,b.path)||compare(a.id,b.id));
   const first=pages[0],versions=pages.map(page=>representation(page,bodies.get(page.id)));
   versions.push(...(sourcesByMaterial.get(id)?.values()??[]));
   versions.sort((a,b)=>Number(b.available)-Number(a.available)||versionOrder[a.role]-versionOrder[b.role]);
   return{id,title:first.title,path:first.path,pageIds:pages.map(p=>p.id),subjectIds:[...new Set(pages.flatMap(p=>p.subjectIds??[]))].sort(compare),representations:versions};
  });
  const eligible=new Map(catalog.pages.filter(p=>bodies.get(p.id)?.path===p.path&&typeof bodies.get(p.id)?.text==='string').map(p=>[p.id,p]));
  const relations=materialRelations(eligible,Array.isArray(content?.pageRelations)?content.pageRelations:[]);
  let loader={};
  if(lazy){
   const token=root.LakeRuntimeRevision,byId=new Map(materials.map(m=>[m.id,m])),
    staged=root.LakeRuntimeReadingStages===true;
   const pendingVersions=new Map(),pendingImages=new Map();
   const registered=new Map(catalog.pages.map(p=>[p.id,p]));
   async function load(kind){
    const response=await fetch('/__lake/'+token+'/'+kind,{cache:'no-store'});
    if(!response.ok)throw Error('Knowledge source unavailable');
    return response.json();
   }
   function installReading(m,page){
    const prior=m.representations.find(p=>p.id===page?.id);
    if(!prior||prior.path!==page.path||typeof page.text!=='string')throw Error('Edition missing');
    Object.assign(prior,representation(prior,page),{deferred:true});
   }
   loader={
    async loadMaterial(id){
     const m=byId.get(id);
     if(!m)return;
     if(m.loading)return m.loading;
     if(m.hydrated)return;
     const promise=(staged?load(id+'?stage=text').then(payload=>{
      if(payload.snapshot?.revision!==revision||!Array.isArray(payload.versions))throw Error('Directory revision changed');
      m.representations=payload.versions.map(d=>({...representation(d),role:d.role,deferred:true}));
      installReading(m,payload.page);
      m.hydrated=true;
     }):load(id).then(payload=>{
      if(payload.snapshot?.revision!==revision)throw Error('Directory revision changed');
      const all=catalog.pages.filter(p=>p.materialId===id);
      const result=create({...catalog,pages:all},payload).materials[0];
      if(!result||result.id!==id||result.representations.some(p=>!p.available))throw Error('Incomplete material');
      m.representations=result.representations;m.hydrated=true;
     }));
     m.loading=promise;
     try{await promise;}finally{m.loading=null;}
    },
    ...(staged?{
     async loadVersion(id,pageId){
      const m=byId.get(id);
      await loader.loadMaterial(id);
      if(m?.representations.find(p=>p.id===pageId)?.available)return;
      const key=id+'/'+pageId;
      if(!pendingVersions.has(key)){
       const p=load(id+'?stage=text&page='+encodeURIComponent(pageId)).then(payload=>{
        if(payload.snapshot?.revision!==revision||payload.page?.id!==pageId)throw Error('Edition changed');
        installReading(m,payload.page);
       }).finally(()=>pendingVersions.delete(key));
       pendingVersions.set(key,p);
      }
      return pendingVersions.get(key);
     },
     async loadImages(id,page){
      if(!page?.sha256||page.images)return;
      const key=id+'/'+page.id+'/'+page.sha256;
      if(!pendingImages.has(key)){
       const p=load(id+'?stage=images&page='+encodeURIComponent(page.id)+'&sha='+page.sha256).then(payload=>{
        if(payload.pageId!==page.id||payload.sha256!==page.sha256)throw Error('Image version changed');
        page.images=payload.images;
       }).finally(()=>pendingImages.delete(key));
       pendingImages.set(key,p);
      }
      return pendingImages.get(key);
     }
    }:{}),
    cachedRelations:()=>loader.loadedRelations??null,
    loadRelations(){
     if(!loader.relationsRequest)loader.relationsRequest=load('relations')
      .then(links=>loader.loadedRelations=materialRelations(registered,links))
      .catch(error=>{loader.relationsRequest=null;throw error;});
     return loader.relationsRequest;
    }
   };
  }
  return{catalog,materials,relations,imageUrl,...loader,source:'real',dataSource:'real',snapshot:catalog.snapshot??{},catalogRevision:revision,contentRevision,contentStatus,notice:'Solomon 正式知识库只读快照'};
 }
 const api={create,tierForCount:count=>count>=12?0:count>=6?1:2};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.LakeExperienceReal=api;
})(globalThis);
