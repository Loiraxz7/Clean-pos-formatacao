// Página Personalizar: widgets, dock (inclusive modo barra de tarefas no meio), barra de tarefas do Windows, tema e o botão
// "Aplicar no Windows" (que confirma e aplica tudo de verdade no Windows).
import { store, escapeHtml, clamp } from '../store.js';
import { icon } from '../icons.js';
import { sfx } from '../sfx.js';
import { call } from '../api.js';
import {
  toast, navigate, accentSwatchesHtml, bindAccentSwatches, bindToggles, applyAppearance,
} from '../ui.js';
import { createDesktop, WIDGET_META, TASKBAR_APPS, taskbarAppMeta, DEFAULT_SLOTS, setInstalledApps } from '../desktop.js';
import { hydrateAppIcons } from '../appicons.js';

const WIDGET_STYLES = [
  { id: 'vidro', name: 'Vidro' },
  { id: 'minimal', name: 'Minimal' },
  { id: 'neon', name: 'Neon' },
  { id: 'aurora', name: 'Aurora' },
  { id: 'papel', name: 'Papel' },
];

const DOCK_STYLES = [
  { id: 'vidro', name: 'Vidro' },
  { id: 'simples', name: 'Simples' },
  { id: 'classico', name: 'Clássico' },
  { id: 'neon', name: 'Neon' },
  { id: 'bolhas', name: 'Bolhas' },
  { id: 'limpo', name: 'Limpo' },
  { id: 'faixa', name: 'Faixa' },
  { id: 'hud', name: 'HUD' },
  { id: 'blocos', name: 'Blocos' },
];

const PIN_APPS = [
  { id: 'inicio', label: 'Início', icon: 'home' },
  { id: 'explorar', label: 'Explorar', icon: 'image' },
  { id: 'melhorar', label: 'Melhorar', icon: 'wand' },
  { id: 'personalizar', label: 'Personalizar', icon: 'sliders' },
  { id: 'monitores', label: 'Monitores', icon: 'monitor' },
  { id: 'drivers', label: 'Drivers', icon: 'chip' },
  { id: 'otimizacao', label: 'Otimização', icon: 'bolt' },
  { id: 'ajustes', label: 'Ajustes', icon: 'settings' },
  { id: 'arquivos', label: 'Arquivos', icon: 'folder' },
];

const TABS = [
  { id: 'widgets', name: 'Widgets', icon: 'grid', title: 'Widgets da área de trabalho' },
  { id: 'dock', name: 'Dock', icon: 'layers', title: 'Dock' },
  { id: 'taskbar', name: 'Barra', icon: 'panelBottom', title: 'Barra de tarefas do Windows' },
  { id: 'look', name: 'Tema', icon: 'palette', title: 'Aparência e som' },
];

const TB_STYLES = [
  { id: 'auto', name: 'Padrão' },
  { id: 'transparente', name: 'Transparente' },
  { id: 'vidro', name: 'Vidro' },
  { id: 'escura', name: 'Escura' },
  { id: 'colorida', name: 'Colorida' },
];

const DEFAULT_DOCK = ['inicio', 'explorar', 'personalizar', 'otimizacao', 'ajustes', 'arquivos'];

let rootEl = null;
let desktop = null;
let activeTab = 'widgets';
let statusTimer = 0;
let statusPollTimer = 0;
let layersPollStartedAt = 0;
let hadStartingLayers = false;
let dockEditor = null;
let dockCatalog = null;
let dockCatalogLoading = false;

const tb = { data: null, draft: null, loading: false, applying: false, autoBusy: false, rev: 0, pending: false, timer: 0 };
const ap = { busy: false, appliedAt: null, pending: false, taskbarDirty: false, status: null, message: '' };

function resetState() {
  clearTimeout(tb.timer);
  clearTimeout(statusTimer);
  clearTimeout(statusPollTimer);
  layersPollStartedAt = 0;
  hadStartingLayers = false;
  Object.assign(tb, { data: null, draft: null, loading: false, applying: false, autoBusy: false, rev: 0, pending: false, timer: 0 });
  Object.assign(ap, { busy: false, appliedAt: null, pending: false, taskbarDirty: false, status: null, message: '' });
}

function hhmm(date) {
  try {
    return new Date(date).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  } catch (err) {
    return '';
  }
}

function dockList() {
  const d = (store.state && store.state.dock) || {};
  return Array.isArray(d.pinned) && d.pinned.length ? d.pinned : DEFAULT_DOCK;
}

// ------------------------------------------------------------------ aplicar
function markPending(kind = '') {
  ap.pending = true;
  if (kind === 'taskbar') ap.taskbarDirty = true;
  ap.message = '';
  renderApplyBar();
}

function markApplied(message) {
  ap.pending = false;
  ap.taskbarDirty = false;
  ap.appliedAt = new Date();
  ap.message = message || '';
  renderApplyBar();
  clearTimeout(statusTimer);
  statusTimer = setTimeout(loadApplyStatus, 1500);
}

function changed() {
  store.touch();
  markPending();
  // O estado salva em ~0,4s e liga/atualiza as camadas; acompanha o status real.
  clearTimeout(statusPollTimer);
  layersPollStartedAt = Date.now();
  statusPollTimer = setTimeout(loadApplyStatus, 950);
}

function onStateSaved() {
  // O store terminou de salvar de verdade: consulta o status na hora (sem esperar o timer).
  if (ap.pending && !ap.busy) loadApplyStatus();
}

function chipsFromStatus() {
  const s = ap.status;
  if (!s) return '';
  const out = [];
  const L = s.layers || {};
  const layersOn = !!(L.overlay || L.overlay_visible);
  const starting = !!(L.starting || (ap.pending && !layersOn && ((s.widgets && s.widgets.enabled) || (s.dock && s.dock.enabled))));
  const wStyle = WIDGET_STYLES.find((w) => w.id === (s.widgets && s.widgets.style));
  const dStyle = DOCK_STYLES.find((d) => d.id === (s.dock && s.dock.style));
  if (s.widgets && s.widgets.enabled) {
    if (layersOn) out.push({ on: true, text: `Widgets: ${wStyle ? wStyle.name : 'ativos'}` });
    else if (starting) out.push({ on: false, text: 'Widgets: preparando…' });
    else out.push({ on: false, text: 'Widgets: aguardando área de trabalho' });
  } else out.push({ on: false, text: 'Widgets desligados' });
  if (s.dock && s.dock.enabled) {
    if (layersOn) out.push({ on: true, text: `Dock: ${dStyle ? dStyle.name : 'ativo'}` });
    else if (starting) out.push({ on: false, text: 'Dock: preparando…' });
    else out.push({ on: false, text: 'Dock: aguardando área de trabalho' });
  } else out.push({ on: false, text: 'Dock desligado' });
  const tbStyle = TB_STYLES.find((t) => t.id === ((s.taskbar && s.taskbar.values && s.taskbar.values.style) || 'auto'));
  out.push({ on: true, text: `Barra: ${tbStyle ? tbStyle.name : 'Padrão'}` });
  if (s.dock && s.dock.enabled && s.dock.taskbar_mode) {
    out.push({ on: !!s.dock.taskbar_hidden, text: s.dock.taskbar_hidden ? 'Barra do Clean no meio' : 'Barra do Clean: preparando…' });
  }
  if (s.wallpaper && s.wallpaper.title) {
    const wk = s.wallpaper.kind;
    out.push({ on: true, text: wk === 'animated' || wk === 'video' || wk === 'gif' ? 'Animação ao vivo' : 'Wallpaper aplicado' });
  }
  return out.map((c) => `<span class="pa-chip${c.on ? ' on' : ' off'}"><i></i>${c.text}</span>`).join('');
}

