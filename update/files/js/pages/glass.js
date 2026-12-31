// Página Windows Glass: transformação visual total do Windows em vidro.
// Título 3D "Windows Glass", botão gigante animado em CSS 3D, galeria de fotos
// em carrossel 3D (estilo Windows 11 Glass) e reversão completa ao estado anterior.
import { store, escapeHtml, formatDateBR } from '../store.js';
import { icon } from '../icons.js';
import { sfx } from '../sfx.js';
import { toast, applyAppearance } from '../ui.js';
import { call } from '../api.js';

const CYCLE_TEXTS = [
  'Deixa o seu Windows mais bonito e otimizado',
  'Totalmente reversível: volta tudo exatamente como era antes',
  'Barra de vidro azul centralizada, com Explorador translúcido',
  'Wallpaper 4K, janelas em vidro e barra no meio da tela',
  'Leve, sem queda de FPS e sem instalar nada extra',
];

const BUSY_STEPS = [
  'Guardando um backup completo do seu Windows…',
  'Aplicando o wallpaper Windows Glass em 4K…',
  'Ativando transparência, modo escuro e animações…',
  'Ligando a barra de vidro central e o Explorador translúcido…',
  'Otimizando o Windows (Game DVR, rede, privacidade)…',
  'Finalizando os últimos detalhes…',
];

const REVERT_STEPS = [
  'Desfazendo as otimizações aplicadas…',
  'Restaurando as cores, o tema e as animações originais…',
  'Devolvendo a barra de tarefas real e o estilo anterior…',
  'Voltando o wallpaper original…',
  'Conferindo se está tudo igual a antes…',
];

// Prévia ilustrativa (estilo Windows 11 Glass) de como o Windows fica com o modo ativo.
const FALLBACK_SHOTS = [
  { src: 'img/glass/glass-desktop.jpg', title: 'Área de trabalho', desc: 'Wallpaper 4K e barra de vidro flutuante, centralizada e com apps ao seu jeito' },
  { src: 'img/glass/glass-iniciar.jpg', title: 'Menu Iniciar', desc: 'Menu Iniciar em vidro azul, com busca, apps fixados e recentes' },
  { src: 'img/glass/glass-janelas.jpg', title: 'Janelas em vidro', desc: 'Explorador de Arquivos translúcido em azul, modo escuro e bordas de vidro' },
  { src: 'img/glass/glass-taskbar.jpg', title: 'Barra de tarefas', desc: 'Barra centralizada em vidro azul, com busca, apps e bandeja' },
  { src: 'img/glass/glass-wallpaper.jpg', title: 'Wallpaper 4K', desc: 'Flor de vidro azul do Windows Glass em 4K, estática e leve' },
];

// Partículas de luz do botão gigante (posição X/Y, tamanho e atraso).
const CTA_SPARKS = [
  [6.5, 24, 8, 0], [14, 76, 6, -1.1], [27, 14, 5, -2.2], [43, 86, 7, -0.5],
  [58, 12, 5, -2.9], [72, 82, 8, -1.6], [86, 22, 6, -3.4], [94.5, 66, 5, -2.5],
];

const G3D_INTERVAL = 4600;

const gs = {
  alive: false,
  status: null,
  loading: false,
  error: '',
  busy: '',
  busyStep: 0,
  busyTimer: 0,
  confirmRevert: false,
  confirmTimer: 0,
  cycleTimer: 0,
  cycleIndex: 0,
  flashTimer: 0,
  shotsKey: '',
  shot: -1,
  card: 0,
  g3dTimer: 0,
  g3dHover: false,
  g3dFocus: false,
  g3dDragging: false,
  drag: null,
  ctaHover: null,
  suppressClickUntil: 0,
  resizeRaf: 0,
  onKey: null,
  onResize: null,
};

let rootEl = null;
let mainEl = null;
let shotsEl = null;
let lightEl = null;

function $(sel) {
  return rootEl ? rootEl.querySelector(sel) : null;
}

function reduced() {
  return document.body.classList.contains('fx-off') || document.body.classList.contains('reduced-motion');
}

function isActive() {
  return !!(gs.status && gs.status.active);
}

function letters(text) {
  let i = 0;
  return Array.from(String(text)).map((ch) => {
    if (ch === ' ') return `<span class="gl-sp" style="--i:${i++}">&nbsp;</span>`;
    return `<span class="gl-ch" style="--i:${i++}">${escapeHtml(ch)}</span>`;
  }).join('');
}

function styleLabel(raw) {
  const map = { auto: 'Padrão', transparente: 'Transparente', vidro: 'Vidro', escura: 'Escura', colorida: 'Colorida' };
  return map[String(raw || 'auto')] || 'Padrão';
}

