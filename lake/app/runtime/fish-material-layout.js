/* Assign documents to an existing set of native pigment vertices. Only their
 * identities can be permuted: particle motion, spacing and links stay native. */
(function(root){
 'use strict';

 function trajectoryCosts(frames,aspect,span){
  const count=frames[0].length,costs=Array.from({length:count},()=>new Float64Array(count));
  for(let i=0;i<count;i++)for(let j=0;j<i;j++){
   let first=0,total=0,peak=0,drift=0,samples=0,steps=0,previous=null;
   for(const frame of frames){
    const a=frame[i],b=frame[j];
    // A wrapping grain is fading at the transport seam. Do not interpret its
    // jump across the body as a physical velocity.
    if(!a||!b||a.weight<.15||b.weight<.15){previous=null;continue;}
    const x=(a.x-b.x)*aspect/span,y=(a.y-b.y)/span;
    // q.z is camera-space depth in model units; the fish is 1435 units long.
    const z=((a.depth||0)-(b.depth||0))/1435;
    const projected=Math.hypot(x,y),length=Math.hypot(projected,z);
    if(!samples)first=length;
    total+=length+2*Math.max(0,.035-projected);
    peak=Math.max(peak,length);
    if(previous){drift+=Math.hypot(x-previous.x,y-previous.y,z-previous.z);steps++;}
    previous={x,y,z};samples++;
   }
   // Keep immediate neighbours legible, favour sustained proximity, and avoid
   // long spans or opposing trajectories later in the sampled flow.
   const cost=samples ? .22*first+.50*total/samples+.28*peak+.25*drift/Math.max(1,steps) : 2;
   costs[i][j]=costs[j][i]=cost+.10*(1-samples/frames.length);
  }
  return costs;
 }

 function graphOrder(neighbors){
  const degreeOrder=neighbors.map((_,i)=>i).sort((a,b)=>neighbors[b].length-neighbors[a].length||a-b);
  const order=[],seen=new Set();
  for(const start of degreeOrder){
   if(seen.has(start))continue;
   const queue=[start];seen.add(start);
   for(let i=0;i<queue.length;i++){
    const node=queue[i];order.push(node);
    for(const peer of neighbors[node]){
     if(!seen.has(peer)){seen.add(peer);queue.push(peer);}
    }
   }
  }
  return order;
 }

 function improve(slots,neighbors,costs){
  const count=slots.length;
  // Pair exchanges minimise the summed cost of the actual references. Moving
  // an isolated document can free its spot for a connected neighbour.
  function change(node,partner,from,to){
   let delta=0;
   for(const peer of neighbors[node]){
    if(peer!==partner)delta+=costs[to][slots[peer]]-costs[from][slots[peer]];
   }
   return delta;
  }
  for(let sweep=0;sweep<6;sweep++){
   let changed=false;
   for(let i=0;i<count;i++)for(let j=i+1;j<count;j++){
    if(!neighbors[i].length&&!neighbors[j].length)continue;
    const a=slots[i],b=slots[j];
    if(change(i,j,a,b)+change(j,i,b,a)<-1e-7){
     slots[i]=b;slots[j]=a;changed=true;
    }
   }
   if(!changed)break;
  }
  let score=0;
  for(let i=0;i<count;i++)for(const peer of neighbors[i]){
   if(i<peer)score+=costs[slots[i]][slots[peer]];
  }
  return score;
 }

 function assign(ids,relations,frames,aspect){
  const first=frames[0]||[],count=first.length,identity=Array.from({length:count},(_,i)=>i);
  if(count<3||!relations.length)return identity;
  const index=new Map(ids.slice(0,count).map((id,i)=>[id,i]));
  const links=identity.map(()=>new Set());
  for(const {from,to} of relations){
   const a=index.get(from),b=index.get(to);
   if(a==null||b==null||a===b)continue;
   links[a].add(b);links[b].add(a);
  }
  if(!links.some(peers=>peers.size))return identity;
  const neighbors=links.map(peers=>Array.from(peers).sort((a,b)=>a-b));
  const visible=first.filter(Boolean);
  if(!visible.length)return identity;
  const xs=visible.map(p=>p.x),ys=visible.map(p=>p.y);
  const width=(Math.max(...xs)-Math.min(...xs))*aspect,height=Math.max(...ys)-Math.min(...ys);
  const costs=trajectoryCosts(frames,aspect,Math.max(.01,width,height));
  const axis=width>=height?'x':'y';
  const along=identity.slice().sort((a,b)=>(first[a]?.[axis]??0)-(first[b]?.[axis]??0)||a-b);
  const order=graphOrder(neighbors);
  let best=identity.slice(),bestCost=improve(best,neighbors,costs);
  // Start once from each end as well. Contiguous seeds give separate connected
  // components a chance to occupy legible regions of the fish.
  for(const direction of [along,along.slice().reverse()]){
   const slots=identity.slice();
   order.forEach((node,i)=>{slots[node]=direction[i];});
   const score=improve(slots,neighbors,costs);
   if(score<bestCost-1e-7){best=slots;bestCost=score;}
  }
  return best;
 }

 root.LakeFishMaterialLayout={assign};
 if(typeof module!=='undefined'&&module.exports)module.exports=root.LakeFishMaterialLayout;
})(globalThis);
