// Página Melhorar: mais definição para wallpapers de imagem e qualidade para os animados.
import { store, escapeHtml, formatBytes, clamp } from '../store.js';
import { icon } from '../icons.js';
import { sfx } from '../sfx.js';
import { toast } from '../ui.js';
import { call } from '../api.js';
import { refreshDesktops } from '../desktop.js';

const PRESETS = [
  { id: 'equilibrado', name: 'Equilibrado', note: 'Definição, cor e contraste na medida' },
  { id: 'nitido', name: 'Nítido', note: 'Bordas e detalhes bem mais firmes' },
  { id: 'vivido', name: 'Vívido', note: 'Cores intensas, contraste forte e brilho extra' },
  { id: 'suave', name: 'Suave', note: 'Transições macias e cores agradáveis' },
];

const RESOLUTIONS = [
  { id: 'native', name: 'Tela atual' },
  { id: 'fhd', name: 'Full HD' },
  { id: '2k', name: '2K' },
  { id: '4k', name: '4K' },
];

const LIVE_PRESETS = [
  { id: 'economico', name: 'Econômico', note: '30 fps · 72% de resolução', hint: 'Para PCs mais fracos' },
  { id: 'equilibrado', name: 'Equilibrado', note: '60 fps · 100% de resolução', hint: 'Fluido e nítido' },
  { id: 'alta', name: 'Alta definição', note: '60 fps · 125% (supersampling)', hint: 'Máxima definição' },
];

let rootEl = null;
let selectedId = null;
let preset = 'equilibrado';
let resolution = 'native';
let compare = 55;
let preview = null;
let busy = false;
let applyBusy = false;
let livePreset = 'equilibrado';
let intensity = 1;
let timers = [];

function clearTimers() {
  timers.forEach((t) => clearTimeout(t));
  timers = [];
}

function items() {
  return (store.wallpapers && store.wallpapers.items) || [];
}

function byId(id) {
  return store.wallpapersById.get(id) || null;
}

function isLiveKind(kind) {
  return kind === 'animated' || kind === 'video' || kind === 'gif';
}

function selectedItem() {
  return byId(selectedId) || store.currentWallpaper() || items()[0] || null;
}

function fmtRes(w, h) {
  return `${w || 1920} × ${h || 1080}`;
}

function renderPick() {
  const host = rootEl && rootEl.querySelector('#imp-pick-wrap');
  if (!host) return;
  const item = selectedItem();
  if (!item) {
    host.innerHTML = '';
    return;
  }
  const animated = item.kind === 'animated';
  // A galeria tem centenas de wallpapers: fica no Explorar e só aparece aqui se for o escolhido.
  const images = items().filter((w) => !isLiveKind(w.kind) && (w.source !== 'galeria' || w.id === item.id));
  const lives = items().filter((w) => isLiveKind(w.kind));
  const liveBadge = animated
    ? `<span class="wp-badge-live">${icon('play', 10)} Animado</span>`
    : item.kind === 'video'
      ? `<span class="wp-badge-live wp-badge-video">${icon('play', 10)} Vídeo</span>`
      : item.kind === 'gif' ? `<span class="wp-badge-live wp-badge-gif">${icon('play', 10)} GIF</span>` : '';
  const liveLabel = (w) => (w.kind === 'video' ? 'vídeo 4K' : w.kind === 'gif' ? 'GIF 4K' : 'animado');
  host.innerHTML = `
    <div class="improve-thumb">
      <img src="${escapeHtml(item.thumb || item.url)}" alt="" draggable="false">
      ${liveBadge}
    </div>
    <div class="select-wrap">
      <select class="field" id="imp-pick" aria-label="Escolher wallpaper para melhorar">
        <optgroup label="Imagens">
          ${images.map((w) => `<option value="${escapeHtml(w.id)}"${w.id === item.id ? ' selected' : ''}>${escapeHtml(w.title)} · ${fmtRes(w.width, w.height)}</option>`).join('')}
        </optgroup>
        <optgroup label="Animados">
          ${lives.map((w) => `<option value="${escapeHtml(w.id)}"${w.id === item.id ? ' selected' : ''}>${escapeHtml(w.title)} · ${liveLabel(w)}</option>`).join('')}
        </optgroup>
      </select>
      <span style="position:absolute;right:11px;top:50%;transform:translateY(-50%);pointer-events:none;color:var(--text-3)">${icon('chevronDown', 15)}</span>
    </div>
    <div class="improve-facts">
      <span class="chip">${animated ? 'Animado' : fmtRes(item.width, item.height)}</span>
      <span class="chip">${formatBytes(item.size)}</span>
      ${store.state.current_wallpaper === item.id ? `<span class="chip ok">${icon('check', 11)} Em uso</span>` : ''}
    </div>`;
  const sel = host.querySelector('#imp-pick');
  if (sel) {
    sel.addEventListener('change', () => {
      selectedId = sel.value;
      preview = null;
      busy = false;
      applyBusy = false;
      sfx.select();
      renderPick();
      renderMain();
    });
  }
}

