/* Value caches for one linked fish program and its ordered transparent parts.
 * External uniform writers must invalidate their locations before reuse.
 * Arrays are copied on writes: mutable input identity is never a cache key. */
(function(root){'use strict';
 function createFishUniformState(gl){
  const locations=new Map(),stats={submitted:0,reused:0};
  function scalar(location,value){
   if(location==null)return false;
   const old=locations.get(location);
   if(old?.method==='uniform1f'&&Object.is(old.value,value)){stats.reused++;return false;}
   gl.uniform1f(location,value);stats.submitted++;
   if(old){old.method='uniform1f';old.value=value;}
   else locations.set(location,{method:'uniform1f',value});
   return true;
  }
  function vector(method,location,values){
   if(location==null)return false;
   const old=locations.get(location);
   let same=old?.method===method&&old.values.length===values.length;
   if(same)for(let i=0;i<values.length;i++)if(!Object.is(old.values[i],values[i])){same=false;break;}
   if(same){stats.reused++;return false;}
   gl[method](location,values);stats.submitted++;
   const saved=old?.values?.length===values.length?old.values:new Array(values.length);
   for(let i=0;i<values.length;i++)saved[i]=values[i];
   if(old){old.method=method;old.values=saved;}else locations.set(location,{method,values:saved});
   return true;
  }
  return{uniform1f:scalar,uniform2fv:(location,values)=>vector('uniform2fv',location,values),
   uniform4fv:(location,values)=>vector('uniform4fv',location,values),
   invalidate(location){locations.delete(location);},clear(){locations.clear();},stats};
 }
 function createFishOrderState(){
  let ready=false,hasMatrix=false,savedView,savedPitch,savedRoll;
  const matrixValues=new Float64Array(9);let references=[],parts=new Float64Array(0);
  function matches(matrix,view,pitch,roll,blocks){
   if(!ready||hasMatrix!==!!matrix||!Object.is(view,savedView)||!Object.is(pitch,savedPitch)||!Object.is(roll,savedRoll)||references.length!==blocks.length)return false;
   if(matrix)for(let i=0;i<9;i++)if(!Object.is(matrixValues[i],matrix[i]))return false;
   for(let i=0;i<blocks.length;i++){
    const block=blocks[i],at=i*4;if(references[i]!==block||!Object.is(parts[at+3],block.pigmentOrder))return false;
    for(let j=0;j<3;j++)if(!Object.is(parts[at+j],block.center[j]))return false;
   }
   return true;
  }
  function remember(matrix,view,pitch,roll,blocks){
   hasMatrix=!!matrix;savedView=view;savedPitch=pitch;savedRoll=roll;
   if(matrix)for(let i=0;i<9;i++)matrixValues[i]=matrix[i];
   if(references.length!==blocks.length){references=new Array(blocks.length);parts=new Float64Array(blocks.length*4);}
   for(let i=0;i<blocks.length;i++){
    const block=blocks[i],at=i*4;references[i]=block;parts[at+3]=block.pigmentOrder;
    for(let j=0;j<3;j++)parts[at+j]=block.center[j];
   }
   ready=true;
  }
  return{matches,remember};
 }
 const api={createFishUniformState,createFishOrderState};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else Object.assign(root,api);
})(globalThis);
