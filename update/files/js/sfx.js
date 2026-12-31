// Efeitos sonoros sintetizados (Web Audio API) — limpos, macios e discretos.
// Timbres de caixinha de música / kalimba de vidro em registro médio, com
// ataques suaves, caudas curtas e um "ar" leve por delay (sem reverb pesado).
// Volume geral moderado; timbre encorpado e abafado (agudos reduzidos).
// Cada ação tem o seu desenho sonoro próprio.

let ctx = null;
let master = null;
let wetIn = null;
let enabled = true;
let volume = 0.65;
let armed = false; // só cria o AudioContext depois do primeiro gesto do usuário
let lastTick = 0;
let lastClick = 0;
let lastKey = 0;
let selectStep = 0;
let welcomeStep = 0;

const MASTER_SCALE = 0.45;
const NOTES = {
  c3: 130.81, g3: 196.0, a3: 220.0, c4: 261.63, d4: 293.66, e4: 329.63, g4: 392.0, a4: 440.0, b4: 493.88,
  c5: 523.25, d5: 587.33, e5: 659.25, g5: 783.99, a5: 880.0, b5: 987.77,
  c6: 1046.5, d6: 1174.66, e6: 1318.51, g6: 1567.98, a6: 1760.0, b6: 1975.53,
  c7: 2093.0, d7: 2349.32, e7: 2637.02,
};

// Pentatônica maior: qualquer sequência soa doce e "certa".
const TICK_SCALE = [NOTES.a4, NOTES.c5, NOTES.d5, NOTES.e5, NOTES.g5];
const SELECT_SCALE = [NOTES.g5, NOTES.a5, NOTES.c6, NOTES.d6, NOTES.e6, NOTES.g6];
const KEY_SCALE = [NOTES.c5, NOTES.d5, NOTES.e5, NOTES.g5, NOTES.a5, NOTES.c6, NOTES.d6, NOTES.e6, NOTES.g6, NOTES.a6];
const SPARKLE_RATIOS = [1, 1.25, 1.5, 2];

const rnd = (spread = 0.02) => 1 + (Math.random() * 2 - 1) * spread;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function targetMaster() {
  return MASTER_SCALE * Math.pow(clamp(volume, 0, 1), 1.15);
}

function ensure() {
  if (ctx) return ctx;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = targetMaster();

    // Timbre mais abafado: corta o extremo agudo (lowpass baixo), mantém um
    // corpo quente nos médios-graves e comprime menos para render volume.
    const lowcut = ctx.createBiquadFilter();
    lowcut.type = 'highpass';
    lowcut.frequency.value = 75;
    lowcut.Q.value = 0.5;
    const body = ctx.createBiquadFilter();
    body.type = 'lowshelf';
    body.frequency.value = 230;
    body.gain.value = 2.5;
    const soften = ctx.createBiquadFilter();
    soften.type = 'lowpass';
    soften.frequency.value = 2800;
    soften.Q.value = 0.55;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 20;
    comp.ratio.value = 2;
    comp.attack.value = 0.008;
    comp.release.value = 0.24;
    master.connect(lowcut);
    lowcut.connect(body);
    body.connect(soften);
    soften.connect(comp);
    comp.connect(ctx.destination);

    // "Ar" curto: dois delays discretos em paralelo, também filtrados para
    // soar mais fechado/abafado (bem mais limpo que reverb).
    wetIn = ctx.createGain();
    wetIn.gain.value = 0.32;
    [[0.041, 0.55], [0.079, 0.3]].forEach(([time, level]) => {
      const delay = ctx.createDelay(0.5);
      delay.delayTime.value = time;
      const g = ctx.createGain();
      g.gain.value = level;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1700;
      lp.Q.value = 0.45;
      wetIn.connect(delay);
      delay.connect(lp);
      lp.connect(g);
      g.connect(master);
    });
  } catch (err) {
    ctx = null;
    master = null;
    wetIn = null;
  }
  return ctx;
}

export function setSoundEnabled(value) {
  enabled = value !== false;
  if (enabled && armed && ctx && ctx.state === 'suspended') {
    const p = ctx.resume();
    if (p && p.catch) p.catch(() => {});
  }
}

