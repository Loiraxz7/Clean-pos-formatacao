// Página Início: hero com roleta 3D de wallpapers (sorteia todos os wallpapers
// da galeria), acesso rápido em teclas 3D e vitrine de destaques. Sem prévia
// gigante, sem métricas, sem nomes em cartões, sem "dicas" e sem Downloads.
import { store, escapeHtml } from '../store.js';
import { icon } from '../icons.js';
import { sfx } from '../sfx.js';
import { navigate } from '../ui.js';

const QUICK_TILES = [
  { go: 'explore', ico: 'image', title: 'Explorar wallpapers', featured: true },
  { go: 'optimize', ico: 'sparkles', title: 'Otimização Pós Formatação' },
  { go: 'personalize', ico: 'wand', title: 'Personalizar' },
  { go: 'improve', ico: 'rocket', title: 'Melhorar' },
  { go: 'monitors', ico: 'monitor', title: 'Monitores' },
  { go: 'drivers', ico: 'download', title: 'Baixar Driver' },
  { go: 'settings', ico: 'settings', title: 'Ajustes' },
];

// Posições no palco (0 = frente, ±1 = laterais visíveis, ±2 = atrás escondido).
// O ciclo automático anda uma casa por vez; a carta que cruza o fundo recebe
// um novo wallpaper sorteado da roleta, então todos passam pela frente.
const HERO_SLOTS = [0, 1, 2, -2, -1];
const HERO_COUNT = 5;
const HERO_INTERVAL = 4400;
const HERO_RECENT_MAX = 70;

let heroAutoTimer = 0;
let heroAutoPaused = false;
let heroBag = [];
let heroRecent = [];

// Fila 3D de "Destaques": sorteio aleatório próprio (sem repetir os visíveis).
// Os cards ficam parados; a animação 3D acontece só no hover. A cada abertura
// da Home o sorteio continua de onde parou, então nunca é sempre o mesmo conjunto.
const HL_RECENT_MAX = 80;
let hlResizeObs = null;
let hlBag = [];
let hlRecent = [];

function shuffleList(list) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function heroPool() {
  const raw = (store.wallpapers && store.wallpapers.items) || [];
  const seen = new Set();
  const pool = [];
  raw.forEach((w) => {
    if (!w || !w.url || !w.id || seen.has(w.id)) return;
    seen.add(w.id);
    pool.push(w);
  });
  return pool;
}

// Sorteia o próximo wallpaper da roleta: embaralha todos os wallpapers da
// galeria e só repete quando o monte acaba, evitando os que já estão na tela
// (e, quando dá, os últimos que acabaram de aparecer).
function drawHeroWallpaper(exclude) {
  const pool = heroPool();
  if (!pool.length) return null;
  const byId = new Map(pool.map((w) => [w.id, w]));
  for (let tries = 0; tries < pool.length * 2 + 4; tries += 1) {
    if (!heroBag.length) {
      let ids = pool.map((w) => w.id).filter((id) => !exclude.has(id));
      const fresh = ids.filter((id) => !heroRecent.includes(id));
      if (fresh.length >= HERO_COUNT) ids = fresh;
      heroBag = shuffleList(ids);
    }
    const id = heroBag.pop();
    if (!id || exclude.has(id)) continue;
    const w = byId.get(id);
    if (!w) continue;
    heroRecent.push(id);
    if (heroRecent.length > HERO_RECENT_MAX) heroRecent.shift();
    return w;
  }
  const alt = pool.find((w) => !exclude.has(w.id));
  return alt || pool[0];
}

function initialHeroItems() {
  const picked = [];
  const exclude = new Set();
  for (let i = 0; i < HERO_COUNT; i += 1) {
    const w = drawHeroWallpaper(exclude);
    if (!w) break;
    picked.push(w);
    exclude.add(w.id);
  }
  return picked;
}

function quickTile(t, index) {
  return `
    <button class="quick-tile${t.featured ? ' is-featured' : ''}" type="button" data-go="${t.go}" style="--i:${index}">
      <span class="qt-aura" aria-hidden="true"></span>
      ${t.featured ? `<span class="qt-orb" aria-hidden="true"></span>
      <span class="qt-ring" aria-hidden="true"></span>
      <i class="qt-spark s1" aria-hidden="true"></i>
      <i class="qt-spark s2" aria-hidden="true"></i>` : ''}
      <span class="qt-ico">${icon(t.ico, t.featured ? 24 : 19)}</span>
      <span class="qt-body">
        <span class="qt-title">${t.title}</span>
      </span>
      <span class="qt-arrow">${icon('arrowRight', 15)}</span>
    </button>`;
}