function renderApplyBar() {
  if (!rootEl) return;
  const bar = rootEl.querySelector('#pers-apply-bar');
  const btn = rootEl.querySelector('#pers-apply-btn');
  if (bar) {
    let cls = 'ready';
    let ico = 'shieldCheck';
    let title = 'Ativo no Windows';
    let sub = 'Confira abaixo o que está valendo agora neste PC.';
    const L = (ap.status && ap.status.layers) || {};
    const wantLayers = !!((ap.status && ap.status.widgets && ap.status.widgets.enabled) || (ap.status && ap.status.dock && ap.status.dock.enabled));
    const layersOn = !!(L.overlay || L.overlay_visible);
    const starting = !ap.busy && !tb.autoBusy && !!ap.status && (L.starting || (ap.pending && wantLayers && !layersOn));
    if (ap.busy) {
      cls = 'busy';
      ico = 'refresh';
      title = 'Aplicando no Windows…';
      sub = 'Salvando preferências e atualizando widgets, dock, barra e tema.';
    } else if (tb.autoBusy) {
      cls = 'busy';
      ico = 'refresh';
      title = 'Aplicando agora no Windows…';
      sub = 'O estilo da barra entra na hora; ícones, pesquisa e botões podem reiniciar a barra por alguns segundos.';
    } else if (starting) {
      cls = 'busy';
      ico = 'refresh';
      title = 'Colocando widgets e dock na área de trabalho…';
      sub = 'Eles aparecem sobre o papel de parede em alguns segundos.';
    } else if (ap.pending) {
      cls = 'pending';
      ico = 'alert';
      title = 'Aplicando suas mudanças…';
      sub = 'Tudo entra na hora; use Aplicar no Windows para reaplicar e confirmar de uma vez.';
    } else if (ap.appliedAt) {
      cls = 'done';
      ico = 'checkCircle';
      title = `Aplicado no Windows às ${hhmm(ap.appliedAt)}`;
      sub = ap.message || 'Tudo aplicado e confirmado no Windows.';
    }
    bar.className = `pers-apply ${cls}`;
    bar.innerHTML = `
      <span class="pa-ico">${icon(ico, 18)}</span>
      <div class="pa-text"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(sub)}</span></div>
      <div class="pa-chips">${chipsFromStatus()}</div>`;
  }
  if (btn) {
    btn.disabled = !!ap.busy || tb.autoBusy;
    btn.classList.toggle('is-busy', !!ap.busy || tb.autoBusy);
    btn.innerHTML = ap.busy ? '<span class="spinner"></span> Aplicando…' : `${icon('checkCircle', 15)} Aplicar no Windows`;
  }
}

async function loadApplyStatus() {
  clearTimeout(statusPollTimer);
  try {
    const res = await call('personalize.status');
    if (res && res.ok) {
      ap.status = res;
      const L = res.layers || {};
      const wantOn = !!((res.widgets && res.widgets.enabled) || (res.dock && res.dock.enabled));
      const layersOn = !!(L.overlay || L.overlay_visible);
      const starting = !!(L.starting || (ap.pending && wantOn && !layersOn));
      const now = Date.now();
      if (starting) hadStartingLayers = true;
      let activatedNow = false;
      if (hadStartingLayers && !starting && wantOn && layersOn) {
        hadStartingLayers = false;
        activatedNow = true;
        toast('Widgets e dock ativos na área de trabalho.', 'ok', 'monitor', 3200);
      }
      // Widgets, dock, barra e tema valem na hora (não precisam do Aplicar
      // no Windows): quando o Windows confirma o que foi mudado, a pendência some sozinha.
      const layersReady = !wantOn || layersOn;
      if (!ap.busy && !tb.autoBusy && ap.pending && !ap.taskbarDirty && !starting && layersReady) {
        ap.pending = false;
        ap.appliedAt = new Date();
        ap.message = activatedNow ? 'Widgets e dock ativos na área de trabalho.' : 'Preferências aplicadas na hora.';
      }
      const elapsed = layersPollStartedAt ? now - layersPollStartedAt : 0;
      const pendingProbe = !!(ap.pending && !ap.taskbarDirty && layersPollStartedAt && elapsed < 12000);
      if ((starting || pendingProbe) && elapsed < 22000) {
        statusPollTimer = setTimeout(loadApplyStatus, 850);
      } else if (hadStartingLayers && !starting && !layersOn && !pendingProbe) {
        hadStartingLayers = false;
        if (wantOn) toast('A área de trabalho ainda não confirmou os widgets. Abra a aba Widgets e tente de novo.', 'warn', 'alert', 4200);
      }
      renderApplyBar();
    }
  } catch (err) { /* silencioso */ }
}

async function applyToWindows() {
  if (ap.busy || !store.state) return;
  ap.busy = true;
  ap.pending = false;
  renderApplyBar();
  sfx.select();
  try {
    clearTimeout(tb.timer);
    const payload = { state: store.state };
    if (tb.draft) payload.taskbar = { ...tb.draft };
    const res = await call('personalize.apply', payload);
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível aplicar no Windows.');
    if (res.state) {
      store.state = res.state;
      applyAppearance();
    }
    if (res.status) {
      ap.status = res.status;
      if (tb.data && res.status.taskbar && res.status.taskbar.values) {
        tb.data.values = { ...res.status.taskbar.values };
        if (!tb.applying) tb.draft = { ...res.status.taskbar.values };
      }
    }
    ap.appliedAt = new Date();
    ap.pending = false;
    ap.taskbarDirty = false;
    ap.message = res.message || 'Tudo aplicado e confirmado no Windows.';
    if (desktop) desktop.renderAll();
    renderPanel();
    const hasWarn = !!(res.warnings && res.warnings.length);
    toast(ap.message, hasWarn ? 'warn' : 'ok', 'checkCircle', 4600);
    if (!hasWarn) sfx.apply();
    clearTimeout(statusTimer);
    if (res.restarted) {
      statusTimer = setTimeout(() => {
        loadApplyStatus();
        loadTaskbar(true);
      }, 7000);
    } else {
      statusTimer = setTimeout(loadApplyStatus, 1200);
    }
  } catch (err) {
    sfx.error();
    ap.pending = true;
    toast(err.message || 'Não foi possível aplicar no Windows.', 'err');
  } finally {
    ap.busy = false;
    renderApplyBar();
  }
}

// ------------------------------------------------------------------ helpers
function toggleRow(path, title, sub, checked) {
  const id = 'tg-' + path.replace(/[^a-z0-9]/gi, '-');
  return `<label class="row-toggle" for="${id}">
    <span class="rt-text grow"><span class="rt-title">${title}</span><span class="rt-sub">${sub}</span></span>
    <span class="switch"><input id="${id}" type="checkbox" data-toggle="${path}"${checked ? ' checked' : ''}><span class="switch-track"></span></span>
  </label>`;
}

function sliderHtml(id, label, min, max, step, value, text, fillPct) {
  return `<div class="slider-row">
    <div class="slider-head"><span>${label}</span><span class="slider-val" id="${id}-val">${text}</span></div>
    <input class="slider" id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}" style="--fill:${fillPct}%" aria-label="${label}">
  </div>`;
}

