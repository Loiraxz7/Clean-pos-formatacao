// Página Driver: verificação total pós-formatação, atualização em 1 clique pelo
// Windows Update, limpeza segura de drivers antigos/caches e inventário do PC.
import { escapeHtml } from '../store.js';
import { icon } from '../icons.js';
import { sfx } from '../sfx.js';
import { call } from '../api.js';
import { toast } from '../ui.js';
import { renderGpuSection, refreshGpu, destroyGpu, prefetchGpu } from './gpu.js';

const CLASS_LABELS = {
  Display: 'Vídeo', Net: 'Rede', MEDIA: 'Som e mídia', AudioEndpoint: 'Áudio', USB: 'USB', HIDClass: 'Entrada (HID)',
  Mouse: 'Mouse', Keyboard: 'Teclado', Bluetooth: 'Bluetooth', Camera: 'Câmera', Image: 'Imagem', Printer: 'Impressora',
  System: 'Sistema', Firmware: 'Firmware', Monitor: 'Monitor', DiskDrive: 'Disco', SCSIAdapter: 'Controladora de disco',
  Battery: 'Bateria', WPD: 'Dispositivo portátil', SmartCardReader: 'Smart card', SecurityDevices: 'Segurança (TPM)',
  SoftwareComponent: 'Componente de software', SoftwareDevice: 'Dispositivo de software', XnaComposite: 'Controle de jogos',
  OtherHardware: 'Outros / sistema', Extension: 'Extensão',
};

const JOB_KINDS = ['check', 'update', 'store', 'cleanup'];
const JOB_LABELS = {
  check: 'Verificação completa de drivers',
  update: 'Atualização de drivers',
  store: 'Análise do Driver Store',
  cleanup: 'Limpeza de drivers antigos',
};

const CAT_ICONS = {
  video: 'monitor', audio: 'volume', network: 'wifi', wifi: 'wifi', bluetooth: 'wifi',
  chipset: 'chip', storage: 'disk', input: 'mouse', camera: 'image', printer: 'file', security: 'shieldCheck',
};

const WU_CLASS_ICONS = {
  display: 'monitor', media: 'volume', audioendpoint: 'volume', net: 'wifi', bluetooth: 'wifi',
  system: 'chip', usb: 'mouse', hidclass: 'mouse', camera: 'image', image: 'image',
  printer: 'file', firmware: 'shieldCheck', securitydevices: 'shieldCheck', scsiadapter: 'disk', diskdrive: 'disk',
};

function newJobs() {
  const jobs = {};
  JOB_KINDS.forEach((k) => { jobs[k] = { job: null, result: null, openLog: false, handled: '', sig: '' }; });
  return jobs;
}

const drv = {
  data: null,
  loading: false,
  error: '',
  query: '',
  cls: 'all',
  alive: false,
  exporting: false,
  report: null,
  jobs: newJobs(),
  sel: { scanAt: '', pkgs: new Set(), caches: new Set() },
  confirmClean: false,
  confirmTimer: 0,
  autoUpdate: false,
  polling: false,
  pollTimer: 0,
};

let rootEl = null;
let drvTab = 'drivers';
let gpuMounted = false;

const $ = (sel) => (rootEl ? rootEl.querySelector(sel) : null);

function clearTimers() {
  clearTimeout(drv.pollTimer);
  drv.pollTimer = 0;
  clearTimeout(drv.confirmTimer);
  drv.confirmTimer = 0;
  drv.polling = false;
}

function reset() {
  clearTimers();
  Object.assign(drv, {
    data: null, loading: false, error: '', query: '', cls: 'all', alive: false, exporting: false, report: null,
    jobs: newJobs(), sel: { scanAt: '', pkgs: new Set(), caches: new Set() },
    confirmClean: false, confirmTimer: 0, autoUpdate: false, polling: false, pollTimer: 0,
  });
}

const CLASS_LOOKUP = Object.create(null);
Object.keys(CLASS_LABELS).forEach((k) => { CLASS_LOOKUP[k.toLowerCase()] = CLASS_LABELS[k]; });

function classLabel(c) {
  const raw = String(c || '').trim();
  if (!raw) return 'Sem classe';
  return CLASS_LOOKUP[raw.toLowerCase()] || raw;
}

function classIcon(c) {
  const raw = String(c || '').toLowerCase();
  if (raw === 'display' || raw === 'monitor') return 'monitor';
  if (raw === 'net') return 'wifi';
  if (raw === 'media' || raw === 'audioendpoint') return 'volume';
  if (raw === 'usb' || raw === 'hidclass' || raw === 'mouse' || raw === 'keyboard') return 'mouse';
  if (raw === 'bluetooth') return 'wifi';
  if (raw === 'firmware' || raw === 'system') return 'chip';
  if (raw === 'diskdrive' || raw === 'scsiadapter') return 'disk';
  if (raw === 'camera' || raw === 'image') return 'image';
  if (raw === 'printer') return 'file';
  return 'chip';
}

function clampi(n, lo, hi) {
  const x = Number(n);
  if (!Number.isFinite(x)) return lo;
  return Math.max(lo, Math.min(hi, x));
}