function clearConfirm() {
  gs.confirmRevert = false;
  if (gs.confirmTimer) {
    clearTimeout(gs.confirmTimer);
    gs.confirmTimer = 0;
  }
}

function stopG3dTimer() {
  if (gs.g3dTimer) {
    clearInterval(gs.g3dTimer);
    gs.g3dTimer = 0;
  }
}

function clearTimers() {
  if (gs.busyTimer) {
    clearInterval(gs.busyTimer);
    gs.busyTimer = 0;
  }
  if (gs.cycleTimer) {
    clearInterval(gs.cycleTimer);
    gs.cycleTimer = 0;
  }
  if (gs.flashTimer) {
    clearTimeout(gs.flashTimer);
    gs.flashTimer = 0;
  }
  stopG3dTimer();
  clearConfirm();
  gs.ctaHover = null;
}

function shots() {
  const list = gs.status && Array.isArray(gs.status.previews) ? gs.status.previews : [];
  return list.length ? list : FALLBACK_SHOTS;
}

// ------------------------------------------------------------------ botão gigante
function sparksHtml() {
  return `<span class="gcta-sparks" aria-hidden="true">${CTA_SPARKS.map(
    ([x, y, s, d]) => `<i style="--sx:${x}%;--sy:${y}%;--ss:${s}px;--sd:${d}s"></i>`,
  ).join('')}</span>`;
}

function ctaHtml({ id, revert = false, confirm = false }) {
  const label = revert ? (confirm ? 'CONFIRMAR REVERSÃO' : 'REVERTER WINDOWS GLASS') : 'ATIVAR WINDOWS GLASS';
  const sub = revert
    ? (confirm ? 'Clique de novo para voltar tudo ao estado anterior' : 'Devolve wallpaper, barra de vidro, barra real, Explorador, cores e otimizações como estavam')
    : CYCLE_TEXTS[0];
  const ico = revert ? (confirm ? 'alert' : 'rotate') : 'sparkles';
  const arrow = revert ? (confirm ? 'check' : 'rotate') : 'arrowRight';
  const aria = revert ? (confirm ? 'Confirmar reversão do Windows Glass' : 'Reverter Windows Glass') : 'Ativar Windows Glass';
  return `<button class="glass-cta${revert ? ' glass-cta-revert' : ''}${confirm ? ' is-confirm' : ''}" id="${id}" type="button" aria-label="${aria}">
      <span class="gcta-aurora" aria-hidden="true"></span>
      <span class="gcta-border" aria-hidden="true"></span>
      <span class="gcta-glass" aria-hidden="true"></span>
      <span class="gcta-spec" aria-hidden="true"></span>
      <span class="gcta-sheen" aria-hidden="true"></span>
      ${sparksHtml()}
      <span class="gcta-content">
        <span class="gcta-ico" aria-hidden="true">
          <span class="gcta-ico-ring"></span>
          <span class="gcta-ico-glow"></span>
          <span class="gcta-ico-glyph">${icon(ico, 36)}</span>
        </span>
        <span class="gcta-copy">
          <span class="gcta-letters" aria-hidden="true">${letters(label)}</span>
          <span class="gcta-sub-wrap"><i class="gcta-sub-dot" aria-hidden="true"></i><span class="gcta-sub" id="glass-cta-sub">${escapeHtml(sub)}</span></span>
        </span>
        <span class="gcta-arrow" aria-hidden="true"><span class="gcta-arrow-ico">${icon(arrow, 28)}</span></span>
      </span>
    </button>`;
}

