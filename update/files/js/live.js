// Atualização automática da interface: confere o /__live/version do servidor local e
// recarrega a página quando algum arquivo de web/ muda (sem recriar o .exe).
let started = false;
let lastVersion = null;
let timer = 0;
let inFlight = false;

async function fetchVersion() {
  try {
    const res = await fetch(`/__live/version?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    return data && data.v ? String(data.v) : null;
  } catch (err) {
    return null;
  }
}

function busyTyping() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = (el.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable === true;
}

async function poll() {
  // Janela oculta/minimizada não consulta nada (economiza CPU e rede em PCs fracos).
  if (document.hidden || inFlight) return;
  inFlight = true;
  let v = null;
  try {
    v = await fetchVersion();
  } finally {
    inFlight = false;
  }
  if (!v) return;
  if (lastVersion == null) {
    lastVersion = v;
    return;
  }
  if (v !== lastVersion) {
    // espera o usuário terminar de digitar para não perder o que estava preenchendo
    if (busyTyping()) return;
    lastVersion = v;
    location.reload();
  }
}

export function startLiveReload(options = {}) {
  if (started) return;
  started = true;
  if (options.disabled) return;
  timer = setInterval(poll, 2400);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) poll();
  });
  setTimeout(poll, 600);
}

export function stopLiveReload() {
  if (timer) clearInterval(timer);
  timer = 0;
  started = false;
}