function fmtBytes(value) {
  const n = Number(value) || 0;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2).replace('.', ',')} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1).replace('.', ',')} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${Math.round(n)} B`;
}

function hhmm(date) {
  try {
    return new Date(date).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  } catch (err) {
    return '—';
  }
}

function dateShort(date) {
  try {
    return new Date(date).toLocaleDateString('pt-BR');
  } catch (err) {
    return '—';
  }
}

function spinner(w = 13) {
  return `<span class="spinner" style="width:${w}px;height:${w}px;border-width:2px"></span>`;
}

// ------------------------------------------------------------------- filtros
function driversFiltered() {
  const d = drv.data;
  if (!d) return [];
  const q = drv.query.trim().toLowerCase();
  return (d.drivers || []).filter((it) => {
    if (drv.cls !== 'all' && it.class !== drv.cls) return false;
    if (!q) return true;
    const hay = `${it.name || ''} ${it.provider || ''} ${it.inf || ''} ${classLabel(it.class)} ${it.version || ''}`.toLowerCase();
    return hay.includes(q);
  });
}

function classOptions() {
  const d = drv.data;
  if (!d) return '';
  const counts = new Map();
  (d.drivers || []).forEach((it) => counts.set(it.class, (counts.get(it.class) || 0) + 1));
  const entries = [...counts.entries()].sort((a, b) => classLabel(a[0]).localeCompare(classLabel(b[0]), 'pt-BR'));
  return '<option value="all">Todas as categorias (' + (d.drivers_count || 0) + ')</option>' +
    entries.map(([cls, n]) => `<option value="${escapeHtml(cls)}">${escapeHtml(classLabel(cls))} (${n})</option>`).join('');
}

// ============================================================ HERO (1 clique)
function heroHtml() {
  return `<section class="drv-hero" id="drv-hero">
    <div class="drv-hero-orb" aria-hidden="true">
      <i class="drv-orb-ring"></i>
      <i class="drv-orb-ring r2"></i>
      <i class="drv-orb-glow"></i>
      <span class="drv-hero-emblem">${icon('layers', 30)}</span>
    </div>
    <div class="drv-hero-text">
      <span class="drv-hero-kicker">${icon('sparkles', 12)} Central de drivers pós-formatação</span>
      <h2>Deixe <em>tudo</em> pronto em 1 clique</h2>
      <p>Verifica vídeo, som, rede, Wi-Fi, Bluetooth, chipset, armazenamento, USB e drivers genéricos do Windows (DLLs e pacotes padrão) — inclusive os que costumam exigir download manual. Depois baixa e instala todos os pendentes pelo Windows Update de uma vez.</p>
      <div class="drv-hero-actions">
        <button class="btn btn-primary drv-cta" type="button" id="drv-check-all">${icon('search', 15)} Verificar todos os drivers</button>
        <button class="btn btn-soft drv-cta" type="button" id="drv-update-all">${icon('download', 15)} Baixar e atualizar todos</button>
      </div>
      <div class="drv-hero-steps">
        <span><b>1</b> Verificar tudo</span>
        <span><b>2</b> Baixar e atualizar</span>
        <span><b>3</b> Limpar antigos</span>
      </div>
    </div>
    <div class="drv-hero-badge" id="drv-hero-badge"></div>
  </section>`;
}

function heroBadgeHtml() {
  const check = drv.jobs.check;
  const update = drv.jobs.update;
  const runningCheck = check.job && check.job.state === 'running';
  const runningUpdate = update.job && update.job.state === 'running';
  if (runningUpdate) {
    return `<span class="chip accent"><i class="live-dot"></i> Atualizando… ${clampi(update.job.progress, 0, 100)}%</span>`;
  }
  if (runningCheck) {
    return `<span class="chip accent"><i class="live-dot"></i> Verificando… ${clampi(check.job.progress, 0, 100)}%</span>`;
  }
  const r = check.result;
  if (!r) {
    return `<span class="chip">${icon('search', 12)} Ainda não verificado</span><span class="chip drv-badge-sub">${icon('bolt', 12)} 1 clique para começar</span>`;
  }
  const att = Number((r.summary || {}).attention) || 0;
  const wu = Number(((r.wu || {}).items || []).length) || 0;
  const chips = [];
  if (att || wu) {
    chips.push(`<span class="chip warn">${icon('alert', 12)} ${att + wu} pendência${att + wu === 1 ? '' : 's'}</span>`);
    if (wu) chips.push(`<span class="chip">${icon('download', 12)} ${wu} no Windows Update</span>`);
    if (att) chips.push(`<span class="chip">${icon('chip', 12)} ${att} dispositivo${att === 1 ? '' : 's'}</span>`);
  } else {
    chips.push(`<span class="chip ok">${icon('checkCircle', 12)} Tudo em dia</span>`);
  }
  chips.push(`<span class="chip drv-badge-sub">${icon('clock', 12)} ${escapeHtml(hhmm(r.scanned_at))}</span>`);
  return chips.join('');
}

function updateHero() {
  if (!rootEl) return;
  const badge = $('#drv-hero-badge');
  if (badge) badge.innerHTML = heroBadgeHtml();
  const checkJob = drv.jobs.check.job;
  const updateJob = drv.jobs.update.job;
  const runningCheck = !!(checkJob && checkJob.state === 'running');
  const runningUpdate = !!(updateJob && updateJob.state === 'running');
  const runningCleanup = !!(drv.jobs.cleanup.job && drv.jobs.cleanup.job.state === 'running');
  const btnCheck = $('#drv-check-all');
  if (btnCheck) {
    btnCheck.disabled = runningCheck || runningCleanup;
    btnCheck.innerHTML = runningCheck
      ? `${spinner()} Verificando… ${clampi(checkJob.progress, 0, 100)}%`
      : `${icon('search', 15)} Verificar todos os drivers`;
  }
  const btnUpdate = $('#drv-update-all');
  if (btnUpdate) {
    btnUpdate.disabled = runningUpdate || runningCleanup || drv.autoUpdate;
    btnUpdate.innerHTML = runningUpdate
      ? `${spinner()} Atualizando… ${clampi(updateJob.progress, 0, 100)}%`
      : `${icon('download', 15)} Baixar e atualizar todos`;
  }
}

// ================================================================ JOB PANELS
function jobResultHtml(kind, job) {
  const r = job.result;
  if (!r || job.state !== 'done') return '';
  if (kind === 'update') {
    const upd = Number(r.updated) || 0;
    const fail = Number(r.failed) || 0;
    if (!upd && !fail) return '';
    const parts = [`<span class="chip ok">${icon('checkCircle', 12)} ${upd} instalado${upd === 1 ? '' : 's'}</span>`];
    if (fail) parts.push(`<span class="chip warn">${icon('alert', 12)} ${fail} falhou(aram)</span>`);
    if (r.reboot) parts.push(`<span class="chip warn">${icon('power', 12)} Reinicie o PC para concluir</span>`);
    return `<div class="drv-job-extra">${parts.join('')}</div>`;
  }
  if (kind === 'cleanup') {
    const removed = Array.isArray(r.removed) ? r.removed : [];
    const failed = Array.isArray(r.failed) ? r.failed : [];
    const parts = [`<span class="chip ${removed.length ? 'ok' : ''}">${icon(removed.length ? 'checkCircle' : 'info', 12)} ${removed.length} removido${removed.length === 1 ? '' : 's'} · ${escapeHtml(r.freed_text || fmtBytes(r.freed))} liberados</span>`];
    if (failed.length) parts.push(`<span class="chip warn">${icon('alert', 12)} ${failed.length} não removido${failed.length === 1 ? '' : 's'}</span>`);
    return `<div class="drv-job-extra">${parts.join('')}</div>`;
  }
  return '';
}

function jobPanelHtml(kind) {
  const st = drv.jobs[kind];
  const job = st.job;
  if (!job) return '';
  const running = job.state === 'running';
  const error = job.state === 'error';
  const pct = running ? clampi(job.progress, 0, 100) : 100;
  const log = Array.isArray(job.log) ? job.log : [];
  const cls = running ? 'is-running' : error ? 'is-error' : 'is-done';
  const stage = job.stage || (running ? 'Em andamento…' : error ? 'Erro' : 'Concluído');
  const msg = job.message || (running ? 'Trabalhando…' : '');
  const logHtml = st.openLog && log.length
    ? `<div class="drv-log" data-log="${kind}">${log.map((l) => `<div class="drv-log-line ${escapeHtml(l.level || 'info')}"><span>${escapeHtml(l.t || '')}</span><b>${escapeHtml(l.text || '')}</b></div>`).join('')}</div>`
    : '';
  return `<div class="drv-job ${cls}" data-job="${kind}">
    <div class="drv-job-head">
      <span class="drv-job-ico">${running ? spinner(16) : icon(error ? 'alert' : 'checkCircle', 18)}</span>
      <div class="drv-job-headtext">
        <strong>${escapeHtml(job.label || JOB_LABELS[kind] || 'Trabalho')}</strong>
        <span>${escapeHtml(stage)}</span>
      </div>
      <span class="drv-job-pct">${running ? `${pct}%` : error ? 'Erro' : '100%'}</span>
      <button class="btn btn-ghost btn-sm drv-log-btn" type="button" data-drv-log="${kind}">${icon('file', 13)} ${st.openLog ? 'Ocultar log' : 'Ver log'}${log.length ? ` (${log.length})` : ''}</button>
    </div>
    <div class="drv-progress${running ? ' is-live' : ''}${error ? ' is-error' : ''}"><i style="width:${running ? Math.max(4, pct) : 100}%"></i></div>
    <div class="drv-job-msg">${escapeHtml(msg)}</div>
    ${jobResultHtml(kind, job)}
    ${logHtml}
  </div>`;
}

function syncJobPanel(kind, force = false) {
  if (!rootEl) return;
  const host = $(`#drv-job-${kind}`);
  if (!host) return;
  const st = drv.jobs[kind];
  const job = st.job;
  if (!job) {
    if (host.innerHTML) host.innerHTML = '';
    st.sig = '';
    return;
  }
  const logLen = Array.isArray(job.log) ? job.log.length : 0;
  const sig = JSON.stringify([job.state, job.stage, job.progress, job.message, logLen, st.openLog, job.finished_at, job.error]);
  if (!force && sig === st.sig) return;
  st.sig = sig;
  host.innerHTML = jobPanelHtml(kind);
  const logEl = host.querySelector('.drv-log');
  if (logEl) logEl.scrollTop = logEl.scrollHeight;
}

// ============================================================ RESULTADO CHECK
function checkResult() {
  return drv.jobs.check.result;
}

