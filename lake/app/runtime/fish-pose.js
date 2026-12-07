/* Rotate the authored fish into the lake before applying the shared camera.
 * Invert the local pinhole tangent so its projected heading follows the route.
 * Column-major matrices are shared by WebGL, CPU footprints and pigment jets.
 */
(function(root){
 'use strict';
 const identity=new Float32Array([1,0,0,0,1,0,0,0,1]);
 function transform(matrix,p){const [x,y,z]=p;return [matrix[0]*x+matrix[3]*y+matrix[6]*z,matrix[1]*x+matrix[4]*y+matrix[7]*z,matrix[2]*x+matrix[5]*y+matrix[8]*z];}
 function orientation(f,view,{aspect,arc,focalRatio,weight=1,height=0,roll=0}){
  const cv=Math.cos(view),sv=Math.sin(view);
  const rayX=weight*(f.x-.5)*arc*aspect/focalRatio;
  const rayY=weight*((f.y-.5)*arc-height*cv)/focalRatio;
  // Inverse of the projected horizontal-plane basis. The normal overhead
  // view stays far from the horizon singularity; inspection views use legacy.
  const cr=Math.cos(roll),sr=Math.sin(roll),zx=sr*sv+rayX*cv,zy=-cr*sv+rayY*cv;
  const forwardY=cr*zy-sr*zx;
  if(forwardY<.1)throw Error('Fish camera must stay above the lake plane');
  const dx=Math.cos(f.heading),dy=Math.sin(f.heading);
  const a=(dx*zy-dy*zx)/forwardY,b=(cr*dy-sr*dx)/forwardY;
  const heading=Math.atan2(b,a),ch=Math.cos(heading),sh=Math.sin(heading);
  const matrix=new Float32Array([cr*ch+sr*sv*sh,sr*ch-cr*sv*sh,cv*sh, -sr*cv,cr*cv,sv, -cr*sh+sr*sv*ch,-sr*sh-cr*sv*ch,cv*ch]);
  const eye=[-rayX,-rayY,1],length=Math.hypot(...eye);
  const dorsalFacing=forwardY/length;
  return {matrix,heading,view,roll,rayX,rayY,dorsalFacing};
 }
 const api={identity,transform,orientation};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.FishPose=api;
})(globalThis);
