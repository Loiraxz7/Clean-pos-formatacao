// Motor de wallpapers animados da camada "live". Dois modos:
//  * canvas 2D leve (sem bibliotecas): aurora (faixas de seda), waves/ondas e embers/brasas;
//  * vídeo 4K (MP4 H.264, sem som) em loop infinito e sem "reiniciar": dois <video>
//    alternados fazem um cruzamento suave no fim de cada volta (o próximo já está
//    carregado no começo), com watchdog que retoma o vídeo se ele pausar ou travar.
// O painel envia a configuração por window.__cleanLiveConfig(spec) e pausa/retoma
// por window.__cleanLiveActive(bool). No canvas, o FPS e a resolução interna seguem
// o spec (60 fps / 100% por padrão); no modo vídeo o <video> usa o decode por hardware.
import { waitForBridge, call } from './api.js';

const FALLBACK = {
  type: 'canvas', id: '', src: '', poster: '', fit: 'cover', loop: true,
  scene: 'aurora', fps: 60, renderScale: 1, maxPixels: 2600000, effects: true, intensity: 1, reducedMotion: false,
};

const PALETTES = {
  aurora: { bg: '#050506', a: '224,27,46', b: '255,138,92', c: '255,176,122' },
  waves: { bg: '#06060a', a: '255,77,94', b: '255,208,168', c: '232,69,44' },
  embers: { bg: '#070506', a: '255,90,60', b: '255,196,107', c: '232,69,44' },
};

// Em PCs com 4 GB de RAM / até 4 núcleos, mantém a resolução cheia do wallpaper
// (qualidade intacta) e limita o canvas a 30 fps para sobrar CPU para o resto.
const WEAK_PC = (Number(navigator.hardwareConcurrency) || 8) <= 4
  || (Number(navigator.deviceMemory) || 8) <= 4;

const live = {
  canvas: null,
  ctx: null,
  videos: [],
  video: null,
  videoSrc: '',
  width: 0,
  height: 0,
  spec: { ...FALLBACK },
  active: false,
  raf: 0,            // laço do canvas (requestAnimationFrame)
  videoRaf: 0,       // laço do vídeo (cruzamento do loop + watchdog)
  resizeTimer: 0,
  time: 0,
  lastTs: 0,
  nextDrawAt: 0,
  rafLast: 0,
  rafStep: 0,
  drawMs: 0,
  particles: [],
  particlesKey: '',
  cache: {},
  drawTimes: [],
  drawTotal: 0,
  // vídeo em loop contínuo
  front: 0,
  crossing: null,
  wrapCount: 0,
  crossCount: 0,
  recoveries: 0,
  resumeAt: null,
  lastGoodTime: 0,
  lastGoodAt: 0,
  recoverAt: 0,
  primedSent: false,
  configSeq: 0,
};

function notifyPrimed(reason) {
  if (live.primedSent) return;
  live.primedSent = true;
  const seq = live.configSeq;
  const payload = {
    id: live.spec.id || '',
    type: live.spec.type || 'canvas',
    src: live.spec.type === 'video' ? live.videoSrc : (live.spec.scene || ''),
    reason: String(reason || ''),
    seq,
  };
  Promise.resolve(call('live.primed', payload)).catch(() => {});
}

function schedulePrimed(reason, seq) {
  const want = seq == null ? live.configSeq : seq;
  let done = false;
  const go = () => {
    if (done || live.configSeq !== want || live.primedSent) return;
    done = true;
    notifyPrimed(reason);
  };
  // Página ainda oculta pode ter requestAnimationFrame suspenso; o temporizador
  // garante o aviso de quadro pronto mesmo assim.
  requestAnimationFrame(() => requestAnimationFrame(go));
  setTimeout(go, 320);
}

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

function sceneName(raw) {
  const s = String(raw || '').toLowerCase();
  if (s === 'ondas' || s === 'waves') return 'waves';
  if (s === 'brasas' || s === 'embers') return 'embers';
  return 'aurora';
}

function safeMediaPath(raw, exts) {
  const s = String(raw || '');
  if (!/^img\/[A-Za-z0-9_\-./]+$/i.test(s) || s.includes('..')) return '';
  return new RegExp('\\.(' + exts + ')$', 'i').test(s) ? s : '';
}

