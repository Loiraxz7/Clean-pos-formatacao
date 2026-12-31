// Página Monitores: telas conectadas, wallpaper por monitor e posição/zoom na tela.
import { store, escapeHtml, clamp } from '../store.js';
import { icon } from '../icons.js';
import { sfx } from '../sfx.js';
import { toast } from '../ui.js';
import { call } from '../api.js';
import { refreshDesktops } from '../desktop.js';

const FITS = [
  { id: 'fill', label: 'Preencher (recomendado)' },
  { id: 'fit', label: 'Ajustar à tela' },
  { id: 'stretch', label: 'Esticar' },
  { id: 'center', label: 'Centralizar' },
  { id: 'tile', label: 'Lado a lado' },
];

let rootEl = null;
let data = null;
let loading = false;
let loadError = '';
let selectedKey = 'all';
let chosenId = null;
let fitDraft = 'fill';
let drafts = {};
let applying = false;
let loadTimer = 0;

function isLiveKind(kind) {
  return kind === 'animated' || kind === 'video' || kind === 'gif';
}

function images() {
  // A galeria (centenas de itens) fica no Explorar; aqui só entra se estiver em uso/escolhida.
  const keep = new Set([chosenId, store.state && store.state.current_wallpaper].filter(Boolean));
  const catalog = ((store.wallpapers && store.wallpapers.items) || [])
    .filter((w) => !isLiveKind(w.kind) && (w.source !== 'galeria' || keep.has(w.id)));
  const lib = ((store.library && store.library.items) || []).map((w) => ({ ...w, kind: 'image' }));
  return [...catalog, ...lib];
}

function byId(id) {
  if (!id) return null;
  return store.libraryById.get(id) || store.wallpapersById.get(id) || null;
}

function monitors() {
  return (data && data.monitors) || [];
}

function selectedMonitor() {
  return monitors().find((m) => m.key === selectedKey) || null;
}

function draftFor(key) {
  if (!drafts[key]) drafts[key] = { x: 0, y: 0, zoom: 100 };
  return drafts[key];
}

function chosenItem() {
  const item = byId(chosenId);
  if (item && !isLiveKind(item.kind)) return item;
  return images()[0] || null;
}

function fitClass(fit) {
  if (fit === 'fit' || fit === 'center') return 'is-contain';
  if (fit === 'stretch') return 'is-stretch';
  return '';
}

function draftTransform(key) {
  const d = draftFor(key);
  return `translate(${(Number(d.x) || 0) * 0.35}%, ${(Number(d.y) || 0) * 0.35}%) scale(${(Number(d.zoom) || 100) / 100})`;
}

function defaultPositions() {
  const out = {};
  monitors().forEach((m) => {
    const saved = (data && data.positions && data.positions[m.key]) || {};
    out[m.key] = {
      x: clamp(Number(saved.x) || 0, -50, 50),
      y: clamp(Number(saved.y) || 0, -50, 50),
      zoom: clamp(Number(saved.zoom) || 100, 100, 200),
    };
  });
  return out;
}

function diagramHtml() {
  const ms = monitors();
  if (!ms.length) return '';
  const minX = Math.min(...ms.map((m) => m.x));
  const minY = Math.min(...ms.map((m) => m.y));
  const maxX = Math.max(...ms.map((m) => m.x + m.width));
  const maxY = Math.max(...ms.map((m) => m.y + m.height));
  const bw = Math.max(1, maxX - minX);
  const bh = Math.max(1, maxY - minY);
  return `
    <div class="mon-diagram" style="aspect-ratio:${bw} / ${bh}">
      ${ms.map((m) => {
        const item = byId(m.current_wallpaper_id) || (selectedKey === m.key ? chosenItem() : null);
        const cw = m.current_wallpaper_id ? byId(m.current_wallpaper_id) : null;
        const url = cw ? (cw.thumb || cw.url) : '';
        return `<button class="mon-box${selectedKey === m.key ? ' active' : ''}${m.primary ? ' is-primary' : ''}" type="button" data-mon="${escapeHtml(m.key)}"
          style="left:${((m.x - minX) / bw) * 100}%;top:${((m.y - minY) / bh) * 100}%;width:${(m.width / bw) * 100}%;height:${(m.height / bh) * 100}%"
          aria-pressed="${selectedKey === m.key}" title="${escapeHtml(m.label)} · ${m.width}×${m.height}">
          ${url ? `<img src="${escapeHtml(url)}" alt="" draggable="false">` : ''}
          <span class="mon-box-tag">${m.index}</span>
          <span class="mon-box-res">${m.width}×${m.height}${m.primary ? ' · Principal' : ''}</span>
        </button>`;
      }).join('')}
    </div>`;
}

