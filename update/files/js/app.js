// Clean Pós Formatação — ponto de entrada do front-end.
// Fluxo: splash → ponte com Python → bootstrap → ativação (se pendente) → painel.
import { waitForBridge, call } from './api.js';
import { store } from './store.js';
import { sfx, unlock as unlockAudio } from './sfx.js';
import { icon } from './icons.js';
import { applyAppearance, toast } from './ui.js';
import { startLiveReload } from './live.js';
import { updateDesktopsSystem, syncActiveDock, refreshDesktops } from './desktop.js';
import { renderHome, updateHomeStats, destroyHome } from './pages/home.js';
import { renderExplore, destroyExplore } from './pages/explore.js';
import { renderIcons, destroyIcons } from './pages/icons.js';
import { renderImprove, destroyImprove } from './pages/improve.js';
import { renderPersonalize, destroyPersonalize } from './pages/personalize.js';
import { renderGlass, destroyGlass } from './pages/glass.js';
import { renderMonitors, destroyMonitors } from './pages/monitors.js';
import { renderDrivers, destroyDrivers } from './pages/drivers.js';
import { renderOptimize, destroyOptimize } from './pages/optimize.js';
import { renderSettings, destroySettings } from './pages/settings.js';
import { showActivation } from './activation.js';

const PAGES = {
  home: { render: renderHome, destroy: destroyHome, title: 'Início' },
  explore: { render: renderExplore, destroy: destroyExplore, title: 'Explorar' },
  icons: { render: renderIcons, destroy: destroyIcons, title: 'Ícones' },
  improve: { render: renderImprove, destroy: destroyImprove, title: 'Melhorar' },
  personalize: { render: renderPersonalize, destroy: destroyPersonalize, title: 'Personalizar' },
  glass: { render: renderGlass, destroy: destroyGlass, title: 'Windows Glass' },
  monitors: { render: renderMonitors, destroy: destroyMonitors, title: 'Monitores' },
  optimize: { render: renderOptimize, destroy: destroyOptimize, title: 'Otimização Pós Formatação' },
  drivers: { render: renderDrivers, destroy: destroyDrivers, title: 'Drivers' },
  settings: { render: renderSettings, destroy: destroySettings, title: 'Ajustes' },
};

const bootState = {
  startedAt: performance.now(),
  panelOpen: false,
  pollTimer: null,
  currentPage: null,
  dragDepth: 0,
  activationPending: false,
  pendingDragSync: false,
};

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ------------------------------------------------------------------- splash
function setSplash(percent, status) {
  const bar = $('splash-bar');
  const txt = $('splash-status');
  const value = Math.max(0, Math.min(100, Math.round(percent)));
  if (bar) bar.style.width = `${value}%`;
  if (txt && status) txt.textContent = status;
}

function splashFail(message) {
  const box = $('splash-error');
  const text = $('splash-error-text');
  setSplash(100, 'Não foi possível iniciar');
  if (text) text.textContent = message || 'Não foi possível iniciar o painel.';
  if (box) box.classList.remove('is-hidden');
  sfx.error();
}

async function hideSplash() {
  const splash = $('splash');
  if (!splash || splash.classList.contains('is-hidden')) return;
  splash.classList.add('leaving');
  await sleep(140);
  splash.classList.add('is-hidden');
}