// ------------------------------------------------------------------ trechos
function busyHtml() {
  const revert = gs.busy === 'revert';
  const steps = revert ? REVERT_STEPS : BUSY_STEPS;
  const total = Math.max(1, steps.length);
  const title = revert ? 'Revertendo o Windows Glass…' : 'Transformando o seu Windows…';
  const eyebrow = revert ? 'DESFAZENDO A TRANSFORMAÇÃO' : 'WINDOWS GLASS';
  const icoName = revert ? 'rotate' : 'sparkles';
  const staticMode = reduced();
  return `<section class="glass-busy${revert ? ' is-revert' : ''}${staticMode ? ' is-static' : ''}" role="status" aria-live="polite" style="--n:${total}">
    <div class="gb-bloom" aria-hidden="true"></div>
    <div class="gb-beam" aria-hidden="true"></div>
    <div class="gb-core" aria-hidden="true">
      <span class="gb-halo h1"></span>
      <span class="gb-halo h2"></span>
      <span class="gb-halo h3"></span>
      <span class="gb-ring"></span>
      <span class="gb-prism">
        <span class="gb-prism-shine"></span>
        <span class="gb-prism-glyph">${icon(icoName, 44)}</span>
      </span>
      <span class="gb-orbit o1"><i></i></span>
      <span class="gb-orbit o2"><i></i></span>
      <span class="gb-orbit o3"><i></i></span>
    </div>
    <div class="gb-panel">
      <span class="gb-eyebrow">${eyebrow}</span>
      <strong class="gb-title">${title}</strong>
      <span class="gb-step" id="glass-busy-step">${escapeHtml(steps[0])}</span>
      <div class="gb-progress">
        <div class="gb-bar" id="glass-busy-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i style="width:${staticMode ? 100 : Math.round(100 / total)}%"></i></div>
        <span class="gb-pct" id="glass-busy-pct">${staticMode ? '' : `${Math.round(100 / total)}%`}</span>
      </div>
      <ol class="gb-steps" id="glass-busy-steps">
        ${steps.map((s, i) => `<li class="gb-item${staticMode ? ' is-done' : (i === 0 ? ' is-current' : '')}" data-step="${i}">
          <span class="gb-dot">${icon('check', 11)}</span>
          <span class="gb-item-txt">${escapeHtml(s)}</span>
        </li>`).join('')}
      </ol>
      <span class="gb-hint">${icon('shieldCheck', 13)} Não feche o painel — isso leva só alguns segundos.</span>
    </div>
  </section>`;
}

function applyHtml() {
  return `<section class="glass-cta-zone">
    <div class="glass-cta-aura" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    ${ctaHtml({ id: 'glass-apply' })}
  </section>`;
}

function activeHtml() {
  const s = gs.status || {};
  const when = s.applied_at ? formatDateBR(s.applied_at) : '';
  const steps = Array.isArray(s.steps) ? s.steps : [];
  const warns = Array.isArray(s.warnings) ? s.warnings : [];
  const confirm = gs.confirmRevert;
  return `<section class="glass-cta-zone is-active">
    <div class="glass-active-head">
      <span class="glass-live-pill"><i></i> Windows Glass ativo</span>
      <h2>Seu Windows está mais bonito e otimizado</h2>
      <p>${when ? `Ativado em ${escapeHtml(when)}. ` : ''}Barra de vidro: <b>${s.taskbar_mode === false ? 'desligada' : 'centralizada no meio da tela'}</b> · Explorador: <b>translúcido em azul</b> · Wallpaper: <b>${escapeHtml(s.wallpaper_title || 'Windows Glass')} 4K</b>.</p>
    </div>
    <div class="glass-cta-aura is-revert" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    ${ctaHtml({ id: 'glass-revert', revert: true, confirm })}
    <p class="glass-cta-note">${icon('shieldCheck', 14)}<span>Reversão completa: o painel guardou o estado original antes de qualquer alteração.</span></p>
    ${steps.length || warns.length ? `<div class="glass-done-grid">
      ${steps.length ? `<div class="card glass-done-card">
        <strong>${icon('checkCircle', 16)} O que o Windows Glass fez</strong>
        <ul>${steps.map((t) => `<li>${icon('check', 12)}<span>${escapeHtml(t)}</span></li>`).join('')}</ul>
      </div>` : ''}
      ${warns.length ? `<div class="card glass-done-card is-warn">
        <strong>${icon('info', 16)} Observações</strong>
        <ul>${warns.map((t) => `<li>${icon('info', 12)}<span>${escapeHtml(t)}</span></li>`).join('')}</ul>
      </div>` : ''}
    </div>` : ''}
  </section>`;
}

function mainHtml() {
  if (gs.busy) return busyHtml();
  if (gs.loading && !gs.status) {
    return '<div class="loading-state"><span class="spinner"></span> Verificando o Windows…</div>';
  }
  if (gs.error && !gs.status) {
    return `<div class="empty-state card glass-empty">
      <span class="e-ico">${icon('alert', 26)}</span>
      <strong>Não foi possível verificar o Windows Glass</strong>
      <p>${escapeHtml(gs.error)}</p>
      <button class="btn btn-soft" type="button" data-glass-retry>${icon('refresh', 14)} Tentar de novo</button>
    </div>`;
  }
  return isActive() ? activeHtml() : applyHtml();
}