function bindRange(panel, id, spec) {
  const input = panel.querySelector('#' + id);
  const label = panel.querySelector('#' + id + '-val');
  if (!input) return;
  const paint = () => {
    const value = Number(input.value);
    const pct = spec.max > spec.min ? ((value - spec.min) / (spec.max - spec.min)) * 100 : 0;
    input.style.setProperty('--fill', `${clamp(pct, 0, 100)}%`);
    if (label) label.textContent = spec.fmt(value);
  };
  input.addEventListener('input', () => {
    spec.set(Number(input.value));
    paint();
    if (spec.render) spec.render();
  });
  input.addEventListener('change', () => {
    sfx.tick();
    changed();
  });
  paint();
}

// ------------------------------------------------------------------ widgets
function widgetsPanelHtml() {
  const w = store.state.widgets;
  const sizePct = Math.round(clamp(Number(w.size) || 1, 0.8, 1.3) * 100);
  const opacity = Math.round(clamp(Number(w.opacity) || 88, 45, 100));
  const stylePicks = WIDGET_STYLES.map((s) => `
    <button class="style-pick${w.style === s.id ? ' active' : ''}" type="button" data-wstyle="${s.id}" aria-pressed="${w.style === s.id}">
      <div class="sp-thumb ${s.id}">12:30</div>
      <span class="sp-name">${s.name}</span>
    </button>`).join('');
  const widgetRows = ['clock', 'date', 'calendar', 'note', 'system'].map((id) => {
    const meta = WIDGET_META[id];
    const checked = !!(w.visible && w.visible[id]);
    return toggleRow(`widgets.visible.${id}`, meta.label, meta.sub, checked);
  }).join('');
  return `
    <div class="realdesk-note">${icon('monitor', 15)}<div><strong>Vale para a área de trabalho de verdade</strong><span>Os widgets ficam sobre o papel de parede do Windows, atrás dos ícones e das janelas abertas. Você pode arrastá-los direto na área de trabalho para mudar de lugar.</span></div></div>
    <div class="pers-group">
      <span class="section-label">Estilo dos widgets</span>
      <div class="style-grid style-grid-5">${stylePicks}</div>
    </div>
    <div class="pers-group">
      <span class="section-label">Tamanho e transparência</span>
      ${sliderHtml('wg-size', 'Tamanho dos widgets', 80, 130, 5, sizePct, `${sizePct}%`, ((sizePct - 80) / 50) * 100)}
      ${sliderHtml('wg-opacity', 'Opacidade dos widgets', 45, 100, 1, opacity, `${opacity}%`, ((opacity - 45) / 55) * 100)}
    </div>
    <div class="pers-group">
      <span class="section-label">Widgets na área de trabalho</span>
      <div class="pers-stack">
        ${toggleRow('widgets.enabled', 'Mostrar widgets na área de trabalho', 'Liga ou desliga todos de uma vez', w.enabled !== false)}
        ${widgetRows}
      </div>
    </div>
    <div class="pers-group">
      <span class="section-label">Relógio</span>
      <div class="pers-stack">
        ${toggleRow('widgets.clock24', 'Formato 24 horas', 'Desligue para usar o formato 12 horas', w.clock24 !== false)}
        ${toggleRow('widgets.show_seconds', 'Mostrar segundos', 'Exibe os segundos ao lado das horas', !!w.show_seconds)}
      </div>
    </div>
    <div class="pers-group">
      <span class="section-label">Nota rápida</span>
      <textarea class="field" id="pers-note" rows="3" maxlength="400" placeholder="Escreva um lembrete para aparecer na prévia…" spellcheck="false"></textarea>
    </div>`;
}

function bindWidgetsPanel(panel) {
  const noteInput = panel.querySelector('#pers-note');
  if (noteInput) {
    noteInput.value = store.state.widgets.note || '';
    noteInput.addEventListener('input', () => {
      store.state.widgets.note = noteInput.value;
      const previewNote = rootEl.querySelector('#pers-desktop .dw-note .dw-note-text');
      if (previewNote && previewNote.value !== noteInput.value) previewNote.value = noteInput.value;
      changed();
    });
  }
  panel.querySelectorAll('[data-wstyle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.wstyle;
      if (store.state.widgets.style === id) return;
      store.state.widgets.style = id;
      panel.querySelectorAll('[data-wstyle]').forEach((b) => {
        const active = b.dataset.wstyle === id;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      sfx.select();
      if (desktop) desktop.renderWidgets();
      changed();
    });
  });
  bindRange(panel, 'wg-size', {
    min: 80, max: 130,
    fmt: (v) => `${v}%`,
    set: (v) => { store.state.widgets.size = clamp(v, 80, 130) / 100; },
    render: () => { if (desktop) desktop.renderWidgets(); },
  });
  bindRange(panel, 'wg-opacity', {
    min: 45, max: 100,
    fmt: (v) => `${v}%`,
    set: (v) => { store.state.widgets.opacity = clamp(v, 45, 100); },
    render: () => { if (desktop) desktop.renderWidgets(); },
  });
  bindToggles(panel, () => {
    if (desktop) desktop.renderWidgets();
    changed();
  });
}

// --------------------------------------------------------------------- dock
function dockSlots() {
  const d = (store.state && store.state.dock) || {};
  return Array.isArray(d.slots) && d.slots.length ? d.slots.slice() : DEFAULT_SLOTS.slice();
}

function slotMeta(id) {
  const d = (store.state && store.state.dock) || {};
  return taskbarAppMeta(id, d.custom || []) || { label: id, short: id, icon: 'apps', color: 'custom' };
}

function slotChipHtml(id) {
  const m = slotMeta(id);
  return `<span class="slot-chip"${m.color ? ` data-color="${escapeHtml(m.color)}"` : ''}>${icon(m.icon || 'apps', 12)}<span>${escapeHtml(m.short || m.label || id)}</span></span>`;
}