// Sorteia um wallpaper aleatório para a fila de destaques, evitando repetir
// os que já estão na tela e os últimos sorteados até o monte acabar.
function drawHighlightWallpaper(exclude) {
  const pool = heroPool();
  if (!pool.length) return null;
  const byId = new Map(pool.map((w) => [w.id, w]));
  for (let tries = 0; tries < pool.length * 2 + 4; tries += 1) {
    if (!hlBag.length) {
      let ids = pool.map((w) => w.id).filter((id) => !exclude.has(id));
      if (!ids.length) ids = pool.map((w) => w.id);
      const fresh = ids.filter((id) => !hlRecent.includes(id));
      hlBag = shuffleList(fresh.length ? fresh : ids);
    }
    const id = hlBag.pop();
    if (!id || exclude.has(id)) continue;
    const w = byId.get(id);
    if (!w) continue;
    hlRecent.push(id);
    if (hlRecent.length > HL_RECENT_MAX) hlRecent.shift();
    return w;
  }
  return pool.find((w) => !exclude.has(w.id)) || pool[0];
}

function highlightItems(count) {
  const picked = [];
  const exclude = new Set();
  for (let i = 0; i < count; i += 1) {
    const w = drawHighlightWallpaper(exclude);
    if (!w || exclude.has(w.id)) break;
    picked.push(w);
    exclude.add(w.id);
  }
  return picked;
}

// Título 3D em CSS (extrusão real em camadas + face com gradiente/brilho).
function hcDepthHtml(text, { layers, step, start = 56, dec = 3, min = 20 }) {
  return Array.from({ length: layers }, (_, i) => {
    const z = (i + 1) * step;
    const pct = Math.max(min, start - i * dec);
    return `<span class="hc-depth" style="--dz:${z.toFixed(1)}px;--ds:${(1 + z / 900).toFixed(4)};color:color-mix(in srgb, var(--accent) ${pct}%, #07070c)">${text}</span>`;
  }).join('');
}

function heroDeckHtml(items) {
  if (!items.length) return '';
  const cards = items.map((w, i) => {
    const pos = HERO_SLOTS[i] == null ? 2 : HERO_SLOTS[i];
    return `
    <div class="hero-slot" data-idx="${i}" data-pos="${pos}" style="--i:${i}">
      <div class="hero-bob">
        <button class="hero-card" type="button" data-wp="${escapeHtml(w.id)}" aria-label="Abrir ${escapeHtml(w.title || 'wallpaper')} no Explorar" tabindex="${pos === 0 ? 0 : -1}">
          <img src="${escapeHtml(w.thumb || w.url)}" alt="" draggable="false" decoding="async">
          <span class="hero-card-sheen" aria-hidden="true"></span>
          <span class="hero-card-edge" aria-hidden="true"></span>
          <span class="hero-card-open" aria-hidden="true">${icon(pos === 0 ? 'external' : (pos === -1 ? 'chevronLeft' : 'chevronRight'), 14)}</span>
        </button>
      </div>
    </div>`;
  }).join('');
  const dots = items.map((w, i) => `<button class="hero-dot${HERO_SLOTS[i] === 0 ? ' is-on' : ''}" type="button" data-hero-dot="${i}" role="tab" aria-selected="${HERO_SLOTS[i] === 0}" aria-label="Trazer wallpaper ${i + 1} para a frente" tabindex="${HERO_SLOTS[i] === 0 ? 0 : -1}"></button>`).join('');
  return `
    <div class="hero-deck">
      <span class="hero-orb" aria-hidden="true"></span>
      <span class="hero-spot" aria-hidden="true"></span>
      <span class="hero-floor" aria-hidden="true"></span>
      <span class="hero-sparks" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>
      <div class="hero-stage">
        <div class="hero-fan" id="hero-fan">${cards}</div>
      </div>
      <div class="hero-dots" role="tablist" aria-label="Roleta de wallpapers">${dots}</div>
    </div>`;
}