// ------------------------------------------------------------------- fundo
// Fundo ambiente em duas camadas leves:
//  1) auroras em CSS (gradientes vetoriais: nítidas em qualquer resolução e
//     animadas na GPU, sem custo de canvas);
//  2) um único <canvas> transparente para a constelação de nós, linhas,
//     pulsos e brasas, agora no DPR real (até 2x) e seguindo o rAF a ~60 fps.
// O canvas usa sprites pré-renderizados, baixa a resolução sozinho se o PC
// sofrer, pausa oculto/arrastando e vira quadro estático em fx-off/reduced-motion.
function initAmbientBackground() {
  const canvas = $('bg-canvas');
  const ctx = canvas && canvas.getContext ? canvas.getContext('2d', { alpha: true }) : null;
  if (!canvas || !ctx) return;

  const TAU = Math.PI * 2;
  // Em PCs com 4 GB de RAM / poucos núcleos, o fundo ambiente usa menos nós,
  // metade da taxa de quadros e um orçamento de pixels menor — sem perder nitidez.
  const weakPc = (Number(navigator.hardwareConcurrency) || 8) <= 4
    || (Number(navigator.deviceMemory) || 8) <= 4;
  const MAX_DPR = weakPc ? 1.5 : 2;
  // Orçamento de pixels: cobre 4K nativo (8.3 MP) e evita telas gigantes pesarem.
  const PIXEL_BUDGET = weakPc ? 3.0e6 : 8.3e6;
  const MIN_FRAME_GAP = weakPc ? 30 : 13;
  const body = document.body;
  let seed = 20261228;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  let W = 1;
  let H = 1;
  let dpr = 1;
  let quality = 1;
  let time = 0;
  let drawn = 0;
  let raf = 0;
  let lastDraw = 0;
  let running = false;
  let pulseTimer = 0.5;
  let nodes = [];
  let embers = [];
  let pulses = [];
  let sprites = null;
  let palette = null;
  let css = null;
  let link = 140;
  let link2 = link * link;
  let lastAccent = null;
  let pauseUntil = 0;
  let lastWheel = 0;
  let perfAcc = 0;
  let perfFrames = 0;

  function parseColor(raw, fallback) {
    const s = String(raw || '').trim();
    let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
    if (m) {
      let h = m[1];
      if (h.length === 3) h = h.split('').map((c) => c + c).join('');
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(s);
    if (m) return [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3])];
    return fallback;
  }

  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

  function makeGlow(color, size) {
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const g = c.getContext('2d');
    const r = size / 2;
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, rgba(color, 1));
    grad.addColorStop(0.14, rgba(color, 0.86));
    grad.addColorStop(0.36, rgba(color, 0.34));
    grad.addColorStop(0.68, rgba(color, 0.08));
    grad.addColorStop(1, rgba(color, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  function readPalette() {
    const cs = getComputedStyle(body);
    const a = parseColor(cs.getPropertyValue('--accent'), [212, 212, 216]);
    const b = parseColor(cs.getPropertyValue('--accent-2'), [244, 244, 245]);
    const c = parseColor(cs.getPropertyValue('--accent-3'), [255, 255, 255]);
    palette = { a, b, c };
    css = {
      a: `rgb(${a[0]},${a[1]},${a[2]})`,
      b: `rgb(${b[0]},${b[1]},${b[2]})`,
      c: `rgb(${c[0]},${c[1]},${c[2]})`,
    };
    sprites = {
      glowA: makeGlow(a, 128),
      glowB: makeGlow(b, 128),
      glowC: makeGlow(c, 128),
    };
  }

  function buildField() {
    seed = 20261228;
    const baseCount = Math.round((W * H) / 22000);
    const count = Math.max(20, Math.min(weakPc ? 34 : 54, Math.round(baseCount * (weakPc ? 0.68 : 1))));
    nodes = [];
    for (let i = 0; i < count; i += 1) {
      const ang = rnd() * TAU;
      const speed = 7 + rnd() * 15;
      const big = rnd() < 0.16;
      nodes.push({
        x: rnd() * W, y: rnd() * H,
        vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
        r: big ? 2.1 + rnd() * 1.2 : 0.8 + rnd() * 1.1,
        big,
        tw: rnd() * TAU,
        tws: 0.5 + rnd() * 1.3,
        wob: rnd() * TAU,
        wobS: 0.18 + rnd() * 0.3,
        hue: rnd() < 0.32 ? 1 : 0,
      });
    }
    embers = [];
    const emberCount = Math.max(8, Math.min(weakPc ? 11 : 18, Math.round((W / 78) * (weakPc ? 0.65 : 1))));
    for (let i = 0; i < emberCount; i += 1) {
      embers.push({
        x: rnd() * W, y: rnd() * H,
        vy: -(5 + rnd() * 12),
        sway: 8 + rnd() * 26,
        ph: rnd() * TAU,
        sp: 0.16 + rnd() * 0.34,
        size: 10 + rnd() * 26,
        o: 0.18 + rnd() * 0.36,
        hue: rnd() < 0.5 ? 0 : 1,
      });
    }
    pulses = [];
    pulseTimer = 0.4;
  }

  function resize() {
    W = Math.max(1, window.innerWidth);
    H = Math.max(1, window.innerHeight);
    // Respeita o DPI real do monitor (antes ficava sempre em 1x e borrava em
    // telas com escala/4K). O orçamento de pixels limita apenas telas enormes.
    let target = Math.min(MAX_DPR, Math.max(0.5, window.devicePixelRatio || 1));
    const px = W * H * target * target;
    if (px > PIXEL_BUDGET) target = Math.max(0.85, Math.sqrt(PIXEL_BUDGET / (W * H)));
    dpr = target * quality;
    canvas.width = Math.max(1, Math.round(W * dpr));
    canvas.height = Math.max(1, Math.round(H * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
    link = Math.max(112, Math.min(168, Math.hypot(W, H) * 0.1));
    link2 = link * link;
    buildField();
  }

  function step(dt) {
    time += dt;
    const pad = 46;
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      const ax = Math.sin(time * n.wobS + n.wob) * 3.4;
      const ay = Math.cos(time * n.wobS * 0.83 + n.wob * 1.7) * 3.4;
      n.x += (n.vx + ax) * dt;
      n.y += (n.vy + ay) * dt;
      if (n.x < -pad) n.x = W + pad; else if (n.x > W + pad) n.x = -pad;
      if (n.y < -pad) n.y = H + pad; else if (n.y > H + pad) n.y = -pad;
      n.tw += n.tws * dt;
    }
    for (let i = 0; i < embers.length; i += 1) {
      const e = embers[i];
      e.y += e.vy * dt;
      e.ph += e.sp * dt;
      if (e.y < -40) { e.y = H + 30; e.x = (e.x + 0.37 * W) % W; }
    }
    pulseTimer -= dt;
    if (pulseTimer <= 0 && pulses.length < 5 && nodes.length > 2) {
      pulseTimer = 0.55 + rnd() * 1.35;
      const a = Math.floor(rnd() * nodes.length);
      let best = -1;
      let bestD = 190;
      for (let k = 0; k < nodes.length; k += 1) {
        if (k === a) continue;
        const dx = nodes[k].x - nodes[a].x;
        const dy = nodes[k].y - nodes[a].y;
        const d = Math.hypot(dx, dy);
        if (d > 26 && d < bestD) { bestD = d; best = k; }
      }
      if (best >= 0) pulses.push({ a, b: best, p: 0, dur: 1.5 + rnd() * 1.5, hue: rnd() < 0.5 ? 0 : 1 });
    }
    for (let i = pulses.length - 1; i >= 0; i -= 1) {
      pulses[i].p += dt / pulses[i].dur;
      if (pulses[i].p >= 1) pulses.splice(i, 1);
    }
  }

  function draw() {
    const g = ctx;
    g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';

    // 1) Constelação: linhas entre nós próximos (sem seguir o ponteiro)
    g.lineWidth = 1;
    for (let i = 0; i < nodes.length; i += 1) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j += 1) {
        const b = nodes[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > link2) continue;
        const k = 1 - Math.sqrt(d2) / link;
        const alpha = k * k * 0.5;
        if (alpha < 0.02) continue;
        g.globalAlpha = alpha;
        g.strokeStyle = a.hue || b.hue ? css.c : css.b;
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.stroke();
      }
    }

    // 2) Nós: halo suave + núcleo sólido, com cintilação
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      const tw = 0.62 + 0.38 * Math.sin(n.tw);
      const sprite = n.hue ? sprites.glowC : sprites.glowB;
      const sz = n.big ? 38 : 20;
      g.globalAlpha = Math.min(1, (n.big ? 0.8 : 0.52) * tw);
      g.drawImage(sprite, n.x - sz / 2, n.y - sz / 2, sz, sz);
      g.globalAlpha = Math.min(1, 0.55 + 0.42 * tw);
      g.fillStyle = n.hue ? css.c : css.b;
      g.beginPath();
      g.arc(n.x, n.y, n.r * (n.big ? 1.05 : 0.9), 0, TAU);
      g.fill();
    }

    // 3) Brasas/poeira luminosa subindo bem devagar
    for (let i = 0; i < embers.length; i += 1) {
      const e = embers[i];
      const x = e.x + Math.sin(e.ph) * e.sway;
      const tw = 0.55 + 0.45 * Math.sin(e.ph * 2.1 + i);
      const sz = e.size * (0.85 + 0.3 * Math.sin(e.ph * 0.7));
      g.globalAlpha = e.o * tw;
      g.drawImage(e.hue ? sprites.glowA : sprites.glowB, x - sz / 2, e.y - sz / 2, sz, sz);
    }

    // 4) Pulsos de luz viajando pelas linhas
    for (let i = 0; i < pulses.length; i += 1) {
      const p = pulses[i];
      const a = nodes[p.a];
      const b = nodes[p.b];
      if (!a || !b) continue;
      const e = p.p * p.p * (3 - 2 * p.p);
      const x = a.x + (b.x - a.x) * e;
      const y = a.y + (b.y - a.y) * e;
      const fade = Math.sin(Math.PI * p.p);
      g.globalAlpha = 0.46 * fade;
      g.strokeStyle = css.c;
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(x, y);
      g.stroke();
      g.lineWidth = 1;
      const sz = 32 + 12 * fade;
      g.globalAlpha = 0.92 * fade;
      g.drawImage(p.hue ? sprites.glowC : sprites.glowB, x - sz / 2, y - sz / 2, sz, sz);
      g.globalAlpha = fade;
      g.fillStyle = css.c;
      g.beginPath();
      g.arc(x, y, 1.6, 0, TAU);
      g.fill();
    }

    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    drawn += 1;
    if (window.__cleanBg) window.__cleanBg.frames = drawn;
  }

  function shouldReduce() {
    return body.classList.contains('fx-off') || body.classList.contains('reduced-motion');
  }

  function panelReady() {
    const appEl = $('app');
    return !!(appEl && !appEl.classList.contains('is-hidden') && appEl.classList.contains('is-ready'));
  }

  function frame(now) {
    raf = 0;
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (document.hidden || body.classList.contains('is-dragging') || !panelReady()) { lastDraw = 0; return; }
    if (now < pauseUntil || now - lastWheel < 160) { lastDraw = 0; return; }
    const gap = lastDraw ? now - lastDraw : 0;
    // Teto de ~60–72 fps (ou ~30 fps em PC com 4 GB): em telas de 120/144 Hz
    // não redesenha à toa; em 60 Hz continua desenhando a cada quadro.
    if (gap && gap < MIN_FRAME_GAP) return;

    // Se o PC não segurar 60 fps, reduz a resolução interna do canvas em vez
    // de engasgar as animações (nunca volta a subir para não oscilar).
    if (gap && gap < 90 && perfFrames >= 0) {
      perfAcc += gap;
      perfFrames += 1;
      if (perfFrames >= 48) {
        const avg = perfAcc / perfFrames;
        perfAcc = 0;
        perfFrames = 0;
        if (avg > 21 && quality > 0.62) {
          quality = Math.max(0.62, quality * 0.86);
          resize();
          if (window.__cleanBg) {
            window.__cleanBg.quality = quality;
            window.__cleanBg.dpr = Number(dpr.toFixed(3));
          }
        }
      }
    }

    const dt = Math.min(0.05, gap ? gap / 1000 : 1 / 60);
    lastDraw = now;
    step(dt);
    draw();
  }

  function sync() {
    const reduce = shouldReduce();
    const want = !reduce && !document.hidden && panelReady();
    const accentNow = body.dataset.accent || '';
    if (accentNow !== lastAccent) {
      lastAccent = accentNow;
      readPalette();
    }
    if (window.__cleanBg) {
      window.__cleanBg.accent = accentNow;
      window.__cleanBg.nodes = nodes.length;
      window.__cleanBg.running = want;
      window.__cleanBg.static = reduce;
      window.__cleanBg.quality = quality;
      window.__cleanBg.dpr = Number(dpr.toFixed(3));
    }
    if (!want) {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (reduce) { time = 26; draw(); }
      running = false;
      return;
    }
    running = true;
    lastDraw = 0;
    perfAcc = 0;
    perfFrames = 0;
    if (!raf) raf = requestAnimationFrame(frame);
  }

  window.__cleanBg = { frames: 0, running: false, static: false, accent: '', nodes: 0, tracksPointer: false, quality: 1, dpr: 1 };
  window.__cleanBgSync = sync;
  window.__cleanBgPause = (ms) => { pauseUntil = performance.now() + (ms || 350); };
  const markScroll = () => { lastWheel = performance.now(); lastDraw = 0; };
  window.addEventListener('wheel', markScroll, { passive: true });
  window.addEventListener('touchmove', markScroll, { passive: true });
  const mainScroller = document.getElementById('main');
  if (mainScroller) mainScroller.addEventListener('scroll', markScroll, { passive: true });
  resize();
  readPalette();
  lastAccent = body.dataset.accent || '';

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resize();
      if (shouldReduce()) { time = 26; draw(); }
      sync();
    }, 120);
  });

  document.addEventListener('visibilitychange', sync);
  new MutationObserver(sync).observe(body, { attributes: true, attributeFilter: ['data-accent', 'class'] });
  sync();
}

