(() => {
 const frame=document.querySelector('iframe'),patterns=document.querySelector('#patterns'),swatches=document.querySelector('#swatches');
 const picker=document.querySelector('#picker'),original=document.querySelector('#original'),params=new URLSearchParams(location.search);
 if(params.get('from')==='real')document.querySelector('#back').href+='&data=real';
 let view=params.get('view')==='overhead'?'overhead':'side';
 let studio=null,coat=params.get('coat')||'calico',ink=params.get('ink')||'朱砂',custom=params.get('rgb')||picker.value;
 const validHex=s=>/^#[0-9a-f]{6}$/i.test(s);
 if(!validHex(custom))custom=picker.value;
 picker.value=custom;
 const controls=document.querySelector('.preview-controls');
 for(const radio of controls.querySelectorAll('input')){
  if(radio.value===params.get(radio.name))radio.checked=true;
 }
 controls.addEventListener('change',draw);
 function selectedRGB(){
  if(ink==='自选')return [1,3,5].map(i=>parseInt(custom.slice(i,i+2),16)/255);
  return studio.colors.find(c=>c.name===ink)?.rgb;
 }
 function draw(){
  if(!studio)return;
  const pattern=studio.patterns.find(p=>p.key===coat)||studio.patterns[0];coat=pattern.key;
  const pigment=studio.colors.find(c=>c.name===ink);
  if(!pigment&&ink!=='自选'&&ink!=='原色')ink='原色';
  const rgb=selectedRGB();
  document.querySelector('#ink-heading').textContent=pattern.coolOnly?'鱼身用色 · 冷色适配':'鱼身用色';
  const distance=controls.querySelector('[name=distance]:checked').value;
  const size=controls.querySelector('[name=size]:checked').value;
  studio.show(coat,rgb,view,distance,size);
  document.querySelector('#angle').textContent=view==='side'?'看鱼背':'看侧身';
  document.querySelector('#current').textContent=pattern.name;
  document.querySelector('#current-color').textContent=ink==='自选'?ink+' '+custom.toUpperCase():ink;
  const red=studio.redInk(rgb);
  document.querySelector('#red-key').hidden=!red;
  for(const button of patterns.children){
   const preferred=red&&studio.redPatterns.includes(button.value);
   button.classList.toggle('red-preferred',preferred);button.title=preferred?'红系优选':'';
   button.setAttribute('aria-pressed',button.value===coat);
  }
  for(const [i,button] of Array.from(swatches.children).entries()){
   button.setAttribute('aria-pressed',button.value===ink);
   const recommended=studio.compatible(coat,studio.colors[i].rgb);
   button.classList.toggle('comparison-ink',!recommended);
   button.title=pattern.coolOnly?(recommended?'适配冷色':'对照试色'):'';
  }
  original.setAttribute('aria-pressed',ink==='原色');
  const url=new URL(location.href);url.searchParams.set('coat',coat);url.searchParams.set('ink',ink);url.searchParams.set('view',view);
  url.searchParams.set('distance',distance);url.searchParams.set('size',size);
  if(ink==='自选')url.searchParams.set('rgb',custom);else url.searchParams.delete('rgb');
  history.replaceState(null,'',url);
 }
 function init(){
  if(studio)return;
  studio=frame.contentWindow.lakePigmentStudio;
  if(!studio){document.querySelector('#current').textContent='预览未能载入，请检查 WebGL 后刷新';return;}
  studio.patterns.forEach(({key,name},index)=>{
   const b=document.createElement('button');b.className='pattern';b.value=key;
   b.style.setProperty('--row',(index*100/(studio.patterns.length-1))+'%');
   b.append(document.createElement('i'),name);b.onclick=()=>{
    if(coat!==key&&!studio.compatible(key,selectedRGB()))ink='石青';
    coat=key;draw();
   };patterns.append(b);
  });
  for(const c of studio.colors){
   const b=document.createElement('button');b.value=c.name;b.style.setProperty('--ink','rgb('+c.rgb.map(x=>Math.round(x*255)).join(' ')+')');
   b.append(document.createElement('i'),c.name);b.onclick=()=>{ink=c.name;draw()};swatches.append(b);
  }
  draw();
 }
 document.querySelector('#angle').onclick=()=>{view=view==='side'?'overhead':'side';draw()};
 original.onclick=()=>{ink='原色';draw()};
 picker.oninput=()=>{custom=picker.value;ink='自选';draw()};
 frame.addEventListener('load',init);if(frame.contentWindow.lakePigmentStudio)init();
})();