function resultsHtml() {
  const r = checkResult();
  if (!r) return '';
  const sum = r.summary || {};
  const wu = r.wu || {};
  const wuItems = Array.isArray(wu.items) ? wu.items : [];
  const checklist = Array.isArray(r.checklist) ? r.checklist : [];
  const attention = Array.isArray(r.attention) ? r.attention : [];
  const warnCats = Number(sum.warn_categories) || 0;
  const okCats = Number(sum.ok_categories) || 0;
  const totalCats = checklist.length;

  const tiles = [
    { ico: attention.length ? 'alert' : 'checkCircle', tc: attention.length ? 'var(--warn)' : 'var(--ok)', val: String(attention.length), lab: attention.length === 1 ? 'item precisa de atenção' : 'itens precisam de atenção' },
    { ico: 'download', tc: '#67e8f9', val: String(wuItems.length), lab: wuItems.length === 1 ? 'driver pendente no Windows Update' : 'drivers pendentes no Windows Update' },
    { ico: 'chip', tc: 'var(--accent-2)', val: String(Number(r.drivers_count) || 0), lab: 'drivers de terceiros (oem*.inf)' },
    { ico: 'checkCircle', tc: okCats ? 'var(--ok)' : 'var(--text-3)', val: `${okCats}/${totalCats}`, lab: 'categorias com driver ok' },
  ];
  const sumHtml = `<div class="drv-sum-grid">${tiles.map((t) => `<div class="card drv-sum-tile" style="--tc:${t.tc}">
      <span class="drv-sum-ico">${icon(t.ico, 17)}</span>
      <div style="min-width:0"><div class="drv-sum-val">${escapeHtml(t.val)}</div><div class="drv-sum-lab">${escapeHtml(t.lab)}</div></div>
    </div>`).join('')}</div>`;

  const catState = { ok: 'OK', warn: 'Atenção', none: 'Não detectado', info: 'Padrão' };
  const catsHtml = `<section class="card drv-cats">
    <div class="drv-sec-head">
      <div>
        <span class="card-title">${icon('layers', 16)} Checklist pós-formatação</span>
        <p class="card-sub">Todas as categorias essenciais conferidas no PC, do vídeo e som até câmera, impressora e TPM.</p>
      </div>
      <span class="chip${warnCats ? ' warn' : ' ok'}">${icon(warnCats ? 'alert' : 'checkCircle', 12)} ${warnCats ? `${warnCats} categoria${warnCats === 1 ? '' : 's'} pede${warnCats === 1 ?'':'m'} atenção` : 'Nenhuma categoria pendente'}</span>
    </div>
    <div class="drv-cats-grid">
      ${checklist.map((c) => {
        const st = ['ok', 'warn', 'none', 'info'].includes(c.status) ? c.status : 'info';
        const ico = CAT_ICONS[c.id] || 'chip';
        return `<div class="drv-cat is-${st}">
          <span class="drv-cat-ico">${icon(ico, 17)}</span>
          <span class="drv-cat-text"><strong>${escapeHtml(c.label || c.id)}</strong><span title="${escapeHtml(c.detail || '')}">${escapeHtml(c.detail || '')}</span></span>
          <span class="drv-cat-state">${escapeHtml(catState[st])}</span>
        </div>`;
      }).join('')}
    </div>
  </section>`;

  let attnHtml = '';
  if (attention.length) {
    attnHtml = `<section class="card drv-attn">
      <div class="drv-sec-head">
        <div>
          <span class="card-title">${icon('alert', 16)} O que precisa de atenção</span>
          <p class="card-sub">Dispositivos sem driver, com erro no Gerenciador de Dispositivos ou usando apenas o driver genérico do Windows.</p>
        </div>
        <span class="chip warn">${icon('alert', 12)} ${attention.length} item${attention.length === 1 ? '' : 's'}</span>
      </div>
      <div class="drv-attn-list">
        ${attention.map((it) => {
          const isProblem = it.kind === 'problem';
          const desc = it.description || it.reason || '';
          return `<div class="drv-attn-row ${isProblem ? 'is-problem' : 'is-generic'}">
            <span class="drv-attn-ico">${icon(isProblem ? 'alert' : 'info', 16)}</span>
            <div class="drv-attn-text">
              <strong title="${escapeHtml(it.instance || it.name || '')}">${escapeHtml(it.name || 'Dispositivo')}</strong>
              <span>${escapeHtml(it.class_label || classLabel(it.class))}${desc ? ` · ${escapeHtml(desc)}` : ''}</span>
            </div>
            ${isProblem && it.problem ? `<span class="chip warn" title="Código do problema no Gerenciador de Dispositivos">Código ${Number(it.problem)}</span>` : `<span class="chip">${icon('chip', 11)} Genérico</span>`}
          </div>`;
        }).join('')}
      </div>
      <p class="pers-note" style="margin-top:10px">${icon('info', 12)}<span>Use “Baixar e atualizar todos” para buscar esses drivers pelo Windows Update. Para chipset, vídeo ou rede que não apareçam lá, instale pelo site do fabricante ou pela aba Placa de vídeo.</span></p>
    </section>`;
  } else {
    attnHtml = `<div class="drv-good drv-good-big">${icon('checkCircle', 19)}<span><strong>Nenhum dispositivo pendente.</strong> Todos os dispositivos presentes usam drivers específicos do fabricante e estão respondendo normalmente.</span></div>`;
  }

  let wuBody = '';
  if (!wu.ok) {
    wuBody = `<p class="pers-note drv-wu-err">${icon('alert', 12)}<span>Não foi possível consultar o Windows Update agora${wu.error ? `: ${escapeHtml(wu.error)}` : '.'} Verifique a conexão e tente verificar de novo.</span></p>`;
  } else if (!wuItems.length) {
    wuBody = `<div class="drv-good">${icon('checkCircle', 18)}<span><strong>Nenhum driver pendente no Windows Update.</strong> O que o Windows tem para este PC já está instalado.</span></div>`;
  } else {
    let totalBytes = 0;
    wuItems.forEach((it) => { totalBytes += Number(it.size) || 0; });
    wuBody = `<div class="drv-wu-list">
        ${wuItems.map((it) => `<div class="drv-wu-row" data-wu-key="${escapeHtml(it.key || '')}">
          <span class="drv-wu-ico">${icon(WU_CLASS_ICONS[String(it.driver_class || '').toLowerCase()] || 'download', 16)}</span>
          <div class="drv-wu-text">
            <strong title="${escapeHtml(it.title || '')}">${escapeHtml(it.title || 'Driver')}</strong>
            <span>${escapeHtml(it.class_label || classLabel(it.driver_class))}${it.provider ? ` · ${escapeHtml(it.provider)}` : ''}${it.version ? ` · v${escapeHtml(it.version)}` : ''}${it.date ? ` · ${escapeHtml(it.date)}` : ''}</span>
          </div>
          <span class="chip">${escapeHtml(it.size_text || '—')}</span>
        </div>`).join('')}
      </div>
      <div class="drv-wu-foot">
        <span class="drv-wu-total">${icon('activity', 12)} ${wuItems.length} driver${wuItems.length === 1 ? '' : 's'} · download estimado ${escapeHtml(fmtBytes(totalBytes))}</span>
        <button class="btn btn-primary" type="button" id="drv-wu-all">${icon('download', 14)} Baixar e instalar todos (${wuItems.length})</button>
      </div>`;
  }
  const wuHtml = `<section class="card drv-wu${wu.ok && wuItems.length ? ' has-items' : ''}">
    <div class="drv-sec-head">
      <div>
        <span class="card-title">${icon('download', 16)} Drivers pendentes no Windows Update</span>
        <p class="card-sub">Inclui drivers opcionais e pacotes que o Windows não instala sozinho. O download e a instalação são feitos pelo próprio Windows Update.</p>
      </div>
      <span class="chip${wuItems.length ? ' warn' : wu.ok ? ' ok' : ''}">${icon(wuItems.length ? 'download' : wu.ok ? 'checkCircle' : 'alert', 12)} ${wu.ok ? `${wuItems.length} pendente${wuItems.length === 1 ? '' : 's'}` : 'Indisponível'}</span>
    </div>
    ${wuBody}
  </section>`;

  const os = r.os || {};
  return `${sumHtml}${catsHtml}${attnHtml}${wuHtml}
    <p class="pers-note drv-check-note">${icon('clock', 12)}<span>Verificação completa em ${escapeHtml(hhmm(r.scanned_at))} (${String(r.duration ?? '0').replace('.', ',')} s) · ${escapeHtml(os.caption || 'Windows')}${os.build ? ` build ${escapeHtml(os.build)}` : ''} · ${Number(sum.generic) || 0} driver(s) genérico(s) do Windows detectado(s).</span></p>`;
}

function renderResults() {
  if (!rootEl) return;
  const host = $('#drv-results');
  if (host) host.innerHTML = resultsHtml();
}

