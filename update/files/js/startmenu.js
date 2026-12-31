// Menu Iniciar em vidro azul do Windows Glass (desenhado no overlay, sem o Start do Windows 10).
// Busca local em apps/documentos, Fixados, Todos os aplicativos, Recomendados, usuário e energia.
import { escapeHtml } from './store.js';
import { icon } from './icons.js';
import { winIcon, hasWinIcon } from './winicons.js';
import { hydrateAppIcons } from './appicons.js';

const FALLBACK_PINNED = [
  { id: 'sys:edge', label: 'Edge', win: 'edge' },
  { id: 'sys:explorer', label: 'Explorador', win: 'explorer' },
  { id: 'sys:settings', label: 'Configurações', win: 'settings' },
  { id: 'sys:store', label: 'Loja', win: 'store' },
  { id: 'sys:photos', label: 'Fotos', win: 'photos' },
  { id: 'sys:calc', label: 'Calculadora', win: 'calc' },
  { id: 'sys:notepad', label: 'Bloco de notas', win: 'notepad' },
  { id: 'sys:terminal', label: 'Terminal', win: 'terminal' },
  { id: 'sys:music', label: 'Música', win: 'music' },
  { id: 'sys:security', label: 'Segurança', win: 'security' },
];

const FALLBACK_APPS = [
  ...FALLBACK_PINNED,
  { id: 'sys:paint', label: 'Paint', win: 'paint' },
  { id: 'sys:taskview', label: 'Exibição de Tarefas', win: 'taskview' },
  { id: 'sys:recycle', label: 'Lixeira', icon: 'recycle' },
  { id: 'sys:downloads', label: 'Downloads', icon: 'download' },
  { id: 'sys:taskmgr', label: 'Gerenciador de Tarefas', icon: 'gauge' },
  { id: 'sys:control', label: 'Painel de Controle', icon: 'apps' },
];

const POWER_META = {
  lock: { label: 'Bloquear', ico: 'lock' },
  signout: { label: 'Sair', ico: 'signout' },
  restart: { label: 'Reiniciar', ico: 'restart' },
  shutdown: { label: 'Desligar', ico: 'power' },
};

const CONFIRM_TEXT = {
  signout: { title: 'Sair do Windows?', desc: 'O painel e seus apps abertos serão fechados.', btn: 'Sair agora' },
  restart: { title: 'Reiniciar o computador?', desc: 'Todos os apps abertos serão fechados antes de reiniciar.', btn: 'Reiniciar agora' },
  shutdown: { title: 'Desligar o computador?', desc: 'Todos os apps abertos serão fechados antes de desligar.', btn: 'Desligar agora' },
};

function appIcon(app, size) {
  const s = Math.round(size);
  if (app && app.win && hasWinIcon(app.win)) return winIcon(app.win, s);
  return icon((app && app.icon) || 'apps', Math.round(s * 0.74));
}