function pillsHtml() {
  const ms = monitors();
  const items = [{ key: 'all', label: 'Todos' }].concat(ms.map((m) => ({ key: m.key, label: m.label })));
  return `<div class="mon-pills" role="group" aria-label="Monitor de destino">
    ${items.map((p) => `<button class="mon-pill${selectedKey === p.key ? ' active' : ''}" type="button" data-target="${escapeHtml(p.key)}" aria-pressed="${selectedKey === p.key}">${escapeHtml(p.label)}</button>`).join('')}
  </div>`;
}

function previewHtml() {
  const item = chosenItem();
  if (!item) return '<div class="empty-state"><strong>Nenhum wallpaper de imagem disponível.</strong></div>';
  const mon = selectedMonitor();
  const ratio = mon ? `${mon.width} / ${mon.height}` : '16 / 9';
  const transform = mon ? draftTransform(mon.key) : 'none';
  const label = mon ? `${mon.label} · ${mon.width}×${mon.height}${mon.primary ? ' · Principal' : ''}` : 'Todos os monitores';
  const tag = mon ? mon.label : `${monitors().length} monitores`;
  return `
    <div class="mon-preview-head">
      <span class="card-title">${icon('monitor', 16)} Prévia</span>
      <span class="chip">${escapeHtml(tag)}</span>
    </div>
    <div class="mon-frame${mon ? '' : ' is-all'}" style="aspect-ratio:${ratio}">
      <img src="${escapeHtml(item.thumb || item.url)}" alt="" draggable="false" class="${fitClass(fitDraft)}" style="transform:${transform}">
      <span class="mon-frame-tag">${escapeHtml(label)}</span>
      ${mon ? `<span class="mon-frame-zoom">${Math.round(draftFor(mon.key).zoom)}%</span>` : ''}
    </div>
    ${mon ? '' : `<p class="pers-note">${icon('info', 12)}<span>O mesmo wallpaper será aplicado em todos os monitores. Escolha um monitor para ajustar posição e zoom só nele.</span></p>`}`;
}

function controlsHtml() {
  const item = chosenItem();
  const list = images();
  if (!item) return '';
  const mon = selectedMonitor();
  const pos = mon ? draftFor(mon.key) : { x: 0, y: 0, zoom: 100 };
  const disabled = mon ? '' : ' disabled';
  const applyLabel = applying
    ? '<span class="spinner"></span> Aplicando…'
    : (mon ? `${icon('monitor', 16)} Aplicar no ${escapeHtml(mon.label)}` : `${icon('layers', 16)} Aplicar em todos os monitores`);
  return `
    <div class="pers-group" style="margin-top:0;padding-top:0;border-top:0">
      <span class="section-label">Wallpaper</span>
      <div class="mon-picked">
        <img src="${escapeHtml(item.thumb || item.url)}" alt="" draggable="false">
        <div class="mon-picked-info">
          <div class="mon-picked-name">${escapeHtml(item.title)}</div>
          <div class="mon-picked-sub">${item.width}×${item.height}</div>
        </div>
      </div>
      <div class="select-wrap" style="margin-top:9px">
        <select class="field" id="mon-wallpaper" aria-label="Wallpaper para o monitor">
          ${list.map((w) => `<option value="${escapeHtml(w.id)}"${w.id === item.id ? ' selected' : ''}>${escapeHtml(w.title)}${w.library ? ' · Biblioteca' : ''}</option>`).join('')}
        </select>
        <span style="position:absolute;right:11px;top:50%;transform:translateY(-50%);pointer-events:none;color:var(--text-3)">${icon('chevronDown', 15)}</span>
      </div>
    </div>
    <div class="pers-group">
      <span class="section-label">Aplicar em</span>
      ${pillsHtml()}
    </div>
    <div class="pers-group">
      <span class="section-label">Ajuste na tela</span>
      <div class="select-wrap">
        <select class="field" id="mon-fit" aria-label="Ajuste do wallpaper na tela">
          ${FITS.map((f) => `<option value="${f.id}"${f.id === fitDraft ? ' selected' : ''}>${f.label}</option>`).join('')}
        </select>
        <span style="position:absolute;right:11px;top:50%;transform:translateY(-50%);pointer-events:none;color:var(--text-3)">${icon('chevronDown', 15)}</span>
      </div>
    </div>
    <div class="pers-group">
      <div class="mon-pos-head">
        <span class="section-label" style="margin:0">Posição na tela</span>
        <button class="btn btn-ghost btn-xs" type="button" id="mon-reset"${disabled}>${icon('rotate', 12)} Redefinir</button>
      </div>
      ${mon ? '' : `<p class="pers-note" style="margin-top:6px">${icon('info', 12)}<span>Escolha um monitor acima para ajustar Horizontal, Vertical e Zoom.</span></p>`}
      <div class="mon-sliders${mon ? '' : ' is-disabled'}">
        <div class="slider-row">
          <div class="slider-head"><span>Horizontal</span><span class="slider-val" data-pos-val="x">${Math.round(pos.x)}</span></div>
          <input class="slider" id="mon-x" type="range" min="-50" max="50" step="1" value="${Math.round(pos.x)}" style="--fill:${((pos.x + 50) / 100) * 100}%" aria-label="Posição horizontal"${disabled}>
        </div>
        <div class="slider-row">
          <div class="slider-head"><span>Vertical</span><span class="slider-val" data-pos-val="y">${Math.round(pos.y)}</span></div>
          <input class="slider" id="mon-y" type="range" min="-50" max="50" step="1" value="${Math.round(pos.y)}" style="--fill:${((pos.y + 50) / 100) * 100}%" aria-label="Posição vertical"${disabled}>
        </div>
        <div class="slider-row">
          <div class="slider-head"><span>Zoom</span><span class="slider-val" data-pos-val="zoom">${Math.round(pos.zoom)}%</span></div>
          <input class="slider" id="mon-zoom" type="range" min="100" max="200" step="1" value="${Math.round(pos.zoom)}" style="--fill:${((pos.zoom - 100) / 100) * 100}%" aria-label="Zoom do wallpaper"${disabled}>
        </div>
      </div>
    </div>
    <div class="pers-group">
      <button class="btn btn-primary btn-lg btn-block" type="button" id="mon-apply"${applying ? ' disabled' : ''}>${applyLabel}</button>
      ${data && !data.com ? `<p class="pers-note">${icon('info', 12)}<span>Este Windows não liberou o controle por monitor; o wallpaper será aplicado em todas as telas.</span></p>` : `<p class="pers-note">${icon('info', 12)}<span>Wallpaper, posição e zoom ficam salvos por monitor. Wallpapers animados ocupam a tela inteira.</span></p>`}
    </div>`;
}