// =============================================================== LIMPEZA
function ensureStoreSelection() {
  const res = drv.jobs.store.result;
  if (!res) {
    drv.sel = { scanAt: '', pkgs: new Set(), caches: new Set() };
    return;
  }
  const scanAt = String(res.scanned_at || 'scan');
  if (drv.sel.scanAt === scanAt) return;
  const pkgs = new Set();
  (res.removable || []).forEach((p) => { if (p && p.driver) pkgs.add(String(p.driver).toLowerCase()); });
  const caches = new Set();
  (res.caches || []).forEach((c) => { if (c && c.id) caches.add(String(c.id)); });
  drv.sel = { scanAt, pkgs, caches };
}

function selectionStats() {
  const res = drv.jobs.store.result;
  if (!res) return { pkgs: 0, caches: 0, bytes: 0, count: 0 };
  let bytes = 0;
  let pkgs = 0;
  let caches = 0;
  (res.removable || []).forEach((p) => {
    if (drv.sel.pkgs.has(String(p.driver || '').toLowerCase())) { pkgs += 1; bytes += Number(p.size) || 0; }
  });
  (res.caches || []).forEach((c) => {
    if (drv.sel.caches.has(String(c.id || ''))) { caches += 1; bytes += Number(c.size) || 0; }
  });
  return { pkgs, caches, bytes, count: pkgs + caches };
}

function cleanResultHtml() {
  const r = drv.jobs.cleanup.result;
  if (!r) return '';
  const removed = Array.isArray(r.removed) ? r.removed : [];
  const failed = Array.isArray(r.failed) ? r.failed : [];
  if (!removed.length && !failed.length) return '';
  return `<div class="drv-clean-result">
    ${removed.length ? `<div class="drv-clean-ok">${icon('checkCircle', 16)}<span><strong>${removed.length} item${removed.length === 1 ? '' : 's'} removido${removed.length === 1 ? '' : 's'}</strong> · ${escapeHtml(r.freed_text || fmtBytes(r.freed))} liberados</span></div>` : ''}
    ${failed.length ? `<div class="drv-clean-fail">${icon('alert', 15)}<span>${failed.length} item${failed.length === 1 ? '' : 's'} não puderam ser removidos: ${escapeHtml(failed.map((f) => f.label || f.id || '—').join(', '))}</span></div>` : ''}
  </div>`;
}

function cleanHtml() {
  const store = drv.jobs.store;
  const runningScan = store.job && store.job.state === 'running';
  const runningClean = drv.jobs.cleanup.job && drv.jobs.cleanup.job.state === 'running';
  const res = store.result;
  const sel = selectionStats();
  const confirm = drv.confirmClean;
  const btnScan = `<button class="btn btn-soft drv-clean-scan" type="button" id="drv-store-scan"${runningScan || runningClean ? ' disabled' : ''}>${runningScan ? `${spinner()} Analisando… ${clampi(store.job.progress, 0, 100)}%` : `${icon('search', 14)} ${res ? 'Analisar de novo' : 'Analisar espaço'}`}</button>`;

  let body = '';
  if (!res) {
    body = `<p class="pers-note drv-clean-hint">${icon('info', 12)}<span>Clique em <b>Analisar espaço</b> para listar pacotes de drivers antigos fora de uso e caches de instaladores (NVIDIA, AMD, Intel). Nada é removido sem você marcar e confirmar.</span></p>`;
  } else {
    ensureStoreSelection();
    const pkgs = Array.isArray(res.removable) ? res.removable : [];
    const caches = Array.isArray(res.caches) ? res.caches : [];
    const sum = res.summary || {};
    const selAll = sel.count > 0 && sel.count === (pkgs.length + caches.length);
    body = `
      <div class="drv-clean-sum">
        <span class="chip">${icon('chip', 12)} ${Number(sum.packages) || 0} pacotes no Driver Store</span>
        <span class="chip${pkgs.length ? ' warn' : ' ok'}">${icon('trash', 12)} ${pkgs.length} removível${pkgs.length === 1 ? '' : 'is'} · ${escapeHtml(sum.removable_text || '0 B')}</span>
        <span class="chip${caches.length ? ' warn' : ''}">${icon('archive', 12)} ${caches.length} cache${caches.length === 1 ? '' : 's'} · ${escapeHtml(sum.caches_text || '0 B')}</span>
        <span class="chip">${icon('shieldCheck', 12)} ${Number(sum.in_use) || 0} em uso (protegidos)</span>
      </div>
      ${pkgs.length || caches.length ? `
      <div class="drv-clean-tools">
        <button class="btn btn-ghost btn-sm" type="button" data-drv-sel="${selAll ? 'none' : 'all'}"${runningClean ? ' disabled' : ''}>${icon(selAll ? 'x' : 'check', 13)} ${selAll ? 'Desmarcar todos' : 'Marcar todos'}</button>
        <span class="drv-clean-total" id="drv-clean-total">${sel.count} selecionado${sel.count === 1 ? '' : 's'} · ${escapeHtml(fmtBytes(sel.bytes))}</span>
        <button class="btn btn-danger-soft${confirm ? ' is-confirm' : ''}" type="button" id="drv-clean-run"${!sel.count || runningClean || runningScan ? ' disabled' : ''}>
          ${runningClean ? `${spinner()} Removendo… ${clampi(drv.jobs.cleanup.job.progress, 0, 100)}%` : confirm ? `${icon('trash', 14)} Confirmar remoção de ${sel.count} item${sel.count === 1 ? '' : 's'}?` : `${icon('trash', 14)} Remover selecionados`}
        </button>
      </div>
      <div class="drv-clean-cols">
        <div class="drv-clean-col">
          <div class="drv-clean-col-head">${icon('chip', 13)} Pacotes antigos fora de uso <span>${pkgs.length}</span></div>
          ${pkgs.length ? `<div class="drv-pkg-list">
            ${pkgs.map((p) => {
              const inf = String(p.driver || '').toLowerCase();
              const on = drv.sel.pkgs.has(inf);
              return `<label class="drv-pkg-row${on ? ' is-on' : ''}">
                <input class="drv-check" type="checkbox" data-drv-pkg="${escapeHtml(inf)}"${on ? ' checked' : ''}${runningClean ? ' disabled' : ''}>
                <span class="drv-pkg-ico">${icon(classIcon(p.class), 15)}</span>
                <span class="drv-pkg-text">
                  <strong title="${escapeHtml(p.provider || '')}">${escapeHtml(p.provider || 'Fabricante não informado')}</strong>
                  <span>${escapeHtml(p.driver || '')} · ${escapeHtml(classLabel(p.class))}${p.version ? ` · v${escapeHtml(p.version)}` : ''}${p.date ? ` · ${escapeHtml(p.date)}` : ''}</span>
                </span>
                <span class="drv-pkg-size">${escapeHtml(p.size_text || fmtBytes(p.size))}</span>
              </label>`;
            }).join('')}
          </div>` : `<div class="drv-good">${icon('checkCircle', 17)}<span>Nenhum pacote antigo fora de uso. Só ficaram os drivers ativos e os do próprio Windows.</span></div>`}
        </div>
        <div class="drv-clean-col">
          <div class="drv-clean-col-head">${icon('archive', 13)} Caches e instaladores extraídos <span>${caches.length}</span></div>
          ${caches.length ? `<div class="drv-pkg-list">
            ${caches.map((c) => {
              const cid = String(c.id || '');
              const on = drv.sel.caches.has(cid);
              return `<label class="drv-pkg-row drv-cache-row${on ? ' is-on' : ''}">
                <input class="drv-check" type="checkbox" data-drv-cache="${escapeHtml(cid)}"${on ? ' checked' : ''}${runningClean ? ' disabled' : ''}>
                <span class="drv-pkg-ico">${icon('archive', 15)}</span>
                <span class="drv-pkg-text">
                  <strong>${escapeHtml(c.label || cid)}</strong>
                  <span>${Array.isArray(c.paths) && c.paths.length ? escapeHtml(c.paths.map((x) => String(x).split(/[\\/]/).slice(-2).join('/')).join(' · ')) : 'Cache de download'}</span>
                </span>
                <span class="drv-pkg-size">${escapeHtml(c.size_text || fmtBytes(c.size))}</span>
              </label>`;
            }).join('')}
          </div>` : `<div class="drv-good">${icon('checkCircle', 17)}<span>Nenhum cache ou instalador extraído ocupando espaço.</span></div>`}
        </div>
      </div>
      <p class="pers-note">${icon('shieldCheck', 12)}<span>Protegidos automaticamente: drivers em uso, pacotes de boot e drivers do Windows. A remoção usa o <b>pnputil</b> e o espaço só é liberado depois de confirmar. Drivers em uso somam ${escapeHtml(sum.total_text || '0 B')} no total.</span></p>` : `<div class="drv-good">${icon('checkCircle', 18)}<span><strong>Driver Store enxuto.</strong> Nenhum driver antigo fora de uso e nenhum cache pesado encontrado.</span></div>`}
      ${cleanResultHtml()}`;
  }

  return `<div class="drv-clean-head">
      <span class="drv-clean-ico">${icon('broom', 20)}</span>
      <div class="grow">
        <span class="card-title">Limpar drivers antigos e pesados</span>
        <p class="card-sub">Encontra pacotes de drivers antigos fora de uso e caches de instaladores (NVIDIA, AMD, Intel) que só ocupam espaço depois das atualizações.</p>
      </div>
      ${btnScan}
    </div>
    ${body}`;
}