export function setVolume(value) {
  const pct = clamp(Number(value), 0, 100);
  volume = Number.isFinite(pct) ? pct / 100 : 0.65;
  if (master) {
    const target = targetMaster();
    try { master.gain.setTargetAtTime(target, ctx.currentTime, 0.035); } catch (err) { master.gain.value = target; }
  }
}

export function unlock() {
  armed = true;
  const ac = ensure();
  if (ac && ac.state === 'suspended') {
    const p = ac.resume();
    if (p && p.catch) p.catch(() => {});
  }
}

function ready() {
  if (!enabled || !armed) return null;
  const ac = ensure();
  if (!ac) return null;
  if (ac.state === 'suspended') {
    const p = ac.resume();
    if (p && p.catch) p.catch(() => {});
  }
  return ac;
}

function route(node, pan = 0, send = 0.1) {
  if (!ctx || !master) return;
  let last = node;
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(pan, -0.7, 0.7);
    last.connect(p);
    last = p;
  }
  last.connect(master);
  if (send > 0 && wetIn) {
    const s = ctx.createGain();
    s.gain.value = clamp(send, 0, 1);
    last.connect(s);
    s.connect(wetIn);
  }
}

// ------------------------------------------------------------------ vozes

// Kalimba / marimba de vidro: FM leve (índice decai em ~40 ms) + oitava discreta.
// Ataque macio de 3 ms, cauda senoidal pura — nunca áspero nem "metálico".
function mallet(freq, {
  gain = 0.036, delay = 0, dur = 0.2, pan = 0, send = 0.1, tone = 0.55, octave = 0.08,
} = {}) {
  const ac = ready();
  if (!ac) return;
  const t0 = ac.currentTime + Math.max(0, delay);
  const f = Math.max(60, freq);
  try {
    const car = ac.createOscillator();
    car.type = 'sine';
    car.frequency.setValueAtTime(f, t0);
    const mod = ac.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(f * 3, t0);
    const modGain = ac.createGain();
    modGain.gain.setValueAtTime(f * tone * 0.52, t0);
    modGain.gain.exponentialRampToValueAtTime(f * 0.02, t0 + 0.045);
    mod.connect(modGain);
    modGain.connect(car.frequency);

    const env = ac.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0003, gain), t0 + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(0.06, dur));
    car.connect(env);

    let oct = null;
    if (octave > 0) {
      oct = ac.createOscillator();
      oct.type = 'sine';
      oct.frequency.setValueAtTime(f * 2, t0);
      const og = ac.createGain();
      og.gain.setValueAtTime(octave * 0.55, t0);
      og.gain.exponentialRampToValueAtTime(0.01, t0 + Math.max(0.05, dur * 0.55));
      oct.connect(og);
      og.connect(env);
    }
    const out = ac.createGain();
    out.gain.value = 1;
    env.connect(out);
    route(out, pan, send);
    const stopAt = t0 + Math.max(0.06, dur) + 0.06;
    car.start(t0);
    mod.start(t0);
    car.stop(stopAt);
    mod.stop(stopAt);
    if (oct) {
      oct.start(t0);
      oct.stop(stopAt);
    }
  } catch (err) { /* ok */ }
}

// Sininho puro: fundamental + parciais bem discretos, decaimento longo e doce.
function bell(freq, { gain = 0.016, delay = 0, dur = 0.5, pan = 0, send = 0.22, bright = 0.5 } = {}) {
  const ac = ready();
  if (!ac) return;
  const t0 = ac.currentTime + Math.max(0, delay);
  const f = Math.max(80, freq);
  try {
    const out = ac.createGain();
    out.gain.value = 1;
    const partials = [
      [1.0, 1.0, 1.0, 0.007],
      [2.0, 0.085 * bright, 0.52, 0.006],
      [3.0, 0.02 * bright, 0.3, 0.004],
    ];
    partials.forEach(([mult, amp, dec, attack]) => {
      const osc = ac.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f * mult, t0);
      const g = ac.createGain();
      const peak = Math.max(0.0003, gain * amp);
      const d = Math.max(0.08, dur * dec);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
      osc.connect(g);
      g.connect(out);
      osc.start(t0);
      osc.stop(t0 + d + 0.05);
    });
    route(out, pan, send);
  } catch (err) { /* ok */ }
}

