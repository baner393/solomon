/* Inlined before the first network script so a cold visit can paint immediately. */
(() => {
  const host = document.getElementById('lake-loader');
  const shadow = host.attachShadow({mode: 'open'});
  shadow.innerHTML = `<style>
    :host{position:fixed;inset:0;z-index:2147483600;display:grid;place-content:center;
      background:radial-gradient(ellipse at 50% 46%,#112130 0%,#0b1623 43%,#06101b 100%);
      color:#c8d7e4;transition:opacity .22s ease-out;text-align:center}
    :host([data-read-first]){z-index:19}
    :host([data-leaving]){opacity:0;pointer-events:none}
    canvas{display:block;width:min(75vw,550px);height:clamp(155px,28vh,290px)}
    output{font:16px/1.4 Georgia,serif;font-variant-numeric:tabular-nums;letter-spacing:.11em}
    button{justify-self:center;margin-top:14px;color:inherit;border:0;border-bottom:1px solid #687b89;
      padding:5px 2px;background:none;font:inherit;cursor:pointer}
    @media(prefers-reduced-motion:reduce){:host{transition:none}}
  </style><canvas aria-hidden="true"></canvas><output aria-hidden="true">0%</output>
  <button type="button" hidden>重新入湖</button>`;
  const canvas = shadow.querySelector('canvas');
  const number = shadow.querySelector('output');
  const retry = shadow.querySelector('button');
  retry.onclick = () => location.reload();
  function resize() {
    const box = canvas.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(box.width * dpr);
    canvas.height = Math.round(box.height * dpr);
  }
  resize();
  window.addEventListener('resize', resize);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const start = performance.now();
  // These files and the two rendered frames are shared by the private and public lakes.
  const scripts = ['presentation.js','runtime/school-pigment.js','runtime/experience-swim.js',
    'runtime/matter-0.20.0.js','runtime/fish-knowledge-map.js','runtime/experience-prototype.js',
    'runtime/lake-scene.js','runtime/lake-water.js'];
  const scenery = ['tower/tower-ink.png','tower/tower-source.png','tower/manifest.json',
    'willows/left.png','willows/right.png','willows/manifest.json','clouds/underwash.png',
    'clouds/far-ink.png','clouds/far-brush.png','clouds/middle-old-ink.png','clouds/near-ink.png',
    'clouds/near-brush.png','clouds/camera.json'];
  const weights = new Map([
    ...scripts.map(path => [new URL(path, location.href).href, 32/scripts.length]),
    ...scenery.map(path => [new URL('../assets/'+path, location.href).href, 43/scenery.length])
  ]);
  let completed = 0;
  function settled(url) {
    if (!weights.has(url)) return;
    completed += weights.get(url);
    weights.delete(url);
  }
  const scriptLoaded = event => { if (event.target.tagName === 'SCRIPT') settled(event.target.src); };
  document.addEventListener('load', scriptLoaded, true);
  let observer;
  if (typeof PerformanceObserver === 'function' && PerformanceObserver.supportedEntryTypes?.includes('resource')) {
    observer = new PerformanceObserver(list => list.getEntries().forEach(entry => settled(entry.name)));
    observer.observe({type:'resource',buffered:true});
  }

  let scene, current = 0, last = start, painted = -1;
  let request, stopped = false, startupError = false, parsedFrames = 0, visualWait = null;
  const proceed = document.createElement('button');
  proceed.type = 'button';
  proceed.textContent = '先进入湖面';
  proceed.hidden = true;
  proceed.onclick = () => finish(performance.now());
  shadow.append(proceed);
  function onError(event) {
    if (event instanceof ErrorEvent || event.target.tagName === 'SCRIPT') startupError = true;
  }
  window.addEventListener('error', onError, true);
  function stop() {
    stopped = true;
    cancelAnimationFrame(request);
    observer?.disconnect();
    document.removeEventListener('load', scriptLoaded, true);
    window.removeEventListener('resize', resize);
    window.removeEventListener('error', onError, true);
  }
  function draw(value, time) {
    const rounded = Math.floor(value);
    if (rounded !== painted) {
      host.setAttribute('aria-valuenow', String(rounded));
      number.textContent = rounded + '%';
      painted = rounded;
    }
    window.drawLakeLoadingRipple(canvas, value / 100, reduced ? 0 : time / 1000);
  }
  function finish(now) {
    stop();
    draw(100, now - start);
    host.dataset.leaving = '';
    host.setAttribute('aria-hidden','true');
    window.dispatchEvent(new CustomEvent('lake-loader-ready'));
    if (reduced || now - start < 350) host.remove();
    else {
      host.addEventListener('transitionend', () => host.remove(), {once:true});
      setTimeout(() => host.remove(), 260);
    }
  }
  function frame(now) {
    if (stopped) return;
    if (document.documentElement.hasAttribute('data-lake-read-first') && !host.hasAttribute('data-read-first')) {
      host.setAttribute('data-read-first','');
    }
    const fishReady = document.documentElement.dataset.ready === 'yes';
    scene ||= document.querySelector('.still-lake-surface:not(.lake-tree-reflection)');
    const status = scene?.dataset.status;
    if (fishReady && (status === 'ready' || status === 'asset-error' || scene?.dataset.error || (!scene && document.readyState !== 'loading'))) {
      const gated = host.hasAttribute('data-read-first') && status === 'ready';
      const water = window.lakeWaterReview;
      const titles = new URLSearchParams(location.search).get('inkType') !== 'flat' && water?.submergedAvailable();
      if (!gated || ((!water || water.entryReady()) &&
          (!titles || document.documentElement.dataset.lakeTitlesReady === 'yes'))) {
        finish(now);
        return;
      }
      visualWait ??= now;
      if (now - visualWait > 12000) proceed.hidden = false;
    }
    const message = document.getElementById('status')?.textContent || '';
    if (document.readyState !== 'loading') parsedFrames++;
    if (!fishReady && parsedFrames > 1 && (message.includes('未启用 WebGL') || startupError)) {
      stop();
      host.removeAttribute('aria-valuenow');
      host.removeAttribute('role');
      number.removeAttribute('aria-hidden');
      number.textContent = message.includes('未启用 WebGL') ? message : '湖面未能载入';
      retry.hidden = false;
      return;
    }
    const target = visualWait === null ? completed + (fishReady ? 16 : 0) + (scene ? 5 : 0) : 98;
    const step = reduced ? 1 : 1 - Math.exp(-Math.max(0,now-last)/105);
    current += (target-current)*step;
    draw(current, now-start);
    last = now;
    request = requestAnimationFrame(frame);
  }
  draw(0, 0);
  request = requestAnimationFrame(frame);
})();
