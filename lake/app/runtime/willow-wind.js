/* Layered motion of the accepted low-view willows. Atlas shapes are generated
 * by the original 3D/Shan Shui recipe; branches, twigs and leaf fans have
 * separate pivots. Parent transforms keep attachments continuous and roots fixed.
 */
(function(root){'use strict';
 function createWillowWind(){const assets={},metrics={frames:0,maxBranchPixels:0,maxLeafPixels:0,rootDisplacement:0},layerCanvas=document.createElement('canvas'),layerContext=layerCanvas.getContext('2d');let ready=false,lastTransforms=[];
  const image=url=>new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=reject;im.src=url});
  const promise=Promise.all([fetch('../assets/willows/willow-layers.json').then(r=>{if(!r.ok)throw Error('枝叶分层加载失败');return r.json()}),image('../assets/willows/willow-atlas.png')]).then(([data,atlas])=>{Object.assign(assets,{data,atlas});ready=true;return data});
  const identity=()=>[1,0,0,1,0,0],multiply=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]],point=(m,p)=>[m[0]*p[0]+m[2]*p[1]+m[4],m[1]*p[0]+m[3]*p[1]+m[5]],rotate=(p,a)=>{const c=Math.cos(a),s=Math.sin(a);return[c,s,-s,c,p[0]-c*p[0]+s*p[1],p[1]-s*p[0]-c*p[1]]};
  function paint(ctx,width,height,placements,wind){if(!ready)return false;if(layerCanvas.width!==width||layerCanvas.height!==height){layerCanvas.width=width;layerCanvas.height=height}ctx.clearRect(0,0,width,height);lastTransforms=[];let branchMax=0,leafMax=0,roots=0;
   for(const place of placements){const model=assets.data.models.find(m=>m.id===place.id);if(!model)continue;layerContext.clearRect(0,0,width,height);const matrices=new Map(),base=identity(),shore=FishLakeSpace.worldAt(place.rootX/width,place.rootY/height,width/height);
    for(const layer of model.layers){const air=wind.node(model.id+':'+layer.id,{x:shore.x+layer.world[0],z:shore.z+layer.world[2],height:Math.max(0,layer.world[1])},layer.kind),strength=Math.min(3.4,air.speed),direction=Math.cos(wind.sampleAt(air.x,air.z,air.height).direction),phase=layer.phase,parent=matrices.get(layer.parent)||base;let angle=0;
     if(layer.kind==='branch'){const stiffness=layer.rootBranch?.18:1;angle=(.0048+.0015*strength)*strength*stiffness*(.66*Math.sin(air.phaseBranch+phase)+.34*Math.sin(air.phaseBranch*.63+phase*.72))*direction;}
     else if(layer.kind==='twig')angle=.012*strength*(.72*Math.sin(air.phaseBranch*1.18+phase)+.28*Math.sin(air.phaseLeaf*.41+phase))*direction;
     else angle=.026*strength*(.62*Math.sin(air.phaseLeaf+phase)+.25*Math.sin(air.phaseLeaf*1.71+phase*.83)+.13*Math.sin(air.phaseLeaf*2.63+phase))*direction;
     const matrix=multiply(parent,rotate(layer.pivot,angle));matrices.set(layer.id,matrix);const p=point(matrix,layer.tip),dx=(p[0]-layer.tip[0])*place.scale,dy=(p[1]-layer.tip[1])*place.scale,displacement=Math.hypot(dx,dy);if(layer.kind==='leaf')leafMax=Math.max(leafMax,displacement);else branchMax=Math.max(branchMax,displacement);if(layer.rootBranch){const q=point(matrix,layer.pivot);roots=Math.max(roots,Math.hypot(q[0]-layer.pivot[0],q[1]-layer.pivot[1])*place.scale)}
     layerContext.save();layerContext.translate(place.rootX-model.anchor.x*place.scale,place.rootY-model.anchor.y*place.scale);layerContext.scale(place.scale,place.scale);layerContext.transform(...matrix);const r=layer.rect;layerContext.drawImage(assets.atlas,r.x,r.y,r.width,r.height,layer.bounds.x,layer.bounds.y,r.width,r.height);layerContext.restore();lastTransforms.push({tree:place.id,id:layer.id,kind:layer.kind,angle,tipPixels:displacement,parent:layer.parent,localSpeed:air.speed,delay:air.delay});
    }ctx.save();ctx.globalAlpha=place.alpha;ctx.drawImage(layerCanvas,0,0);ctx.restore();
   }
   metrics.frames++;metrics.maxBranchPixels=branchMax;metrics.maxLeafPixels=leafMax;metrics.rootDisplacement=roots;return true;
  }
  return{ready:()=>promise,paint,get loaded(){return ready},snapshot:()=>({...metrics,layers:lastTransforms})};
 }
 root.createWillowWind=createWillowWind;
})(globalThis);