function bind(root) {
  root.querySelectorAll('[data-mon]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (selectedKey === btn.dataset.mon) return;
      selectedKey = btn.dataset.mon;
      sfx.select();
      render();
    });
  });
  root.querySelectorAll('[data-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (selectedKey === btn.dataset.target) return;
      selectedKey = btn.dataset.target;
      sfx.select();
      render();
    });
  });
  const wpSel = root.querySelector('#mon-wallpaper');
  if (wpSel) {
    wpSel.addEventListener('change', () => {
      if (!byId(wpSel.value)) return;
      chosenId = wpSel.value;
      sfx.select();
      render();
    });
  }
  const fitSel = root.querySelector('#mon-fit');
  if (fitSel) {
    fitSel.addEventListener('change', () => {
      fitDraft = FITS.some((f) => f.id === fitSel.value) ? fitSel.value : 'fill';
      sfx.select();
      const frameImg = root.querySelector('.mon-frame img');
      if (frameImg) {
        frameImg.classList.remove('is-contain', 'is-stretch');
        const cls = fitClass(fitDraft);
        if (cls) frameImg.classList.add(cls);
      }
    });
  }
  const mon = selectedMonitor();
  if (mon) {
    const bindSlider = (id, key) => {
      const input = root.querySelector(id);
      if (!input) return;
      input.addEventListener('input', () => {
        const d = draftFor(mon.key);
        d[key] = Number(input.value);
        const label = root.querySelector(`[data-pos-val="${key}"]`);
        if (label) label.textContent = key === 'zoom' ? `${d[key]}%` : String(d[key]);
        if (key === 'zoom') input.style.setProperty('--fill', `${((d[key] - 100) / 100) * 100}%`);
        else input.style.setProperty('--fill', `${((d[key] + 50) / 100) * 100}%`);
        const img = root.querySelector('.mon-frame img');
        if (img) img.style.transform = draftTransform(mon.key);
        const zoomTag = root.querySelector('.mon-frame-zoom');
        if (zoomTag) zoomTag.textContent = `${Math.round(d.zoom)}%`;
      });
      input.addEventListener('change', () => sfx.tick());
    };
    bindSlider('#mon-x', 'x');
    bindSlider('#mon-y', 'y');
    bindSlider('#mon-zoom', 'zoom');
    const reset = root.querySelector('#mon-reset');
    if (reset) {
      reset.addEventListener('click', () => {
        drafts[mon.key] = { x: 0, y: 0, zoom: 100 };
        sfx.select();
        render();
      });
    }
  }
  const applyBtn = root.querySelector('#mon-apply');
  if (applyBtn) applyBtn.addEventListener('click', applyWallpaper);
}

