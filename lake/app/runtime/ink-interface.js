/* UI only. Reuse the retained Shan Shui lake brush atlas for ink edges.
 * No fish motion, mesh, material-node identities or projection changes here.
 */
(function(root){'use strict';
 // This development stage has no audio. Keep future DOM media silent too.
 root.LAKE_AUDIO_ENABLED=false;
 function silence(media){media.muted=true;media.defaultMuted=true;media.volume=0;media.removeAttribute('autoplay');if(media.tagName==='AUDIO')media.pause();}
 for(const media of document.querySelectorAll('audio,video'))silence(media);
 document.addEventListener('play',e=>{if(e.target instanceof HTMLMediaElement)silence(e.target);},true);
 new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes){if(n.nodeType!==1)continue;if(n.matches('audio,video'))silence(n);for(const media of n.querySelectorAll('audio,video'))silence(media);}}).observe(document.documentElement,{childList:true,subtree:true});
 if(new URLSearchParams(location.search).get('prototype')!=='experience')return;

 const atlas=new Image();
 atlas.onload=()=>{
  // Cached, resolution-independent CSS mask: a readable centre, dry-brush edge.
  // No per-frame noise and no roughening of body text.
  const canvas=document.createElement('canvas');canvas.width=640;canvas.height=1200;
  const c=canvas.getContext('2d'),gradient=c.createLinearGradient(0,0,640,0);
  gradient.addColorStop(0,'white');gradient.addColorStop(.75,'white');gradient.addColorStop(1,'transparent');c.fillStyle=gradient;c.fillRect(0,0,640,1200);
  for(let i=0;i<58;i++){
   const col=i%8,row=Math.floor(i/8),x=510+28*Math.sin(i*2.37),y=i*21-14;
   c.save();c.translate(x,y);c.rotate(-.10+.16*Math.sin(i*1.17));c.globalAlpha=.40+.24*Math.sin(i*.73)**2;
   c.drawImage(atlas,col*128,row*64,128,64,-64,-20,125+25*Math.sin(i*.51),50);c.restore();
  }
  // The wash has no straight sheet boundary: fade its other three edges too.
  c.globalCompositeOperation='destination-in';
  const vertical=c.createLinearGradient(0,0,0,1200);vertical.addColorStop(0,'transparent');vertical.addColorStop(.045,'white');vertical.addColorStop(.945,'white');vertical.addColorStop(1,'transparent');c.fillStyle=vertical;c.fillRect(0,0,640,1200);
  const left=c.createLinearGradient(0,0,640,0);left.addColorStop(0,'transparent');left.addColorStop(.12,'white');left.addColorStop(1,'white');c.fillStyle=left;c.fillRect(0,0,640,1200);
  document.documentElement.style.setProperty('--xp-ink-edge',`url("${canvas.toDataURL()}")`);
  // Reading recedes into the right bank rather than ending in a hard rectangle.
  const reversed=document.createElement('canvas');reversed.width=640;reversed.height=1200;const r=reversed.getContext('2d');r.translate(640,0);r.scale(-1,1);r.drawImage(canvas,0,0);
  document.documentElement.style.setProperty('--xp-ink-edge-reverse',`url("${reversed.toDataURL()}")`);
  document.documentElement.dataset.inkBrush='lake-atlas';
  // Crop one full dry stroke from the shared Shan Shui water atlas. Both the
  // submerged label mask and the flat fallback use this exact impression.
  const schoolBrush=document.createElement('canvas');schoolBrush.width=108;schoolBrush.height=16;
  const stamp=schoolBrush.getContext('2d');
  stamp.drawImage(atlas,261,93,108,16,0,0,108,16);
  // A second impression deposits pigment inside the same dry-brush contour.
  stamp.globalAlpha=.8;stamp.drawImage(atlas,261,93,108,16,0,0,108,16);
  document.documentElement.style.setProperty('--xp-school-brush',`url("${schoolBrush.toDataURL()}")`);
  root.LakeUiInk={brushAtlas:atlas,schoolBrush};
  window.dispatchEvent(new Event('lake-school-brush-ready'));
 };
 atlas.src='../assets/water/brush-atlas.png';
})(globalThis);