function normalizeSpec(spec) {
  const src = spec && typeof spec === 'object' ? spec : {};
  const intensity = clamp(Number(src.intensity == null ? 1 : src.intensity) || 1, 0.6, 1.4);
  const videoSrc = src.type === 'video' ? safeMediaPath(src.src, 'mp4') : '';
  const rawScale = src.renderScale == null ? 1 : Number(src.renderScale);
  // O preset "alta" pode renderizar acima da resolução da tela (supersampling) para
  // suavizar bordas; a escala máxima fica em 1.25 para não pesar em PCs comuns.
  return {
    type: videoSrc ? 'video' : 'canvas',
    id: String(src.id || ''),
    src: videoSrc,
    poster: safeMediaPath(src.poster, 'jpg|jpeg|png|webp'),
    fit: src.fit === 'contain' ? 'contain' : 'cover',
    loop: src.loop !== false,
    scene: sceneName(src.scene),
    fps: clamp(Math.round(Number(src.fps) || 60), 12, WEAK_PC ? 30 : 60),
    renderScale: clamp(Number.isFinite(rawScale) ? rawScale : 1, 0.4, 1.25),
    maxPixels: clamp(Number(src.maxPixels) || 2600000, 800000, 9000000),
    effects: src.effects !== false,
    intensity,
    reducedMotion: !!src.reducedMotion,
  };
}

function isVideoSpec(spec) {
  return !!(spec && spec.type === 'video' && spec.src);
}

// ------------------------------------------------------------------ partículas
function particleCount() {
  const area = Math.max(1, live.width * live.height);
  let base = clamp(Math.round(area / 26000), 26, 130);
  if (!live.spec.effects) base = Math.round(base * 0.55);
  return Math.max(8, Math.round(base * live.spec.intensity));
}

function buildParticles() {
  const key = `${Math.round(live.width)}x${Math.round(live.height)}:${particleCount()}`;
  if (live.particlesKey === key && live.particles.length) return;
  live.particlesKey = key;
  const count = particleCount();
  const list = [];
  for (let i = 0; i < count; i++) {
    const big = Math.random() < 0.12;
    list.push({
      x: Math.random(),
      y: Math.random(),
      r: (big ? 0.0085 : 0.0042) * (0.65 + Math.random() * 0.9),
      speed: 0.022 + Math.random() * 0.05,
      drift: 0.006 + Math.random() * 0.014,
      phase: Math.random() * Math.PI * 2,
      twinkle: 1.4 + Math.random() * 2.8,
      hue: Math.random() < 0.5 ? '255,90,60' : '255,196,107',
      alpha: 0.42 + Math.random() * 0.5,
    });
  }
  live.particles = list;
}

function updateParticles(dt, t) {
  for (const p of live.particles) {
    p.y -= p.speed * dt;
    if (p.y < -0.06) {
      p.y = 1.06;
      p.x = Math.random();
    }
    p.x += Math.sin(t * 0.55 + p.phase) * p.drift * dt;
    if (p.x < -0.05) p.x += 1.1;
    else if (p.x > 1.05) p.x -= 1.1;
  }
}

