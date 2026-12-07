/* Shared responsive composition values. Inputs are backing-canvas dimensions;
 * compactness is measured in CSS pixels, independent of display density.
 */
(function(root){'use strict';const clamp=v=>Math.max(0,Math.min(1,v)),smooth=v=>{v=clamp(v);return v*v*(3-2*v);};
function lakeSceneryFit(w,h){const aspect=w/h,dpr=Math.min(1.5,root.devicePixelRatio||1),short=Math.min(w,h)/dpr,narrow=smooth((1.7-aspect)/.95),compact=1-smooth((short-360)/360),pressure=Math.max(narrow,compact*.32),wide=1-pressure;
return {aspect,narrow,compact,pressure,leftFraction:(.47-.04*narrow)*(1-.08*compact)*(1-.17*wide),rightFraction:(.36-.04*narrow)*(1-.08*compact)*(1-.17*wide),treeAlpha:(1-.24*pressure)*(1-.08*wide),treeOutset:.012+.045*pressure+.015*wide,leftDrop:.045*pressure,rightDrop:.025*pressure,cloudScale:1-.18*wide,cloudAlpha:(1-.32*pressure)*(1-.10*wide),middleAlpha:1-.25*pressure};}
root.lakeSceneryFit=lakeSceneryFit;
})(globalThis);
