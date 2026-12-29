// Muda a velocidade sem mudar o tom (técnica WSOLA): recorta a música em janelas curtas e as
// cola com outro espaçamento, escolhendo o encaixe que melhor continua o som anterior.
// O encaixe é calculado na soma das faixas e repetido em todas, para elas não saírem de sincronia.
onmessage = ({ data: { canais, velocidade, pedido } }) => {
  const N = 2048, SALTO = N / 2, BUSCA = 600, PASSO = 4;
  const total = canais[0].length;
  const saidaTotal = Math.floor(total / velocidade);
  const saida = canais.map(() => new Float32Array(saidaTotal + N));

  const reduzida = new Float32Array(Math.ceil((total + 2 * N) / PASSO));
  for (let i = 0; i < Math.floor(total / PASSO); i++) {
    let soma = 0;
    for (const c of canais) for (let j = 0; j < PASSO; j++) soma += c[i * PASSO + j];
    reduzida[i] = soma;
  }
  const janela = new Float32Array(N);
  for (let i = 0; i < N; i++) janela[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);

  const tam = SALTO / PASSO, alcance = BUSCA / PASSO;
  let anterior = 0;
  const quadros = Math.ceil(saidaTotal / SALTO);
  for (let k = 0; k < quadros; k++) {
    const alvo = Math.round(k * SALTO * velocidade);
    let pos = alvo;
    if (k > 0) {
      const ref = Math.round((anterior + SALTO) / PASSO), centro = Math.round(alvo / PASSO);
      let melhor = -Infinity;
      for (let d = -alcance; d <= alcance; d++) {
        const p = centro + d;
        if (p < 0) continue;
        let cruz = 0, energia = 1e-6;
        for (let i = 0; i < tam; i += 2) {
          const x = reduzida[p + i] || 0;
          cruz += x * (reduzida[ref + i] || 0);
          energia += x * x;
        }
        const nota = cruz / Math.sqrt(energia);
        if (nota > melhor) { melhor = nota; pos = p * PASSO; }
      }
    }
    anterior = pos;
    const base = k * SALTO;
    const fim = Math.min(N, total - pos);
    for (let c = 0; c < canais.length; c++) {
      const e = canais[c], s = saida[c];
      for (let i = 0; i < fim; i++) s[base + i] += e[pos + i] * (k === 0 && i < SALTO ? 1 : janela[i]);
    }
  }
  const pronta = saida.map((s) => s.slice(0, saidaTotal));
  postMessage({ canais: pronta, pedido }, pronta.map((s) => s.buffer));
};
