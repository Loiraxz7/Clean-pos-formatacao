// Página Ajustes: desempenho, regras do wallpaper animado, janela/bandeja, aparência, sons e informações do aplicativo.
import { store, escapeHtml, formatDateBR } from '../store.js';
import { icon } from '../icons.js';
import { sfx } from '../sfx.js';
import {
  toast, accentSwatchesHtml, bindAccentSwatches, bindToggles, applyAppearance,
} from '../ui.js';
import { call } from '../api.js';

const TIERS = [
  { id: 'fraco', name: 'PC fraco', note: '24 FPS · 66% de resolução', hint: 'Sem efeitos especiais, o mais leve possível', icon: 'wind' },
  { id: 'recomendado', name: 'Recomendado', note: '30 FPS · 82% de resolução', hint: 'Equilíbrio entre fluidez e uso de recursos', icon: 'gauge' },
  { id: 'forte', name: 'PC forte', note: '60 FPS · 100% de resolução', hint: 'Máxima suavidade, com todos os efeitos', icon: 'zap' },
];

const RULES = [
  { key: 'pause_fullscreen', title: 'Pausar em tela cheia', sub: 'Para o wallpaper animado quando um jogo ou vídeo ocupa a tela inteira' },
  { key: 'pause_maximized', title: 'Pausar com janela maximizada', sub: 'Pausa quando uma janela maximizada está em primeiro plano' },
  { key: 'pause_audio', title: 'Pausar quando há áudio tocando', sub: 'Evita competir com música, chamadas e vídeos' },
  { key: 'pause_battery', title: 'Pausar no modo bateria', sub: 'Economiza bateria em notebooks' },
  { key: 'pause_locked', title: 'Pausar com o PC bloqueado', sub: 'Para de desenhar enquanto a tela está bloqueada' },
];

function toggleRow(path, title, sub, checked) {
  const id = 'st-' + path.replace(/[^a-z0-9]/gi, '-');
  return `<label class="row-toggle" for="${id}">
    <span class="rt-text grow"><span class="rt-title">${title}</span><span class="rt-sub">${sub}</span></span>
    <span class="switch"><input id="${id}" type="checkbox" data-toggle="${path}"${checked ? ' checked' : ''}><span class="switch-track"></span></span>
  </label>`;
}

let updateTimer = 0;
let updateReloading = false;

