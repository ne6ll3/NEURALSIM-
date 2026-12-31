// Audita uma cópia da memória: que relação há entre nós, sinapses e proposições, e o que muda
// nas respostas sem o grafo. Só lê o ficheiro.
// node auditoria.js memoria.json [memória anterior, para repetir a conversa sobre ela]
const fs = require('fs');
const { criarAgente } = require('./lib/adaptador');
const VAZIAS = new Set('o a os as um uma de do da em no na que é são e por porque se também não tem possui qual relação entre'.split(' '));
const norm = s => String(s).toLowerCase().replace(/[.?!,]/g, '').replace(/\s+/g, ' ').trim();
const palavras = n => new Set(norm(n.signature.lexical).split(' ').filter(w => w && !VAZIAS.has(w)));
const media = v => v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(3) : null, pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '-';

function estrutura({ nodes: N, synapses: S, episodes: E, propositions: P }) {
  const ditos = new Set(E.map(e => norm(e.input))), doNo = new Map(N.map(n => [n.id, n])), P2 = new Map(N.map(n => [n.id, palavras(n)]));
  const comum = (a, b) => [...P2.get(a)].some(w => P2.get(b).has(w)), termos = P.map(p => [p.subject, p.object].filter(Boolean).map(x => norm(x).replace(/s$/, '')));
  const cobre = n => termos.some(t => t.every(x => norm(n.signature.lexical).includes(x)));
  const vivas = S.filter(s => !s.pruned && doNo.has(s.source) && doNo.has(s.target)), par = vivas.map(s => comum(s.source, s.target));
  let acaso = 0; for (const a of N) for (const b of N) if (a !== b && comum(a.id, b.id)) acaso++;
  const formas = {}; for (const n of N) for (const t of n.signature.psiTokens || []) (formas[t.psi.morphClass] ||= new Set()).add(t.form);
  const sabe = E.filter(e => /^(Sim|Em princípio)/.test(e.response || '')), naoSabe = E.filter(e => /^(Ainda não|Não) (sei|percebi|guardei)/.test(e.response || ''));
  return {
    'nós': N.length, 'nós que são uma mensagem inteira': N.filter(n => ditos.has(norm(n.signature.lexical))).length, 'nós cujo conteúdo já está numa proposição': N.filter(cobre).length,
    'nós activados alguma vez': N.filter(n => n.fireCount > 0).length, 'pesos diferentes entre nós': new Set(N.map(n => n.weight.toFixed(2))).size,
    'proposições': P.length, 'proposições que apontam para um nó': P.filter(p => JSON.stringify(p).includes('"n_')).length,
    'sinapses vivas': vivas.length, 'podadas': S.filter(s => s.pruned).length, 'sinapses que ligam frases com palavras comuns': pct(par.filter(Boolean).length, par.length), 'o mesmo, ao acaso': pct(acaso, N.length * (N.length - 1)),
    'peso médio com palavras comuns': media(vivas.filter((_, i) => par[i]).map(s => s.weight)), 'peso médio sem': media(vivas.filter((_, i) => !par[i]).map(s => s.weight)),
    'palavras por classe': Object.fromEntries(Object.entries(formas).map(([k, v]) => [k, v.size])),
    'confiança da decisão quando sabe / não sabe': [media(sabe.map(e => e.decision.confidence)), media(naoSabe.map(e => e.decision.confidence))],
    'confiança interna quando sabe / não sabe': [media(sabe.map(e => e.metacognition.confidence)), media(naoSabe.map(e => e.metacognition.confidence))],
  };
}
// As mesmas mensagens, com o grafo e sem ele
async function semGrafo(antes, mensagens) {
  const correr = async sem => {
    const a = await criarAgente(), v = [], limpar = () => a.lab.noWorker(() => { brain.nodes.clear(); brain.synapses.clear(); });
    try {
      await a.lab.abrirComMemoria({ ...antes, ...(sem ? { nodes: [], synapses: [] } : {}) });
      for (const m of mensagens) { if (sem) await limpar(); v.push((await a.perguntar(m)).texto); }
      return v;
    } finally { await a.fechar(); }
  };
  const [com, sem] = await Promise.all([correr(false), correr(true)]);
  return { com, diferentes: mensagens.map((m, i) => [m, com[i], sem[i]]).filter(x => x[1] !== x[2]) };
}
module.exports = { estrutura, semGrafo };
if (require.main === module) (async () => {
  const [depois, antes] = process.argv.slice(2).map(f => JSON.parse(fs.readFileSync(f)).tabelas);
  console.log(estrutura(depois));
  const a = await criarAgente();
  try { await a.lab.abrirComMemoria(depois); console.log('grafo de conceitos', await a.lab.noWorker(() => ({ ...Conceitos.resumo(), 'referências por acertar': Conceitos.verificar().length }))); } finally { await a.fechar(); }
  if (!antes) return;
  const ultimo = Math.max(...antes.episodes.map(e => e.timestamp)), novos = depois.episodes.filter(e => e.timestamp > ultimo);
  const r = await semGrafo(antes, novos.map(e => e.input));
  console.log(`${novos.length} mensagens repetidas: ${r.com.filter((x, i) => x === novos[i].response).length} com a resposta que ficou gravada, ${r.diferentes.length} mudam sem o grafo`);
  r.diferentes.forEach(x => console.log(`"${x[0]}"\n  com: ${x[1]}\n  sem: ${x[2]}`));
})();
