import { criarDemo } from "./demo.js";

const TAXA = 44100;
const FAIXAS = [
  { id: "vocals", nome: "Voz", img: "voz", cor: "--voz" },
  { id: "drums", nome: "Bateria", img: "bateria", cor: "--bateria" },
  { id: "bass", nome: "Baixo", img: "baixo", cor: "--baixo" },
  { id: "other", nome: "Outros", img: "outros", cor: "--outros" },
];
const $ = (id) => document.getElementById(id);
const semMovimento = matchMedia("(prefers-reduced-motion: reduce)");
const minutos = (t) => { const s = Math.floor(t + 0.05); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

function tela(id) {
  for (const t of ["inicio", "espera", "mesa"]) $(t).hidden = t !== id;
  scrollTo(0, 0);
}
let relogioAviso;
function avisar(texto) {
  $("aviso").textContent = texto; $("aviso").hidden = false;
  clearTimeout(relogioAviso); relogioAviso = setTimeout(() => ($("aviso").hidden = true), 6000);
}

/* ---------- Tocador ---------- */
const ctx = new AudioContext({ sampleRate: TAXA });
const mestre = ctx.createDynamicsCompressor(); // segura picos quando o volume passa do original
mestre.threshold.value = -2; mestre.knee.value = 0; mestre.ratio.value = 20; mestre.attack.value = 0.002;
mestre.connect(ctx.destination);
for (const f of FAIXAS) {
  f.ganho = ctx.createGain(); f.medidor = ctx.createAnalyser(); f.medidor.fftSize = 1024;
  f.ganho.connect(f.medidor).connect(mestre);
  f.volume = 1; f.muda = false; f.so = false; f.nivel = 0;
}
const som = { duracao: 0, vel: 1, pos: 0, tocando: false, desde: 0, a: null, b: null, titulo: "", versao: 0 };
const temTrecho = () => som.a !== null && som.b !== null;

function posicao() {
  if (!som.tocando) return som.pos;
  const p = som.pos + Math.max(0, ctx.currentTime - som.desde) * som.vel;
  if (temTrecho() && p >= som.b) return som.a + ((p - som.a) % (som.b - som.a));
  return Math.min(p, som.duracao);
}
function parar() {
  som.pos = posicao(); som.tocando = false;
  for (const f of FAIXAS) { f.fonte?.stop(); f.fonte = null; }
  botaoTocar();
}
async function tocar() {
  if (!FAIXAS[0].atual) return;
  await ctx.resume();
  if (som.tocando) parar();
  if (temTrecho() && (som.pos < som.a || som.pos >= som.b)) som.pos = som.a;
  if (som.pos >= som.duracao - 0.05) som.pos = 0;
  som.desde = ctx.currentTime + 0.03;
  for (const f of FAIXAS) {
    f.fonte = ctx.createBufferSource(); f.fonte.buffer = f.atual;
    if (temTrecho()) { f.fonte.loop = true; f.fonte.loopStart = som.a / som.vel; f.fonte.loopEnd = som.b / som.vel; }
    f.fonte.connect(f.ganho);
    f.fonte.start(som.desde, som.pos / som.vel);
  }
  som.tocando = true; botaoTocar();
}
function irPara(p) {
  const estava = som.tocando;
  if (estava) parar();
  som.pos = Math.max(0, Math.min(p, som.duracao - 0.01));
  if (estava) tocar();
}
function botaoTocar() {
  $("tocar").setAttribute("aria-label", som.tocando ? "Pausar" : "Tocar");
  $("tocar-icone").setAttribute("d", som.tocando ? "M6 4h4v16H6zM14 4h4v16h-4z" : "M7 4v16l13-8z");
}
const audivel = (f) => !f.muda && (!FAIXAS.some((x) => x.so) || f.so);
function mixar() {
  for (const f of FAIXAS) {
    f.ganho.gain.setTargetAtTime(audivel(f) ? f.volume : 0, ctx.currentTime, 0.012);
    f.el.classList.toggle("muda", !audivel(f));
    f.btMuda.setAttribute("aria-pressed", f.muda); f.btSo.setAttribute("aria-pressed", f.so);
  }
}

/* ---------- Velocidade ---------- */
const VELS = [0.5, 0.6, 0.7, 0.8, 0.9, 1];
let operario = null;
for (const v of VELS) {
  const b = document.createElement("button");
  b.textContent = `${v * 100}%`; b.dataset.v = v; b.onclick = () => mudarVelocidade(v);
  $("velocidades").append(b);
}
function marcarVel(v) { for (const b of $("velocidades").children) b.setAttribute("aria-pressed", +b.dataset.v === v); }
function aplicarVel(buffers, v) {
  const estava = som.tocando; if (estava) parar();
  FAIXAS.forEach((f, i) => (f.atual = buffers[i])); som.vel = v; marcarVel(v);
  if (estava) tocar();
}
function mudarVelocidade(v) {
  operario?.terminate(); operario = null;
  if (v === 1) return aplicarVel(FAIXAS.map((f) => f.original), 1);
  if (v === som.vel) return marcarVel(v);
  marcarVel(v); avisar("Ajustando a velocidade sem mudar o tom…");
  const pedido = som.versao;
  operario = new Worker("/static/velocidade.js");
  operario.onmessage = ({ data }) => {
    operario.terminate(); operario = null;
    if (data.pedido !== som.versao) return;
    $("aviso").hidden = true;
    aplicarVel(FAIXAS.map((_, i) => {
      const buf = new AudioBuffer({ numberOfChannels: 2, length: data.canais[0].length, sampleRate: TAXA });
      buf.copyToChannel(data.canais[2 * i], 0); buf.copyToChannel(data.canais[2 * i + 1], 1);
      return buf;
    }), v);
  };
  operario.onerror = () => { operario = null; marcarVel(som.vel); avisar("Não consegui mudar a velocidade desta música."); };
  operario.postMessage({ canais: FAIXAS.flatMap((f) => [f.original.getChannelData(0), f.original.getChannelData(1)]), velocidade: v, pedido });
}

/* ---------- Faixas na tela ---------- */
FAIXAS.forEach((f, i) => {
  const el = document.createElement("section");
  el.className = "faixa"; el.style.setProperty("--cor", `var(${f.cor})`); el.setAttribute("aria-label", f.nome);
  el.innerHTML = `<div class="icone"><img src="/static/img/${f.img}.webp" alt=""></div>
    <div class="ctl"><h2>${f.nome}</h2><div><button class="m">${f.id === "vocals" ? "Eu canto" : "Eu toco"}</button><button class="s">Ouvir só</button></div></div>
    <div class="onda"><canvas></canvas></div>
    <label>Volume<input type="range" min="0" max="1.5" step="0.01" value="1"></label>`;
  f.el = el; f.canvas = el.querySelector("canvas"); f.icone = el.querySelector("img");
  f.btMuda = el.querySelector(".m"); f.btSo = el.querySelector(".s"); f.barra = el.querySelector("input");
  f.btMuda.title = `Tira a faixa da música (tecla ${i + 1})`; f.btSo.title = "Deixa só esta faixa";
  f.btMuda.onclick = () => { f.muda = !f.muda; if (f.muda) f.so = false; mixar(); };
  f.btSo.onclick = () => { f.so = !f.so; if (f.so) f.muda = false; mixar(); };
  f.barra.oninput = () => { f.volume = +f.barra.value; mixar(); };
  f.canvas.onclick = (e) => irPara((e.offsetX / f.canvas.clientWidth) * som.duracao);
  $("agulha").before(el);
});

function calcularPicos(buf, n) {
  const e = buf.getChannelData(0), d = buf.getChannelData(1), passo = buf.length / n, p = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = 0;
    const fim = Math.min(buf.length, Math.floor((i + 1) * passo)), pulo = Math.max(1, Math.floor(passo / 400));
    for (let j = Math.floor(i * passo); j < fim; j += pulo) m = Math.max(m, Math.abs(e[j]), Math.abs(d[j]));
    p[i] = m;
  }
  return p;
}
function preparar(canvas) {
  const r = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * r; canvas.height = h * r;
  const g = canvas.getContext("2d"); g.scale(r, r);
  return [g, w, h];
}
function desenhar() {
  if ($("mesa").hidden || !som.duracao) return;
  const teto = Math.max(0.05, ...FAIXAS.map((f) => f.pico));
  for (const f of FAIXAS) {
    const [g, w, h] = preparar(f.canvas);
    const n = Math.floor(w / 5), p = calcularPicos(f.original, Math.max(1, n));
    g.fillStyle = "#15131c";
    for (let i = 0; i < n; i++) {
      const a = Math.max(3, Math.sqrt(p[i] / teto) * h * 0.8);
      g.beginPath(); g.roundRect(i * 5, (h - a) / 2, 3, a, 1.5); g.fill();
    }
  }
  const [g, w, h] = preparar($("regua"));
  g.fillStyle = "#15131c"; g.font = "500 12px Poppins"; g.fillRect(0, h - 2, w, 2);
  const passo = [5, 10, 15, 30, 60, 120].find((s) => (s / som.duracao) * w >= 56) ?? 300;
  for (let s = 0; s < som.duracao; s += passo) {
    const x = (s / som.duracao) * w; g.fillRect(x, h - 11, 2, 11);
    if (x < w - 34) g.fillText(minutos(s), x + 5, h - 9);
  }
  mostrarTrecho();
}
new ResizeObserver(() => requestAnimationFrame(desenhar)).observe($("faixas"));

