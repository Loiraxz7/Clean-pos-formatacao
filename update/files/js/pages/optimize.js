// Página Otimização: ajustes reais e reversíveis do Windows.
// Cada opção lê o estado atual do registro, guarda backup e pode ser revertida.
import { icon } from '../icons.js';
import { sfx } from '../sfx.js';
import { toast } from '../ui.js';
import { call } from '../api.js';

const opt = {
  alive: false,
  data: null,
  loading: false,
  error: '',
  busy: '',
  confirmRevert: false,
  confirmTimer: 0,
};

let rootEl = null;

const GROUP_COLORS = {
  performance: '#ffc46b',
  privacy: '#d4d4d8',
  system: '#ff7fb2',
  cleanup: '#67e8f9',
};

function $(sel) {
  return rootEl ? rootEl.querySelector(sel) : null;
}

function itemIcon(item) {
  if (item.kind === 'action') return item.id === 'cleanup_temp' ? 'broom' : 'wifi';
  if (item.id === 'power_performance') return 'bolt';
  if (item.id === 'animations') return 'sparkles';
  if (item.id === 'background_apps') return 'layers';
  return 'zap';
}

function toggleHtml(item) {
  const busy = opt.busy === item.id;
  const available = item.available !== false;
  const id = `tw-${item.id}`;
  const side = !available
    ? '<span class="chip">Indisponível neste Windows</span>'
    : busy
      ? '<span class="spinner tw-spin"></span>'
      : `<span class="switch"><input id="${id}" type="checkbox" data-tw-toggle="${item.id}"${item.on ? ' checked' : ''} aria-label="${item.title}"><span class="switch-track"></span></span>`;
  return `<label class="tw-row${item.on ? ' is-on' : ''}${available ? '' : ' is-off'}" for="${available && !busy ? id : ''}">
    <span class="tw-ico">${icon(itemIcon(item), 17)}</span>
    <span class="tw-text grow">
      <span class="tw-title">${item.title}${item.on ? ' <span class="tw-flag">' + icon('check', 10) + ' Ativo</span>' : ''}</span>
      <span class="tw-desc">${item.desc}</span>
      ${item.note ? `<span class="tw-note">${icon('info', 11)} ${item.note}</span>` : ''}
    </span>
    ${side}
  </label>`;
}

function actionHtml(item) {
  const busy = opt.busy === item.id;
  const id = `tw-${item.id}`;
  return `<div class="tw-row tw-action">
    <span class="tw-ico">${icon(itemIcon(item), 17)}</span>
    <span class="tw-text grow">
      <span class="tw-title">${item.title}</span>
      <span class="tw-desc">${item.desc}</span>
    </span>
    <button class="btn btn-soft btn-sm" type="button" data-tw-run="${item.id}"${busy ? ' disabled' : ''}>
      ${busy ? '<span class="spinner tw-spin"></span> Executando…' : `${icon('play', 13)} Executar`}
    </button>
  </div>`;
}

function groupHtml(group) {
  const color = GROUP_COLORS[group.id] || 'var(--accent)';
  const items = Array.isArray(group.items) ? group.items : [];
  const active = items.filter((it) => it.kind === 'toggle' && it.on).length;
  return `<section class="tw-group" data-group="${group.id}" style="--tc:${color}">
    <div class="tw-group-head">
      <span class="tw-group-ico">${icon(group.icon || 'bolt', 19)}</span>
      <div class="tw-group-text">
        <h3>${group.label}</h3>
        ${group.desc ? `<p>${group.desc}</p>` : ''}
      </div>
      ${active ? `<span class="chip ok">${icon('check', 11)} ${active} ativo${active === 1 ? '' : 's'}</span>` : ''}
    </div>
    <div class="card tw-list">
      ${items.map((it) => (it.kind === 'action' ? actionHtml(it) : toggleHtml(it))).join('')}
    </div>
  </section>`;
}

function bodyHtml() {
  if (opt.loading && !opt.data) {
    return '<div class="loading-state"><span class="spinner"></span> Lendo os ajustes do Windows…</div>';
  }
  if (opt.error && !opt.data) {
    return `<div class="empty-state card">
      <span class="e-ico">${icon('alert', 26)}</span>
      <strong>Não foi possível ler os ajustes</strong>
      <p>${opt.error}</p>
      <button class="btn btn-soft" type="button" data-tw-retry>${icon('refresh', 14)} Tentar de novo</button>
    </div>`;
  }
  const d = opt.data;
  if (!d) return '';
  const groups = Array.isArray(d.groups) ? d.groups : [];
  const backups = Number(d.backups) || 0;
  return `
    <section class="opt-hero tw-hero">
      <div class="opt-hero-ico">${icon('bolt', 34)}</div>
      <div class="opt-hero-body">
        <h2>Deixe o Windows leve e pronto para usar</h2>
        <div class="opt-hero-meta">
          <span class="chip ${d.is_admin ? 'ok' : 'warn'}">${icon(d.is_admin ? 'shieldCheck' : 'alert', 12)} ${d.is_admin ? 'Painel como administrador' : 'Sem privilégios de administrador'}</span>
          <span class="chip">${icon('save', 12)} ${backups ? `${backups} ajuste${backups === 1 ? '' : 's'} com backup` : 'Nenhum ajuste aplicado ainda'}</span>
          <span class="chip ok">${icon('bolt', 12)} Efeito imediato ao ativar</span>
        </div>
        ${d.is_admin ? '' : `<p class="pers-note" style="margin-top:10px">${icon('info', 12)}<span>Alguns ajustes de sistema (como telemetria e serviços) precisam do painel aberto como administrador. Os ajustes do usuário continuam funcionando normalmente.</span></p>`}
      </div>
    </section>
    ${groups.map(groupHtml).join('')}
    <div class="card tw-foot">
      <span class="tw-foot-ico">${icon('shieldCheck', 18)}</span>
      <div class="grow">
        <strong>Tudo reversível</strong>
        <p>${backups ? `${backups} ajuste${backups === 1 ? '' : 's'} possui${backups === 1 ? '' : 'm'} backup salvo neste PC. Reverter restaura os valores originais do Windows.` : 'Quando você ativar um ajuste, o valor original fica guardado antes de qualquer alteração.'}</p>
      </div>
      <button class="btn btn-danger-soft btn-sm${opt.confirmRevert ? ' is-confirm' : ''}" type="button" id="tw-revert-all"${backups && !opt.busy ? '' : ' disabled'}>
        ${opt.busy === '__revert_all__' ? '<span class="spinner tw-spin"></span> Revertendo…' : `${icon('rotate', 14)} ${opt.confirmRevert ? 'Confirmar reversão de tudo?' : 'Reverter tudo'}`}
      </button>
    </div>`;
}