function fmtMb(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function renderSettings(root) {
  const app = store.app || {};
  const s = store.state;
  const perf = s.performance || {};
  const win = s.window || {};
  const tier = TIERS.some((t) => t.id === perf.tier) ? perf.tier : 'recomendado';
  const vol = Math.max(0, Math.min(100, Number(s.sound_volume == null ? 65 : s.sound_volume)));
  const soundsOn = s.sounds !== false;
  const lic = store.license || {};
  const licOn = !!lic.activated;
  const licWhen = lic.activated_at ? formatDateBR(lic.activated_at) : '';
  const licKey = lic.key_masked || (lic.key_id ? `#${lic.key_id}` : '');
  const updateCard = `
        <section class="card settings-card settings-wide" id="set-update-card">
          <div class="settings-card-head">
            <span class="settings-card-ico">${icon('refresh', 19)}</span>
            <div><h3>Atualizações automáticas</h3><p>Melhorias, abas, ajustes e wallpapers novos sem baixar outro instalador</p></div>
            <span class="chip accent" id="upd-chip">${icon('cloud', 12)} <span id="upd-chip-text">Verificando…</span></span>
          </div>
          <div class="pers-note" id="upd-state">${icon('info', 12)}<span id="upd-state-text">Consultando a versão instalada…</span></div>
          <div id="upd-bar" style="height:6px;border-radius:99px;background:rgba(255,255,255,.08);overflow:hidden;margin-top:10px;display:none">
            <div id="upd-fill" style="height:100%;width:0%;background:var(--accent);transition:width .25s"></div>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px">
            <button class="btn btn-soft" type="button" id="upd-check">${icon('refresh', 15)} Verificar agora</button>
            <button class="btn btn-primary" type="button" id="upd-apply" style="display:none">${icon('download', 15)} Atualizar agora</button>
            <button class="btn btn-soft" type="button" id="upd-save-url" style="display:none">${icon('save', 15)} Salvar endereço</button>
          </div>
          <label class="row-toggle" for="set-upd-auto" style="margin-top:12px">
            <span class="rt-text grow"><span class="rt-title">Manter atualizado automaticamente</span><span class="rt-sub">Confere em segundo plano no máximo a cada 3 horas e baixa só o que mudou</span></span>
            <span class="switch"><input id="set-upd-auto" type="checkbox" checked><span class="switch-track"></span></span>
          </label>
          <details style="margin-top:10px">
            <summary style="cursor:pointer;color:var(--text-2);font-size:12.5px">Endereço do manifesto de atualizações (GitHub ou servidor próprio)</summary>
            <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px">
              <input class="input" id="upd-url" type="text" spellcheck="false" autocomplete="off" placeholder="https://raw.githubusercontent.com/USUARIO/REPO/main/update/manifest.json" style="flex:1;min-width:240px">
              <button class="btn btn-soft" type="button" id="upd-save-url2">${icon('save', 15)} Salvar</button>
            </div>
          </details>
          <p class="pers-note" style="margin-top:10px">${icon('shieldCheck', 12)}<span>Cada arquivo é conferido por SHA-256 antes de substituir o atual; se algo falhar, a versão anterior é restaurada sozinha. Nenhum executável é baixado.</span></p>
        </section>
`;
  const licCard = `
        <section class="card settings-card">
          <div class="settings-card-head">
            <span class="settings-card-ico">${icon('shieldCheck', 19)}</span>
            <div><h3>Ativação</h3><p>Chave de uso único vinculada a este PC</p></div>
          </div>
          <div class="lic-box ${licOn ? 'on' : 'off'}">
            <span class="lic-ico">${icon(licOn ? 'shieldCheck' : 'alert', 20)}</span>
            <div class="lic-main">
              <div class="lic-title">${licOn ? 'Painel ativado neste PC' : 'Ativação pendente'}</div>
              <div class="lic-sub">${licOn
                ? `Funciona offline neste PC${lic.hardware_bound ? ' · vinculada ao hardware' : ''}${licWhen ? ` · ativada em ${escapeHtml(licWhen)}` : ''}`
                : 'Informe a chave de uso único para liberar todos os recursos do painel.'}</div>
              ${licOn && licKey ? `<div class="lic-key">${escapeHtml(licKey)}</div>` : ''}
            </div>
            <span class="lic-chip ${licOn ? 'on' : 'off'}">${icon(licOn ? 'check' : 'clock', 12)} ${licOn ? 'Ativado' : 'Pendente'}</span>
          </div>
          <div class="pers-note" style="margin-top:10px">${icon('info', 12)}<span>A chave fica guardada de forma protegida na pasta de dados e não precisa de internet para ser conferida.</span></div>
        </section>
`;

  root.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div>
          <div class="page-eyebrow">Configurações</div>
          <h1 class="page-title">Ajustes do <span class="grad">painel</span></h1>
          <p class="page-sub">Desempenho, janela, aparência, ativação e sons. Tudo salvo neste PC.</p>
        </div>
      </div>

      <div class="settings-grid">
        <section class="card settings-card settings-wide">
          <div class="settings-card-head">
            <span class="settings-card-ico">${icon('gauge', 19)}</span>
            <div><h3>Desempenho</h3><p>Escolha o nível de acordo com o seu PC — vale para o wallpaper animado, widgets e dock</p></div>
            <span class="chip accent">${icon('zap', 12)} ${TIERS.find((t) => t.id === tier).name}</span>
          </div>
          <div class="tier-grid" role="radiogroup" aria-label="Nível de desempenho">
            ${TIERS.map((t) => `
              <button class="tier-card${t.id === tier ? ' active' : ''}" type="button" role="radio" aria-checked="${t.id === tier}" data-tier="${t.id}">
                <span class="tier-head"><span class="tier-ico">${icon(t.icon, 16)}</span><span class="tier-name">${t.name}</span>${t.id === tier ? `<span class="tier-check">${icon('check', 12)}</span>` : ''}</span>
                <span class="tier-note">${t.note}</span>
                <span class="tier-hint">${t.hint}</span>
              </button>`).join('')}
          </div>
          <div class="tier-rules">
            <span class="section-label">Pausar o wallpaper animado automaticamente</span>
            <div class="pers-stack">
              ${RULES.map((r) => `<label class="row-toggle" for="perf-${r.key}">
                <span class="rt-text grow"><span class="rt-title">${r.title}</span><span class="rt-sub">${r.sub}</span></span>
                <span class="switch"><input id="perf-${r.key}" type="checkbox" data-perf-rule="${r.key}"${perf[r.key] ? ' checked' : ''}><span class="switch-track"></span></span>
              </label>`).join('')}
            </div>
            <p class="pers-note">${icon('info', 12)}<span>O wallpaper animado também pausa com “Reduzir animações” ligado. O nível escolhido define o teto de FPS e a resolução interna do canvas.</span></p>
          </div>
        </section>

        <section class="card settings-card">
          <div class="settings-card-head">
            <span class="settings-card-ico">${icon('panelBottom', 19)}</span>
            <div><h3>Janela e bandeja</h3><p>Como o painel se comporta ao abrir e ao fechar</p></div>
          </div>
          <div class="pers-stack">
            ${toggleRow('window.close_to_tray', 'Fechar para a bandeja', 'Ao clicar no X, o painel continua rodando na bandeja perto do relógio', !!win.close_to_tray)}
            ${toggleRow('window.start_minimized', 'Abrir já minimizado na bandeja', 'Útil com “Abrir junto com o Windows”: inicia direto na bandeja', !!win.start_minimized)}
          </div>
          <label class="row-toggle" for="set-autostart" style="margin-top:10px">
            <span class="rt-text grow"><span class="rt-title">Abrir junto com o Windows</span><span class="rt-sub">Mantém widgets, dock e wallpapers animados ativos após reiniciar o PC</span></span>
            <span class="switch"><input id="set-autostart" type="checkbox"${app.autostart ? ' checked' : ''}><span class="switch-track"></span></span>
          </label>
          <p class="pers-note">${icon('info', 12)}<span>Para fechar o painel de vez quando ele estiver na bandeja, clique com o botão direito no ícone e escolha “Sair”.</span></p>
        </section>

        <section class="card settings-card">
          <div class="settings-card-head">
            <span class="settings-card-ico">${icon('palette', 19)}</span>
            <div><h3>Aparência e sons</h3><p>Cor de destaque, volume, efeitos sonoros e animações</p></div>
          </div>
          <span class="section-label" style="display:block;margin-bottom:9px">Cor de destaque</span>
          ${accentSwatchesHtml(s.accent || 'mono')}
          <div class="pers-group" style="margin-top:14px">
            <div class="slider-row">
              <div class="slider-head"><span>Volume dos sons</span><span class="slider-val" id="set-vol-val">${Math.round(vol)}%</span></div>
              <input class="slider" id="set-volume" type="range" min="0" max="100" step="1" value="${Math.round(vol)}" style="--fill:${vol}%" aria-label="Volume dos sons"${soundsOn ? '' : ' disabled'}>
            </div>
          </div>
          <div class="pers-stack" style="margin-top:12px">
            ${toggleRow('sounds', 'Sons do painel', 'Sininhos e toques suaves nas interações', soundsOn)}
            ${toggleRow('reduced_motion', 'Reduzir animações', 'Desliga transições e efeitos de movimento (o wallpaper animado pausa)', !!s.reduced_motion)}
          </div>
        </section>

        ${licCard}
        ${updateCard}
      </div>
    </div>`;

  // ---------------------------------------------------------- desempenho
  const syncTierUi = () => {
    const cur = (store.state.performance && store.state.performance.tier) || 'recomendado';
    const info = TIERS.find((t) => t.id === cur) || TIERS[1];
    root.querySelectorAll('.tier-card').forEach((btn) => {
      const on = btn.dataset.tier === cur;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', String(on));
      const check = btn.querySelector('.tier-check');
      if (on && !check) {
        const span = document.createElement('span');
        span.className = 'tier-check';
        span.innerHTML = icon('check', 12);
        btn.querySelector('.tier-head').appendChild(span);
      } else if (!on && check) check.remove();
    });
    const chip = root.querySelector('.settings-card-head .chip.accent');
    if (chip) chip.innerHTML = `${icon('zap', 12)} ${info.name}`;
  };

  root.querySelectorAll('.tier-card').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (btn.classList.contains('active')) return;
      const next = btn.dataset.tier;
      sfx.select();
      btn.classList.add('active');
      btn.setAttribute('aria-checked', 'true');
      try {
        const res = await call('performance.set', { tier: next });
        if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível alterar o desempenho.');
        if (res.state) store.state = res.state;
        store.state.performance = store.state.performance || {};
        store.state.performance.tier = next;
        syncTierUi();
        applyAppearance();
        toast(res.message || 'Desempenho atualizado.', 'ok', 'gauge', 3000);
      } catch (err) {
        sfx.error();
        syncTierUi();
        toast(err.message || 'Não foi possível alterar o desempenho.', 'err');
      }
    });
  });

  root.querySelectorAll('input[data-perf-rule]').forEach((input) => {
    input.addEventListener('change', async () => {
      const key = input.dataset.perfRule;
      const value = input.checked;
      sfx.toggle(value);
      try {
        const res = await call('performance.set', { [key]: value });
        if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível salvar a regra.');
        if (res.state) store.state = res.state;
      } catch (err) {
        input.checked = !value;
        sfx.error();
        toast(err.message || 'Não foi possível salvar a regra.', 'err');
      }
    });
  });

  // ---------------------------------------------------------- volume
  const volInput = root.querySelector('#set-volume');
  const volLabel = root.querySelector('#set-vol-val');
  if (volInput) {
    volInput.addEventListener('input', () => {
      const v = Math.max(0, Math.min(100, Number(volInput.value) || 0));
      store.state.sound_volume = v;
      if (volLabel) volLabel.textContent = `${v}%`;
      volInput.style.setProperty('--fill', `${v}%`);
      applyAppearance();
    });
    volInput.addEventListener('change', () => {
      const v = Math.max(0, Math.min(100, Number(volInput.value) || 0));
      sfx.tick();
      store.touch();
      if (volLabel) volLabel.textContent = `${v}%`;
    });
  }

  // ---------------------------------------------------------- aparência / janela
  bindAccentSwatches(root, () => {});
  bindToggles(root, (path, checked, input) => {
    if (path === 'sounds') {
      applyAppearance();
      if (volInput) volInput.disabled = !checked;
    }
    if (path === 'reduced_motion') applyAppearance();
    if (path.startsWith('window.')) {
      if (!store.state.window) store.state.window = {};
      store.state.window[path.split('.')[1]] = checked;
      store.touch({ immediate: true });
      if (path === 'window.close_to_tray' && input) input.checked = checked;
    }
  });

  // ---------------------------------------------------------- autostart
  const autostart = root.querySelector('#set-autostart');
  if (autostart) autostart.addEventListener('change', async () => {
    const enabled = autostart.checked;
    sfx.toggle(enabled);
    try {
      const res = await call('app.autostart_set', { enabled });
      if (!res.ok) throw new Error(res.error || 'Não foi possível alterar o início com o Windows.');
      autostart.checked = !!res.enabled;
      if (store.app) store.app.autostart = !!res.enabled;
      toast(res.message || (res.enabled ? 'O painel vai abrir junto com o Windows.' : 'O painel não abre mais junto com o Windows.'), 'ok', 'power');
    } catch (err) {
      autostart.checked = !enabled;
      sfx.error();
      toast(err.message || 'Não foi possível alterar o início com o Windows.', 'err');
    }
  });

  // ---------------------------------------------------------- atualizações
  const updState = root.querySelector('#upd-state');
  const updStateText = root.querySelector('#upd-state-text');
  const updChipText = root.querySelector('#upd-chip-text');
  const updBar = root.querySelector('#upd-bar');
  const updFill = root.querySelector('#upd-fill');
  const btnCheck = root.querySelector('#upd-check');
  const btnApply = root.querySelector('#upd-apply');
  const btnSave = root.querySelector('#upd-save-url');
  const btnSave2 = root.querySelector('#upd-save-url2');
  const inpAuto = root.querySelector('#set-upd-auto');
  const inpUrl = root.querySelector('#upd-url');
  let updData = null;

  const renderUpdate = (d) => {
    if (!d || !d.ok) return;
    updData = d;
    const state = d.state || 'idle';
    const busy = state === 'checking' || state === 'updating';
    if (inpAuto) inpAuto.checked = d.auto !== false;
    if (inpUrl && document.activeElement !== inpUrl && !inpUrl.dataset.dirty) inpUrl.value = d.manifest_url || '';
    if (btnCheck) btnCheck.disabled = busy;
    if (btnApply) btnApply.style.display = (d.available && !busy) ? '' : 'none';
    if (btnApply) { btnApply.disabled = busy; btnApply.innerHTML = `${icon('download', 15)} Atualizar agora`; }
    if (btnSave) btnSave.style.display = d.configured ? 'none' : '';
    if (btnSave2) btnSave2.style.display = d.configured ? 'none' : '';
    if (btnCheck) btnCheck.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px">${icon('refresh', 15)} ${state === 'checking' ? 'Verificando…' : 'Verificar agora'}</span>`;
    if (updChipText) updChipText.textContent = `v${d.installed_version || d.app_version || '—'}`;
    if (updBar && updFill) {
      const showBar = state === 'updating' || state === 'checking';
      updBar.style.display = showBar ? '' : 'none';
      updFill.style.width = `${Math.max(2, Math.min(100, Number(d.progress) || 0))}%`;
    }
    if (updStateText) {
      let msg = '';
      if (state === 'checking') msg = d.message || 'Procurando atualizações…';
      else if (state === 'updating') msg = d.message || `Atualizando… ${Number(d.progress) || 0}%`;
      else if (state === 'done' && d.applied) msg = d.message || 'Atualizado. Recarregando a interface…';
      else if (state === 'error') msg = d.error || d.message || 'Não foi possível verificar agora.';
      else if (!d.configured) msg = 'Configure o endereço do manifesto abaixo para ativar a atualização automática.';
      else if (d.available) msg = `Atualização ${d.version} disponível (${d.changes} arquivo${d.changes === 1 ? '' : 's'}, ${fmtMb(d.bytes)}).${d.notes ? ' ' + d.notes : ''}`;
      else if (d.last_check) msg = `Interface atualizada (${d.installed_version || d.version}). Última verificação: ${formatDateBR(d.last_check) || d.last_check}.`;
      else msg = 'Tudo certo por aqui. Use “Verificar agora” para procurar novidades.';
      updStateText.textContent = msg;
    }
    if (state === 'checking' || state === 'updating') {
      if (!updateTimer) {
        updateTimer = window.setInterval(() => { pollUpdate(); }, 650);
      }
    } else if (updateTimer) {
      clearInterval(updateTimer);
      updateTimer = 0;
    }
    if (state === 'done' && d.applied && !updateReloading) {
      updateReloading = true;
      setTimeout(() => { try { location.reload(); } catch (err) { /* ok */ } }, 850);
    }
  };

  async function pollUpdate() {
    try {
      const res = await call('update.status');
      if (res && res.ok) renderUpdate(res);
    } catch (err) { /* silencioso */ }
  }

  async function checkUpdate(showToast = true) {
    if (btnCheck) btnCheck.disabled = true;
    if (updStateText) updStateText.textContent = 'Procurando atualizações…';
    if (updBar && updFill) { updBar.style.display = ''; updFill.style.width = '6%'; }
    try {
      const res = await call('update.check', {});
      renderUpdate(res);
      if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível verificar as atualizações.');
      if (showToast) {
        if (res.state === 'error') toast(res.error || 'Não foi possível verificar as atualizações.', 'err');
        else if (res.available) toast(`Atualização ${res.version} disponível.`, 'info', 'download');
        else toast('Você já está na versão mais recente da interface.', 'ok', 'checkCircle');
      }
    } catch (err) {
      if (updBar) updBar.style.display = 'none';
      if (updStateText) updStateText.textContent = err.message || 'Não foi possível verificar as atualizações.';
      if (showToast) toast(err.message || 'Não foi possível verificar as atualizações.', 'err');
    }
  }

  if (btnCheck) btnCheck.addEventListener('click', () => { sfx.click(); checkUpdate(true); });
  if (btnApply) btnApply.addEventListener('click', async () => {
    sfx.click();
    if (btnApply) btnApply.disabled = true;
    try {
      const res = await call('update.apply', {});
      if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível iniciar a atualização.');
      renderUpdate(res);
    } catch (err) {
      sfx.error();
      toast(err.message || 'Não foi possível iniciar a atualização.', 'err');
    }
  });
  if (inpAuto) inpAuto.addEventListener('change', async () => {
    const on = inpAuto.checked;
    sfx.toggle(on);
    try {
      const res = await call('update.settings', { auto: on });
      if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível salvar a preferência.');
      renderUpdate(res);
    } catch (err) {
      inpAuto.checked = !on;
      sfx.error();
      toast(err.message || 'Não foi possível salvar a preferência.', 'err');
    }
  });
  if (inpUrl) inpUrl.addEventListener('input', () => { inpUrl.dataset.dirty = '1'; });
  const saveUrl = async () => {
    const url = inpUrl ? inpUrl.value.trim() : '';
    try {
      const res = await call('update.settings', { manifest_url: url });
      if (!res || !res.ok) throw new Error((res && res.error) || 'Não foi possível salvar o endereço.');
      if (inpUrl) { inpUrl.value = res.manifest_url || ''; delete inpUrl.dataset.dirty; }
      renderUpdate(res);
      toast(res.manifest_url ? 'Endereço salvo. Verificando atualizações…' : 'Atualização automática desativada.', 'ok', 'save');
      if (res.manifest_url) checkUpdate(false);
    } catch (err) {
      sfx.error();
      toast(err.message || 'Não foi possível salvar o endereço.', 'err');
    }
  };
  if (btnSave) btnSave.addEventListener('click', saveUrl);
  if (btnSave2) btnSave2.addEventListener('click', saveUrl);

  call('update.status').then((res) => {
    if (res && res.ok) renderUpdate(res);
  }).catch(() => {});
}

export function destroySettings() {
  if (updateTimer) {
    clearInterval(updateTimer);
    updateTimer = 0;
  }
  updateReloading = false;
}
