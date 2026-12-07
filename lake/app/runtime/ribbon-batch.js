/* Adjacent draws may share one static vertex buffer without changing their
 * order, prefixes, or the original buffers used by material-particle handles.
 * The caller owns compatible GL state and binds the packed vertex layout. */
(function(root){'use strict';
 function createRibbonBatch(gl,options={}){
  const strideFloats=options.strideFloats??21,strideBytes=strideFloats*Float32Array.BYTES_PER_ELEMENT;
  if(!Number.isSafeInteger(strideFloats)||strideFloats<1)throw Error('Invalid ribbon vertex stride');
  const extension=options.multiDraw===false?null:gl.getExtension('WEBGL_multi_draw');
  const available=typeof extension?.multiDrawArraysWEBGL==='function',records=new Map();
  let packedBuffer=null,sealed=false,vertices=0,firsts=new Int32Array(16),counts=new Int32Array(16);
  const stats={registeredBuffers:0,vertices:0,packedBytes:0,uploads:0,logicalDraws:0,batchCalls:0,fallbackCalls:0,submittedVertices:0};
  const integer=(value,name)=>{if(!Number.isSafeInteger(value)||value<0||value>0x7fffffff)throw Error('Invalid ribbon '+name);return value;};
  function register(buffer,data){
   if(sealed)throw Error('Ribbon registration is already sealed');
   if(!buffer||records.has(buffer))throw Error('Invalid or duplicate ribbon buffer');
   if(!(data instanceof Float32Array)||data.length%strideFloats)throw Error('Ribbon data must contain complete Float32 vertices');
   const count=integer(data.length/strideFloats,'vertex count');integer(vertices+count,'packed vertex count');
   // Copy what was submitted now: later caller mutations must not change the
   // immutable GPU upload that the original logical buffer represents.
   records.set(buffer,{source:data.slice(),baseVertex:vertices,count,binding:null});vertices+=count;
   stats.registeredBuffers=records.size;stats.vertices=vertices;stats.packedBytes=vertices*strideBytes;
  }
  function seal(){
   if(sealed)return packedBuffer;sealed=true;
   if(!vertices)return null;
   const data=new Float32Array(vertices*strideFloats);
   for(const record of records.values())data.set(record.source,record.baseVertex*strideFloats);
   const previous=gl.getParameter(gl.ARRAY_BUFFER_BINDING);packedBuffer=gl.createBuffer();
   if(!packedBuffer){for(const record of records.values())record.source=null;return null;}
   gl.bindBuffer(gl.ARRAY_BUFFER,packedBuffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);stats.uploads++;
   gl.bindBuffer(gl.ARRAY_BUFFER,previous);
   for(const record of records.values()){
    record.source=null;
    record.binding=Object.freeze({buffer:packedBuffer,baseVertex:record.baseVertex,byteOffset:record.baseVertex*strideBytes,count:record.count});
   }
   return packedBuffer;
  }
  function binding(buffer){return sealed?records.get(buffer)?.binding??null:null;}
  function range(buffer,first=0,count){
   const record=binding(buffer);if(!record)throw Error('Unpacked ribbon buffer');
   integer(first,'first vertex');count=count??record.count-first;integer(count,'draw count');
   if(first+count>record.count)throw Error('Ribbon range exceeds its original buffer');
   return{first:record.baseVertex+first,count};
  }
  function reserve(length){
   if(length<=firsts.length)return;
   const capacity=2**Math.ceil(Math.log2(length));firsts=new Int32Array(capacity);counts=new Int32Array(capacity);
  }
  function draw(run,mode=gl.POINTS){
   if(!sealed||!packedBuffer)throw Error('Ribbon buffer must be sealed before drawing');
   const list=Array.isArray(run),length=list?run.length:run?.length??run?.counts?.length??0;
   integer(length,'run length');reserve(length);let size=0,submitted=0;
   for(let i=0;i<length;i++){
    const first=integer(list?run[i].first:run.firsts[i],'first vertex'),count=integer(list?run[i].count:run.counts[i],'draw count');
    if(first+count>vertices)throw Error('Ribbon run exceeds the packed buffer');
    if(!count)continue;firsts[size]=first;counts[size]=count;size++;submitted+=count;
   }
   if(!size)return;
   stats.logicalDraws+=size;stats.submittedVertices+=submitted;
   if(available&&size>1){extension.multiDrawArraysWEBGL(mode,firsts,0,counts,0,size);stats.batchCalls++;}
   else for(let i=0;i<size;i++){gl.drawArrays(mode,firsts[i],counts[i]);stats.fallbackCalls++;}
  }
  function resetStats(){for(const key of ['logicalDraws','batchCalls','fallbackCalls','submittedVertices'])stats[key]=0;}
  return{register,seal,binding,range,draw,available,stats,get buffer(){return packedBuffer;},get strideBytes(){return strideBytes;},resetStats,
   snapshot:()=>({...stats,multiDrawAvailable:available,sealed,physicalDrawCalls:stats.batchCalls+stats.fallbackCalls}),
   dispose(){if(packedBuffer)gl.deleteBuffer(packedBuffer);packedBuffer=null;for(const record of records.values())record.binding=null;}
  };
 }
 const api={createRibbonBatch};if(typeof module!=='undefined'&&module.exports)module.exports=api;else Object.assign(root,api);
})(globalThis);