// ------------------------------------------------------- navegação 3D (glider)
function moveNavGlider(instant = false) {
  const nav = $('nav');
  const glider = $('nav-glider');
  if (!nav || !glider) return;
  const active = nav.querySelector('.topnav-item.active');
  if (!active) {
    glider.classList.remove('is-ready');
    return;
  }
  const nr = nav.getBoundingClientRect();
  const ar = active.getBoundingClientRect();
  if (!nr.width || !ar.width) return;
  const x = ar.left - nr.left - nav.clientLeft;
  const snap = instant || !glider.classList.contains('is-ready');
  if (snap) glider.style.transition = 'none';
  glider.style.width = `${ar.width.toFixed(2)}px`;
  glider.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
  glider.classList.add('is-ready');
  if (snap) {
    void glider.offsetWidth;
    glider.style.transition = '';
  } else if (!document.body.classList.contains('fx-off') && !document.body.classList.contains('reduced-motion')) {
    // pulinho 3D da placa ao trocar de aba
    glider.classList.remove('is-hop');
    void glider.offsetWidth;
    glider.classList.add('is-hop');
    clearTimeout(moveNavGlider._hopTimer);
    moveNavGlider._hopTimer = setTimeout(() => glider.classList.remove('is-hop'), 560);
  }
}

