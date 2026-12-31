// Prévia viva da área de trabalho: wallpapers, widgets (arrastáveis) e dock.
import { store, escapeHtml, clamp } from './store.js';
import { icon } from './icons.js';
import { winIcon, hasWinIcon } from './winicons.js';
import { sfx } from './sfx.js';
import { hydrateAppIcons, cachedAppIcon } from './appicons.js';

export const DOCK_APPS = {
  inicio: { label: 'Início', icon: 'home', page: 'home' },
  explorar: { label: 'Explorar', icon: 'image', page: 'explore' },
  melhorar: { label: 'Melhorar', icon: 'wand', page: 'improve' },
  personalizar: { label: 'Personalizar', icon: 'sliders', page: 'personalize' },
  monitores: { label: 'Monitores', icon: 'monitor', page: 'monitors' },
  drivers: { label: 'Drivers', icon: 'chip', page: 'drivers' },
  otimizacao: { label: 'Otimização', icon: 'bolt', page: 'optimize' },
  ajustes: { label: 'Ajustes', icon: 'settings', page: 'settings' },
  arquivos: { label: 'Arquivos', icon: 'folder', action: 'open-data' },
};

// Apps do Windows / apps escolhidos disponíveis nos slots do modo barra de tarefas.
// `win` aponta para o ícone colorido estilo Windows 11 (winicons.js); sem `win`, usa o ícone de linha.
export const TASKBAR_APPS = {
  'sys:explorer': { label: 'Explorador de Arquivos', short: 'Explorador', icon: 'folder', win: 'explorer', color: 'folder', kind: 'system' },
  'sys:edge': { label: 'Microsoft Edge', short: 'Edge', icon: 'browser', win: 'edge', color: 'edge', kind: 'system' },
  'sys:store': { label: 'Microsoft Store', short: 'Store', icon: 'store', win: 'store', color: 'bag', kind: 'system' },
  'sys:photos': { label: 'Fotos', short: 'Fotos', icon: 'image', win: 'photos', color: 'sky', kind: 'system' },
  'sys:settings': { label: 'Configurações', short: 'Configurações', icon: 'settings', win: 'settings', color: 'gear', kind: 'system' },
  'sys:notepad': { label: 'Bloco de Notas', short: 'Bloco de notas', icon: 'note', win: 'notepad', color: 'note', kind: 'system' },
  'sys:calc': { label: 'Calculadora', short: 'Calculadora', icon: 'calculator', win: 'calc', color: 'mint', kind: 'system' },
  'sys:paint': { label: 'Paint', short: 'Paint', icon: 'paint', win: 'paint', color: 'paint', kind: 'system' },
  'sys:terminal': { label: 'Terminal', short: 'Terminal', icon: 'terminal', win: 'terminal', color: 'dark', kind: 'system' },
  'sys:music': { label: 'Música', short: 'Música', icon: 'music', win: 'music', color: 'green', kind: 'system' },
  'sys:security': { label: 'Segurança do Windows', short: 'Segurança', icon: 'shieldCheck', win: 'security', color: 'blue', kind: 'system' },
  'sys:recycle': { label: 'Lixeira', short: 'Lixeira', icon: 'recycle', color: 'green', kind: 'system' },
  'sys:downloads': { label: 'Downloads', short: 'Downloads', icon: 'download', color: 'sky', kind: 'system' },
  'sys:taskmgr': { label: 'Gerenciador de Tarefas', short: 'Tarefas', icon: 'gauge', color: 'amber', kind: 'system' },
  'sys:control': { label: 'Painel de Controle', short: 'Controle', icon: 'apps', color: 'slate', kind: 'system' },
  'sys:taskview': { label: 'Exibição de Tarefas', short: 'Tarefas', icon: 'layers', win: 'taskview', color: 'view', kind: 'system' },
  'sys:start': { label: 'Iniciar', short: 'Iniciar', icon: 'windows', win: 'start', color: 'start', kind: 'system' },
  'sys:search': { label: 'Pesquisar', short: 'Pesquisar', icon: 'search', win: 'search', color: 'search', kind: 'system' },
};

// Catálogo de apps instalados (atalhos do Menu Iniciar: Chrome, Epic Games,
// Discord...). O backend manda a lista em dock_apps / dock.catalog; aqui ela é
// indexada por id "app:<hash>" para os slots da barra e o Menu Iniciar.
const INSTALLED_APPS = new Map();

export function setInstalledApps(list) {
  const items = Array.isArray(list) ? list : [];
  let changed = false;
  items.forEach((a) => {
    if (!a || typeof a.id !== 'string' || !a.id.startsWith('app:')) return;
    const prev = INSTALLED_APPS.get(a.id);
    const next = {
      id: a.id,
      label: a.label || a.short || 'App',
      short: a.short || a.label || 'App',
      group: a.group || 'Instalados',
      path: a.path || '',
    };
    if (!prev || prev.label !== next.label) changed = true;
    INSTALLED_APPS.set(a.id, next);
  });
  if (changed) refreshDesktops();
}

export function installedAppMeta(id) {
  return INSTALLED_APPS.get(String(id || '')) || null;
}

export function taskbarAppMeta(id, custom) {
  if (TASKBAR_APPS[id]) return TASKBAR_APPS[id];
  if (DOCK_APPS[id]) return DOCK_APPS[id];
  if (typeof id === 'string' && id.startsWith('app:')) {
    const inst = INSTALLED_APPS.get(id);
    return {
      label: (inst && inst.label) || 'App',
      short: (inst && inst.short) || (inst && inst.label) || 'App',
      icon: 'apps',
      color: 'app',
      win: '',
      kind: 'app',
      hasIcon: true,
    };
  }
  const c = (custom || []).find((it) => it && it.id === id);
  if (c) return { label: c.label || 'App', short: c.label || 'App', icon: 'apps', color: 'custom', kind: 'custom' };
  return null;
}

