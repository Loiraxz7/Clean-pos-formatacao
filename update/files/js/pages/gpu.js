// Página Placa de Vídeo: modelo, driver certo por fabricante (NVIDIA/AMD/Intel),
// painel oficial da placa, download/instalação com progresso + leitura ao vivo.
import { escapeHtml, clamp } from '../store.js';
import { icon } from '../icons.js';
import { sfx } from '../sfx.js';
import { call } from '../api.js';
import { toast } from '../ui.js';

const LIVE_INTERVAL = 3000;

const PANEL_ACTIONS = {
  nvidia_app: 'nvidia_app_exe',
  intel_dsa_panel: 'intel_dsa_exe',
  amd_adrenalin: 'amd_adrenalin',
};

const VENDOR_LABEL = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel', basic: 'Driver básico', other: 'Outro fabricante', unknown: 'Não identificado' };

let jobHandled = '';
let downloads = {};

const gpu = {
  data: null,
  loading: false,
  error: '',
  alive: false,
  timer: 0,
  liveBusy: false,
  liveFails: 0,
  lastLive: 0,
  opt: null,
  optLoading: false,
  optError: '',
  optKey: '',
  optOs: 'auto',
  selVer: 0,
  job: null,
  jobSig: '',
  jobPolling: false,
  jobTimer: 0,
  confirmInstall: '',
  installTimer: 0,
};

let rootEl = null;

// Pré-carregamento em segundo plano (disparado ao abrir a página Drivers):
// adianta a leitura da placa (PowerShell, ~3 s) e a consulta do driver certo,
// para a aba "Placa de vídeo" abrir quase na hora em vez de esperar o scan.
// A mesma leitura em andamento é compartilhada com a aba (nada de rodar o
// PowerShell duas vezes) e as opções (rede) rodam em paralelo ao scan.
let prefetch = null;
let infoInflight = null;
const PREFETCH_TTL = 30000;

function ensurePrefetch() {
  if (!prefetch) prefetch = { at: 0, optAt: 0, info: null, options: null, key: '', optPromise: null };
  return prefetch;
}

function warmGpuOptions(info) {
  const state = ensurePrefetch();
  const g = primaryGpu(info);
  if (!g) return;
  const key = `${g.pnp_id || g.name || 'gpu'}|auto`;
  if (state.options && state.key === key && Date.now() - state.optAt < PREFETCH_TTL) return;
  if (state.optPromise) return;
  state.optPromise = (async () => {
    try {
      const res = await call('gpu.options', {
        name: g.name,
        vendor: g.vendor,
        pnp_id: g.pnp_id,
        is_laptop: !!(info.system && info.system.is_laptop),
        current_version: g.driver_version,
        os: 'auto',
      });
      if (res && res.ok) {
        state.options = res;
        state.key = key;
        state.optAt = Date.now();
      }
    } catch (err) { /* silencioso: a aba tenta de novo */ }
    finally { state.optPromise = null; }
  })();
}

function fetchGpuInfo(force) {
  if (!force) {
    if (prefetch && prefetch.info && Date.now() - prefetch.at < PREFETCH_TTL) return Promise.resolve(prefetch.info);
    if (infoInflight) return infoInflight;
  }
  const p = call('gpu.info', force ? { refresh: true } : {});
  if (!force) {
    infoInflight = p;
    p.then((info) => {
      if (info && info.ok) {
        const state = ensurePrefetch();
        state.info = info;
        state.at = Date.now();
        warmGpuOptions(info);
      }
    }, () => {}).finally(() => { if (infoInflight === p) infoInflight = null; });
  }
  return p;
}

export function prefetchGpu() {
  return fetchGpuInfo(false).then((info) => info, () => null);
}

const $ = (sel) => (rootEl ? rootEl.querySelector(sel) : null);

function reset() {
  gpu.alive = false;
  clearTimeout(gpu.timer);
  clearTimeout(gpu.jobTimer);
  clearTimeout(gpu.installTimer);
  Object.assign(gpu, {
    data: null, loading: false, error: '', timer: 0, liveBusy: false, liveFails: 0, lastLive: 0,
    opt: null, optLoading: false, optError: '', optKey: '', optOs: 'auto', selVer: 0,
    job: null, jobSig: '', jobPolling: false, jobTimer: 0, confirmInstall: '', installTimer: 0,
  });
  downloads = {};
}

function num(v, digits = 0) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function spinner(w = 13) {
  return `<span class="spinner" style="width:${w}px;height:${w}px;border-width:2px"></span>`;
}