function renderClean() {
  if (!rootEl) return;
  const host = $('#drv-clean');
  if (host) host.innerHTML = cleanHtml();
}

function updateCleanTotals() {
  const res = drv.jobs.store.result;
  if (!res) return;
  const sel = selectionStats();
  const totalItems = (res.removable || []).length + (res.caches || []).length;
  const totalEl = $('#drv-clean-total');
  if (totalEl) totalEl.textContent = `${sel.count} selecionado${sel.count === 1 ? '' : 's'} · ${fmtBytes(sel.bytes)}`;
  const runBtn = $('#drv-clean-run');
  if (runBtn) {
    const runningClean = drv.jobs.cleanup.job && drv.jobs.cleanup.job.state === 'running';
    const runningScan = drv.jobs.store.job && drv.jobs.store.job.state === 'running';
    runBtn.disabled = !sel.count || runningClean || runningScan;
    if (!runningClean) {
      runBtn.classList.toggle('is-confirm', drv.confirmClean);
      runBtn.innerHTML = drv.confirmClean
        ? `${icon('trash', 14)} Confirmar remoção de ${sel.count} item${sel.count === 1 ? '' : 's'}?`
        : `${icon('trash', 14)} Remover selecionados`;
    }
  }
  const selBtn = rootEl.querySelector('[data-drv-sel]');
  if (selBtn) {
    const all = sel.count > 0 && sel.count === totalItems;
    selBtn.dataset.drvSel = all ? 'none' : 'all';
    selBtn.innerHTML = `${icon(all ? 'x' : 'check', 13)} ${all ? 'Desmarcar todos' : 'Marcar todos'}`;
  }
  rootEl.querySelectorAll('input[data-drv-pkg]').forEach((inp) => {
    inp.checked = drv.sel.pkgs.has(String(inp.dataset.drvPkg || '').toLowerCase());
    const row = inp.closest('.drv-pkg-row');
    if (row) row.classList.toggle('is-on', inp.checked);
  });
  rootEl.querySelectorAll('input[data-drv-cache]').forEach((inp) => {
    inp.checked = drv.sel.caches.has(String(inp.dataset.drvCache || ''));
    const row = inp.closest('.drv-pkg-row');
    if (row) row.classList.toggle('is-on', inp.checked);
  });
}

function applyCleanupToStore() {
  const res = drv.jobs.cleanup.result;
  const store = drv.jobs.store.result;
  if (!res || !store) return;
  const removed = Array.isArray(res.removed) ? res.removed : [];
  const remPkgs = new Set(removed.filter((x) => x.type === 'package').map((x) => String(x.id || '').toLowerCase()));
  const remCaches = new Set(removed.filter((x) => x.type === 'cache').map((x) => String(x.id || '')));
  if (remPkgs.size) {
    store.removable = (store.removable || []).filter((p) => !remPkgs.has(String(p.driver || '').toLowerCase()));
    remPkgs.forEach((id) => drv.sel.pkgs.delete(id));
  }
  if (remCaches.size) {
    store.caches = (store.caches || []).filter((c) => !remCaches.has(String(c.id || '')));
    remCaches.forEach((id) => drv.sel.caches.delete(id));
  }
  const remBytes = (store.removable || []).reduce((acc, p) => acc + (Number(p.size) || 0), 0);
  const cacheBytes = (store.caches || []).reduce((acc, c) => acc + (Number(c.size) || 0), 0);
  store.summary = {
    ...(store.summary || {}),
    removable: (store.removable || []).length,
    removable_bytes: remBytes,
    removable_text: fmtBytes(remBytes),
    caches_bytes: cacheBytes,
    caches_text: fmtBytes(cacheBytes),
  };
  drv.sel.scanAt = `${store.scanned_at || 'scan'}#cleaned`;
}

// =============================================================== INVENTÁRIO
function inventoryStatsHtml() {
  const d = drv.data;
  const has = (d.problems_count || 0) > 0;
  const tiles = [
    {
      ico: has ? 'alert' : 'checkCircle', tc: has ? 'var(--warn)' : 'var(--ok)',
      val: String(d.problems_count || 0),
      lab: has ? (d.problems_count === 1 ? 'dispositivo precisa de atenção' : 'dispositivos precisam de atenção') : 'nenhum dispositivo com problema',
    },
    { ico: 'chip', tc: 'var(--accent-2)', val: String(d.drivers_count || 0), lab: 'drivers de terceiros instalados (oem*.inf)' },
    {
      ico: 'shieldCheck', tc: has ? 'var(--warn)' : 'var(--ok)',
      val: has ? 'Atenção' : 'Tudo certo',
      lab: has ? 'resolva os itens destacados abaixo' : 'todos os dispositivos respondendo',
    },
    { ico: 'clock', tc: '#67e8f9', val: hhmm(d.scanned_at), lab: `verificação de ${dateShort(d.scanned_at)}${d.scan_seconds != null ? ` · ${String(d.scan_seconds).replace('.', ',')} s` : ''}` },
  ];
  return tiles.map((t) => `<div class="card stat-tile drv-stat" style="--tc:${t.tc}">
      <span class="st-ico">${icon(t.ico, 18)}</span>
      <div style="min-width:0;flex:1">
        <div class="st-val">${escapeHtml(t.val)}</div>
        <div class="st-lab" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${escapeHtml(t.lab)}">${escapeHtml(t.lab)}</div>
      </div>
    </div>`).join('');
}

function problemsHtml() {
  const list = drv.data.problems || [];
  if (!list.length) {
    return `<div class="drv-good">${icon('checkCircle', 19)}<span><strong>Nenhum dispositivo com problema.</strong> Todos os dispositivos presentes no PC estão respondendo normalmente agora.</span></div>`;
  }
  return list.map((it) => `<div class="drv-problem">
      <span class="di-ico">${icon('alert', 17)}</span>
      <div class="drv-info">
        <div class="drv-name" title="${escapeHtml(it.instance || it.name)}">${escapeHtml(it.name || 'Dispositivo')}</div>
        <div class="drv-sub">${escapeHtml(classLabel(it.class))}${it.status ? ` · ${escapeHtml(it.status)}` : ''}${it.description ? ` · ${escapeHtml(it.description)}` : ''}</div>
      </div>
      ${it.problem ? `<span class="chip warn" title="Código do problema no Gerenciador de Dispositivos">Código ${Number(it.problem)}</span>` : ''}
    </div>`).join('');
}

