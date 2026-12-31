// Página Explorar: só os wallpapers — busca, tipos, favoritos, detalhes e aplicação real no Windows.
import { store, escapeHtml, formatBytes } from '../store.js';
import { icon } from '../icons.js';
import { sfx } from '../sfx.js';
import { toast } from '../ui.js';
import { call } from '../api.js';
import { refreshDesktops } from '../desktop.js';

const FIT_LABELS = {
  fill: 'Preencher (recomendado)',
  fit: 'Ajustar à tela',
  stretch: 'Esticar',
  center: 'Centralizar',
  tile: 'Lado a lado',
};

const KINDS = [
  { id: 'all', label: 'Todos' },
  { id: 'image', label: 'Imagens' },
  { id: 'video', label: 'Vídeos' },
  { id: 'animated', label: 'Animados' },
  { id: 'favorites', label: 'Favoritos' },
];

let rootEl = null;
let selectedId = null;
let search = '';
let kindFilter = 'all';
let targetKey = 'all';
let applying = false;
let fitDraft = 'fill';
let monitorsCache = [];
let monitorLoadTimer = 0;
let searchTimer = 0;
let gridBuilt = false;
let cardEls = [];
let cardById = new Map();
let inUseShownId = null;
const prewarmedAt = new Map();

function items() {
  return (store.wallpapers && store.wallpapers.items) || [];
}

function byId(id) {
  return store.wallpapersById.get(id) || null;
}

function isFav(id) {
  return Array.isArray(store.state.favorites) && store.state.favorites.includes(id);
}