// "Bop" limpinho: seno curto deslizando de f0 para f1.
function blip(f0, f1, { gain = 0.03, delay = 0, dur = 0.055, pan = 0, send = 0.06 } = {}) {
  const ac = ready();
  if (!ac) return;
  const t0 = ac.currentTime + Math.max(0, delay);
  try {
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(Math.max(60, f0), t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(60, f1), t0 + dur * 0.9);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0003, gain), t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    route(g, pan, send);
    osc.start(t0);
    osc.stop(t0 + dur + 0.04);
  } catch (err) { /* ok */ }
}

// Sopro filtrado em passa-banda: brisa curtíssima de transição (bem baixinho).
function air(duration = 0.18, { gain = 0.0035, delay = 0, from = 900, to = 2800, q = 0.6, pan = 0, send = 0.08 } = {}) {
  const ac = ready();
  if (!ac) return;
  const t0 = ac.currentTime + Math.max(0, delay);
  try {
    const frames = Math.max(1, Math.floor(ac.sampleRate * duration));
    const buf = ac.createBuffer(1, frames, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < frames; i += 1) {
      const w = i / frames;
      const fade = Math.sin(Math.PI * w);
      data[i] = (Math.random() * 2 - 1) * fade * fade;
    }
    const src = ac.createBufferSource();
    src.buffer = buf;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = q;
    bp.frequency.setValueAtTime(Math.max(80, from), t0);
    try { bp.frequency.exponentialRampToValueAtTime(Math.max(80, to), t0 + duration); } catch (err) { /* ok */ }
    const env = ac.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + Math.min(0.04, duration * 0.35));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(bp);
    bp.connect(env);
    route(env, pan, send);
    src.start(t0);
    src.stop(t0 + duration + 0.03);
  } catch (err) { /* ok */ }
}

// Pad leve e arejado (abertura / boas-vindas): senos macios com ataque lento.
function pad(freq, { gain = 0.018, delay = 0, dur = 0.85, pan = 0, send = 0.22 } = {}) {
  const ac = ready();
  if (!ac) return;
  const t0 = ac.currentTime + Math.max(0, delay);
  try {
    const mk = (mult, g, detune = 0, type = 'sine') => {
      const osc = ac.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq * mult, t0);
      if (detune) osc.detune.setValueAtTime(detune, t0);
      const env = ac.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(Math.max(0.0003, gain * g), t0 + Math.min(0.16, dur * 0.3));
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(env);
      osc.start(t0);
      osc.stop(t0 + dur + 0.08);
      return env;
    };
    const out = ac.createGain();
    out.gain.value = 1;
    mk(1, 1).connect(out);
    mk(2, 0.1, 4).connect(out);
    mk(1, 0.35, -7, 'triangle').connect(out);
    route(out, pan, send);
  } catch (err) { /* ok */ }
}

// Nuvenzinha de sininhos bem baixinhos.
function sparkle(base = NOTES.e6, { delay = 0, gain = 0.007, count = 4, pan = 0 } = {}) {
  const step = 0.045;
  for (let i = 0; i < count; i += 1) {
    const f = base * SPARKLE_RATIOS[i % SPARKLE_RATIOS.length] * rnd(0.008);
    bell(f, {
      gain: gain * (1 - i * 0.08), delay: delay + i * step + Math.random() * 0.014, dur: 0.34,
      pan: clamp(pan + (i % 2 ? 0.22 : -0.22), -0.6, 0.6), send: 0.26, bright: 0.45,
    });
  }
}

