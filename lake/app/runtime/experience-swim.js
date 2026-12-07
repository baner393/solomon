/* Velocity steering adapted from Yuka 0.7.8 ArriveBehavior.calculate:
 * https://github.com/Mugen87/yuka/blob/e6250dc7f5899fa9a752d817cfa4b0d37e7fd983/src/steering/behaviors/ArriveBehavior.js
 * The MIT License — Copyright © 2022 Yuka authors
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 * Adaptation: array vectors, bounded acceleration, curved waypoints and a
 * shared swim-effort signal. No Yuka renderer or global flock alignment.
 */
(function(root){'use strict';
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),wrap=v=>Math.atan2(Math.sin(v),Math.cos(v));
 const length=v=>Math.hypot(...v),sub=(a,b)=>a.map((v,i)=>v-b[i]);
 function arrive(position,velocity,target,maxSpeed,deceleration){
  const displacement=sub(target,position),distance=length(displacement);
  const speed=Math.min(distance/deceleration,maxSpeed);
  const desired=distance>1e-6?displacement.map(v=>v*speed/distance):[0,0,0];
  return sub(desired,velocity);
 }
 function create(start,heading,options={}){
  const aspect=options.aspect||1.44,zScale=.42;
  const encode=p=>[p.x*aspect,p.y,p.front*zScale];
  let position=encode(start),velocity=options.velocity?[options.velocity.x*aspect,options.velocity.y,options.velocity.front*zScale]:[Math.cos(heading)*.055,Math.sin(heading)*.055,0],waypoints=[],index=0,age=0,nose=heading,previousSpeed=0,effort=.3,turn=0,lastGoal=null,goalVelocity=[0,0,0];
  const state={x:start.x,y:start.y,front:start.front,heading,speed:length(velocity),vx:velocity[0]/aspect,vy:velocity[1],vf:velocity[2]/zScale,effort,turn:0,braking:0,settled:false,age:0,waypoint:0};
  function route(goal,returning=false){
   const p=state,dx=Math.cos(nose)*.10/aspect,dy=Math.sin(nose)*.10;
   waypoints=[encode({x:clamp(p.x+dx,.08,.9),y:clamp(p.y+dy,.18,.78),front:returning?p.front*.83:.13}),
    encode({x:p.x+(goal.x-p.x)*.65,y:clamp(p.y+(goal.y-p.y)*.65-.045,.23,.76),front:returning?p.front*.40:.64}),encode(goal)];
   index=0;age=0;state.settled=false;return state;
  }
  function step(dt,goal,returning=false){
   if(!waypoints.length)route(goal,returning);
   const encodedGoal=encode(goal);
   if(lastGoal&&dt>0)for(let i=0;i<3;i++)goalVelocity[i]+=(clamp((encodedGoal[i]-lastGoal[i])/dt,-.4,.4)-goalVelocity[i])*(1-Math.exp(-5*dt));
   lastGoal=encodedGoal;waypoints[2]=encodedGoal.map((v,i)=>v+(returning?goalVelocity[i]*.40:0));
   let remaining=Math.min(.1,Math.max(0,dt));
   while(remaining>1e-8){const h=Math.min(1/120,remaining);remaining-=h;age+=h;
    let target=waypoints[index],distance=length(sub(target,position));
    if(index<2&&distance<.035&&age>.26){index++;target=waypoints[index];}
    const anticipation=age<.24,maxSpeed=anticipation?.12:returning?.76:.57;
    const force=arrive(position,velocity,target,maxSpeed,index===2?.27:.07).map(v=>v*7);
    const f=length(force),maxAcceleration=anticipation?.45:returning?2.5:1.65;
    if(f>maxAcceleration)for(let i=0;i<3;i++)force[i]*=maxAcceleration/f;
    for(let i=0;i<3;i++){velocity[i]+=force[i]*h;position[i]+=velocity[i]*h;}
    const speed=length(velocity),braking=clamp((previousSpeed-speed)/h,0,2),planar=Math.hypot(velocity[0],velocity[1]);
    let desiredNose=planar>.018?Math.atan2(velocity[1],velocity[0]):nose;
    if(index===2&&distance<.09)desiredNose=returning?(goal.heading??desiredNose):0;
    const delta=wrap(desiredNose-nose),angular=clamp(delta*5,-3.2,3.2);nose+=angular*h;turn+=(angular-turn)*(1-Math.exp(-8*h));
    const drive=clamp(speed/maxSpeed*.8+(f/maxAcceleration)*.35,0,1);
    effort+=(drive-effort)*(1-Math.exp(-9*h));previousSpeed=speed;
    Object.assign(state,{x:position[0]/aspect,y:position[1],front:clamp(position[2]/zScale,0,1),heading:nose,speed,effort,turn,braking,age,waypoint:index,vx:velocity[0]/aspect,vy:velocity[1],vf:velocity[2]/zScale,
     settled:index===2&&length(sub(waypoints[2],position))<.0035&&speed<.015&&Math.abs(wrap(nose-(returning?(goal.heading??0):0)))<.08});
   }
   return state;
  }
  return {state,route,step};
 }
 const api={create,arrive};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.LakeExperienceSwim=api;
})(globalThis);