function driverRowsHtml() {
  const list = driversFiltered();
  if (!drv.data.drivers_count) {
    return `<div class="empty-state" style="padding:28px 16px">
      <span class="e-ico">${icon('chip', 24)}</span>
      <strong>Nenhum driver de terceiros encontrado</strong>
      <p>O Windows não listou pacotes oem*.inf instalados neste PC.</p>
    </div>`;
  }
  if (!list.length) {
    return `<div class="empty-state" style="padding:28px 16px">
      <span class="e-ico">${icon('search', 24)}</span>
      <strong>Nenhum driver encontrado com esse filtro</strong>
      <p>Tente outro termo de busca ou selecione outra categoria.</p>
    </div>`;
  }
  return `<div class="drv-list">${list.map((it) => `<div class="drv-row">
      <span class="drv-ico">${icon(classIcon(it.class), 16)}</span>
      <div class="drv-info">
        <div class="drv-name" title="${escapeHtml(it.name)}">${escapeHtml(it.name || 'Dispositivo')}</div>
        <div class="drv-sub">${escapeHtml(it.provider || 'Fabricante não informado')} · ${escapeHtml(classLabel(it.class))}${it.date ? ` · ${escapeHtml(it.date)}` : ''}${it.inf ? ` · ${escapeHtml(it.inf)}` : ''}${it.signed === true ? ' · assinado' : it.signed === false ? ' · sem assinatura' : ''}</div>
      </div>
      <span class="drv-ver" title="Versão do driver">${escapeHtml(it.version || '—')}</span>
    </div>`).join('')}</div>`;
}

function inventoryHtml() {
  if (drv.error && !drv.data) {
    return `<div class="empty-state card">
      <span class="e-ico">${icon('alert', 26)}</span>
      <strong>Não foi possível verificar os drivers</strong>
      <p>${escapeHtml(drv.error)}</p>
      <button class="btn btn-soft" type="button" data-drv-retry>${icon('refresh', 14)} Tentar de novo</button>
    </div>`;
  }
  if (!drv.data) {
    return `<div class="loading-state"><span class="spinner"></span> Lendo dispositivos e drivers instalados no Windows…</div>`;
  }
  const d = drv.data;
  const total = driversFiltered().length;
  return `
    <div class="stat-strip" id="drv-stats">${inventoryStatsHtml()}</div>
    <div class="card tab-card drv-inv-card">
      <div style="display:flex;align-items:center;gap:9px;flex-wrap:wrap">
        <span class="card-title">${icon('alert', 16)} Dispositivos que precisam de atenção</span>
        <span class="chip${(d.problems_count || 0) > 0 ? ' warn' : ' ok'}" style="margin-left:auto">${icon((d.problems_count || 0) > 0 ? 'alert' : 'checkCircle', 12)} ${d.problems_count || 0}</span>
      </div>
      <p class="card-sub">Lido direto do Gerenciador de Dispositivos. Um ponto de exclamação ali normalmente aparece aqui também.</p>
      <div style="margin-top:12px">${problemsHtml()}</div>
    </div>
    <div class="card tab-card drv-inv-card">
      <div style="display:flex;align-items:center;gap:9px;flex-wrap:wrap">
        <span class="card-title">${icon('chip', 16)} Drivers de terceiros instalados</span>
        <span class="chip" style="margin-left:auto">${d.drivers_count || 0} ${d.drivers_count === 1 ? 'pacote' : 'pacotes'} oem*.inf</span>
      </div>
      <p class="card-sub">Fabricantes instalam os próprios drivers em arquivos oem*.inf. É aqui que aparecem placa de vídeo, rede, som, chipset e periféricos.</p>
      <div class="toolbar-row" style="margin-top:12px">
        <div class="search-box">
          ${icon('search', 15)}
          <input class="field" id="drv-search" type="search" placeholder="Buscar por nome, fabricante, INF ou versão…" autocomplete="off" spellcheck="false" aria-label="Buscar driver" value="${escapeHtml(drv.query)}">
        </div>
        <select class="select-field" id="drv-class" aria-label="Filtrar por categoria">${classOptions()}</select>
      </div>
      <div id="drv-list">${driverRowsHtml()}</div>
      <div class="pers-note" id="drv-count" style="margin-top:11px">${icon('info', 12)}<span>Mostrando ${total} de ${d.drivers_count || 0} drivers.</span></div>
    </div>
    <div class="card tab-card drv-inv-card">
      <span class="card-title">${icon('sliders', 16)} Atalhos do Windows</span>
      <p class="card-sub">Abra as telas do próprio Windows para atualizações opcionais ou para conferir um dispositivo manualmente.</p>
      <div class="toolbar-row" style="margin:12px 0 0">
        <button class="btn btn-soft btn-sm" type="button" data-drv-open="update">${icon('download', 14)} Windows Update</button>
        <button class="btn btn-soft btn-sm" type="button" data-drv-open="optional">${icon('sparkles', 14)} Atualizações opcionais</button>
        <button class="btn btn-soft btn-sm" type="button" data-drv-open="devmgmt">${icon('sliders', 14)} Gerenciador de Dispositivos</button>
      </div>
    </div>`;
}

function renderInventory() {
  if (!rootEl) return;
  const host = $('#drv-inventory');
  if (host) host.innerHTML = inventoryHtml();
  const cls = $('#drv-class');
  if (cls && drv.data) cls.value = drv.cls;
}

function renderListOnly() {
  const host = $('#drv-list');
  if (host) host.innerHTML = driverRowsHtml();
  const note = $('#drv-count');
  if (note && drv.data) {
    note.innerHTML = `${icon('info', 12)}<span>Mostrando ${driversFiltered().length} de ${drv.data.drivers_count || 0} drivers.</span>`;
  }
}

// =============================================================== RENDER ALL
function bodyHtml() {
  return `${heroHtml()}
    <div id="drv-job-check"></div>
    <div id="drv-results"></div>
    <div id="drv-job-update"></div>
    <section class="drv-clean card" id="drv-clean"></section>
    <div id="drv-job-store"></div>
    <div id="drv-job-cleanup"></div>
    <div class="drv-inv-head">
      <span class="drv-inv-kicker">${icon('layers', 13)} Inventário do sistema</span>
      <p>Leitura rápida do Gerenciador de Dispositivos e dos pacotes oem*.inf instalados neste PC.</p>
    </div>
    <div id="drv-inventory"></div>`;
}

function renderHeadButtons() {
  const refresh = $('#drv-refresh');
  if (refresh) {
    refresh.disabled = drv.loading;
    refresh.innerHTML = drv.loading
      ? `${spinner()} Verificando…`
      : `${icon('refresh', 15)} Atualizar`;
  }
  const exp = $('#drv-export');
  if (exp) {
    exp.disabled = drv.exporting || !drv.data;
    exp.innerHTML = drv.exporting
      ? `${spinner()} Salvando…`
      : `${icon('save', 15)} Exportar relatório`;
  }
  const rep = $('#drv-report');
  if (rep) {
    rep.hidden = drvTab !== 'drivers' || !drv.report;
    if (drv.report) rep.title = `Abrir ${drv.report.name || 'relatório'}`;
  }
  ['drv-export', 'drv-refresh'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.hidden = drvTab !== 'drivers';
  });
  const gpuBtn = document.getElementById('gpu-refresh');
  if (gpuBtn) gpuBtn.hidden = drvTab !== 'gpu';
}

function renderAll() {
  if (!rootEl) return;
  const body = $('#drv-body');
  if (body) body.innerHTML = bodyHtml();
  renderHero();
  renderResults();
  renderClean();
  renderInventory();
  JOB_KINDS.forEach((k) => { drv.jobs[k].sig = ''; syncJobPanel(k, true); });
  renderHeadButtons();
}

function renderHero() {
  updateHero();
}

// =============================================================== JOBS / AÇÕES
function applyJob(kind, job) {
  const st = drv.jobs[kind];
  if (!st) return;
  st.job = job || null;
  if (!job) return;
  if (job.state === 'done' || job.state === 'error') handleIfFinished(kind, job);
  syncJobPanel(kind);
  updateHero();
}