function render() {
  if (!rootEl) return;
  if (!data) {
    rootEl.innerHTML = `
      <div class="page">
        <div class="page-head"><div><h1 class="page-title">Monitores</h1><p class="page-sub">Detectando as telas conectadas…</p></div></div>
        <div class="card mon-loading">${loading ? `<span class="spinner"></span> Lendo monitores e wallpapers do Windows…` : escapeHtml(loadError || 'Não foi possível ler os monitores.')}</div>
      </div>`;
    return;
  }
  const ms = monitors();
  const item = chosenItem();
  rootEl.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="page-title">Monitores</h1>
          <p class="page-sub">Veja as telas conectadas, escolha o wallpaper de cada uma e ajuste posição e zoom na tela.</p>
        </div>
        <button class="btn btn-soft btn-sm" type="button" id="mon-refresh">${icon('refresh', 14)} Atualizar</button>
      </div>
      <div class="mon-layout">
        <div class="mon-left">
          <section class="card mon-card">
            <div class="mon-card-head">
              <span class="card-title">${icon('monitor', 16)} Telas detectadas</span>
              <span class="chip">${ms.length} monitor${ms.length === 1 ? '' : 'es'}</span>
            </div>
            ${diagramHtml()}
            ${pillsHtml()}
          </section>
          <section class="card mon-card" id="mon-preview">${previewHtml()}</section>
        </div>
        <aside class="card mon-card mon-controls" id="mon-controls">${item ? controlsHtml() : ''}</aside>
      </div>
    </div>`;
  bind(rootEl);
  const refresh = rootEl.querySelector('#mon-refresh');
  if (refresh) refresh.addEventListener('click', () => { sfx.click(); loadData(true); });
}

async function applyWallpaper() {
  if (applying || !data) return;
  const item = chosenItem();
  if (!item) return;
  applying = true;
  sfx.click();
  render();
  try {
    const res = await call('monitors.apply', {
      id: item.id,
      fit: fitDraft,
      monitors: selectedKey === 'all' ? 'all' : [selectedKey],
      positions: drafts,
    });
    if (!res.ok) throw new Error(res.error || 'Não foi possível aplicar o wallpaper.');
    if (res.state) store.state = res.state;
    if (res.monitors) {
      data = res.monitors;
      drafts = defaultPositions();
    }
    sfx.apply();
    toast(res.message || 'Wallpaper aplicado.', 'ok');
    refreshDesktops();
    window.dispatchEvent(new CustomEvent('clean:wallpaper-changed'));
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível aplicar o wallpaper.', 'err');
  } finally {
    applying = false;
    render();
  }
}

async function loadData(force = false) {
  if (loading) return;
  if (data && !force) return;
  loading = true;
  loadError = '';
  render();
  try {
    const res = await call('monitors.list');
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível ler os monitores.');
    data = res;
    drafts = defaultPositions();
    if (!data.monitors.some((m) => m.key === selectedKey)) selectedKey = 'all';
    fitDraft = FITS.some((f) => f.id === data.position) ? data.position : 'fill';
    const cur = byId(store.state && store.state.current_wallpaper);
    if (cur && !isLiveKind(cur.kind)) chosenId = cur.id;
    if (!chosenId || !byId(chosenId)) {
      const firstWith = data.monitors.map((m) => m.current_wallpaper_id).find((id) => id && byId(id) && !isLiveKind(byId(id).kind));
      chosenId = firstWith || (images()[0] && images()[0].id) || null;
    }
  } catch (err) {
    data = null;
    loadError = err.message || 'Não foi possível ler os monitores.';
  } finally {
    loading = false;
    render();
  }
}

export function renderMonitors(root) {
  rootEl = root;
  data = null;
  loading = false;
  loadError = '';
  selectedKey = 'all';
  chosenId = null;
  fitDraft = 'fill';
  drafts = {};
  applying = false;
  clearTimeout(loadTimer);
  loadData();
  loadTimer = setTimeout(() => { if (!data && loading) render(); }, 250);
}

export function destroyMonitors() {
  clearTimeout(loadTimer);
  rootEl = null;
}