function dockPanelHtml() {
  const d = store.state.dock;
  const picks = DOCK_STYLES.map((s) => `
    <button class="dock-pick${d.style === s.id ? ' active' : ''}" type="button" data-dockstyle="${s.id}" aria-pressed="${d.style === s.id}" title="${s.name}">
      <span class="dp-thumb" data-style="${s.id}"><i></i><i></i><i></i><i></i></span>
      <span class="dp-name">${s.name}</span>
    </button>`).join('');
  const size = clamp(Number(d.icon_size) || 44, 32, 64);
  const grow = clamp(Number(d.grow) || 0, 0, 40);
  const bg = clamp(Number(d.bg_opacity) || 85, 35, 100);
  const pinned = dockList();
  const pins = PIN_APPS.map((a) => `
    <button class="pin-chip${pinned.includes(a.id) ? ' active' : ''}" type="button" data-pin="${a.id}" aria-pressed="${pinned.includes(a.id)}" title="${a.label}">
      ${icon(a.icon, 13)}<span>${a.label}</span>
    </button>`).join('');
  const enabled = d.enabled !== false;
  const tbMode = !!d.taskbar_mode;
  const slots = dockSlots();
  const slotPreview = slots.map((id) => slotChipHtml(id)).join('') || '<span class="slot-empty">Nenhum app escolhido ainda.</span>';
  return `
    <div class="pers-group">
      <span class="section-label">Barra de tarefas no meio</span>
      <div class="pers-stack">
        ${toggleRow('dock.taskbar_mode', 'Modo barra de tarefas no meio', 'Transforma o dock em uma barra de vidro azul centralizada, com Iniciar, busca, apps e bandeja. A barra real do Windows fica escondida enquanto o modo está ligado.', tbMode)}
        ${tbMode ? toggleRow('dock.show_search', 'Mostrar pílula de busca', 'Botão Buscar na barra (abre a busca do Windows)', d.show_search !== false) : ''}
      </div>
      <div class="slot-preview" aria-label="Apps na barra">${slotPreview}</div>
      <button class="btn btn-soft btn-sm btn-block" type="button" id="dock-edit-slots" style="margin-top:10px">${icon('grid', 14)} Escolher apps de cada slot</button>
      <p class="pers-note">${icon('info', 12)}<span>${tbMode ? 'Monte a barra do seu jeito: escolha o app de cada slot, reordene ou adicione apps do PC.' : 'Ligue o modo para ter uma barra de vidro centralizada como nas prévias do Windows Glass.'}</span></p>
    </div>
    <div class="pers-group">
      <span class="section-label">Estilo do dock</span>
      <div class="dock-style-grid">${picks}</div>
    </div>
    <div class="pers-group">
      <span class="section-label">Aparência do dock</span>
      ${sliderHtml('dock-size', 'Tamanho dos ícones', 32, 64, 2, size, `${size} px`, ((size - 32) / 32) * 100)}
      ${sliderHtml('dock-grow', 'Quanto crescem com o mouse', 0, 40, 2, grow, `+${grow}%`, (grow / 40) * 100)}
      ${sliderHtml('dock-bg', 'Opacidade do fundo', 35, 100, 1, bg, `${bg}%`, ((bg - 35) / 65) * 100)}
      <p class="pers-note">${icon('info', 12)}<span>O crescimento com o mouse vale para os estilos Vidro, Simples, Clássico, Neon, Bolhas, Limpo, Faixa, HUD e Blocos quando "Efeito lupa" está ligado.</span></p>
    </div>
    <div class="pers-group">
      <span class="section-label">Apps no dock</span>
      <div class="pin-grid">${pins}</div>
    </div>
    <div class="pers-group">
      <span class="section-label">Comportamento</span>
      <div class="pers-stack">
        ${toggleRow('dock.enabled', 'Mostrar dock na área de trabalho', 'Exibe o dock sobre o papel de parede, acima da barra de tarefas', enabled)}
        ${toggleRow('dock.overlay_taskbar', 'Ficar acima da barra de tarefas', 'Desligue para encostar o dock no rodapé da tela', d.overlay_taskbar !== false)}
        ${toggleRow('dock.magnify', 'Efeito lupa', 'Amplia o ícone ao passar o mouse', !!d.magnify)}
        ${toggleRow('dock.show_labels', 'Mostrar nomes', 'Exibe o nome do app ao passar o mouse', !!d.show_labels)}
        ${toggleRow('dock.active_only', 'Realçar app ativo', 'Brilho extra no ícone da página aberta', !!d.active_only)}
        ${toggleRow('dock.autohide', 'Ocultar automaticamente', 'Dock discreto até o mouse passar', !!d.autohide)}
      </div>
      <button class="btn btn-soft btn-sm btn-block" type="button" id="dock-power" style="margin-top:10px">${icon('power', 14)} ${enabled ? 'Desligar o dock' : 'Ligar o dock'}</button>
    </div>`;
}

function bindDockPanel(panel) {
  panel.querySelectorAll('[data-dockstyle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.dockstyle;
      if (store.state.dock.style === id) return;
      store.state.dock.style = id;
      panel.querySelectorAll('[data-dockstyle]').forEach((b) => {
        const active = b.dataset.dockstyle === id;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      sfx.select();
      if (desktop) desktop.renderDock();
      changed();
    });
  });
  panel.querySelectorAll('[data-pin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.pin;
      if (!PIN_APPS.some((a) => a.id === id)) return;
      let list = dockList().slice();
      if (list.includes(id)) {
        if (list.length <= 1) {
          sfx.error();
          toast('Deixe pelo menos um app no dock.', 'warn', 'alert', 2400);
          return;
        }
        list = list.filter((x) => x !== id);
      } else {
        list.push(id);
      }
      // mantém a ordem visual dos apps do dock
      list = PIN_APPS.map((a) => a.id).filter((x) => list.includes(x));
      store.state.dock.pinned = list;
      const on = list.includes(id);
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
      sfx.toggle(on);
      if (desktop) desktop.renderDock();
      changed();
    });
  });
  bindRange(panel, 'dock-size', {
    min: 32, max: 64,
    fmt: (v) => `${v} px`,
    set: (v) => { store.state.dock.icon_size = clamp(v, 32, 64); },
    render: () => { if (desktop) desktop.renderDock(); },
  });
  bindRange(panel, 'dock-grow', {
    min: 0, max: 40,
    fmt: (v) => `+${v}%`,
    set: (v) => { store.state.dock.grow = clamp(v, 0, 40); },
    render: () => { if (desktop) desktop.renderDock(); },
  });
  bindRange(panel, 'dock-bg', {
    min: 35, max: 100,
    fmt: (v) => `${v}%`,
    set: (v) => { store.state.dock.bg_opacity = clamp(v, 35, 100); },
    render: () => { if (desktop) desktop.renderDock(); },
  });
  bindToggles(panel, (path) => {
    if (desktop) {
      desktop.syncDockVisibility();
      desktop.renderDock();
      desktop.layoutChanged();
    }
    changed();
    if (path === 'dock.taskbar_mode') {
      if (!store.state.dock.taskbar_mode) dockEditor = null;
      renderPanel();
    }
  });
  const editSlots = panel.querySelector('#dock-edit-slots');
  if (editSlots) {
    editSlots.addEventListener('click', () => {
      sfx.tab();
      dockEditor = { selected: -1 };
      ensureDockCatalog();
      renderPanel();
    });
  }
  const power = panel.querySelector('#dock-power');
  if (power) {
    power.addEventListener('click', () => {
      const next = !(store.state.dock.enabled !== false);
      store.state.dock.enabled = next;
      sfx.toggle(next);
      if (desktop) {
        desktop.syncDockVisibility();
        desktop.renderDock();
        desktop.layoutChanged();
      }
      renderPanel();
      changed();
    });
  }
}

// ------------------------------------------------- editor de slots da barra
const SLOT_FALLBACK = Object.keys(TASKBAR_APPS)
  .filter((id) => id !== 'sys:start' && id !== 'sys:search')
  .map((id) => ({ id, ...TASKBAR_APPS[id], group: 'Windows', description: '' }));

async function ensureDockCatalog(force = false) {
  if ((dockCatalog && !force) || dockCatalogLoading) return;
  dockCatalogLoading = true;
  try {
    const res = await call('dock.catalog');
    if (res && res.ok && Array.isArray(res.apps)) {
      dockCatalog = { apps: res.apps };
      // mantém o mesmo catálogo de instalados usado pela barra/prévia (ícone e rótulo)
      try { setInstalledApps(res.apps); } catch (err) { /* ok */ }
    }
  } catch (err) { /* usa o catálogo local */ }
  dockCatalogLoading = false;
  if (activeTab === 'dock' && dockEditor) renderPanel();
}

function dockCatalogApps() {
  return dockCatalog && Array.isArray(dockCatalog.apps) ? dockCatalog.apps : SLOT_FALLBACK;
}

