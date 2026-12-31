// Tela de ativação por chave de uso único.
// A chave é validada no servidor (app/licensing.py) e vinculada a este PC;
// depois de ativada, o painel abre direto e funciona offline neste computador.
import { call } from './api.js';
import { icon } from './icons.js';
import { sfx } from './sfx.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const BODY_LEN = 32;

const esc = (value) => String(value == null ? '' : value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// Formata o que a pessoa digita/cola como CLN-XXXX-XXXX-...-XXXX (8 grupos de 4).
function formatKey(raw) {
  let body = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (body.startsWith('CLN')) body = body.slice(3);
  body = body.slice(0, BODY_LEN);
  if (!body) return '';
  const groups = body.match(/.{1,4}/g) || [];
  return `CLN-${groups.join('-')}`;
}

function keyBodyLength(value) {
  const clean = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = clean.startsWith('CLN') ? clean.slice(3) : clean;
  return body.length;
}

function setupWindowControls(root) {
  const min = root.querySelector('[data-act-win="min"]');
  const max = root.querySelector('[data-act-win="max"]');
  const close = root.querySelector('[data-act-win="close"]');
  if (min) min.addEventListener('click', () => { sfx.click(); call('window.minimize').catch(() => {}); });
  if (max) {
    max.addEventListener('click', () => {
      sfx.click();
      call('window.toggle_max').then((res) => {
        if (!res || !res.ok) return;
        max.innerHTML = icon(res.maximized ? 'restore' : 'maximize', 13);
        max.title = res.maximized ? 'Restaurar' : 'Maximizar';
        max.setAttribute('aria-label', max.title);
      }).catch(() => {});
    });
    // Sincroniza o ícone caso a janela mude de tamanho (duplo clique na área de arrasto).
    const sync = () => {
      call('window.pos').then((res) => {
        if (!res || !res.ok) return;
        max.innerHTML = icon(res.maximized ? 'restore' : 'maximize', 13);
        max.title = res.maximized ? 'Restaurar' : 'Maximizar';
        max.setAttribute('aria-label', max.title);
      }).catch(() => {});
    };
    window.addEventListener('resize', () => { clearTimeout(max._syncT); max._syncT = setTimeout(sync, 140); });
  }
  if (close) {
    close.addEventListener('click', async () => {
      sfx.click();
      setTimeout(() => { call('window.quit').catch(() => {}); }, 60);
    });
  }
}

// Poeira de luz subindo devagar — posições determinísticas (sem custo de JS).
function sparksHtml(count = 16) {
  let html = '';
  for (let i = 0; i < count; i += 1) {
    const x = (i * 37 + 11) % 100;
    const size = 2 + (i % 3);
    const dur = 11 + (i % 5) * 1.6;
    const delay = -((i * 2.37) % 14);
    const drift = (i % 2 ? 1 : -1) * (10 + (i % 4) * 8);
    html += `<span style="--x:${x}%;--s:${size}px;--d:${dur.toFixed(1)}s;--t:${delay.toFixed(2)}s;--dx:${drift}px"></span>`;
  }
  return html;
}

const FEATURES = [
  {
    icon: 'image',
    title: '531 wallpapers em <em>4K</em>',
    desc: 'Galeria completa com prévia rápida, filtros e troca em um clique.',
    count: '01',
  },
  {
    icon: 'layers',
    title: 'Personalização <em>ao vivo</em>',
    desc: 'Dock, widgets, barra de vidro no meio da tela e Windows Glass.',
    count: '02',
  },
  {
    icon: 'gauge',
    title: 'Otimização <em>pós formatação</em>',
    desc: 'Ajustes seguros, com backup automático e reversão em um clique.',
    count: '03',
  },
];

const FACTS = [
  { icon: 'key', title: '1 chave por PC', sub: 'Sem login e sem senha' },
  { icon: 'cpu', title: 'Vinculada ao PC', sub: 'Ativada neste computador' },
  { icon: 'shieldCheck', title: 'Offline após ativar', sub: 'Abre sempre sem internet' },
];

// Título em letras 3D: cada letra entra girando e depois flutua em onda.
function titleHtml() {
  const word = (text, start, accent = false) => [...text].map((ch, i) => (
    ch === ' '
      ? '<span class="act-tspace" aria-hidden="true">&nbsp;</span>'
      : `<span class="act-ltr${accent ? ' is-accent' : ''}" style="--li:${start + i}" aria-hidden="true"><span class="act-ltr-in">${esc(ch)}</span></span>`
  )).join('');
  return `<span class="act-tword act-tword-clean">${word('Clean', 0)}</span><span class="act-tword act-tword-accent">${word('Pós Formatação', 6, true)}</span>`;
}

function featuresHtml() {
  return FEATURES.map((f, i) => `
    <article class="act-feat" style="--i:${i}" tabindex="0">
      <span class="af-beam" aria-hidden="true"></span>
      <span class="af-glare" aria-hidden="true"></span>
      <span class="af-icon" aria-hidden="true">
        <span class="af-ico-ring"></span>
        <span class="af-ico-glow"></span>
        <span class="af-ico-glyph">${icon(f.icon, 20)}</span>
      </span>
      <span class="af-body">
        <strong>${f.title}</strong>
        <small>${f.desc}</small>
      </span>
      <span class="af-count" aria-hidden="true">${f.count}</span>
      <span class="af-track" aria-hidden="true"><i></i></span>
    </article>`).join('');
}

function factsHtml() {
  return FACTS.map((f, i) => `
    <div class="act-fact" style="--i:${i}">
      <span class="fact-ico" aria-hidden="true">${icon(f.icon, 15)}</span>
      <span><b>${f.title}</b><small>${f.sub}</small></span>
    </div>`).join('');
}

export function showActivation(status, onActivated) {
  const host = document.getElementById('activation-root');
  if (!host) return;
  document.body.classList.add('is-activating');

  host.innerHTML = `
    <div class="activate" id="act-screen">
      <div class="act-scene" aria-hidden="true">
        <div class="act-grid"></div>
        <div class="act-halo"></div>
        <div class="act-beam act-beam-a"></div>
        <div class="act-beam act-beam-b"></div>
        <div class="act-sparks">${sparksHtml()}</div>
        <div class="act-vignette"></div>
      </div>

      <div class="act-drag pywebview-drag-region" title="Arraste para mover · duplo clique para maximizar"></div>
      <div class="act-win">
        <button class="win-btn" type="button" data-act-win="min" title="Minimizar" aria-label="Minimizar">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14"/></svg>
        </button>
        <button class="win-btn" type="button" data-act-win="max" title="Maximizar" aria-label="Maximizar">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="4.5" y="4.5" width="15" height="15" rx="2.5"/></svg>
        </button>
        <button class="win-btn win-close" type="button" data-act-win="close" title="Fechar" aria-label="Fechar">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </button>
      </div>

      <div class="act-wrap">
        <section class="act-brand" aria-label="Sobre o painel">
          <div class="act-brand-head" id="act-brand-head">
            <div class="act-logo-stage" aria-hidden="true">
              <span class="act-logo-halo"></span>
              <span class="act-logo-ring r1"></span>
              <span class="act-logo-ring r2"></span>
              <span class="act-logo-shadow"></span>
              <span class="act-logo-tile">
                <img src="img/icon.png" alt="" draggable="false">
                <span class="act-logo-glint"></span>
              </span>
              <span class="act-logo-spark s1"></span>
              <span class="act-logo-spark s2"></span>
              <span class="act-logo-spark s3"></span>
            </div>
            <div class="act-brand-copy">
              <div class="act-eyebrow">Painel pós-formatação para Windows</div>
              <h1 class="act-title" id="act-title" aria-label="Clean Pós Formatação">${titleHtml()}</h1>
            </div>
          </div>
          <div class="act-feats">${featuresHtml()}</div>
        </section>

        <div class="act-stage">
          <div class="act-tilt" id="act-tilt">
            <section class="act-card is-enter" role="dialog" aria-modal="true" aria-labelledby="act-card-title">
              <span class="act-card-edge" aria-hidden="true"></span>
              <span class="act-card-sheen" aria-hidden="true"></span>

              <header class="act-card-head">
                <div class="act-lock" aria-hidden="true">
                  <span class="act-lock-ring r1"></span>
                  <span class="act-lock-ring r2"></span>
                  <span class="act-shock s1"></span>
                  <span class="act-shock s2"></span>
                  <span class="act-lock-core" id="act-emblem-core">${icon('lock', 21)}</span>
                  <span class="act-burst" id="act-burst"></span>
                </div>
                <div class="act-card-titles">
                  <span class="act-kicker">Acesso ao painel</span>
                  <h2 id="act-card-title">Ativação necessária</h2>
                  <p id="act-sub">Cole sua chave de ativação para liberar o painel neste computador.</p>
                </div>
              </header>

              <form class="act-form" id="act-form" novalidate autocomplete="off">
                <div class="act-field-head">
                  <label class="act-label" for="act-key">Chave de ativação</label>
                  <span class="act-count" id="act-count" aria-hidden="true"><b id="act-count-num">0</b> / 32</span>
                </div>
                <div class="act-field">
                  <span class="act-field-ico" aria-hidden="true">${icon('key', 15)}</span>
                  <input class="act-input" id="act-key" name="key" type="text" inputmode="text" spellcheck="false"
                         autocomplete="off" autocapitalize="characters" maxlength="48"
                         placeholder="CLN-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                         aria-describedby="act-msg">
                  <button class="act-paste" id="act-paste" type="button" title="Colar da área de transferência">${icon('copy', 13)}<span>Colar</span></button>
                  <span class="act-field-state" aria-hidden="true">${icon('check', 14)}</span>
                  <span class="act-field-scan" aria-hidden="true"></span>
                </div>
                <div class="act-progress" aria-hidden="true"><i id="act-progress-fill"></i></div>
                <div class="act-msg" id="act-msg" role="status" aria-live="polite"></div>
                <button class="btn btn-primary act-submit" id="act-submit" type="submit">${icon('shieldCheck', 17)}<span>Ativar painel</span></button>
                <p class="act-hint"><b>Uso único:</b> a chave fica vinculada a este computador na primeira ativação. Guarde-a — se você formatar o PC, vai precisar de uma nova.</p>
              </form>

              <div class="act-facts">${factsHtml()}</div>
            </section>
          </div>
        </div>
      </div>
    </div>`;

  const screen = host.querySelector('#act-screen');
  const tiltEl = host.querySelector('#act-tilt');
  const card = host.querySelector('.act-card');
  const brandHead = host.querySelector('#act-brand-head');
  const emblemCore = host.querySelector('#act-emblem-core');
  const burstHost = host.querySelector('#act-burst');
  const form = host.querySelector('#act-form');
  const input = host.querySelector('#act-key');
  const pasteBtn = host.querySelector('#act-paste');
  const submit = host.querySelector('#act-submit');
  const msg = host.querySelector('#act-msg');
  const countNum = host.querySelector('#act-count-num');
  const progressFill = host.querySelector('#act-progress-fill');

  setupWindowControls(host);

  // A entrada em 3D roda uma vez; depois o cartão fica livre para shake/ok.
  const enterTimer = setTimeout(() => card.classList.remove('is-enter'), 1900);

  const setMsg = (text, kind = '') => {
    msg.className = `act-msg${kind ? ` ${kind}` : ''}`;
    msg.innerHTML = '';
    if (!text) return;
    const ico = kind === 'err' ? 'alert' : kind === 'ok' ? 'checkCircle' : 'info';
    const iconEl = document.createElement('span');
    iconEl.className = 'act-msg-ico';
    iconEl.innerHTML = icon(ico, 14);
    const textEl = document.createElement('span');
    textEl.textContent = text;
    msg.append(iconEl, textEl);
  };

  let busy = false;
  let done = false;
  let shakeTimer = 0;

  const updateKeyState = () => {
    const len = keyBodyLength(input.value);
    if (countNum) countNum.textContent = String(len);
    if (progressFill) progressFill.style.width = `${Math.min(100, (len / BODY_LEN) * 100).toFixed(1)}%`;
    card.classList.toggle('is-ready', len === BODY_LEN && !busy && !done);
  };

  const clearError = () => {
    input.classList.remove('is-bad');
    input.removeAttribute('aria-invalid');
    card.classList.remove('is-shake');
    if (msg.classList.contains('err')) setMsg('');
  };

  const shake = (text) => {
    input.classList.add('is-bad');
    input.setAttribute('aria-invalid', 'true');
    setMsg(text, 'err');
    card.classList.remove('is-shake');
    void card.offsetWidth;
    card.classList.add('is-shake');
    clearTimeout(shakeTimer);
    shakeTimer = setTimeout(() => card.classList.remove('is-shake'), 540);
  };

  // Explosão de brilho ao redor do cadeado quando a chave é aceita.
  const celebrate = () => {
    if (!burstHost) return;
    burstHost.innerHTML = '';
    const colors = ['var(--accent-2)', 'var(--accent-3)', '#ffffff', '#d4d4d8', '#a1a1aa'];
    for (let i = 0; i < 26; i += 1) {
      const s = document.createElement('i');
      if (i % 4 === 0) s.className = 'dia';
      const angle = (i / 26) * Math.PI * 2 + (i % 4) * 0.13;
      const dist = 74 + (i % 5) * 19;
      s.style.setProperty('--tx', `${(Math.cos(angle) * dist).toFixed(1)}px`);
      s.style.setProperty('--ty', `${(Math.sin(angle) * dist).toFixed(1)}px`);
      s.style.setProperty('--c', colors[i % colors.length]);
      s.style.setProperty('--dl', `${(i % 6) * 14}ms`);
      s.style.setProperty('--dur', `${(0.85 + (i % 4) * 0.12).toFixed(2)}s`);
      s.style.setProperty('--sz', `${4 + (i % 4) * 1.6}px`);
      burstHost.appendChild(s);
    }
    setTimeout(() => { if (burstHost) burstHost.innerHTML = ''; }, 2000);
  };

  // Inclinação 3D suave do cartão seguindo o mouse + brilho especular.
  const calm = () => document.body.classList.contains('fx-off') || document.body.classList.contains('reduced-motion');
  let tiltRaf = 0;
  const resetTilt = () => {
    if (tiltEl) {
      tiltEl.style.setProperty('--rx', '0deg');
      tiltEl.style.setProperty('--ry', '0deg');
    }
    if (brandHead) {
      brandHead.style.setProperty('--brx', '0deg');
      brandHead.style.setProperty('--bry', '0deg');
    }
  };
  screen.addEventListener('pointermove', (ev) => {
    if (done || tiltRaf || calm()) return;
    const cx = ev.clientX;
    const cy = ev.clientY;
    tiltRaf = requestAnimationFrame(() => {
      tiltRaf = 0;
      if (!tiltEl || !card) return;
      const nx = Math.max(-1, Math.min(1, (cx / window.innerWidth - 0.5) * 2));
      const ny = Math.max(-1, Math.min(1, (cy / window.innerHeight - 0.5) * 2));
      tiltEl.style.setProperty('--ry', `${(nx * 3.2).toFixed(2)}deg`);
      tiltEl.style.setProperty('--rx', `${(-ny * 2.2).toFixed(2)}deg`);
      if (brandHead) {
        brandHead.style.setProperty('--bry', `${(nx * 4.5).toFixed(2)}deg`);
        brandHead.style.setProperty('--brx', `${(-ny * 3).toFixed(2)}deg`);
      }
      const r = card.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const mx = Math.max(0, Math.min(100, ((cx - r.left) / r.width) * 100));
        const my = Math.max(0, Math.min(100, ((cy - r.top) / r.height) * 100));
        card.style.setProperty('--mx', `${mx.toFixed(1)}%`);
        card.style.setProperty('--my', `${my.toFixed(1)}%`);
      }
    });
  });
  screen.addEventListener('pointerleave', resetTilt);

  // Cartões de recurso: inclinação 3D real seguindo o ponteiro.
  host.querySelectorAll('.act-feat').forEach((feat) => {
    feat.addEventListener('pointermove', (ev) => {
      if (calm()) return;
      const r = feat.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const px = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
      const py = Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height));
      feat.style.setProperty('--ry', `${((px - 0.5) * 14).toFixed(2)}deg`);
      feat.style.setProperty('--rx', `${((0.5 - py) * 10).toFixed(2)}deg`);
      feat.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
      feat.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    });
    feat.addEventListener('pointerleave', () => {
      feat.style.setProperty('--rx', '0deg');
      feat.style.setProperty('--ry', '0deg');
    });
  });

  input.addEventListener('input', () => {
    const before = keyBodyLength(input.value);
    const formatted = formatKey(input.value);
    if (formatted !== input.value) {
      input.value = formatted;
      const end = input.value.length;
      try { input.setSelectionRange(end, end); } catch (err) { /* ok */ }
    }
    const after = keyBodyLength(input.value);
    if (after > before) sfx.key(after);
    else if (after < before) sfx.keyDelete();
    if (after === BODY_LEN && before < BODY_LEN) sfx.keyReady();
    clearError();
    updateKeyState();
  });

  input.addEventListener('paste', () => {
    // O evento input formata o texto colado em seguida.
    sfx.paste();
  });

  if (pasteBtn) {
    pasteBtn.addEventListener('click', async () => {
      if (busy || done) return;
      clearError();
      try {
        const res = await call('clipboard.read');
        const text = res && res.ok ? String(res.text || '') : '';
        const formatted = formatKey(text);
        if (!formatted || keyBodyLength(formatted) === 0) {
          setMsg('A área de transferência não tem uma chave. Copie a chave e tente de novo.');
          input.focus();
          return;
        }
        input.value = formatted;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
        try { input.setSelectionRange(input.value.length, input.value.length); } catch (err) { /* ok */ }
      } catch (err) {
        setMsg('Não foi possível ler a área de transferência. Cole com Ctrl+V.');
        input.focus();
      }
    });
  }

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (busy || done) return;
    const value = input.value.trim();
    const bodyLen = keyBodyLength(value);
    if (!value || bodyLen !== BODY_LEN) {
      shake('A chave precisa ter 32 caracteres depois de CLN. Confira e tente novamente.');
      sfx.error();
      input.focus();
      return;
    }

    busy = true;
    clearTimeout(enterTimer);
    card.classList.remove('is-enter', 'is-ready', 'is-shake');
    card.classList.add('is-busy');
    input.disabled = true;
    if (pasteBtn) pasteBtn.disabled = true;
    submit.disabled = true;
    submit.innerHTML = '<span class="spinner"></span><span>Validando chave…</span>';
    setMsg('Conferindo a chave e vinculando ao seu computador…');

    try {
      const res = await call('license.activate', { key: value });
      if (!res || !res.ok || !res.activated) {
        const error = new Error((res && res.error) || 'Não foi possível ativar essa chave. Confira os caracteres e tente novamente.');
        error.code = res && res.code;
        throw error;
      }
      done = true;
      card.classList.remove('is-busy', 'is-ready', 'is-shake', 'is-enter');
      input.classList.remove('is-bad');
      input.classList.add('is-ok');
      card.classList.add('is-ok');
      if (emblemCore) {
        emblemCore.innerHTML = '<svg class="em-check" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.6 12.9l4.9 4.9L19.4 6.9"/></svg>';
      }
      celebrate();
      resetTilt();
      setMsg(res.message || 'Chave ativada! Tudo pronto para usar o painel.', 'ok');
      submit.disabled = false;
      submit.innerHTML = `${icon('check', 17)}<span>Ativado</span>`;
      sfx.success();
      // Já prepara o painel (bootstrap + home) enquanto a animação de sucesso
      // roda: quando a tela some, o Início já está pronto (troca instantânea,
      // sem a sensação de painel travado/congelado).
      try { Promise.resolve(onActivated(res)).catch(() => {}); } catch (err) { /* ok */ }
      await sleep(950);
      screen.classList.add('leaving');
      await sleep(360);
      document.body.classList.remove('is-activating');
      host.innerHTML = '';
    } catch (err) {
      busy = false;
      card.classList.remove('is-busy');
      input.disabled = false;
      if (pasteBtn) pasteBtn.disabled = false;
      submit.disabled = false;
      submit.innerHTML = `${icon('shieldCheck', 16)}<span>Ativar painel</span>`;
      shake((err && err.message) || 'Não foi possível ativar a chave.');
      sfx.error();
      updateKeyState();
      input.focus();
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* ok */ }
    }
  });

  setMsg((status && status.message) || '');
  updateKeyState();
  requestAnimationFrame(() => {
    try { input.focus({ preventScroll: true }); } catch (err) { input.focus(); }
  });
}