// O flyout do chevron/relogio mostra os apps reais em segundo plano (backend overlay.tray_apps).

export const DEFAULT_SLOTS = ['sys:explorer', 'sys:edge', 'sys:store', 'sys:photos', 'sys:settings'];

// Padrão antigo do Windows Glass (6 apps) — migrado para o layout das prévias.
export const LEGACY_SLOTS = ['sys:explorer', 'sys:edge', 'sys:notepad', 'sys:calc', 'sys:paint', 'sys:settings'];

export const WIDGET_META = {
  clock: { label: 'Relógio', sub: 'Hora grande e elegante', icon: 'clock' },
  date: { label: 'Data', sub: 'Dia da semana e data completa', icon: 'calendar' },
  calendar: { label: 'Calendário', sub: 'Mês atual com o dia destacado', icon: 'calendar' },
  note: { label: 'Nota rápida', sub: 'Um lembrete sempre à vista', icon: 'note' },
  system: { label: 'Monitor do PC', sub: 'Uso de CPU, memória e disco', icon: 'activity' },
};

const WIDGET_ORDER = ['clock', 'date', 'calendar', 'note', 'system'];
const DOW = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const controllers = new Set();
let globalTimer = null;

function ensureTimer() {
  if (globalTimer) return;
  globalTimer = setInterval(() => {
    controllers.forEach((ctrl) => {
      try { ctrl.tick(); } catch (err) { /* silencioso */ }
    });
  }, 1000);
}

function pad2(n) { return String(n).padStart(2, '0'); }
function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

function dayOfYear(date) {
  const start = new Date(date.getFullYear(), 0, 0);
  return Math.floor((date - start) / 86400000);
}

function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
}

function timeParts(now, widgets) {
  const h24 = now.getHours();
  let h = h24;
  if (!widgets.clock24) {
    h = h24 % 12;
    if (h === 0) h = 12;
  }
  return { hm: `${pad2(h)}:${pad2(now.getMinutes())}`, secs: pad2(now.getSeconds()) };
}

function calendarMarkup(offset) {
  const now = new Date();
  const view = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const year = view.getFullYear();
  const month = view.getMonth();
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevDays = new Date(year, month, 0).getDate();
  const monthLabel = cap(view.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }));
  const cells = [];
  for (let i = 0; i < 42; i++) {
    let day;
    let other = false;
    if (i < firstDow) { day = prevDays - firstDow + 1 + i; other = true; }
    else if (i >= firstDow + daysInMonth) { day = i - firstDow - daysInMonth + 1; other = true; }
    else { day = i - firstDow + 1; }
    const isToday = !other && offset === 0 && day === now.getDate();
    cells.push(`<span class="dw-cal-day${other ? ' other' : ''}${isToday ? ' today' : ''}">${day}</span>`);
  }
  return `
    <div class="dw-cal-head">
      <span class="dw-cal-month">${escapeHtml(monthLabel)}</span>
      <span class="dw-cal-nav">
        <button type="button" data-cal="-1" data-flyout-cal="-1" aria-label="Mês anterior">${icon('chevronLeft', 12)}</button>
        <button type="button" data-cal="1" data-flyout-cal="1" aria-label="Próximo mês">${icon('chevronRight', 12)}</button>
      </span>
    </div>
    <div class="dw-cal-grid">
      ${DOW.map((d) => `<span class="dw-cal-dow">${d}</span>`).join('')}
      ${cells.join('')}
    </div>`;
}

function widgetInner(id, widgets, ctrl) {
  if (id === 'clock') {
    return `
      <div class="dw-time"><span data-clock-hm>--:--</span><span class="dw-secs" data-clock-secs></span></div>
      <div class="dw-clock-label"><i></i><span data-clock-label>Hora local</span></div>`;
  }
  if (id === 'date') {
    return `
      <div class="dw-date-main" data-date-main>—</div>
      <div class="dw-date-sub" data-date-sub>—</div>`;
  }
  if (id === 'calendar') {
    return `<div data-cal-body>${calendarMarkup(ctrl.calOffset)}</div>`;
  }
  if (id === 'note') {
    return `
      <div class="dw-note-head">${icon('note', 12)}<span>Nota rápida</span></div>
      <textarea class="dw-note-text" maxlength="400" spellcheck="false" placeholder="Escreva uma anotação…"></textarea>`;
  }
  if (id === 'system') {
    const rows = [['cpu', 'CPU'], ['ram', 'Memória'], ['disk', 'Disco']];
    return rows.map(([k, label]) => `
      <div class="dw-sys-row" data-k="${k}">
        <div class="dw-sys-top"><span>${label}</span><b data-sys-val="${k}">--%</b></div>
        <div class="dw-sys-bar"><div class="dw-sys-fill" data-sys-fill="${k}" style="width:0%"></div></div>
      </div>`).join('');
  }
  return '';
}

