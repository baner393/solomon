/* Cached glyph masks -> GPU colour/depth attachments for the shared water pass.
 * Premultiplied colour and a separate optical depth, never a screen overlay.
 */
(function(root){'use strict';
 const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
 const fx=l=>{const r=l.retoss,stage=r?.stage==='dissolve'?1:r?.stage==='drop'?2:0;return[stage,stage?clamp(r.progress??0):0,stage?clamp(r.surfaceMix??0):0,stage?clamp(r.drift??0):0];};
 const opticalDepth=l=>{const r=fx(l);return r[0]?Math.max(6/255,l.depth*(1-.96*r[2])):l.depth;};
 function createSubmergedInkLayer(gl,{program,newTexture,texture,uniform}){
  const color=newTexture(),depth=newTexture();for(const t of [color,depth]){gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));}
  const shader=program(`#version 300 es
   precision highp float;in vec2 local;in vec2 tile;uniform sampler2D glyph;uniform vec4 tint;uniform vec4 swatch;uniform float waterDepth;uniform vec4 retossFx;
   layout(location=0)out vec4 ink;layout(location=1)out vec4 optical;
   float pigment(vec2 p){return texture(glyph,vec2(p.x,1.-p.y)).a;}
   float grain(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
   void main(){if(any(lessThan(tile,vec2(0)))||any(greaterThan(tile,vec2(1))))discard;
    float alpha=texture(glyph,vec2(local.x,1.-local.y)).a;
    if(retossFx.x>.5){
     float p=retossFx.y,wash=retossFx.x<1.5?smoothstep(0.,1.,p):1.-smoothstep(0.,1.,p);
     vec2 texel=1./vec2(textureSize(glyph,0));
     vec2 flow=vec2(sin(local.y*47.+p*5.),cos(local.x*31.-p*4.))*texel*wash*2.4*retossFx.w;
     vec2 wet=local+flow;float core=pigment(wet),spread=1.+wash*2.;
     float halo=(pigment(wet+vec2(texel.x*spread,0))+pigment(wet-vec2(texel.x*spread,0))+pigment(wet+vec2(0,texel.y*spread))+pigment(wet-vec2(0,texel.y*spread)))*.25;
     float gaps=smoothstep(wash-.16,wash+.2,grain(floor(local/texel*.45)));
     alpha=mix(core,max(core*.6,halo*.72),wash*.8)*mix(1.,gaps,wash*.78);
    }
    float a=alpha*tint.a;if(a<.001)discard;
    vec3 pigmentColor=local.y>=swatch.w?swatch.rgb:tint.rgb;
    ink=vec4(pigmentColor*a,a);optical=vec4(waterDepth/6.,0,0,1);}`,`#version 300 es
   layout(location=0)in vec2 position;out vec2 local;out vec2 tile;uniform vec4 glyphSlice;uniform vec2 glyphShift;uniform vec4 bounds;uniform vec2 viewport;uniform float angle;uniform vec4 retossFx;
   void main(){tile=position*.5+.5;local=glyphSlice.xy+tile*glyphSlice.zw;vec2 q=(local-.5)*bounds.zw*viewport+glyphShift*viewport;
    if(retossFx.x>.5){float p=retossFx.y,wash=retossFx.x<1.5?smoothstep(0.,1.,p):1.-smoothstep(0.,1.,p);
     q+=vec2(sin(local.y*23.+p*5.)*2.4,cos(local.y*19.-p*4.)*.8)*wash*retossFx.w;
     if(retossFx.x>1.5)q.y-=(1.-p)*(1.-p)*8.;}
    float c=cos(angle),s=sin(angle);vec2 p=bounds.xy+bounds.zw*.5+mat2(c,s,-s,c)*q/viewport;gl_Position=vec4(p*vec2(2.,-2.)+vec2(-1.,1.),0,1);}`);
  const vao=gl.createVertexArray(),buffer=gl.createBuffer(),framebuffer=gl.createFramebuffer(),glyphs=new Map();
  const oldVao=gl.getParameter(gl.VERTEX_ARRAY_BINDING);gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);gl.bindVertexArray(oldVao);
  let labels=[],revision=0,drawn=-1,W=1,H=1,draws=0,uploads=0;
  function set(samples){labels=samples.filter(s=>s.opacity>.005&&s.mask&&s.depth>0);revision++;}
  function render(w,h){
   if(!labels.length)return;if(drawn===revision&&W===w&&H===h)return;
   const oldFramebuffer=gl.getParameter(gl.FRAMEBUFFER_BINDING),oldVao=gl.getParameter(gl.VERTEX_ARRAY_BINDING);
   gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);
   if(W!==w||H!==h){W=w;H=h;for(const [i,t]of [color,depth].entries()){gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,W,H,0,gl.RGBA,gl.UNSIGNED_BYTE,null);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0+i,gl.TEXTURE_2D,t,0);}gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]);if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Submerged ink framebuffer incomplete');}
   gl.viewport(0,0,W,H);gl.clearBufferfv(gl.COLOR,0,new Float32Array(4));gl.clearBufferfv(gl.COLOR,1,new Float32Array(4));gl.disable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.bindVertexArray(vao);gl.useProgram(shader.p);
   for(const label of [...labels].sort((a,b)=>opticalDepth(b)-opticalDepth(a))){
    let item=glyphs.get(label.id);if(!item){item={texture:gl.createTexture(),image:null};glyphs.set(label.id,item);gl.bindTexture(gl.TEXTURE_2D,item.texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);}
    if(item.image!==label.mask){gl.bindTexture(gl.TEXTURE_2D,item.texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,label.mask);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);item.image=label.mask;uploads++;}
    texture(shader,'glyph',item.texture,0);uniform(shader,'bounds',label.rect);uniform(shader,'viewport',[W,H]);uniform(shader,'angle',label.angle||0);uniform(shader,'tint',[...label.color,label.opacity]);uniform(shader,'waterDepth',opticalDepth(label));uniform(shader,'retossFx',fx(label));
    uniform(shader,'swatch',[...(label.swatch??label.color),label.swatchStart??2]);
    const cells=label.glyphs?.length?label.glyphs:[{index:0,y0:0,y1:1}];
    for(const cell of cells){const shift=label.glyphOffsets?.[cell.index]??{x:0,y:0};uniform(shader,'glyphSlice',[0,cell.y0,1,cell.y1-cell.y0]);uniform(shader,'glyphShift',[shift.x,shift.y]);gl.drawArrays(gl.TRIANGLES,0,3);}
   }
   gl.disable(gl.BLEND);gl.bindVertexArray(oldVao);gl.bindFramebuffer(gl.FRAMEBUFFER,oldFramebuffer);drawn=revision;draws++;
  }
  return{color,depth,set,render,get count(){return labels.length},snapshot:()=>({count:labels.length,draws,uploads,size:[W,H],method:'glyph-rgba-and-optical-depth-in-shared-water',labels:labels.map(l=>({id:l.id,depth:l.depth,opticalDepth:opticalDepth(l),retoss:l.retoss??null,rect:l.rect,world:l.world,angle:l.angle||0,opacity:l.opacity,swatch:l.swatchStart!==undefined?l.swatch:null,glyphOffsets:l.glyphOffsets??[]}))}),dispose(){for(const item of glyphs.values())gl.deleteTexture(item.texture);gl.deleteBuffer(buffer);gl.deleteVertexArray(vao);gl.deleteFramebuffer(framebuffer)}};
 }
 root.createSubmergedInkLayer=createSubmergedInkLayer;
})(globalThis);