function normalizeText(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function targetMonitor() {
  if (targetKey === 'all') return null;
  return monitorsCache.find((m) => m.key === targetKey) || null;
}

function cardFor(id) {
  return id ? (cardById.get(id) || null) : null;
}

// Monta os 531 cartões UMA vez (innerHTML único). Busca e filtro de tipo só
// alternam o atributo hidden — nada de recriar a grade a cada tecla.
function ensureGrid() {
  const grid = rootEl && rootEl.querySelector('#wp-grid');
  if (!grid) return null;
  if (gridBuilt) return grid;
  gridBuilt = true;
  const list = items();
  grid.innerHTML = list.map((w, i) => {
    const selected = w.id === selectedId;
    const fav = isFav(w.id);
    const inUse = store.state.current_wallpaper === w.id;
    const animated = w.kind === 'animated';
    const video = w.kind === 'video';
    const gif = w.kind === 'gif';
    let badge = '';
    if (animated) badge = `<span class="wp-badge-live">${icon('play', 10)} Animado</span>`;
    else if (video) badge = `<span class="wp-badge-live wp-badge-video">${icon('play', 10)} Vídeo</span>`;
    else if (gif) badge = `<span class="wp-badge-live wp-badge-gif">${icon('play', 10)} GIF</span>`;
    return `<div class="wp-card${selected ? ' selected' : ''}${animated ? ' is-live' : ''}${video ? ' is-video' : ''}" role="button" tabindex="0" data-id="${escapeHtml(w.id)}" style="--i:${i}" aria-label="Wallpaper${video ? ' em vídeo' : gif ? ' em GIF' : ''}" aria-pressed="${selected}">
      <img src="${escapeHtml(w.thumb || w.url)}" alt="" loading="lazy" decoding="async" draggable="false">
      <div class="wp-card-shade"></div>
      ${badge}
      ${inUse ? `<span class="wp-badge-use">${icon('check', 11)} Em uso</span>` : ''}
      ${selected ? `<span class="wp-badge-sel" title="Selecionado">${icon('check', 12)}</span>` : ''}
      <button class="wp-fav${fav ? ' is-fav' : ''}" type="button" data-fav="${escapeHtml(w.id)}" aria-label="${fav ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}" aria-pressed="${fav}">${icon(fav ? 'heartFilled' : 'heart', 15)}</button>
    </div>`;
  }).join('');
  cardEls = Array.from(grid.children);
  cardById = new Map();
  for (let i = 0; i < cardEls.length; i += 1) {
    const card = cardEls[i];
    const item = list[i];
    card.__id = item.id;
    card.__kind = item.kind || 'image';
    card.__hay = normalizeText([item.title, item.description, (item.tags || []).join(' ')].join(' '));
    cardById.set(item.id, card);
  }
  inUseShownId = store.state.current_wallpaper;
  return grid;
}

function applyFilter() {
  const grid = ensureGrid();
  if (!grid) return;
  const q = normalizeText(search);
  let visible = 0;
  for (let i = 0; i < cardEls.length; i += 1) {
    const card = cardEls[i];
    const kind = card.__kind;
    let show = true;
    if (kindFilter === 'favorites') show = isFav(card.__id);
    else if (kindFilter === 'image') show = kind === 'image';
    else if (kindFilter === 'video') show = kind === 'video';
    else if (kindFilter === 'animated') show = kind === 'animated' || kind === 'gif';
    if (show && q) show = card.__hay.includes(q);
    if (card.hidden === show) card.hidden = !show;
    if (show) visible += 1;
  }
  const countEl = rootEl && rootEl.querySelector('#gallery-count');
  if (countEl) countEl.textContent = `${visible} wallpaper${visible === 1 ? '' : 's'}`;
  if (rootEl) {
    rootEl.querySelectorAll('[data-kind]').forEach((btn) => {
      const on = btn.dataset.kind === kindFilter;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }
  const empty = rootEl && rootEl.querySelector('#wp-empty');
  if (empty) {
    empty.classList.toggle('is-hidden', visible > 0);
    const strong = empty.querySelector('strong');
    const hint = empty.querySelector('p');
    const clearBtn = empty.querySelector('[data-clear-search]');
    const hasFavs = Array.isArray(store.state.favorites) && store.state.favorites.length > 0;
    if (kindFilter === 'favorites') {
      if (strong) strong.textContent = hasFavs ? 'Nenhum favorito encontrado' : 'Nenhum favorito ainda';
      if (hint) hint.textContent = hasFavs ? 'Tente buscar por outro nome ou limpe a busca.' : 'Toque no coração de um wallpaper para adicionar aos favoritos.';
      if (clearBtn) clearBtn.textContent = hasFavs ? 'Limpar busca' : 'Ver todos';
    } else {
      if (strong) strong.textContent = 'Nenhum wallpaper encontrado';
      if (hint) hint.textContent = 'Tente buscar por outro nome ou limpe a busca.';
      if (clearBtn) clearBtn.textContent = 'Limpar busca';
    }
  }
}

function renderGrid() {
  applyFilter();
}

// Atualiza só o cartão selecionado (sem tocar nos outros 530).
function syncSelectionDom(prevId, nextId) {
  const update = (id) => {
    const card = cardFor(id);
    if (!card) return;
    const on = id === nextId;
    card.classList.toggle('selected', on);
    card.setAttribute('aria-pressed', String(on));
    const badge = card.querySelector('.wp-badge-sel');
    if (on && !badge) {
      const span = document.createElement('span');
      span.className = 'wp-badge-sel';
      span.title = 'Selecionado';
      span.innerHTML = icon('check', 12);
      card.appendChild(span);
    } else if (!on && badge) {
      badge.remove();
    }
  };
  update(prevId);
  update(nextId);
}

// Marca "Em uso" só no cartão certo (tira do anterior e põe no novo).
function syncInUseDom() {
  const cur = store.state.current_wallpaper;
  if (cur === inUseShownId) return;
  const oldCard = cardFor(inUseShownId);
  if (oldCard) {
    const badge = oldCard.querySelector('.wp-badge-use');
    if (badge) badge.remove();
  }
  const newCard = cardFor(cur);
  if (newCard && !newCard.querySelector('.wp-badge-use')) {
    const span = document.createElement('span');
    span.className = 'wp-badge-use';
    span.innerHTML = `${icon('check', 11)} Em uso`;
    newCard.appendChild(span);
  }
  inUseShownId = cur;
}

function monitorPillsHtml() {
  const pills = [{ key: 'all', label: 'Todos' }].concat(monitorsCache.map((m) => ({ key: m.key, label: m.label })));
  if (monitorsCache.length <= 1) return '';
  return `
    <div class="detail-field">
      <label>Monitor</label>
      <div class="mon-pills" role="group" aria-label="Monitor de destino">
        ${pills.map((p) => `<button class="mon-pill${targetKey === p.key ? ' active' : ''}" type="button" data-target="${escapeHtml(p.key)}" aria-pressed="${targetKey === p.key}">${escapeHtml(p.label)}</button>`).join('')}
      </div>
    </div>`;
}

function renderDetail() {
  const host = rootEl && rootEl.querySelector('#detail-root');
  if (!host) return;
  const item = byId(selectedId) || items()[0];
  if (!item) {
    host.innerHTML = '';
    return;
  }
  selectedId = item.id;
  const fav = isFav(item.id);
  const inUse = store.state.current_wallpaper === item.id;
  const animated = item.kind === 'animated';
  const video = item.kind === 'video';
  const gif = item.kind === 'gif';
  // Animados procedurais, vídeos e GIFs rodam na camada ao vivo (4K) cobrindo a área de trabalho.
  const liveKind = animated || video || gif;
  if (liveKind && !inUse) {
    const last = prewarmedAt.get(item.id) || 0;
    if (Date.now() - last > 15000) {
      prewarmedAt.set(item.id, Date.now());
      call('wallpapers.prewarm_live', { id: item.id }).catch(() => {});
    }
  }
  const fit = FIT_LABELS[fitDraft] ? fitDraft : 'fill';
  // A prévia mostra o mesmo enquadramento que vai para a área de trabalho:
  // "Preencher" sempre cobre a tela inteira (corte central, sem molduras
  // desfocadas); "Ajustar/Centralizar" mostram a arte inteira; "Esticar" estica.
  const previewMode = liveKind ? 'cover'
    : fit === 'fill' ? 'cover'
      : fit === 'stretch' ? 'stretch'
        : (fit === 'fit' || fit === 'center') ? 'contain' : 'cover';
  const previewCls = previewMode === 'contain' ? 'detail-preview is-contain'
    : previewMode === 'stretch' ? 'detail-preview is-stretch' : 'detail-preview';
  const ext = animated ? 'AO VIVO' : video ? 'MP4' : gif ? 'GIF' : (String(item.url || '').split('.').pop().toUpperCase() || 'JPG');
  const format = ext.length <= 7 ? ext : 'JPG';
  const mon = targetMonitor();
  const applyLabel = liveKind
    ? `${icon('play', 15)} Ativar na área de trabalho`
    : (mon ? `${icon('monitor', 17)} Aplicar no ${escapeHtml(mon.label)}` : `${icon('monitor', 17)} Aplicar em todos os monitores`);
  host.innerHTML = `
    <div class="${previewCls}">
      <img class="detail-img" src="${escapeHtml(item.preview || item.thumb || item.url)}" alt="" decoding="async" draggable="false">
      ${animated ? `<span class="wp-badge-live detail-live">${icon('play', 10)} Animado</span>` : ''}
      ${video ? `<span class="wp-badge-live detail-live wp-badge-video">${icon('play', 10)} Vídeo</span>` : ''}
      ${gif ? `<span class="wp-badge-live detail-live wp-badge-gif">${icon('play', 10)} GIF</span>` : ''}
      ${inUse ? `<span class="chip ok">${icon('check', 12)} Em uso</span>` : ''}
    </div>
    <div class="detail-toolbar">
      <button class="icon-btn${fav ? ' is-active' : ''}" type="button" data-detail-fav title="${fav ? 'Remover dos favoritos' : 'Favoritar'}" aria-label="${fav ? 'Remover dos favoritos' : 'Favoritar'}" aria-pressed="${fav}">${icon(fav ? 'heartFilled' : 'heart', 18)}</button>
    </div>
    <div class="detail-info">
      <div class="info-cell"><div class="i-lab">Resolução</div><div class="i-val">${animated ? 'Tela cheia' : `${item.width || 1920} × ${item.height || 1080}`}</div></div>
      <div class="info-cell"><div class="i-lab">Tamanho</div><div class="i-val">${formatBytes(item.size)}</div></div>
      <div class="info-cell"><div class="i-lab">Formato</div><div class="i-val">${escapeHtml(format)}</div></div>
      <div class="info-cell"><div class="i-lab">Situação</div><div class="i-val">${inUse ? 'Aplicado' : 'Disponível'}</div></div>
    </div>
    ${liveKind ? '' : monitorPillsHtml()}
    ${liveKind ? '' : `
    <div class="detail-field">
      <label for="detail-fit">Ajuste na tela</label>
      <div class="select-wrap">
        <select class="field" id="detail-fit" aria-label="Ajuste do wallpaper na tela">
          ${Object.keys(FIT_LABELS).map((key) => `<option value="${key}"${key === fit ? ' selected' : ''}>${FIT_LABELS[key]}</option>`).join('')}
        </select>
        <span style="position:absolute;right:11px;top:50%;transform:translateY(-50%);pointer-events:none;color:var(--text-3)">${icon('chevronDown', 15)}</span>
      </div>
    </div>`}
    <div class="detail-actions">
      <button class="btn btn-primary btn-lg${applying ? ' is-loading' : ''}" type="button" data-apply ${applying ? 'disabled' : ''}>
        ${applying ? '<span class="spinner"></span> Aplicando…' : applyLabel}
      </button>
      <button class="btn btn-soft" type="button" data-detail-fav>${icon(fav ? 'heartFilled' : 'heart', 16)} ${fav ? 'Remover dos favoritos' : 'Favoritar'}</button>
    </div>`;
}

function monitorPillsKey() {
  if (monitorsCache.length <= 1) return '1';
  return `${targetKey}|${monitorsCache.map((m) => m.key).join(',')}`;
}

async function loadMonitors() {
  try {
    const before = monitorPillsKey();
    const res = await call('monitors.list');
    if (res && res.ok && Array.isArray(res.monitors)) {
      monitorsCache = res.monitors;
      if (targetKey !== 'all' && !monitorsCache.some((m) => m.key === targetKey)) targetKey = 'all';
      // Só redesenha o detalhe se as pílulas de monitor realmente mudaram
      // (evita duplicar o decode/render do preview ~40 ms após abrir a página).
      if (monitorPillsKey() !== before) renderDetail();
    }
  } catch (err) { /* mantém "Todos" */ }
}

function selectWallpaper(id) {
  if (!byId(id) || selectedId === id) return;
  const prev = selectedId;
  selectedId = id;
  sfx.select();
  syncSelectionDom(prev, id);
  renderDetail();
}

function toggleFavorite(id) {
  if (!byId(id)) return;
  const favs = store.state.favorites;
  const index = favs.indexOf(id);
  const nowFav = index === -1;
  if (nowFav) favs.push(id); else favs.splice(index, 1);
  sfx.toggle(nowFav);
  store.touch();
  const card = cardFor(id);
  const btn = card && card.querySelector('.wp-fav');
  if (btn) {
    btn.classList.toggle('is-fav', nowFav);
    btn.setAttribute('aria-pressed', String(nowFav));
    btn.setAttribute('aria-label', nowFav ? 'Remover dos favoritos' : 'Adicionar aos favoritos');
    btn.innerHTML = icon(nowFav ? 'heartFilled' : 'heart', 15);
  }
  if (selectedId === id) renderDetail();
  if (kindFilter === 'favorites') applyFilter();
}

async function applySelected() {
  if (applying) return;
  const item = byId(selectedId);
  if (!item) return;
  applying = true;
  sfx.click();
  const kindNow = item.kind || 'image';
  const liveNow = kindNow === 'animated' || kindNow === 'video' || kindNow === 'gif';
  const monNow = targetKey === 'all' ? null : targetMonitor();
  const screenNow = monNow
    ? Number(monNow.width) || 0
    : monitorsCache.reduce((acc, m) => Math.max(acc, Number(m.width) || 0), 0);
  const upscalesNow = !liveNow && Number(item.width) > 0 && screenNow > 0 && Number(item.width) < screenNow * 0.98;
  if (upscalesNow) {
    toast('Reconstruindo o wallpaper em alta definição com IA. Na primeira vez pode levar alguns segundos…', 'info', 'wand', 6000);
  }
  renderDetail();
  try {
    let res;
    if (liveNow) {
      res = await call('wallpapers.apply_live', { id: item.id });
    } else {
      res = await call('wallpapers.apply', {
        id: item.id,
        fit: fitDraft,
        monitors: targetKey === 'all' ? 'all' : [targetKey],
      });
    }
    if (!res.ok) throw new Error(res.error || 'Não foi possível aplicar o wallpaper.');
    if (res.state) store.state = res.state;
    else {
      store.state.current_wallpaper = item.id;
      store.state.wallpaper_fit = res.fit || fitDraft;
    }
    sfx.apply();
    toast(res.message || 'Wallpaper aplicado na área de trabalho.', 'ok');
    refreshDesktops();
    syncInUseDom();
    window.dispatchEvent(new CustomEvent('clean:wallpaper-changed'));
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível aplicar o wallpaper.', 'err');
  } finally {
    applying = false;
    renderDetail();
  }
}

export function renderExplore(root) {
  rootEl = root;
  const list = items();
  const pending = store.pendingWallpaperId && byId(store.pendingWallpaperId) ? store.pendingWallpaperId : null;
  store.pendingWallpaperId = null;
  if (pending) {
    selectedId = pending;
  } else {
    selectedId = byId(store.state.current_wallpaper) ? store.state.current_wallpaper : (list[0] ? list[0].id : null);
  }
  search = '';
  fitDraft = FIT_LABELS[store.state.wallpaper_fit] ? store.state.wallpaper_fit : 'fill';
  kindFilter = 'all';
  targetKey = 'all';
  applying = false;
  clearTimeout(searchTimer);
  gridBuilt = false;
  cardEls = [];
  cardById = new Map();
  inUseShownId = null;

  root.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="page-title">Wallpapers</h1>
          <p class="page-sub">Escolha um wallpaper, ajuste o enquadramento e aplique direto na sua área de trabalho.</p>
        </div>
      </div>
      <div class="explore-layout">
        <section class="explore-gallery">
          <div class="gallery-bar">
            <div class="search-box">
              ${icon('search', 16)}
              <input class="field" id="wp-search" type="search" placeholder="Buscar wallpaper…" autocomplete="off" spellcheck="false" aria-label="Buscar wallpapers">
            </div>
            <span class="gallery-count" id="gallery-count"></span>
          </div>
          <div class="type-row" role="group" aria-label="Tipo de wallpaper">
            ${KINDS.map((k) => `<button class="type-chip${k.id === kindFilter ? ' active' : ''}" type="button" data-kind="${k.id}" aria-pressed="${k.id === kindFilter}">${k.label}</button>`).join('')}
          </div>
          <div class="wp-grid" id="wp-grid"></div>
          <div class="empty-state is-hidden" id="wp-empty">
            <span class="e-ico">${icon('search', 22)}</span>
            <strong>Nenhum wallpaper encontrado</strong>
            <p>Tente buscar por outro nome ou limpe a busca.</p>
            <button class="btn btn-soft btn-sm" type="button" data-clear-search>Limpar busca</button>
          </div>
        </section>
        <aside class="card detail-card" id="detail-root" aria-live="polite"></aside>
      </div>
    </div>`;

  const searchInput = root.querySelector('#wp-search');
  searchInput.addEventListener('input', () => {
    search = searchInput.value.trim();
    // Espera a digitação parar ~90 ms: filtra uma vez só, sem travar por tecla.
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applyFilter, 90);
  });

  root.querySelectorAll('[data-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (kindFilter === btn.dataset.kind) return;
      kindFilter = btn.dataset.kind;
      sfx.select();
      applyFilter();
    });
  });

  const emptyHost = root.querySelector('#wp-empty');
  emptyHost.addEventListener('click', (ev) => {
    if (!ev.target.closest('[data-clear-search]')) return;
    clearTimeout(searchTimer);
    search = '';
    searchInput.value = '';
    const hasFavs = Array.isArray(store.state.favorites) && store.state.favorites.length > 0;
    if (kindFilter === 'favorites' && !hasFavs) kindFilter = 'all';
    sfx.click();
    applyFilter();
    searchInput.focus();
  });

  const grid = root.querySelector('#wp-grid');
  grid.addEventListener('click', (ev) => {
    const favBtn = ev.target.closest('[data-fav]');
    if (favBtn) {
      ev.stopPropagation();
      toggleFavorite(favBtn.dataset.fav);
      return;
    }
    const card = ev.target.closest('.wp-card');
    if (card) selectWallpaper(card.dataset.id);
  });
  // Clique duplo aplica o wallpaper na hora, sem precisar ir até o botão.
  grid.addEventListener('dblclick', (ev) => {
    if (ev.target.closest('[data-fav]')) return;
    const card = ev.target.closest('.wp-card');
    if (!card || !byId(card.dataset.id)) return;
    if (selectedId !== card.dataset.id) selectWallpaper(card.dataset.id);
    applySelected();
  });
  grid.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const card = ev.target.closest('.wp-card');
    if (!card || ev.target.closest('[data-fav]')) return;
    ev.preventDefault();
    selectWallpaper(card.dataset.id);
  });

  const detail = root.querySelector('#detail-root');
  detail.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-apply]')) {
      applySelected();
      return;
    }
    const pill = ev.target.closest('[data-target]');
    if (pill) {
      const next = pill.dataset.target;
      if (next === targetKey) return;
      targetKey = next;
      sfx.select();
      renderDetail();
      return;
    }
    const fav = ev.target.closest('[data-detail-fav]');
    if (fav && selectedId) toggleFavorite(selectedId);
  });
  detail.addEventListener('change', (ev) => {
    const sel = ev.target.closest('#detail-fit');
    if (sel && FIT_LABELS[sel.value]) {
      fitDraft = sel.value;
      sfx.select();
      renderDetail();
    }
  });

  applyFilter();
  renderDetail();
  // Ao abrir o Explorar já deixa o motor de wallpapers animados aquecido em segundo
  // plano (janela oculta): quando o usuário escolher um animado e aplicar, ele entra
  // quase na hora, sem esperar o processo auxiliar/WebView2 subirem do zero.
  const curItem = byId(store.state.current_wallpaper);
  const curIsLive = !!(curItem && (curItem.kind === 'animated' || curItem.kind === 'video' || curItem.kind === 'gif'));
  const anyLive = list.find((w) => w.kind === 'animated' || w.kind === 'video' || w.kind === 'gif');
  if (!curIsLive && anyLive) {
    prewarmedAt.set(anyLive.id, Date.now());
    call('wallpapers.prewarm_live', { id: anyLive.id }).catch(() => {});
  }
  if (pending) {
    try {
      const card = cardFor(pending);
      if (card && card.scrollIntoView) card.scrollIntoView({ block: 'nearest' });
    } catch (err) { /* ok */ }
  }
  clearTimeout(monitorLoadTimer);
  monitorLoadTimer = setTimeout(loadMonitors, 40);
}

export function destroyExplore() {
  clearTimeout(monitorLoadTimer);
  clearTimeout(searchTimer);
  rootEl = null;
  applying = false;
  gridBuilt = false;
  cardEls = [];
  cardById = new Map();
  inUseShownId = null;
}