function shotsHtml() {
  const list = shots();
  return `<div class="glass-shots-head">
      <h2 class="glass-sec-title">${icon('eye', 20)} Veja como o seu Windows vai ficar</h2>
    </div>
    <div class="g3d" id="glass-g3d">
      <div class="g3d-glow" aria-hidden="true"><i></i><i></i></div>
      <div class="g3d-stage" id="glass-g3d-stage" tabindex="0" role="group" aria-roledescription="carrossel 3D" aria-label="Prévias do Windows Glass em 3D. Use as setas esquerda e direita para girar e Enter para ampliar.">
        ${list.map((item, i) => `<button class="g3d-card" type="button" data-shot="${i}" aria-label="Prévia: ${escapeHtml(item.title)}. ${escapeHtml(item.desc)}">
          <span class="gp-art">
            <img src="${escapeHtml(item.src)}" alt="${escapeHtml(item.title)} — ${escapeHtml(item.desc)}" loading="lazy" draggable="false">
            <span class="gp-gloss" aria-hidden="true"></span>
            <span class="gp-sheen" aria-hidden="true"></span>
            <span class="gp-zoom" aria-hidden="true">${icon('search', 14)} Ampliar</span>
          </span>
          <span class="gp-cap">
            <strong>${escapeHtml(item.title)}</strong>
            <span>${escapeHtml(item.desc)}</span>
          </span>
        </button>`).join('')}
      </div>
      <button class="g3d-nav g3d-prev" type="button" data-g3d-step="-1" aria-label="Foto anterior">${icon('chevronLeft', 24)}</button>
      <button class="g3d-nav g3d-next" type="button" data-g3d-step="1" aria-label="Próxima foto">${icon('chevronRight', 24)}</button>
      <div class="g3d-dots" role="tablist" aria-label="Escolher foto">
        ${list.map((item, i) => `<button class="g3d-dot" type="button" role="tab" data-g3d-dot="${i}" aria-label="${escapeHtml(item.title)}"></button>`).join('')}
      </div>
    </div>`;
}

// ------------------------------------------------------------- carrossel 3D
function offsetStyle(off) {
  const abs = Math.abs(off);
  const sign = off < 0 ? -1 : 1;
  const compact = typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 760px)').matches;
  const table = compact
    ? [
        { x: 0, z: 0, ry: 0, sc: 1, op: 1, br: 1 },
        { x: 30, z: -120, ry: 26, sc: 0.9, op: 0.78, br: 0.86 },
        { x: 47, z: -260, ry: 36, sc: 0.8, op: 0.34, br: 0.7 },
        { x: 55, z: -360, ry: 42, sc: 0.72, op: 0, br: 0.6 },
      ]
    : [
        { x: 0, z: 0, ry: 0, sc: 1, op: 1, br: 1 },
        { x: 46, z: -130, ry: 33, sc: 0.9, op: 0.86, br: 0.86 },
        { x: 73, z: -300, ry: 45, sc: 0.8, op: 0.42, br: 0.7 },
        { x: 86, z: -430, ry: 52, sc: 0.72, op: 0, br: 0.6 },
      ];
  if (abs === 0) return table[0];
  const cfg = table[Math.min(abs, table.length - 1)];
  return { x: sign * cfg.x, z: cfg.z, ry: sign * cfg.ry, sc: cfg.sc, op: cfg.op, br: cfg.br };
}

function applyG3dLayout() {
  if (!shotsEl) return;
  const cards = Array.from(shotsEl.querySelectorAll('.g3d-card'));
  const n = cards.length;
  if (!n) return;
  gs.card = ((gs.card % n) + n) % n;
  const dots = shotsEl.querySelectorAll('.g3d-dot');
  cards.forEach((card, i) => {
    let off = i - gs.card;
    if (off > n / 2) off -= n;
    if (off < -n / 2) off += n;
    const abs = Math.abs(off);
    const o = offsetStyle(off);
    card.style.setProperty('--x', `${o.x}%`);
    card.style.setProperty('--z', `${o.z}px`);
    card.style.setProperty('--ry', `${o.ry}deg`);
    card.style.setProperty('--sc', o.sc.toFixed(3));
    card.style.setProperty('--op', o.op.toFixed(2));
    card.style.setProperty('--br', o.br.toFixed(2));
    card.style.zIndex = String(20 - abs);
    card.classList.toggle('is-active', off === 0);
    card.classList.toggle('is-side', abs === 1);
    card.classList.toggle('is-far', abs > 1);
    card.setAttribute('aria-current', off === 0 ? 'true' : 'false');
    card.tabIndex = (reduced() || off === 0) ? 0 : -1;
  });
  dots.forEach((dot, i) => {
    const on = i === gs.card;
    dot.classList.toggle('is-active', on);
    dot.setAttribute('aria-selected', on ? 'true' : 'false');
    dot.tabIndex = on ? 0 : -1;
  });
}

function g3dCanAuto() {
  return gs.alive && !reduced() && !gs.g3dHover && !gs.g3dFocus && !(gs.drag && gs.drag.active)
    && !(lightEl && !lightEl.hidden) && !document.hidden && shots().length > 1;
}