function mbText(mb) {
  const n = Number(mb);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n >= 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} GB`;
  return `${Math.round(n)} MB`;
}

function vendorClass(v) {
  const key = String(v || '').toLowerCase();
  if (key === 'nvidia' || key === 'amd' || key === 'intel') return `v-${key}`;
  return 'v-other';
}

function vendorLabel(v) {
  return VENDOR_LABEL[String(v || '').toLowerCase()] || VENDOR_LABEL.other;
}

function primaryIndex(d = gpu.data) {
  const list = d && Array.isArray(d.gpus) ? d.gpus : [];
  const idx = d && Number.isInteger(d.primary_index) ? d.primary_index : 0;
  return idx >= 0 && idx < list.length ? idx : 0;
}

function primaryGpu(d = gpu.data) {
  const list = d && Array.isArray(d.gpus) ? d.gpus : [];
  return list[primaryIndex(d)] || null;
}

// =============================================================== HERO / LIVE
function metricHtml(id, label, valueHtml, barPct, extraClass = '') {
  return `<div class="metric${extraClass}" id="gpu-m-${id}">
    <div class="m-lab">${label}</div>
    <div class="m-val" id="gpu-${id}-val">${valueHtml}</div>
    <div class="m-bar"><div class="m-fill" id="gpu-${id}-fill" style="width:${clamp(Number(barPct) || 0, 0, 100)}%"></div></div>
  </div>`;
}

function heroChips(g, nv) {
  const chips = [];
  if (g.driver_version) chips.push({ icon: 'save', text: `Driver ${g.driver_version}` });
  if (g.driver_date) chips.push({ icon: 'calendar', text: g.driver_date });
  if (nv && nv.driver) chips.push({ icon: 'gpu', text: `Pacote NVIDIA ${nv.driver}` });
  if (g.resolution) chips.push({ icon: 'monitor', text: g.resolution + (g.refresh ? ` · ${g.refresh} Hz` : '') });
  if (g.vram_text && g.vram_text !== '—') chips.push({ icon: 'ram', text: `${g.vram_text} de VRAM` });
  const ok = String(g.status || '').toLowerCase() === 'ok';
  if (g.status) chips.push({ icon: ok ? 'checkCircle' : 'alert', text: ok ? 'Funcionando normalmente' : g.status, cls: ok ? 'ok' : 'warn' });
  return chips.map((c) => `<span class="chip${c.cls ? ' ' + c.cls : ''}">${icon(c.icon, 12)} ${escapeHtml(c.text)}</span>`).join('');
}

function liveCardHtml(nv, available) {
  if (!available) {
    return `<div class="card tab-card">
      <span class="card-title">${icon('activity', 16)} Monitoramento ao vivo</span>
      <p class="pers-note" style="margin-top:9px">${icon('info', 12)}<span>Uso, temperatura e memória em tempo real ficam disponíveis em placas NVIDIA com o driver instalado. As informações estáticas ao lado continuam valendo para esta placa.</span></p>
    </div>`;
  }
  const has = !!nv;
  const util = has && nv.util != null ? nv.util : null;
  const memUsed = has ? nv.mem_used : null;
  const memTotal = has ? nv.mem_total : null;
  const temp = has && nv.temp != null ? nv.temp : null;
  const power = has && nv.power != null ? nv.power : null;
  const plimit = has && nv.power_limit != null ? nv.power_limit : null;
  const fan = has && nv.fan != null ? nv.fan : null;
  const memPct = memUsed != null && memTotal ? (memUsed / memTotal) * 100 : 0;
  const powerPct = power != null && plimit ? (power / plimit) * 100 : 0;
  const tempPct = temp != null ? ((temp - 30) / (95 - 30)) * 100 : 0;
  return `<div class="card tab-card" id="gpu-live-card">
    <div style="display:flex;align-items:center;gap:9px;flex-wrap:wrap">
      <span class="card-title">${icon('activity', 16)} Monitoramento ao vivo</span>
      <span class="chip ok" style="margin-left:auto"><i class="live-dot"></i> Ao vivo</span>
    </div>
    <div class="gpu-metrics" style="margin-top:12px">
      ${metricHtml('util', 'Uso da GPU', util != null ? `${num(util)}<small>%</small>` : '—', util)}
      ${metricHtml('temp', 'Temperatura', temp != null ? `${num(temp)}<small>°C</small>` : '—', tempPct, temp != null && temp >= 83 ? ' hot' : '')}
      ${metricHtml('mem', 'Memória usada', memUsed != null ? `${escapeHtml(mbText(memUsed))}<small>/ ${escapeHtml(mbText(memTotal))}</small>` : '—', memPct)}
      ${metricHtml('power', 'Potência', power != null ? `${num(power)}<small>W${plimit ? ` / ${num(plimit)} W` : ''}</small>` : '—', powerPct)}
      ${metricHtml('fan', 'Ventoinha', fan != null ? `${num(fan)}<small>%</small>` : '—', fan)}
    </div>
    <p class="pers-note" id="gpu-live-note" style="margin-top:10px">${icon('info', 12)}<span>Atualiza a cada 3 segundos só enquanto esta página está aberta e visível. Pausa quando o painel fica escondido.</span></p>
  </div>`;
}

function specsCardHtml(g) {
  const items = [
    { lab: 'Memória de vídeo', val: g.vram_text || '—' },
    { lab: 'Resolução atual', val: g.resolution || '—' },
    { lab: 'Taxa de atualização', val: g.refresh ? `${g.refresh} Hz` : '—' },
    { lab: 'Versão do driver', val: g.driver_version || '—' },
    { lab: 'Data do driver', val: g.driver_date || '—' },
    { lab: 'Processador gráfico', val: g.processor || '—' },
    { lab: 'Status', val: g.status || '—' },
  ];
  return `<div class="card tab-card">
    <span class="card-title">${icon('gpu', 16)} Especificações desta placa</span>
    <div class="gpu-metrics" style="margin-top:12px">
      ${items.map((it) => `<div class="metric">
        <div class="m-lab">${escapeHtml(it.lab)}</div>
        <div class="m-val" style="font-size:14.5px;letter-spacing:-0.01em;word-break:break-word">${escapeHtml(it.val)}</div>
      </div>`).join('')}
    </div>
  </div>`;
}

function actionsHtml(pg) {
  const vkey = String((pg && pg.vendor_key) || 'other').toLowerCase();
  const vendorBtn = vkey === 'nvidia'
    ? `<button class="btn btn-soft btn-sm" type="button" data-gpu-open="nvidia">${icon('sliders', 14)} Painel NVIDIA</button>`
    : '';
  return `<div class="card tab-card">
    <span class="card-title">${icon('sliders', 16)} Ferramentas do Windows</span>
    <p class="card-sub">Abre as telas do próprio Windows. Nada é alterado por aqui.</p>
    <div class="toolbar-row" style="margin:12px 0 0">
      <button class="btn btn-soft btn-sm" type="button" data-gpu-open="display">${icon('monitor', 14)} Configurações de exibição</button>
      <button class="btn btn-soft btn-sm" type="button" data-gpu-open="advanced_display">${icon('sliders', 14)} Exibição avançada</button>
      ${vendorBtn}
      <button class="btn btn-soft btn-sm" type="button" data-gpu-open="dxdiag">${icon('activity', 14)} Diagnóstico DirectX</button>
    </div>
  </div>`;
}

// ====================================================== DRIVER CERTO + PAINEL
function osSelectHtml(opt) {
  const opts = Array.isArray(opt.os_options) && opt.os_options.length
    ? opt.os_options
    : [{ id: 'auto', label: 'Detectado' }, { id: 'win11', label: 'Windows 11' }, { id: 'win10', label: 'Windows 10 64-bit' }];
  const current = ['auto', 'win11', 'win10'].includes(gpu.optOs) ? gpu.optOs : 'auto';
  return `<select class="select-field gpu-os-select" id="gpu-os-select" aria-label="Sistema operacional para o driver">
    ${opts.map((o) => `<option value="${escapeHtml(o.id)}"${o.id === current ? ' selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}
  </select>`;
}

function dlState(url) {
  const rec = url ? downloads[url] : null;
  const job = gpu.job;
  const downloading = !!(job && job.state === 'running' && job.op === 'download' && job.url === url);
  return { rec, downloading, job };
}

function installState(action, key) {
  const job = gpu.job;
  const installing = !!(job && job.state === 'running' && job.op === 'install' && (job.action === action));
  return { installing, confirm: gpu.confirmInstall === key, key };
}

function btnDownloadHtml(url, filename, label, text, disabled = false) {
  const st = dlState(url);
  const pct = st.job ? clamp(st.job.progress, 0, 100) : 0;
  if (st.downloading) {
    return `<button class="btn btn-primary" type="button" disabled>${spinner()} Baixando… ${pct}%</button>`;
  }
  return `<button class="btn btn-primary" type="button" data-gpu-dl="1" data-url="${escapeHtml(url)}" data-filename="${escapeHtml(filename || '')}" data-label="${escapeHtml(label || text)}"${disabled ? ' disabled' : ''}>${icon('download', 15)} ${escapeHtml(text)}</button>`;
}

function btnInstallHtml(action, payload, key, text, confirmText, disabled = false) {
  const st = installState(action, key);
  const attrs = [
    `data-gpu-install="${escapeHtml(action)}"`,
    `data-label="${escapeHtml(payload.label || '')}"`,
    `data-confirm-key="${escapeHtml(key)}"`,
  ];
  if (payload.path) attrs.push(`data-path="${escapeHtml(payload.path)}"`);
  if (payload.winget_id) attrs.push(`data-winget-id="${escapeHtml(payload.winget_id)}"`);
  if (payload.source) attrs.push(`data-source="${escapeHtml(payload.source)}"`);
  if (st.installing) {
    return `<button class="btn btn-primary" type="button" disabled>${spinner()} Instalando…</button>`;
  }
  return `<button class="btn btn-primary${st.confirm ? ' is-confirm' : ''}" type="button" ${attrs.join(' ')}${disabled ? ' disabled' : ''}>${icon(st.confirm ? 'check' : 'play', 14)} ${escapeHtml(st.confirm ? confirmText : text)}</button>`;
}

function openUrlBtn(url, text, cls = 'btn btn-soft btn-sm') {
  if (!url) return '';
  return `<button class="${cls}" type="button" data-gpu-openurl="${escapeHtml(url)}">${icon('external', 13)} ${escapeHtml(text)}</button>`;
}

function openTargetBtn(target, text, cls = 'btn btn-soft btn-sm') {
  return `<button class="${cls}" type="button" data-gpu-target="${escapeHtml(target)}">${icon('external', 13)} ${escapeHtml(text)}</button>`;
}

function driverCardHead(opt, extra) {
  const v = opt.vendor;
  const g = (opt.gpu || {});
  const cur = g.current_version ? ` · driver atual ${escapeHtml(g.current_version)}` : '';
  return `<div class="gpu-card-head">
    <span class="gpu-vendor-chip ${vendorClass(v)}">${icon('gpu', 13)} ${escapeHtml(vendorLabel(v))}</span>
    <div class="gpu-card-titles">
      <span class="card-title">${icon('download', 16)} Driver certo para a sua placa</span>
      <p class="card-sub">${escapeHtml(g.name || 'Placa de vídeo')}${cur}${g.is_laptop ? ' · notebook' : ''}</p>
    </div>
    ${extra || ''}
  </div>`;
}

function nvidiaCardHtml(opt) {
  const d = opt.driver || {};
  const drivers = Array.isArray(d.drivers) ? d.drivers : [];
  const sel = clamp(gpu.selVer, 0, Math.max(0, drivers.length - 1));
  const drv = drivers[sel] || null;
  const head = driverCardHead(opt, osSelectHtml(opt));

  const match = d.matched;
  const matchHtml = match
    ? `<div class="gpu-match ${match.exact === false ? 'is-approx' : ''}">${icon(match.exact === false ? 'info' : 'checkCircle', 13)}<span>Placa reconhecida: <b>${escapeHtml(match.product_name || opt.gpu.name)}</b>${match.series_name ? ` · ${escapeHtml(match.series_name)}` : ''}${d.os_name ? ` · ${escapeHtml(d.os_name)}` : ''}${d.dch ? ' · driver DCH (limpo)' : ' · driver padrão'}</span></div>`
    : '';
  const notesHtml = (Array.isArray(d.notes) && d.notes.length)
    ? `<div class="gpu-notes">${d.notes.map((n) => `<p class="pers-note">${icon('info', 12)}<span>${escapeHtml(n)}</span></p>`).join('')}</div>`
    : '';

  if (!drivers.length) {
    return `<section class="card gpu-driver-card ${vendorClass(opt.vendor)}" id="gpu-driver-card">
      ${head}
      ${matchHtml}
      <div class="drv-good drv-warn-box">${icon('alert', 17)}<span>${escapeHtml(d.error || 'Nenhum driver WHQL encontrado para esta placa neste Windows.')}</span></div>
      ${notesHtml}
      <div class="gpu-drv-actions">
        ${openTargetBtn('nvidia_driver_page', 'Abrir página oficial de drivers NVIDIA', 'btn btn-primary btn-sm')}
        <span class="gpu-action-note">${icon('info', 12)} Tente trocar o sistema acima (Windows 10 / Windows 11) ou use “Baixar e atualizar todos” na aba Drivers.</span>
      </div>
    </section>`;
  }

  const dl = dlState(drv.url);
  const downloaded = dl.rec;
  const key = `drv:${drv.url}`;
  const inst = installState('nvidia_driver', key);
  const dlBtn = downloaded
    ? ''
    : `<button class="btn btn-primary" type="button" data-gpu-dl="1" data-url="${escapeHtml(drv.url)}" data-filename="${escapeHtml(drv.filename || '')}" data-label="${escapeHtml(`Driver NVIDIA ${drv.version}`)}"${dl.downloading ? ' disabled' : ''}>${dl.downloading ? `${spinner()} Baixando… ${clamp(dl.job.progress, 0, 100)}%` : `${icon('download', 15)} Baixar driver ${escapeHtml(drv.version)}${drv.size ? ` (${escapeHtml(drv.size)})` : ''}`}</button>`;
  const instBtn = downloaded
    ? btnInstallHtml(
      'nvidia_driver',
      { path: downloaded.path, label: `Driver NVIDIA ${drv.version}` },
      key,
      `Instalar driver ${drv.version}`,
      'Confirmar instalação silenciosa?',
      dl.job && dl.job.state === 'running',
    )
    : '';
  const downloadedChip = downloaded
    ? `<span class="chip ok">${icon('checkCircle', 12)} Baixado: ${escapeHtml(downloaded.filename || 'instalador')}${downloaded.size_text ? ` (${escapeHtml(downloaded.size_text)})` : ''}</span>`
    : '';

  return `<section class="card gpu-driver-card ${vendorClass(opt.vendor)}" id="gpu-driver-card">
    ${head}
    ${matchHtml}
    <div class="gpu-pick-row">
      <label class="gpu-pick">
        <span>Versão do driver</span>
        <select class="select-field" id="gpu-ver-select" aria-label="Escolher versão do driver">
          ${drivers.map((x, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${escapeHtml(x.version)}${i === 0 ? ' (mais recente)' : ''} · ${escapeHtml(x.date || '—')}${x.size ? ` · ${escapeHtml(x.size)}` : ''}</option>`).join('')}
        </select>
      </label>
      <label class="gpu-pick">
        <span>Windows</span>
        ${osSelectHtml(opt)}
      </label>
    </div>
    <div class="gpu-drv-info">
      <div class="gpu-drv-ver">
        <span class="gpu-ver-num">${escapeHtml(drv.version || '—')}</span>
        <span class="chip accent">${escapeHtml(drv.type || 'Driver')}</span>
        ${drv.whql ? `<span class="chip ok">${icon('shieldCheck', 11)} WHQL</span>` : ''}
        ${drv.dch ? '<span class="chip">DCH</span>' : ''}
      </div>
      <div class="gpu-drv-meta">
        <div><span>Lançamento</span><strong>${escapeHtml(drv.date || '—')}</strong></div>
        <div><span>Download</span><strong>${escapeHtml(drv.size || '—')}</strong></div>
        <div><span>Arquivo</span><strong title="${escapeHtml(drv.filename || '')}">${escapeHtml(drv.filename || '—')}</strong></div>
        <div><span>Fabricante</span><strong>NVIDIA</strong></div>
      </div>
      ${drv.notes ? `<p class="gpu-drv-notes" title="${escapeHtml(drv.notes)}">${icon('note', 12)} <span>${escapeHtml(drv.notes)}</span></p>` : ''}
    </div>
    ${notesHtml}
    <div class="gpu-drv-actions">
      ${dlBtn}${instBtn}
      ${downloadedChip}
      ${openTargetBtn('nvidia_driver_page', 'Página oficial de drivers')}
    </div>
    <p class="pers-note gpu-drv-tip">${icon('shieldCheck', 12)}<span>Driver limpo: o instalador oficial da NVIDIA instala só o driver (sem NVIDIA App nem GeForce Experience). A instalação é silenciosa (<b>-s -noreboot</b>) e pode levar alguns minutos; reinicie o PC ao final.${inst.confirm ? ' Clique de novo para confirmar.' : ''}</span></p>
  </section>`;
}

function genericInstallerCardHtml(opt, kind) {
  const d = opt.driver || {};
  const installers = Array.isArray(d.installers) ? d.installers : [];
  const head = driverCardHead(opt, '');
  const notes = (Array.isArray(d.notes) ? d.notes : []).map((n) => `<p class="pers-note">${icon('info', 12)}<span>${escapeHtml(n)}</span></p>`).join('');
  if (!installers.length) {
    return `<section class="card gpu-driver-card ${vendorClass(opt.vendor)}" id="gpu-driver-card">
      ${head}${notes}
      <div class="drv-good drv-warn-box">${icon('alert', 17)}<span>${escapeHtml(d.error || 'Instalador oficial indisponível agora.')}</span></div>
      <div class="gpu-drv-actions">${openTargetBtn(kind === 'amd' ? 'amd_page' : 'intel_page', kind === 'amd' ? 'Abrir página oficial da AMD' : 'Abrir página oficial da Intel', 'btn btn-primary btn-sm')}</div>
    </section>`;
  }
  const rows = installers.map((ins) => {
    const action = kind === 'amd' ? 'amd_adrenalin' : 'intel_dsa_exe';
    const dl = dlState(ins.url);
    const rec = dl.rec;
    const key = `ins:${ins.id || ins.url}`;
    const label = ins.version ? `${ins.name} ${ins.version}` : ins.name;
    const dlBtn = rec
      ? ''
      : `<button class="btn btn-primary" type="button" data-gpu-dl="1" data-url="${escapeHtml(ins.url)}" data-filename="${escapeHtml(ins.filename || '')}" data-label="${escapeHtml(label)}"${dl.downloading ? ' disabled' : ''}>${dl.downloading ? `${spinner()} Baixando… ${clamp(dl.job.progress, 0, 100)}%` : `${icon('download', 15)} Baixar ${kind === 'amd' ? 'instalador AMD' : 'Intel DSA'}${ins.version ? ` ${escapeHtml(ins.version)}` : ''}`}</button>`;
    const instBtn = rec
      ? btnInstallHtml(action, { path: rec.path, label }, key, `Instalar ${kind === 'amd' ? 'AMD Software' : 'Intel DSA'}`, 'Confirmar e abrir instalador?', dl.job && dl.job.state === 'running')
      : '';
    const recChip = rec
      ? `<span class="chip ok">${icon('checkCircle', 12)} Baixado: ${escapeHtml(rec.filename || 'instalador')}${rec.size_text ? ` (${escapeHtml(rec.size_text)})` : ''}</span>`
      : '';
    return `<div class="gpu-ins-item">
      <div class="gpu-ins-head">
        <span class="gpu-ins-ico">${icon(kind === 'amd' ? 'gpu' : 'chip', 18)}</span>
        <div class="gpu-ins-text">
          <strong>${escapeHtml(ins.name)}${ins.version ? ` <span class="chip accent">${escapeHtml(ins.version)}</span>` : ''}</strong>
          <span>${escapeHtml(ins.note || '')}</span>
        </div>
      </div>
      ${ins.hint ? `<p class="pers-note">${icon('info', 12)}<span>${escapeHtml(ins.hint)}</span></p>` : ''}
      <div class="gpu-drv-actions">${dlBtn}${instBtn}${recChip}</div>
    </div>`;
  }).join('');
  return `<section class="card gpu-driver-card ${vendorClass(opt.vendor)}" id="gpu-driver-card">
    ${head}
    <div class="gpu-ins-list">${rows}</div>
    ${notes}
    <div class="gpu-drv-actions">
      ${openTargetBtn(kind === 'amd' ? 'amd_page' : 'intel_page', kind === 'amd' ? 'Página oficial de drivers AMD' : 'Página oficial de drivers Intel')}
    </div>
    ${d.error ? `<div class="drv-good drv-warn-box">${icon('alert', 17)}<span>${escapeHtml(d.error)}</span></div>` : ''}
  </section>`;
}

function basicCardHtml(opt) {
  const d = opt.driver || {};
  const head = driverCardHead(opt, '');
  const notes = (Array.isArray(d.notes) ? d.notes : []).map((n) => `<p class="pers-note">${icon('info', 12)}<span>${escapeHtml(n)}</span></p>`).join('');
  return `<section class="card gpu-driver-card v-other" id="gpu-driver-card">
    ${head}
    ${notes}
    <div class="gpu-drv-actions">
      <button class="btn btn-primary" type="button" data-gpu-open-drv="update">${icon('download', 15)} Abrir Windows Update</button>
      ${openTargetBtn('nvidia_driver_page', 'Site NVIDIA')}
      ${openTargetBtn('amd_page', 'Site AMD')}
      ${openTargetBtn('intel_page', 'Site Intel')}
    </div>
  </section>`;
}

function driverCardHtml(opt) {
  const v = opt.vendor;
  if (v === 'nvidia') return nvidiaCardHtml(opt);
  if (v === 'amd') return genericInstallerCardHtml(opt, 'amd');
  if (v === 'intel') return genericInstallerCardHtml(opt, 'intel');
  return basicCardHtml(opt);
}

function panelItemHtml(p, opt) {
  const pv = p.vendor || opt.vendor;
  const installed = !!p.installed;
  const parts = [];
  const dl = p.download;
  const rec = dl ? downloads[dl.url] : null;
  const dlStateNow = dl ? dlState(dl.url) : null;
  const downBusy = !!(dlStateNow && dlStateNow.downloading);

  if (p.action === 'winget') {
    const w = p.winget || {};
    if (installed) {
      parts.push(`<button class="btn btn-primary btn-sm" type="button" data-gpu-open="nvidia">${icon('sliders', 14)} Abrir painel</button>`);
    } else {
      parts.push(btnInstallHtml(
        'winget',
        { winget_id: w.id, source: w.source || 'msstore', label: p.name },
        `winget:${w.id}`,
        'Instalar painel',
        'Confirmar instalação?',
      ));
    }
    if (p.store_url) parts.push(openUrlBtn(p.store_url, 'Microsoft Store'));
  } else if (p.action === 'download_install' || p.action === 'amd_installer') {
    const action = p.action === 'amd_installer' ? 'amd_adrenalin' : (PANEL_ACTIONS[p.id] || 'exe');
    if (dl) {
      if (!rec) {
        parts.push(`<button class="btn btn-primary btn-sm" type="button" data-gpu-dl="1" data-url="${escapeHtml(dl.url)}" data-filename="${escapeHtml(dl.filename || '')}" data-label="${escapeHtml(dl.label || p.name)}"${downBusy ? ' disabled' : ''}>${downBusy ? `${spinner()} Baixando… ${clamp(dlStateNow.job.progress, 0, 100)}%` : `${icon('download', 14)} Baixar painel`}</button>`);
      } else {
        parts.push(btnInstallHtml(
          action,
          { path: rec.path, label: dl.label || p.name },
          `panel:${p.id}:${dl.url}`,
          'Instalar painel',
          'Confirmar e abrir instalador?',
        ));
        parts.push(`<span class="chip ok">${icon('checkCircle', 12)} Baixado${rec.size_text ? ` · ${escapeHtml(rec.size_text)}` : ''}</span>`);
      }
    }
    if (p.page_url || p.open_url) {
      const url = p.page_url || p.open_url;
      if (/^https?:/i.test(url)) parts.push(openUrlBtn(url, 'Página oficial'));
      else parts.push(openUrlBtn(url, 'Abrir na Store'));
    }
  } else if (p.action === 'open_url') {
    if (p.open_url) parts.push(openUrlBtn(p.open_url, installed ? 'Abrir na Microsoft Store' : 'Baixar na Microsoft Store', 'btn btn-primary btn-sm'));
  } else if (p.open_url) {
    parts.push(openUrlBtn(p.open_url, 'Abrir'));
  }

  return `<div class="gpu-panel-item ${vendorClass(pv)}${installed ? ' is-installed' : ''}">
    <span class="gpu-panel-ico">${icon('sliders', 20)}</span>
    <div class="gpu-panel-text">
      <div class="gpu-panel-name">
        <strong>${escapeHtml(p.name || 'Painel')}</strong>
        ${p.recommended ? '<span class="chip accent">Recomendado</span>' : ''}
        ${p.badge ? `<span class="chip">${escapeHtml(p.badge)}</span>` : ''}
        ${installed ? `<span class="chip ok">${icon('checkCircle', 11)} Instalado</span>` : '<span class="chip">Não instalado</span>'}
      </div>
      <p>${escapeHtml(p.desc || '')}</p>
      <div class="gpu-panel-actions">${parts.join('')}</div>
    </div>
  </div>`;
}

function panelsCardHtml(opt) {
  const panels = Array.isArray(opt.panels) ? opt.panels : [];
  if (!panels.length) return '';
  const v = opt.vendor;
  return `<section class="card gpu-panel-card ${vendorClass(v)}" id="gpu-panel-card">
    <div class="gpu-card-head">
      <span class="gpu-vendor-chip ${vendorClass(v)}">${icon('sliders', 13)} Painel do fabricante</span>
      <div class="gpu-card-titles">
        <span class="card-title">${icon('sparkles', 16)} Painel da placa de vídeo certo</span>
        <p class="card-sub">Separado do driver: baixe ou instale o painel oficial ${escapeHtml(vendorLabel(v))} para ajustar 3D, cor, resolução e energia.</p>
      </div>
    </div>
    <div class="gpu-panel-list">
      ${panels.map((p) => panelItemHtml(p, opt)).join('')}
    </div>
  </section>`;
}

function optionsAreaHtml() {
  if (gpu.optError && !gpu.opt) {
    return `<div class="card gpu-driver-card gpu-opt-loading">
      <span class="gpu-opt-spin">${spinner(18)}</span>
      <div class="grow"><strong>Não foi possível consultar o driver da placa</strong><p>${escapeHtml(gpu.optError)}</p></div>
      <button class="btn btn-soft btn-sm" type="button" data-gpu-opt-retry>${icon('refresh', 14)} Tentar de novo</button>
    </div>`;
  }
  if (!gpu.opt) {
    return `<div class="card gpu-driver-card gpu-opt-loading">
      <span class="gpu-opt-spin">${spinner(20)}</span>
      <div class="grow"><strong>Procurando o driver certo para a sua placa…</strong><p>Consultando o catálogo oficial do fabricante para ${escapeHtml(gpu.optLoading ? 'esta GPU' : 'esta GPU')}.</p></div>
    </div>`;
  }
  return `${driverCardHtml(gpu.opt)}${panelsCardHtml(gpu.opt)}`;
}

function renderOptionsArea() {
  if (!rootEl) return;
  const host = $('#gpu-opt-area');
  if (host) host.innerHTML = optionsAreaHtml();
}

async function loadOptions(force = false) {
  const d = gpu.data;
  const g = primaryGpu(d);
  if (!g) return;
  const key = `${g.pnp_id || g.name || 'gpu'}|${gpu.optOs}`;
  if (!force && gpu.opt && gpu.optKey === key) return;
  if (gpu.optKey !== key) gpu.opt = null;
  gpu.optKey = key;
  gpu.optLoading = true;
  gpu.optError = '';
  gpu.selVer = 0;
  renderOptionsArea();
  try {
    let res = null;
    if (!force && prefetch) {
      if (prefetch.optPromise) { try { await prefetch.optPromise; } catch (err) { /* ok */ } }
      if (prefetch.options && prefetch.key === key && Date.now() - prefetch.optAt < PREFETCH_TTL) {
        res = prefetch.options;
      }
    }
    if (!res) {
      res = await call('gpu.options', {
        name: g.name,
        vendor: g.vendor,
        pnp_id: g.pnp_id,
        is_laptop: !!(d.system && d.system.is_laptop),
        current_version: g.driver_version,
        os: gpu.optOs,
      });
    }
    if (!gpu.alive || gpu.optKey !== key) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível consultar os drivers da placa de vídeo.');
    gpu.opt = res;
    gpu.optError = '';
  } catch (err) {
    if (!gpu.alive || gpu.optKey !== key) return;
    gpu.optError = err.message || 'Não foi possível consultar os drivers da placa de vídeo.';
  } finally {
    if (gpu.alive && gpu.optKey === key) {
      gpu.optLoading = false;
      renderOptionsArea();
    }
  }
}

// ============================================================== JOB (DL/INSTALL)
function gpuJobHtml(job) {
  const running = job.state === 'running';
  const error = job.state === 'error';
  const pct = running ? clamp(job.progress, 0, 100) : 100;
  const cls = running ? 'is-running' : error ? 'is-error' : 'is-done';
  const log = Array.isArray(job.log) ? job.log : [];
  const stage = job.stage || (running ? 'Em andamento…' : error ? 'Erro' : 'Concluído');
  const received = job.received_text ? `<span class="gpu-job-bytes">${escapeHtml(job.received_text)}${job.total_text ? ` / ${escapeHtml(job.total_text)}` : ''}</span>` : '';
  const logHtml = log.length
    ? `<div class="drv-log gpu-job-log">${log.map((l) => `<div class="drv-log-line ${escapeHtml(l.level || 'info')}"><span>${escapeHtml(l.t || '')}</span><b>${escapeHtml(l.text || '')}</b></div>`).join('')}</div>`
    : '';
  return `<div class="drv-job gpu-job ${cls}" data-gpu-job>
    <div class="drv-job-head">
      <span class="drv-job-ico">${running ? spinner(16) : icon(error ? 'alert' : 'checkCircle', 18)}</span>
      <div class="drv-job-headtext">
        <strong>${escapeHtml(job.label || (job.op === 'download' ? 'Download' : 'Instalação'))}</strong>
        <span>${escapeHtml(stage)}</span>
      </div>
      ${received}
      <span class="drv-job-pct">${running ? `${clamp(job.progress, 0, 100)}%` : error ? 'Erro' : '100%'}</span>
    </div>
    <div class="drv-progress${running ? ' is-live' : ''}${error ? ' is-error' : ''}"><i style="width:${running ? Math.max(4, pct) : 100}%"></i></div>
    <div class="drv-job-msg">${escapeHtml(job.message || '')}</div>
    ${job.state === 'done' && job.op === 'install' && job.action === 'nvidia_driver' ? `<div class="drv-job-extra"><span class="chip warn">${icon('power', 12)} Reinicie o PC para concluir a instalação</span></div>` : ''}
    ${logHtml}
  </div>`;
}

function renderJobArea() {
  if (!rootEl) return;
  const host = $('#gpu-job-area');
  if (!host) return;
  const job = gpu.job;
  if (!job) {
    if (host.innerHTML) host.innerHTML = '';
    gpu.jobSig = '';
    return;
  }
  const log = Array.isArray(job.log) ? job.log : [];
  const sig = JSON.stringify([job.op, job.state, job.stage, job.progress, job.message, job.received_text, job.total_text, log.length, job.finished_at, job.error]);
  // o host pode ter sido recriado por renderAll() (ex.: Atualizar GPU ou recarga
  // pós-instalação): nesse caso renderiza de novo mesmo com a mesma assinatura
  if (sig === gpu.jobSig && host.firstElementChild) return;
  gpu.jobSig = sig;
  host.innerHTML = gpuJobHtml(job);
  const logEl = host.querySelector('.drv-log');
  if (logEl) logEl.scrollTop = logEl.scrollHeight;
}

function ensureJobPolling() {
  if (gpu.jobPolling) return;
  clearTimeout(gpu.jobTimer);
  jobPollTick();
}

async function jobPollTick() {
  if (!gpu.alive) { gpu.jobPolling = false; return; }
  if (!gpu.job || gpu.job.state !== 'running') { gpu.jobPolling = false; return; }
  gpu.jobPolling = true;
  try {
    const res = await call('gpu.job_status');
    if (!gpu.alive) { gpu.jobPolling = false; return; }
    if (res && res.ok && res.job) applyJob(res.job, true);
  } catch (err) { /* tenta de novo */ }
  if (!gpu.alive) { gpu.jobPolling = false; return; }
  if (gpu.job && gpu.job.state === 'running') {
    gpu.jobTimer = setTimeout(jobPollTick, 650);
  } else {
    gpu.jobPolling = false;
  }
}

function applyJob(job, fromPoll = false) {
  gpu.job = job || null;
  if (!job) {
    renderJobArea();
    renderOptionsArea();
    return;
  }
  if (job.state === 'done' || job.state === 'error') {
    const sig = `${job.op}:${job.state}:${job.finished_at || job.started_at || ''}`;
    if (jobHandled !== sig) {
      jobHandled = sig;
      gpu.confirmInstall = '';
      if (job.state === 'done') {
        if (job.op === 'download' && job.path && job.url) {
          downloads[job.url] = {
            path: job.path, filename: job.filename || '', size: job.size || 0, size_text: job.size_text || '',
          };
        }
        sfx.apply();
        toast(job.message || 'Concluído.', 'ok', job.op === 'download' ? 'download' : 'checkCircle', 4400);
        if (job.op === 'install') {
          setTimeout(() => { if (gpu.alive) load(true); }, 900);
        }
      } else {
        sfx.error();
        toast(job.error || job.message || 'Não foi possível concluir a operação.', 'err', 'alert', 5200);
      }
    }
    renderJobArea();
    renderOptionsArea();
    return;
  }
  renderJobArea();
  renderOptionsArea();
  ensureJobPolling();
}

async function resumeJob() {
  try {
    const res = await call('gpu.job_status');
    if (!gpu.alive || !res || !res.ok || !res.job) return;
    const job = res.job;
    gpu.job = job;
    if (job.op === 'download' && job.state === 'done' && job.path && job.url) {
      downloads[job.url] = { path: job.path, filename: job.filename || '', size: job.size || 0, size_text: job.size_text || '' };
    }
    if (job.state === 'done' || job.state === 'error') {
      jobHandled = `${job.op}:${job.state}:${job.finished_at || job.started_at || ''}`;
    }
    renderJobArea();
    renderOptionsArea();
    if (job.state === 'running') ensureJobPolling();
  } catch (err) { /* sem job ativo */ }
}

// ================================================================== AÇÕES
async function startDownload(btn) {
  if (gpu.job && gpu.job.state === 'running') {
    toast('Aguarde o download ou a instalação atual terminar.', 'info', 'clock', 3000);
    return;
  }
  const url = btn.dataset.url || '';
  const filename = btn.dataset.filename || '';
  const label = btn.dataset.label || filename || 'Instalador';
  if (!url) return;
  sfx.click();
  try {
    const res = await call('gpu.download_start', { url, filename, label });
    if (!gpu.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível iniciar o download.');
    if (res.job) applyJob(res.job);
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível iniciar o download.', 'err');
  }
}

async function onInstallClick(btn) {
  if (gpu.job && gpu.job.state === 'running') {
    toast('Aguarde a operação atual terminar.', 'info', 'clock', 3000);
    return;
  }
  const action = btn.dataset.gpuInstall || '';
  const label = btn.dataset.label || 'Instalação';
  const key = btn.dataset.confirmKey || action;
  if (!action) return;
  if (gpu.confirmInstall !== key) {
    gpu.confirmInstall = key;
    sfx.tick();
    renderOptionsArea();
    clearTimeout(gpu.installTimer);
    gpu.installTimer = setTimeout(() => {
      gpu.confirmInstall = '';
      if (gpu.alive) renderOptionsArea();
    }, 4500);
    return;
  }
  clearTimeout(gpu.installTimer);
  gpu.installTimer = 0;
  gpu.confirmInstall = '';
  const payload = { action, label };
  if (btn.dataset.path) payload.path = btn.dataset.path;
  if (btn.dataset.wingetId) {
    payload.winget_id = btn.dataset.wingetId;
    payload.source = btn.dataset.source || 'winget';
  }
  sfx.click();
  try {
    const res = await call('gpu.install_start', payload);
    if (!gpu.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível iniciar a instalação.');
    if (res.job) applyJob(res.job);
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível iniciar a instalação.', 'err');
  }
}

// ================================================================== BODY
function bodyHtml() {
  if (gpu.error && !gpu.data) {
    return `<div class="empty-state card">
      <span class="e-ico">${icon('alert', 26)}</span>
      <strong>Não foi possível ler a placa de vídeo</strong>
      <p>${escapeHtml(gpu.error)}</p>
      <button class="btn btn-soft" type="button" data-gpu-retry>${icon('refresh', 14)} Tentar de novo</button>
    </div>`;
  }
  if (!gpu.data) {
    return `<div class="loading-state"><span class="spinner"></span> Lendo a placa de vídeo e o driver…</div>`;
  }
  const d = gpu.data;
  const list = Array.isArray(d.gpus) ? d.gpus : [];
  if (!list.length) {
    return `<div class="empty-state card">
      <span class="e-ico">${icon('gpu', 26)}</span>
      <strong>Nenhuma placa de vídeo encontrada</strong>
      <p>O Windows não retornou nenhum adaptador de vídeo. Em máquinas virtuais isso pode acontecer.</p>
      <button class="btn btn-soft" type="button" data-gpu-retry>${icon('refresh', 14)} Verificar de novo</button>
    </div>`;
  }
  const pIdx = primaryIndex(d);
  const first = list[pIdx];
  const others = list.filter((_, i) => i !== pIdx);
  const nv = d.nvidia || null;
  const liveName = nv && nv.name ? String(nv.name) : '';
  const vkey = String(first.vendor_key || d.vendor || 'other').toLowerCase();
  const hero =
    `<div class="card gpu-hero ${vendorClass(vkey)}">
      <div class="gpu-art"><span class="gpu-art-inner">${icon('gpu', 34)}</span><i class="gpu-art-glow"></i></div>
      <div class="gpu-head">
        <div class="gpu-name">${escapeHtml(first.name)}
          ${nv ? '<span class="chip accent">Leitura ao vivo</span>' : ''}
        </div>
        <div class="gpu-vendor">${escapeHtml(first.vendor || 'Fabricante não informado')}${liveName && liveName.toLowerCase() !== String(first.name).toLowerCase() ? ` · ${escapeHtml(liveName)}` : ''}${d.system && d.system.is_laptop ? ' · Notebook' : ''}</div>
        <div class="gpu-chips">${heroChips(first, nv)}</div>
      </div>
    </div>`;
  const jobArea = '<div id="gpu-job-area"></div>';
  const optArea = '<div id="gpu-opt-area"></div>';
  const grid = `<div class="gpu-grid">
    ${liveCardHtml(nv, !!d.nvidia_available)}
    ${specsCardHtml(first)}
  </div>`;
  const othersHtml = others.length ? `
    <div class="card tab-card" style="margin-top:14px">
      <span class="card-title">${icon('layers', 16)} Outras placas de vídeo</span>
      <div class="dl-list" style="margin-top:10px">
        ${others.map((g) => `<div class="dl-row">
          <span class="dl-ico" style="--tc:#d4d4d8">${icon('gpu', 18)}</span>
          <div class="dl-info">
            <span class="dl-name">${escapeHtml(g.name)}</span>
            <span class="dl-meta">
              <span>${escapeHtml(g.vendor || '—')}</span>
              <span>Driver ${escapeHtml(g.driver_version || '—')}</span>
              ${g.resolution ? `<span>${escapeHtml(g.resolution)}${g.refresh ? ` · ${g.refresh} Hz` : ''}</span>` : ''}
            </span>
          </div>
          <span class="dl-size">${escapeHtml(g.vram_text || '—')}</span>
        </div>`).join('')}
      </div>
    </div>` : '';
  return `${hero}${jobArea}${optArea}${grid}${othersHtml}<div style="margin-top:14px">${actionsHtml(first)}</div>
    <p class="pers-note">${icon('clock', 12)}<span>Última leitura do sistema às ${escapeHtml(new Date(d.scanned_at || Date.now()).toLocaleTimeString('pt-BR'))}${d.scan_seconds != null ? ` (${num(d.scan_seconds, 1)} s)` : ''}. Use Atualizar para ler de novo.</span></p>`;
}

function renderAll() {
  if (!rootEl) return;
  const body = $('#gpu-body');
  if (body) body.innerHTML = bodyHtml();
  renderJobArea();
  renderOptionsArea();
  const refresh = $('#gpu-refresh');
  if (refresh) {
    refresh.disabled = gpu.loading;
    refresh.innerHTML = gpu.loading
      ? `${spinner()} Lendo…`
      : `${icon('refresh', 15)} Atualizar`;
  }
}

// ================================================================== LIVE
function setLiveValue(id, valHtml, fillPct, hot) {
  const val = $('#gpu-' + id + '-val');
  if (val && val.innerHTML !== valHtml) val.innerHTML = valHtml;
  const fill = $('#gpu-' + id + '-fill');
  if (fill) {
    const w = `${clamp(Number(fillPct) || 0, 0, 100).toFixed(1)}%`;
    if (fill.style.width !== w) fill.style.width = w;
  }
  const card = $('#gpu-m-' + id);
  if (card) card.classList.toggle('hot', !!hot);
}

function applyLive(nv) {
  if (!nv) return;
  const util = nv.util != null ? Number(nv.util) : null;
  const temp = nv.temp != null ? Number(nv.temp) : null;
  const memUsed = nv.mem_used != null ? Number(nv.mem_used) : null;
  const memTotal = nv.mem_total != null ? Number(nv.mem_total) : null;
  const power = nv.power != null ? Number(nv.power) : null;
  const plimit = nv.power_limit != null ? Number(nv.power_limit) : null;
  const fan = nv.fan != null ? Number(nv.fan) : null;
  setLiveValue('util', util != null ? `${num(util)}<small>%</small>` : '—', util);
  setLiveValue('temp', temp != null ? `${num(temp)}<small>°C</small>` : '—', temp != null ? ((temp - 30) / 65) * 100 : 0, temp != null && temp >= 83);
  setLiveValue('mem', memUsed != null ? `${escapeHtml(mbText(memUsed))}<small>/ ${escapeHtml(mbText(memTotal))}</small>` : '—', memUsed && memTotal ? (memUsed / memTotal) * 100 : 0);
  setLiveValue('power', power != null ? `${num(power)}<small>W${plimit ? ` / ${num(plimit)} W` : ''}</small>` : '—', power && plimit ? (power / plimit) * 100 : 0);
  setLiveValue('fan', fan != null ? `${num(fan)}<small>%</small>` : '—', fan);
  const note = $('#gpu-live-note');
  if (note) {
    const t = new Date().toLocaleTimeString('pt-BR');
    note.innerHTML = `${icon('checkCircle', 12)}<span>Leitura ao vivo às ${escapeHtml(t)} · atualiza a cada 3 segundos só enquanto esta página está visível.</span>`;
  }
}

function scheduleLive(delay = LIVE_INTERVAL) {
  clearTimeout(gpu.timer);
  if (!gpu.alive) return;
  gpu.timer = setTimeout(liveTick, delay);
}

async function liveTick() {
  if (!gpu.alive) return;
  if (document.hidden || gpu.liveBusy || !rootEl) {
    scheduleLive(LIVE_INTERVAL);
    return;
  }
  const card = $('#gpu-live-card');
  if (!card) { scheduleLive(LIVE_INTERVAL * 2); return; }
  gpu.liveBusy = true;
  try {
    const res = await call('gpu.live');
    if (!gpu.alive) return;
    if (res && res.ok && res.nvidia) {
      gpu.liveFails = 0;
      applyLive(res.nvidia);
    } else if (res && res.ok) {
      gpu.liveFails += 1;
    }
  } catch (err) {
    gpu.liveFails += 1;
  } finally {
    gpu.liveBusy = false;
  }
  // se falhar muitas vezes seguidas, continua tentando mais devagar (a cada 12 s)
  scheduleLive(gpu.liveFails >= 4 ? 12000 : LIVE_INTERVAL);
}

function startLive() {
  clearTimeout(gpu.timer);
  gpu.liveFails = 0;
  if (!gpu.data || !gpu.data.nvidia_available) return;
  scheduleLive(400);
}

function onVisibility() {
  if (!gpu.alive) return;
  if (!document.hidden) scheduleLive(250);
}

async function load(force = false) {
  if (gpu.loading) return;
  gpu.loading = true;
  if (force) gpu.error = '';
  renderAll();
  try {
    const res = force ? await call('gpu.info', { refresh: true }) : await fetchGpuInfo(false);
    if (!gpu.alive) return;
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível ler a placa de vídeo.');
    gpu.data = res;
    gpu.error = '';
  } catch (err) {
    if (!gpu.alive) return;
    gpu.error = err.message || 'Não foi possível ler a placa de vídeo.';
    if (gpu.data) toast(gpu.error, 'err');
  } finally {
    gpu.loading = false;
    if (gpu.alive) {
      renderAll();
      startLive();
      loadOptions(force);
    }
  }
}

async function openTarget(target) {
  try {
    sfx.click();
    const res = await call('gpu.open', { target });
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível abrir esta ferramenta do Windows.');
    if (target === 'dxdiag') toast('Abrindo o Diagnóstico do DirectX…', 'info', 'activity', 2200);
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível abrir esta ferramenta do Windows.', 'err');
  }
}

async function openUrl(url) {
  if (!url) return;
  try {
    sfx.click();
    const res = await call('gpu.open', { target: 'url', url });
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível abrir o link.');
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível abrir o link.', 'err');
  }
}

async function openDrvTarget(target) {
  try {
    sfx.click();
    const res = await call('drivers.open', { target });
    if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível abrir esta ferramenta do Windows.');
  } catch (err) {
    sfx.error();
    toast(err.message || 'Não foi possível abrir esta ferramenta do Windows.', 'err');
  }
}

// Seção "Placa de vídeo" incorporada à página Drivers (o cabeçalho e o botão
// Atualizar ficam por conta de drivers.js; aqui fica só o conteúdo).
export function renderGpuSection(host) {
  rootEl = host;
  reset();
  gpu.alive = true;
  rootEl.innerHTML = '<div id="gpu-body"></div>';
  const body = $('#gpu-body');
  if (body) {
    body.addEventListener('click', (ev) => {
      const t = ev.target.closest('button');
      if (!t || !body.contains(t) || t.disabled) return;
      if (t.hasAttribute('data-gpu-open')) { openTarget(t.getAttribute('data-gpu-open')); return; }
      if (t.hasAttribute('data-gpu-openurl')) { openUrl(t.getAttribute('data-gpu-openurl')); return; }
      if (t.hasAttribute('data-gpu-target')) { openTarget(t.getAttribute('data-gpu-target')); return; }
      if (t.hasAttribute('data-gpu-open-drv')) { openDrvTarget(t.getAttribute('data-gpu-open-drv')); return; }
      if (t.hasAttribute('data-gpu-retry')) { sfx.click(); load(true); return; }
      if (t.hasAttribute('data-gpu-opt-retry')) { sfx.click(); loadOptions(true); return; }
      if (t.hasAttribute('data-gpu-dl')) { startDownload(t); return; }
      if (t.hasAttribute('data-gpu-install')) { onInstallClick(t); }
    });
    body.addEventListener('change', (ev) => {
      const el = ev.target;
      if (!el || !el.id) return;
      if (el.id === 'gpu-ver-select') {
        const idx = Number(el.value);
        gpu.selVer = Number.isFinite(idx) && idx >= 0 ? idx : 0;
        sfx.tick();
        renderOptionsArea();
        return;
      }
      if (el.id === 'gpu-os-select') {
        const val = ['auto', 'win11', 'win10'].includes(el.value) ? el.value : 'auto';
        sfx.tick();
        gpu.optOs = val;
        loadOptions(true);
      }
    });
  }
  document.addEventListener('visibilitychange', onVisibility);
  renderAll();
  load(false);
  resumeJob();
}

export function refreshGpu() {
  if (!rootEl) return;
  load(true);
}

export function destroyGpu() {
  gpu.alive = false;
  clearTimeout(gpu.timer);
  clearTimeout(gpu.jobTimer);
  clearTimeout(gpu.installTimer);
  gpu.timer = 0;
  gpu.jobTimer = 0;
  gpu.installTimer = 0;
  gpu.jobPolling = false;
  document.removeEventListener('visibilitychange', onVisibility);
  rootEl = null;
}