function imageMainHtml(item) {
  const presetBtns = PRESETS.map((p) => `
    <button class="q-pick${preset === p.id ? ' active' : ''}" type="button" data-preset="${p.id}" aria-pressed="${preset === p.id}">
      <span class="q-name">${p.name}</span>
      <span class="q-note">${p.note}</span>
    </button>`).join('');
  const resBtns = RESOLUTIONS.map((r) => `
    <button class="seg-btn${resolution === r.id ? ' active' : ''}" type="button" data-res="${r.id}" aria-pressed="${resolution === r.id}">${r.name}</button>`).join('');
  const hasPreview = preview && preview.id === item.id;
  const afterUrl = hasPreview ? preview.url : item.url;
  const metrics = hasPreview
    ? `<div class="improve-facts">
        <span class="chip ok">${icon('check', 11)} ${fmtRes(preview.width, preview.height)}</span>
        <span class="chip">${formatBytes(preview.size)}</span>
        <span class="chip">de ${fmtRes(item.width, item.height)}</span>
        ${preview.engine === 'realesrgan' ? '<span class="chip">IA Real-ESRGAN</span>' : ''}
        ${preview.ms > 0 ? `<span class="chip">gerado em ${(preview.ms / 1000).toFixed(1).replace('.', ',')} s</span>` : ''}
      </div>`
    : `<div class="improve-facts"><span class="chip">Original: ${fmtRes(item.width, item.height)}</span><span class="chip">${formatBytes(item.size)}</span></div>`;
  return `
    <div class="improve-stage">
      <div class="ba-wrap" id="ba-wrap" style="--split:${hasPreview ? compare : 100}%">
        <img class="ba-before" src="${escapeHtml(item.url)}" alt="Antes" draggable="false">
        <img class="ba-after" src="${escapeHtml(afterUrl)}" alt="Depois" draggable="false" ${hasPreview ? '' : 'data-hidden="1"'}>
        ${hasPreview ? `<span class="ba-tag ba-tag-before">Antes</span><span class="ba-tag ba-tag-after">Depois</span><span class="ba-line"></span>` : `<span class="ba-tag ba-tag-before">Original</span>`}
      </div>
      ${hasPreview ? `
      <div class="ba-compare">
        <span>Comparar</span>
        <input class="slider" id="enh-compare" type="range" min="0" max="100" step="1" value="${compare}" style="--fill:${compare}%" aria-label="Comparar antes e depois">
      </div>` : ''}
    </div>
    <div class="pers-group">
      <span class="section-label">Qualidade</span>
      <div class="q-grid">${presetBtns}</div>
    </div>
    <div class="pers-group">
      <span class="section-label">Resolução de saída</span>
      <div class="seg" role="group" aria-label="Resolução de saída">${resBtns}</div>
      <p class="pers-note">${icon('info', 12)}<span>“Tela atual” usa a resolução do seu monitor principal. O arquivo original não é alterado.</span></p>
    </div>
    <div class="pers-group">
      <div class="improve-facts">${metrics}</div>
      <div class="improve-actions">
        <button class="btn btn-soft" type="button" id="enh-generate" ${busy ? 'disabled' : ''}>${busy ? '<span class="spinner"></span> Gerando…' : `${icon('eye', 15)} ${hasPreview ? 'Atualizar prévia' : 'Ver prévia'}`}</button>
        <button class="btn btn-primary" type="button" id="enh-apply" ${applyBusy ? 'disabled' : ''}>${applyBusy ? '<span class="spinner"></span> Gerando com IA…' : `${icon('wand', 16)} Gerar e aplicar`}</button>
      </div>
      <p class="pers-note">${icon('info', 12)}<span>Aplica em todos os monitores com o ajuste salvo (Preencher, Ajustar…). Para posição e zoom por monitor use a aba Monitores.</span></p>
    </div>`;
}

