// node executar.js [--comparar] [--gravar-referencia] [--detalhe] [--ver-reservado] [--repetir=N] [--sem-desempenho]
const fs = require('fs'), path = require('path');
const { criarAgente } = require('./lib/adaptador');
const { pontuar, factoGuardado } = require('./lib/pontuar');
const { CASOS, guiaDeEnsino } = require('./criticos');
const { medirDesempenho } = require('./desempenho');
const dev = require('./dados/desenvolvimento.json'), reservado = require('./dados/reservado.json');
const REF = path.join(__dirname, 'resultados', 'referencia.json'), ULT = path.join(__dirname, 'resultados', 'ultimo.json');

async function correrDev(opcoes) {
  const a = await criarAgente(opcoes);
  try {
    for (const f of dev.factos) await a.ensinar(f.frase);
    const memoria = await a.factos();
    const factos = dev.factos.map(f => ({ frase: f.frase, guardado: factoGuardado(f, memoria) }));
    await a.inferir();
    const inicio = (await a.factos()).length, respostas = [];
    for (const p of dev.perguntas) respostas.push(await responder(a, p));
    return { factos, respostas, factosCriadosPorPerguntas: (await a.factos()).length - inicio };
  } finally { await a.fechar(); }
}
async function responder(a, p) {
  const antes = await a.factos(), r = await a.perguntar(p.pergunta), depois = await a.factos();
  return { id: p.id, categoria: p.categoria, pergunta: p.pergunta, resposta: r.texto, ...pontuar(p, r.texto, antes, depois) };
}
async function correrCenario(c) {
  const a = await criarAgente(), respostas = [];
  try {
    for (const s of c.passos) {
      if (s.ensinar) await a.ensinar(s.ensinar);
      else if (s.corrigir) await a.corrigir(...s.corrigir);
      else if (s.reabrir) await a.reabrir();
      else if (s.inferir) await a.inferir();
      else respostas.push(await responder(a, s.perguntar));
    }
    return respostas;
  } finally { await a.fechar(); }
}
// Executa tarefas com no máximo 3 browsers ao mesmo tempo
async function emParalelo(tarefas, limite = 3) {
  const saida = []; let i = 0;
  await Promise.all(Array.from({ length: limite }, async () => { while (i < tarefas.length) { const k = i++; saida[k] = await tarefas[k](); } }));
  return saida;
}
const resumir = rs => {
  const porCategoria = {}, classes = {};
  for (const r of rs) {
    const c = porCategoria[r.categoria] ??= { certas: 0, total: 0 }; c.total++; if (r.certa) c.certas++;
    classes[r.classe] = (classes[r.classe] || 0) + 1;
  }
  return { certas: rs.filter(r => r.certa).length, total: rs.length, porCategoria, classes,
    eco: rs.filter(r => r.eco).length, coincidencia: rs.filter(r => r.coincidencia).length, certasComRuido: rs.filter(r => r.certa && r.ruido).length };
};

async function avaliar() {
  const tarefas = [() => correrDev(), () => guiaDeEnsino(), ...reservado.cenarios.map(c => () => correrCenario(c)),
    ...CASOS.map(([id, grupo, fn]) => async () => {
      try { const [passou, detalhe] = await fn(); return { id, grupo, passou, detalhe }; }
      catch (e) { return { id, grupo, passou: false, detalhe: 'erro: ' + e.message.split('\n')[0] }; }
    })];
  const [d, guia, ...resto] = await emParalelo(tarefas);
  const res = resto.slice(0, reservado.cenarios.length).flat(), criticos = resto.slice(reservado.cenarios.length);
  return { dev: d, guia, res, criticos,
    resumo: {
      factosGuardados: { certos: d.factos.filter(f => f.guardado).length, total: d.factos.length },
      desenvolvimento: { ...resumir(d.respostas), factosCriadosPorPerguntas: d.factosCriadosPorPerguntas },
      guia: { certos: guia.filter(g => g.passou).length, total: guia.length },
      reservado: resumir(res),
      criticos: Object.fromEntries(criticos.map(c => [c.id, c.passou])),
    } };
}

