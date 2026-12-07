/* Local mineral washes for knowledge domains. Both the ribbon shader and its
 * CPU pigment sampler read the same material before lighting and deformation. */
(function(root){
 'use strict';
 const palette=[
  {name:'石青',rgb:[.235,.58,.80]},
  {name:'朱砂',rgb:[.94,.165,.125]},
  {name:'芦青',rgb:[.55,.70,.27]},
  {name:'旧金',rgb:[.86,.63,.32]},
  {name:'藕紫',rgb:[.68,.53,.72]},
  {name:'黛蓝',rgb:[.42,.49,.77]},
  {name:'苍玉',rgb:[.32,.67,.56]},
  {name:'浅绛',rgb:[.79,.50,.49]}
 ];
 const domains=new Map();
 const unpainted=Object.freeze([0,0,0,0]);
 const cinnabarSlot=palette.findIndex(ink=>ink.name==='朱砂');
 const cinnabarAccents=[
  [.80,.14,.195], // 胭脂
  [.96,.28,.205], // 珊瑚红
  [.84,.205,.14]  // 砖红
 ];
 let largestTopic=null;
 // Neighbouring pigments around the lake palette, from cinnabar back to rose.
 const pigmentWheel=[1,3,2,6,0,5,4,7];

 function hash(key){
  let value=2166136261;
  for(const char of String(key))value=Math.imul(value^char.codePointAt(0),16777619);
  // Avalanche nearby identifiers (titles in a sequence often differ by one digit).
  value=Math.imul(value^(value>>>16),0x85ebca6b);
  return (value^(value>>>13))>>>0;
 }
 function pigmentAt(index){
  if(index<palette.length)return palette[index];
  // Subdivide matched pairs: first their midpoint, then quarters, then eighths.
  const offset=index-palette.length,arc=offset%pigmentWheel.length;
  const order=1+Math.floor(offset/pigmentWheel.length);
  const divisions=2**Math.floor(Math.log2(order));
  const blend=(order-divisions+.5)/divisions;
  const a=palette[pigmentWheel[arc]].rgb,b=palette[pigmentWheel[(arc+1)%pigmentWheel.length]].rgb;
  const rgb=a.map((channel,i)=>channel+(b[i]-channel)*blend);
  return {rgb};
 }
 function readSlots(storageKey){
  const slots=new Map(),used=new Set();
  if(!storageKey)return slots;
  try{
   const saved=JSON.parse(root.localStorage.getItem(storageKey));
   if(!saved||typeof saved!=='object'||Array.isArray(saved))return slots;
   for(const [id,slot] of Object.entries(saved)){
    if(!id||!Number.isSafeInteger(slot)||slot<0||used.has(slot))continue;
    slots.set(id,slot);
    used.add(slot);
   }
  }catch{/* A fresh deterministic palette also works in a storage-restricted tab. */}
  return slots;
 }
 function largestGroupedTopic(layout,ids){
  let best=null;
  for(const {knowledge:topic} of layout){
   if(topic.role!=='subject'||!ids.has(topic.groupKey))continue;
   if(!best||topic.materialCount>best.materialCount||
     (topic.materialCount===best.materialCount&&topic.key<best.key))best=topic;
  }
  return best;
 }
 function configure(domainIds,namespace,layout=[]){
  const ids=new Set(domainIds.map(item=>typeof item==='string'?item:item?.id).filter(Boolean));
  const storageKey=namespace?'solomon.lake.school-pigments.v1:'+namespace:null;
  const slots=readSlots(storageKey),used=new Set(slots.values());
  let next=0,changed=false;
  largestTopic=largestGroupedTopic(layout,ids);
  domains.clear();
  for(const id of [...ids].sort()){
   if(!slots.has(id)){
    while(used.has(next))next++;
    slots.set(id,next);
    used.add(next);
    changed=true;
   }
  }
  // Swap with the existing owner so a returning library only recolours the two affected schools.
  if(largestTopic&&slots.get(largestTopic.groupKey)!==cinnabarSlot){
   const previousSlot=slots.get(largestTopic.groupKey);
   for(const [id,slot] of slots){
    if(slot===cinnabarSlot){slots.set(id,previousSlot);break;}
   }
   slots.set(largestTopic.groupKey,cinnabarSlot);
   changed=true;
  }
  for(const id of ids)domains.set(id,pigmentAt(slots.get(id)));
  if(storageKey&&changed){
   try{root.localStorage.setItem(storageKey,JSON.stringify(Object.fromEntries(slots)));}
   catch{/* The active catalog still uses the assigned slots for this visit. */}
  }
 }
 function forDomain(id){return domains.get(id)||null;}
 function forFish(domainId,fishKey){
  const color=forDomain(domainId);
  if(!color)return unpainted;
  const seed=hash(fishKey),phase=1+seed/4294967296*(2*Math.PI);
  const companion=largestTopic&&domainId===largestTopic.groupKey&&fishKey!==largestTopic.key;
  const rgb=companion?cinnabarAccents[seed%cinnabarAccents.length]:color.rgb;
  return [...rgb,phase];
 }
 // Exchange a named pigment in a coat recipe. The recipe supplies its own
 // stencil and strength; pigments outside that stencil retain their source RGB.
 function wash(ink,paint,amount=1){
  if(!paint||paint[3]<=0||amount<=0)return ink;
  const value=Math.max(...ink),luma=.27*ink[0]+.56*ink[1]+.17*ink[2];
  const shade=(.24+.62*value+.14*luma)*(.96+.04*(paint[3]-1)/6.2831853);
  const strength=.98*amount;
  return ink.map((v,i)=>v+(paint[i]*shade-v)*strength);
 }
 // Keep the companion pigment's light/dark drawing but quiet its chroma.
 // A small reflection of the primary hue ties the two pigments together.
 function support(ink,paint,amount){
  if(!paint||paint[3]<=0||amount<=0)return ink;
  const luma=.27*ink[0]+.56*ink[1]+.17*ink[2],light=.27*paint[0]+.56*paint[1]+.17*paint[2];
  return ink.map((v,i)=>v+(luma*(1+.22*(paint[i]-light))-v)*amount);
 }
 const glsl=`
 vec3 schoolWash(vec3 ink,vec4 paint,float amount){
  if(paint.w<=0.||amount<=0.)return ink;
  float value=max(ink.r,max(ink.g,ink.b)),luma=dot(ink,vec3(.27,.56,.17));
  float shade=(.24+.62*value+.14*luma)*(.96+.04*(paint.w-1.)/6.2831853);
  return mix(ink,paint.rgb*shade,.98*amount);
 }
 vec3 schoolSupport(vec3 ink,vec4 paint,float amount){
  if(paint.w<=0.||amount<=0.)return ink;
  float luma=dot(ink,vec3(.27,.56,.17)),light=dot(paint.rgb,vec3(.27,.56,.17));
  return mix(ink,luma*(vec3(1.)+.22*(paint.rgb-light)),amount);
 }`;
 const coolPatterns=new Set(['ochiba','hariwake','reed']);
 const redPatterns=Object.freeze(['thirteen','whitecap','kohaku','calico','showa']);
 function redInk(rgb){
  if(!rgb)return false;
  const [r,g,b]=rgb;
  // Cinnabar and rose hues, including their mixed pigments.
  return r-Math.min(g,b)>.06&&r>g&&r>b&&g-b<=.42*(r-b)&&b-g<=.45*(r-g);
 }
 function coolOnly(coat){return coolPatterns.has(coat);}
 // Blue exceeds red across the green–cyan–blue–violet half of the hue circle.
 function compatible(coat,rgb){return !coolOnly(coat)||!rgb||rgb[2]>rgb[0];}
 function swatches(){
  return [...palette,...cinnabarAccents.map((rgb,i)=>({name:['胭脂','珊瑚红','砖红'][i],rgb}))].map(({name,rgb})=>({name,rgb:[...rgb]}));
 }
 const api={configure,forDomain,forFish,wash,support,glsl,swatches,coolOnly,compatible,redInk,redPatterns};
 root.LakeSchoolPigment=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(globalThis);