function renderBody() {
  const host = $('#tw-body');
  if (host) host.innerHTML = bodyHtml();
}

async function load(force = false) {
  if (opt.loading) return;
  opt.loading = true;
  if (force) opt.error = '';
  if (!opt.data) renderBody();
  try {
    const res = await call('tweaks.list');
    if (!opt.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível ler os ajustes.');
    opt.data = res;
    opt.error = '';
  } catch (err) {
    if (!opt.alive) return;
    opt.error = err.message || 'Não foi possível ler os ajustes.';
  } finally {
    opt.loading = false;
    if (opt.alive) renderBody();
  }
}

function clearConfirm() {
  clearTimeout(opt.confirmTimer);
  opt.confirmTimer = 0;
  opt.confirmRevert = false;
}

async function toggleItem(id, wantOn) {
  if (!id || opt.busy) return;
  opt.busy = id;
  clearConfirm();
  renderBody();
  try {
    const res = await call(wantOn ? 'tweaks.apply' : 'tweaks.revert', { id });
    if (!opt.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível alterar este ajuste.');
    if (res.state) opt.data = res.state;
    if (wantOn) sfx.toggle(true); else sfx.tick();
    toast(res.message || (wantOn ? 'Ajuste ativado.' : 'Ajuste revertido.'), 'ok', wantOn ? 'bolt' : 'rotate', 3200);
  } catch (err) {
    if (!opt.alive) return;
    sfx.error();
    toast(err.message || 'Não foi possível alterar este ajuste.', 'err');
  } finally {
    opt.busy = '';
    if (opt.alive) renderBody();
  }
}

async function runAction(id) {
  if (!id || opt.busy) return;
  opt.busy = id;
  clearConfirm();
  renderBody();
  try {
    const res = await call('tweaks.run', { id });
    if (!opt.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível executar esta ação.');
    sfx.apply();
    toast(res.message || 'Ação concluída.', 'ok', id === 'cleanup_temp' ? 'broom' : 'wifi', 4000);
  } catch (err) {
    if (!opt.alive) return;
    sfx.error();
    toast(err.message || 'Não foi possível executar esta ação.', 'err');
  } finally {
    opt.busy = '';
    if (opt.alive) renderBody();
  }
}

async function revertAll() {
  if (opt.busy) return;
  if (!opt.confirmRevert) {
    opt.confirmRevert = true;
    sfx.tick();
    renderBody();
    opt.confirmTimer = setTimeout(() => {
      opt.confirmRevert = false;
      if (opt.alive) renderBody();
    }, 3600);
    return;
  }
  clearConfirm();
  opt.busy = '__revert_all__';
  renderBody();
  try {
    const res = await call('tweaks.revert_all');
    if (!opt.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível reverter os ajustes.');
    if (res.state) opt.data = res.state;
    sfx.apply();
    toast(res.message || 'Ajustes revertidos.', 'ok', 'rotate', 3600);
  } catch (err) {
    if (!opt.alive) return;
    sfx.error();
    toast(err.message || 'Não foi possível reverter os ajustes.', 'err');
  } finally {
    opt.busy = '';
    if (opt.alive) renderBody();
  }
}

export function renderOptimize(root) {
  rootEl = root;
  clearConfirm();
  opt.alive = true;
  opt.data = null;
  opt.error = '';
  opt.busy = '';
  opt.loading = false;

  root.innerHTML = `
    <div class="page tw-page">
      <div class="page-head">
        <div>
          <div class="page-eyebrow">Otimização Pós Formatação</div>
          <h1 class="page-title">Otimização <span class="grad">Pós Formatação</span></h1>
        </div>
      </div>
      <div id="tw-body"></div>
    </div>`;

  const body = root.querySelector('#tw-body');
  if (body) {
    body.addEventListener('change', (ev) => {
      const input = ev.target.closest('input[data-tw-toggle]');
      if (!input) return;
      toggleItem(input.dataset.twToggle, input.checked);
    });
    body.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button');
      if (!btn || !body.contains(btn) || btn.disabled) return;
      if (btn.dataset.twRun) { runAction(btn.dataset.twRun); return; }
      if (btn.id === 'tw-revert-all') { revertAll(); return; }
      if (btn.hasAttribute('data-tw-retry')) { opt.error = ''; opt.data = null; load(true); return; }
      // clicar no cartão de um ajuste alterna o interruptor
      const row = btn.closest('label.tw-row');
      if (row) {
        const input = row.querySelector('input[data-tw-toggle]');
        if (input && !input.disabled) input.click();
      }
    });
  }
  renderBody();
  load(true);
}

export function destroyOptimize() {
  opt.alive = false;
  clearConfirm();
  rootEl = null;
}