function liveMainHtml(item) {
  const isCurrent = store.state.current_wallpaper === item.id;
  if (item.kind !== 'animated') {
    // Vídeos e GIFs animados da galeria: já são 4K e tocam em loop na camada ao vivo.
    const label = item.kind === 'gif' ? 'GIF animado' : 'Vídeo';
    return `
    <div class="improve-stage">
      <div class="live-preview">
        <img src="${escapeHtml(item.thumb || item.url)}" alt="" draggable="false">
        <span class="wp-badge-live${item.kind === 'video' ? ' wp-badge-video' : ' wp-badge-gif'}">${icon('play', 10)} ${label} 4K</span>
        ${isCurrent ? `<span class="chip ok live-current">${icon('check', 12)} Em uso na área de trabalho</span>` : ''}
      </div>
    </div>
    <div class="pers-group">
      <p class="pers-note">${icon('info', 12)}<span>${label} em 4K (${fmtRes(item.width, item.height)}) reproduzido em loop na área de trabalho, sem som, com pausa automática em tela cheia, no modo bateria e com “Reduzir animações”.</span></p>
    </div>
    <div class="pers-group">
      <div class="improve-actions">
        <button class="btn btn-soft" type="button" id="live-view">${icon('monitor', 15)} Ver na área de trabalho</button>
        <button class="btn btn-primary" type="button" id="live-apply" ${busy ? 'disabled' : ''}>${busy ? '<span class="spinner"></span> Aplicando…' : (isCurrent ? `${icon('check', 16)} Reaplicar na área de trabalho` : `${icon('play', 15)} Ativar na área de trabalho`)}</button>
      </div>
      <p class="pers-note">${icon('info', 12)}<span>Para continuar ativo depois de reiniciar o PC, ligue “Abrir junto com o Windows” em Ajustes.</span></p>
    </div>`;
  }
  const cards = LIVE_PRESETS.map((p) => `
    <button class="q-pick${livePreset === p.id ? ' active' : ''}" type="button" data-live-preset="${p.id}" aria-pressed="${livePreset === p.id}">
      <span class="q-name">${p.name}</span>
      <span class="q-note">${p.note}</span>
      <span class="q-hint">${p.hint}</span>
    </button>`).join('');
  const pct = Math.round((intensity - 0.6) / 0.8 * 100);
  return `
    <div class="improve-stage">
      <div class="live-preview">
        <img src="${escapeHtml(item.url)}" alt="" draggable="false">
        <span class="wp-badge-live">${icon('play', 10)} Animado</span>
        ${isCurrent ? `<span class="chip ok live-current">${icon('check', 12)} Em uso na área de trabalho</span>` : ''}
      </div>
    </div>
    <div class="pers-group">
      <span class="section-label">Qualidade da animação</span>
      <div class="q-grid q-grid-3">${cards}</div>
    </div>
    <div class="pers-group">
      <div class="slider-row">
        <div class="slider-head"><span>Intensidade dos efeitos</span><span class="slider-val" id="live-intensity-val">${Math.round(intensity * 100)}%</span></div>
        <input class="slider" id="live-intensity" type="range" min="60" max="140" step="5" value="${Math.round(intensity * 100)}" style="--fill:${pct}%" aria-label="Intensidade dos efeitos">
      </div>
      <p class="pers-note">${icon('info', 12)}<span>Presets mudam de verdade o FPS e a resolução interna do canvas. O wallpaper animado pausa sozinho quando uma janela cobre a tela, no modo bateria e com “Reduzir animações”.</span></p>
    </div>
    <div class="pers-group">
      <div class="improve-actions">
        <button class="btn btn-soft" type="button" id="live-view">${icon('monitor', 15)} Ver na área de trabalho</button>
        <button class="btn btn-primary" type="button" id="live-apply" ${busy ? 'disabled' : ''}>${busy ? '<span class="spinner"></span> Aplicando…' : (isCurrent ? `${icon('check', 16)} Aplicar qualidade` : `${icon('play', 15)} Ativar e aplicar`)}</button>
      </div>
      <p class="pers-note">${icon('info', 12)}<span>Para continuar ativo depois de reiniciar o PC, ligue “Abrir junto com o Windows” em Ajustes.</span></p>
    </div>`;
}