function handleIfFinished(kind, job) {
  if (!job || (job.state !== 'done' && job.state !== 'error')) return;
  const st = drv.jobs[kind];
  const sig = `${job.state}:${job.finished_at || job.started_at || ''}`;
  if (st.handled === sig) return;
  st.handled = sig;
  if (job.state === 'error') {
    sfx.error();
    toast(job.error || job.message || 'Não foi possível concluir a operação.', 'err', 'alert', 5200);
    if (kind === 'cleanup') { drv.confirmClean = false; }
    return;
  }
  const r = job.result || {};
  if (kind === 'check') {
    st.result = r;
    renderResults();
    renderHero();
    const att = Number((r.summary || {}).attention) || 0;
    const wu = Number(((r.wu || {}).items || []).length) || 0;
    if (att || wu) {
      toast(job.message || 'Verificação concluída.', 'warn', 'alert', 4600);
    } else {
      sfx.apply();
      toast(job.message || 'Verificação concluída: tudo em dia!', 'ok', 'checkCircle', 4200);
    }
    drv.autoUpdate = false;
    load(true);
  } else if (kind === 'update') {
    st.result = r;
    const upd = Number(r.updated) || 0;
    const fail = Number(r.failed) || 0;
    if (upd || !fail) sfx.apply(); else sfx.error();
    toast(job.message || 'Atualização concluída.', upd ? 'ok' : (fail ? 'warn' : 'info'), 'download', 5200);
    if (upd > 0 || fail > 0) {
      // re-verifica depois de instalar para atualizar a lista de pendências
      setTimeout(() => { if (drv.alive) startCheck(false, true); }, 900);
    } else {
      load(true);
    }
  } else if (kind === 'store') {
    st.result = r;
    sfx.apply();
    renderClean();
    toast(job.message || 'Análise concluída.', 'ok', 'broom', 4200);
  } else if (kind === 'cleanup') {
    st.result = r;
    drv.confirmClean = false;
    const removed = Array.isArray(r.removed) ? r.removed : [];
    applyCleanupToStore();
    renderClean();
    if (removed.length) {
      sfx.apply();
      toast(job.message || 'Limpeza concluída.', 'ok', 'trash', 5000);
      load(true);
    } else {
      toast(job.message || 'Nada foi removido agora.', 'warn', 'alert', 4600);
    }
  }
}

async function pollTick() {
  if (!drv.alive) { drv.polling = false; return; }
  const running = JOB_KINDS.filter((k) => drv.jobs[k].job && drv.jobs[k].job.state === 'running');
  if (!running.length) { drv.polling = false; return; }
  drv.polling = true;
  for (const kind of running) {
    try {
      const res = await call('drivers.job_status', { kind });
      if (!drv.alive) { drv.polling = false; return; }
      if (res && res.ok && res.job) applyJob(kind, res.job);
    } catch (err) {
      // rede/ponte oscilou: tenta de novo no próximo ciclo
    }
  }
  if (!drv.alive) { drv.polling = false; return; }
  const still = JOB_KINDS.some((k) => drv.jobs[k].job && drv.jobs[k].job.state === 'running');
  if (still) {
    drv.pollTimer = setTimeout(pollTick, 650);
  } else {
    drv.polling = false;
  }
}

function ensurePolling() {
  if (drv.polling) return;
  clearTimeout(drv.pollTimer);
  pollTick();
}

async function resumeJobs() {
  for (const kind of JOB_KINDS) {
    try {
      const res = await call('drivers.job_status', { kind });
      if (!drv.alive) return;
      if (res && res.ok && res.job) {
        drv.jobs[kind].job = res.job;
        if (res.job.state === 'done' || res.job.state === 'error') handleIfFinished(kind, res.job);
        syncJobPanel(kind, true);
      }
    } catch (err) { /* sem job salvo */ }
  }
  if (!drv.alive) return;
  updateHero();
  if (JOB_KINDS.some((k) => drv.jobs[k].job && drv.jobs[k].job.state === 'running')) ensurePolling();
}

