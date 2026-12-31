// Ponte com o backend Python (pywebview). Todas as ações passam por api.call(action, payload).
export async function waitForBridge(timeoutMs = 20000) {
  const ready = () => !!(window.pywebview && window.pywebview.api && window.pywebview.api.call);
  if (ready()) return window.pywebview.api;
  await new Promise((resolve, reject) => {
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(poll);
      window.removeEventListener('pywebviewready', onReady);
      if (ok) resolve();
      else reject(new Error('O aplicativo não respondeu a tempo. Feche e abra o painel novamente.'));
    };
    const onReady = () => { if (ready()) finish(true); };
    const timer = setTimeout(() => finish(ready()), timeoutMs);
    const poll = setInterval(() => { if (ready()) finish(true); }, 60);
    window.addEventListener('pywebviewready', onReady);
  });
  if (!ready()) {
    throw new Error('Não foi possível conectar ao aplicativo.');
  }
  return window.pywebview.api;
}

export async function call(action, payload = {}) {
  const api = window.pywebview && window.pywebview.api;
  if (!api || !api.call) throw new Error('Aplicativo não conectado.');
  const raw = await api.call(action, JSON.stringify(payload || {}));
  let data;
  try {
    data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (err) {
    data = null;
  }
  if (!data || typeof data !== 'object') throw new Error('Resposta inválida do aplicativo.');
  return data;
}

export async function callOk(action, payload = {}) {
  const data = await call(action, payload);
  if (!data.ok) {
    const error = new Error(data.error || 'Não foi possível concluir a ação.');
    error.code = data.code || 'error';
    throw error;
  }
  return data;
}