export function createDesktop(container, opts = {}) {
  const options = {
    drag: false,
    dockClick: false,
    calendarNav: false,
    dock: true,
    ...opts,
  };
  const ctrl = {
    container,
    calOffset: 0,
    lastDayKey: '',
    destroyed: false,
    widgetsLayer: null,
    dockEl: null,
    wallEl: null,
    observer: null,
    running: { open: [], foreground: '' },
    trayApps: [],
    flyoutMode: '',
    flyoutCalOffset: 0,

    init() {
      container.classList.add('desktop');
      container.innerHTML = '';
      const widgetsLayer = document.createElement('div');
      widgetsLayer.className = 'desktop-widgets';
      const dockEl = document.createElement('div');
      dockEl.className = 'desktop-dock';
      dockEl.setAttribute('role', 'toolbar');
      dockEl.setAttribute('aria-label', 'Dock do Clean');
      let wall = null;
      if (options.wall !== false) {
        wall = document.createElement('img');
        wall.className = 'desktop-wall';
        wall.alt = '';
        wall.draggable = false;
        container.append(wall);
      }
      if (options.shade !== false && options.wall !== false) {
        const shade = document.createElement('div');
        shade.className = 'desktop-shade';
        container.append(shade);
      }
      container.append(widgetsLayer);
      if (options.dock) container.append(dockEl);
      this.wallEl = wall;
      this.widgetsLayer = widgetsLayer;
      this.dockEl = dockEl;

      if (options.menus) {
        const backdrop = document.createElement('div');
        backdrop.className = 'ov-backdrop';
        backdrop.hidden = true;
        backdrop.addEventListener('pointerdown', (ev) => { ev.preventDefault(); ev.stopPropagation(); this.closePopups(); });
        backdrop.addEventListener('contextmenu', (ev) => { ev.preventDefault(); this.closePopups(); });
        const menu = document.createElement('div');
        menu.className = 'ov-menu';
        menu.setAttribute('role', 'menu');
        menu.hidden = true;
        menu.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        menu.addEventListener('contextmenu', (ev) => ev.preventDefault());
        menu.addEventListener('click', (ev) => {
          const btn = ev.target.closest('[data-menu-act]');
          if (!btn || btn.disabled) return;
          const action = btn.dataset.menuAct || '';
          const arg = btn.dataset.menuArg || '';
          sfx.click();
          this.closePopups();
          if (typeof options.onMenuAction === 'function') {
            try { options.onMenuAction(action, arg, btn); } catch (err) { /* silencioso */ }
          }
        });
        const flyout = document.createElement('div');
        flyout.className = 'tray-flyout';
        flyout.setAttribute('role', 'dialog');
        flyout.setAttribute('aria-label', 'Ícones ocultos');
        flyout.hidden = true;
        flyout.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        flyout.addEventListener('contextmenu', (ev) => ev.preventDefault());
        flyout.addEventListener('click', (ev) => {
          if (ev.target.closest('[data-flyout-close]')) { this.closePopups(); return; }
          const calBtn = ev.target.closest('[data-flyout-cal]');
          if (calBtn) {
            ev.stopPropagation();
            this.flyoutCalOffset = clamp((this.flyoutCalOffset || 0) + (Number(calBtn.dataset.flyoutCal) || 0), -24, 24);
            const body = this.flyoutEl.querySelector('[data-flyout-calbody]');
            if (body) body.innerHTML = calendarMarkup(this.flyoutCalOffset);
            if (options.onLayoutChange) { try { options.onLayoutChange(); } catch (err) { /* ok */ } }
            return;
          }
          const appBtn = ev.target.closest('[data-flyout-app]');
          if (appBtn) {
            sfx.click();
            const id = appBtn.dataset.flyoutApp || '';
            const exe = appBtn.dataset.flyoutExe || '';
            this.closePopups();
            if (typeof options.onTrayApp === 'function') options.onTrayApp(id, exe);
            return;
          }
          const legacy = ev.target.closest('[data-flyout-target]');
          if (!legacy) return;
          sfx.click();
          const target = legacy.dataset.flyoutTarget || '';
          this.closePopups();
          if (typeof options.onTrayClick === 'function') options.onTrayClick(target);
        });
        container.append(backdrop, flyout, menu);
        this.backdropEl = backdrop;
        this.menuEl = menu;
        this.flyoutEl = flyout;
        dockEl.addEventListener('contextmenu', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const item = ev.target.closest('.dock-item, .dock-tb-item');
          if (item) this.openAppMenu(item.dataset.app, ev.clientX, ev.clientY);
          else this.openTaskbarMenu(ev.clientX, ev.clientY);
        });
        this._onKeyDown = (ev) => {
          if (ev.key === 'Escape' && this.hasPopup()) {
            ev.preventDefault();
            this.closePopups();
          }
        };
        document.addEventListener('keydown', this._onKeyDown);
      }

      this.renderAll();
      this.resize();
      if (window.ResizeObserver) {
        this.observer = new ResizeObserver(() => this.resize());
        this.observer.observe(container);
      }
      this.tick();
      controllers.add(this);
      ensureTimer();
      return this;
    },

    resize() {
      const width = container.clientWidth || 640;
      const height = container.clientHeight || Math.round(width * 9 / 16) || 900;
      const ds = clamp(width / 960, 0.42, 1.35);
      // escala proporcional à tela (16:9): 1920×1080 → 1.2, 1600×900 → 1.0, prévia do painel → ~0.55
      const tbs = clamp(Math.min(height / 900, width / 1600), 0.5, 1.3);
      container.style.setProperty('--ds', ds.toFixed(3));
      container.style.setProperty('--tbs', tbs.toFixed(3));
    },

    layoutChanged() {
      if (typeof options.onLayoutChange === 'function') {
        try { options.onLayoutChange(this); } catch (err) { /* silencioso */ }
      }
    },

    // ----------------------------------------------- menus de contexto / flyout
    hasPopup() {
      return !!((this.menuEl && !this.menuEl.hidden) || (this.flyoutEl && !this.flyoutEl.hidden));
    },

    _notifyPopup() {
      if (typeof options.onPopupChange === 'function') {
        try { options.onPopupChange(this.hasPopup()); } catch (err) { /* silencioso */ }
      }
    },

    closePopups() {
      if (!options.menus) return false;
      let had = false;
      if (this.menuEl && !this.menuEl.hidden) { this.menuEl.hidden = true; had = true; }
      if (this.flyoutEl && !this.flyoutEl.hidden) { this.flyoutEl.hidden = true; had = true; }
      this.flyoutMode = '';
      if (this.backdropEl) this.backdropEl.hidden = true;
      if (had) this._notifyPopup();
      return had;
    },

    _menuRow(it) {
      if (it.sep) return '<div class="ov-menu-sep" role="separator"></div>';
      let ico;
      if (it.ico && String(it.ico).startsWith('app:')) {
        const data = cachedAppIcon(it.ico);
        ico = data ? `<img class="app-ico-img" src="${data}" alt="">` : icon('apps', 16);
      } else if (it.icoKind === 'win' && it.ico && hasWinIcon(it.ico)) {
        ico = winIcon(it.ico, 17);
      } else {
        ico = icon(it.ico || 'apps', 16);
      }
      return `<button class="ov-menu-item${it.danger ? ' danger' : ''}" type="button" role="menuitem" data-menu-act="${escapeHtml(it.action || '')}" data-menu-arg="${escapeHtml(it.arg || '')}"${it.disabled ? ' disabled' : ''}>
        <span class="ov-menu-ico">${ico}</span><span class="ov-menu-label">${escapeHtml(it.label || '')}</span>
      </button>`;
    },

    _positionPopup(el, x, y, anchor) {
      const vw = window.innerWidth || 1920;
      const vh = window.innerHeight || 1080;
      el.style.left = '0px';
      el.style.top = '0px';
      const r = el.getBoundingClientRect();
      let left;
      let top;
      if (anchor) {
        left = clamp(anchor.right - r.width, 8, Math.max(8, vw - r.width - 8));
        top = Math.max(8, anchor.top - r.height - 14);
      } else {
        left = clamp(x, 8, Math.max(8, vw - r.width - 8));
        top = y;
        if (top + r.height > vh - 8) top = y - r.height;
        top = clamp(top, 8, Math.max(8, vh - r.height - 8));
      }
      el.style.left = `${Math.round(left)}px`;
      el.style.top = `${Math.round(top)}px`;
    },

    openContextMenu(x, y, items) {
      if (!options.menus || !this.menuEl || !items || !items.length) return;
      if (this.flyoutEl) this.flyoutEl.hidden = true;
      this.menuEl.innerHTML = items.map((it) => this._menuRow(it)).join('');
      this.menuEl.hidden = false;
      this._positionPopup(this.menuEl, x, y, null);
      if (this.backdropEl) this.backdropEl.hidden = false;
      hydrateAppIcons(this.menuEl);
      this._notifyPopup();
    },

    openTaskbarMenu(x, y) {
      this.openContextMenu(x, y, [
        { label: 'Gerenciador de Tarefas', ico: 'gauge', action: 'taskbar-cmd', arg: 'taskmgr' },
        { label: 'Configurações da barra de tarefas', ico: 'settings', action: 'taskbar-cmd', arg: 'taskbar-settings' },
        { sep: true },
        { label: 'Abrir painel Clean', ico: 'apps', action: 'taskbar-cmd', arg: 'panel' },
      ]);
    },

    openAppMenu(appId, x, y) {
      if (!appId || typeof appId !== 'string') return;
      if (appId === 'sys:start' || appId === 'sys:search' || appId === 'sys:taskview') {
        this.openTaskbarMenu(x, y);
        return;
      }
      const dock = store.state.dock || {};
      const custom = Array.isArray(dock.custom) ? dock.custom : [];
      const slots = (Array.isArray(dock.slots) && dock.slots.length ? dock.slots : DEFAULT_SLOTS).slice();
      const app = taskbarAppMeta(appId, custom);
      const label = (app && (app.short || app.label)) || 'App';
      const pinned = slots.includes(appId);
      const isPanelApp = !!(DOCK_APPS[appId] && DOCK_APPS[appId].page);
      const canPin = !isPanelApp && (appId.startsWith('sys:') || appId.startsWith('app:') || appId.startsWith('custom-'));
      const items = [];
      if (isPanelApp) items.push({ label: 'Abrir painel', ico: app.icon || 'apps', action: 'launch', arg: appId });
      else items.push({ label: `Abrir ${label}`, ico: appId.startsWith('app:') ? appId : 'external', action: 'launch', arg: appId });
      if (this.running && this.running.open.includes(appId)) {
        items.push({ label: `Fechar janela de ${label}`, ico: 'closeWin', action: 'close', arg: appId });
      }
      if (canPin) {
        items.push({ sep: true });
        if (pinned) items.push({ label: 'Desafixar da barra de tarefas', ico: 'pin', action: 'unpin', arg: appId });
        else items.push({ label: 'Fixar na barra de tarefas', ico: 'pin', action: 'pin', arg: appId });
      }
      this.openContextMenu(x, y, items);
    },

    setTrayApps(apps) {
      const list = Array.isArray(apps) ? apps : [];
      const sig = list.map((a) => [a.id || '', a.exe || '', a.label || '', (a.icon || '').length].join('|')).join('\n');
      if (sig === this.traySig) return;
      this.traySig = sig;
      this.trayApps = list;
      if (this.flyoutEl && !this.flyoutEl.hidden && this.flyoutMode) this.renderFlyout(false);
      if (this.flyoutMode) {
        const r = this.flyoutEl ? this.flyoutEl.getBoundingClientRect() : null;
        if (r) {
          const tr = (this.flyoutMode === 'clock' ? this.trayEl && this.trayEl.querySelector('[data-tray="clock"]') : this.trayEl && this.trayEl.querySelector('[data-tray="expand"]')) || this.trayEl;
          if (tr) {
            const trr = tr.getBoundingClientRect();
            const trayRect = this.trayEl ? this.trayEl.getBoundingClientRect() : trr;
            this._positionPopup(this.flyoutEl, 0, 0, { right: trr.right, top: trayRect.top });
          }
        }
      }
    },

    _flyoutAnchor(mode) {
      if (!this.trayEl) return null;
      const sel = mode === 'clock' ? '[data-tray="clock"]' : '[data-tray="expand"]';
      const el = this.trayEl.querySelector(sel) || this.trayEl;
      const r = el.getBoundingClientRect();
      const trayRect = this.trayEl.getBoundingClientRect();
      return { right: r.right, top: trayRect.top };
    },

    renderFlyout(reposition = true) {
      if (!this.flyoutEl) return;
      const mode = this.flyoutMode || 'apps';
      const apps = Array.isArray(this.trayApps) ? this.trayApps : [];
      const grid = apps.length
        ? `<div class="tf-grid">${apps.map((app) => {
            const label = String(app.label || 'App');
            const iconHtml = app.icon
              ? `<img class="tf-app-img" src="${app.icon}" alt="" draggable="false">`
              : `<span class="tf-app-fallback">${escapeHtml(label.trim().charAt(0).toUpperCase() || '?')}</span>`;
            return `<button class="tf-item" type="button" data-flyout-app="${escapeHtml(app.id || '')}" data-flyout-exe="${escapeHtml(app.exe || '')}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}"><span class="tf-ico">${iconHtml}</span></button>`;
          }).join('')}</div>`
        : `<div class="tf-empty">${icon('apps', 20)}<span>Nenhum app em segundo plano</span></div>`;
      const closeBtn = `<button class="tf-close" type="button" data-flyout-close aria-label="Fechar">${icon('x', 12)}</button>`;
      let html = '';
      if (mode === 'clock') {
        const now = new Date();
        const hm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
        const longDate = cap(now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }));
        html = `
          <div class="tf-clock-head">
            <div class="tf-clock-time" data-tf-clock>${hm}</div>
            <div class="tf-clock-date" data-tf-date>${escapeHtml(longDate)}</div>
          </div>
          <div class="tf-cal" data-flyout-calbody>${calendarMarkup(this.flyoutCalOffset || 0)}</div>
          <div class="tf-sep"></div>
          <div class="tf-head"><span>Aplicativos em segundo plano</span>${closeBtn}</div>
          ${grid}`;
      } else {
        html = `<div class="tf-head"><span>Aplicativos em segundo plano</span>${closeBtn}</div>${grid}`;
      }
      this.flyoutEl.innerHTML = html;
      this.flyoutEl.dataset.mode = mode;
      this.flyoutEl.classList.toggle('is-clock', mode === 'clock');
      if (reposition && this.backdropEl) {
        const anchor = this._flyoutAnchor(mode);
        if (anchor) this._positionPopup(this.flyoutEl, 0, 0, anchor);
      }
    },

    toggleTrayFlyout(mode = 'apps') {
      if (!options.menus || !this.flyoutEl || !this.trayEl) return;
      const want = mode === 'clock' ? 'clock' : 'apps';
      if (!this.flyoutEl.hidden) {
        if (this.flyoutMode === want) { this.closePopups(); return; }
        this.flyoutMode = want;
        this.flyoutCalOffset = 0;
        this.renderFlyout(true);
        sfx.click();
        if (typeof options.onLayoutChange === 'function') { try { options.onLayoutChange(); } catch (err) { /* ok */ } }
        return;
      }
      if (this.menuEl) this.menuEl.hidden = true;
      this.flyoutMode = want;
      this.flyoutCalOffset = 0;
      this.renderFlyout(false);
      this.flyoutEl.hidden = false;
      const anchor = this._flyoutAnchor(want);
      if (anchor) this._positionPopup(this.flyoutEl, 0, 0, anchor);
      if (this.backdropEl) this.backdropEl.hidden = false;
      sfx.click();
      this._notifyPopup();
    },

    renderAll() {
      const state = store.state;
      const wp = store.currentWallpaper();
      if (wp && this.wallEl) this.wallEl.src = wp.url;
      this.renderWidgets();
      if (options.dock) {
        this.syncDockVisibility();
        this.renderDock();
      }
    },

    renderWidgets() {
      const layer = this.widgetsLayer;
      if (!layer) return;
      layer.innerHTML = '';
      const widgets = store.state.widgets;
      if (!widgets) return;
      const opacity = clamp(Number(widgets.opacity) || 88, 45, 100) / 100;
      const size = clamp(Number(widgets.size) || 1, 0.8, 1.3);
      layer.style.opacity = String(opacity);
      if (widgets.enabled === false) return;
      const style = widgets.style || 'vidro';
      WIDGET_ORDER.forEach((id) => {
        if (!widgets.visible || !widgets.visible[id]) return;
        const pos = (widgets.positions && widgets.positions[id]) || { x: 0.05, y: 0.1 };
        const el = document.createElement('div');
        el.className = `dw dw-${id}`;
        el.dataset.widget = id;
        el.dataset.style = style;
        el.style.left = `${clamp(Number(pos.x) || 0, 0, 0.92) * 100}%`;
        el.style.top = `${clamp(Number(pos.y) || 0, 0, 0.92) * 100}%`;
        el.style.zoom = String(size);
        el.innerHTML = widgetInner(id, widgets, this);
        layer.appendChild(el);
        if (id === 'note') {
          const ta = el.querySelector('.dw-note-text');
          if (ta) {
            ta.value = widgets.note || '';
            if (options.drag && options.editNote !== false) {
              ta.addEventListener('input', () => {
                store.state.widgets.note = ta.value;
                store.touch();
              });
              ta.addEventListener('pointerdown', (ev) => ev.stopPropagation());
            } else {
              ta.readOnly = true;
              ta.tabIndex = -1;
            }
          }
        }
        if (id === 'calendar' && options.calendarNav) {
          el.addEventListener('click', (ev) => {
            const btn = ev.target.closest('[data-cal]');
            if (!btn) return;
            ev.stopPropagation();
            const dir = Number(btn.dataset.cal) || 0;
            ctrl.calOffset = clamp(ctrl.calOffset + dir, -24, 24);
            sfx.select();
            const body = el.querySelector('[data-cal-body]');
            if (body) body.innerHTML = calendarMarkup(ctrl.calOffset);
          });
        }
        if (options.drag) this.bindDrag(el, id);
      });
      this.tick();
      this.updateSystem(store.system && store.system.live);
      this.layoutChanged();
    },

    bindDrag(el, id) {
      let drag = null;
      el.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0) return;
        if (ev.target.closest('button, input, a, select')) return;
        if (ev.target.closest('textarea') && !ev.target.readOnly) return;
        const rect = container.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        drag = {
          pointerId: ev.pointerId,
          rect,
          offX: ev.clientX - elRect.left,
          offY: ev.clientY - elRect.top,
          lastX: null,
          lastY: null,
        };
        try { el.setPointerCapture(ev.pointerId); } catch (err) { /* ok */ }
        el.classList.add('dragging');
        ev.preventDefault();
      });
      el.addEventListener('pointermove', (ev) => {
        if (!drag || ev.pointerId !== drag.pointerId) return;
        const rect = drag.rect;
        const x = clamp((ev.clientX - rect.left - drag.offX) / rect.width, 0, 0.9);
        const y = clamp((ev.clientY - rect.top - drag.offY) / rect.height, 0, 0.86);
        drag.lastX = x;
        drag.lastY = y;
        el.style.left = `${(x * 100).toFixed(2)}%`;
        el.style.top = `${(y * 100).toFixed(2)}%`;
      });
      const finish = (ev) => {
        if (!drag || ev.pointerId !== drag.pointerId) return;
        el.classList.remove('dragging');
        try { el.releasePointerCapture(ev.pointerId); } catch (err) { /* ok */ }
        if (drag.lastX != null) {
          const positions = store.state.widgets.positions;
          positions[id] = { x: Number(drag.lastX.toFixed(4)), y: Number(drag.lastY.toFixed(4)) };
          store.touch();
          sfx.drop();
          this.layoutChanged();
        }
        drag = null;
      };
      el.addEventListener('pointerup', finish);
      el.addEventListener('pointercancel', finish);
    },

    renderDock() {
      const dock = store.state.dock || {};
      const el = this.dockEl;
      if (!el) return;
      const taskbarMode = !!(dock.taskbar_mode && dock.enabled !== false);
      el.dataset.style = taskbarMode ? 'vidro' : (dock.style || 'vidro');
      el.classList.toggle('is-taskbar', taskbarMode);
      el.style.setProperty('--dock-size', `${clamp(Number(dock.icon_size) || 44, 32, 64)}px`);
      el.style.setProperty('--dock-grow', String(clamp(Number(dock.grow) || 0, 0, 40) / 100));
      el.style.setProperty('--dock-bg-alpha', String(clamp(Number(dock.bg_opacity) || 85, 35, 100) / 100));
      el.classList.toggle('magnify', !!dock.magnify && !store.state.reduced_motion && !taskbarMode);
      el.classList.toggle('show-labels', !!dock.show_labels);
      el.classList.toggle('glow-active', !!dock.active_only);
      el.classList.toggle('autohide', !!dock.autohide && !taskbarMode);
      this.syncTray(taskbarMode);
      if (options.menus && this.flyoutEl && !this.flyoutEl.hidden && this.trayEl) {
        const tr = this.trayEl.getBoundingClientRect();
        this._positionPopup(this.flyoutEl, 0, 0, { right: tr.right, top: tr.top });
      }
      if (taskbarMode) {
        const custom = Array.isArray(dock.custom) ? dock.custom : [];
        const slots = (Array.isArray(dock.slots) && dock.slots.length ? dock.slots : DEFAULT_SLOTS)
          .map((id) => ({ id, app: taskbarAppMeta(id, custom) }))
          .filter((it) => it.app);
        const searchOn = dock.show_search !== false;
        const slotIcon = (app, size, id) => {
          if ((id && String(id).startsWith('app:')) || app.kind === 'app') {
            const data = cachedAppIcon(id);
            if (data) return `<img class="app-ico-img" src="${data}" alt="" draggable="false">`;
            return `<span class="dock-app-ico" data-icon-app="${escapeHtml(id)}">${icon(app.icon || 'apps', Math.round(size * 0.86))}</span>`;
          }
          return app.win && hasWinIcon(app.win) ? winIcon(app.win, size, 'dock-win-ico') : icon(app.icon || 'apps', size);
        };
        el.innerHTML = `
          <button class="dock-item dock-start" type="button" data-app="sys:start" data-kind="system" aria-label="Iniciar">
            ${winIcon('start', 30)}
            <span class="dock-label">Iniciar</span>
          </button>
          ${searchOn ? `<button class="dock-search" type="button" data-app="sys:search" data-kind="system" aria-label="Pesquisar">
            ${winIcon('search', 22)}<span>Pesquisar</span>
          </button>` : ''}
          <button class="dock-item dock-taskview" type="button" data-app="sys:taskview" data-kind="system" aria-label="Exibição de Tarefas">
            ${winIcon('taskview', 28)}
            <span class="dock-label">Exibição de Tarefas</span>
          </button>
          ${slots.map(({ id, app }) => {
            const color = app.color ? ` data-color="${escapeHtml(app.color)}"` : '';
            return `<button class="dock-item dock-tb-item" type="button" data-app="${escapeHtml(id)}" data-kind="${escapeHtml(app.kind || 'panel')}"${color} aria-label="${escapeHtml(app.label)}">
              ${slotIcon(app, 30, id)}
              <span class="dock-label">${escapeHtml(app.short || app.label || id)}</span>
              <span class="dock-dot"></span>
            </button>`;
          }).join('')}`;
        if (!options.liveRunning) {
          // Prévia do painel (Personalizar): realça o primeiro app como nas imagens do Windows Glass.
          const first = el.querySelector('.dock-tb-item');
          this.running = first
            ? { open: [first.dataset.app], foreground: first.dataset.app }
            : { open: [], foreground: '' };
        }
      } else {
        const pinned = Array.isArray(dock.pinned) && dock.pinned.length ? dock.pinned : Object.keys(DOCK_APPS);
        el.innerHTML = pinned.filter((id) => DOCK_APPS[id]).map((id) => {
          const app = DOCK_APPS[id];
          const active = app.page && store.page === app.page;
          return `<button class="dock-item${active ? ' is-active' : ''}" type="button" data-app="${id}" aria-label="${escapeHtml(app.label)}" title="${escapeHtml(app.label)}">
            ${icon(app.icon, 18)}
            <span class="dock-label">${escapeHtml(app.label)}</span>
            <span class="dock-dot"></span>
          </button>`;
        }).join('');
      }
      el.querySelectorAll('[data-app]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.app;
          const custom = Array.isArray(dock.custom) ? dock.custom : [];
          const app = taskbarMode ? taskbarAppMeta(id, custom) : DOCK_APPS[id];
          if (!app) return;
          sfx.click();
          if (typeof options.onDockClick === 'function') {
            options.onDockClick(id, app, btn);
            return;
          }
          if (taskbarMode) return; // prévia do painel: sem abrir apps reais
          if (!options.dockClick) return;
          if (app.page) window.dispatchEvent(new CustomEvent('clean:nav', { detail: app.page }));
          else if (app.action === 'open-data') window.dispatchEvent(new CustomEvent('clean:open-data'));
        });
      });
      if (taskbarMode) {
        this.setRunning(this.running);
        hydrateAppIcons(el);
      }
      this.layoutChanged();
    },

    // Apps abertos/em primeiro plano (indicador da barra estilo Windows 11).
    setRunning(info) {
      const data = info || {};
      this.running = {
        open: Array.isArray(data.open) ? data.open : [],
        foreground: String(data.foreground || ''),
      };
      const el = this.dockEl;
      if (!el) return;
      el.querySelectorAll('.dock-tb-item').forEach((btn) => {
        const id = btn.dataset.app;
        btn.classList.toggle('is-active', !!id && id === this.running.foreground);
        btn.classList.toggle('is-open', this.running.open.includes(id));
      });
    },

    syncTray(show) {
      let tray = this.trayEl;
      if (!tray) {
        tray = document.createElement('div');
        tray.className = 'dock-tray';
        tray.setAttribute('role', 'group');
        tray.setAttribute('aria-label', 'Bandeja do sistema');
        tray.innerHTML = `
          <span class="tray-ico tray-chevron" data-tray="expand" role="button" title="Mostrar ícones ocultos" aria-label="Mostrar ícones ocultos">${winIcon('chevronUp', 22)}</span>
          <span class="tray-ico" data-tray="network" role="button" title="Rede" aria-label="Rede">${winIcon('wifi', 22)}</span>
          <span class="tray-ico" data-tray="volume" role="button" title="Volume" aria-label="Volume">${winIcon('volume', 22)}</span>
          <span class="tray-clock" data-tray="clock" role="button" title="Data e hora" aria-label="Data e hora"><b data-tray-time>--:--</b><span data-tray-date>--/--/----</span></span>
          <span class="tray-ico tray-bell" data-tray="bell" role="button" title="Notificações" aria-label="Notificações">${winIcon('bell', 22)}</span>`;
        tray.addEventListener('click', (ev) => {
          const target = ev.target.closest('[data-tray]');
          if (!target) return;
          const id = target.dataset.tray || '';
          if (id === 'expand' && options.menus) {
            this.toggleTrayFlyout('apps');
            return;
          }
          if (id === 'clock' && options.menus) {
            this.toggleTrayFlyout('clock');
            return;
          }
          sfx.click();
          if (typeof options.onTrayClick === 'function') options.onTrayClick(id, target);
          else if (typeof options.onDockClick === 'function') options.onDockClick('sys:tray:' + id, { label: 'Bandeja' }, target);
        });
        tray.addEventListener('contextmenu', (ev) => {
          if (!options.menus) return;
          ev.preventDefault();
          ev.stopPropagation();
          const iconEl = ev.target.closest('.tray-ico');
          if (iconEl && iconEl.dataset.tray === 'clock') {
            this.openContextMenu(ev.clientX, ev.clientY, [
              { label: 'Ajustar data e hora', ico: 'clock', action: 'tray-cmd', arg: 'clock' },
              { label: 'Configurações da barra de tarefas', ico: 'settings', action: 'taskbar-cmd', arg: 'taskbar-settings' },
            ]);
            return;
          }
          this.openTaskbarMenu(ev.clientX, ev.clientY);
        });
        this.trayEl = tray;
      }
      if (show) {
        if (tray.parentNode !== container) container.appendChild(tray);
      } else if (tray.parentNode) {
        tray.remove();
      }
    },

    syncDockVisibility() {
      const el = this.dockEl;
      if (!el) return;
      const dock = store.state.dock || {};
      const show = dock.enabled !== false;
      if (show && !el.parentNode) container.appendChild(el);
      if (!show && el.parentNode) el.remove();
    },



    syncActive(page) {
      const el = this.dockEl;
      if (!el) return;
      const dock = store.state.dock || {};
      const taskbarMode = !!(dock.taskbar_mode && dock.enabled !== false);
      const custom = Array.isArray(dock.custom) ? dock.custom : [];
      el.querySelectorAll('.dock-item').forEach((btn) => {
        const id = btn.dataset.app || '';
        if (taskbarMode && (id.startsWith('sys:') || id.startsWith('custom-') || id.startsWith('app:'))) {
          const fg = this.running && this.running.foreground === id;
          const isOpen = !!(this.running && this.running.open.includes(id));
          btn.classList.toggle('is-active', !!fg);
          btn.classList.toggle('is-open', isOpen);
          return;
        }
        const app = taskbarMode ? taskbarAppMeta(id, custom) : DOCK_APPS[id];
        btn.classList.toggle('is-active', !!(app && app.page && app.page === page));
      });
    },

    tick() {
      if (this.destroyed || !store.state) return;
      const now = new Date();
      const widgets = store.state.widgets || {};
      const parts = timeParts(now, widgets);
      if (this.trayEl) {
        const hm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
        const dateTxt = now.toLocaleDateString('pt-BR');
        const t = this.trayEl.querySelector('[data-tray-time]');
        const d = this.trayEl.querySelector('[data-tray-date]');
        if (t) t.textContent = hm;
        if (d) d.textContent = dateTxt;
      }
      if (this.flyoutEl && !this.flyoutEl.hidden && this.flyoutMode === 'clock') {
        const hm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
        const tc = this.flyoutEl.querySelector('[data-tf-clock]');
        const td = this.flyoutEl.querySelector('[data-tf-date]');
        if (tc) tc.textContent = hm;
        if (td) td.textContent = cap(now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }));
      }
      this.widgetsLayer.querySelectorAll('[data-clock-hm]').forEach((el) => { el.textContent = parts.hm; });
      this.widgetsLayer.querySelectorAll('[data-clock-secs]').forEach((el) => {
        el.textContent = widgets.show_seconds ? `:${parts.secs}` : '';
      });
      this.widgetsLayer.querySelectorAll('[data-clock-label]').forEach((el) => {
        el.textContent = `Hora local · ${widgets.clock24 === false ? '12h' : '24h'}`;
      });
      const dayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
      if (dayKey !== this.lastDayKey) {
        this.lastDayKey = dayKey;
        const longDate = cap(now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }));
        const sub = `Semana ${isoWeek(now)} · Dia ${dayOfYear(now)} do ano`;
        this.widgetsLayer.querySelectorAll('[data-date-main]').forEach((el) => { el.textContent = longDate; });
        this.widgetsLayer.querySelectorAll('[data-date-sub]').forEach((el) => { el.textContent = sub; });
        // se o dia virar, atualiza o calendário
        this.widgetsLayer.querySelectorAll('.dw-calendar [data-cal-body]').forEach((body) => {
          body.innerHTML = calendarMarkup(this.calOffset);
        });
      }
    },

    updateSystem(live) {
      if (!this.widgetsLayer) return;
      const data = live || {};
      const cpu = Number(data.cpu_percent);
      const ram = Number(data.ram_percent);
      const diskPct = data.disk ? Number(data.disk.percent) : NaN;
      const values = { cpu: Number.isFinite(cpu) ? cpu : null, ram: Number.isFinite(ram) ? ram : null, disk: Number.isFinite(diskPct) ? diskPct : null };
      Object.keys(values).forEach((key) => {
        const value = values[key];
        this.widgetsLayer.querySelectorAll(`[data-sys-val="${key}"]`).forEach((el) => {
          el.textContent = value == null ? '--%' : `${Math.round(value)}%`;
        });
        this.widgetsLayer.querySelectorAll(`[data-sys-fill="${key}"]`).forEach((el) => {
          el.style.width = `${value == null ? 0 : clamp(value, 0, 100)}%`;
        });
      });
    },

    destroy() {
      this.destroyed = true;
      controllers.delete(this);
      if (this.observer) this.observer.disconnect();
      if (this._onKeyDown) {
        document.removeEventListener('keydown', this._onKeyDown);
        this._onKeyDown = null;
      }
      container.innerHTML = '';
    },
  };
  return ctrl.init();
}

export function refreshDesktops() {
  controllers.forEach((ctrl) => {
    if (!ctrl.destroyed) ctrl.renderAll();
  });
}

export function syncActiveDock(page) {
  controllers.forEach((ctrl) => ctrl.syncActive(page));
}

export function updateDesktopsSystem(live) {
  controllers.forEach((ctrl) => ctrl.updateSystem(live));
}
