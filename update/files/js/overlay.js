// Overlay real da área de trabalho (widgets + dock + barra de vidro + Menu Iniciar).
// Recebe o estado do painel, reporta as áreas clicáveis (zonas) e devolve os cliques do dock.
import { waitForBridge, call } from './api.js';
import { store } from './store.js';
import { createDesktop, refreshDesktops, syncActiveDock, updateDesktopsSystem, setInstalledApps } from './desktop.js';
import { createStartMenu } from './startmenu.js';

const root = document.getElementById('ov-root');
const ov = {
  active: false,
  desktop: null,
  startMenu: null,
  taskbarH: 40,
  page: 'home',
  lastZones: '',
  zonesTimer: 0,
  sysTimer: 0,
  runTimer: 0,
  trayTimer: 0,
  trayBusy: false,
  retryTimer: 0,
  readySent: false,
  locked: false,
  focusMode: false,
  focusBusy: false,
  focusBusyTimer: 0,
};

function sendZones(zones) {
  const key = JSON.stringify(zones);
  if (key === ov.lastZones) return;
  ov.lastZones = key;
  call('overlay.zones', { zones }).catch(() => {});
}

function collectZones() {
  const dpr = window.devicePixelRatio || 1;
  const out = [];
  if (!root || !root.isConnected) return out;
  const vw = Math.ceil((window.innerWidth || 0) * dpr);
  const vh = Math.ceil((window.innerHeight || 0) * dpr);
  // A janela do overlay é recortada (SetWindowRgn) exatamente nestas zonas:
  // tudo fora delas é clique direto na área de trabalho/painel, sem disputa.
  root.querySelectorAll('.dw, .desktop-dock, .dock-tray, .start-panel, .start-backdrop, .ov-backdrop, .ov-menu, .tray-flyout').forEach((el) => {
    if (!el.isConnected || el.hidden) return;
    if (el.classList.contains('ov-backdrop') || el.classList.contains('start-backdrop')) {
      if (vw > 0 && vh > 0) out.push({ x1: 0, y1: 0, x2: vw, y2: vh });
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return;
    // margem mínima: o clique na borda do vidro funciona, o que está fora dele passa direto
    let pad = 2;
    if (el.classList.contains('dw')) pad = 4;
    else if (el.classList.contains('desktop-dock') || el.classList.contains('dock-tray')) pad = 3;
    else if (el.classList.contains('start-panel') || el.classList.contains('ov-menu') || el.classList.contains('tray-flyout')) pad = 4;
    out.push({
      x1: Math.floor((r.left - pad) * dpr),
      y1: Math.floor((r.top - pad) * dpr),
      x2: Math.ceil((r.right + pad) * dpr),
      y2: Math.ceil((r.bottom + pad) * dpr),
    });
  });
  // Rotulo do item da barra sob o cursor: a regiao nativa precisa cobrir tambem
  // essa area (acima da barra) para o tooltip proprio nao ser recortado.
  root.querySelectorAll('.desktop-dock .dock-item:hover .dock-label').forEach((el) => {
    if (!el.isConnected) return;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return;
    const pad = 6;
    out.push({
      x1: Math.floor((r.left - pad) * dpr),
      y1: Math.floor((r.top - pad) * dpr),
      x2: Math.ceil((r.right + pad) * dpr),
      y2: Math.ceil((r.bottom + pad) * dpr),
    });
  });
  return out;
}

function reportZones() {
  if (!ov.active || !ov.desktop) {
    sendZones([]);
    return;
  }
  sendZones(collectZones());
}

function scheduleZones(delay = 70) {
  clearTimeout(ov.zonesTimer);
  ov.zonesTimer = setTimeout(reportZones, delay);
}

function isTaskbarMode() {
  const dock = (store.state && store.state.dock) || {};
  return !!(dock.taskbar_mode && dock.enabled !== false);
}

function syncOverlayTaskbar() {
  try { call('overlay.taskbar', { hidden: isTaskbarMode() }).catch(() => {}); } catch (err) { /* ok */ }
}

function setFocusMode(on) {
  const want = !!on;
  if (ov.focusMode === want) return;
  ov.focusMode = want;
  // ao virar popup em primeiro plano o WebView recebe um blur transitório do
  // próprio sistema; esse blur não pode fechar o Menu Iniciar que estamos abrindo.
  ov.focusBusy = true;
  clearTimeout(ov.focusBusyTimer);
  const clearBusy = () => {
    clearTimeout(ov.focusBusyTimer);
    ov.focusBusyTimer = setTimeout(() => { ov.focusBusy = false; }, 450);
  };
  try {
    call('overlay.focus', { on: want }).then((res) => {
      if (want && res && res.ok) {
        setTimeout(() => {
          try {
            if (window.__cleanStartFocus) window.__cleanStartFocus();
          } catch (err) { /* ok */ }
        }, 40);
      }
      clearBusy();
    }).catch(clearBusy);
  } catch (err) {
    clearBusy();
  }
}

// O overlay só vira janela em primeiro plano (topmost, tela inteira) enquanto
// há um popup aberto: Menu Iniciar, flyout da bandeja ou menu de contexto.
function wantsFocus() {
  if (!isTaskbarMode()) return false;
  return !!(ov.startMenu && ov.startMenu.isOpen()) || !!(ov.desktop && ov.desktop.hasPopup && ov.desktop.hasPopup());
}

function syncFocus() {
  const want = wantsFocus();
  if (want) setFocusMode(true);
  else if (ov.focusMode) setFocusMode(false);
  scheduleZones(40);
}

function ensureStartMenu() {
  if (ov.startMenu || !root) return;
  ov.startMenu = createStartMenu(root, {
    loadData: async () => {
      try {
        return await call('overlay.start_data');
      } catch (err) {
        return null;
      }
    },
    onLaunch: (appId) => {
      try { call('overlay.dock_click', { app: appId }).catch(() => {}); } catch (err) { /* ok */ }
    },
    onRecent: (item) => {
      const path = item && (item.path || item.target) ? String(item.path || item.target) : '';
      if (!path) return;
      try { call('overlay.open_path', { path }).catch(() => {}); } catch (err) { /* ok */ }
    },
    onPower: (action) => {
      try { call('overlay.power', { action }).catch(() => {}); } catch (err) { /* ok */ }
    },
    onToggle: () => {
      syncFocus();
      scheduleZones(50);
    },
    onClose: () => {
      syncFocus();
      scheduleZones(50);
    },
  });
}

function applyDockBottom() {
  if (!root) return;
  const dock = (store.state && store.state.dock) || {};
  const tbs = Math.min(1.3, Math.max(0.5, Math.min((window.innerHeight || 900) / 900, (window.innerWidth || 1600) / 1600)));
  const offset = dock.taskbar_mode ? (16 * tbs) : (dock.overlay_taskbar === false ? 14 : (ov.taskbarH + 12));
  root.style.setProperty('--dock-bottom', `${Math.max(8, offset)}px`);
}

function applyTheme() {
  const state = store.state || {};
  document.body.dataset.accent = state.accent || 'mono';
  document.body.classList.toggle('reduced-motion', !!state.reduced_motion);
  applyDockBottom();
}

function startSysPoll() {
  if (ov.sysTimer) return;
  const tick = async () => {
    if (!ov.active || document.hidden) return;
    const widgets = (store.state && store.state.widgets) || {};
    if (widgets.enabled === false || !widgets.visible || widgets.visible.system === false) return;
    try {
      const res = await call('system.info');
      if (res && res.ok) {
        store.system = res;
        updateDesktopsSystem(res.live || {});
      }
    } catch (err) { /* silencioso */ }
  };
  ov.sysTimer = setInterval(tick, 4800);
  setTimeout(tick, 600);
}

function applyRunning(res) {
  if (!ov.desktop || !res || typeof res !== 'object') return;
  ov.desktop.setRunning({ open: res.open || [], foreground: res.foreground || '' });
}

function startRunningPoll() {
  if (ov.runTimer) return;
  const tick = async () => {
    if (!ov.active || document.hidden || !isTaskbarMode()) return;
    try {
      const res = await call('overlay.running');
      if (res && res.ok) applyRunning(res);
    } catch (err) { /* silencioso */ }
  };
  ov.runTimer = setInterval(tick, 4200);
  setTimeout(tick, 280);
}

function applyTrayApps(res) {
  if (!ov.desktop || !res || typeof res !== 'object') return;
  ov.desktop.setTrayApps(Array.isArray(res.apps) ? res.apps : []);
}

async function refreshTrayApps(force = false) {
  if (ov.trayBusy) return;
  ov.trayBusy = true;
  try {
    const res = await call('overlay.tray_apps', force ? { force: true } : {});
    if (res && res.ok) applyTrayApps(res);
  } catch (err) { /* silencioso */ } finally {
    ov.trayBusy = false;
  }
}

function startTrayAppsPoll() {
  if (ov.trayTimer) return;
  const tick = async () => {
    if (!ov.active || document.hidden || !isTaskbarMode()) return;
    await refreshTrayApps(false);
  };
  ov.trayTimer = setInterval(tick, 5400);
  setTimeout(tick, 420);
}

function ensureDesktop() {
  if (ov.desktop) return;
  ov.desktop = createDesktop(root, {
    wall: false,
    shade: false,
    drag: true,
    editNote: false,
    dock: true,
    dockClick: true,
    liveRunning: true,
    calendarNav: true,
    menus: true,
    onPopupChange: (open) => {
      syncFocus();
      scheduleZones(50);
      if (open) refreshTrayApps(true);
    },
    onTrayApp: (id, exe) => {
      // espera o overlay sair do modo popup (devolver o foco anterior) antes de
      // trazer a janela do app escolhido para frente
      setTimeout(() => {
        try { call('overlay.focus_app', { app: id || '', exe: exe || '' }).catch(() => {}); } catch (err) { /* ok */ }
      }, 200);
    },
    onMenuAction: async (action, arg) => {
      try {
        if (action === 'launch') {
          await call('overlay.dock_click', { app: arg });
        } else if (action === 'pin' || action === 'unpin') {
          const res = await call('overlay.pin_app', { app: arg, pinned: action === 'pin' });
          if (res && res.ok) {
            if (store.state && store.state.dock && Array.isArray(res.slots)) store.state.dock.slots = res.slots;
            if (ov.desktop) ov.desktop.renderDock();
            scheduleZones(80);
          }
        } else if (action === 'close') {
          await call('overlay.taskbar_cmd', { cmd: 'close', app: arg });
          setTimeout(() => { if (ov.desktop) ov.desktop.layoutChanged(); }, 450);
        } else if (action === 'taskbar-cmd') {
          await call('overlay.taskbar_cmd', { cmd: arg });
        } else if (action === 'tray-cmd') {
          await call('overlay.tray_click', { target: arg });
        }
      } catch (err) { /* silencioso */ }
    },
    onDockClick: (id) => {
      if (id === 'sys:start' || id === 'sys:search') {
        if (!isTaskbarMode() || !ov.startMenu) return;
        if (id === 'sys:start') {
          ov.startMenu.toggle('home');
        } else if (!ov.startMenu.isOpen()) {
          ov.startMenu.open('home');
        } else {
          try { if (window.__cleanStartFocus) window.__cleanStartFocus(); } catch (err) { /* ok */ }
        }
        return;
      }
      call('overlay.dock_click', { app: id }).catch(() => {});
    },
    onTrayClick: (target) => {
      call('overlay.tray_click', { target }).catch(() => {});
    },
    onLayoutChange: () => scheduleZones(90),
  });
}

window.__cleanOverlayInit = (boot) => {
  if (!boot || !boot.active) return;
  ov.active = true;
  ov.taskbarH = Number(boot.taskbar_height) || 40;
  const prevState = store.state;
  store.hydrate({
    app: boot.app || (store.app || {}),
    state: boot.state || {},
    wallpapers: boot.wallpapers || (store.wallpapers || { items: [] }),
    system: boot.system || store.system,
    license: boot.license || { activated: true },
  });
  if (!ov.page || (!prevState && boot.page)) ov.page = boot.page || 'home';
  store.page = ov.page;
  try { setInstalledApps(boot.dock_apps || []); } catch (err) { /* ok */ }
  applyTheme();
  ensureDesktop();
  ensureStartMenu();
  refreshDesktops();
  if (ov.desktop) {
    ov.desktop.syncDockVisibility();
    ov.desktop.renderAll();
  }
  syncActiveDock(store.page);
  scheduleZones(120);
  startSysPoll();
  startRunningPoll();
  startTrayAppsPoll();
  syncOverlayTaskbar();
  if (!isTaskbarMode() && ov.startMenu && ov.startMenu.isOpen()) ov.startMenu.close('state');
  window.addEventListener('resize', () => {
    applyDockBottom();
    scheduleZones(120);
  });
};

window.__cleanOverlayStart = (view) => {
  if (!ov.startMenu || !isTaskbarMode()) return false;
  if (view === 'search') {
    if (!ov.startMenu.isOpen()) ov.startMenu.open('home');
    else {
      try { if (window.__cleanStartFocus) window.__cleanStartFocus(); } catch (err) { /* ok */ }
    }
    return true;
  }
  ov.startMenu.toggle('home');
  return true;
};

window.__cleanApplyState = (state) => {
  if (!ov.active || !state) return;
  store.state = state;
  applyTheme();
  if (ov.desktop) {
    refreshDesktops();
    ov.desktop.syncDockVisibility();
    syncActiveDock(ov.page);
  }
  if (!isTaskbarMode() && ov.startMenu && ov.startMenu.isOpen()) ov.startMenu.close('state');
  scheduleZones(80);
  syncOverlayTaskbar();
};

window.__cleanSetPage = (page) => {
  if (!page) return;
  ov.page = page;
  store.page = page;
  if (ov.desktop) syncActiveDock(page);
};

function dockHoverItem(target) {
  try {
    return target && target.closest ? target.closest('.desktop-dock .dock-item, .desktop-dock .dock-search') : null;
  } catch (err) {
    return null;
  }
}
// Recalcula a regiao nativa quando o mouse entra/sai de um item da barra para
// liberar (e depois recolher) a area do rotulo flutuante.
root.addEventListener('pointerover', (ev) => {
  const item = dockHoverItem(ev.target);
  if (!item) return;
  if (dockHoverItem(ev.relatedTarget) === item) return;
  scheduleZones(15);
});
root.addEventListener('pointerout', (ev) => {
  const item = dockHoverItem(ev.target);
  if (!item) return;
  if (dockHoverItem(ev.relatedTarget) === item) return;
  // mantém a area do rotulo durante o fade de saida (0.18s) e depois encolhe
  scheduleZones(240);
});

// Enquanto arrasta um widget ou interage com a barra/menu, mantém o overlay clicável.
root.addEventListener('pointerdown', (ev) => {
  if (ov.locked) return;
  if (!ev.target.closest('.dw, .desktop-dock, .dock-tray, .start-panel, .start-backdrop, .ov-menu, .tray-flyout')) return;
  ov.locked = true;
  call('overlay.lock', { locked: true }).catch(() => {});
});
const releaseLock = () => {
  if (!ov.locked) return;
  ov.locked = false;
  call('overlay.lock', { locked: false }).catch(() => {});
  scheduleZones(60);
};
window.addEventListener('pointerup', releaseLock, true);
window.addEventListener('pointercancel', releaseLock, true);
window.addEventListener('blur', () => {
  releaseLock();
  if (ov.focusBusy) return;
  if (ov.startMenu && ov.startMenu.isOpen()) ov.startMenu.close('blur');
  if (ov.desktop && ov.desktop.closePopups) ov.desktop.closePopups();
});

async function bootOverlay() {
  try {
    await waitForBridge(15000);
  } catch (err) {
    return;
  }
  if (!ov.readySent) {
    ov.readySent = true;
    // avisa o Python que a página carregou (para encaixar a janela na área de trabalho)
    setTimeout(async () => {
      if (!ov.active) sendZones([]);
      try { await call('overlay.ready'); } catch (err) { /* ok */ }
    }, 140);
  }
  const tryInit = async () => {
    try {
      const res = await call('overlay.bootstrap');
      if (res && res.ok) {
        if (res.active) {
          window.__cleanOverlayInit(res);
          return;
        }
        sendZones([]);
      }
    } catch (err) { /* ponte ainda subindo */ }
    ov.retryTimer = setTimeout(tryInit, 3200);
  };
  await tryInit();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootOverlay, { once: true });
} else {
  bootOverlay();
}
