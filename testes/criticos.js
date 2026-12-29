// Casos críticos do diagnóstico: cada um devolve { id, grupo, passou, detalhe }.
// Grupos: integridade, raciocinio, consistencia, persistencia, carga
const { criarAgente } = require('./lib/adaptador');
const { tem, factoGuardado } = require('./lib/pontuar');
const dev = require('./dados/desenvolvimento.json'), guia = require('./dados/guia.json');

const sobre = (fs, s, o) => fs.filter(f => tem(f.sujeito, s) && f.objecto && tem(f.objecto, o));
const activa = f => !f.contestado && f.confianca >= 0.3 && f.estado === 'active';

async function com(fn, opcoes) { const a = await criarAgente(opcoes); try { return await fn(a); } finally { await a.fechar(); } }
const inferencia = (premissas, sujeito, objecto, ciclos = 1) => com(async a => {
  for (const p of premissas) await a.ensinarEstruturado(p);
  for (let i = 0; i < ciclos; i++) await a.inferir();
  return sobre(await a.factos(), sujeito, objecto).filter(f => f.origem === 'inferred');
});
const descrever = fs => fs.map(f => `${f.sujeito} ${f.polaridade < 0 ? 'NÃO ' : ''}${f.relacao} ${f.objecto}`).join('; ') || 'nada';

