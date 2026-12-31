// Ícones reais dos apps instalados (ids "app:*"): busca sob demanda no backend
// (app.icon) e guarda em cache. Elementos marcados com [data-icon-app] recebem
// o PNG assim que ficam visíveis (IntersectionObserver), sem travar a tela.
import { call } from './api.js';

const cache = new Map(); // id -> dataURL ('' = sem ícone)
const pending = new Map(); // id -> Promise

export function cachedAppIcon(id) {
  const key = String(id || '');
  return cache.get(key) || '';
}

export function fetchAppIcon(id) {
  const key = String(id || '');
  if (!key.startsWith('app:')) return Promise.resolve('');
  if (cache.has(key)) return Promise.resolve(cache.get(key));
  if (pending.has(key)) return pending.get(key);
  const p = call('app.icon', { id: key }).then((res) => {
    const data = res && res.ok && res.data ? String(res.data) : '';
    cache.set(key, data);
    pending.delete(key);
    return data;
  }).catch(() => {
    cache.set(key, '');
    pending.delete(key);
    return '';
  });
  pending.set(key, p);
  return p;
}

export function hydrateAppIcons(scope, rootEl = null) {
  if (!scope || !scope.querySelectorAll) return;
  const els = Array.from(scope.querySelectorAll('[data-icon-app]'));
  if (!els.length) return;
  const load = (el) => {
    if (!el || !el.isConnected || el.dataset.iconDone === '1') return;
    if (el.dataset.iconLoading === '1') return;
    const id = el.dataset.iconApp || '';
    if (!id.startsWith('app:')) return;
    const apply = (data) => {
      if (!el.isConnected) return;
      el.dataset.iconDone = '1';
      el.dataset.iconLoading = '';
      if (data) {
        el.innerHTML = `<img class="app-ico-img" src="${data}" alt="" draggable="false">`;
        el.classList.add('has-app-icon');
      }
    };
    const have = cachedAppIcon(id);
    if (have) {
      apply(have);
      return;
    }
    el.dataset.iconLoading = '1';
    fetchAppIcon(id).then(apply);
  };
  if (typeof window === 'undefined' || !('IntersectionObserver' in window)) {
    els.forEach(load);
    return;
  }
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (en.isIntersecting) {
        io.unobserve(en.target);
        load(en.target);
      }
    }
  }, { root: rootEl || null, rootMargin: '160px' });
  els.forEach((el) => io.observe(el));
}
