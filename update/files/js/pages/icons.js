// Página Ícones: galeria estilo Pinterest com fotos de perfil em alta resolução.
// Os originais ficam em web/img/icones e o download salva o arquivo sem recompressão
// em Downloads\Clean Icones (via Python, para funcionar em qualquer PC).
import { store, escapeHtml, formatBytes } from '../store.js';
import { icon } from '../icons.js';
import { sfx } from '../sfx.js';
import { toast } from '../ui.js';
import { call } from '../api.js';

let rootEl = null;
let modalEl = null;
let catalog = null;
let catalogLoading = null;
let itemById = new Map();
let cardEls = [];
let cardById = new Map();
let search = '';
let catFilter = 'all';
let searchTimer = 0;
let selectedId = null;
let modalOpen = false;
let lastFocus = null;
const busies = new Set();
const timers = new Set();
let keyHandler = null;

function later(fn, ms) {
  const id = setTimeout(() => {
    timers.delete(id);
    fn();
  }, ms);
  timers.add(id);
  return id;
}

function clearTimers() {
  for (const id of timers) clearTimeout(id);
  timers.clear();
  clearTimeout(searchTimer);
  searchTimer = 0;
}

function normalizeText(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function catLabel(id) {
  const cats = (catalog && catalog.categories) || [];
  const found = cats.find((c) => c.id === id);
  return found ? found.label : id;
}

function items() {
  return (catalog && catalog.items) || [];
}

function visibleIds() {
  return cardEls.filter((c) => !c.hidden).map((c) => c.dataset.id);
}

// ------------------------------------------------------------------ download
async function downloadIcon(id, mode, btn) {
  const item = itemById.get(id);
  if (!item || busies.has(id)) return;
  busies.add(id);
  const modalBtn = modalEl && mode === 'modal' ? modalEl.querySelector('#ic-modal-dl') : null;
  const targetBtn = btn || (cardById.get(id) && cardById.get(id).querySelector('[data-dl]'));
  if (mode === 'modal' && modalBtn) {
    modalBtn.disabled = true;
    modalBtn.classList.add('is-loading');
    modalBtn.innerHTML = '<span class="spinner"></span> Baixando…';
  } else if (targetBtn) {
    targetBtn.disabled = true;
    targetBtn.classList.add('is-busy');
    targetBtn.setAttribute('aria-busy', 'true');
  }
  try {
    const res = await call('icons.download', { id });
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível baixar o ícone.');
    sfx.apply();
    toast(res.message || 'Ícone salvo em Downloads\\Clean Icones.', 'ok', 'download', 4200);
    if (mode === 'modal' && modalBtn) {
      modalBtn.classList.remove('is-loading');
      modalBtn.classList.add('is-done');
      modalBtn.innerHTML = `${icon('check', 17)} Ícone salvo!`;
    } else if (targetBtn) {
      targetBtn.classList.remove('is-busy');
      targetBtn.classList.add('is-done');
      targetBtn.innerHTML = icon('check', 16);
    }
    later(() => {
      if (modalBtn && modalBtn.isConnected && mode === 'modal') {
        modalBtn.classList.remove('is-done');
        modalBtn.disabled = false;
        modalBtn.innerHTML = `${icon('download', 17)} Baixar em alta qualidade`;
      } else if (targetBtn && targetBtn.isConnected) {
        targetBtn.classList.remove('is-done');
        targetBtn.disabled = false;
        targetBtn.innerHTML = icon('download', 16);
      }
    }, 1500);
  } catch (err) {
    if (mode === 'modal' && modalBtn) {
      modalBtn.classList.remove('is-loading');
      modalBtn.disabled = false;
      modalBtn.innerHTML = `${icon('download', 17)} Baixar em alta qualidade`;
    } else if (targetBtn) {
      targetBtn.classList.remove('is-busy');
      targetBtn.disabled = false;
      targetBtn.innerHTML = icon('download', 16);
    }
    sfx.error();
    toast(err.message || 'Não foi possível baixar o ícone.', 'err', 'alert', 4500);
  } finally {
    busies.delete(id);
    if (targetBtn) targetBtn.removeAttribute('aria-busy');
  }
}

async function openFolder() {
  sfx.click();
  try {
    const res = await call('icons.open_folder');
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível abrir a pasta de downloads.');
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível abrir a pasta de downloads.', 'err', 'folder', 4200);
  }
}

// -------------------------------------------------------------------- modal
function modalDownloadButton(item) {
  const btn = modalEl && modalEl.querySelector('#ic-modal-dl');
  if (!btn) return;
  const busy = busies.has(item.id);
  btn.disabled = busy;
  btn.classList.toggle('is-loading', busy);
  btn.classList.toggle('is-done', false);
  btn.innerHTML = busy ? '<span class="spinner"></span> Baixando…' : `${icon('download', 17)} Baixar em alta qualidade`;
}

function modalInfoHtml(item) {
  const cats = (item.cats || []).filter((c) => c !== 'all').map((c) => catLabel(c));
  const tags = (item.tags || []).slice(0, 7);
  return `
    <div class="ic-modal-tags">
      ${cats.map((c) => `<span class="chip accent">${escapeHtml(c)}</span>`).join('')}
    </div>
    <h2 class="ic-modal-title" id="ic-modal-title">Ícone em alta qualidade</h2>
    <p class="ic-modal-desc">Foto de perfil em alta resolução, pronta para usar em qualquer aplicativo. O arquivo original é baixado sem perder qualidade.</p>
    <div class="detail-info">
      <div class="info-cell"><div class="i-lab">Resolução</div><div class="i-val">${Number(item.width) || 0} × ${Number(item.height) || 0}</div></div>
      <div class="info-cell"><div class="i-lab">Tamanho</div><div class="i-val">${formatBytes(item.size)}</div></div>
      <div class="info-cell"><div class="i-lab">Formato</div><div class="i-val">${escapeHtml(item.format || 'JPG')}</div></div>
      <div class="info-cell"><div class="i-lab">Qualidade</div><div class="i-val">Original</div></div>
    </div>
    ${tags.length ? `<div class="ic-modal-tags-list">${tags.map((t) => `<span>#${escapeHtml(t)}</span>`).join('')}</div>` : ''}
    <div class="detail-actions ic-modal-actions">
      <button class="btn btn-primary btn-lg" type="button" id="ic-modal-dl"></button>
      <button class="btn btn-soft" type="button" id="ic-modal-folder">${icon('folder', 16)} Abrir pasta de downloads</button>
    </div>
    <p class="ic-modal-note">${icon('info', 13)} <span>O arquivo é salvo em <b>Downloads\\Clean Icones</b>, sempre na resolução original.</span></p>`;
}

function openModal(id, options = {}) {
  const item = itemById.get(id);
  if (!item || !modalEl) return;
  if (!modalOpen) lastFocus = document.activeElement;
  selectedId = id;
  modalOpen = true;
  const img = modalEl.querySelector('#ic-modal-img');
  if (img) {
    img.classList.remove('is-loaded');
    img.onload = () => img.classList.add('is-loaded');
    img.src = item.url;
    img.alt = 'Ícone em alta qualidade';
    if (img.complete && img.naturalWidth) img.classList.add('is-loaded');
  }
  const info = modalEl.querySelector('#ic-modal-info');
  if (info) info.innerHTML = modalInfoHtml(item);
  modalDownloadButton(item);
  const ids = visibleIds();
  const idx = ids.indexOf(id);
  const many = ids.length > 1;
  const prev = modalEl.querySelector('#ic-modal-prev');
  const next = modalEl.querySelector('#ic-modal-next');
  if (prev) {
    prev.classList.toggle('is-hidden', !many || idx <= 0);
    prev.dataset.target = many && idx > 0 ? ids[idx - 1] : '';
  }
  if (next) {
    next.classList.toggle('is-hidden', !many || idx < 0 || idx >= ids.length - 1);
    next.dataset.target = many && idx >= 0 && idx < ids.length - 1 ? ids[idx + 1] : '';
  }
  modalEl.classList.remove('is-hidden');
  modalEl.setAttribute('aria-hidden', 'false');
  document.body.classList.add('ic-modal-open');
  sfx.select();
  if (!options.silentFocus) {
    const closeBtn = modalEl.querySelector('.ic-modal-x');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }
}

function closeModal() {
  if (!modalOpen || !modalEl) return;
  modalOpen = false;
  selectedId = null;
  modalEl.classList.add('is-hidden');
  modalEl.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('ic-modal-open');
  if (rootEl && rootEl.querySelector('#ic-search')) {
    const focusId = lastFocus && lastFocus.closest ? (lastFocus.closest('.ic-card') || {}).dataset?.id : '';
    const focusCard = focusId ? cardById.get(focusId) : null;
    const fallback = focusCard || (lastFocus && lastFocus.isConnected ? lastFocus : null) || rootEl.querySelector('#ic-search');
    if (fallback && fallback.focus) fallback.focus({ preventScroll: true });
  }
  lastFocus = null;
}

function stepModal(delta) {
  if (!modalOpen || !modalEl) return;
  const ids = visibleIds();
  const idx = ids.indexOf(selectedId);
  if (idx < 0) return;
  const next = ids[idx + delta];
  if (next) openModal(next, { silentFocus: true });
}

// ------------------------------------------------------------------- página
function bindModal() {
  modalEl = document.createElement('div');
  modalEl.className = 'ic-modal is-hidden';
  modalEl.id = 'ic-modal';
  modalEl.setAttribute('aria-hidden', 'true');
  modalEl.innerHTML = `
    <div class="ic-modal-backdrop" data-ic-close></div>
    <div class="ic-modal-panel" role="dialog" aria-modal="true" aria-labelledby="ic-modal-title">
      <button class="ic-modal-x" type="button" data-ic-close aria-label="Fechar">${icon('x', 18)}</button>
      <div class="ic-modal-media">
        <button class="ic-modal-nav ic-modal-prev is-hidden" type="button" id="ic-modal-prev" aria-label="Ícone anterior">${icon('chevronLeft', 20)}</button>
        <img id="ic-modal-img" src="" alt="" draggable="false" decoding="async">
        <button class="ic-modal-nav ic-modal-next is-hidden" type="button" id="ic-modal-next" aria-label="Próximo ícone">${icon('chevronRight', 20)}</button>
      </div>
      <div class="ic-modal-info" id="ic-modal-info"></div>
    </div>`;
  document.body.appendChild(modalEl);

  modalEl.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-ic-close]')) {
      sfx.click();
      closeModal();
      return;
    }
    const nav = ev.target.closest('.ic-modal-nav');
    if (nav && nav.dataset.target) {
      openModal(nav.dataset.target, { silentFocus: true });
      return;
    }
    if (ev.target.closest('#ic-modal-dl')) {
      if (selectedId) downloadIcon(selectedId, 'modal');
      return;
    }
    if (ev.target.closest('#ic-modal-folder')) {
      openFolder();
      return;
    }
  });

  keyHandler = (ev) => {
    if (!modalOpen) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeModal();
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      stepModal(-1);
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      stepModal(1);
    } else if (ev.key === 'Tab' && modalEl) {
      // Mantém o foco dentro do diálogo enquanto ele estiver aberto.
      const focusables = Array.from(modalEl.querySelectorAll('button:not([disabled]):not(.is-hidden), [href], [tabindex]:not([tabindex="-1"])'))
        .filter((el) => el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (ev.shiftKey && document.activeElement === first) {
        ev.preventDefault();
        last.focus();
      } else if (!ev.shiftKey && document.activeElement === last) {
        ev.preventDefault();
        first.focus();
      }
    }
  };
  document.addEventListener('keydown', keyHandler);
}

