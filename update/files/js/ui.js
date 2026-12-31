// Utilidades de interface compartilhadas: toasts, navegação, aparência e sons.
import { store } from './store.js';
import { icon } from './icons.js';
import { sfx, setVolume } from './sfx.js';

export const ACCENTS = [
  { id: 'mono', name: 'Branco' },
  { id: 'ambar', name: 'Âmbar' },
  { id: 'esmeralda', name: 'Esmeralda' },
  { id: 'oceano', name: 'Oceano' },
];

export function navigate(page) {
  if (!page) return;
  window.dispatchEvent(new CustomEvent('clean:nav', { detail: page }));
}

export function toast(message, type = 'info', iconName = null, ms = 3600) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const icons = { ok: 'checkCircle', err: 'alert', warn: 'alert', info: 'info' };
  const ico = iconName || icons[type] || 'info';
  while (box.children.length >= 3) box.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `<span class="t-ico">${icon(ico, 17)}</span><span class="t-msg"></span>`;
  el.querySelector('.t-msg').textContent = message;
  box.appendChild(el);
  const remove = () => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 300);
  };
  const timer = setTimeout(remove, ms);
  el.addEventListener('click', () => {
    clearTimeout(timer);
    remove();
  });
}

export function applyAppearance() {
  const state = store.state || {};
  const accent = state.accent || 'mono';
  document.body.dataset.accent = ACCENTS.some((a) => a.id === accent) ? accent : 'mono';
  document.body.classList.toggle('reduced-motion', !!state.reduced_motion);
  // Tier "PC fraco" = sem efeitos: fundo e detalhes animados ficam estáticos.
  const tier = (state.performance && state.performance.tier) || 'recomendado';
  document.body.classList.toggle('fx-off', tier === 'fraco' || !!state.reduced_motion);
  setVolume(state.sound_volume == null ? 65 : state.sound_volume);
  sfx.setEnabled(state.sounds !== false);
  const btn = document.getElementById('tb-sound');
  if (btn) {
    const on = state.sounds !== false;
    btn.innerHTML = icon(on ? 'volume' : 'volumeOff', 17);
    btn.classList.toggle('is-active', on);
    btn.classList.toggle('is-off', !on);
    btn.title = on ? 'Sons ligados — clique para silenciar' : 'Sons desligados — clique para ativar';
    btn.setAttribute('aria-label', btn.title);
  }
}

export function accentSwatchesHtml(active) {
  return `
    <div class="accent-grid" role="group" aria-label="Cor de destaque">
      ${ACCENTS.map((a) => `
        <button class="accent-swatch sw-${a.id}${active === a.id ? ' active' : ''}" type="button" data-accent-val="${a.id}" title="${a.name}" aria-label="${a.name}" aria-pressed="${active === a.id}">
          ${active === a.id ? icon('check', 15) : ''}
        </button>`).join('')}
    </div>
    <div class="accent-names">${ACCENTS.map((a) => `<span>${a.name}</span>`).join('')}</div>`;
}

// Liga os swatches dentro de um container. onChange(accentId) é chamado após atualizar o estado.
export function bindAccentSwatches(container, onChange) {
  container.querySelectorAll('[data-accent-val]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.accentVal;
      if (!ACCENTS.some((a) => a.id === id)) return;
      store.state.accent = id;
      applyAppearance();
      sfx.select();
      container.querySelectorAll('[data-accent-val]').forEach((other) => {
        const active = other.dataset.accentVal === id;
        other.classList.toggle('active', active);
        other.setAttribute('aria-pressed', String(active));
        other.innerHTML = active ? icon('check', 15) : '';
      });
      store.touch();
      if (typeof onChange === 'function') onChange(id);
    });
  });
}

// Liga interruptores marcados com [data-toggle-path] (caminho tipo "widgets.enabled" ou "dock.magnify").
export function bindToggles(container, onChange) {
  container.querySelectorAll('input[type="checkbox"][data-toggle]').forEach((input) => {
    input.addEventListener('change', () => {
      const path = input.dataset.toggle.split('.');
      let target = store.state;
      for (let i = 0; i < path.length - 1; i++) {
        if (!target[path[i]] || typeof target[path[i]] !== 'object') target[path[i]] = {};
        target = target[path[i]];
      }
      target[path[path.length - 1]] = input.checked;
      sfx.toggle(input.checked);
      store.touch();
      if (typeof onChange === 'function') onChange(input.dataset.toggle, input.checked, input);
    });
  });
}

export function soundOn() {
  return !store.state || store.state.sounds !== false;
}