function dockEditorHtml() {
  const slots = dockSlots();
  const custom = Array.isArray(store.state.dock.custom) ? store.state.dock.custom : [];
  const sel = dockEditor && Number.isInteger(dockEditor.selected) ? dockEditor.selected : -1;
  const hasSel = sel >= 0 && sel < slots.length;
  const rows = slots.map((id, i) => {
    const m = slotMeta(id);
    const inst = String(id).startsWith('app:');
    return `<div class="slot-row${sel === i ? ' selected' : ''}" data-slot-row="${i}" role="button" tabindex="0" aria-pressed="${sel === i}" title="Clique para escolher e depois clique em um app para trocar">
      <span class="slot-row-ico" data-color="${escapeHtml(m.color || 'custom')}"${inst ? ` data-icon-app="${escapeHtml(id)}"` : ''}>${icon(m.icon || 'apps', 15)}</span>
      <span class="slot-row-text"><b>${escapeHtml(m.label || id)}</b><small>Slot ${i + 1}${m.kind === 'custom' ? ' · app do PC' : ''}</small></span>
      <button class="slot-mini" type="button" data-slot-up="${i}" title="Mover para a esquerda" aria-label="Mover para a esquerda" ${i === 0 ? 'disabled' : ''}>${icon('chevronLeft', 13)}</button>
      <button class="slot-mini" type="button" data-slot-down="${i}" title="Mover para a direita" aria-label="Mover para a direita" ${i === slots.length - 1 ? 'disabled' : ''}>${icon('chevronRight', 13)}</button>
      <button class="slot-mini danger" type="button" data-slot-remove="${i}" title="Remover da barra" aria-label="Remover da barra" ${slots.length <= 1 ? 'disabled' : ''}>${icon('x', 13)}</button>
    </div>`;
  }).join('');
  const groups = new Map();
  dockCatalogApps().forEach((a) => {
    const g = a.group || 'Apps';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(a);
  });
  if (custom.length) {
    const list = groups.get('Meus apps') || [];
    custom.forEach((c) => {
      if (!list.some((a) => a.id === c.id)) list.push({ id: c.id, label: c.label || 'App', short: c.label || 'App', icon: 'apps', color: 'custom', group: 'Meus apps', description: c.path || '', kind: 'custom' });
    });
    groups.set('Meus apps', list);
  }
  const groupHtml = Array.from(groups.entries()).map(([name, apps]) => `
    <div class="slot-group">
      <span class="slot-group-name">${escapeHtml(name === 'Instalados' ? 'Apps instalados' : name)}</span>
      <div class="slot-apps">${apps.map((a) => {
        const inst = String(a.id).startsWith('app:') && a.icon !== 'file';
        return `
        <button class="slot-app" type="button" data-slot-app="${escapeHtml(a.id)}" title="${escapeHtml(a.description || a.label || a.id)}">
          <span class="slot-app-ico" data-color="${escapeHtml(a.color || 'custom')}"${inst ? ` data-icon-app="${escapeHtml(a.id)}"` : ''}>${icon(a.icon || 'apps', 17)}</span>
          <span>${escapeHtml(a.short || a.label || a.id)}</span>
        </button>`; }).join('')}</div>
    </div>`).join('');
  const hint = hasSel
    ? `Slot ${sel + 1} selecionado. Clique em um app para colocá-lo nele.`
    : (slots.length >= 12 ? 'A barra está cheia (12 apps). Remova um para adicionar outro.' : 'Clique em um slot para trocar o app dele, ou em um app para adicionar ao final da barra.');
  return `
    <div class="dock-editor-head">
      <button class="btn btn-soft btn-sm" type="button" id="dock-editor-back">${icon('chevronLeft', 13)} Voltar</button>
      <span class="section-label">Apps da barra</span>
    </div>
    <p class="pers-note">${icon('info', 12)}<span>${escapeHtml(hint)}</span></p>
    <div class="slot-list">${rows}</div>
    ${groupHtml}
    <div class="slot-editor-actions">
      <button class="btn btn-primary btn-sm" type="button" id="dock-pick-pc">${icon('folder', 13)} Escolher app do PC…</button>
      <button class="btn btn-soft btn-sm" type="button" id="dock-slots-reset">${icon('rotate', 13)} Restaurar padrão</button>
    </div>
    ${dockCatalogLoading ? '<p class="pers-note slot-loading"><span class="spinner"></span> Carregando apps do Windows…</p>' : ''}`;
}

function setDockSlots(next, selected) {
  const d = store.state.dock;
  d.slots = next.slice(0, 12);
  if (typeof selected === 'number') {
    d.slots = d.slots.length ? d.slots : DEFAULT_SLOTS.slice();
    if (dockEditor) dockEditor.selected = Math.max(-1, Math.min(selected, d.slots.length - 1));
  }
  if (desktop) desktop.renderDock();
  changed();
}

function placeDockSlot(appId) {
  const d = store.state.dock;
  const slots = dockSlots();
  const sel = dockEditor && Number.isInteger(dockEditor.selected) ? dockEditor.selected : -1;
  let idx;
  if (sel >= 0 && sel < slots.length) {
    slots[sel] = appId;
    idx = sel;
  } else if (slots.length >= 12) {
    sfx.error();
    toast('A barra já tem 12 apps. Remova um para adicionar outro.', 'warn', 'alert', 2800);
    return false;
  } else {
    slots.push(appId);
    idx = slots.length - 1;
  }
  setDockSlots(slots, idx);
  return true;
}

function bindDockEditor(panel) {
  const back = panel.querySelector('#dock-editor-back');
  if (back) {
    back.addEventListener('click', () => {
      sfx.tab();
      dockEditor = null;
      renderPanel();
    });
  }
  panel.querySelectorAll('[data-slot-row]').forEach((row) => {
    const pick = () => {
      const i = Number(row.dataset.slotRow);
      if (!dockEditor) return;
      dockEditor.selected = dockEditor.selected === i ? -1 : i;
      sfx.click();
      renderPanel();
    };
    row.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-slot-up],[data-slot-down],[data-slot-remove]')) return;
      pick();
    });
    row.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(); }
    });
  });
  panel.querySelectorAll('[data-slot-up]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const i = Number(btn.dataset.slotUp);
      const slots = dockSlots();
      if (i <= 0 || i >= slots.length) return;
      [slots[i - 1], slots[i]] = [slots[i], slots[i - 1]];
      sfx.click();
      setDockSlots(slots, dockEditor && dockEditor.selected === i ? i - 1 : (dockEditor && dockEditor.selected === i - 1 ? i : (dockEditor ? dockEditor.selected : -1)));
      renderPanel();
    });
  });
  panel.querySelectorAll('[data-slot-down]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const i = Number(btn.dataset.slotDown);
      const slots = dockSlots();
      if (i < 0 || i >= slots.length - 1) return;
      [slots[i + 1], slots[i]] = [slots[i], slots[i + 1]];
      sfx.click();
      setDockSlots(slots, dockEditor && dockEditor.selected === i ? i + 1 : (dockEditor && dockEditor.selected === i + 1 ? i : (dockEditor ? dockEditor.selected : -1)));
      renderPanel();
    });
  });
  panel.querySelectorAll('[data-slot-remove]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const i = Number(btn.dataset.slotRemove);
      const slots = dockSlots();
      if (slots.length <= 1 || i < 0 || i >= slots.length) {
        sfx.error();
        toast('Deixe pelo menos um app na barra.', 'warn', 'alert', 2400);
        return;
      }
      slots.splice(i, 1);
      sfx.toggle(false);
      const sel = dockEditor ? dockEditor.selected : -1;
      setDockSlots(slots, sel === i ? -1 : (sel > i ? sel - 1 : sel));
      renderPanel();
    });
  });
  panel.querySelectorAll('[data-slot-app]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (placeDockSlot(btn.dataset.slotApp)) {
        sfx.select();
        renderPanel();
      }
    });
  });
  const pickPc = panel.querySelector('#dock-pick-pc');
  if (pickPc) {
    pickPc.addEventListener('click', async () => {
      if (pickPc.disabled) return;
      pickPc.disabled = true;
      pickPc.innerHTML = '<span class="spinner"></span> Abrindo seletor…';
      try {
        const res = await call('dock.pick_app');
        if (res && res.ok && !res.cancelled && res.id && res.path) {
          const d = store.state.dock;
          const custom = Array.isArray(d.custom) ? d.custom.slice() : [];
          if (!custom.some((c) => c.id === res.id)) custom.push({ id: res.id, label: res.label || 'App', path: res.path });
          d.custom = custom;
          if (placeDockSlot(res.id)) {
            sfx.select();
            toast(`“${res.label || 'App'}” adicionado à barra.`, 'ok', 'checkCircle', 2600);
          }
        } else if (res && res.ok === false) {
          sfx.error();
          toast(res.error || 'Não foi possível escolher o app.', 'err');
        }
      } catch (err) {
        sfx.error();
        toast(err.message || 'Não foi possível escolher o app.', 'err');
      }
      if (activeTab === 'dock' && dockEditor) renderPanel();
    });
  }
  const reset = panel.querySelector('#dock-slots-reset');
  if (reset) {
    reset.addEventListener('click', () => {
      sfx.toggle(true);
      if (dockEditor) dockEditor.selected = -1;
      setDockSlots(DEFAULT_SLOTS.slice(), -1);
      renderPanel();
    });
  }
}

