// Três avaliações do grafo de conceitos: só proposições, com o grafo, e transferência (frases
// que não serviram para o afinar). Cada indicador é mostrado à parte.
// node grafo.js                 desenvolvimento, sem e com o grafo
// node grafo.js --transferencia  também o conjunto de transferência
// node grafo.js --ver            mostra as respostas erradas
const { criarAgente } = require('./lib/adaptador');
const TAREFAS = ['associar', 'comparar', 'relacionar', 'contexto'];

async function cenario({ ensinar, perguntas }, comGrafo) {
  const a = await criarAgente(), v = [];
  try {
    await a.lab.noWorker(on => { self.GRAFO_DESLIGADO = !on; }, comGrafo);
    for (const f of ensinar) { const { texto } = await a.perguntar(f); if (/^Não (guardei|percebi)/.test(texto)) v.push({ tarefa: 'ensinar', certa: false, pergunta: f, texto }); }
    for (const [tarefa, tipo, pergunta, sim, nao] of perguntas) {
      const { texto } = await a.perguntar(pergunta), falta = sim.filter(x => !new RegExp(x, 'i').test(texto)), demais = nao.filter(x => new RegExp(x, 'i').test(texto));
      v.push({ tarefa, tipo, pergunta, texto, certa: !falta.length && !demais.length && !!texto, invalida: demais.length > 0 || (tipo !== 'resposta' && /^(Sim|Em princípio, sim)/.test(texto)), falta });
    }
  } finally { await a.fechar(); }
  return v;
}
async function avaliar(conjunto, comGrafo) {
  const v = (await Promise.all(conjunto.map(c => cenario(c, comGrafo)))).flat(), conta = f => { const x = v.filter(f); return `${x.filter(r => r.certa).length}/${x.length}`; };
  return { v, certas: v.filter(r => r.certa).length, resumo: { ...Object.fromEntries(TAREFAS.map(t => [t, conta(r => r.tarefa === t)])), 'abstenções adequadas': conta(r => r.tipo === 'abstencao' || r.tipo === 'segura'), 'inferências inválidas': v.filter(r => r.invalida).length, 'frases por ler': v.filter(r => r.tarefa === 'ensinar').length } };
}
module.exports = { avaliar };
if (require.main === module) (async () => {
  const dados = require('./dados/grafo.json'), ver = process.argv.includes('--ver');
  for (const nome of ['desenvolvimento', ...(process.argv.includes('--transferencia') ? ['transferencia'] : [])]) {
    const [sem, com] = await Promise.all([avaliar(dados[nome], false), avaliar(dados[nome], true)]);
    console.log(nome); console.table({ 'só proposições': sem.resumo, 'com o grafo': com.resumo });
    if (ver) for (const [n, r] of [['sem', sem], ['com', com]]) for (const x of r.v.filter(x => !x.certa)) console.log(`${n} [${x.tarefa}] ${x.pergunta}\n   ${x.texto}`);
  }
})();