function buildPage(root) {
  const categories = (catalog && catalog.categories) || [];
  const list = items();
  root.innerHTML = `
    <div class="page icons-page">
      <div class="page-head">
        <div>
          <h1 class="page-title">Ícones <span class="grad">em alta</span></h1>
          <p class="page-sub">Fotos de perfil em alta qualidade, prontas para baixar e usar em qualquer aplicativo.</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-soft btn-sm" type="button" data-icons-folder>${icon('folder', 15)} Pasta de downloads</button>
        </div>
      </div>
      <div class="ic-toolbar">
        <div class="search-box ic-search">
          ${icon('search', 16)}
          <input class="field" id="ic-search" type="search" placeholder="Buscar ícone…" autocomplete="off" spellcheck="false" aria-label="Buscar ícones">
        </div>
        <span class="gallery-count" id="ic-count"></span>
      </div>
      <div class="type-row ic-cats" role="group" aria-label="Categorias de ícones">
        ${categories.map((c) => {
          const n = c.id === 'all' ? list.length : list.filter((it) => Array.isArray(it.cats) && it.cats.includes(c.id)).length;
          return `<button class="type-chip${c.id === catFilter ? ' active' : ''}" type="button" data-ic-cat="${escapeHtml(c.id)}" aria-pressed="${c.id === catFilter}">${escapeHtml(c.label)}<span class="ic-cat-n">${n}</span></button>`;
        }).join('')}
      </div>
      <div class="ic-grid" id="ic-grid"></div>
      <div class="empty-state is-hidden" id="ic-empty">
        <span class="e-ico">${icon('search', 22)}</span>
        <strong>Nenhum ícone encontrado</strong>
        <p>Tente buscar por outro nome ou categoria.</p>
        <button class="btn btn-soft btn-sm" type="button" data-ic-clear>Limpar filtros</button>
      </div>
    </div>`;

  const grid = root.querySelector('#ic-grid');
  grid.innerHTML = list.map((it, i) => {
    const cat = (it.cats || []).filter((c) => c !== 'all').map((c) => catLabel(c)).join(' · ');
    const hay = normalizeText([it.title, (it.tags || []).join(' '), cat, it.id].join(' '));
    return `<article class="ic-card" tabindex="0" data-id="${escapeHtml(it.id)}" style="--i:${Math.min(i, 11)}" aria-label="Abrir ícone em alta qualidade" role="button">
      <img class="ic-img" src="${escapeHtml(it.thumb_url || it.url)}" alt="" loading="lazy" decoding="async" draggable="false" width="${Number(it.thumb_width) || Number(it.width) || 720}" height="${Number(it.thumb_height) || Number(it.height) || 720}">
      <button class="ic-dl" type="button" data-dl="${escapeHtml(it.id)}" title="Baixar em alta" aria-label="Baixar ícone em alta qualidade">${icon('download', 16)}</button>
    </article>`;
  }).join('');
  cardEls = Array.from(grid.children);
  cardById = new Map();
  for (const card of cardEls) {
    const it = itemById.get(card.dataset.id);
    card.__hay = it ? normalizeText([it.title, (it.tags || []).join(' '), (it.cats || []).map(catLabel).join(' '), it.id].join(' ')) : '';
    cardById.set(card.dataset.id, card);
  }

  const searchInput = root.querySelector('#ic-search');
  searchInput.addEventListener('input', () => {
    search = searchInput.value.trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applyFilter, 90);
  });

  root.addEventListener('click', (ev) => {
    const folderBtn = ev.target.closest('[data-icons-folder]');
    if (folderBtn) {
      openFolder();
      return;
    }
    const chip = ev.target.closest('[data-ic-cat]');
    if (chip) {
      if (catFilter === chip.dataset.icCat) return;
      catFilter = chip.dataset.icCat;
      sfx.select();
      applyFilter();
      return;
    }
    if (ev.target.closest('[data-ic-clear]')) {
      clearTimeout(searchTimer);
      search = '';
      catFilter = 'all';
      searchInput.value = '';
      sfx.click();
      applyFilter();
      searchInput.focus();
      return;
    }
    const dlBtn = ev.target.closest('[data-dl]');
    if (dlBtn) {
      ev.stopPropagation();
      sfx.click();
      downloadIcon(dlBtn.dataset.dl, 'card', dlBtn);
      return;
    }
    const card = ev.target.closest('.ic-card');
    if (card) openModal(card.dataset.id);
  });

  grid.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const card = ev.target.closest('.ic-card');
    if (!card || ev.target.closest('[data-dl]')) return;
    ev.preventDefault();
    openModal(card.dataset.id);
  });

  applyFilter();
}