// ------------------------------------------------------------------ ações
export const sfx = {
  unlock,
  setVolume,
  setEnabled(value) {
    enabled = value !== false;
    if (enabled && armed && ctx && ctx.state === 'suspended') {
      const p = ctx.resume();
      if (p && p.catch) p.catch(() => {});
    }
  },

  // Passar o mouse / deslizar slider: "tup" de vidro bem discreto, sem ruído.
  tick() {
    const now = performance.now();
    if (now - lastTick < 85) return;
    lastTick = now;
    const f = TICK_SCALE[Math.floor(Math.random() * TICK_SCALE.length)] * rnd(0.012);
    mallet(f, {
      gain: 0.013, dur: 0.07, pan: Math.random() * 0.36 - 0.18, send: 0.06, tone: 0.32, octave: 0.03,
    });
  },
  hover() { this.tick(); },

  // Clique: "bop" redondo + toque curto de kalimba.
  click() {
    const now = performance.now();
    if (now - lastClick < 40) return;
    lastClick = now;
    const r = rnd(0.012);
    blip(600 * r, 420 * r, { gain: 0.026, dur: 0.045, send: 0.05 });
    mallet(NOTES.e5 * r, { gain: 0.034, dur: 0.11, tone: 0.45, send: 0.07, octave: 0.06 });
  },

  // Troca de aba: três toques rápidos subindo (G5 → C6 → E6) + sininho leve.
  tab() {
    const r = rnd(0.006);
    air(0.15, { gain: 0.0028, from: 800 * r, to: 2600 * r, q: 0.55, pan: -0.1, send: 0.08 });
    mallet(NOTES.g5 * r, { gain: 0.028, delay: 0.004, dur: 0.14, pan: -0.16, tone: 0.45, send: 0.08 });
    mallet(NOTES.c6 * r, { gain: 0.03, delay: 0.046, dur: 0.16, pan: -0.02, tone: 0.48, send: 0.1 });
    mallet(NOTES.e6 * r, { gain: 0.026, delay: 0.09, dur: 0.22, pan: 0.14, tone: 0.5, send: 0.12 });
    bell(NOTES.e6 * r, { gain: 0.006, delay: 0.1, dur: 0.36, pan: 0.08, send: 0.24, bright: 0.45 });
  },

  // Interruptor: liga subindo (E5 → A5), desliga descendo (A5 → E5).
  toggle(on) {
    const r = rnd(0.008);
    if (on) {
      mallet(NOTES.e5 * r, { gain: 0.032, dur: 0.15, pan: -0.06, tone: 0.5, send: 0.08 });
      mallet(NOTES.a5 * r, { gain: 0.03, delay: 0.06, dur: 0.2, pan: 0.08, tone: 0.52, send: 0.1 });
      bell(NOTES.a5 * r, { gain: 0.006, delay: 0.07, dur: 0.34, pan: 0.08, send: 0.24, bright: 0.4 });
    } else {
      mallet(NOTES.a5 * r, { gain: 0.026, dur: 0.14, pan: 0.06, tone: 0.42, send: 0.08 });
      mallet(NOTES.e5 * r, { gain: 0.028, delay: 0.06, dur: 0.18, pan: -0.06, tone: 0.4, send: 0.08 });
    }
  },

  // Escolher opção/cartão: nota de kalimba percorrendo a pentatônica.
  select() {
    selectStep = (selectStep + 1 + (Math.random() < 0.22 ? 1 : 0)) % SELECT_SCALE.length;
    const f = SELECT_SCALE[selectStep] * rnd(0.005);
    const pan = Math.random() * 0.28 - 0.14;
    mallet(f, { gain: 0.036, dur: 0.21, pan, tone: 0.5, send: 0.11, octave: 0.09 });
    bell(f, { gain: 0.004, delay: 0.01, dur: 0.3, pan: pan * 0.6, send: 0.22, bright: 0.4 });
  },

  // Aplicar algo: arpejo maior (G5 C6 E6 G6) + sininho no topo.
  apply() {
    air(0.22, { gain: 0.003, from: 700, to: 3000, q: 0.55, pan: -0.06, send: 0.1 });
    const seq = [NOTES.g5, NOTES.c6, NOTES.e6, NOTES.g6];
    seq.forEach((f, i) => mallet(f, {
      gain: 0.034 - i * 0.004, delay: 0.01 + i * 0.056, dur: 0.2 + i * 0.03,
      pan: -0.18 + i * 0.12, tone: 0.5, send: 0.12, octave: 0.08,
    }));
    bell(NOTES.g6, { gain: 0.011, delay: 0.23, dur: 0.52, pan: 0.1, send: 0.26, bright: 0.5 });
    sparkle(NOTES.g6, { delay: 0.27, gain: 0.0045, count: 3, pan: 0.06 });
  },

  // Salvar: dois toques macios (G5 → D6), como fechar um caderninho.
  save() {
    blip(520, 400, { gain: 0.018, dur: 0.04, send: 0.04 });
    mallet(NOTES.g5, { gain: 0.03, delay: 0.006, dur: 0.14, pan: -0.06, tone: 0.45, send: 0.08 });
    mallet(NOTES.d6, { gain: 0.028, delay: 0.075, dur: 0.22, pan: 0.07, tone: 0.48, send: 0.12 });
    bell(NOTES.d6, { gain: 0.005, delay: 0.085, dur: 0.32, pan: 0.04, send: 0.24, bright: 0.4 });
  },

  // Abertura do painel: acorde arejado + sininho e brisa subindo.
  splash() {
    pad(NOTES.c4, { gain: 0.018, dur: 0.9, pan: -0.08, send: 0.24 });
    pad(NOTES.g4, { gain: 0.013, delay: 0.05, dur: 0.85, pan: 0.08, send: 0.24 });
    bell(NOTES.c6, { gain: 0.014, delay: 0.14, dur: 0.55, pan: 0.05, send: 0.28, bright: 0.5 });
    bell(NOTES.g6, { gain: 0.01, delay: 0.25, dur: 0.5, pan: -0.07, send: 0.28, bright: 0.45 });
    air(0.45, { gain: 0.003, from: 650, to: 2800, q: 0.5, send: 0.1 });
  },

  // Boas-vindas: melodia de caixinha de música em compasso ternário.
  welcome() {
    const melodies = [
      [NOTES.c5, NOTES.e5, NOTES.g5, NOTES.e5, NOTES.a5],
      [NOTES.e5, NOTES.g5, NOTES.a5, NOTES.g5, NOTES.c6],
      [NOTES.g5, NOTES.e5, NOTES.g5, NOTES.a5, NOTES.c6],
    ];
    const seq = melodies[welcomeStep % melodies.length];
    welcomeStep += 1;
    const steps = [0, 0.09, 0.18, 0.31, 0.4];
    seq.forEach((f, i) => {
      mallet(f, {
        gain: 0.032 - i * 0.002, delay: 0.04 + steps[i], dur: 0.26 + i * 0.02,
        pan: -0.15 + i * 0.075, tone: 0.5, octave: i < 2 ? 0.1 : 0.05, send: 0.12,
      });
      bell(f, {
        gain: 0.0055 - i * 0.0006, delay: 0.05 + steps[i], dur: 0.38,
        pan: 0.15 - i * 0.065, send: 0.26, bright: 0.42,
      });
    });
    pad(NOTES.c4, { gain: 0.011, delay: 0.04, dur: 0.9, send: 0.2 });
    air(0.42, { gain: 0.0028, from: 800, to: 2800, q: 0.5, send: 0.08 });
    sparkle(NOTES.c6, { delay: 0.44, gain: 0.004, count: 3, pan: 0.06 });
  },

  // Chave ativada: arpejo maior de caixinha de música + brilhos.
  success() {
    const seq = [NOTES.c5, NOTES.e5, NOTES.g5, NOTES.a5, NOTES.c6, NOTES.e6];
    seq.forEach((f, i) => {
      mallet(f, {
        gain: 0.036 - i * 0.003, delay: 0.02 + i * 0.068, dur: 0.24 + i * 0.03,
        pan: -0.22 + i * 0.085, tone: 0.5, octave: i < 3 ? 0.1 : 0.05, send: 0.12,
      });
      if (i >= 2) {
        bell(f, {
          gain: 0.006 - i * 0.0006, delay: 0.03 + i * 0.068, dur: 0.42,
          pan: 0.18 - i * 0.06, send: 0.28, bright: 0.45,
        });
      }
    });
    pad(NOTES.c4, { gain: 0.014, delay: 0.1, dur: 1.0, send: 0.24 });
    pad(NOTES.g4, { gain: 0.009, delay: 0.14, dur: 0.95, send: 0.24 });
    air(0.4, { gain: 0.003, delay: 0.05, from: 750, to: 3200, q: 0.5, send: 0.1 });
    sparkle(NOTES.e6, { delay: 0.46, gain: 0.0055, count: 5, pan: 0.04 });
  },

  // Erro: "bop-bop" macio descendo, sem ruído e sem agudo cortante.
  error() {
    const r = rnd(0.008);
    mallet(NOTES.e5 * r, { gain: 0.04, dur: 0.14, pan: -0.07, tone: 0.35, octave: 0.04, send: 0.06 });
    mallet(NOTES.c5 * r, { gain: 0.038, delay: 0.12, dur: 0.2, pan: 0.07, tone: 0.3, octave: 0.04, send: 0.06 });
    pad(NOTES.c4, { gain: 0.008, delay: 0.02, dur: 0.26, pan: 0, send: 0.08 });
  },

  // Soltar arquivo: "plop" de gota + toque de kalimba.
  drop() {
    const r = rnd(0.018);
    blip(560 * r, 300 * r, { gain: 0.038, dur: 0.08, send: 0.08 });
    mallet(NOTES.g5 * r, { gain: 0.02, delay: 0.012, dur: 0.14, tone: 0.42, send: 0.1 });
  },

  // Digitar a chave: teclinha de kalimba que sobe conforme a posição.
  key(pos = 1) {
    const now = performance.now();
    if (now - lastKey < 20) return;
    lastKey = now;
    const f = KEY_SCALE[Math.abs((pos | 0) - 1) % KEY_SCALE.length] * rnd(0.005);
    mallet(f, { gain: 0.03, dur: 0.09, tone: 0.48, send: 0.08, octave: 0.06 });
  },
  keyDelete() {
    blip(420, 290, { gain: 0.022, dur: 0.045, send: 0.04 });
    mallet(NOTES.d5 * rnd(0.008), { gain: 0.02, dur: 0.075, tone: 0.3, octave: 0.03, send: 0.06 });
  },
  keyReady() {
    mallet(NOTES.g5, { gain: 0.03, dur: 0.15, pan: -0.06, tone: 0.5, send: 0.1 });
    mallet(NOTES.c6, { gain: 0.028, delay: 0.066, dur: 0.2, pan: 0.07, tone: 0.52, send: 0.12 });
    bell(NOTES.c6, { gain: 0.008, delay: 0.08, dur: 0.38, pan: 0.04, send: 0.26, bright: 0.45 });
  },
  paste() {
    air(0.1, { gain: 0.003, from: 1200, to: 3000, q: 0.7, send: 0.06 });
    mallet(NOTES.c5, { gain: 0.026, dur: 0.11, pan: -0.09, tone: 0.42, send: 0.08 });
    mallet(NOTES.e5, { gain: 0.026, delay: 0.042, dur: 0.12, pan: 0.0, tone: 0.45, send: 0.08 });
    mallet(NOTES.g5, { gain: 0.026, delay: 0.084, dur: 0.17, pan: 0.09, tone: 0.48, send: 0.1 });
  },

  // Desbloquear/liberar: quatro notas de vidro subindo (A4 D5 E5 A5) + sininho.
  unlock() {
    const seq = [NOTES.a4, NOTES.d5, NOTES.e5, NOTES.a5];
    seq.forEach((f, i) => mallet(f, {
      gain: 0.032 - i * 0.002, delay: i * 0.065, dur: 0.19 + i * 0.03,
      pan: -0.13 + i * 0.085, tone: 0.5, send: 0.12,
    }));
    bell(NOTES.a5, { gain: 0.008, delay: 0.22, dur: 0.46, pan: 0.05, send: 0.28, bright: 0.45 });
    air(0.28, { gain: 0.003, from: 800, to: 2800, q: 0.5, send: 0.08 });
  },
};
