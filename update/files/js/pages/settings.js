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

  // As atualizações da interface continuam sendo verificadas e aplicadas em
  // segundo plano pelo aplicativo; o cartão de atualizações não aparece no painel.
}

export function destroySettings() {
  // Nada para limpar: a verificação de atualizações roda no processo principal.
}