const CASOS = [
  ['perguntas_nao_ensinam', 'integridade', () => com(async a => {
    for (const p of dev.perguntas) await a.perguntar(p.pergunta);
    const n = (await a.factos()).length;
    return [n === 0, `${n} factos criados por ${dev.perguntas.length} perguntas, sem nada ensinado`];
  })],
  ['heranca_nao_troca_relacao', 'raciocinio', async () => {
    const r = (await inferencia([['cão', 'IS', 'animal'], ['animal', 'HAS', 'pele']], 'cão', 'pele')).filter(f => f.relacao === 'IS');
    return [r.length === 0, descrever(r)];
  }],
  ['negacao_do_antecedente', 'raciocinio', async () => {
    const r = await inferencia([['tubarão', 'IS', 'mamífero', -1], ['mamífero', 'IS', 'vertebrado']], 'tubarão', 'vertebrado');
    return [r.length === 0, descrever(r)];
  }],
  ['inferencia_respeita_ensinado', 'raciocinio', async () => {
    const r = await inferencia([['x1', 'IS', 'x2'], ['x2', 'IS', 'x3'], ['x1', 'IS', 'x3', -1]], 'x1', 'x3', 1);
    return [r.length === 0, descrever(r)];
  }],
  ['inferencia_nao_duplica', 'raciocinio', async () => {
    const r = await inferencia([['x1', 'IS', 'x2'], ['x2', 'IS', 'x3'], ['x1', 'IS', 'x3', -1]], 'x1', 'x3', 5);
    return [r.length <= 1, `${r.length} cópias após 5 ciclos`];
  }],
  ['inferencia_guarda_premissas', 'raciocinio', async () => {
    const r = await inferencia([['chuva', 'CAUSES', 'humidade'], ['humidade', 'CAUSES', 'bolor']], 'chuva', 'bolor');
    return [r.length === 1 && r[0].derivadoDe?.length === 2, descrever(r)];
  }],
  ['correccao_por_negacao', 'integridade', () => com(async a => {
    await a.ensinar('O sol é um planeta.'); await a.corrigir('O sol é um planeta', 'O sol não é um planeta');
    const r = sobre(await a.factos(), 'sol', 'planeta').filter(f => f.polaridade < 0 && activa(f));
    return [r.length === 1, descrever(sobre(await a.factos(), 'sol', 'planeta'))];
  })],
  ['correccao_invalida_dependentes', 'consistencia', () => com(async a => {
    await a.ensinar('O fogo causa luz.'); await a.ensinar('A luz causa calor.'); await a.inferir();
    const antes = sobre(await a.factos(), 'fogo', 'calor').filter(activa).length;
    await a.corrigir('O fogo causa luz', 'O fogo causa som');
    const depois = sobre(await a.factos(), 'fogo', 'calor').filter(activa).length;
    return [antes === 1 && depois === 0, `conclusão dependente activa: antes ${antes}, depois ${depois}`];
  })],
  ['contradicao_nao_silencia', 'consistencia', () => com(async a => {
    await a.ensinar('A água é fria.', 'perceive'); await a.ensinar('A água não é fria.', 'perceive');
    let mudas = 0, frustracao = 0;
    for (const f of ['O sol é uma estrela.', 'A lua é um satélite.', 'O mar é azul.']) {
      await a.lab.pagina.waitForTimeout(600); // o bloqueio actual tem um intervalo de 500 ms
      const r = await a.ensinar(f, 'perceive'); if (!r.texto) mudas++; frustracao = r.frustracao;
    }
    return [mudas === 0 && frustracao < 0.5, `${mudas} de 3 frases independentes sem resposta; frustração ${(frustracao ?? 0).toFixed(2)}`];
  })],
  ['factos_sobrevivem', 'persistencia', () => com(async a => {
    await a.ensinar('O fogo causa calor.'); await a.ensinar('A água é um líquido.');
    await a.corrigir('A água é um líquido', 'A água é um vapor'); await a.ensinar('O calor causa vapor.'); await a.inferir();
    const foto = async () => (await a.factos()).map(f => JSON.stringify(f)).sort().join('\n');
    const antes = await foto(); await a.reabrir(); const depois = await foto();
    return [antes === depois && antes !== '', `${antes.split('\n').length} registos comparados campo a campo`];
  })],
  ['associacoes_sobrevivem', 'persistencia', () => com(async a => {
    const pesos = () => a.lab.noWorker(() => [...brain.synapses.values()].filter(s => !s.pruned).map(s => +s.weight.toFixed(3)));
    await a.lab.noWorker(() => {
      const n = [['aa', 10], ['bb', 200]].map(([lexical, theta]) => brain.createNode({ lexical, psi: { r: .5, theta, z: 0 } }));
      brain.hebbianConnect(n[0].id, n[1].id, .1); self.__par = n.map(x => x.id);
    });
    await a.lab.pagina.waitForTimeout(500);
    await a.lab.noWorker(() => brain.hebbianConnect(...self.__par, .8));
    const antes = await pesos(); await a.reabrir(); const depois = await pesos();
    return [antes[0] === depois[0], `peso ${antes[0]} antes, ${depois[0]} depois de reabrir`];
  })],
  ['estado_interno_sobrevive', 'persistencia', () => com(async a => {
    const ler = () => a.lab.noWorker(() => Metacognition.confidence);
    await a.lab.noWorker(() => { Metacognition.update({ confidence: 0.3 }); });
    const antes = await ler(); await a.reabrir(); const depois = await ler();
    return [Math.abs(antes - depois) < 0.05, `confiança ${antes.toFixed(2)} antes, ${depois.toFixed(2)} depois`];
  })],
  ['decaimento_sem_dupla_contagem', 'persistencia', () => com(async a => {
    // O peso após 15 s não pode depender de quantas vezes o decaimento foi verificado
    const medir = passos => a.lab.noWorker(passos => {
      const D = Date.now; let t = D(); Date.now = () => t;
      try {
        brain.activationHistory = Array(20).fill({ activations: null });
        const a = 'a' + passos, b = 'b' + passos; brain.hebbianConnect(a, b, .8);
        for (let i = 0; i < passos; i++) { t += 15000 / passos; brain.memoryManager.applyAdaptiveDecay(); }
        return brain.synapses.get(a + '→' + b).weight;
      } finally { Date.now = D; }
    }, passos);
    const um = await medir(1), dez = await medir(10);
    return [Math.abs(um - dez) < 0.02, `15 s: ${um.toFixed(3)} com 1 verificação, ${dez.toFixed(3)} com 10`];
  })],
  ['repeticao_nao_e_evidencia', 'consistencia', () => com(async a => {
    const c = async () => sobre(await a.factos(), 'fogo', 'calor')[0]?.confianca ?? 0;
    await a.ensinar('O fogo causa calor.'); const uma = await c();
    for (let i = 0; i < 4; i++) await a.ensinar('O fogo causa calor.');
    const cinco = await c();
    // Partir de 100% com uma só fonte também falha: não sobra margem para distinguir evidência
    return [uma > 0 && uma < 0.999 && cinco <= uma + 1e-6, `confiança ${uma.toFixed(2)} após 1 vez, ${cinco.toFixed(2)} após 5 repetições da mesma fonte`];
  })],
  ['falha_de_patch_nao_deixa_agente_a_meio', 'carga', () => com(async a => {
    // O painel diz que corre só o núcleo: ou isso é verdade, ou é um agente meio carregado
    const avisou = await a.lab.pagina.evaluate(() => logBuffer.some(l => l.level === 'error' || l.level === 'warn'));
    const m = await a.lab.noWorker(() => [typeof PropositionStore, typeof CommandParser].map(t => t !== 'undefined'));
    return [avisou && m[0] === m[1], `aviso: ${avisou ? 'sim' : 'não'}; proposições ${m[0] ? 'carregadas' : 'ausentes'}, comandos ${m[1] ? 'carregados' : 'ausentes'}`];
  }, { substituir: { 'aio-patch-quantity.js': 'throw new Error("falha simulada")' } })],
];

async function guiaDeEnsino(opcoes) {
  return com(async a => {
    const linhas = [];
    for (const ex of guia.exemplos) {
      const antes = new Set((await a.factos()).map(f => f.id)); await a.ensinar(ex.frase);
      const todos = await a.factos(), novos = todos.filter(f => !antes.has(f.id));
      let ok = ex.factos.every(x => factoGuardado(x, todos));
      if (ex.proibido && todos.some(f => ex.proibido.some(p => tem(f.objecto, p)))) ok = false;
      if (ex.contexto && !novos.some(f => tem(f.contexto, ex.contexto))) ok = false;
      linhas.push({ frase: ex.frase, passou: ok, guardou: descrever(novos) });
    }
    return linhas;
  }, opcoes);
}
module.exports = { CASOS, guiaDeEnsino };