function renderMain() {
  const host = rootEl && rootEl.querySelector('#imp-main');
  if (!host) return;
  const item = selectedItem();
  if (!item) {
    host.innerHTML = '<div class="empty-state"><strong>Nenhum wallpaper disponível.</strong></div>';
    return;
  }
  host.innerHTML = isLiveKind(item.kind) ? liveMainHtml(item) : imageMainHtml(item);
  bindMain(host, item);
}

function bindMain(host, item) {
  if (!isLiveKind(item.kind)) {
    host.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (preset === btn.dataset.preset) return;
        preset = btn.dataset.preset;
        preview = null;
        sfx.select();
        renderMain();
      });
    });
    host.querySelectorAll('[data-res]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (resolution === btn.dataset.res) return;
        resolution = btn.dataset.res;
        preview = null;
        sfx.select();
        renderMain();
      });
    });
    const cmp = host.querySelector('#enh-compare');
    if (cmp) {
      cmp.addEventListener('input', () => {
        compare = clamp(Number(cmp.value) || 0, 0, 100);
        const wrap = host.querySelector('#ba-wrap');
        if (wrap) wrap.style.setProperty('--split', `${compare}%`);
        cmp.style.setProperty('--fill', `${compare}%`);
      });
    }
    const genBtn = host.querySelector('#enh-generate');
    if (genBtn) genBtn.addEventListener('click', () => generatePreview(item));
    const applyBtn = host.querySelector('#enh-apply');
    if (applyBtn) applyBtn.addEventListener('click', () => applyEnhanced(item));
    return;
  }
  host.querySelectorAll('[data-live-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (livePreset === btn.dataset.livePreset) return;
      livePreset = btn.dataset.livePreset;
      sfx.select();
      renderMain();
    });
  });
  const slider = host.querySelector('#live-intensity');
  const val = host.querySelector('#live-intensity-val');
  if (slider) {
    slider.addEventListener('input', () => {
      intensity = clamp(Number(slider.value) / 100, 0.6, 1.4);
      if (val) val.textContent = `${Math.round(intensity * 100)}%`;
      slider.style.setProperty('--fill', `${clamp((intensity - 0.6) / 0.8 * 100, 0, 100)}%`);
    });
    slider.addEventListener('change', () => sfx.tick());
  }
  const viewBtn = host.querySelector('#live-view');
  if (viewBtn) {
    viewBtn.addEventListener('click', () => {
      if (!store.state || store.state.current_wallpaper !== item.id) {
        toast('Ative este wallpaper animado primeiro para vê-lo na área de trabalho.', 'info');
        return;
      }
      sfx.click();
      call('window.minimize').catch(() => {});
    });
  }
  const applyBtn = host.querySelector('#live-apply');
  if (applyBtn) applyBtn.addEventListener('click', () => applyLiveQuality(item));
}

async function generatePreview(item) {
  if (busy) return;
  busy = true;
  sfx.click();
  renderMain();
  const targetRes = resolution === 'native' ? 'na resolução da tela' : `em ${resolution === 'fhd' ? 'Full HD' : resolution === '2k' ? '2K' : '4K'}`;
  toast(`Reconstruindo o wallpaper com IA ${targetRes}. Na primeira vez pode levar alguns segundos…`, 'info', 'wand', 6000);
  try {
    const res = await call('wallpapers.enhance_preview', { id: item.id, preset, resolution });
    if (!res.ok) throw new Error(res.error || 'Não foi possível gerar a prévia.');
    preview = res;
    if (res.state) store.state = res.state;
    sfx.apply();
    const how = res.engine === 'realesrgan' ? 'com IA' : 'com ampliação';
    toast(`Prévia pronta ${how}: ${res.width}×${res.height}.`, 'ok', 'wand', 2800);
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível gerar a prévia.', 'err');
  } finally {
    busy = false;
    renderMain();
  }
}