function restartG3dTimer() {
  stopG3dTimer();
  if (!g3dCanAuto()) return;
  gs.g3dTimer = setInterval(() => {
    if (!gs.alive) return;
    if (!g3dCanAuto()) return;
    if (gs.drag && gs.drag.active) return;
    goCard(gs.card + 1, false);
  }, G3D_INTERVAL);
}

function goCard(index, user = true) {
  const n = shots().length;
  if (!n) return;
  const next = ((index % n) + n) % n;
  const changed = next !== gs.card;
  gs.card = next;
  applyG3dLayout();
  if (user && changed && typeof sfx.tick === 'function') sfx.tick();
  if (user) restartG3dTimer();
}

function stepG3d(dir) {
  goCard(gs.card + dir, true);
}

// ---------------------------------------------------------------- renderização
function busyProgress(staticMode = false) {
  const revert = gs.busy === 'revert';
  const steps = revert ? REVERT_STEPS : BUSY_STEPS;
  const total = steps.length;
  const idx = Math.min(gs.busyStep, total - 1);
  const pct = staticMode ? 100 : Math.round(((idx + 1) / total) * 100);
  const items = rootEl ? rootEl.querySelectorAll('.gb-item') : [];
  items.forEach((li, i) => {
    li.classList.toggle('is-done', staticMode || i < idx);
    li.classList.toggle('is-current', !staticMode && i === idx);
  });
  const bar = $('#glass-busy-bar');
  if (bar) {
    bar.setAttribute('aria-valuenow', String(pct));
    const fill = bar.querySelector('i');
    if (fill) fill.style.width = `${pct}%`;
  }
  const pctEl = $('#glass-busy-pct');
  if (pctEl) pctEl.textContent = staticMode ? '' : `${pct}%`;
}

function startBusyTimer() {
  if (gs.busyTimer) {
    clearInterval(gs.busyTimer);
    gs.busyTimer = 0;
  }
  if (!gs.busy || reduced()) return;
  const steps = gs.busy === 'revert' ? REVERT_STEPS : BUSY_STEPS;
  gs.busyTimer = setInterval(() => {
    if (!gs.alive || !gs.busy) return;
    if (gs.busyStep >= steps.length - 1) return;
    gs.busyStep += 1;
    busyProgress();
    const el = $('#glass-busy-step');
    if (el) {
      el.textContent = steps[gs.busyStep];
      el.classList.remove('is-swap');
      void el.offsetWidth;
      el.classList.add('is-swap');
    }
  }, 900);
}

function startCycle() {
  if (gs.cycleTimer) {
    clearInterval(gs.cycleTimer);
    gs.cycleTimer = 0;
  }
  if (!gs.alive || gs.busy || isActive() || reduced()) return;
  gs.cycleTimer = setInterval(() => {
    if (!gs.alive || gs.busy || isActive() || reduced()) return;
    const el = $('#glass-cta-sub');
    if (!el) return;
    gs.cycleIndex = (gs.cycleIndex + 1) % CYCLE_TEXTS.length;
    el.textContent = CYCLE_TEXTS[gs.cycleIndex];
    el.classList.remove('is-swap');
    void el.offsetWidth;
    el.classList.add('is-swap');
  }, 3200);
}

function renderMain() {
  if (!gs.alive) return;
  gs.ctaHover = null;
  if (mainEl) mainEl.innerHTML = mainHtml();
  if (gs.busy) {
    gs.busyStep = Math.min(gs.busyStep, (gs.busy === 'revert' ? REVERT_STEPS : BUSY_STEPS).length - 1);
    if (reduced()) {
      gs.busyStep = 0;
      busyProgress(true);
    } else {
      busyProgress();
      startBusyTimer();
    }
  } else {
    startCycle();
  }
}

function renderShots(force = false) {
  if (!gs.alive || !shotsEl) return;
  const list = shots();
  const key = list.map((p) => `${p.src}|${p.title}`).join('||');
  if (!force && key === gs.shotsKey) return;
  gs.shotsKey = key;
  shotsEl.innerHTML = shotsHtml();
  gs.card = Math.min(gs.card, Math.max(0, list.length - 1));
  applyG3dLayout();
  restartG3dTimer();
}

function openShot(index) {
  const list = shots();
  const item = list[index];
  if (!item || !lightEl) return;
  gs.shot = index;
  if (index !== gs.card && !reduced()) {
    gs.card = index;
    applyG3dLayout();
  }
  const img = lightEl.querySelector('#glb-img');
  const title = lightEl.querySelector('#glb-title');
  const desc = lightEl.querySelector('#glb-desc');
  if (img) {
    img.src = item.src;
    img.alt = `${item.title} — ${item.desc}`;
  }
  if (title) title.textContent = item.title;
  if (desc) desc.textContent = item.desc;
  lightEl.hidden = false;
  lightEl.classList.remove('is-open');
  void lightEl.offsetWidth;
  lightEl.classList.add('is-open');
  stopG3dTimer();
  sfx.select();
}