// ---------------------------------------------------------- barra de tarefas
function segHtml(key, options, value) {
  return `<div class="seg" role="group">${options.map((o) => `<button class="seg-btn${value === o.id ? ' active' : ''}" type="button" data-tb-seg="${key}" data-val="${o.id}" aria-pressed="${value === o.id}">${o.name}</button>`).join('')}</div>`;
}

function tbToggle(key, title, sub, checked, attr) {
  const a = attr || `data-tb-toggle="${key}"`;
  return `<label class="row-toggle">
    <span class="rt-text grow"><span class="rt-title">${title}</span><span class="rt-sub">${sub}</span></span>
    <span class="switch"><input type="checkbox" ${a}${checked ? ' checked' : ''}><span class="switch-track"></span></span>
  </label>`;
}

function taskbarPanelHtml() {
  if (!tb.data || !tb.draft) return '<div class="pers-loading"><span class="spinner"></span> Lendo a barra de tarefas…</div>';
  const v = tb.draft;
  const d = tb.data;
  const styles = TB_STYLES.map((s) => `
    <button class="tb-style${v.style === s.id ? ' active' : ''}" type="button" data-tb-style="${s.id}" aria-pressed="${v.style === s.id}" title="${s.name}">
      <span class="tbs-swatch tbs-${s.id}"></span>
      <span class="tbs-name">${s.name}</span>
    </button>`).join('');
  const alignGroup = d.is_win11
    ? `<div class="pers-group"><span class="section-label">Alinhamento dos ícones</span>${segHtml('alignment', [{ id: 'left', name: 'Esquerda' }, { id: 'center', name: 'Centro' }], v.alignment)}</div>`
    : '';
  const widgetsToggle = d.widgets_supported
    ? tbToggle('widgets', 'Mostrar widgets', 'Botão de widgets na barra (Windows 11)', !!v.widgets)
    : '';
  const centerOn = !!(store.state && store.state.dock && store.state.dock.center_taskbar);
  const centerToggle = d.is_win11
    ? ''
    : tbToggle('center', 'Centralizar barra de tarefas', 'Centraliza os ícones da barra de tarefas real do Windows, sem trocar o visual e sem usar o dock ou o Windows Glass', centerOn, 'data-tb-center');
  return `
    <div class="pers-group">
      <span class="section-label">Prévia</span>
      <div class="tbp" id="tb-preview" aria-hidden="true">
        <div class="tbp-wall"></div>
        <div class="tbp-win"><i></i><i></i><i></i></div>
        <div class="tbp-taskbar">
          <div class="tbp-group">
            <span class="tbp-start"></span>
            <span class="tbp-search"></span>
            <span class="tbp-app"></span><span class="tbp-app"></span><span class="tbp-app"></span><span class="tbp-app"></span>
          </div>
          <div class="tbp-tray"><span class="tbp-tv"></span><span class="tbp-wid"></span><span class="tbp-clock"></span></div>
        </div>
      </div>
    </div>
    <div class="pers-group">
      <span class="section-label">Estilo da barra</span>
      <div class="tb-style-grid">${styles}</div>
    </div>
    ${alignGroup}
    <div class="pers-group">
      <span class="section-label">Pesquisa na barra</span>
      ${segHtml('search', [{ id: 'box', name: 'Caixa' }, { id: 'icon', name: 'Ícone' }, { id: 'hidden', name: 'Oculta' }], v.search)}
    </div>
    <div class="pers-group">
      <span class="section-label">Comportamento</span>
      <div class="pers-stack">
        ${centerToggle}
        ${tbToggle('small_icons', 'Ícones pequenos', 'Diminui os ícones e botões da barra', !!v.small_icons)}
        ${tbToggle('auto_hide', 'Ocultar automaticamente', 'A barra aparece quando o mouse vai até a borda', !!v.auto_hide)}
        ${tbToggle('animations', 'Animações da barra', 'Efeitos ao minimizar e passar o mouse', !!v.animations)}
        ${tbToggle('task_view', 'Botão de tarefas', 'Mostra o botão de visão de tarefas', !!v.task_view)}
        ${widgetsToggle}
      </div>
    </div>
    <div class="pers-group">
      <button class="btn btn-soft btn-sm btn-block" type="button" id="tb-reset">${icon('rotate', 14)} Restaurar padrão do Windows</button>
      <p class="pers-note">${icon('info', 12)}<span>As mudanças da barra entram na hora: o estilo (transparente, vidro, escura, colorida) aparece imediatamente. Ícones, pesquisa e botões podem reiniciar a barra por alguns segundos — widgets e dock voltam sozinhos.</span></p>
    </div>`;
}

function updateTbPreview() {
  const el = rootEl && rootEl.querySelector('#tb-preview');
  if (!el || !tb.draft) return;
  const v = tb.draft;
  const centerOn = !!(store.state && store.state.dock && store.state.dock.center_taskbar);
  el.dataset.style = v.style;
  el.dataset.align = centerOn ? 'center' : v.alignment;
  el.dataset.small = String(!!v.small_icons);
  el.dataset.autohide = String(!!v.auto_hide);
  el.dataset.search = v.search;
  el.dataset.widgets = String(!!v.widgets);
  el.dataset.taskview = String(!!v.task_view);
}

async function loadTaskbar(force = false) {
  if (tb.loading || (tb.data && !force)) return;
  tb.loading = true;
  try {
    const res = await call('taskbar.get');
    if (res && res.ok) {
      tb.data = res;
      tb.draft = { ...res.values };
    }
  } catch (err) {
    tb.data = null;
    if (activeTab === 'taskbar') toast(err.message || 'Não foi possível ler a barra de tarefas.', 'err');
  } finally {
    tb.loading = false;
    if (activeTab === 'taskbar') renderPanel();
  }
}