// ---------------------------------------------------------------- tilt 3D
const TILT_SELECTOR = [
  '.quick-tile', '.lib-card', '.metric', '.tier-card', '.style-pick',
  '.dock-pick', '.cur-pick', '.tb-style', '.q-pick', '.accent-swatch', '.opt-tile',
  '.stat-tile', '.hl-card',
].join(',');

let resetTilt = () => {};

function initTilt() {
  let cur = null;
  let raf = 0;
  let pending = null;

  const fxDisabled = () => document.body.classList.contains('fx-off')
    || document.body.classList.contains('reduced-motion')
    || document.body.classList.contains('is-dragging');

  const clearEl = (el) => {
    if (!el) return;
    el.classList.remove('is-tilting');
    el.style.removeProperty('--rx');
    el.style.removeProperty('--ry');
    el.style.removeProperty('--mx');
    el.style.removeProperty('--my');
  };

  const release = () => {
    if (cur) clearEl(cur);
    cur = null;
    pending = null;
  };
  resetTilt = release;

  const apply = () => {
    raf = 0;
    const ev = pending;
    pending = null;
    if (!ev) return;
    if (fxDisabled()) {
      if (cur) release();
      return;
    }
    const target = ev.target && ev.target.closest ? ev.target.closest(TILT_SELECTOR) : null;
    if (target !== cur) {
      if (cur) clearEl(cur);
      cur = target;
    }
    if (!cur || !cur.isConnected) return;
    const r = cur.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const px = Math.max(0, Math.min(r.width, ev.clientX - r.left));
    const py = Math.max(0, Math.min(r.height, ev.clientY - r.top));
    const nx = px / r.width - 0.5;
    const ny = py / r.height - 0.5;
    let max = 6;
    if (cur.classList.contains('accent-swatch')) max = 15;
    else if (cur.classList.contains('metric')) max = 3.4;
    else if (cur.classList.contains('hl-card')) max = 7;
    else if (cur.classList.contains('quick-tile')) max = 6.5;
    cur.style.setProperty('--rx', `${(-ny * max).toFixed(2)}deg`);
    cur.style.setProperty('--ry', `${(nx * max * 1.15).toFixed(2)}deg`);
    cur.style.setProperty('--mx', `${px.toFixed(1)}px`);
    cur.style.setProperty('--my', `${py.toFixed(1)}px`);
    cur.classList.add('is-tilting');
  };

  document.addEventListener('pointermove', (ev) => {
    if (ev.pointerType && ev.pointerType !== 'mouse') return;
    if (fxDisabled()) {
      if (cur) release();
      return;
    }
    pending = ev;
    if (!raf) raf = requestAnimationFrame(apply);
  }, { passive: true });

  document.addEventListener('pointerout', (ev) => {
    if (!cur) return;
    if (!ev.relatedTarget || !cur.contains(ev.relatedTarget)) release();
  }, { passive: true });

  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
}

