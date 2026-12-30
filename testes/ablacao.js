// Desliga um patch de cada vez e mede o que muda no conjunto de desenvolvimento e no guia.
// Serve para saber que módulos têm efeito mensurável, sem apagar nada.
const fs = require('fs'), path = require('path');
const { correrDev, resumir, emParalelo } = require('./executar'), { guiaDeEnsino } = require('./criticos');
const { criarAgente } = require('./lib/adaptador');
// O léxico, o intérprete e o raciocínio ficam de fora: sem eles o "propositions" não funciona e o Lab entra em modo seguro
const PATCHES = ['context', 'semanticwalker', 'semantic-depth', 'orchestration', 'propositions', 'entityframe', 'quantity', 'commands', 'patternlayer', 'import', 'reconciliation', 'antipattern', 'backup'].map(n => `aio-patch-${n}.js`);

// Comandos que o conjunto de perguntas não exercita
const COMANDOS = ['/mean:"gato" is "felino" strength=0.9', '/why:"fogo"', '/walk:"calor"', '/reconcile:"fogo"', '/patterns:review', '/synaptic:review', '/antipattern:stats', '/oppose:"fogo" "gelo"'];
async function correrComandos(opcoes) {
  const a = await criarAgente(opcoes), v = [];
  try {
    for (const f of ['O fogo causa calor.', 'A água é um líquido.', 'Duas moléculas de água causam gelo.']) await a.ensinar(f);
    for (const c of COMANDOS) v.push((await a.perguntar(c)).texto);
    v.push(await a.lab.noWorker(() => typeof PropositionStore === 'undefined' ? '' : JSON.stringify(PropositionStore.all(0).map(p => p.quantity || null))));
    return v;
  } finally { await a.fechar(); }
}

async function medir(substituir) {
  const opcoes = { substituir }, d = await correrDev(opcoes), g = await guiaDeEnsino(opcoes), comandos = await correrComandos(opcoes);
  return { factos: d.factos.filter(f => f.guardado).length, certas: resumir(d.respostas).certas, criados: d.factosCriadosPorPerguntas,
    guia: g.filter(x => x.passou).length, respostas: d.respostas.map(r => r.resposta), comandos };
}
(async () => {
  const [base, ...rs] = await emParalelo([{}, ...PATCHES.map(p => ({ [p]: '// desligado pela ablação' }))].map(s => () => medir(s).catch(e => ({ erro: e.message.split('\n')[0] }))));
  if (base.comandos) base.comandos.forEach((x, i) => console.log(COMANDOS[i] || 'quantidade', '→', x.slice(0, 160).replace(/\n/g, ' ')));
  const mostrar = (nome, r) => r.erro ? { nome, erro: r.erro } : { nome, factos: r.factos, certas: r.certas, criados: r.criados, guia: r.guia,
    respostasDiferentes: r.respostas.filter((x, i) => x !== base.respostas[i]).length,
    comandosAfectados: r.comandos.map((x, i) => x !== base.comandos[i] ? (COMANDOS[i]?.split(':')[0] || 'quantidade') : null).filter(Boolean).join(' ') };
  const tabela = [mostrar('(todos ligados)', base), ...PATCHES.map((p, i) => mostrar(p, rs[i]))];
  console.table(tabela);
  fs.writeFileSync(path.join(__dirname, 'resultados', 'ablacao.json'), JSON.stringify(tabela, null, 1) + '\n');
})();