function scheduleTaskbarApply(delay = 520) {
  clearTimeout(tb.timer);
  tb.timer = setTimeout(() => { autoApplyTaskbar(); }, delay);
}

async function autoApplyTaskbar() {
  if (!tb.draft) return;
  if (ap.busy || tb.autoBusy) {
    // Aplicação manual em andamento: tenta de novo assim que terminar.
    scheduleTaskbarApply(400);
    return;
  }
  const rev = tb.rev;
  tb.autoBusy = true;
  ap.pending = true;
  ap.taskbarDirty = true;
  renderApplyBar();
  try {
    const res = await call('taskbar.apply', {
      values: { ...tb.draft },
      accent: (store.state && store.state.accent) || 'mono',
    });
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível aplicar a barra de tarefas.');
    if (tb.data && res.values) tb.data.values = { ...res.values };
    const styleLabel = (TB_STYLES.find((t) => t.id === ((res.values && res.values.style) || 'auto')) || {}).name || 'Padrão';
    ap.appliedAt = new Date();
    ap.pending = false;
    ap.taskbarDirty = false;
    if (res.restarted) {
      ap.message = 'Ajuste da barra aplicado. A barra reiniciou por alguns segundos — widgets e dock voltam sozinhos em seguida.';
      toast(ap.message, 'ok', 'panelBottom', 3600);
      sfx.apply();
      clearTimeout(statusTimer);
      statusTimer = setTimeout(() => {
        loadApplyStatus();
        loadTaskbar(true);
        if (desktop) desktop.renderAll();
      }, 5200);
    } else if (res.unchanged) {
      ap.message = 'Barra de tarefas (já estava assim).';
      loadApplyStatus();
    } else if (res.live_style) {
      ap.message = `Barra de tarefas: estilo ${styleLabel} aplicado na hora.`;
      toast(ap.message, 'ok', 'checkCircle', 2200);
      sfx.apply();
      clearTimeout(statusTimer);
      statusTimer = setTimeout(loadApplyStatus, 900);
    } else {
      ap.message = 'Barra de tarefas atualizada.';
      toast(ap.message, 'ok', 'checkCircle', 2200);
      sfx.apply();
      clearTimeout(statusTimer);
      statusTimer = setTimeout(loadApplyStatus, 900);
    }
  } catch (err) {
    ap.pending = true;
    ap.taskbarDirty = true;
    sfx.error();
    toast(err.message || 'Não foi possível aplicar a barra de tarefas.', 'err');
  } finally {
    tb.autoBusy = false;
    renderApplyBar();
    if (tb.rev !== rev) scheduleTaskbarApply(120);
  }
}

async function resetTaskbar() {
  clearTimeout(tb.timer);
  try {
    sfx.click();
    const res = await call('taskbar.reset');
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível restaurar.');
    tb.data = res;
    tb.draft = { ...res.values };
    if (store.state && store.state.dock && (store.state.dock.taskbar_mode || store.state.dock.center_taskbar)) {
      store.state.dock.taskbar_mode = false;
      store.state.dock.center_taskbar = false;
      if (desktop) {
        desktop.syncDockVisibility();
        desktop.renderDock();
        desktop.layoutChanged();
      }
      store.touch();
      updateTbPreview();
    }
    if (activeTab === 'taskbar') renderPanel();
    markApplied('Barra de tarefas restaurada para o padrão do Windows.');
    toast('Barra de tarefas restaurada para o padrão do Windows.', 'ok', 'rotate');
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível restaurar a barra de tarefas.', 'err');
  }
}

function bindTaskbarPanel(panel) {
  if (!tb.data || !tb.draft) {
    if (!tb.loading) loadTaskbar();
    return;
  }
  updateTbPreview();
  panel.querySelectorAll('[data-tb-style]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (tb.draft.style === btn.dataset.tbStyle) return;
      tb.draft.style = btn.dataset.tbStyle;
      tb.rev += 1;
      sfx.select();
      renderPanel();
      markPending('taskbar');
      scheduleTaskbarApply(140);
    });
  });
  panel.querySelectorAll('[data-tb-seg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.tbSeg;
      if (tb.draft[key] === btn.dataset.val) return;
      tb.draft[key] = btn.dataset.val;
      tb.rev += 1;
      sfx.select();
      panel.querySelectorAll(`[data-tb-seg="${key}"]`).forEach((b) => {
        const on = b.dataset.val === tb.draft[key];
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      });
      updateTbPreview();
      markPending('taskbar');
      scheduleTaskbarApply(420);
    });
  });
  panel.querySelectorAll('input[data-tb-toggle]').forEach((input) => {
    input.addEventListener('change', () => {
      tb.draft[input.dataset.tbToggle] = input.checked;
      tb.rev += 1;
      sfx.toggle(input.checked);
      updateTbPreview();
      markPending('taskbar');
      scheduleTaskbarApply(420);
    });
  });
  const centerInput = panel.querySelector('input[data-tb-center]');
  if (centerInput) {
    centerInput.addEventListener('change', () => {
      if (!store.state) return;
      const on = !!centerInput.checked;
      if (!store.state.dock) store.state.dock = {};
      // A centralização age somente na barra real do Windows: não liga o dock,
      // não ativa o modo vidro/Glass e não mexe em dock.enabled/taskbar_mode.
      store.state.dock.center_taskbar = on;
      sfx.toggle(on);
      updateTbPreview();
      changed();
      store.touch({ immediate: true });
      toast(on ? 'Ícones da barra de tarefas centralizados.' : 'Barra de tarefas de volta ao padrão do Windows.', 'ok', 'checkCircle', 2400);
    });
  }
  const resetBtn = panel.querySelector('#tb-reset');
  if (resetBtn) resetBtn.addEventListener('click', resetTaskbar);
}