// ------------------------------------------------------------- janela / drag
function setMaxButton(btn, maximized) {
  if (!btn) return;
  btn.innerHTML = icon(maximized ? 'restore' : 'maximize', 13);
  btn.title = maximized ? 'Restaurar' : 'Maximizar';
  btn.setAttribute('aria-label', btn.title);
}

function syncWindowState() {
  return call('window.pos').then((res) => {
    if (!res || !res.ok) return;
    setMaxButton($('win-max'), !!res.maximized);
    const actMax = document.querySelector('[data-act-win="max"]');
    if (actMax) setMaxButton(actMax, !!res.maximized);
  }).catch(() => {});
}

function toggleWindowMax() {
  return call('window.toggle_max').then((res) => {
    if (!res || !res.ok) return;
    setMaxButton($('win-max'), !!res.maximized);
    const actMax = document.querySelector('[data-act-win="max"]');
    if (actMax) setMaxButton(actMax, !!res.maximized);
  }).catch(() => {});
}

// Arrasto de reserva (caso o loop nativo do Windows não assuma): mede o
// deslocamento do cursor e move a janela via ponte, um passo por quadro.
function startFallbackDrag(origin) {
  const st = {
    startX: origin.x, startY: origin.y, ox: 0, oy: 0,
    ready: false, blocked: false, pending: null, lastX: null, lastY: null, raf: 0, done: false,
  };
  document.body.classList.add('is-dragging');

  call('window.pos').then((res) => {
    if (st.done) return;
    if (!res || !res.ok) { finishDrag(); return; }
    if (res.maximized) { st.blocked = true; return; }
    st.ox = res.x || 0;
    st.oy = res.y || 0;
    st.ready = true;
    if (st.pending) { st.lastX = st.pending.x; st.lastY = st.pending.y; }
  }).catch(() => { if (!st.done) finishDrag(); });

  const apply = () => {
    st.raf = 0;
    if (st.done || !st.ready || st.blocked || st.lastX == null) return;
    call('window.move_to', {
      x: Math.round(st.ox + (st.lastX - st.startX)),
      y: Math.round(st.oy + (st.lastY - st.startY)),
    }).catch(() => {});
  };
  const onMove = (e) => {
    if (st.done) return;
    if (!st.ready) { st.pending = { x: e.screenX, y: e.screenY }; return; }
    st.lastX = e.screenX;
    st.lastY = e.screenY;
    if (!st.raf) st.raf = requestAnimationFrame(apply);
  };
  function finishDrag() {
    if (st.done) return;
    st.done = true;
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('mouseup', finishDrag, true);
    window.removeEventListener('blur', finishDrag, true);
    if (st.raf) cancelAnimationFrame(st.raf);
    st.raf = 0;
    document.body.classList.remove('is-dragging');
  }
  window.addEventListener('mousemove', onMove, true);
  window.addEventListener('mouseup', finishDrag, true);
  window.addEventListener('blur', finishDrag, true);
}