function applyFilter() {
  if (!rootEl) return;
  const q = normalizeText(search);
  let visible = 0;
  for (const card of cardEls) {
    const it = itemById.get(card.dataset.id);
    let show = true;
    if (catFilter !== 'all') show = !!(it && Array.isArray(it.cats) && it.cats.includes(catFilter));
    if (show && q) show = card.__hay.includes(q);
    if (card.hidden === show) card.hidden = !show;
    if (show) visible += 1;
  }
  const total = cardEls.length;
  const countEl = rootEl.querySelector('#ic-count');
  if (countEl) countEl.textContent = visible === total ? `${total} ícone${total === 1 ? '' : 's'}` : `${visible} de ${total} ícones`;
  rootEl.querySelectorAll('[data-ic-cat]').forEach((btn) => {
    const on = btn.dataset.icCat === catFilter;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  const empty = rootEl.querySelector('#ic-empty');
  if (empty) empty.classList.toggle('is-hidden', visible > 0);
}

function loadCatalog() {
  if (catalog) return Promise.resolve(catalog);
  if (!catalogLoading) {
    catalogLoading = call('icons.list').then((res) => {
      if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível carregar os ícones.');
      catalog = res;
      itemById = new Map((res.items || []).map((it) => [it.id, it]));
      return res;
    }).catch((err) => {
      catalogLoading = null;
      throw err;
    });
  }
  return catalogLoading;
}

function showLoading(root) {
  root.innerHTML = `
    <div class="page icons-page">
      <div class="page-head">
        <div>
          <h1 class="page-title">Ícones <span class="grad">em alta</span></h1>
          <p class="page-sub">Fotos de perfil em alta qualidade, prontas para baixar e usar em qualquer aplicativo.</p>
        </div>
      </div>
      <div class="ic-loading"><span class="spinner"></span><span>Carregando ícones…</span></div>
    </div>`;
}

export function renderIcons(root) {
  rootEl = root;
  search = '';
  catFilter = 'all';
  searchTimer = 0;
  selectedId = null;
  modalOpen = false;
  lastFocus = null;
  cardEls = [];
  cardById = new Map();
  if (modalEl) { modalEl.remove(); modalEl = null; }
  if (keyHandler) {
    document.removeEventListener('keydown', keyHandler);
    keyHandler = null;
  }
  document.body.classList.remove('ic-modal-open');
  bindModal();
  if (catalog) {
    buildPage(root);
    return;
  }
  showLoading(root);
  loadCatalog().then(() => {
    if (rootEl !== root) return;
    buildPage(root);
  }).catch((err) => {
    if (rootEl !== root) return;
    root.innerHTML = `
      <div class="page icons-page">
        <div class="page-head">
          <div>
            <h1 class="page-title">Ícones <span class="grad">em alta</span></h1>
            <p class="page-sub">Fotos de perfil em alta qualidade, prontas para baixar e usar em qualquer aplicativo.</p>
          </div>
        </div>
        <div class="empty-state">
          <span class="e-ico">${icon('alert', 22)}</span>
          <strong>Não foi possível carregar os ícones</strong>
          <p>${escapeHtml(err && err.message ? err.message : 'Tente novamente em instantes.')}</p>
          <button class="btn btn-soft btn-sm" type="button" data-ic-retry>Tentar novamente</button>
        </div>
      </div>`;
    const retry = root.querySelector('[data-ic-retry]');
    if (retry) {
      retry.addEventListener('click', () => {
        sfx.click();
        showLoading(root);
        loadCatalog().then(() => {
          if (rootEl === root) buildPage(root);
        }).catch(() => {
          if (rootEl === root) renderIcons(root);
        });
      });
    }
  });
}

export function destroyIcons() {
  clearTimers();
  busies.clear();
  if (keyHandler) {
    document.removeEventListener('keydown', keyHandler);
    keyHandler = null;
  }
  if (modalEl) {
    modalEl.remove();
    modalEl = null;
  }
  document.body.classList.remove('ic-modal-open');
  rootEl = null;
  cardEls = [];
  cardById = new Map();
  modalOpen = false;
  selectedId = null;
  lastFocus = null;
}