async function applyEnhanced(item) {
  if (applyBusy) return;
  applyBusy = true;
  sfx.click();
  renderMain();
  const targetRes = resolution === 'native' ? 'na resolução da tela' : `em ${resolution === 'fhd' ? 'Full HD' : resolution === '2k' ? '2K' : '4K'}`;
  toast(`Gerando a versão melhorada com IA ${targetRes} e aplicando na área de trabalho…`, 'info', 'wand', 6000);
  try {
    const res = await call('wallpapers.enhance_apply', {
      id: item.id,
      preset,
      resolution,
      fit: (store.state && store.state.wallpaper_fit) || 'fill',
      monitors: 'all',
    });
    if (!res.ok) throw new Error(res.error || 'Não foi possível aplicar o wallpaper melhorado.');
    if (res.enhanced) preview = res.enhanced;
    if (res.state) store.state = res.state;
    sfx.apply();
    toast(res.message || 'Wallpaper melhorado aplicado.', 'ok');
    refreshDesktops();
    renderPick();
    window.dispatchEvent(new CustomEvent('clean:wallpaper-changed'));
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível aplicar o wallpaper melhorado.', 'err');
  } finally {
    applyBusy = false;
    renderMain();
  }
}

async function applyLiveQuality(item) {
  if (busy) return;
  busy = true;
  sfx.click();
  renderMain();
  try {
    const mediaLive = item.kind !== 'animated';
    let lastMsg = '';
    if (store.state.current_wallpaper !== item.id || mediaLive) {
      const res = await call('wallpapers.apply_live', { id: item.id });
      if (!res.ok) throw new Error(res.error || 'Não foi possível ativar o wallpaper animado.');
      if (res.state) store.state = res.state;
      lastMsg = res.message || '';
      refreshDesktops();
    }
    if (!mediaLive) {
      const res = await call('wallpapers.live_quality', { preset: livePreset, intensity });
      if (!res.ok) throw new Error(res.error || 'Não foi possível aplicar a qualidade.');
      if (res.state) store.state = res.state;
      lastMsg = res.message || '';
    }
    sfx.apply();
    toast(store.state.current_wallpaper === item.id && lastMsg ? lastMsg : 'Wallpaper animado ativado.', 'ok', 'play');
    renderPick();
    renderMain();
    window.dispatchEvent(new CustomEvent('clean:wallpaper-changed'));
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível aplicar a qualidade da animação.', 'err');
  } finally {
    busy = false;
    renderMain();
  }
}

export function renderImprove(root) {
  rootEl = root;
  const st = store.state || {};
  const enh = st.enhance || {};
  const lq = st.live_quality || {};
  preset = PRESETS.some((p) => p.id === enh.preset) ? enh.preset : 'equilibrado';
  resolution = RESOLUTIONS.some((r) => r.id === enh.resolution) ? enh.resolution : 'native';
  livePreset = LIVE_PRESETS.some((p) => p.id === lq.preset) ? lq.preset : 'equilibrado';
  intensity = clamp(Number(lq.intensity) || 1, 0.6, 1.4);
  const cur = store.currentWallpaper();
  selectedId = cur && cur.id ? cur.id : (items()[0] ? items()[0].id : null);
  preview = null;
  compare = 55;
  busy = false;
  applyBusy = false;
  clearTimers();

  root.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="page-title">Melhorar</h1>
          <p class="page-sub">Deixe wallpapers normais com mais definição e controle a qualidade dos animados — tudo processado no seu PC.</p>
        </div>
      </div>
      <div class="improve-layout">
        <aside class="card improve-pick">
          <span class="section-label">Wallpaper</span>
          <div id="imp-pick-wrap"></div>
          <div class="improve-pick-note">
            ${icon('info', 12)}<span>As imagens passam por super-resolução real com IA (Real-ESRGAN) na sua placa de vídeo e ainda recebem nitidez, contraste e cor. Ao aplicar direto na galeria, a ampliação automática já usa o mesmo motor. Os animados usam presets de FPS e resolução.</span>
          </div>
          <button class="btn btn-soft btn-sm btn-block" type="button" id="imp-go-gallery" style="margin-top:12px">${icon('image', 14)} Abrir galeria de wallpapers</button>
        </aside>
        <section class="card improve-main" id="imp-main"></section>
      </div>
    </div>`;

  renderPick();
  renderMain();

  const goGallery = root.querySelector('#imp-go-gallery');
  if (goGallery) {
    goGallery.addEventListener('click', () => {
      sfx.tab();
      window.dispatchEvent(new CustomEvent('clean:nav', { detail: 'explore' }));
    });
  }
}

export function destroyImprove() {
  clearTimers();
  preview = null;
  busy = false;
  applyBusy = false;
  rootEl = null;
}