// Slot do ícone: apps instalados (app:*) recebem o PNG real via hydrateAppIcons.
function appIconSlot(app, size, cls) {
  const isInstalled = !!(app && String(app.id || '').startsWith('app:') && app.has_icon !== false);
  const attrs = isInstalled ? ` data-icon-app="${escapeHtml(app.id)}"` : '';
  return `<span class="${cls}"${attrs}>${appIcon(app, size)}</span>`;
}

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function createStartMenu(container, opts = {}) {
  const backdrop = document.createElement('div');
  backdrop.className = 'start-backdrop';
  backdrop.hidden = true;
  const panel = document.createElement('section');
  panel.className = 'start-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Menu Iniciar');
  panel.setAttribute('aria-modal', 'false');
  panel.hidden = true;
  panel.innerHTML = `
    <div class="start-head">
      <div class="start-search">
        <span class="ss-ico" aria-hidden="true">${winIcon('search', 20)}</span>
        <input class="start-input" type="text" placeholder="Pesquisar aplicativos, configurações e documentos" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Pesquisar aplicativos, configurações e documentos" />
        <button class="start-clear" type="button" aria-label="Limpar busca" hidden>${winIcon('close', 12)}</button>
      </div>
    </div>
    <div class="start-body" role="region"></div>
    <div class="start-footer">
      <div class="start-user"><span class="su-avatar" aria-hidden="true">${winIcon('user', 32)}</span><span class="su-name">Usuário</span></div>
      <button class="start-power" type="button" aria-label="Opções de energia" aria-haspopup="menu" aria-expanded="false">${winIcon('power', 24)}</button>
      <div class="start-power-menu" role="menu" hidden></div>
    </div>
    <div class="start-confirm" hidden role="alertdialog" aria-modal="true"></div>`;
  container.append(backdrop, panel);

  const input = panel.querySelector('.start-input');
  const clearBtn = panel.querySelector('.start-clear');
  const body = panel.querySelector('.start-body');
  const userEl = panel.querySelector('.su-name');
  const powerBtn = panel.querySelector('.start-power');
  const powerMenu = panel.querySelector('.start-power-menu');
  const confirmEl = panel.querySelector('.start-confirm');

  const st = {
    open: false,
    view: 'home', // home | apps | recents
    query: '',
    powerOpen: false,
    confirm: '',
    loading: false,
    loadedAt: 0,
    data: { user: { name: 'Usuário' }, pinned: FALLBACK_PINNED.slice(), apps: FALLBACK_APPS.slice(), recents: [] },
  };

  function report() {
    if (typeof opts.onToggle === 'function') {
      try { opts.onToggle(st.open); } catch (err) { /* silencioso */ }
    }
  }

  function closePower() {
    st.powerOpen = false;
    powerMenu.hidden = true;
    powerBtn.setAttribute('aria-expanded', 'false');
  }

  function closeConfirm() {
    st.confirm = '';
    confirmEl.hidden = true;
    confirmEl.innerHTML = '';
  }

  function renderPowerMenu() {
    powerMenu.innerHTML = Object.keys(POWER_META).map((key) => {
      const m = POWER_META[key];
      return `<button class="start-power-item" type="button" role="menuitem" data-power="${key}">${winIcon(m.ico, 20)}<span>${m.label}</span></button>`;
    }).join('');
  }

  function renderConfirm() {
    if (!st.confirm) {
      closeConfirm();
      return;
    }
    const m = CONFIRM_TEXT[st.confirm];
    if (!m) {
      closeConfirm();
      return;
    }
    confirmEl.innerHTML = `
      <div class="sc-card">
        <b>${escapeHtml(m.title)}</b>
        <p>${escapeHtml(m.desc)}</p>
        <div class="sc-actions">
          <button class="sc-btn" type="button" data-confirm="cancel">Cancelar</button>
          <button class="sc-btn sc-danger" type="button" data-confirm="yes">${escapeHtml(m.btn)}</button>
        </div>
      </div>`;
    confirmEl.hidden = false;
  }

  function appTile(app) {
    return `<button class="start-app" type="button" data-app="${escapeHtml(app.id)}" title="${escapeHtml(app.label)}">
      ${appIconSlot(app, 34, 'sa-ico')}
      <span class="sa-name">${escapeHtml(app.label)}</span>
    </button>`;
  }

  function recentCard(item) {
    const badge = item.badge || item.kind || 'file';
    return `<button class="start-rec" type="button" data-recent="${escapeHtml(item.id)}" title="${escapeHtml(item.title)}">
      <span class="sr-badge sr-${escapeHtml(badge)}">${winIcon(badge, 28)}</span>
      <span class="sr-text"><b>${escapeHtml(item.title)}</b><small>${escapeHtml(item.sub || '')}</small></span>
    </button>`;
  }

  function filtered() {
    const q = norm(st.query).trim();
    if (!q) return null;
    const apps = st.data.apps.filter((a) => norm(a.label).includes(q));
    const recents = st.data.recents.filter((r) => norm(r.title).includes(q) || norm(r.sub).includes(q));
    return { apps, recents };
  }

  function renderBody() {
    renderBodyInner();
    hydrateAppIcons(body, body);
  }

  function renderBodyInner() {
    const data = st.data;
    const q = st.query.trim();
    if (q) {
      const res = filtered();
      const parts = [];
      if (res.apps.length) {
        parts.push(`<div class="start-section-head"><h3>Aplicativos</h3></div>
          <div class="start-results">${res.apps.map((a) => `<button class="start-row" type="button" data-app="${escapeHtml(a.id)}">${appIconSlot(a, 26, 'srl-ico')}<span class="srl-name">${escapeHtml(a.label)}</span></button>`).join('')}</div>`);
      }
      if (res.recents.length) {
        parts.push(`<div class="start-section-head"><h3>Documentos e locais</h3></div>
          <div class="start-recents">${res.recents.slice(0, 6).map(recentCard).join('')}</div>`);
      }
      if (!parts.length) {
        parts.push(`<div class="start-empty"><span>${winIcon('search', 30)}</span><b>Nenhum resultado para “${escapeHtml(q)}”</b><small>Tente o nome de um app, pasta ou documento.</small></div>`);
      }
      body.innerHTML = parts.join('');
      body.scrollTop = 0;
      return;
    }
    if (st.view === 'apps') {
      const apps = data.apps.slice().sort((a, b) => String(a.label).localeCompare(String(b.label), 'pt-BR', { sensitivity: 'base' }));
      const win = apps.filter((a) => a.kind !== 'panel' && a.kind !== 'app');
      const installed = apps.filter((a) => a.kind === 'app');
      const panelApps = apps.filter((a) => a.kind === 'panel');
      const row = (a) => `<button class="start-row" type="button" data-app="${escapeHtml(a.id)}">${appIconSlot(a, 26, 'srl-ico')}<span class="srl-name">${escapeHtml(a.label)}</span><span class="srl-arrow">${winIcon('chevronRight', 14)}</span></button>`;
      body.innerHTML = `
        <div class="start-section-head start-head-sub">
          <button class="start-back" type="button" data-start-back aria-label="Voltar">${winIcon('back', 16)}</button>
          <h3>Todos os aplicativos</h3>
        </div>
        <div class="start-group-label">Windows</div>
        <div class="start-list">${win.map(row).join('')}</div>
        ${installed.length ? `<div class="start-group-label">Apps instalados (${installed.length})</div><div class="start-list">${installed.map(row).join('')}</div>` : ''}
        ${panelApps.length ? `<div class="start-group-label">Painel Clean</div><div class="start-list">${panelApps.map(row).join('')}</div>` : ''}`;
      body.scrollTop = 0;
      return;
    }
    if (st.view === 'recents') {
      body.innerHTML = `
        <div class="start-section-head start-head-sub">
          <button class="start-back" type="button" data-start-back aria-label="Voltar">${winIcon('back', 16)}</button>
          <h3>Recomendados</h3>
        </div>
        ${data.recents.length
          ? `<div class="start-recents start-recents-all">${data.recents.map(recentCard).join('')}</div>`
          : `<div class="start-empty"><span>${winIcon('folder', 30)}</span><b>Nada recente por aqui</b><small>Os documentos e pastas que você abrir aparecem nesta lista.</small></div>`}`;
      body.scrollTop = 0;
      return;
    }
    const recents = data.recents.slice(0, 4);
    body.innerHTML = `
      <div class="start-section-head">
        <h3>Fixados</h3>
        <button class="start-pill-btn" type="button" data-start-view="apps"><span class="spb-ico">${winIcon('apps', 13)}</span>Todos os aplicativos <span class="spb-chev">${winIcon('chevronRight', 11)}</span></button>
      </div>
      <div class="start-grid">${data.pinned.map(appTile).join('')}</div>
      <div class="start-section-head start-head-gap">
        <h3>Recomendados</h3>
        <button class="start-pill-btn" type="button" data-start-view="recents">Mais <span class="spb-chev">${winIcon('chevronRight', 11)}</span></button>
      </div>
      ${recents.length
        ? `<div class="start-recents">${recents.map(recentCard).join('')}</div>`
        : `<div class="start-empty start-empty-mini"><span>${winIcon('folder', 26)}</span><b>Nada recente por aqui</b><small>Os documentos e pastas que você abrir aparecem aqui.</small></div>`}`;
    body.scrollTop = 0;
  }

  function renderChrome() {
    userEl.textContent = (st.data.user && st.data.user.name) || 'Usuário';
    clearBtn.hidden = !st.query;
    input.value = st.query;
  }

  function render() {
    renderChrome();
    renderBody();
    renderPowerMenu();
    renderConfirm();
  }

  async function refreshData(force = false) {
    if (typeof opts.loadData !== 'function' || st.loading) return;
    // dados recentes são pesados de montar no backend: reaproveita por alguns segundos
    if (!force && st.loadedAt && (Date.now() - st.loadedAt) < 15000) return;
    st.loading = true;
    try {
      const res = await opts.loadData();
      if (res && res.ok) {
        st.loadedAt = Date.now();
        st.data = {
          user: res.user || { name: 'Usuário' },
          pinned: Array.isArray(res.pinned) && res.pinned.length ? res.pinned : FALLBACK_PINNED,
          apps: Array.isArray(res.apps) && res.apps.length ? res.apps : FALLBACK_APPS,
          recents: Array.isArray(res.recents) ? res.recents : [],
        };
        if (st.open) render();
      }
    } catch (err) { /* mantém os dados anteriores */ }
    finally { st.loading = false; }
  }

  function open(view = 'home') {
    if (st.open) {
      if (view === 'home' && st.view === 'home' && !st.query) return;
      st.view = view;
      render();
      return;
    }
    st.open = true;
    st.view = view;
    st.query = '';
    st.powerOpen = false;
    st.confirm = '';
    closePower();
    closeConfirm();
    backdrop.hidden = false;
    panel.hidden = false;
    render();
    report();
    // foco no campo de busca (o backend libera a ativação da janela enquanto o menu está aberto)
    setTimeout(() => {
      if (!st.open) return;
      try { input.focus({ preventScroll: true }); } catch (err) { /* ok */ }
    }, 80);
    refreshData();
  }

  function close(reason = 'close') {
    if (!st.open) return;
    closePower();
    closeConfirm();
    st.open = false;
    st.query = '';
    backdrop.hidden = true;
    panel.hidden = true;
    try { input.blur(); } catch (err) { /* ok */ }
    if (typeof opts.onClose === 'function') {
      try { opts.onClose(reason); } catch (err) { /* silencioso */ }
    }
    report();
  }

  function launch(appId) {
    if (typeof opts.onLaunch === 'function') {
      try { opts.onLaunch(appId); } catch (err) { /* silencioso */ }
    }
    close('launch');
  }

  function launchRecent(item) {
    if (typeof opts.onRecent === 'function') {
      try { opts.onRecent(item); } catch (err) { /* silencioso */ }
    }
    close('recent');
  }

  // ---------------------------------------------------------------- eventos
  backdrop.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    close('backdrop');
  });
  panel.addEventListener('pointerdown', (ev) => {
    // clique dentro do painel não chega ao backdrop (e não fecha)
    if (ev.target === panel) ev.preventDefault();
  });
  input.addEventListener('input', () => {
    st.query = input.value;
    clearBtn.hidden = !st.query;
    renderBody();
  });
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      if (st.query) {
        st.query = '';
        input.value = '';
        clearBtn.hidden = true;
        renderBody();
      } else {
        close('esc');
      }
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const res = filtered();
      if (st.query.trim() && res) {
        if (res.apps.length) launch(res.apps[0].id);
        else if (res.recents.length) launchRecent(res.recents[0]);
      }
    }
  });
  clearBtn.addEventListener('click', () => {
    st.query = '';
    input.value = '';
    clearBtn.hidden = true;
    renderBody();
    try { input.focus({ preventScroll: true }); } catch (err) { /* ok */ }
  });
  body.addEventListener('click', (ev) => {
    const target = ev.target.closest('button, [data-start-view], [data-start-back]');
    if (!target || !body.contains(target)) return;
    if (target.dataset.startView) {
      st.view = target.dataset.startView;
      st.query = '';
      input.value = '';
      clearBtn.hidden = true;
      closePower();
      render();
      return;
    }
    if (target.hasAttribute('data-start-back')) {
      st.view = 'home';
      render();
      return;
    }
    if (target.dataset.app) {
      launch(target.dataset.app);
      return;
    }
    if (target.dataset.recent) {
      const item = st.data.recents.find((r) => r.id === target.dataset.recent);
      if (item) launchRecent(item);
    }
  });
  powerBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    st.powerOpen = !st.powerOpen;
    powerMenu.hidden = !st.powerOpen;
    powerBtn.setAttribute('aria-expanded', st.powerOpen ? 'true' : 'false');
    if (st.powerOpen) renderPowerMenu();
  });
  powerMenu.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-power]');
    if (!btn) return;
    const action = btn.dataset.power;
    closePower();
    if (action === 'lock') {
      if (typeof opts.onPower === 'function') {
        try { opts.onPower('lock'); } catch (err) { /* silencioso */ }
      }
      close('power');
      return;
    }
    if (CONFIRM_TEXT[action]) {
      st.confirm = action;
      renderConfirm();
    }
  });
  confirmEl.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-confirm]');
    if (!btn) return;
    if (btn.dataset.confirm === 'yes' && st.confirm) {
      const action = st.confirm;
      closeConfirm();
      if (typeof opts.onPower === 'function') {
        try { opts.onPower(action); } catch (err) { /* silencioso */ }
      }
      close('power');
    } else {
      closeConfirm();
    }
  });
  panel.addEventListener('pointerdown', (ev) => {
    // clique fora do menu de energia fecha o popup
    if (st.powerOpen && !ev.target.closest('.start-power-menu, .start-power')) closePower();
  });
  document.addEventListener('keydown', (ev) => {
    if (!st.open) return;
    if (ev.key === 'Escape' && document.activeElement !== input) {
      ev.preventDefault();
      close('esc');
    }
  });

  window.__cleanStartFocus = () => {
    if (!st.open) return false;
    try { input.focus({ preventScroll: true }); } catch (err) { /* ok */ }
    return true;
  };

  // já deixa os dados prontos (usuário, fixados, recentes) antes do primeiro clique
  refreshData();

  return {
    open,
    close,
    toggle(view = 'home') {
      if (st.open && st.view === view && !st.query) close('toggle');
      else open(view);
    },
    isOpen() { return st.open; },
    refresh(force = true) { return refreshData(!!force); },
    el: panel,
    backdrop,
  };
}