async function startCheck(autoUpdate = false, silent = false) {
  if (drv.jobs.check.job && drv.jobs.check.job.state === 'running') {
    if (autoUpdate) drv.autoUpdate = true;
    toast('A verificação já está em andamento. Assim que terminar você poderá atualizar.', 'info', 'search', 3000);
    return;
  }
  drv.autoUpdate = !!autoUpdate;
  if (!silent) sfx.click();
  try {
    const res = await call('drivers.check_start', {});
    if (!drv.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível iniciar a verificação.');
    applyJob('check', res.job);
    renderResults();
    renderHero();
    ensurePolling();
  } catch (err) {
    drv.autoUpdate = false;
    sfx.error();
    toast(err.message || 'Não foi possível iniciar a verificação.', 'err');
  }
}

async function startUpdate() {
  const st = drv.jobs.update;
  if (st.job && st.job.state === 'running') return;
  const check = drv.jobs.check;
  if (check.job && check.job.state === 'running') {
    drv.autoUpdate = true;
    updateHero();
    toast('Assim que a verificação terminar, os drivers pendentes serão baixados e instalados automaticamente.', 'info', 'download', 4200);
    return;
  }
  const r = check.result;
  if (!r) {
    startCheck(true);
    return;
  }
  const wu = r.wu || {};
  const items = Array.isArray(wu.items) ? wu.items : [];
  if (!wu.ok) {
    toast('O Windows Update não respondeu na verificação. Vou verificar de novo antes de baixar.', 'info', 'search', 3600);
    startCheck(true);
    return;
  }
  if (!items.length) {
    toast('Nenhum driver pendente no Windows Update — tudo já está atualizado.', 'ok', 'checkCircle', 3600);
    return;
  }
  sfx.click();
  const keys = items.map((it) => it.key).filter(Boolean);
  try {
    const res = await call('drivers.update_start', { keys });
    if (!drv.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível iniciar a atualização.');
    applyJob('update', res.job);
    ensurePolling();
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível iniciar a atualização.', 'err');
  }
}

async function onUpdateAllClick() {
  const check = drv.jobs.check;
  if (check.job && check.job.state === 'running') {
    drv.autoUpdate = true;
    updateHero();
    toast('Assim que a verificação terminar, os drivers pendentes serão baixados e instalados automaticamente.', 'info', 'download', 4200);
    return;
  }
  if (!check.result) {
    startCheck(true);
    return;
  }
  startUpdate();
}

async function startStore() {
  const st = drv.jobs.store;
  if (st.job && st.job.state === 'running') return;
  if (drv.jobs.cleanup.job && drv.jobs.cleanup.job.state === 'running') {
    toast('Aguarde a limpeza terminar para analisar de novo.', 'info');
    return;
  }
  drv.confirmClean = false;
  sfx.click();
  try {
    const res = await call('drivers.store_start', {});
    if (!drv.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível iniciar a análise.');
    applyJob('store', res.job);
    renderClean();
    ensurePolling();
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível iniciar a análise do Driver Store.', 'err');
  }
}

async function onCleanRunClick() {
  if (drv.jobs.cleanup.job && drv.jobs.cleanup.job.state === 'running') return;
  const sel = selectionStats();
  if (!sel.count) {
    toast('Selecione ao menos um item para remover.', 'warn', 'alert', 3000);
    return;
  }
  if (!drv.confirmClean) {
    drv.confirmClean = true;
    sfx.tick();
    renderClean();
    clearTimeout(drv.confirmTimer);
    drv.confirmTimer = setTimeout(() => {
      drv.confirmClean = false;
      if (drv.alive) renderClean();
    }, 4200);
    return;
  }
  clearTimeout(drv.confirmTimer);
  drv.confirmTimer = 0;
  drv.confirmClean = false;
  sfx.click();
  const infs = [...drv.sel.pkgs];
  const caches = [...drv.sel.caches];
  try {
    const res = await call('drivers.cleanup_start', { infs, caches });
    if (!drv.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível iniciar a limpeza.');
    drv.jobs.cleanup.result = null;
    applyJob('cleanup', res.job);
    renderClean();
    ensurePolling();
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível iniciar a limpeza.', 'err');
  }
}

function toggleAllSelection(selectAll) {
  const res = drv.jobs.store.result;
  if (!res) return;
  if (selectAll) {
    drv.sel.pkgs = new Set((res.removable || []).map((p) => String(p.driver || '').toLowerCase()).filter(Boolean));
    drv.sel.caches = new Set((res.caches || []).map((c) => String(c.id || '')).filter(Boolean));
  } else {
    drv.sel.pkgs.clear();
    drv.sel.caches.clear();
  }
  sfx.tick();
  updateCleanTotals();
}

async function load(force = false) {
  if (drv.loading) return;
  drv.loading = true;
  if (force) drv.error = '';
  if (force) drv.data = null;
  if (!drv.data) renderInventory();
  renderHeadButtons();
  try {
    const res = await call('drivers.info', force ? { refresh: true } : {});
    if (!drv.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível verificar os drivers.');
    drv.data = res;
    drv.error = '';
    if (drv.cls !== 'all' && !(res.drivers || []).some((it) => it.class === drv.cls)) drv.cls = 'all';
  } catch (err) {
    if (!drv.alive) return;
    drv.error = err.message || 'Não foi possível verificar os drivers.';
    if (drv.data) toast(drv.error, 'err');
  } finally {
    drv.loading = false;
    if (drv.alive) {
      renderInventory();
      renderHeadButtons();
    }
  }
}

async function exportReport() {
  if (drv.exporting || !drv.data) return;
  drv.exporting = true;
  renderHeadButtons();
  try {
    sfx.click();
    const res = await call('drivers.export');
    if (!drv.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível salvar o relatório.');
    drv.report = { path: res.path, name: res.name };
    sfx.apply();
    toast(res.message || 'Relatório salvo.', 'ok', 'save', 3600);
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível salvar o relatório.', 'err');
  } finally {
    drv.exporting = false;
    if (drv.alive) renderHeadButtons();
  }
}

async function openReport() {
  if (!drv.report) return;
  try {
    sfx.click();
    const res = await call('drivers.open_report', { path: drv.report.path });
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível abrir o relatório.');
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível abrir o relatório.', 'err');
  }
}

async function openTarget(target) {
  try {
    sfx.click();
    const res = await call('drivers.open', { target });
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível abrir esta ferramenta do Windows.');
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível abrir esta ferramenta do Windows.', 'err');
  }
}

function switchTab(tab) {
  const next = tab === 'gpu' ? 'gpu' : 'drivers';
  if (next === drvTab) return;
  drvTab = next;
  sfx.tab();
  rootEl.querySelectorAll('[data-drv-tab]').forEach((b) => {
    const on = b.dataset.drvTab === drvTab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  const drvHost = $('#drv-body');
  const gpuHost = $('#gpu-section');
  if (drvHost) drvHost.hidden = drvTab !== 'drivers';
  if (gpuHost) gpuHost.hidden = drvTab !== 'gpu';
  if (drvTab === 'gpu') {
    if (!gpuMounted && gpuHost) {
      gpuMounted = true;
      renderGpuSection(gpuHost);
    }
  } else if (gpuMounted) {
    // ao sair da aba, para a leitura ao vivo e libera o temporizador
    destroyGpu();
    gpuMounted = false;
    if (gpuHost) gpuHost.innerHTML = '';
  }
  renderHeadButtons();
}

export function renderDrivers(root) {
  rootEl = root;
  reset();
  drv.alive = true;
  drvTab = 'drivers';
  gpuMounted = false;
  root.innerHTML = `
    <div class="page drv-page">
      <div class="page-head">
        <div>
          <div class="page-eyebrow">Hardware e sistema</div>
          <h1 class="page-title">Baixar <span class="grad">Driver</span></h1>
          <p class="page-sub">Verifique todos os drivers que faltam depois da formatação, baixe e atualize tudo com 1 clique e limpe drivers antigos ou pesados. A placa de vídeo certa e o painel do fabricante ficam na aba ao lado.</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-soft" type="button" id="drv-report" hidden>${icon('file', 15)} Abrir relatório</button>
          <button class="btn btn-soft" type="button" id="drv-export">${icon('save', 15)} Exportar relatório</button>
          <button class="btn btn-soft" type="button" id="drv-refresh">${icon('refresh', 15)} Atualizar</button>
          <button class="btn btn-primary" type="button" id="gpu-refresh" hidden>${icon('refresh', 15)} Atualizar GPU</button>
        </div>
      </div>
      <div class="subtabs drv-tabs" role="tablist" aria-label="Seções de Drivers">
        <button class="subtab active" type="button" role="tab" data-drv-tab="drivers" aria-selected="true">${icon('chip', 14)}<span>Drivers e limpeza</span></button>
        <button class="subtab" type="button" role="tab" data-drv-tab="gpu" aria-selected="false">${icon('gpu', 14)}<span>Placa de vídeo</span></button>
      </div>
      <div id="drv-body"></div>
      <div id="gpu-section" hidden></div>
    </div>`;

  const refresh = $('#drv-refresh');
  if (refresh) refresh.addEventListener('click', () => { sfx.click(); load(true); });
  const exp = $('#drv-export');
  if (exp) exp.addEventListener('click', exportReport);
  const rep = $('#drv-report');
  if (rep) rep.addEventListener('click', openReport);
  const gpuRefresh = $('#gpu-refresh');
  if (gpuRefresh) gpuRefresh.addEventListener('click', () => { sfx.click(); refreshGpu(); });
  root.querySelectorAll('[data-drv-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.drvTab));
  });
  const body = $('#drv-body');
  if (body) {
    body.addEventListener('click', (ev) => {
      const t = ev.target.closest('button');
      if (!t || !body.contains(t) || t.disabled) return;
      if (t.hasAttribute('data-drv-open')) { openTarget(t.getAttribute('data-drv-open')); return; }
      if (t.hasAttribute('data-drv-retry')) { sfx.click(); load(true); return; }
      if (t.id === 'drv-check-all') { startCheck(false); return; }
      if (t.id === 'drv-update-all') { onUpdateAllClick(); return; }
      if (t.id === 'drv-wu-all') { startUpdate(); return; }
      if (t.id === 'drv-store-scan') { startStore(); return; }
      if (t.id === 'drv-clean-run') { onCleanRunClick(); return; }
      if (t.hasAttribute('data-drv-log')) {
        const kind = t.getAttribute('data-drv-log');
        if (drv.jobs[kind]) {
          drv.jobs[kind].openLog = !drv.jobs[kind].openLog;
          sfx.tick();
          syncJobPanel(kind, true);
        }
        return;
      }
      if (t.hasAttribute('data-drv-sel')) {
        toggleAllSelection(t.getAttribute('data-drv-sel') === 'all');
      }
    });
    body.addEventListener('input', (ev) => {
      if (ev.target && ev.target.id === 'drv-search') {
        drv.query = ev.target.value || '';
        renderListOnly();
      }
    });
    body.addEventListener('change', (ev) => {
      const el = ev.target;
      if (!el) return;
      if (el.id === 'drv-class') {
        drv.cls = el.value || 'all';
        sfx.tick();
        renderListOnly();
        return;
      }
      if (el.dataset && el.dataset.drvPkg != null) {
        const key = String(el.dataset.drvPkg || '').toLowerCase();
        if (el.checked) drv.sel.pkgs.add(key); else drv.sel.pkgs.delete(key);
        sfx.tick();
        drv.confirmClean = false;
        updateCleanTotals();
        return;
      }
      if (el.dataset && el.dataset.drvCache != null) {
        const key = String(el.dataset.drvCache || '');
        if (el.checked) drv.sel.caches.add(key); else drv.sel.caches.delete(key);
        sfx.tick();
        drv.confirmClean = false;
        updateCleanTotals();
      }
    });
  }
  renderAll();
  boot();
}

async function boot() {
  await resumeJobs();
  if (!drv.alive) return;
  // primeiro carrega o inventário; só depois dispara a verificação completa, para
  // os dois scans do Windows não disputarem o mesmo PowerShell e demorarem o dobro
  await load(false);
  if (!drv.alive) return;
  // primeira visita: a leitura da placa (aba "Placa de vídeo") roda antes da
  // verificação completa para os dois scans do Windows não competirem pelo
  // mesmo PowerShell; a consulta do driver certo segue em paralelo (rede).
  const startCheckOnce = () => {
    if (drv.alive && !drv.jobs.check.job) startCheck(false, true);
  };
  try {
    Promise.resolve(prefetchGpu()).then(startCheckOnce, startCheckOnce);
  } catch (err) {
    startCheckOnce();
  }
}

export function destroyDrivers() {
  drv.alive = false;
  clearTimers();
  if (gpuMounted) {
    destroyGpu();
    gpuMounted = false;
  }
  rootEl = null;
}