function eixo() { return [$("regua").offsetLeft, $("regua").clientWidth]; }
function mostrarTrecho() {
  const t = $("trecho"); t.hidden = !temTrecho(); $("limpa").disabled = som.a === null && som.b === null;
  $("marca-a").setAttribute("aria-pressed", som.a !== null); $("marca-b").setAttribute("aria-pressed", som.b !== null);
  if (t.hidden) return;
  const [x, w] = eixo();
  t.style.left = `${x + (som.a / som.duracao) * w}px`; t.style.width = `${((som.b - som.a) / som.duracao) * w}px`;
}
function marcar(a, b) {
  if (a !== null && b !== null) {
    if (b < a) [a, b] = [b, a];
    if (b - a < 0.3) return avisar("Escolha um trecho um pouco maior.");
  }
  const estava = som.tocando; if (estava) parar();
  som.a = a; som.b = b; mostrarTrecho();
  if (estava) tocar();
}
$("marca-a").onclick = () => { const p = posicao(); marcar(p, som.b !== null && som.b > p ? som.b : null); };
$("marca-b").onclick = () => marcar(som.a ?? 0, posicao());
$("limpa").onclick = () => marcar(null, null);

let arrasto = null;
const tempoEm = (e) => { const r = $("regua").getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * som.duracao; };
$("regua").onpointerdown = (e) => { arrasto = { x: e.clientX, t: tempoEm(e) }; $("regua").setPointerCapture(e.pointerId); };
$("regua").onpointermove = (e) => {
  if (!arrasto || Math.abs(e.clientX - arrasto.x) < 5) return;
  const t = tempoEm(e), [x, w] = eixo(), a = Math.min(t, arrasto.t), b = Math.max(t, arrasto.t);
  $("trecho").hidden = false;
  $("trecho").style.left = `${x + (a / som.duracao) * w}px`; $("trecho").style.width = `${((b - a) / som.duracao) * w}px`;
};
$("regua").onpointerup = (e) => {
  if (!arrasto) return;
  const { x, t } = arrasto; arrasto = null;
  if (Math.abs(e.clientX - x) < 5) irPara(t); else { marcar(t, tempoEm(e)); mostrarTrecho(); }
};
$("regua").onpointercancel = () => { arrasto = null; mostrarTrecho(); };