function bindStaticChrome() {
  initAmbientBackground();
  initTilt();

  const nav = $('nav');
  if (nav) {
    nav.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-page]');
      if (!btn) return;
      const page = btn.dataset.page;
      if (page === bootState.currentPage) return;
      sfx.tab();
      go(page);
    });
  }
  window.addEventListener('resize', () => {
    moveNavGlider(true);
    clearTimeout(bindStaticChrome._resizeTimer);
    bindStaticChrome._resizeTimer = setTimeout(() => { if (bootState.panelOpen) syncWindowState(); }, 150);
  });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => moveNavGlider(true)).catch(() => {});
  }

  // Controles da janela
  const minBtn = $('win-min');
  const maxBtn = $('win-max');
  const closeBtn = $('win-close');
  if (minBtn) minBtn.addEventListener('click', () => { sfx.click(); call('window.minimize').catch(() => {}); });
  if (maxBtn) maxBtn.addEventListener('click', () => { sfx.click(); toggleWindowMax(); });
  if (closeBtn) closeBtn.addEventListener('click', async () => {
    sfx.click();
    try { await store.flush(); } catch (err) { /* ok */ }
    setTimeout(() => { call('window.close').catch(() => {}); }, 60);
  });

  // Arrasto da janela pelas áreas de topo.
  // Primário: loop nativo do Windows (PostMessage WM_NCLBUTTONDOWN/HTCAPTION),
  // fluido mesmo em PC modesto. Reserva: move_to quadro a quadro.
  document.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0) return;
    const zone = ev.target && ev.target.closest ? ev.target.closest('.pywebview-drag-region') : null;
    if (!zone) return;
    if (ev.detail > 1) return; // o segundo clique vira duplo clique (maximizar/restaurar)
    ev.preventDefault();
    const origin = { x: ev.screenX, y: ev.screenY };
    let released = false;
    let usedFallback = false;
    const onEarlyUp = () => { released = true; };
    window.addEventListener('mouseup', onEarlyUp, { once: true, capture: true });
    bootState.pendingDragSync = true;
    const fallback = () => {
      if (released || usedFallback) return;
      usedFallback = true;
      startFallbackDrag(origin);
    };
    call('window.drag').then((res) => {
      window.removeEventListener('mouseup', onEarlyUp, true);
      if (res && res.ok && res.native) return;
      fallback();
    }).catch(() => {
      window.removeEventListener('mouseup', onEarlyUp, true);
      fallback();
    });
  }, true);

  // Sincroniza o ícone de maximizar depois de arrastar/soltar ou usar o loop nativo.
  window.addEventListener('mouseup', () => {
    if (!bootState.pendingDragSync) return;
    bootState.pendingDragSync = false;
    clearTimeout(bindStaticChrome._dragSyncTimer);
    bindStaticChrome._dragSyncTimer = setTimeout(() => {
      if (bootState.panelOpen || bootState.activationPending) syncWindowState();
    }, 180);
  }, true);

  // Duplo clique (delegado, vale para o painel, splash e tela de ativação)
  document.addEventListener('dblclick', (ev) => {
    const zone = ev.target && ev.target.closest ? ev.target.closest('.pywebview-drag-region') : null;
    if (!zone) return;
    ev.preventDefault();
    toggleWindowMax();
  });

  // Som
  const soundBtn = $('tb-sound');
  if (soundBtn) {
    soundBtn.addEventListener('click', () => {
      const next = !(store.state.sounds !== false);
      store.state.sounds = next;
      applyAppearance();
      sfx.toggle(next);
      store.touch();
    });
  }

  // Navegação disparada por módulos (dock, atalhos)
  window.addEventListener('clean:nav', (ev) => {
    const page = ev.detail;
    if (!page || !PAGES[page] || page === bootState.currentPage) return;
    go(page);
  });
  window.addEventListener('clean:open-data', async () => {
    try {
      const res = await call('app.open_data');
      if (!res.ok) throw new Error(res.error || 'Não foi possível abrir a pasta.');
      toast('Pasta de dados aberta no Explorador.', 'ok', 'folder');
    } catch (err) {
      sfx.error();
      toast(err.message || 'Não foi possível abrir a pasta.', 'err');
    }
  });
  window.addEventListener('clean:save-error', () => {
    toast('Não foi possível salvar suas alterações agora. Tentando novamente…', 'warn');
  });
  window.addEventListener('clean:library-changed', () => {
    if (store.library && Array.isArray(store.library.items)) store.setLibrary(store.library);
  });

  // Sons globais de hover e clique (delegação)
  let lastHover = null;
  document.addEventListener('pointerover', (ev) => {
    const target = ev.target.closest('button, .wp-card, .lib-card, .filter-item, .shortcut, label.row-toggle, .accent-swatch, .style-pick, .dock-pick, .dock-item, .tw-row, .tier-card');
    if (!target || target === lastHover) return;
    if (target.disabled) return;
    lastHover = target;
    if (!bootState.panelOpen) return;
    if (target.closest('.dock-item') && !target.closest('#pers-desktop')) return;
    sfx.tick();
  });
  document.addEventListener('pointerout', (ev) => {
    if (lastHover && !lastHover.contains(ev.relatedTarget)) lastHover = null;
  });
  document.addEventListener('click', (ev) => {
    if (!bootState.panelOpen) return;
    const btn = ev.target.closest('button, .wp-card, .lib-card, .shortcut, .tier-card');
    if (!btn || btn.disabled || btn.closest('.dock-item')) return;
    if (btn.closest('.dw-cal-nav')) return;
    sfx.click();
  });

  // Desbloqueia o áudio no primeiro gesto (política de autoplay do WebView2)
  const unlockAudioOnce = () => {
    unlockAudio();
    window.removeEventListener('pointerdown', unlockAudioOnce);
    window.removeEventListener('keydown', unlockAudioOnce);
  };
  window.addEventListener('pointerdown', unlockAudioOnce);
  window.addEventListener('keydown', unlockAudioOnce);

  // Arrastar e soltar arquivos na janela: mostra aviso visual e importa para a biblioteca
  const overlay = $('drop-overlay');
  const dropIco = $('drop-ico');
  if (dropIco) dropIco.innerHTML = icon('download', 26);
  const hasFiles = (ev) => {
    const types = ev.dataTransfer && ev.dataTransfer.types;
    return !!types && Array.from(types).includes('Files');
  };
  const showDrop = (on) => { if (overlay) overlay.classList.toggle('is-hidden', !on); };
  window.addEventListener('dragenter', (ev) => {
    if (!hasFiles(ev) || !bootState.panelOpen) return;
    ev.preventDefault();
    bootState.dragDepth += 1;
    showDrop(true);
  });
  window.addEventListener('dragover', (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', (ev) => {
    if (!bootState.dragDepth) return;
    bootState.dragDepth = Math.max(0, bootState.dragDepth - 1);
    if (!bootState.dragDepth) showDrop(false);
  });
  window.addEventListener('drop', (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    bootState.dragDepth = 0;
    showDrop(false);
  }, true);
  window.addEventListener('blur', () => {
    bootState.dragDepth = 0;
    showDrop(false);
  });
}

