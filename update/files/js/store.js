// Estado global do painel (carregado do Python em app.bootstrap).
import { call } from './api.js';

export const store = {
  ready: false,
  app: null,
  state: null,
  license: null,
  system: null,
  wallpapers: { items: [], categories: [], fits: [] },
  wallpapersById: new Map(),
  library: { items: [], dir: '', count: 0, total_size: 0 },
  libraryById: new Map(),
  page: 'home',
  _saveTimer: null,
  _saving: false,
  _pendingSave: false,

  hydrate(boot) {
    this.app = boot.app || {};
    this.state = boot.state || {};
    this.wallpapers = boot.wallpapers || { items: [], categories: [], fits: [] };
    this.wallpapersById = new Map((this.wallpapers.items || []).map((w) => [w.id, w]));
    if (boot.library) this.setLibrary(boot.library);
    else if (!this.library) this.setLibrary({ items: [] });
    this.system = boot.system || null;
    this.license = boot.license || { activated: true, free: true };
    this.ready = true;
  },

  setLibrary(lib) {
    const data = lib || {};
    const items = (data.items || []).map((it) => ({
      ...it,
      kind: 'image',
      library: true,
      url: it.url || `/__data/library/${it.file}`,
    }));
    this.library = {
      ...(this.library || {}),
      ...data,
      items,
      count: items.length,
    };
    this.libraryById = new Map(items.map((it) => [it.id, it]));
  },

  // Todos os wallpapers visíveis para o painel: galeria inclusa + biblioteca local.
  allWallpapers() {
    return [...((this.wallpapers && this.wallpapers.items) || []), ...((this.library && this.library.items) || [])];
  },

  wallpaper(id) {
    const wanted = id || (this.state && this.state.current_wallpaper);
    if (wanted && this.libraryById.has(wanted)) return this.libraryById.get(wanted);
    if (wanted && this.wallpapersById.has(wanted)) return this.wallpapersById.get(wanted);
    return (this.wallpapers.items || [])[0] || null;
  },

  currentWallpaper() {
    return this.wallpaper(this.state && this.state.current_wallpaper);
  },

  wallpaperUrl(id) {
    const wp = this.wallpaper(id);
    return wp ? wp.url : '';
  },

  defaultDock() {
    return {
      enabled: false, style: 'vidro', icon_size: 44, grow: 20, bg_opacity: 85, magnify: true, show_labels: false, active_only: false,
      autohide: false, overlay_taskbar: true, hide_taskbar: false, show_recent: true, center_taskbar: false,
      pinned: ['inicio', 'explorar', 'personalizar', 'otimizacao', 'ajustes', 'arquivos'],
    };
  },

  defaultWidgetPositions() {
    return {
      clock: { x: 0.06, y: 0.12 }, date: { x: 0.06, y: 0.34 }, calendar: { x: 0.76, y: 0.10 },
      note: { x: 0.06, y: 0.68 }, system: { x: 0.72, y: 0.68 },
    };
  },

  // Agenda a gravação do estado (debounce). O backend valida e grava atomicamente.
  touch(options = {}) {
    const { immediate = false } = options;
    if (!this.state) return Promise.resolve();
    clearTimeout(this._saveTimer);
    if (immediate) return this.flush();
    this._saveTimer = setTimeout(() => {
      this.flush();
    }, 420);
    return Promise.resolve();
  },

  async flush() {
    if (!this.state) return;
    if (this._saving) {
      this._pendingSave = true;
      return;
    }
    this._saving = true;
    clearTimeout(this._saveTimer);
    try {
      const res = await call('state.save', { state: this.state });
      if (res && res.ok && res.state) {
        this.state.created_at = res.state.created_at;
        this.state.updated_at = res.state.updated_at;
        window.dispatchEvent(new CustomEvent('clean:saved'));
      }
    } catch (err) {
      window.dispatchEvent(new CustomEvent('clean:save-error', { detail: { message: err.message } }));
    } finally {
      this._saving = false;
      if (this._pendingSave) {
        this._pendingSave = false;
        this.touch();
      }
    }
  },
};

export function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024 * 1024) return (n / (1024 * 1024 * 1024)).toFixed(1).replace('.', ',') + ' GB';
  if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB';
  if (n >= 1024) return Math.round(n / 1024) + ' KB';
  return n + ' B';
}

export function formatDateBR(iso, withTime = true) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    const opts = withTime
      ? { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }
      : { timeZone: 'America/Sao_Paulo', dateStyle: 'long' };
    return d.toLocaleString('pt-BR', opts);
  } catch (err) {
    return d.toLocaleString('pt-BR');
  }
}

export function formatUptime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}min`;
  return `${m}min`;
}

export function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}