const amostras = new Float32Array(1024);
function quadro() {
  requestAnimationFrame(quadro);
  if ($("mesa").hidden || !som.duracao) return;
  const p = posicao();
  if (som.tocando && !temTrecho() && p >= som.duracao) { parar(); som.pos = 0; }
  const [x, w] = eixo();
  $("agulha").style.transform = `translateX(${x + (p / som.duracao) * w}px)`;
  $("tempo").textContent = `${minutos(p)} / ${minutos(som.duracao)}`;
  for (const f of FAIXAS) {
    f.medidor.getFloatTimeDomainData(amostras);
    let s = 0; for (const v of amostras) s += v * v;
    const alvo = som.tocando ? Math.min(1, (Math.sqrt(s / 1024) / f.pico) * 2.2) : 0;
    f.nivel = Math.max(alvo, f.nivel * 0.86);
    f.icone.style.transform = semMovimento.matches ? "" : `scale(${1 + f.nivel * 0.16}) rotate(${f.nivel * 5}deg)`;
  }
}
quadro();

function abrir(faixas, titulo) {
  som.tocando && parar();
  operario?.terminate(); operario = null;
  Object.assign(som, { versao: som.versao + 1, vel: 1, pos: 0, a: null, b: null, titulo, duracao: faixas.vocals.duration });
  for (const f of FAIXAS) {
    f.original = f.atual = faixas[f.id];
    f.pico = Math.max(0.02, ...calcularPicos(f.original, 400));
    f.volume = 1; f.barra.value = 1; f.muda = f.so = false;
  }
  $("titulo").textContent = titulo; marcarVel(1); mixar(); tela("mesa"); desenhar();
}

