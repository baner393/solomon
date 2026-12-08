/* Text material reuses the retained SelectedTowerInk paper-field helpers:
 * Wet Edge addValueNoise / addFibers / blur3 and Sketchy Shader seeded random.
 * Their original code and MIT notices remain in tower-ink.js and vendor/.
 * Han titles use the original OFL Ma Shan Zheng font. Shan Shui's retained
 * lake stroke atlas supplies the surrounding UI brush marks (ink-interface.js).
 * DOM titles share a small paper texture. Only underwater labels need
 * individually rasterized glyphs for the water pass and its contact geometry.
 */
(function(root){'use strict';
 const query=new URLSearchParams(location.search);
 if(query.get('prototype')!=='experience'||query.get('inkType')==='flat')return;
 const selectors=['.xp-lake-name','.xp-domain-label span','.xp-topic-label',
  '.xp-focus-heading h1','.xp-directory-list h3','.xp-topic-row>span:first-child','.xp-directory h2',
  '.xp-reader-heading h1','.xp-version-label'];
 const selector=selectors.join(','),cache=new Map(),painted=new WeakMap(),rasters=new WeakMap();let scheduled=false,fontsReady=false,rendered=0;
 const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
 function hash(text){let n=2166136261;for(const ch of text){n^=ch.codePointAt(0);n=Math.imul(n,16777619);}return n>>>0;}
 // A vertical CJK inscription keeps Latin words together, sideways as in CSS
 // writing-mode: vertical-rl. Give each letter its true share of the water hit mask.
 const hasLatin=text=>/[\p{Script=Latin}0-9]/u.test(text);
 const sideways=ch=>/[\p{Script=Latin}\p{Mark}\u0020-\u007e\u00a0-\u00bf\u2000-\u206f]/u.test(ch);
 function installPaper(shell){
  const size=96,ink=root.SelectedTowerInk,settings=root.LAKE_UI_INK;
  const paper=new Float32Array(size*size),rand=ink.randomFor(settings.seed);
  ink.addValueNoise(paper,size,size,8,.28,rand);ink.addFibers(paper,size,size,rand);
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(size,size);
  for(let i=0;i<paper.length;i++){
   const grain=clamp((paper[i]-.045)/.34);
   pixels.data[i*4+3]=Math.round(255*clamp(.55+.45*grain-(rand()<.07?.48:0)));
  }
  ctx.putImageData(pixels,0,0);
  shell.style.setProperty('--xp-letter-paper',`url("${canvas.toDataURL()}")`);
 }
 function drawVertical(c,chars,metrics,rect,size,spacing,pl,pr,pt,bendTitle,cleanRows){
  const glyphs=[],axis=pl+(rect.width-pl-pr)/2;
  let top=pt;
  function record(i,end,x,y,left,right,high,low){
   glyphs.push({index:i,text:chars[i],y0:i?top/rect.height:0,y1:i===chars.length-1?1:end/rect.height,
    center:{x:x/rect.width,y:y/rect.height},
    bounds:{x0:left/rect.width,x1:right/rect.width,y0:high/rect.height,y1:low/rect.height}});
   top=end;
  }
  for(let i=0;i<chars.length;){
   const m=metrics[i];
   if(sideways(chars[i])){
    let end=i+1;while(end<chars.length&&sideways(chars[end]))end++;
    const word=chars.slice(i,end).join(''),start=top;
    c.save();c.letterSpacing=spacing+'px';
    const run=c.measureText(word),baseline=axis-(run.actualBoundingBoxAscent-run.actualBoundingBoxDescent)/2;
    c.translate(baseline,top);c.rotate(Math.PI/2);c.fillText(word,0,0);
    for(let j=i;j<end;j++){
     const next=start+c.measureText(chars.slice(i,j+1).join('')).width,mj=metrics[j];
     record(j,next,axis,(top+next)/2,baseline-mj.actualBoundingBoxDescent,baseline+mj.actualBoundingBoxAscent,top,next);
    }
    c.restore();cleanRows.push([start,top]);i=end;
   }else{
    const x=axis+(bendTitle?Math.sin(i/Math.max(1,chars.length-1)*Math.PI)*3:0),y=top+size/2;
    const left=x-m.width/2,baseline=y+(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2;
    c.fillText(chars[i],left,baseline);
    record(i,top+size+spacing,x,y,left-m.actualBoundingBoxLeft,left+m.actualBoundingBoxRight,baseline-m.actualBoundingBoxAscent,baseline+m.actualBoundingBoxDescent);
    i++;
   }
  }
  return glyphs;
 }
 function maskFor(el,rect,style,text){
  const settings=root.LAKE_UI_INK,ink=root.SelectedTowerInk,d=settings.resolution;
  const W=Math.max(1,Math.ceil(rect.width*d)),H=Math.max(1,Math.ceil(rect.height*d));
  const schoolBrush=el.matches('.xp-domain-label[data-school-color] span')&&root.LakeUiInk?.schoolBrush;
  const key=[text,W,H,style.fontSize,style.fontFamily,style.letterSpacing,style.writingMode,style.textAlign,style.padding,!!schoolBrush].join('|');
  if(painted.get(el)===key)return null;if(cache.has(key)){painted.set(el,key);rasters.set(el,cache.get(key));return cache.get(key);}
  const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;const c=canvas.getContext('2d',{willReadFrequently:true});
  const size=parseFloat(style.fontSize),spacing=parseFloat(style.letterSpacing)||0,pl=parseFloat(style.paddingLeft)||0,pt=parseFloat(style.paddingTop)||0,pr=parseFloat(style.paddingRight)||0,pb=parseFloat(style.paddingBottom)||0;
  c.scale(d,d);c.font=`${style.fontWeight} ${size}px ${style.fontFamily}`;c.fillStyle='white';c.textBaseline='alphabetic';
  const chars=[...text],vertical=style.writingMode.startsWith('vertical'),metrics=chars.map(ch=>c.measureText(ch));
  const cleanRows=[];
  const glyphs=vertical?drawVertical(c,chars,metrics,rect,size,spacing,pl,pr,pt,el.matches('.xp-domain-label span'),cleanRows):[];
  if(!vertical){
   const total=metrics.reduce((s,m)=>s+m.width,0)+spacing*chars.length;let x=pl;
   if(style.textAlign==='center')x+=(rect.width-pl-pr-total)/2;
   if(style.textAlign==='right'||style.textAlign==='end')x=rect.width-pr-total;
   chars.forEach((ch,i)=>{const m=metrics[i],y=pt+(rect.height-pt-pb)/2+(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2;c.fillText(ch,x,y);x+=m.width+spacing;});
  }
  c.setTransform(1,0,0,1,0,0);const original=c.getImageData(0,0,W,H),glyph=new Float32Array(W*H),paper=new Float32Array(W*H),rand=ink.randomFor(hash(text)^settings.seed);
  for(let i=0;i<glyph.length;i++)glyph[i]=original.data[i*4+3]/255;
  // Same paper recipe as the selected tower, scaled to letter size.
  for(const [scale,amp]of [[size*d*.9,.20],[size*d*.25,.12],[Math.max(2,size*d*.06),.10]])ink.addValueNoise(paper,W,H,scale,amp,rand);
  ink.addFibers(paper,W,H,rand);const soft=ink.blur3(glyph,W,H),field=ink.blur3(paper,W,H),image=c.createImageData(W,H);
  const at=(a,x,y)=>a[clamp(y,0,H-1)*W+clamp(x,0,W-1)],strength=settings.inkStrength;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
   const i=y*W+x,a=glyph[i];if(a<.002&&soft[i]<.002)continue;
   const deposit=clamp((paper[i]-.045)/.34),edge=Math.max(0,a-Math.min(at(glyph,x-1,y),at(glyph,x+1,y),at(glyph,x,y-1),at(glyph,x,y+1)));
   const fibre=Math.max(0,paper[i]-field[i])*9,flight=clamp((deposit-.68)*4+fibre,0,1)*settings.dryBrush;
   const alpha=clamp(a*(settings.baseOpacity+settings.pigmentVariation*deposit+edge*settings.edgeDeposit*settings.lineStrength-flight)*strength+Math.max(0,soft[i]-a)*settings.wetEdge);
   image.data[i*4]=image.data[i*4+1]=image.data[i*4+2]=255;image.data[i*4+3]=Math.round(alpha*255);
  }
  c.putImageData(image,0,0);
  const atlas=root.LakeUiInk?.brushAtlas;
  if(atlas){c.save();c.globalCompositeOperation='destination-out';
   for(let i=0;i<chars.length*5;i++){c.save();c.translate(rand()*W,rand()*H);c.rotate((rand()-.5)*.55);c.globalAlpha=.14+rand()*.18;c.drawImage(atlas,(i%8)*128,(Math.floor(i/8)%8)*64,128,64,-size*d*.45,-size*d*.18,size*d*.9,size*d*.36);c.restore();}
   c.restore();}
  // Sparse dry pigment gaps, scaled with the lettering, retain solid stroke
  // edges. This is material granularity rather than moving display particles.
  const grainScale=clamp(size/28,.85,2);
  c.save();c.globalCompositeOperation='destination-out';c.fillStyle='white';
  for(let i=0,n=Math.floor(W*H/(d*d)*.075);i<n;i++){
   const x=rand()*W,y=rand()*H,k=Math.floor(y)*W+Math.floor(x);if(glyph[k]<.95)continue;
   const r=(.20+rand()*.40)*d*grainScale;c.globalAlpha=settings.grainGaps*(.4+.6*rand());c.beginPath();c.ellipse(x,y,r,r*(.5+rand()*.45),rand()*Math.PI,0,Math.PI*2);c.fill();
  }c.restore();
  // Pigment grains stay clipped to real glyphs; they never drift or replace text.
  const grains=document.createElement('canvas');grains.width=W;grains.height=H;const g=grains.getContext('2d');
  g.fillStyle='white';for(let i=0,n=Math.floor(W*H/(d*d)*.055);i<n;i++){const x=rand()*W,y=rand()*H,k=Math.floor(y)*W+Math.floor(x);if(glyph[k]<.85)continue;const r=(settings.grainRadius[0]+rand()*(settings.grainRadius[1]-settings.grainRadius[0]))*d*grainScale;g.globalAlpha=settings.grainOpacity*(.35+.65*rand());g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();}
  g.globalCompositeOperation='destination-in';const glyphCanvas=document.createElement('canvas');glyphCanvas.width=W;glyphCanvas.height=H;glyphCanvas.getContext('2d').putImageData(original,0,0);g.drawImage(glyphCanvas,0,0);c.drawImage(grains,0,0);
  // Submerged names need a texture. Restore solid native Latin strokes inside it.
  for(const [from,to] of cleanRows){
   const top=Math.floor(from*d),height=Math.ceil(to*d)-top;
   if(height>0)c.putImageData(original,0,0,0,top,W,height);
  }

  const value={canvas,glyphs,width:rect.width,height:rect.height};
  if(schoolBrush){
   // Under water one texture holds the lettering and the last glyph's brush mark.
   const width=parseFloat(style.getPropertyValue('--xp-swatch-width'))*d,height=parseFloat(style.getPropertyValue('--xp-swatch-height'))*d,bottom=parseFloat(style.getPropertyValue('--xp-swatch-bottom'))*d;
   c.drawImage(schoolBrush,(W-width)/2,H-height-bottom,width,height);
   value.swatchStart=1-pb/rect.height;
  }
  rasters.set(el,value);if(cache.size>=160)cache.delete(cache.keys().next().value);cache.set(key,value);painted.set(el,key);rendered++;return value;
 }
 function paint(){scheduled=false;if(!fontsReady)return;let changed=false;
  for(const el of document.querySelectorAll(selector)){
   if(el.closest('[hidden]')||el.tagName==='BUTTON')continue;
   const text=el.textContent.trim();
   if(!el.matches('.xp-domain-label span')){
    el.classList.toggle('xp-ink-painted',!!text&&!hasLatin(text));
    continue;
   }
   const rect={width:el.offsetWidth,height:el.offsetHeight};
   if(text&&rect.width>=2&&rect.height>=2&&maskFor(el,rect,getComputedStyle(el),text))changed=true;
  }
  document.documentElement.dataset.inkType='paper-pigment';if(changed)window.dispatchEvent(new Event('lake-ink-ready'));
 }
 function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(paint);}}
 async function start(local=false){
  if(local){
   // Our sheet declares the faces. Wait for it, not unrelated images or fonts.
   const css=document.querySelector('link[href="runtime/experience-prototype.css"]');
   if(css&&!css.sheet)await new Promise(resolve=>{
    const done=()=>{css.removeEventListener('load',done);css.removeEventListener('error',done);resolve();};
    css.addEventListener('load',done);css.addEventListener('error',done);
   });
  }
  await Promise.all([document.fonts.load('24px LakeInk','知识湖造物与设计').catch(()=>{}),document.fonts.load('24px LakeLatin','Ag2').catch(()=>{})]);
  if(!local)await document.fonts.ready;
  const shell=document.querySelector('.xp-shell');
  if(!shell||!root.SelectedTowerInk||!root.LAKE_UI_INK)return;fontsReady=true;installPaper(shell);
  new MutationObserver(schedule).observe(shell,{childList:true,subtree:true,characterData:true});
  if(local)window.addEventListener('lake-domain-labels-mounted',schedule);
  const resize=new ResizeObserver(schedule);resize.observe(document.documentElement);window.addEventListener('resize',schedule);window.addEventListener('lake-school-brush-ready',schedule);schedule();
  root.lakeInkTypeReview={rasterFor:el=>rasters.get(el),snapshot:()=>({method:'retained-paper-field-and-glyph-pigment',rendered,cacheEntries:cache.size,painted:document.querySelectorAll('.xp-ink-painted').length,settings:{...root.LAKE_UI_INK}})};
 }
 if(typeof root.LakeRuntimeRevision==='string')start(true);
 else if(document.readyState==='complete')start();
 else window.addEventListener('load',()=>start(),{once:true});
})(globalThis);