function fillChrome() {
  const app = store.app || {};
  document.title = `${app.name || 'Clean Pós Formatação'} · ${PAGES[bootState.currentPage] ? PAGES[bootState.currentPage].title : ''}`.trim();
}

function go(page) {
  if (!PAGES[page] || bootState.panelOpen === false) return;
  const prev = bootState.currentPage;
  if (prev && prev !== page && PAGES[prev] && typeof PAGES[prev].destroy === 'function') {
    try { PAGES[prev].destroy(); } catch (err) { console.error(err); }
  }
  bootState.currentPage = page;
  store.page = page;
  resetTilt();

  document.querySelectorAll('#nav .topnav-item').forEach((btn) => {
    const active = btn.dataset.page === page;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-current', active ? 'page' : 'false');
  });
  moveNavGlider(!prev);
  const main = $('main');
  if (main) main.scrollTop = 0;
  const root = $('page-root');
  const def = PAGES[page];
  if (root && def) {
    const order = Object.keys(PAGES);
    const dir = prev && order.indexOf(prev) !== -1 && order.indexOf(page) < order.indexOf(prev) ? -1 : 1;
    root.style.setProperty('--page-dir', String(dir));
    if (window.__cleanBgPause) window.__cleanBgPause(420);
    root.innerHTML = '';
    const token = (go._token = (go._token || 0) + 1);
    // Um unico adiamento por macrotarefa: deixa o clique/nav responder na hora
    // (sem esperar o rAF, que e estrangulado com a janela oculta/em segundo plano).
    setTimeout(() => {
      if (token !== go._token) return;
      const t0 = performance.now();
      try {
        def.render(root);
      } catch (err) {
        console.error(err);
        root.innerHTML = '<div class="empty-state"><strong>N\u00e3o foi poss\u00edvel abrir esta p\u00e1gina.</strong><p>Recarregue o painel em Ajustes para tentar novamente.</p></div>';
      }
      window.__cleanLastRenderMs = Math.round(performance.now() - t0);
    }, 0);
  }
  syncActiveDock(page);
  fillChrome();
  call('overlay.page', { page }).catch(() => {});
}