// ------------------------------------------------------------- cache visual
function makeLayer(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function glowSprite(hue, accent) {
  const size = 96;
  const c = makeLayer(size, size);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, `rgba(${hue},1)`);
  g.addColorStop(0.35, `rgba(${accent},0.55)`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  return c;
}

// Fundos, gradientes e sprites são os mesmos enquanto o tamanho/ajuste não muda:
// pré-renderizar evita criar dezenas de gradientes por quadro a 60 fps.
function ensureVisualCache() {
  const spec = live.spec;
  const w = live.width;
  const h = live.height;
  const key = `${w}x${h}:${spec.scene}:${spec.intensity}:${spec.effects}`;
  if (live.cache.key === key) return live.cache;
  const ctx = live.ctx;
  const intensity = spec.intensity;
  const cache = { key, scene: spec.scene };

  if (spec.scene === 'waves') {
    const pal = PALETTES.waves;
    const bg = makeLayer(w, h);
    const b = bg.getContext('2d');
    b.fillStyle = pal.bg;
    b.fillRect(0, 0, w, h);
    const halo = b.createRadialGradient(w * 0.5, h * 0.14, 0, w * 0.5, h * 0.14, Math.max(w, h) * 0.62);
    halo.addColorStop(0, `rgba(${pal.a},${(0.16 * intensity).toFixed(3)})`);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    b.fillStyle = halo;
    b.fillRect(0, 0, w, h);
    cache.bg = bg;
    cache.layers = [];
    const layers = 6;
    for (let i = 0; i < layers; i++) {
      const depth = i / (layers - 1);
      const baseY = h * (0.34 + depth * 0.46);
      const amp = h * (0.055 + depth * 0.055);
      const col = i % 2 === 0 ? pal.a : pal.b;
      const grad = ctx.createLinearGradient(0, baseY - amp * 1.6, 0, h);
      grad.addColorStop(0, `rgba(${col},${((0.2 + depth * 0.14) * intensity).toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(${pal.c},${(0.08 * intensity).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      cache.layers.push({ depth, baseY, amp, spd: 0.32 + i * 0.07, grad });
    }
    cache.strokeStyle = `rgba(${pal.b},${(0.1 * intensity).toFixed(3)})`;
  } else if (spec.scene === 'embers') {
    const pal = PALETTES.embers;
    const bg = makeLayer(w, h);
    const b = bg.getContext('2d');
    b.fillStyle = pal.bg;
    b.fillRect(0, 0, w, h);
    const base = b.createLinearGradient(0, h * 0.55, 0, h);
    base.addColorStop(0, 'rgba(0,0,0,0)');
    base.addColorStop(1, `rgba(${pal.a},${(0.22 * intensity).toFixed(3)})`);
    b.fillStyle = base;
    b.fillRect(0, 0, w, h);
    cache.bg = bg;
    const vig = ctx.createLinearGradient(0, 0, 0, h);
    vig.addColorStop(0, 'rgba(0,0,0,0.42)');
    vig.addColorStop(0.5, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.24)');
    cache.vig = vig;
    cache.sprites = {
      '255,90,60': glowSprite('255,90,60', pal.a),
      '255,196,107': glowSprite('255,196,107', pal.a),
    };
  } else {
    const pal = PALETTES.aurora;
    const bg = makeLayer(w, h);
    const b = bg.getContext('2d');
    b.fillStyle = pal.bg;
    b.fillRect(0, 0, w, h);
    const glow = b.createRadialGradient(w * 0.5, h * 0.36, 0, w * 0.5, h * 0.36, Math.max(w, h) * 0.68);
    glow.addColorStop(0, `rgba(${pal.a},${(0.2 * intensity).toFixed(3)})`);
    glow.addColorStop(0.5, `rgba(${pal.b},${(0.07 * intensity).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    b.fillStyle = glow;
    b.fillRect(0, 0, w, h);
    cache.bg = bg;
    cache.grads = [];
    cache.strokes = [];
    for (let i = 0; i < 4; i++) {
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, `rgba(${pal.a},0)`);
      grad.addColorStop(0.28, `rgba(${i % 2 ? pal.a : pal.b},${(0.16 * intensity).toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(${i % 2 ? pal.c : pal.a},${(0.24 * intensity).toFixed(3)})`);
      grad.addColorStop(0.8, `rgba(${pal.b},${(0.12 * intensity).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${pal.b},0)`);
      cache.grads.push(grad);
      cache.strokes.push(`rgba(${pal.c},${(0.1 * intensity).toFixed(3)})`);
    }
    const vig = ctx.createLinearGradient(0, 0, 0, h);
    vig.addColorStop(0, 'rgba(0,0,0,0.34)');
    vig.addColorStop(0.36, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.46)');
    cache.vig = vig;
  }
  live.cache = cache;
  return cache;
}

// ---------------------------------------------------------------------- cenas
function drawAurora(ctx, w, h, t, intensity, effects) {
  const cache = ensureVisualCache();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.drawImage(cache.bg, 0, 0);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const bands = 4;
  const steps = effects ? 28 : 12;
  for (let i = 0; i < bands; i++) {
    const phase = i * 1.9;
    const speed = 0.09 + i * 0.035;
    const baseY = h * (0.25 + i * 0.14);
    const amp = h * (0.13 + 0.03 * i);
    const thick = h * (0.16 + 0.05 * (i % 2));
    ctx.beginPath();
    for (let s = 0; s <= steps; s++) {
      const u = s / steps;
      const x = u * w;
      const y = baseY
        + Math.sin(u * 5.2 + t * speed * 2.1 + phase) * amp
        + Math.sin(u * 11.0 - t * speed * 1.4 + phase * 1.7) * amp * 0.35;
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let s = steps; s >= 0; s--) {
      const u = s / steps;
      const x = u * w;
      const y = baseY + thick
        + Math.sin(u * 4.1 - t * speed * 1.6 + phase + 1.3) * amp * 0.8
        + Math.sin(u * 9.0 + t * speed * 1.1 + phase) * amp * 0.3;
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = cache.grads[i];
    ctx.fill();
    if (effects) {
      ctx.strokeStyle = cache.strokes[i];
      ctx.lineWidth = Math.max(1, h * 0.005);
      ctx.stroke();
    }
  }
  ctx.restore();

  ctx.fillStyle = cache.vig;
  ctx.fillRect(0, 0, w, h);
}

function drawWaves(ctx, w, h, t, intensity, effects) {
  const cache = ensureVisualCache();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.drawImage(cache.bg, 0, 0);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const layers = 6;
  const steps = effects ? 36 : 14;
  for (let i = 0; i < layers; i++) {
    const L = cache.layers[i];
    const freq = 0.0042 + L.depth * 0.0022;
    const waveY = (x) => L.baseY
      + Math.sin(x * freq + t * L.spd + i * 1.3) * L.amp
      + Math.sin(x * freq * 2.3 - t * L.spd * 0.6 + i) * L.amp * 0.35;

    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let s = 0; s <= steps; s++) {
      const x = (s / steps) * w;
      ctx.lineTo(x, waveY(x));
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = L.grad;
    ctx.fill();
    if (effects) {
      ctx.beginPath();
      for (let s = 0; s <= steps; s++) {
        const x = (s / steps) * w;
        const y = waveY(x);
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = cache.strokeStyle;
      ctx.lineWidth = Math.max(1, h * 0.0035);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawEmbers(ctx, w, h, t, dt, intensity, effects, advance) {
  const cache = ensureVisualCache();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.drawImage(cache.bg, 0, 0);

  buildParticles();
  if (advance) updateParticles(dt, t);

  const minDim = Math.min(w, h);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of live.particles) {
    const x = p.x * w;
    const y = p.y * h;
    const r = Math.max(1, p.r * minDim * (effects ? 1 : 0.8) * (0.82 + 0.22 * Math.sin(t * 0.8 + p.phase)));
    const flicker = 0.55 + 0.45 * Math.sin(t * p.twinkle + p.phase);
    const alpha = Math.min(1, p.alpha * flicker * Math.min(1.4, intensity));
    if (effects) {
      const radius = r * 4.2;
      const sprite = cache.sprites[p.hue];
      ctx.globalAlpha = alpha;
      ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
    } else {
      ctx.fillStyle = `rgba(${p.hue},${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  ctx.globalAlpha = 1;
  ctx.fillStyle = cache.vig;
  ctx.fillRect(0, 0, w, h);
}

function drawScene(t, dt, advance = true) {
  const ctx = live.ctx;
  const w = live.width;
  const h = live.height;
  if (!ctx || w < 2 || h < 2) return;
  const spec = live.spec;
  const intensity = spec.intensity;
  if (spec.scene === 'waves') drawWaves(ctx, w, h, t, intensity, spec.effects);
  else if (spec.scene === 'embers') drawEmbers(ctx, w, h, t, dt, intensity, spec.effects, advance);
  else drawAurora(ctx, w, h, t, intensity, spec.effects);
}

function drawStatic() {
  if (!live.ctx || isVideoSpec(live.spec)) return;
  drawScene(live.spec.reducedMotion ? 0 : live.time, 0.016, false);
}

// ------------------------------------------------------------------- vídeo 4K
function activeVideo() {
  return live.videos[live.front] || null;
}

function backVideo() {
  return live.videos[1 - live.front] || null;
}

function tryPlay(v) {
  if (!v) return;
  try {
    const p = v.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (err) { /* mantém o quadro atual */ }
}

function setVideoOpacity(which, value) {
  const v = live.videos[which];
  if (v) v.style.opacity = String(Math.max(0, Math.min(1, value)));
}

function showOnlyFront() {
  setVideoOpacity(live.front, 1);
  setVideoOpacity(1 - live.front, 0);
}

function pauseVideos() {
  for (const v of live.videos) {
    try {
      if (!v.paused) v.pause();
    } catch (err) { /* ok */ }
  }
}

function beginCross(ts, fade) {
  const nxt = backVideo();
  if (!nxt) return;
  if (!nxt.getAttribute('src') && live.videoSrc) {
    try {
      nxt.src = live.videoSrc;
      nxt.load();
    } catch (err) { return; }
  }
  try {
    if (nxt.currentTime > 0.04 || nxt.ended) nxt.currentTime = 0;
  } catch (err) { /* ok */ }
  live.crossing = { from: live.front, to: 1 - live.front, start: ts, durMs: Math.max(90, fade * 1000) };
  setVideoOpacity(live.crossing.from, 1);
  setVideoOpacity(live.crossing.to, 0);
  tryPlay(nxt);
}

function paintCross(p) {
  const c = live.crossing;
  if (!c) return;
  const s = p * p * (3 - 2 * p);
  setVideoOpacity(c.from, 1 - s);
  setVideoOpacity(c.to, s);
}

function finishCross() {
  const c = live.crossing;
  if (!c) return;
  live.crossing = null;
  const oldV = live.videos[c.from];
  const newV = live.videos[c.to];
  live.front = c.to;
  live.crossCount += 1;
  if (oldV) {
    try {
      oldV.pause();
      oldV.currentTime = 0;
    } catch (err) { /* ok */ }
  }
  if (newV) {
    setVideoOpacity(c.to, 1);
    setVideoOpacity(c.from, 0);
    if (newV.ended) {
      try { newV.currentTime = 0; } catch (err) { /* ok */ }
    }
    if (live.active && !live.spec.reducedMotion && !document.hidden) tryPlay(newV);
  }
}

function wrapActive() {
  const cur = activeVideo();
  if (!cur) return;
  live.wrapCount += 1;
  try { cur.currentTime = 0; } catch (err) { /* ok */ }
  if (live.active && !live.spec.reducedMotion) tryPlay(cur);
}

function recoverVideo(v) {
  if (!v || !isVideoSpec(live.spec)) return;
  const at = Number(v.currentTime) || 0;
  live.recoveries += 1;
  live.resumeAt = { video: v, time: at };
  try {
    v.load();
  } catch (err) { /* ok */ }
  tryPlay(v);
}

function videoTick(ts) {
  const cur = activeVideo();
  if (!cur) return;
  const dur = cur.duration;
  if (!Number.isFinite(dur) || dur <= 0.05) return; // metadados ainda não chegaram

  if (!live.crossing) {
    if (cur.paused && live.active && !live.spec.reducedMotion) tryPlay(cur);
    const fade = Math.min(0.65, Math.max(0.2, dur * 0.12));
    const remaining = dur - (Number(cur.currentTime) || 0);
    if (remaining <= fade + 0.02 && cur.readyState >= 2) {
      const nxt = backVideo();
      if (nxt && nxt.readyState >= 2) {
        beginCross(ts, Math.min(fade, Math.max(0.12, remaining + 0.04)));
      } else if (nxt && !nxt.getAttribute('src') && live.videoSrc) {
        // garante que o próximo quadro inicial já esteja sendo preparado
        try {
          nxt.src = live.videoSrc;
          nxt.load();
        } catch (err) { /* ok */ }
      }
    }
  } else {
    const c = live.crossing;
    if (c.from !== live.front) {
      live.crossing = null;
      showOnlyFront();
      return;
    }
    const p = clamp((ts - c.start) / c.durMs, 0, 1);
    paintCross(p);
    const nxt = live.videos[c.to];
    if (nxt && nxt.paused && live.active) tryPlay(nxt);
    if (p >= 1) finishCross();
  }
}

function videoLoop(ts) {
  live.videoRaf = 0;
  if (!live.active || !isVideoSpec(live.spec) || live.spec.reducedMotion) return;
  if (document.hidden) return;
  const now = Number.isFinite(ts) ? ts : performance.now();
  videoTick(now);
  const cur = activeVideo();
  if (cur) {
    const t = Number(cur.currentTime) || 0;
    if (t !== live.lastGoodTime) {
      live.lastGoodTime = t;
      live.lastGoodAt = now;
    } else if (now - live.lastGoodAt > 1800 && cur.paused) {
      tryPlay(cur);
      live.lastGoodAt = now;
    } else if (now - live.lastGoodAt > 3200 && !live.crossing && cur.readyState < 3) {
      if (!live.recoverAt || now - live.recoverAt > 6000) {
        live.recoverAt = now;
        live.lastGoodAt = now;
        recoverVideo(cur);
      }
    }
  }
  live.videoRaf = requestAnimationFrame(videoLoop);
}

function startVideoLoop() {
  if (live.videoRaf) return;
  live.lastGoodAt = performance.now();
  live.videoRaf = requestAnimationFrame(videoLoop);
}

function stopVideoLoop() {
  if (live.videoRaf) cancelAnimationFrame(live.videoRaf);
  live.videoRaf = 0;
}

function maybePrimeVideo(v) {
  if (!isVideoSpec(live.spec) || !v) return;
  if (v !== activeVideo()) return;
  if (v.readyState >= 2 && !live.primedSent) {
    const seq = live.configSeq;
    schedulePrimed('video-frame', seq);
  }
}

function onVideoReady(v) {
  maybePrimeVideo(v);
  if (!live.active || !isVideoSpec(live.spec) || live.spec.reducedMotion) return;
  if (document.hidden) return;
  if (live.crossing) {
    if (live.videos[live.crossing.to] === v) tryPlay(v);
    return;
  }
  if (v === activeVideo() && v.paused) tryPlay(v);
}

function onVideoEnded(v) {
  if (!isVideoSpec(live.spec)) return;
  if (live.crossing) {
    const c = live.crossing;
    if (live.videos[c.from] === v || live.videos[c.to] === v) {
      finishCross();
      return;
    }
  }
  if (live.videos[live.front] === v) wrapActive();
}

function playVideo() {
  if (!isVideoSpec(live.spec) || !live.active || live.spec.reducedMotion) return;
  const cur = activeVideo();
  if (!cur) return;
  if (cur.ended) {
    try { cur.currentTime = 0; } catch (err) { /* ok */ }
  }
  tryPlay(cur);
  if (live.crossing) tryPlay(backVideo());
  if (!document.hidden) startVideoLoop();
}

function setupVideo(spec) {
  if (!live.videos.length) return;
  for (const v of live.videos) {
    v.muted = true;
    v.defaultMuted = true;
    v.loop = false; // o loop é feito pelo cruzamento entre os dois <video> (sem piscar)
    v.playsInline = true;
    v.style.objectFit = spec.fit === 'contain' ? 'contain' : 'cover';
  }
  const srcChanged = live.videoSrc !== spec.src;
  if (srcChanged) {
    pauseVideos();
    stopVideoLoop();
    live.videoSrc = spec.src;
    live.front = 0;
    live.crossing = null;
    live.wrapCount = 0;
    live.crossCount = 0;
    live.recoveries = 0;
    live.resumeAt = null;
    live.lastGoodTime = 0;
    live.lastGoodAt = 0;
    live.recoverAt = 0;
    showOnlyFront();
    for (const v of live.videos) {
      try {
        v.pause();
        v.src = spec.src;
        v.load();
      } catch (err) { /* ok */ }
    }
  } else if (!live.crossing) {
    showOnlyFront();
  }
  const poster = spec.poster || '';
  for (const v of live.videos) {
    if ((v.getAttribute('poster') || '') !== poster) {
      if (poster) v.setAttribute('poster', poster);
      else v.removeAttribute('poster');
    }
  }
  // Enquanto o primeiro quadro do vídeo não chega, o fundo da página já mostra
  // o pôster 16:9 (mesma composição do vídeo e do wallpaper base): sem tela preta.
  try {
    document.body.style.backgroundImage = poster ? `url("${poster}")` : '';
  } catch (err) { /* ok */ }
}

function teardownVideo() {
  pauseVideos();
  stopVideoLoop();
  live.crossing = null;
  live.front = 0;
  live.resumeAt = null;
  if (live.videoSrc) {
    live.videoSrc = '';
    for (const v of live.videos) {
      try {
        v.removeAttribute('src');
        v.load();
      } catch (err) { /* ok */ }
      v.removeAttribute('poster');
    }
  }
  for (const v of live.videos) v.style.opacity = '';
  try { document.body.style.backgroundImage = ''; } catch (err) { /* ok */ }
}

// ------------------------------------------------------------------ dimensões
function resize() {
  if (!live.canvas) return;
  const cssW = Math.max(1, window.innerWidth || 1280);
  const cssH = Math.max(1, window.innerHeight || 720);
  const scale = live.spec.renderScale == null ? 1 : live.spec.renderScale;
  let w = Math.round(cssW * scale);
  let h = Math.round(cssH * scale);
  const pixels = w * h;
  const maxPixels = live.spec.maxPixels || 2600000;
  if (pixels > maxPixels) {
    const k = Math.sqrt(maxPixels / pixels);
    w = Math.round(w * k);
    h = Math.round(h * k);
  }
  w = Math.max(64, w);
  h = Math.max(64, h);
  if (live.canvas.width !== w || live.canvas.height !== h) {
    live.canvas.width = w;
    live.canvas.height = h;
  }
  live.width = w;
  live.height = h;
  live.ctx = live.canvas.getContext('2d', { alpha: false });
  live.cache = {};
  live.particlesKey = '';
  buildParticles();
  if (!live.active) drawStatic();
}

// ------------------------------------------------------------------ laço canvas
function stopCanvas() {
  if (live.raf) cancelAnimationFrame(live.raf);
  live.raf = 0;
}

function startCanvas() {
  if (live.raf) return;
  live.lastTs = 0;
  live.nextDrawAt = 0;
  live.rafLast = 0;
  live.rafStep = 0;
  live.raf = requestAnimationFrame(canvasFrame);
}

function canvasFrame(ts) {
  live.raf = 0;
  if (!live.active || live.spec.reducedMotion || isVideoSpec(live.spec) || !live.ctx) return;
  const fps = live.spec.fps || 60;
  const interval = 1000 / fps;
  // O requestAnimationFrame segue o monitor (60, 120 ou 144 Hz...). Em vez de
  // desenhar no primeiro quadro depois de 1/60 s (o que em 144 Hz dava 48 fps),
  // agenda o próximo desenho no quadro mais próximo do alvo — 60 fps de verdade.
  const rd = live.rafLast ? ts - live.rafLast : 0;
  if (rd > 1 && rd < 80) live.rafStep = live.rafStep ? live.rafStep * 0.88 + rd * 0.12 : rd;
  live.rafLast = ts;
  if (!live.nextDrawAt) {
    live.nextDrawAt = ts;
    live.lastTs = ts - interval;
  }
  const tol = Math.min(interval * 0.45, Math.max(1.5, (live.rafStep || 16.7) * 0.5));
  if (ts + tol < live.nextDrawAt) {
    live.raf = requestAnimationFrame(canvasFrame);
    return;
  }
  const dt = clamp((ts - live.lastTs) / 1000, 1 / 240, 0.12);
  live.lastTs = ts;
  live.nextDrawAt += interval;
  if (live.nextDrawAt <= ts - interval * 0.5 || live.nextDrawAt > ts + interval * 2.5) {
    live.nextDrawAt = ts + interval;
  }
  live.time += dt;
  const d0 = performance.now();
  drawScene(live.time, dt, true);
  const dms = performance.now() - d0;
  live.drawMs = live.drawMs ? live.drawMs * 0.9 + dms * 0.1 : dms;
  live.drawTotal += 1;
  const arr = live.drawTimes;
  arr.push(ts);
  while (arr.length && ts - arr[0] > 1050) arr.shift();
  live.raf = requestAnimationFrame(canvasFrame);
}

function setActive(active) {
  const on = !!active && !live.spec.reducedMotion;
  if (isVideoSpec(live.spec)) {
    live.active = on;
    if (on) {
      playVideo();
    } else {
      if (live.crossing) finishCross();
      pauseVideos();
      stopVideoLoop();
    }
    return;
  }
  if (on === live.active) {
    if (!on) drawStatic();
    return;
  }
  live.active = on;
  if (on) {
    startCanvas();
  } else {
    stopCanvas();
    live.drawTimes.length = 0;
    drawStatic();
  }
}

function applyConfig(spec) {
  if (!spec || typeof spec !== 'object') return;
  const wasActive = live.active && !live.spec.reducedMotion;
  const beforeKey = `${live.spec.id}|${live.spec.type}|${live.spec.src}|${live.spec.scene}`;
  live.spec = normalizeSpec(spec);
  const afterKey = `${live.spec.id}|${live.spec.type}|${live.spec.src}|${live.spec.scene}`;
  if (beforeKey !== afterKey || !live.primedSent) {
    live.primedSent = false;
    live.configSeq += 1;
  }
  const seq = live.configSeq;
  const videoNow = isVideoSpec(live.spec);
  document.body.classList.toggle('is-video', videoNow);
  if (videoNow) {
    stopCanvas();
    live.drawTimes.length = 0;
    setupVideo(live.spec);
    live.active = wasActive && !live.spec.reducedMotion;
    if (live.active) {
      playVideo();
      startVideoLoop();
    } else {
      if (live.crossing) finishCross();
      pauseVideos();
      stopVideoLoop();
    }
    const cur = activeVideo();
    if (cur && cur.readyState >= 2) maybePrimeVideo(cur);
    // Se o navegador já tem o pôster em cache e o vídeo demora, o poller tem
    // um tempo limite de segurança; ainda assim avisamos assim que o pôster pinta.
    setTimeout(() => {
      if (live.configSeq === seq && !live.primedSent && isVideoSpec(live.spec)) {
        schedulePrimed('poster', seq);
      }
    }, 900);
    return;
  }
  stopVideoLoop();
  teardownVideo();
  live.active = false;
  stopCanvas();
  resize();
  if (wasActive && !live.spec.reducedMotion) {
    live.active = true;
    startCanvas();
  } else {
    drawStatic();
  }
  schedulePrimed('canvas-frame', seq);
}

// Ganchos chamados pelo processo das camadas (desktop_overlay.py / layers_host.py).
window.__cleanLiveConfig = applyConfig;
window.__cleanLiveActive = setActive;
window.__cleanLiveState = () => {
  const videoMode = isVideoSpec(live.spec);
  const v = videoMode ? activeVideo() : live.video;
  const now = performance.now();
  let fpsNow = 0;
  if (!videoMode && live.active && !live.spec.reducedMotion && live.drawTimes.length) {
    const cutoff = now - 1060;
    let n = 0;
    for (let i = live.drawTimes.length - 1; i >= 0; i--) {
      if (live.drawTimes[i] >= cutoff) n += 1;
    }
    fpsNow = Math.round((n * 1000) / 1060);
  }
  return {
    mode: videoMode ? 'video' : 'canvas',
    id: live.spec.id || '',
    active: live.active,
    reducedMotion: live.spec.reducedMotion,
    hidden: document.hidden,
    src: live.videoSrc,
    canvasDisplay: live.canvas ? getComputedStyle(live.canvas).display : '',
    videoDisplay: v ? getComputedStyle(v).display : '',
    canvasWidth: live.width,
    canvasHeight: live.height,
    canvasFps: fpsNow,
    canvasFrames: live.drawTotal,
    fps: fpsNow,
    drawMs: Number((live.drawMs || 0).toFixed(2)),
    front: live.front,
    crossfading: !!live.crossing,
    crossCount: live.crossCount,
    wrapCount: live.wrapCount,
    recoveries: live.recoveries,
    video: v ? {
      paused: v.paused,
      ended: v.ended,
      readyState: v.readyState,
      currentTime: Number((v.currentTime || 0).toFixed(3)),
      duration: Number.isFinite(v.duration) ? Number(v.duration.toFixed(2)) : 0,
      width: v.videoWidth,
      height: v.videoHeight,
      loop: live.spec.loop !== false,
      muted: v.muted,
      error: v.error ? v.error.code : 0,
      opacity: Number((parseFloat(v.style.opacity || '0') || 0).toFixed(2)),
    } : null,
    layers: live.videos.map((x) => ({
      paused: x.paused,
      ended: x.ended,
      readyState: x.readyState,
      currentTime: Number((x.currentTime || 0).toFixed(3)),
      opacity: Number((parseFloat(x.style.opacity || '0') || 0).toFixed(2)),
      error: x.error ? x.error.code : 0,
    })),
  };
};

// ------------------------------------------------------------------ ponte
async function connectBridge() {
  try {
    await waitForBridge(12000);
  } catch (err) {
    return; // sem ponte: mantém apenas o quadro estático
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await call('live.bootstrap');
      if (res && res.ok && res.spec) applyConfig(res.spec);
      await call('live.ready');
      return;
    } catch (err) {
      await new Promise((resolve) => setTimeout(resolve, 650));
    }
  }
}

function init() {
  live.canvas = document.getElementById('live-canvas');
  live.video = document.getElementById('live-video');
  const second = document.getElementById('live-video-b');
  live.videos = [live.video, second].filter(Boolean);
  if (!live.canvas) return;
  for (const v of live.videos) {
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;
    v.controls = false;
    v.disablePictureInPicture = true;
    try { v.disableRemotePlayback = true; } catch (err) { /* ok */ }
    v.addEventListener('loadedmetadata', () => {
      maybePrimeVideo(v);
      const r = live.resumeAt;
      if (r && r.video === v) {
        live.resumeAt = null;
        try {
          const max = Math.max(0, (Number(v.duration) || 0) - 0.15);
          v.currentTime = Math.min(Math.max(0, r.time), max);
        } catch (err) { /* ok */ }
      }
      onVideoReady(v);
    });
    v.addEventListener('loadeddata', () => onVideoReady(v));
    v.addEventListener('canplay', () => onVideoReady(v));
    v.addEventListener('ended', () => onVideoEnded(v));
    v.addEventListener('error', () => {
      if (!live.active || !isVideoSpec(live.spec) || v !== activeVideo()) return;
      const now = performance.now();
      if (live.recoverAt && now - live.recoverAt < 4000) return;
      live.recoverAt = now;
      recoverVideo(v);
    });
  }
  live.ctx = live.canvas.getContext('2d', { alpha: false });
  resize();
  drawStatic();
  window.addEventListener('resize', () => {
    clearTimeout(live.resizeTimer);
    live.resizeTimer = setTimeout(resize, 140);
  });
  document.addEventListener('visibilitychange', () => {
    if (isVideoSpec(live.spec)) {
      if (document.hidden) {
        pauseVideos();
        stopVideoLoop();
      } else if (live.active) {
        playVideo();
        startVideoLoop();
      }
      return;
    }
    if (document.hidden) {
      stopCanvas();
    } else if (live.active && !live.spec.reducedMotion) {
      live.lastTs = 0;
      startCanvas();
    }
  });
  connectBridge();
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