// --------------------------------------------------------------------- tema
function lookPanelHtml() {
  const s = store.state;
  const wp = store.currentWallpaper();
  const applied = !!(s.current_wallpaper && (store.wallpapersById.has(s.current_wallpaper) || store.libraryById.has(s.current_wallpaper)));
  const live = s.live_quality || {};
  const intensity = Math.max(0.6, Math.min(1.4, Number(live.intensity == null ? 1 : live.intensity)));
  const intensityPct = Math.round(((intensity - 0.6) / 0.8) * 100);
  const tier = (s.performance && s.performance.tier) || 'recomendado';
  const tierLabel = tier === 'fraco' ? 'PC fraco (30 FPS)' : tier === 'forte' ? 'PC forte (60 FPS · supersampling)' : 'Recomendado (60 FPS)';
  return `
    <div class="pers-group">
      <span class="section-label">Cor de destaque</span>
      ${accentSwatchesHtml(s.accent || 'mono')}
    </div>
    <div class="pers-group">
      <span class="section-label">Sons e movimento</span>
      <div class="pers-stack">
        ${toggleRow('sounds', 'Sons do painel', 'Sininhos e toques suaves nas ações', s.sounds !== false)}
        ${toggleRow('reduced_motion', 'Reduzir animações', 'Desliga transições, efeitos de movimento e pausa o wallpaper animado', !!s.reduced_motion)}
      </div>
      <button class="btn btn-soft btn-sm btn-block" type="button" id="pers-go-settings" style="margin-top:9px">${icon('volume', 14)} Volume e desempenho em Ajustes</button>
    </div>
    <div class="pers-group">
      <span class="section-label">Wallpaper animado</span>
      <div class="slider-row">
        <div class="slider-head"><span>Intensidade dos efeitos</span><span class="slider-val" id="pers-live-val">${Math.round(intensity * 100)}%</span></div>
        <input class="slider" id="pers-live-intensity" type="range" min="60" max="140" step="5" value="${Math.round(intensity * 100)}" style="--fill:${intensityPct}%" aria-label="Intensidade dos efeitos do wallpaper animado">
      </div>
      <p class="pers-note">${icon('info', 12)}<span>Qualidade atual: <strong>${escapeHtml(tierLabel)}</strong>. O nível de desempenho e as regras de pausa ficam em Ajustes; a qualidade fina também pode ser ajustada em Melhorar.</span></p>
    </div>
    <div class="pers-group">
      <span class="section-label">Wallpaper da área de trabalho</span>
      <div class="row-toggle" style="cursor:default">
        <img src="${wp ? (wp.thumb || wp.url) : ''}" alt="" style="width:76px;aspect-ratio:16/10;object-fit:cover;border-radius:10px;border:1px solid var(--line);flex:none">
        <span class="rt-text grow"><span class="rt-title">${escapeHtml(wp ? wp.title : '—')}</span><span class="rt-sub">${applied ? 'Aplicado na área de trabalho' : 'Ainda não aplicado'}</span></span>
      </div>
      <button class="btn btn-soft btn-sm btn-block" type="button" id="pers-go-wallpapers" style="margin-top:9px">${icon('image', 14)} Trocar wallpaper</button>
    </div>`;
}

function bindLookPanel(panel) {
  bindAccentSwatches(panel, () => {
    if (desktop) desktop.renderAll();
    // Barra "Colorida" usa a cor de destaque: atualiza a barra do Windows na hora.
    if (tb.draft && tb.draft.style === 'colorida') {
      tb.rev += 1;
      scheduleTaskbarApply(140);
    }
    changed();
  });
  bindToggles(panel, (path) => {
    if (path === 'sounds' || path === 'reduced_motion') {
      applyAppearance();
      if (desktop) desktop.renderDock();
    }
    changed();
  });
  const goWp = panel.querySelector('#pers-go-wallpapers');
  if (goWp) goWp.addEventListener('click', () => {
    sfx.tab();
    navigate('explore');
  });
  const goSet = panel.querySelector('#pers-go-settings');
  if (goSet) goSet.addEventListener('click', () => {
    sfx.tab();
    navigate('settings');
  });
  const liveInput = panel.querySelector('#pers-live-intensity');
  const liveVal = panel.querySelector('#pers-live-val');
  if (liveInput) {
    liveInput.addEventListener('input', () => {
      const pct = Math.max(60, Math.min(140, Number(liveInput.value) || 100));
      if (!store.state.live_quality) store.state.live_quality = {};
      store.state.live_quality.intensity = pct / 100;
      if (liveVal) liveVal.textContent = `${pct}%`;
      liveInput.style.setProperty('--fill', `${Math.round(((pct - 60) / 80) * 100)}%`);
      changed();
    });
    liveInput.addEventListener('change', () => sfx.tick());
  }
}

// -------------------------------------------------------------------- painel
function renderPanel() {
  const panel = rootEl && rootEl.querySelector('#pers-panel');
  if (!panel) return;
  if (activeTab === 'widgets') {
    panel.innerHTML = widgetsPanelHtml();
    bindWidgetsPanel(panel);
    return;
  }
  if (activeTab === 'dock') {
    if (dockEditor) {
      panel.innerHTML = dockEditorHtml();
      bindDockEditor(panel);
      hydrateAppIcons(panel);
    } else {
      panel.innerHTML = dockPanelHtml();
      bindDockPanel(panel);
    }
    return;
  }
  if (activeTab === 'taskbar') {
    panel.innerHTML = taskbarPanelHtml();
    bindTaskbarPanel(panel);
    return;
  }
  panel.innerHTML = lookPanelHtml();
  bindLookPanel(panel);
}

export function renderPersonalize(root) {
  rootEl = root;
  activeTab = 'widgets';
  resetState();
  root.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="page-title">Personalizar</h1>
          <p class="page-sub">Widgets, dock, barra de tarefas e cores. Tudo fica salvo neste PC e continua igual depois de reiniciar.</p>
        </div>
      </div>
      <div class="pers-layout">
        <aside class="card pers-controls">
          <div class="subtabs" role="tablist" aria-label="Seções de personalização">
            ${TABS.map((t) => `<button class="subtab${t.id === activeTab ? ' active' : ''}" type="button" role="tab" data-tab="${t.id}" aria-selected="${t.id === activeTab}" title="${t.title}">${icon(t.icon, 13)}<span>${t.name}</span></button>`).join('')}
          </div>
          <div id="pers-panel"></div>
        </aside>
        <section class="card pers-preview-card">
          <div class="pers-preview-head">
            <span class="card-title">${icon('monitor', 17)} Prévia da área de trabalho</span>
            <span class="chip"><i class="live-dot"></i> Ao vivo</span>
            <button class="btn btn-primary btn-sm" type="button" id="pers-apply-btn">${icon('checkCircle', 15)} Aplicar no Windows</button>
            <button class="btn btn-soft btn-sm" type="button" id="pers-view-desktop" title="Minimiza o painel para mostrar os widgets e o dock na área de trabalho real">${icon('eye', 14)} Ver na área de trabalho</button>
          </div>
          <div id="pers-desktop"></div>
          <div id="pers-apply-bar" class="pers-apply ready" role="status" aria-live="polite"></div>
          <div class="pers-hints">
            <span class="hint-chip">${icon('mouse', 13)} Arraste os widgets aqui ou na área de trabalho</span>
            <span class="hint-chip">${icon('save', 13)} Tudo entra na hora; Aplicar no Windows reaplica e confirma</span>
            <span class="hint-chip">${icon('image', 13)} O wallpaper real é aplicado em Explorar</span>
          </div>
        </section>
      </div>
    </div>`;

  const host = root.querySelector('#pers-desktop');
  desktop = createDesktop(host, { drag: true, dockClick: false, calendarNav: true, dock: true });

  const applyBtn = root.querySelector('#pers-apply-btn');
  if (applyBtn) applyBtn.addEventListener('click', applyToWindows);

  const viewDesk = root.querySelector('#pers-view-desktop');
  if (viewDesk) {
    viewDesk.addEventListener('click', () => {
      sfx.click();
      toast('Painel minimizado. Widgets e dock estão na sua área de trabalho.', 'info', 'monitor', 3200);
      call('window.minimize').catch(() => {});
    });
  }

  root.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      if (tab === activeTab) return;
      activeTab = tab;
      dockEditor = null;
      sfx.tab();
      root.querySelectorAll('[data-tab]').forEach((b) => {
        const active = b.dataset.tab === tab;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      renderPanel();
    });
  });

  renderPanel();
  renderApplyBar();
  window.addEventListener('clean:saved', onStateSaved);
  // Lê a barra de tarefas e o status real do Windows em segundo plano.
  loadTaskbar(true);
  loadApplyStatus();
}

export function destroyPersonalize() {
  window.removeEventListener('clean:saved', onStateSaved);
  resetState();
  if (desktop) {
    desktop.destroy();
    desktop = null;
  }
  rootEl = null;
}