// Ganchos usados pelo Python para sincronizar o painel com o overlay da área de trabalho.
window.__cleanNav = (page) => {
  if (!page || !PAGES[page]) return;
  if (!bootState.panelOpen) return;
  try { sfx.tab(); } catch (err) { /* silencioso */ }
  go(page);
};

window.__cleanApplyState = (state) => {
  if (!state || !bootState.panelOpen) return;
  store.state = state;
  applyAppearance();
  refreshDesktops();
  syncActiveDock(bootState.currentPage);
};

// Resultado da importação por arrastar e soltar (enviado por app/main.py).
window.__cleanDropResult = (res) => {
  try {
    const data = typeof res === 'string' ? JSON.parse(res) : res;
    if (!data || typeof data !== 'object') return;
    if (Array.isArray(data.items)) store.setLibrary(data);
    if (data.cancelled) return;
    const msg = data.message || 'Imagens adicionadas à biblioteca.';
    toast(msg, data.imported ? 'ok' : 'info', 'folder', 4200);
    if (data.imported) sfx.apply();
    else sfx.tick();
    window.dispatchEvent(new CustomEvent('clean:library-updated', { detail: data }));
  } catch (err) { /* silencioso */ }
};

async function openPanel() {
  const appEl = $('app');
  if (!appEl) return;
  applyAppearance();
  fillChrome();
  bootState.panelOpen = true;
  bootState.activationPending = false;
  appEl.classList.remove('is-hidden');
  setSplash(100, 'Tudo pronto!');
  await hideSplash();
  requestAnimationFrame(() => {
    appEl.classList.add('is-ready');
    if (typeof window.__cleanBgSync === 'function') window.__cleanBgSync();
  });
  go('home');
  setTimeout(() => moveNavGlider(true), 60);
  syncWindowState();
  startPolling();
  startLiveReload({ disabled: !!(store.app && store.app.live_reload === false) });
  sfx.welcome();
}

function startPolling() {
  if (bootState.pollTimer) return;
  const weakPc = (Number(navigator.hardwareConcurrency) || 8) <= 4
    || (Number(navigator.deviceMemory) || 8) <= 4;
  const tick = async () => {
    // Não consulta com a janela oculta/minimizada; em PC fraco o intervalo é maior.
    if (document.hidden) return;
    try {
      const res = await call('system.info');
      if (!res || !res.ok) return;
      updateHomeStats(res.live || {});
      updateDesktopsSystem(res.live || {});
    } catch (err) { /* silencioso */ }
  };
  setTimeout(tick, weakPc ? 1400 : 900);
  bootState.pollTimer = setInterval(tick, weakPc ? 5200 : 3400);
}

// ------------------------------------------------------------------- boot
async function bootstrapData() {
  const res = await call('app.bootstrap');
  if (!res || !res.ok) throw new Error((res && res.error) || 'O aplicativo não respondeu.');
  store.hydrate(res);
  const ver = document.getElementById('splash-ver');
  if (ver && res.app && res.app.version) ver.textContent = `v${res.app.version}`;
  return res;
}

async function startActivation() {
  bootState.activationPending = true;
  setSplash(82, 'Ative o painel para continuar…');
  await sleep(180);
  await hideSplash();
  showActivation(store.license || {}, async (activated) => {
    try { store.license = { ...(store.license || {}), ...(activated || {}) }; } catch (err) { /* ok */ }
    try {
      // Depois de ativar, carrega o restante (wallpapers, biblioteca, sistema).
      setSplash(92, 'Preparando o seu painel…');
      const res = await bootstrapData();
      const lic = (res && res.license) || {};
      if (!lic.activated) throw new Error('A ativação não foi confirmada. Tente novamente.');
      applyAppearance();
      await openPanel();
    } catch (err) {
      console.error(err);
      bootState.activationPending = false;
      bootState.panelOpen = false;
      const appEl = $('app');
      if (appEl) appEl.classList.add('is-hidden');
      const splash = $('splash');
      if (splash) splash.classList.remove('is-hidden', 'leaving');
      splashFail(err && err.message ? err.message : 'Não foi possível abrir o painel depois da ativação.');
    }
  });
}

async function boot() {
  bindStaticChrome();
  setSplash(12, 'Acordando a interface…');
  sfx.splash();

  try {
    await waitForBridge(20000);
    setSplash(38, 'Conectando ao painel…');
    const res = await bootstrapData();
    setSplash(62, 'Carregando wallpapers e preferências…');
    applyAppearance();
    const lic = (res && res.license) || store.license || {};
    if (!lic.activated) {
      await startActivation();
      return;
    }
    setSplash(92, 'Preparando o seu painel…');
    await openPanel();
  } catch (err) {
    console.error(err);
    splashFail(err && err.message ? err.message : 'Não foi possível iniciar o painel.');
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const retry = $('splash-retry');
  if (retry) retry.addEventListener('click', () => location.reload());
});

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