function highlightCardInner(w) {
  const favs = Array.isArray(store.state && store.state.favorites) ? store.state.favorites : [];
  const fav = favs.includes(w.id);
  const inUse = store.state && store.state.current_wallpaper === w.id;
  return `
      <span class="hl-thumb">
        <img src="${escapeHtml(w.thumb || w.url)}" alt="" draggable="false" decoding="async">
        <span class="hl-shade"></span>
        <span class="hl-edge" aria-hidden="true"></span>
        ${inUse ? `<span class="hl-use">${icon('check', 11)} Em uso</span>` : ''}
        ${fav ? `<span class="hl-fav">${icon('heartFilled', 12)}</span>` : ''}
        <span class="hl-open">${icon('arrowRight', 16)}</span>
      </span>`;
}

function highlightCard(w, index) {
  return `
    <button class="hl-card" type="button" data-wp="${escapeHtml(w.id)}" style="--i:${index}" aria-label="Abrir ${escapeHtml(w.title || 'wallpaper')} no Explorar">
      ${highlightCardInner(w)}
    </button>`;
}


function stopHighlightRail() {
  if (hlResizeObs) {
    try { hlResizeObs.disconnect(); } catch (err) { /* ok */ }
    hlResizeObs = null;
  }
}

// Fila reta em CSS 3D (parada): os cards ficam alinhados na horizontal e só
// reagem ao passar o cursor por cima (levantam em profundidade + brilho).
// O sorteio é aleatório a cada renderização da Home, sem repetir os visíveis.
function initHighlightRail(root) {
  const rail = root.querySelector('.hl-rail');
  const track = root.querySelector('.hl-track');
  if (!rail || !track) return;
  const cards = [...track.querySelectorAll('.hl-card')];
  if (!cards.length) return;

  const measure = () => {
    const cs = getComputedStyle(track);
    const parsed = parseFloat(cs.columnGap || cs.gap);
    const gap = Number.isFinite(parsed) ? parsed : 14;
    const cw = cards[0].offsetWidth || 236;
    const slot = cw + gap;
    const railW = rail.clientWidth || 0;
    const need = Math.max(4, Math.ceil(railW / slot) + 3);
    while (cards.length < need) {
      const exclude = new Set(cards.map((c) => c.dataset.wp));
      const w = drawHighlightWallpaper(exclude);
      if (!w) break;
      const tmp = document.createElement('div');
      tmp.innerHTML = highlightCard(w, cards.length).trim();
      const el = tmp.firstElementChild;
      if (!el) break;
      track.appendChild(el);
      cards.push(el);
    }
  };

  measure();
  if (window.ResizeObserver) {
    hlResizeObs = new ResizeObserver(() => measure());
    hlResizeObs.observe(rail);
  } else {
    window.addEventListener('resize', measure);
  }
}

