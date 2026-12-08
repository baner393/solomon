/* Water-ink loading ring. The drawing uses a 400 × 180 reference frame. */
(() => {
  "use strict";

  const TAU = Math.PI * 2;
  const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

  function generator(seed) {
    let state = seed >>> 0;
    return () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function dot(ctx, x, y, r, color, alpha = 1) {
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }

  function line(ctx, points, color, width, alpha = 1) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.stroke();
  }

  function glow(ctx, x, y, radius, color, opacity) {
    const ink = ctx.createRadialGradient(x, y, 0, x, y, radius);
    ink.addColorStop(0, color);
    ink.addColorStop(1, "rgba(0,0,0,0)");
    ctx.globalAlpha = opacity;
    ctx.fillStyle = ink;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  // Fixed bristle pattern from the selected water-ring study.
  const random = generator(1985634247);
  // A deposited brush stroke with unequal wet edges and broken parallel fibres.
  const brushNoise = Array.from({length:165}, () => ({
    a:random()*TAU, r:(random()-.5)*6, extent:.015+random()*.11, weight:random()
  }));
  function ringXY(a, offset=0) {
    const r=53.5 + .65*Math.sin(3*a-.4)+.75*Math.sin(2*a+.2)+.51*Math.cos(7*a)+offset;
    return [200+Math.sin(a)*r,90-Math.cos(a)*r];
  }
  function ringPath(a,b,offset=0) {
    const n=Math.max(2,Math.ceil((b-a)*27));
    return Array.from({length:n},(_,i)=>ringXY(a+(b-a)*i/(n-1),offset));
  }
  function pressure(a) {
    return 2.6+1.5*Math.sin(a*.5)**2 + .8*Math.sin(2.5*a+.4);
  }
  function ripple(ctx,p,t) {
    const end=TAU*p;
    line(ctx,ringPath(0,TAU),"#9bc6cb",1,.34);
    line(ctx,ringPath(.17,TAU-.27,4),"#91acb6",.52,.26);
    line(ctx,ringPath(.52,TAU-.33,-6),"#72a7b3",.65,.23);
    // Expanding rings show that the water is alive without moving the measured tip.
    for(let i=0;i<2;i++) {
      const k=(t*.22+i*.5)%1, offset=-9+10*k;
      line(ctx,ringPath(.8,TAU-.65,offset),"#78aebc",.62,Math.sin(k*Math.PI)*.17);
    }
    if(p>0) {
      const n=Math.max(2,Math.ceil(end*38)), outline=[];
      for(let side=0;side<2;side++) for(let i=0;i<n;i++) {
        const a=end*(side===0?i:n-1-i)/(n-1);
        outline.push(ringXY(a,(side===0?1:-1)*pressure(a)*.5));
      }
      ctx.beginPath();outline.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
      ctx.closePath();ctx.fillStyle="#b8dcdd";ctx.globalAlpha=.87;ctx.fill();
      line(ctx,ringPath(0,end,-.65),"#f0f2df",.85,.88);
      for(const bristle of brushNoise) {
        if(bristle.a>=end)continue;
        line(ctx,ringPath(bristle.a,Math.min(end,bristle.a+bristle.extent),bristle.r),
          bristle.weight>.35?"#def0ed":"#152d39",.4+.45*bristle.weight,.54);
      }
      const [x,y]=ringXY(end);
      glow(ctx,x,y,9,"#bce4df",.25);
      dot(ctx,x,y,1.9,"#eef6e7");
    }
    const [x,y]=ringXY(0);
    dot(ctx,x,y,1.35,"#c0b8a6",.8);
  }

  function draw(canvas, progress, time) {
    const ctx = canvas.getContext("2d");
    if (!ctx || !canvas.width || !canvas.height) return;
    const scale=Math.min(canvas.width/400,canvas.height/180);
    ctx.save();
    ctx.setTransform(1,0,0,1,0,0);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.setTransform(scale,0,0,scale,(canvas.width-scale*400)/2,(canvas.height-scale*180)/2);
    ctx.lineCap="round"; ctx.lineJoin="round";
    ripple(ctx,clamp(Number(progress)||0,0,1),Number(time)||0);
    ctx.restore();
  }
  window.drawLakeLoadingRipple = draw;
})();