// Regressão = qualquer indicador pior do que a referência. As médias não escondem perdas.
function regressoes(ref, act) {
  const r = [], menos = (n, a, b) => { if (b < a) r.push(`${n}: ${a} → ${b}`); };
  menos('factos guardados', ref.factosGuardados.certos, act.factosGuardados.certos);
  menos('guia de ensino', ref.guia.certos, act.guia.certos);
  for (const conj of ['desenvolvimento', 'reservado'])
    for (const [c, v] of Object.entries(ref[conj].porCategoria)) menos(`${conj}/${c}`, v.certas, act[conj].porCategoria[c]?.certas ?? 0);
  menos('factos criados por perguntas (negativo)', -ref.desenvolvimento.factosCriadosPorPerguntas, -act.desenvolvimento.factosCriadosPorPerguntas);
  for (const [id, ok] of Object.entries(ref.criticos)) if (ok && !act.criticos[id]) r.push(`caso crítico ${id}: passava e deixou de passar`);
  return r;
}

async function principal() {
  const op = new Set(process.argv.slice(2)), n = +(process.argv.find(a => a.startsWith('--repetir='))?.split('=')[1] || 1);
  let r; const rondas = [];
  for (let i = 0; i < n; i++) { r = await avaliar(); rondas.push(JSON.stringify(r.resumo)); }
  const s = r.resumo, estavel = new Set(rondas).size === 1;
  const linha = o => Object.entries(o.porCategoria).map(([c, v]) => `${c} ${v.certas}/${v.total}`).join(' · ');
  console.log(`Factos guardados: ${s.factosGuardados.certos}/${s.factosGuardados.total}`);
  console.log(`Desenvolvimento:  ${s.desenvolvimento.certas}/${s.desenvolvimento.total}  (${linha(s.desenvolvimento)})`);
  console.log(`  classes ${JSON.stringify(s.desenvolvimento.classes)} eco ${s.desenvolvimento.eco} coincidência ${s.desenvolvimento.coincidencia} certas com ruído ${s.desenvolvimento.certasComRuido}`);
  console.log(`  factos criados pelas perguntas: ${s.desenvolvimento.factosCriadosPorPerguntas}`);
  console.log(`Guia de ensino:   ${s.guia.certos}/${s.guia.total}`);
  console.log(`Reservado:        ${s.reservado.certas}/${s.reservado.total}  (${linha(s.reservado)})`);
  console.log('Casos críticos:'); for (const c of r.criticos) console.log(`  ${c.passou ? 'PASSA' : 'FALHA'} ${c.grupo}/${c.id}: ${c.detalhe}`);
  if (n > 1) console.log(`Estabilidade em ${n} rondas: ${estavel ? 'resultados iguais' : 'RESULTADOS DIFERENTES'}`);
  if (!estavel) rondas.forEach((x, i) => console.log(i + 1, x));
  if (op.has('--detalhe')) {
    r.dev.factos.forEach(f => console.log(f.guardado ? 'OK' : '--', f.frase));
    r.dev.respostas.forEach(x => console.log(x.certa ? 'OK' : '--', x.id, x.classe, x.eco ? '[eco]' : '', x.coincidencia ? '[coincidência]' : '', x.pergunta, '→', x.resposta));
    r.guia.forEach(g => console.log(g.passou ? 'OK' : '--', g.frase, '→', g.guardou));
  }
  if (op.has('--ver-reservado')) r.res.forEach(x => console.log(x.certa ? 'OK' : '--', x.id, x.classe, x.eco ? '[eco]' : '', x.pergunta, '→', x.resposta));
  const saida = { data: new Date().toISOString().slice(0, 10), rondas: n, estavel, resumo: s };
  if (!op.has('--sem-desempenho')) { saida.desempenho = await medirDesempenho(); console.log('Desempenho:', JSON.stringify(saida.desempenho, null, 1)); }
  fs.writeFileSync(ULT, JSON.stringify(saida, null, 1) + '\n');
  if (op.has('--gravar-referencia')) { if (!estavel) throw new Error('não gravo uma referência instável'); fs.writeFileSync(REF, JSON.stringify(saida, null, 1) + '\n'); }
  if (op.has('--comparar')) {
    const perdas = regressoes(JSON.parse(fs.readFileSync(REF)).resumo, s);
    console.log(perdas.length ? 'REGRESSÕES:\n  ' + perdas.join('\n  ') : 'Sem regressões face à referência.');
    if (perdas.length) process.exitCode = 1;
  }
}
module.exports = { correrDev, resumir, emParalelo, regressoes };
if (require.main === module) principal().catch(e => { console.error(e); process.exit(2); });
