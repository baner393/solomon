/* Shared size response for ordinary strokes, coasting and sprint phrases.
 * Speed is in lake heights per second; response scales acceleration and drag together.
 */
(function(root){
 'use strict';
 const profiles=[
  {speed:.78,response:.56,strokeTime:1.18,coastTime:1.50,turnRate:.72,turnResponse:1.5,sprintLean:1.18,sprintRecover:1.12,sprintGlide:1.15,sprintPeak:.225},
  {speed:1,response:1,strokeTime:1,coastTime:1,turnRate:.85,turnResponse:2.5,sprintLean:1,sprintRecover:1,sprintGlide:.72,sprintPeak:.285},
  {speed:1.30,response:1.85,strokeTime:.78,coastTime:.62,turnRate:1.10,turnResponse:4.2,sprintLean:.80,sprintRecover:.90,sprintGlide:.36,sprintPeak:.365}
 ].map(Object.freeze);
 const fishMotionProfile=tier=>profiles[Math.max(0,Math.min(2,Math.trunc(tier)||0))];
 if(typeof module!=='undefined'&&module.exports)module.exports={fishMotionProfile};else root.fishMotionProfile=fishMotionProfile;
})(globalThis);