function closeShot() {
  if (!lightEl || lightEl.hidden) return;
  lightEl.classList.remove('is-open');
  lightEl.hidden = true;
  gs.shot = -1;
  restartG3dTimer();
}

function doneFlash() {
  if (!gs.alive || !rootEl || reduced()) return;
  const old = rootEl.querySelector('.glass-done-flash');
  if (old) old.remove();
  const el = document.createElement('div');
  el.className = 'glass-done-flash';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<i class="df-ring r1"></i><i class="df-ring r2"></i><i class="df-ring r3"></i><span class="df-badge">${icon('check', 38)}</span>`;
  rootEl.appendChild(el);
  gs.flashTimer = setTimeout(() => {
    gs.flashTimer = 0;
    try { el.remove(); } catch (err) { /* já removido */ }
  }, 1800);
}

// ------------------------------------------------------------------- backend
async function loadStatus(initial = false) {
  if (initial || !gs.status) {
    gs.loading = true;
    if (!gs.status) renderMain();
  }
  try {
    const res = await call('glass.status');
    if (!gs.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível verificar o Windows Glass.');
    gs.status = res;
    gs.error = '';
  } catch (err) {
    if (!gs.alive) return;
    gs.error = (err && err.message) || 'Não foi possível verificar o Windows Glass.';
  } finally {
    if (gs.alive) {
      gs.loading = false;
      renderMain();
      renderShots();
    }
  }
}

async function applyGlass() {
  if (gs.busy || gs.loading || isActive()) return;
  clearConfirm();
  gs.busy = 'apply';
  gs.busyStep = 0;
  gs.error = '';
  sfx.apply();
  renderMain();
  try {
    const res = await call('glass.apply');
    if (!gs.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível ativar o Windows Glass.');
    if (res.state) {
      store.state = res.state;
      try { applyAppearance(); } catch (err) { /* visual do painel apenas */ }
    }
    gs.busy = '';
    if (res.status) {
      gs.status = {
        ...res.status,
        steps: Array.isArray(res.status.steps) && res.status.steps.length ? res.status.steps : (Array.isArray(res.steps) ? res.steps : []),
        warnings: Array.isArray(res.status.warnings) && res.status.warnings.length ? res.status.warnings : (Array.isArray(res.warnings) ? res.warnings : []),
      };
      gs.error = '';
      renderMain();
      renderShots();
    } else {
      renderMain();
      loadStatus(false);
    }
    doneFlash();
    sfx.success();
    toast(res.message || 'Windows Glass ativado com sucesso!', 'ok', 'sparkles', 4400);
  } catch (err) {
    if (!gs.alive) return;
    gs.busy = '';
    const msg = (err && err.message) || 'Não foi possível ativar o Windows Glass.';
    gs.error = '';
    sfx.error();
    toast(msg, 'err', 'alert', 5600);
    // Relê o estado real: se algo ficou pendente, o botão de reverter aparece.
    loadStatus(true);
  }
}

async function revertGlass() {
  if (gs.busy || gs.loading || !isActive()) return;
  if (!gs.confirmRevert) {
    gs.confirmRevert = true;
    sfx.tick();
    renderMain();
    gs.confirmTimer = setTimeout(() => {
      gs.confirmTimer = 0;
      if (!gs.alive) return;
      gs.confirmRevert = false;
      if (!gs.busy && isActive()) renderMain();
    }, 5000);
    return;
  }
  clearConfirm();
  gs.busy = 'revert';
  gs.busyStep = 0;
  gs.error = '';
  sfx.apply();
  renderMain();
  try {
    const res = await call('glass.revert');
    if (!gs.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível reverter o Windows Glass.');
    if (res.state) {
      store.state = res.state;
      try { applyAppearance(); } catch (err) { /* visual do painel apenas */ }
    }
    gs.busy = '';
    if (res.status) {
      gs.status = res.status;
      gs.error = '';
      renderMain();
      renderShots();
    } else {
      renderMain();
      loadStatus(false);
    }
    doneFlash();
    sfx.success();
    toast(res.message || 'Windows Glass revertido. O Windows voltou ao estado anterior.', 'ok', 'rotate', 4400);
  } catch (err) {
    if (!gs.alive) return;
    gs.busy = '';
    const msg = (err && err.message) || 'Não foi possível reverter o Windows Glass.';
    sfx.error();
    toast(msg, 'err', 'alert', 6000);
    loadStatus(true);
  }
}

// ---------------------------------------------------------------------- vista
function heroHtml() {
  return `<header class="glass-hero">
    <div class="glass-hero-bloom" aria-hidden="true"></div>
    <div class="glass-hero-glow" aria-hidden="true"></div>
    <div class="glass-hero-copy">
      <h1 class="glass-title" aria-label="Windows Glass">
        <span class="gt-row gt-row-a" aria-hidden="true">${letters('WINDOWS')}</span>
        <span class="gt-row gt-row-b" aria-hidden="true">${letters('GLASS')}</span>
      </h1>
      <p class="glass-tagline">Deixa o seu Windows <b>mais bonito e otimizado</b> e <b>totalmente reversível</b>.</p>
    </div>
  </header>`;
}

function resetCtaHover() {
  const el = gs.ctaHover;
  gs.ctaHover = null;
  if (!el) return;
  el.style.removeProperty('--mx');
  el.style.removeProperty('--my');
  el.style.removeProperty('--rx');
  el.style.removeProperty('--ry');
}

export function renderGlass(root) {
  clearTimers();
  gs.alive = true;
  gs.status = null;
  gs.loading = false;
  gs.error = '';
  gs.busy = '';
  gs.confirmRevert = false;
  gs.shotsKey = '';
  gs.shot = -1;
  gs.card = 0;
  gs.g3dHover = false;
  gs.g3dFocus = false;
  gs.g3dDragging = false;
  gs.drag = null;
  gs.suppressClickUntil = 0;
  gs.cycleIndex = 0;

  root.innerHTML = `<div class="page glass-page">
    <div id="glass-root" class="glass-shell">
      ${heroHtml()}
      <div id="glass-main" class="glass-main"></div>
      <section class="glass-shots" id="glass-shots" aria-label="Prévias do Windows Glass"></section>
      <div class="glass-lightbox" id="glass-lightbox" hidden role="dialog" aria-modal="true" aria-label="Prévia ampliada do Windows Glass">
        <button class="glb-backdrop" type="button" data-glass-close aria-label="Fechar prévia"></button>
        <figure class="glb-card">
          <img id="glb-img" src="" alt="">
          <figcaption>
            <strong id="glb-title"></strong>
            <span id="glb-desc"></span>
            <em>Prévia ilustrativa do resultado no Windows Glass</em>
          </figcaption>
          <button class="glb-x" type="button" data-glass-close aria-label="Fechar">${icon('x', 18)}</button>
        </figure>
      </div>
    </div>
  </div>`;

  rootEl = root.querySelector('#glass-root');
  mainEl = root.querySelector('#glass-main');
  shotsEl = root.querySelector('#glass-shots');
  lightEl = root.querySelector('#glass-lightbox');

  if (rootEl) {
    rootEl.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button');
      if (!btn || !rootEl.contains(btn)) return;
      if (btn.id === 'glass-apply') { applyGlass(); return; }
      if (btn.id === 'glass-revert') { revertGlass(); return; }
      if (btn.hasAttribute('data-glass-retry')) { gs.error = ''; gs.status = null; renderMain(); loadStatus(true); return; }
      if (btn.hasAttribute('data-glass-close')) { closeShot(); return; }
      const stepBtn = btn.closest('[data-g3d-step]');
      if (stepBtn) { stepG3d(Number(stepBtn.dataset.g3dStep) || 1); return; }
      const dot = btn.closest('[data-g3d-dot]');
      if (dot) { goCard(Number(dot.dataset.g3dDot) || 0); return; }
      const card = btn.closest('.g3d-card');
      if (card) {
        if (performance.now() < gs.suppressClickUntil) return;
        const idx = Number(card.dataset.shot) || 0;
        if (reduced() || idx === gs.card) openShot(idx);
        else goCard(idx);
        return;
      }
      if (btn.classList.contains('glb-backdrop')) closeShot();
    });

    // Brilho especular e inclinação 3D do botão gigante seguindo o cursor.
    rootEl.addEventListener('pointermove', (ev) => {
      if (ev.pointerType === 'touch' || reduced()) return;
      const cta = ev.target.closest ? ev.target.closest('.glass-cta:not(:disabled)') : null;
      if (gs.ctaHover && gs.ctaHover !== cta) resetCtaHover();
      if (!cta) return;
      gs.ctaHover = cta;
      const r = cta.getBoundingClientRect();
      const px = Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width)));
      const py = Math.max(0, Math.min(1, (ev.clientY - r.top) / Math.max(1, r.height)));
      cta.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
      cta.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
      cta.style.setProperty('--rx', `${((0.5 - py) * 5).toFixed(2)}deg`);
      cta.style.setProperty('--ry', `${((px - 0.5) * 6).toFixed(2)}deg`);
    });
    rootEl.addEventListener('pointerleave', resetCtaHover);

    // Arrastar/soltar (mouse, toque ou caneta) para girar o carrossel 3D.
    rootEl.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      const stage = ev.target.closest ? ev.target.closest('#glass-g3d-stage') : null;
      if (!stage) return;
      gs.drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, active: false, stage };
      try { stage.setPointerCapture(ev.pointerId); } catch (err) { /* sem captura: segue com eventos normais */ }
    });
    rootEl.addEventListener('pointermove', (ev) => {
      const d = gs.drag;
      if (!d || ev.pointerId !== d.id) return;
      const dx = ev.clientX - d.x;
      const dy = ev.clientY - d.y;
      if (!d.active) {
        if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy)) return;
        d.active = true;
        d.moved = 0;
        gs.g3dDragging = true;
        d.stage.classList.add('is-dragging');
        stopG3dTimer();
      }
      d.moved = dx;
    });
    const endDrag = (ev) => {
      const d = gs.drag;
      if (!d || ev.pointerId !== d.id) return;
      gs.drag = null;
      gs.g3dDragging = false;
      if (ev.pointerType && ev.pointerType !== 'mouse') gs.g3dHover = false;
      d.stage.classList.remove('is-dragging');
      if (d.active) {
        const dx = ev.type === 'pointercancel' ? 0 : (ev.clientX - d.x);
        if (Math.abs(dx) > 38) {
          gs.suppressClickUntil = performance.now() + 280;
          stepG3d(dx < 0 ? 1 : -1);
        }
        restartG3dTimer();
      }
    };
    rootEl.addEventListener('pointerup', endDrag);
    rootEl.addEventListener('pointercancel', endDrag);

    // Teclado no palco 3D.
    rootEl.addEventListener('keydown', (ev) => {
      const stage = ev.target.closest ? ev.target.closest('#glass-g3d-stage') : null;
      if (!stage) return;
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); stepG3d(-1); }
      else if (ev.key === 'ArrowRight') { ev.preventDefault(); stepG3d(1); }
      else if (ev.key === 'Enter' && ev.target === stage) { ev.preventDefault(); openShot(gs.card); }
    });

    // Prévia que não carregar (arquivo ausente) some sem deixar imagem quebrada.
    rootEl.addEventListener('error', (ev) => {
      const img = ev.target;
      if (img && img.tagName === 'IMG' && img.closest('.g3d-card')) {
        const card = img.closest('.g3d-card');
        if (card) card.classList.add('is-broken');
      }
    }, true);
  }

  if (shotsEl) {
    shotsEl.addEventListener('pointerenter', () => { gs.g3dHover = true; stopG3dTimer(); });
    shotsEl.addEventListener('pointerleave', () => { gs.g3dHover = false; restartG3dTimer(); });
    shotsEl.addEventListener('focusin', () => { gs.g3dFocus = true; stopG3dTimer(); });
    shotsEl.addEventListener('focusout', () => {
      gs.g3dFocus = false;
      setTimeout(() => {
        if (!gs.alive || !shotsEl) return;
        if (shotsEl.contains(document.activeElement)) return;
        restartG3dTimer();
      }, 0);
    });
  }

  gs.loading = true;
  renderMain();
  renderShots(true);
  loadStatus(true);

  gs.onKey = (ev) => {
    if (lightEl && !lightEl.hidden) {
      if (ev.key === 'Escape') {
        closeShot();
        ev.stopPropagation();
      } else if (ev.key === 'ArrowLeft') {
        ev.preventDefault();
        openShot(((gs.shot - 1) % shots().length + shots().length) % shots().length);
      } else if (ev.key === 'ArrowRight') {
        ev.preventDefault();
        openShot((gs.shot + 1) % shots().length);
      }
    }
  };
  document.addEventListener('keydown', gs.onKey);

  gs.onResize = () => {
    if (gs.resizeRaf) cancelAnimationFrame(gs.resizeRaf);
    gs.resizeRaf = requestAnimationFrame(() => {
      gs.resizeRaf = 0;
      if (gs.alive) applyG3dLayout();
    });
  };
  window.addEventListener('resize', gs.onResize);
}

export function destroyGlass() {
  gs.alive = false;
  clearTimers();
  if (gs.onKey) {
    document.removeEventListener('keydown', gs.onKey);
    gs.onKey = null;
  }
  if (gs.onResize) {
    window.removeEventListener('resize', gs.onResize);
    gs.onResize = null;
  }
  if (gs.resizeRaf) {
    cancelAnimationFrame(gs.resizeRaf);
    gs.resizeRaf = 0;
  }
  gs.drag = null;
  gs.g3dHover = false;
  gs.g3dFocus = false;
  gs.ctaHover = null;
  rootEl = null;
  mainEl = null;
  shotsEl = null;
  lightEl = null;
}