/* ---------- Baixar a mixagem ---------- */
function paraWav(buf) {
  const e = buf.getChannelData(0), d = buf.getChannelData(1), n = buf.length;
  let pico = 1; for (let i = 0; i < n; i++) pico = Math.max(pico, Math.abs(e[i]), Math.abs(d[i]));
  const v = new DataView(new ArrayBuffer(44 + n * 4)), txt = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  txt(0, "RIFF"); v.setUint32(4, 36 + n * 4, true); txt(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, TAXA, true); v.setUint32(28, TAXA * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); txt(36, "data"); v.setUint32(40, n * 4, true);
  for (let i = 0, o = 44; i < n; i++, o += 4) { v.setInt16(o, (e[i] / pico) * 32767, true); v.setInt16(o + 2, (d[i] / pico) * 32767, true); }
  return new Blob([v], { type: "audio/wav" });
}
$("exportar").onclick = async () => {
  const ligadas = FAIXAS.filter((f) => audivel(f) && f.volume > 0);
  if (!ligadas.length) return avisar("Todas as faixas estão desligadas.");
  const bt = $("exportar"); bt.disabled = true; bt.textContent = "Preparando…";
  try {
    const off = new OfflineAudioContext(2, FAIXAS[0].atual.length, TAXA);
    for (const f of ligadas) {
      const s = off.createBufferSource(), g = off.createGain();
      s.buffer = f.atual; g.gain.value = f.volume; s.connect(g).connect(off.destination); s.start();
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(paraWav(await off.startRendering()));
    const partes = ligadas.length === 4 ? "mixagem" : ligadas.map((f) => f.nome.toLowerCase()).join("+");
    a.download = `${som.titulo} (${partes}${som.vel < 1 ? `, ${Math.round(som.vel * 100)}%` : ""}).wav`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } catch { avisar("Não consegui preparar o arquivo."); }
  bt.disabled = false; bt.textContent = "Baixar esta mixagem";
};

/* ---------- Início, envio e biblioteca ---------- */
function esperar(titulo, detalhe = "", pct = null) {
  $("espera").classList.remove("erro"); $("voltar-erro").hidden = true; $("barra").hidden = false;
  $("etapa").textContent = titulo; $("detalhe").textContent = detalhe;
  if (pct === null) $("barra").removeAttribute("value"); else $("barra").value = pct;
  tela("espera");
}
function falhar(texto) {
  tela("espera"); $("espera").classList.add("erro"); $("barra").hidden = true;
  $("etapa").textContent = "Não deu certo"; $("detalhe").textContent = texto; $("voltar-erro").hidden = false;
}
const DICAS = {
  fila: ["Na fila", "Outra música está sendo separada."],
  carregando: ["Preparando o modelo", "Na primeira vez ele é baixado (cerca de 2 GB na Rápida, 4 GB nas outras) e pode demorar. O andamento aparece no terminal."],
  separando: ["Desmontando a música", "Separando voz, bateria, baixo e outros instrumentos."],
};
async function separar(arquivo) {
  esperar("Lendo a música");
  let buf;
  try { buf = await new OfflineAudioContext(2, 1, TAXA).decodeAudioData(await arquivo.arrayBuffer()); }
  catch { return falhar("Não consegui abrir este arquivo. Use MP3, WAV, FLAC, M4A ou OGG."); }
  const e = buf.getChannelData(0), d = buf.numberOfChannels > 1 ? buf.getChannelData(1) : e;
  const dados = new Float32Array(buf.length * 2);
  for (let i = 0; i < buf.length; i++) { dados[2 * i] = e[i]; dados[2 * i + 1] = d[i]; }
  const nome = arquivo.name.replace(/\.[^.]+$/, ""), modo = document.querySelector("[name=modo]:checked").value;
  try {
    const r = await (await fetch(`/api/separar?${new URLSearchParams({ nome, modo })}`, { method: "POST", body: dados })).json();
    if (r.erro) return falhar(r.erro);
    for (;;) {
      const t = await (await fetch(`/api/tarefas/${r.id}`)).json();
      if (t.erro) return falhar(t.erro);
      if (t.etapa === "pronto") break;
      esperar(...DICAS[t.etapa], t.etapa === "separando" ? t.progresso : null);
      await new Promise((ok) => setTimeout(ok, 500));
    }
    await abrirSalva(r.id, nome);
  } catch { falhar("Perdi a conexão com o Desmonta. Confira se o app.py ainda está rodando no terminal."); }
}
async function abrirSalva(id, nome) {
  esperar("Abrindo as faixas");
  const faixas = {};
  await Promise.all(FAIXAS.map(async (f) => {
    const r = await fetch(`/musicas/${id}/${f.id}.wav`);
    if (!r.ok) throw new Error("faixa");
    faixas[f.id] = await ctx.decodeAudioData(await r.arrayBuffer());
  }));
  abrir(faixas, nome);
}
const MODOS = { rapido: "Rápida", melhor: "Melhor", maxima: "Máxima" };
async function biblioteca() {
  let musicas = [];
  try { musicas = await (await fetch("/api/musicas")).json(); } catch { /* sem servidor */ }
  $("biblioteca").hidden = !musicas.length;
  $("lista").replaceChildren(...musicas.map((m) => {
    const li = document.createElement("li"), abre = document.createElement("button"), apaga = document.createElement("button");
    const b = document.createElement("b"), s = document.createElement("small");
    b.textContent = m.nome; s.textContent = `${minutos(m.duracao)}, separação ${MODOS[m.modo] ?? m.modo}`;
    abre.className = "abrir"; abre.append(b, s);
    abre.onclick = () => abrirSalva(m.id, m.nome).catch(() => falhar("Não consegui abrir esta música."));
    apaga.textContent = "Apagar"; apaga.setAttribute("aria-label", `Apagar ${m.nome}`);
    apaga.onclick = async () => {
      if (!confirm(`Apagar as faixas de "${m.nome}"? O arquivo original não é afetado.`)) return;
      await fetch(`/api/musicas/${m.id}`, { method: "DELETE" }); biblioteca();
    };
    li.append(abre, apaga); return li;
  }));
}
function voltar() { if (som.tocando) parar(); tela("inicio"); biblioteca(); }
$("voltar").onclick = $("voltar-erro").onclick = voltar;
$("arquivo").onchange = (e) => { const a = e.target.files[0]; e.target.value = ""; if (a) separar(a); };
$("demo").onclick = async () => { esperar("Criando a demonstração"); abrir(await criarDemo(), "Demonstração"); };
$("tocar").onclick = () => (som.tocando ? parar() : tocar());
addEventListener("dragover", (e) => { e.preventDefault(); $("solta").classList.add("sobre"); });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) $("solta").classList.remove("sobre"); });
addEventListener("drop", (e) => {
  e.preventDefault(); $("solta").classList.remove("sobre");
  if ($("espera").hidden && e.dataTransfer.files[0]) { if (som.tocando) parar(); separar(e.dataTransfer.files[0]); }
});
addEventListener("keydown", (e) => {
  if ($("mesa").hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  const emBarra = e.target.type === "range";
  if (e.code === "Space" && e.target.tagName !== "BUTTON") { e.preventDefault(); $("tocar").click(); }
  else if (e.key === "ArrowLeft" && !emBarra) irPara(posicao() - 5);
  else if (e.key === "ArrowRight" && !emBarra) irPara(posicao() + 5);
  else if (/^[1-4]$/.test(e.key)) FAIXAS[e.key - 1].btMuda.click();
});
biblioteca();
