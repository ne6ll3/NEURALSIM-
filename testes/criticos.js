// Casos críticos do diagnóstico: cada um devolve { id, grupo, passou, detalhe }.
// Grupos: integridade, raciocinio, consistencia, persistencia, carga, interface
const { criarAgente } = require('./lib/adaptador');
const { tem, factoGuardado } = require('./lib/pontuar');
const raciocinio = require('./raciocinio');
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
    const r = await inferencia([['gato', 'CATEGORY', 'felino'], ['felino', 'CATEGORY', 'mamífero']], 'gato', 'mamífero');
    return [r.length === 1 && r[0].derivadoDe?.length === 2, descrever(r)];
  }],
  ['correccao_por_negacao', 'integridade', () => com(async a => {
    await a.ensinar('O sol é um planeta.'); await a.corrigir('O sol é um planeta', 'O sol não é um planeta');
    const r = sobre(await a.factos(), 'sol', 'planeta').filter(f => f.polaridade < 0 && activa(f));
    return [r.length === 1, descrever(sobre(await a.factos(), 'sol', 'planeta'))];
  })],
  ['correccao_invalida_dependentes', 'consistencia', () => com(async a => {
    await a.ensinar('O cobre é um metal.'); await a.ensinar('Os metais são materiais.'); await a.inferir();
    const antes = sobre(await a.factos(), 'cobre', 'materia').filter(activa).length;
    await a.corrigir('O cobre é um metal', 'O cobre é um gás');
    const depois = sobre(await a.factos(), 'cobre', 'materia').filter(activa).length;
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
        for (let i = 0; i < passos; i++) { t += 15000 / passos; brain.cycle += 150 / passos; brain.memoryManager.applyAdaptiveDecay(); }
        return brain.synapses.get(a + '→' + b).weight;
      } finally { Date.now = D; }
    }, passos);
    const um = await medir(1), dez = await medir(10);
    return [Math.abs(um - dez) < 0.02 && um < 0.75, `150 ciclos em 15 s: ${um.toFixed(3)} com 1 verificação, ${dez.toFixed(3)} com 10`];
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

  // ── Acrescentados na fase 1 ──────────────────────────────────────────────
  ['perguntas_sem_ponto_e_hipoteses', 'integridade', () => com(async a => {
    for (const f of ['O que causa o fogo', 'Será que o gato é um peixe', 'Quem é o Pedro', 'O fogo causa frio? Diz-me.']) await a.perguntar(f);
    const criados = (await a.factos()).length;
    await a.ensinar('Talvez o gato seja lento.'); await a.ensinar('Talvez o rato é um felino.'); await a.ensinar('O felino tem garras.'); await a.inferir();
    const h = sobre(await a.factos(), 'rato', 'felino')[0];
    const concluiu = sobre(await a.factos(), 'rato', 'garras').length;
    await a.perguntar('/confirmar:"O rato é um felino"');
    const depois = sobre(await a.factos(), 'rato', 'felino').filter(activa).length;
    return [criados === 0 && h?.situacao === 'pendente' && concluiu === 0 && depois === 1,
      `${criados} factos de perguntas; hipótese ${h?.situacao}; ${concluiu} conclusões dela; confirmada ${depois}`];
  })],
  ['contradicao_preserva_e_suspende', 'consistencia', () => com(async a => {
    for (const f of ['O melro é uma ave.', 'As aves são animais.', 'O sal é um mineral.']) await a.ensinar(f);
    await a.inferir();
    const antes = sobre(await a.factos(), 'melro', 'anima').filter(activa).length;
    const unica = sobre(await a.factos(), 'melro', 'ave')[0].confianca; // nenhuma das versões pesa mais, e ambas menos do que sem oposição
    const r = await a.ensinar('O melro não é uma ave.');
    await a.reabrir(); await a.inferir();
    const fs = await a.factos(), par = sobre(fs, 'melro', 'ave');
    const suspensa = sobre(fs, 'melro', 'anima').every(f => f.situacao === 'pendente');
    const outro = (await a.perguntar('O que é o sal?')).texto;
    await a.corrigir('O melro não é uma ave', 'O melro é uma ave');
    const volta = sobre(await a.factos(), 'melro', 'anima').filter(activa).length;
    const ok = antes === 1 && /contradi/i.test(r.texto) && par.length === 2 && par.every(f => f.situacao === 'contestado' && f.confianca === par[0].confianca && f.confianca < unica) &&
      suspensa && /mineral/.test(outro) && volta === 1;
    return [ok, `${par.length} versões guardadas (${par.map(f => f.situacao)}); dependente suspensa: ${suspensa}; outro tema: "${outro}"; recuperada após esclarecer: ${volta}`];
  })],
  ['ensinado_vence_inferido', 'consistencia', () => com(async a => {
    await a.ensinar('O melro é uma ave.'); await a.ensinar('A ave tem penas.'); await a.inferir();
    await a.ensinar('O melro não tem penas.'); await a.inferir();
    const fs = sobre(await a.factos(), 'melro', 'penas');
    return [fs.filter(activa).length === 1 && fs.find(activa).polaridade === -1, fs.map(f => `${f.polaridade} ${f.origem} ${f.situacao}`).join('; ')];
  })],
  ['correccao_so_toca_no_indicado', 'integridade', () => com(async a => {
    await a.ensinar('O gato é um animal.'); await a.ensinar('O gato tem bigodes.');
    await a.corrigir('O gato é um réptil', 'O gato é um felino');
    const r1 = (await a.factos()).filter(activa).length;
    await a.corrigir('O gato é um animal', 'xpto');
    const r2 = (await a.factos()).filter(activa).length;
    return [r1 === 3 && r2 === 3, `factos activos: ${r1} depois de corrigir algo inexistente, ${r2} depois de uma correcção ilegível`];
  })],
  ['ausencia_nao_apaga_associacoes', 'persistencia', () => com(async a => {
    const w = await a.lab.noWorker(() => {
      const D = Date.now; brain.activationHistory = Array(20).fill({ activations: null }); brain.hebbianConnect('a', 'b', .8);
      try { const t = D() + 30 * 864e5; Date.now = () => t; brain.memoryManager.applyAdaptiveDecay(); } finally { Date.now = D; }
      return brain.synapses.get('a→b').weight;
    });
    return [w === 0.8, `peso ${w} depois de 30 dias sem uso (era 0.8)`];
  })],
  ['quarentena_de_memoria_antiga', 'integridade', () => com(async a => {
    const antiga = require('./dados/memoria-antiga.json').tabelas;
    await a.lab.abrirComMemoria(antiga); await a.lab.pagina.waitForTimeout(400);
    const nomes = fs => fs.map(f => `${f.sujeito} ${f.polaridade < 0 ? 'não ' : ''}${f.relacao} ${f.objecto}`).sort();
    const mas = fs => fs.filter(f => /^quarentena/.test(f.motivo || ''));
    const f1 = await a.factos(), q = nomes(mas(f1));
    const esperado = ['carro HAS asas', 'causa CAUSES inundações', 'cão IS pele', 'fogo CAUSES evaporação', 'fogo CAUSES frio', 'pardal HAS asas',
      'tubarão não IS vertebrado', 'x1 IS x3', 'x1 IS x3'];
    const copias = await a.lab.noWorker(async () => (await MemoryBackup.listar()).map(c => [c.total, MemoryBackup.verificar(c)]));
    await a.reabrir();
    const f2 = await a.factos(), total = Object.values(antiga).reduce((n, t) => n + t.length, 0);
    const n2 = await a.lab.noWorker(async () => (await MemoryBackup.listar()).length);
    const ok = JSON.stringify(q) === JSON.stringify(esperado) && f1.length === antiga.propositions.length && f2.length === f1.length &&
      JSON.stringify(nomes(mas(f2))) === JSON.stringify(q) && copias.length === 1 && copias[0][0] === total && copias[0][1] === null && n2 === 1;
    return [ok, `${f1.length} registos, ${q.length} em quarentena, 0 apagados, cópia prévia com ${copias[0]?.[0]} registos (${q.join('; ')})`];
  })],
  ['copia_reposta_e_igual', 'persistencia', () => com(async a => {
    for (const f of ['O fogo causa calor.', 'O sal é um mineral.', 'A lua é um satélite.']) await a.ensinar(f);
    const ler = () => a.lab.noWorker(async () => JSON.stringify((await MemoryBackup.criar('teste')).tabelas.propositions));
    const boa = await a.lab.noWorker(() => MemoryBackup.criar('teste')), antes = await ler();
    await a.corrigir('O sal é um mineral', 'O sal é um metal'); await a.ensinar('A lua é um planeta.');
    const mudada = await ler();
    const repor = c => a.lab.noWorker(c => MemoryBackup.repor(c), c);
    const adulterada = JSON.parse(JSON.stringify(boa)); adulterada.tabelas.propositions[0].object = 'gelo';
    const recusada = await repor(adulterada), intacta = await ler() === mudada;
    const r = await repor(boa); await a.reabrir();
    const igual = await ler() === antes;
    // O reset apaga a memória activa, mas deixa uma cópia
    await a.lab.pagina.evaluate(() => worker.postMessage({ command: 'reset' })); await a.lab.pagina.waitForTimeout(1500); await a.reabrir();
    const vazia = (await a.factos()).length, copias = await a.lab.noWorker(async () => (await MemoryBackup.listar()).at(-1).motivo);
    return [!recusada.ok && intacta && r.ok && igual && mudada !== antes && vazia === 0 && copias === 'antes do reset',
      `adulterada recusada: ${!recusada.ok}; memória intacta: ${intacta}; reposta igual: ${igual}; após reset ${vazia} factos e cópia "${copias}"`];
  })],
  ['modo_seguro_nao_toca_nos_factos', 'carga', async () => {
    const substituir = {};
    return com(async a => {
      await a.ensinar('O fogo causa calor.'); await a.lab.pagina.waitForTimeout(300);
      substituir['aio-patch-commands.js'] = 'throw new Error("falha simulada")'; await a.reabrir();
      await a.perguntar('O fogo causa calor.');
      const semMemoria = (await a.factos()).length; delete substituir['aio-patch-commands.js']; await a.reabrir();
      const n = (await a.factos()).filter(activa).length;
      return [semMemoria === 0 && n === 1, `${semMemoria} factos acessíveis em modo seguro, ${n} depois de recuperar`];
    }, { substituir });
  }],

  // ── Acrescentados na fase 2 ──────────────────────────────────────────────
  ['quem_faz_o_que_a_quem', 'integridade', () => com(async a => {
    await a.ensinar('O gato come o peixe.'); await a.ensinar('O peixe come a alga.'); await a.ensinar('O rato é comido pelo gato.');
    await a.reabrir();
    const fs = await a.factos(), t = async p => (await a.perguntar(p)).texto;
    const gato = await t('O que comem os gatos?'), inverso = await t('O peixe come o gato?'), duas = await t('Quem come o peixe?');
    const ok = fs.length === 3 && sobre(fs, 'peixe', 'gato').length === 0 && sobre(fs, 'gato', 'rato').length === 1 &&
      /peixe/.test(gato) && /rato/.test(gato) && !/alga/.test(gato) && /^Não sei/.test(inverso) && /duas maneiras/.test(duas);
    return [ok, `"${gato}" | "${inverso}" | "${duas}"`];
  })],
  ['desconhecidas_preservadas', 'integridade', () => com(async a => {
    const r = await a.ensinar('O zork come blins.'); const antes = (await a.factos()).length;
    const v = await a.ensinar('O zork glorfa o peixe.'); await a.reabrir();
    const fs = await a.factos();
    return [antes === 1 && fs.length === 1 && fs[0].sujeito === 'zork' && fs[0].objecto === 'blins' && /não conheço/.test(r.texto) && /glorfa/.test(v.texto),
      `${descrever(fs)}; "${r.texto}"; "${v.texto}"`];
  })],
  ['ambiguidade_pergunta_e_nao_guarda', 'integridade', () => com(async a => {
    const r = [];
    for (const f of ['Come o gato o peixe.', 'O gato viu o rato. Ele fugiu.', 'Isto é importante.', 'O gato que ri é feliz.', 'Conta-me uma história']) r.push((await a.ensinar(f)).texto);
    const n = (await a.factos()).length;
    return [n === 0 && /1\).*2\)/.test(r[0]) && /1\).*2\)/.test(r[1]) && r.every(t => /não guardei/i.test(t)), `${n} factos guardados; "${r[0]}"`];
  })],
  ['caso_particular_nao_e_regra', 'raciocinio', () => com(async a => {
    for (const f of ['Alguns gatos são felpudos.', 'O felpudo é um animal quente.', 'O meu cão é preto.', 'Na água, o sal é invisível.', 'O invisível é um mistério.', 'O rei era um tirano.', 'O tirano é um homem.']) await a.ensinar(f);
    await a.inferir();
    const fs = await a.factos(), inf = fs.filter(f => f.origem === 'inferred');
    const r = await a.ensinar('Nem todos os gatos são felpudos.');
    return [fs.length === 7 && inf.length === 0 && !/contradi/i.test(r.texto) && !fs.some(f => f.sujeito === 'cão'), `${fs.length} factos, conclusões: ${descrever(inf)}; "alguns" e "nem todos": ${/contradi/i.test(r.texto) ? 'contradição' : 'compatíveis'}`];
  })],
  ['memoria_anterior_continua_legivel', 'persistencia', () => com(async a => {
    // Factos gravados pela fase 1: sem superfície, com "qualifier" e com nomes como ENTITY_PERSON_x
    const base = { predicate: 'é', relation: 'IS', relationLabel: 'é', polarity: 1, confidence: 1, source: 'taught', cycle: 1, createdAt: 1, fireCount: 0, lastUsed: 1, verified: true,
      derivedFrom: null, state: 'active', context: null, qualifier: null, epistemic: 'ensinado', quarantined: false, history: [] };
    const antigos = [{ ...base, id: 'p_1_1', subject: 'ENTITY_PERSON_pedro', object: 'professor' }, { ...base, id: 'p_2_1', subject: 'gatos', relation: 'HAS', relationLabel: 'tem', object: 'bigodes' }];
    await a.lab.abrirComMemoria({ propositions: antigos }); await a.lab.pagina.waitForTimeout(300);
    const r1 = (await a.perguntar('Quem é o Pedro?')).texto, r2 = (await a.perguntar('O que tem o gato?')).texto;
    await a.ensinar('O Pedro é professor.'); const n = (await a.factos()).length, c = (await a.ensinar('O gato não tem bigodes.')).texto;
    return [/Pedro.*professor/.test(r1) && /bigodes/.test(r2) && n === 2 && /contradi/i.test(c), `"${r1}" "${r2}"; repetir não duplica: ${n} factos; negar é detectado: ${/contradi/i.test(c)}`];
  })],

  // ── Acrescentados na fase 3 ──────────────────────────────────────────────
  ...raciocinio.lotes.map(n => [n, 'raciocinio', () => raciocinio.correrLote(n)]),
  ['excepcao_retira_conclusao_guardada', 'raciocinio', () => com(async a => {
    for (const f of ['O kiwi é uma ave.', 'As aves têm penas.', 'O Kako é um kiwi.', 'O Kako é uma ave.']) await a.ensinar(f);
    await a.inferir(); const antes = sobre(await a.factos(), 'kako', 'penas').filter(activa).length;
    await a.ensinar('O kiwi não tem penas.'); await a.inferir(); await a.reabrir();
    const fs = sobre(await a.factos(), 'kako', 'penas'), r = (await a.perguntar('O Kako tem penas?')).texto;
    return [antes === 1 && !fs.some(f => activa(f) && f.polaridade === 1 && f.situacao === 'inferido') && /^Em princípio, não:/.test(r) && /kiwi/.test(r), `antes ${antes}; depois: ${fs.map(f => `${f.polaridade} ${f.situacao}`)}; "${r}"`];
  })],
  ['confianca_vem_de_fontes_e_nao_do_uso', 'consistencia', () => com(async a => {
    const c = async () => sobre(await a.factos(), 'sal', 'mineral')[0].confianca, v = [];
    const importar = fonte => a.lab.noWorker(async source => { await CurriculumImport.run({ source, propositions: [{ subject: 'sal', relation: 'IS', object: 'mineral' }] }, 1); }, fonte);
    await a.ensinar('O sal é um mineral.'); v.push(await c());
    for (let i = 0; i < 5; i++) { await a.perguntar('O sal é um mineral?'); await a.ensinar('O sal é um mineral.'); } v.push(await c());
    await importar(undefined); v.push(await c());             // sem origem indicada, não é prova independente
    await importar('manual'); v.push(await c()); await importar('manual'); v.push(await c());
    await a.reabrir(); v.push(await c());
    return [v[0] === v[1] && v[1] === v[2] && v[3] > v[2] && v[3] === v[4] && v[4] === v[5] && v[5] < 1, `uma vez ${v[0]}; 5 perguntas e 5 repetições ${v[1]}; ficheiro sem origem ${v[2]}; outra fonte ${v[3]}; a mesma outra vez ${v[4]}; ao reabrir ${v[5]}`];
  })],
  ...['conversa-pedro', 'conversa-pedro-2', 'conversa-pedro-3', 'conversa-pedro-4', 'conversa-pedro-5', 'conversa-pedro-6', 'transferencia-2'].map((f, n) => [f === 'transferencia-2' ? 'frases_de_transferencia_2' : 'conversa_do_pedro' + (n ? '_' + (n + 1) : ''), 'raciocinio', () => com(async a => {
    const mal = [], { linhas } = require(`./dados/${f}.json`);
    for (const [i, [frase, padroes]] of linhas.entries()) {
      if (n && i === [0, 11, 23, 17, 20, 12, 18][n]) await a.reabrir();                       // a regra ensinada tem de sobreviver
      const { texto } = await a.perguntar(frase); await a.inferir();
      if ((/^Não guardei/.test(texto) && !padroes.includes('^Não guardei')) || !texto || !padroes.every(p => new RegExp(p).test(texto))) mal.push(`"${frase}" → "${texto}"`);
    }
    return [mal.length === 0, `${linhas.length - mal.length}/${linhas.length} respostas${mal.map(m => '; ' + m).join('')}`];
  })]),
  ['grafo_de_conceitos_coincide_com_as_proposicoes', 'integridade', () => com(async a => {
    // Cada passo muda as proposições por um caminho diferente; o grafo tem de acompanhar todos
    const mal = [], ver = async passo => {
      const r = await a.lab.noWorker(() => ({ mal: Conceitos.verificar(), nos: PropositionStore.todas().filter(p => p.state !== 'archived').map(p => [p.id, Conceitos.nosDe(p.id).length]), antigos: brain.nodes.size, resumo: JSON.stringify(Conceitos.resumo()) }));
      if (r.mal.length) mal.push(`${passo}: ${r.mal.slice(0, 3)}`); if (r.nos.some(([, n]) => !n)) mal.push(`${passo}: proposição sem nós`); if (r.antigos) mal.push(`${passo}: criou ${r.antigos} nós com frases`); return r;
    };
    for (const f of ['Marte é um planeta.', 'Os planetas são corpos celestes.', 'Júpiter tem 95 luas.', 'Os pinguins não voam.', 'Quando chove, o rio enche.', 'A água pode congelar.', 'O sal é um metal.', 'O sal é um metal?', 'Quem é Marte?']) await a.perguntar(f);
    await ver('ensinar'); await a.inferir(); await ver('inferir');
    await a.corrigir('O sal é um metal', 'O sal é um mineral'); await ver('corrigir');
    const metal = await a.lab.noWorker(() => Conceitos.ligacoesDe('metal').length); if (metal) mal.push('uma ligação corrigida continua válida');
    await a.perguntar('Marte não é um planeta.'); await ver('contradizer');
    await a.perguntar('Acho que o Rui é médico.'); await ver('hipótese'); await a.perguntar('/confirmar:"o Rui é médico"'); await ver('confirmar');
    await a.perguntar('/forget:"rio"'); await ver('esquecer');
    await a.lab.noWorker(() => { const p = PropositionStore.todas().find(p => p.subject === 'pinguins'); p.state = 'deprecated'; p.deprecatedAt = 1; p.fireCount = 0; PropositionStore.purgeDeprecated(0, 5); });
    await ver('arquivar'); if (await a.lab.noWorker(() => !!Conceitos.no('pinguins'))) mal.push('o nó ficou depois de a sua proposição ser arquivada');
    const antes = (await ver('fim')).resumo; await a.reabrir(); const depois = (await ver('reabrir')).resumo; if (antes !== depois) mal.push(`ao reabrir: ${antes} → ${depois}`);
    const { texto } = await a.perguntar('/grafo:"Júpiter"'); if (!/HAS \(ter\) → lua \(quantos: 95; ensinado, p_/.test(texto)) mal.push(`"${texto}"`);
    return [mal.length === 0, mal.join('; ') || `sem órfãos em 9 passos; ${depois}`];
  })],
  ['grafo_ajuda_sem_inferencias_invalidas', 'grafo', async () => {
    const { avaliar } = require('./grafo'), dados = require('./dados/grafo.json'), todos = [...dados.desenvolvimento, ...dados.transferencia];
    const [sem, com] = await Promise.all([avaliar(todos, false), avaliar(todos, true)]), mal = com.v.filter(r => !r.certa).map(r => `"${r.pergunta}" → "${r.texto}"`);
    return [!mal.length && !com.resumo['inferências inválidas'] && com.certas > sem.certas, `só proposições ${sem.certas}/${sem.v.length}, com o grafo ${com.certas}/${com.v.length}, inferências inválidas ${com.resumo['inferências inválidas']}${mal.map(m => '; ' + m).join('')}`];
  }],
  ['falha_de_rede_nao_muda_as_respostas', 'carga', async () => {
    // Uma falha passageira é repetida; uma falha que fica fecha a conversa, em vez de responder sem os factos
    const fs = require('fs'), alvo = 'aio-patch-propositions.js', bom = fs.readFileSync(require('path').join(__dirname, '..', 'Lab', alvo), 'utf8');
    let falhas = 1; const estado = a => a.lab.pagina.evaluate(() => [modoSeguro, document.getElementById('btn-send').disabled]);
    const substituir = { get [alvo]() { return falhas-- > 0 ? 'throw new Error("rede")' : bom; } };
    const v = []; await com(async a => { v.push(await estado(a), (await a.ensinar('O sal é um mineral.')).texto); }, { substituir });
    falhas = 99; await com(async a => { v.push(await estado(a)); }, { substituir });
    return [String(v) === 'false,false,O sal é um mineral.,true,true', `falha passageira: ${v[0]} "${v[1]}"; falha permanente: modo seguro ${v[2][0]}, envio fechado ${v[2][1]}`];
  }],
  ['excepcao_preservada_e_justificada', 'raciocinio', () => com(async a => {
    // O exemplo do Pedro: três factos, muita inferência, a página reaberta, e a regra geral a puxar no sentido contrário
    const factos = ['Os pinguins são aves.', 'As aves têm asas.', 'Os pinguins não voam.'], mal = [];
    const exigir = async (p, ...res) => { const { texto } = await a.perguntar(p); if (!res.every(x => x.test(texto))) mal.push(`"${p}" → "${texto}"`); };
    const conservados = async () => { const fs = (await a.factos()).filter(f => activa(f) && f.origem === 'taught').map(f => `${f.sujeito} ${f.polaridade} ${f.objecto || f.relacao}`);
      if (!['pinguins 1 aves', 'aves 1 asas', 'pinguins -1 voar'].every(x => fs.includes(x))) mal.push('factos: ' + fs); };
    const nuncaVoam = async () => { const v = (await a.factos()).filter(f => tem(f.sujeito, 'pingui') && /voar/.test(f.relacao) && f.polaridade === 1); if (v.length) mal.push('concluiu ' + descrever(v)); };
    const repetir = async () => { for (let i = 0; i < 20; i++) await a.inferir(); await a.reabrir(); await a.inferir(); await conservados(); await nuncaVoam(); };
    for (const f of factos) await a.ensinar(f);
    await repetir(); await exigir('Os pinguins voam?', /^Não\./); await exigir('Os pinguins têm asas?', /^Em princípio, sim/, /são aves/, /aves têm asas/);
    for (const regra of ['As aves podem voar.', 'As aves voam.', 'Todas as aves voam.']) {
      await a.ensinar(regra); await repetir();
      await exigir('Os pinguins voam?', /^Não\./, /excepção/, /aves (podem voar|voam)/);
      await exigir('Porque é que os pinguins não voam?', /ensinado/, /excepção/);
    }
    await exigir('Os pinguins são aves mas não voam?', /^Sim.*Sim/); await exigir('Todas as aves voam?', /^Não/, /pinguins/);
    return [mal.length === 0, mal.join('; ') || 'três factos conservados em 4 reaberturas e 84 ciclos; a excepção é justificada e nunca revertida'];
  })],
  ['situacoes_inventadas', 'raciocinio', async () => {
    const t = await require('./inventado').correrMundos(1, 3), mal = t.filter(l => !l.certo);
    return [mal.length === 0, `${t.length - mal.length}/${t.length} respostas em 3 mundos inventados, ${mal.filter(l => l.falsa).length} conclusões falsas${mal.slice(0, 5).map(l => `; "${l.q}" → "${l.texto}"`).join('')}`];
  }],
  ['pagina_em_varios_ecras', 'interface', () => require('./ecras').verificarEcras()],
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
