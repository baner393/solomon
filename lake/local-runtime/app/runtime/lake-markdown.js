/* The renderer and all of its optional readers are served by the local lake. */
(function (root) {
  'use strict';

  const assets = new URL('../../assets/reader/', document.currentScript.src);
  const requests = new Map();
  let parser, parserPreparation, diagramEngine, serial = 0;

  function script(file) {
    if (!requests.has(file)) {
      requests.set(file, new Promise((resolve, reject) => {
        const node = document.createElement('script');
        node.src = new URL(file, assets).href;
        node.onload = resolve;
        node.onerror = () => { requests.delete(file); node.remove(); reject(new Error(file)); };
        document.head.append(node);
      }));
    }
    return requests.get(file);
  }

  function stylesheet(file) {
    const url = new URL(file, assets).href;
    if ([...document.styleSheets].some(s => s.href === url) ||
        document.querySelector('link[href="' + url + '"]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url;
    document.head.append(link);
  }

  function stripFrontMatter(text) {
    const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text);
    return match && /^(?:[\w\p{L}-]+|["'][^\n"']+["']):(?:[ \t]|$)/mu.test(match[1])
      ? text.slice(match[0].length) : text;
  }

  // Obsidian-style page links and image embeds use the same resolvers as Markdown URLs.
  function wiki(state, silent) {
    const text = state.src, start = state.pos, embed = text.startsWith('![[', start);
    if (!embed && !text.startsWith('[[', start)) return false;
    const offset = start + (embed ? 3 : 2), end = text.indexOf(']]', offset);
    if (end < 0 || end + 2 > state.posMax) return false;
    const body = text.slice(offset, end);
    if (!body || /[\n[\]]/.test(body)) return false;
    if (!silent) {
      const [target, alias] = body.split('|');
      if (embed) {
        const image = state.push('image', 'img', 0);
        image.attrSet('src', target.trim());
        image.attrSet('alt', '');
        image.children = [];
        const caption = new state.Token('text', '', 0);
        caption.content = alias && !/^\d+(?:x\d+)?$/.test(alias) ? alias : target;
        image.children.push(caption);
        if (/^\d+$/.test(alias || '')) image.attrSet('width', alias);
      } else {
        state.push('link_open', 'a', 1).attrSet('href', target.trim());
        state.push('text', '', 0).content = alias || target;
        state.push('link_close', 'a', -1);
      }
    }
    state.pos = end + 2;
    return true;
  }

  function markdownParser() {
    if (!parserPreparation) parserPreparation = setupParser().catch(error => {
      parserPreparation = null;
      throw error;
    });
    return parserPreparation;
  }

  async function setupParser() {
    await Promise.all(['markdown-it.min.js', 'markdown-it-footnote.min.js',
      'markdown-it-task-lists.min.js', 'texmath.js', 'purify.min.js'].map(script));
    if (parser) return parser;
    const md = root.markdownit({html: true, linkify: true});
    md.use(root.markdownitFootnote).use(root.markdownitTaskLists);
    md.use(root.texmath, {
      delimiters: ['dollars', 'brackets'],
      engine: { renderToString(source, options) {
        const style = options.displayMode ? 'md-math-block' : 'md-math-inline';
        return '<span class="' + style + '">' + md.utils.escapeHtml(source) + '</span>';
      }}
    });
    md.inline.ruler.before('link', 'vault_wiki', wiki);
    // Keep table alignment without allowing arbitrary author-supplied style attributes.
    for (const kind of ['td_open', 'th_open']) {
      md.renderer.rules[kind] = (tokens, i, opts, env, renderer) => {
        const align = /^text-align:(left|right|center)$/.exec(tokens[i].attrGet('style') || '');
        if (align) tokens[i].attrSet('align', align[1]);
        return renderer.renderToken(tokens, i, opts);
      };
    }
    parser = md;
    return md;
  }

  const cleanPolicy = {
    ALLOWED_TAGS: ('a abbr b bdi bdo blockquote br caption cite code col colgroup dd del details dfn div dl dt em ' +
      'figcaption figure h1 h2 h3 h4 h5 h6 hr i img input ins kbd li mark ol p picture pre q rp rt ruby s samp ' +
      'section small span strong sub summary sup table tbody td th thead tfoot time tr u ul var wbr').split(' '),
    ALLOWED_ATTR: ('align alt checked class colspan datetime dir disabled height href id lang open ' +
      'reversed role rowspan scope src start title type value width').split(' '),
    ALLOW_DATA_ATTR: false,
    RETURN_DOM_FRAGMENT: true
  };

  function safeUrl(value, image) {
    if (!value) return null;
    if (image && /^data:image\/(?:png|gif|jpeg|webp|avif);base64,[\da-z+/=\s]+$/i.test(value)) return value;
    try {
      const parsed = new URL(value, location.href);
      if (['http:', 'https:'].includes(parsed.protocol) || (!image && parsed.protocol === 'mailto:')) return parsed.href;
    } catch { /* Keep unresolved content readable. */ }
    return null;
  }

  function slug(value) {
    return value.trim().toLowerCase().replace(/[^\p{Letter}\p{Number}\p{Mark}\s_-]/gu, '').replace(/\s+/g, '-');
  }

  function setImage(img,url){
    img.loading='lazy';
    img.decoding='async';
    img.referrerPolicy='no-referrer';
    img.src=url;
  }

  function wire(body, options, prefix) {
    const pending=[];
    const anchors = new Map();
    const used = new Set();
    for (const elem of body.querySelectorAll('[id], h1,h2,h3,h4,h5,h6')) {
      const old = elem.id;
      const base = old || slug(elem.textContent) || 'section';
      let key = base, n = 1;
      while (used.has(key)) key = base + '-' + n++;
      used.add(key);
      elem.id = prefix + key;
      anchors.set(key, elem);
    }
    for (const a of body.querySelectorAll('a[href]')) {
      const raw = a.getAttribute('href').trim();
      if (raw.startsWith('#')) {
        let name = raw.slice(1);
        try { name = decodeURIComponent(name); } catch {}
        const target = anchors.get(name) || anchors.get(slug(name));
        if (!target) { a.removeAttribute('href'); continue; }
        a.setAttribute('href', '#' + target.id);
        a.onclick = event => { event.preventDefault(); target.scrollIntoView({block: 'nearest'}); };
        continue;
      }
      const resolved = options.linkUrl?.(raw) || (/^(https?:\/\/|mailto:)/i.test(raw) ? raw : null);
      const url = safeUrl(resolved, false);
      if (!url) { a.removeAttribute('href'); continue; }
      a.href = url;
      if (!/^(https?:\/\/|mailto:)/i.test(raw) && options.openLink) {
        a.onclick = event => { if (options.openLink(raw, event)) event.preventDefault(); };
      } else {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
    }
    for (const img of body.querySelectorAll('img')) {
      const raw = img.getAttribute('src') || '';
      const resolved = options.imageUrl?.(raw) || (/^(https?:\/\/|data:)/i.test(raw) ? raw : null);
      const url = safeUrl(resolved, true);
      img.removeAttribute('src');
      if (url) setImage(img,url);
      else if(options.prepareImages&&raw&&!/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(raw)){
        const placeholder=document.createElement('span');
        placeholder.className='xp-image-pending';
        placeholder.textContent=img.alt||'图片加载中…';
        img.replaceWith(placeholder);pending.push({raw,img,placeholder});
      } else img.replaceWith(document.createTextNode(img.alt || raw));
    }
    for (const input of body.querySelectorAll('input')) {
      if (input.type === 'checkbox') input.disabled = true;
      else input.remove();
    }
    return pending;
  }

  function mermaidLibrary() {
    if (!diagramEngine) diagramEngine = import(new URL('mermaid.esm.min.mjs', assets).href).then(({default: api}) => {
      api.initialize({
        startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true,
        secure: [...new Set([...Object.keys(api.mermaidAPI.defaultConfig), 'secure', 'themeCSS', 'htmlLabels'])],
        theme: 'base', htmlLabels: false, flowchart: {htmlLabels: false}, fontFamily: 'system-ui, sans-serif',
        themeVariables: {
          darkMode: true, background: '#111e2a', primaryColor: '#233947', primaryBorderColor: '#79919e',
          primaryTextColor: '#d6e2ee', lineColor: '#97adb9', secondaryColor: '#1e3342',
          tertiaryColor: '#162b39', textColor: '#d6e2ee', edgeLabelBackground: '#192c39',
          noteBkgColor: '#263e4c', noteTextColor: '#d6e2ee', noteBorderColor: '#829aa7'
        }
      });
      return api;
    }).catch(error => { diagramEngine = null; throw error; });
    return diagramEngine;
  }

  async function diagram(pre, source) {
    const figure = document.createElement('figure');
    figure.className = 'md-diagram';
    pre.replaceWith(figure);
    figure.append(pre);
    const mounted = figure.isConnected;
    let staging;
    try {
      const api = await mermaidLibrary();
      if (mounted && !figure.isConnected) return;
      staging = document.createElement('div');
      staging.style.cssText = 'position:fixed;left:-100000px;top:0;pointer-events:none';
      document.body.append(staging);
      const id = 'lake-diagram-' + ++serial;
      const {svg} = await api.render(id, source, staging);
      if (mounted && !figure.isConnected) return;
      const element = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
      if (element.localName !== 'svg') return;
      figure.replaceChildren(document.importNode(element, true));
    } catch { /* Invalid or unavailable diagrams retain their fenced source. */ }
    finally { staging?.remove(); }
  }

  async function formula(node, block) {
    const source = node.textContent;
    try {
      stylesheet('katex.min.css');
      await script('katex.min.js');
      root.katex.render(source, node, {displayMode: block, throwOnError: true, trust: false, output: 'htmlAndMathml'});
    } catch { node.textContent = source; }
  }

  function enhance(surface) {
    for (const node of surface.querySelectorAll('.md-math-inline,.md-math-block')) {
      formula(node, node.classList.contains('md-math-block'));
    }
    for (const code of surface.querySelectorAll('pre > code')) {
      const kind = [...code.classList].find(c => c.startsWith('language-'))?.slice(9).toLowerCase();
      if (kind === 'mermaid') { diagram(code.parentElement, code.textContent); continue; }
      if (kind === 'math' || kind === 'latex') { formula(code.parentElement, true); continue; }
      if (!kind) continue;
      script('highlight.min.js').then(() => {
        if (root.hljs.getLanguage(kind)) code.innerHTML = root.hljs.highlight(code.textContent, {language: kind}).value;
      }).catch(() => {});
    }
  }

  function render(value, options = {}) {
    const surface = document.createElement('div');
    surface.className = 'lake-markdown';
    const text = stripFrontMatter(String(value ?? ''));
    const prefix = 'lake-md-' + ++serial + '-';
    surface.ready = markdownParser().then(md => {
      const fragment = root.DOMPurify.sanitize(md.render(text), cleanPolicy);
      const pending=wire(fragment, options, prefix);
      surface.replaceChildren(fragment);
      if(pending.length){
        requestAnimationFrame(()=>setTimeout(async()=>{
          if(!surface.isConnected)return;
          try{await options.prepareImages();}catch{/* Keep readable text if images cannot be resolved. */}
          for(const {raw,img,placeholder} of pending){
            if(!placeholder.isConnected)continue;
            const url=safeUrl(options.imageUrl?.(raw),true);
            if(url){
              setImage(img,url);
              placeholder.replaceWith(img);
            }else{
              placeholder.classList.remove('xp-image-pending');
              placeholder.textContent=img.alt||'图片暂不可用';
            }
          }
        },0));
      }
      if (options.prioritizeText) {
        requestAnimationFrame(() => setTimeout(() => {
          if (surface.isConnected) enhance(surface);
        }, 0));
      } else enhance(surface);
    }).catch(() => {
      const pre = document.createElement('pre');
      pre.textContent = text;
      surface.replaceChildren(pre);
    }).then(() => { surface.dataset.ready = 'true'; return surface; });
    return surface;
  }

  root.LakeMarkdown = { render, prepare: markdownParser };
})(globalThis);
