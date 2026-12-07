/* Cached 14 cloud layers; shared fit keeps narrow/compact views subordinate.
 * Sources/licensing: ../assets/clouds/README.md. All scaling remains uniform.
 */
(function(root){'use strict';const W=2560,H=1600,assets={},files={wash:'underwash.png',far:'far-ink.png',farBrush:'far-brush.png',middle:'middle-old-ink.png',near:'near-ink.png',nearBrush:'near-brush.png'};
const loaded=Promise.all(Object.entries(files).map(([name,file])=>new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>{assets[name]=im;resolve();};im.onerror=()=>reject(Error('云层加载失败：'+file));im.src='../assets/clouds/'+file;})));
function cover(ctx,im,w,h){const s=Math.max(w/im.width,h/im.height);ctx.drawImage(im,(w-im.width*s)*.5,(h-im.height*s)*.5,im.width*s,im.height*s);}
function blend(a,b,k){return {s:a.s+(b.s-a.s)*k,x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k};}
function retreat(t,k,x,y){return {s:t.s*k,x:x+(t.x-x)*k,y:y+(t.y-y)*k};}
const api={ready:()=>loaded,source:'cloud-low-view-20261204',cacheOnly:true,lastLayout:null,paintClouds(ctx,w,h,layout,ink=.82){if(!assets.near)return;const fit=lakeSceneryFit(w,h),opacity=Math.max(0,Math.min(1,ink))*fit.cloudAlpha;
ctx.save();ctx.globalAlpha=opacity*.28;cover(ctx,assets.wash,w,h);
const s=Math.max(w/W,h/H),wide={s,x:(w-W*s)*.5,y:(h-H*s)*.5};
const nearScale=w*.58/1250,farScale=w*.56/1050,middleScale=w*.98/W;
let near=blend(wide,{s:nearScale,x:w*1.10-2520*nearScale,y:h*.15-160*nearScale},fit.narrow);
let far=blend(wide,{s:farScale,x:-w*.12,y:h*.54-650*farScale},fit.narrow);
let middle=blend(wide,{s:middleScale,x:-w*.12,y:h*.52-900*middleScale},fit.narrow);
// Small landscape windows also need breathing room, without a portrait jump.
near=retreat(near,1-.10*fit.compact,w*1.04,h*.18);far=retreat(far,1-.08*fit.compact,0,h*.58);middle=retreat(middle,1-.08*fit.compact,w*.5,h*.58);
// Lower the broad-screen baseline; the already restrained narrow layout stays intact.
if(fit.cloudScale<1){near=retreat(near,fit.cloudScale,w*1.04,h*.18);far=retreat(far,fit.cloudScale,0,h*.58);middle=retreat(middle,fit.cloudScale,w*.5,h*.58);}
// Keep clouds in the open intervals between foreground silhouettes.
near=retreat(near,.92,w*1.04,h*.18);near.x+=w*.01;near.y-=h*.035;
far=retreat(far,.80,0,h*.58);far.x+=w*.01;far.y+=h*(.12-.26*fit.narrow);
let farVisibility=1,clearance=null;
if(layout.treeModels){
 const dpr=Math.min(1.5,devicePixelRatio||1),header=document.querySelector('main>header'),safeTop=Math.max(h*.105,(header?.getBoundingClientRect().bottom||0)*dpr+10*dpr);
 const treeTop=(id,side,rootY,allow)=>{const m=layout.treeModels.find(t=>t.id===id),sc=Math.min(allow/m.width,(allow/1.75)/m.height);return rootY-m.anchor.y*sc;};
 const leftTop=treeTop('left',1,layout.leftY+h*fit.leftDrop,Math.min(w*fit.leftFraction,h*.93)),rightTop=treeTop('right',-1,layout.rightY+h*fit.rightDrop,Math.min(w*fit.rightFraction,h*.72));
 const bottom=leftTop-h*.03,space=Math.max(1,bottom-safeTop);
 far.s=Math.min(far.s,space/(1117-680));far.y=bottom-1117*far.s;
 farVisibility=Math.max(0,Math.min(1,(space-12*dpr)/(48*dpr)));
 const nearBottom=rightTop-h*.03;if(near.y+1077*near.s>nearBottom){near.s=Math.min(near.s,Math.max(1,nearBottom-safeTop)/(1077-322));near.y=nearBottom-1077*near.s;}
 clearance={leftTreeTop:leftTop,rightTreeTop:rightTop,safeTop,farVisibility};
}
for(const [name,t]of [['far',far],['farBrush',far],['middle',middle],['near',near],['nearBrush',near]]){ctx.globalAlpha=opacity*(name==='middle'?fit.middleAlpha*.65:(name==='far'||name==='farBrush')?farVisibility:1);ctx.drawImage(assets[name],t.x,t.y,W*t.s,H*t.s);}
ctx.restore();api.lastLayout={format:w/h<.82?'portrait':'wide',width:w,height:h,far,middle,near,ink:opacity,fit,clearance};}};root.WhiteInkClouds=api;
})(globalThis);
