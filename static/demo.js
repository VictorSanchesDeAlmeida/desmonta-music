// Música de demonstração, criada por código: já nasce em quatro faixas.
const TAXA = 44100, BPM = 104, T = 60 / BPM, COMPASSOS = 16;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const ACORDES = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Lá m, Fá, Dó, Sol

function nota(ctx, destino, { tipo = "sawtooth", freq, inicio, dura, vol, ataque = 0.01, solta = 0.08, corte }) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = tipo; o.frequency.value = freq;
  g.gain.setValueAtTime(0, inicio);
  g.gain.linearRampToValueAtTime(vol, inicio + ataque);
  g.gain.setValueAtTime(vol, Math.max(inicio + ataque, inicio + dura - solta));
  g.gain.linearRampToValueAtTime(0, inicio + dura);
  let fim = g;
  if (corte) { fim = ctx.createBiquadFilter(); fim.type = "lowpass"; fim.frequency.value = corte; g.connect(fim); }
  o.connect(g); fim.connect(destino);
  o.start(inicio); o.stop(inicio + dura + 0.05);
  return o;
}

const FAIXAS = {
  vocals(ctx) { // melodia com timbre de "ah"
    const entrada = ctx.createGain(), saida = ctx.createGain();
    saida.gain.value = 1.5; saida.connect(ctx.destination);
    for (const [f, q, v] of [[750, 7, 1], [1200, 9, 0.6], [2600, 10, 0.25]]) {
      const b = ctx.createBiquadFilter(), g = ctx.createGain();
      b.type = "bandpass"; b.frequency.value = f; b.Q.value = q; g.gain.value = v;
      entrada.connect(b).connect(g).connect(saida);
    }
    const frase = [[0, 69, 1.5], [1.5, 72, 0.5], [2, 76, 1.5], [4, 77, 1], [5, 76, 1], [6, 72, 1.5], [8, 74, 1.5], [9.5, 76, 0.5], [10, 72, 2], [12.5, 71, 0.5], [13, 74, 1], [14, 71, 1.5]];
    for (let c = 4; c < COMPASSOS; c += 4) for (const [b, m, d] of frase) {
      const o = nota(ctx, entrada, { freq: hz(m), inicio: (c * 4 + b) * T, dura: d * T * 0.95, vol: 0.5, ataque: 0.05, solta: 0.1 });
      const l = ctx.createOscillator(), lg = ctx.createGain();
      l.frequency.value = 5.5; lg.gain.value = hz(m) * 0.012; l.connect(lg).connect(o.frequency);
      l.start((c * 4 + b) * T); l.stop((c * 4 + b + d) * T);
    }
  },
  drums(ctx) {
    const ruido = ctx.createBuffer(1, TAXA, TAXA), r = ruido.getChannelData(0);
    let s = 1; for (let i = 0; i < TAXA; i++) { s = (s * 16807) % 2147483647; r[i] = (s / 1073741824) - 1; }
    const chiado = (t, dura, vol, corte) => {
      const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      n.buffer = ruido; f.type = "highpass"; f.frequency.value = corte;
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dura);
      n.connect(f).connect(g).connect(ctx.destination); n.start(t, 0, dura);
    };
    const bumbo = (t) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
      g.gain.setValueAtTime(0.75, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.4);
    };
    for (let b = 0; b < COMPASSOS * 4; b++) {
      const t = b * T;
      if (b % 4 === 0 || b % 4 === 2) bumbo(t);
      if (b % 4 === 2) bumbo(t + T / 2);
      if (b % 2) chiado(t, 0.18, 0.4, 1400);
      chiado(t, 0.05, 0.14, 7000); chiado(t + T / 2, 0.09, 0.1, 7000);
    }
  },
  bass(ctx) {
    for (let c = 0; c < COMPASSOS; c++) {
      const raiz = ACORDES[c % 4][0] - 24;
      [[0, 0, 0.9], [1.5, 0, 0.4], [2, 7, 0.9], [3, 12, 0.45], [3.5, 7, 0.45]].forEach(([b, i, d]) =>
        nota(ctx, ctx.destination, { freq: hz(raiz + i), inicio: (c * 4 + b) * T, dura: d * T, vol: 0.4, corte: 620 }));
    }
  },
  other(ctx) {
    for (let c = 0; c < COMPASSOS; c++) {
      const ac = ACORDES[c % 4];
      for (const m of ac) nota(ctx, ctx.destination, { tipo: "triangle", freq: hz(m), inicio: c * 4 * T, dura: 4 * T, vol: 0.09, ataque: 0.2, solta: 0.3 });
      for (let i = 0; i < 8; i++) nota(ctx, ctx.destination, { tipo: "square", freq: hz(ac[i % 3] + 12), inicio: (c * 4 + i / 2) * T, dura: T * 0.3, vol: 0.06, corte: 2400 });
    }
  },
};

export async function criarDemo() {
  const faixas = {};
  for (const [nome, montar] of Object.entries(FAIXAS)) {
    const ctx = new OfflineAudioContext(2, Math.ceil(COMPASSOS * 4 * T * TAXA), TAXA);
    montar(ctx);
    faixas[nome] = await ctx.startRendering();
  }
  return faixas;
}