export function renderHome(root) {
  clearInterval(heroAutoTimer);
  heroAutoTimer = 0;
  heroAutoPaused = false;
  stopHighlightRail();

  const sys = store.system || {};
  const osName = (sys.os && sys.os.label) || 'Windows';
  const heroTitle = '+500 wallpapers';
  const heroDepth = hcDepthHtml(heroTitle, { layers: 12, step: 2.8, start: 56, dec: 3, min: 20 });
  const hlTitle = 'Destaques para você';
  const hlDepth = hcDepthHtml(hlTitle, { layers: 9, step: 1.5, start: 54, dec: 4, min: 22 });
  const highlights = highlightItems(4);
  const stageItems = initialHeroItems();

  root.innerHTML = `
    <div class="page home-page">
      <header class="home-hero reveal" style="--d:0ms">
        <span class="hero-dust" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>
        <div class="hero-copy">
          <h1 class="hero-headline" aria-label="${heroTitle}">
            <span class="hc-scene" aria-hidden="true">
              <span class="hc-floor"></span>
              <span class="hc-lift">
                <span class="hc-stack">
                  ${heroDepth}
                  <span class="hc-face" data-text="${heroTitle}">${heroTitle}</span>
                </span>
              </span>
            </span>
          </h1>
          <p class="hero-sub">Escolha por onde quer começar.</p>
          <div class="hero-meta">
            <span class="hero-chip" style="--i:0"><i class="live-dot"></i><span>${escapeHtml(osName)}</span></span>
          </div>
        </div>
        ${heroDeckHtml(stageItems)}
      </header>

      <section class="quick-panel reveal" style="--d:80ms">
        <div class="quick-head">
          <div class="quick-heading">
            <span class="quick-title"><i class="quick-title-badge" aria-hidden="true">${icon('bolt', 12)}</i><span>Acesso rápido</span></span>
          </div>
          <span class="quick-orn" aria-hidden="true"><i></i><i></i><i></i></span>
        </div>
        <div class="quick-beam" aria-hidden="true"></div>
        <div class="quick-grid">
          ${QUICK_TILES.map(quickTile).join('')}
        </div>
      </section>

      <section class="hl-panel reveal" style="--d:150ms">
        <div class="hl-head">
          <h2 class="hl-title" aria-label="${hlTitle}">
            <span class="hc-scene hl-title-scene" aria-hidden="true">
              <span class="hc-floor"></span>
              <span class="hc-lift">
                <span class="hc-stack">
                  ${hlDepth}
                  <span class="hc-face" data-text="${hlTitle}">${hlTitle}</span>
                </span>
              </span>
            </span>
          </h2>
          <button class="btn btn-soft btn-sm hl-all" type="button" data-go="explore">${icon('grid', 14)} Ver todos</button>
        </div>
        ${highlights.length
          ? `<div class="hl-rail" aria-label="Wallpapers em destaque"><div class="hl-track" id="hl-track">${highlights.map(highlightCard).join('')}</div></div>`
          : `<div class="empty-state"><span class="e-ico">${icon('image', 22)}</span><strong>Nenhum wallpaper disponível</strong><p>Abra o Explorar para ver a galeria.</p></div>`}
      </section>
    </div>`;

  // ------------------------------------------------------------------ roleta 3D
  const hero = root.querySelector('.home-hero');
  const deck = root.querySelector('.hero-deck');
  const fan = root.querySelector('.hero-fan');
  const slots = Array.from(root.querySelectorAll('.hero-slot'));
  const dots = Array.from(root.querySelectorAll('[data-hero-dot]'));
  let positions = slots.map((s) => Number(s.dataset.pos));

  const setSlotItem = (slot, w) => {
    const btn = slot.querySelector('.hero-card');
    const img = slot.querySelector('img');
    const open = slot.querySelector('.hero-card-open');
    if (btn) {
      btn.dataset.wp = w.id;
      btn.setAttribute('aria-label', `Abrir ${w.title || 'wallpaper'} no Explorar`);
    }
    if (img) {
      img.src = w.thumb || w.url;
      img.alt = '';
    }
    if (open) open.innerHTML = icon('chevronRight', 14);
  };

  const syncStageDom = () => {
    let front = 0;
    slots.forEach((slot, i) => {
      const pos = positions[i];
      slot.dataset.pos = String(pos);
      const btn = slot.querySelector('.hero-card');
      const open = slot.querySelector('.hero-card-open');
      if (btn) btn.tabIndex = pos === 0 ? 0 : -1;
      if (open) open.innerHTML = icon(pos === 0 ? 'external' : (pos === -1 ? 'chevronLeft' : 'chevronRight'), 14);
      if (pos === 0) front = i;
    });
    dots.forEach((dot, i) => {
      const on = i === front;
      dot.classList.toggle('is-on', on);
      dot.setAttribute('aria-selected', String(on));
      dot.tabIndex = on ? 0 : -1;
    });
  };

  // Gira a roleta uma casa. A carta que cruza o fundo (invisível) já recebe o
  // próximo wallpaper sorteado, então a fila nunca para e todos vão passando.
  const rotateStep = (dir = 1) => {
    if (!slots.length) return;
    const hiddenOldPos = dir > 0 ? -2 : 2;
    const hiddenIdx = positions.indexOf(hiddenOldPos);
    const hiddenSlot = hiddenIdx >= 0 ? slots[hiddenIdx] : null;
    positions = positions.map((p) => {
      if (dir > 0) return p === -2 ? 2 : p - 1;
      return p === 2 ? -2 : p + 1;
    });
    if (hiddenSlot) {
      const exclude = new Set(slots.map((s) => {
        const btn = s.querySelector('.hero-card');
        return btn ? btn.dataset.wp : '';
      }));
      const next = drawHeroWallpaper(exclude);
      if (next) setSlotItem(hiddenSlot, next);
    }
    syncStageDom();
  };

  const bringToFront = (idx) => {
    const p = positions[idx];
    if (p === 0) return;
    if (p === 1) rotateStep(1);
    else if (p === 2) { rotateStep(1); rotateStep(1); }
    else if (p === -1) rotateStep(-1);
    else if (p === -2) { rotateStep(-1); rotateStep(-1); }
  };

  const scheduleAuto = () => {
    clearInterval(heroAutoTimer);
    heroAutoTimer = window.setInterval(() => {
      if (heroAutoPaused || document.hidden) return;
      const body = document.body.classList;
      if (body.contains('fx-off') || body.contains('reduced-motion')) return;
      rotateStep(1);
    }, HERO_INTERVAL);
  };

  if (deck && slots.length > 1) {
    scheduleAuto();
    deck.addEventListener('pointerenter', () => { heroAutoPaused = true; }, { passive: true });
    deck.addEventListener('pointerleave', () => { heroAutoPaused = false; }, { passive: true });
    deck.addEventListener('focusin', () => { heroAutoPaused = true; });
    deck.addEventListener('focusout', () => { heroAutoPaused = false; });
    deck.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowRight') { ev.preventDefault(); rotateStep(1); }
      else if (ev.key === 'ArrowLeft') { ev.preventDefault(); rotateStep(-1); }
    });
    dots.forEach((dot, i) => {
      dot.addEventListener('click', () => {
        if (positions[i] === 0) return;
        sfx.select();
        bringToFront(i);
      });
    });
    slots.forEach((slot, i) => {
      const btn = slot.querySelector('.hero-card');
      if (!btn) return;
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const pos = positions[i];
        if (pos === 0) {
          sfx.select();
          store.pendingWallpaperId = btn.dataset.wp;
          navigate('explore');
          return;
        }
        if (pos === 1) {
          sfx.select();
          rotateStep(1);
        } else if (pos === -1) {
          sfx.select();
          rotateStep(-1);
        }
      });
    });
  }

  // Leque 3D do hero acompanha o cursor (parallax suave em perspectiva).
  let heroRaf = 0;
  let heroEv = null;
  const applyHero = () => {
    heroRaf = 0;
    if (!hero || !fan || !heroEv) return;
    const r = hero.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nx = Math.max(-0.5, Math.min(0.5, (heroEv.clientX - r.left) / r.width - 0.5));
    const ny = Math.max(-0.5, Math.min(0.5, (heroEv.clientY - r.top) / r.height - 0.5));
    fan.style.setProperty('--hy', `${(nx * 15).toFixed(2)}deg`);
    fan.style.setProperty('--hx', `${(-ny * 9).toFixed(2)}deg`);
  };
  if (hero && fan) {
    hero.addEventListener('pointermove', (ev) => {
      if (ev.pointerType && ev.pointerType !== 'mouse') return;
      if (document.body.classList.contains('fx-off') || document.body.classList.contains('reduced-motion')) return;
      heroEv = ev;
      if (!heroRaf) heroRaf = requestAnimationFrame(applyHero);
    }, { passive: true });
    hero.addEventListener('pointerleave', () => {
      heroEv = null;
      fan.style.setProperty('--hy', '0deg');
      fan.style.setProperty('--hx', '0deg');
    }, { passive: true });
  }

  root.querySelectorAll('[data-go]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.tab();
      navigate(btn.dataset.go);
    });
  });

  // Cartões da fila "Destaques" abrem o wallpaper no Explorar (delegação:
  // os cards são reciclados pela fila sem perder o clique).
  const hlRail = root.querySelector('.hl-rail');
  if (hlRail) {
    hlRail.addEventListener('click', (ev) => {
      const btn = ev.target && ev.target.closest ? ev.target.closest('.hl-card[data-wp]') : null;
      if (!btn) return;
      sfx.select();
      store.pendingWallpaperId = btn.dataset.wp;
      navigate('explore');
    });
  }
  initHighlightRail(root);
}

// Mantido para o polling global (app.js): guarda a última leitura do sistema sem mexer no DOM.
export function updateHomeStats(live) {
  if (live && store.system) store.system.live = live;
}

export function destroyHome() {
  clearInterval(heroAutoTimer);
  heroAutoTimer = 0;
  heroAutoPaused = false;
  stopHighlightRail();
}
