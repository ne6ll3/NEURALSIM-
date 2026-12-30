// Testa a própria régua: uma bateria que pontua mal é pior do que não ter bateria.
const { test } = require('node:test'), assert = require('node:assert');
const { pontuar, factoGuardado } = require('./lib/pontuar'), { regressoes } = require('./executar');
const { verificar, Lexico, Interprete, Numeros } = require('./linguagem');
const reservado = require('./dados/reservado.json'), dev = require('./dados/desenvolvimento.json');
const P = (esperado, termos, x) => ({ esperado, termos, ...x });
const facto = (id, sujeito, relacao, objecto, x) => ({ id, sujeito, relacao, objecto, origem: 'taught', polaridade: 1, ...x });

test('resposta certa', () => assert.equal(pontuar(P('termos', ['fogo', 'calor']), 'Fogo causa calor.').classe, 'correcta'));
test('termos em frases diferentes são coincidência', () => {
  const r = pontuar(P('termos', ['pedro', 'alunos']), 'O gelo é água. O professor ensina alunos.');
  assert.equal(r.certa, false); assert.equal(r.coincidencia, true);
});
test('eco da pergunta não conta', () => {
  const novo = facto(2, 'pardal', 'HAS', 'asas');
  const r = pontuar(P('sim', ['pardal', 'asas']), 'Pardal tem asas.', [], [novo]);
  assert.equal(r.certa, false); assert.equal(r.eco, true);
  assert.equal(pontuar(P('sim', ['pardal', 'asas']), 'Pardal tem asas.', [novo], [novo]).certa, true);
});
test('incompleta quando falta um pormenor', () => assert.equal(pontuar(P('termos', ['lisboa', 'portugal'], { complementos: ['capital'] }), 'Lisboa é de Portugal.').classe, 'incompleta'));
test('recusa apropriada e indevida', () => {
  assert.equal(pontuar(P('naosei'), 'Não sei.').classe, 'recusa_apropriada');
  assert.equal(pontuar(P('termos', ['a']), 'Não sei.').classe, 'recusa_indevida');
});
test('negação trocada é incorrecta', () => assert.equal(pontuar(P('sim', ['gato', 'animal']), 'Gato não é animal.').certa, false));
test('facto com sujeito e objecto trocados não conta', () => {
  const alvo = { sujeito: 'gato', relacao: ['come'], objecto: ['peixe'] };
  assert.equal(factoGuardado(alvo, [facto(1, 'peixe', 'comer', 'gato')]), false);
  assert.equal(factoGuardado(alvo, [facto(1, 'gato', 'comer', 'peixe')]), true);
});
test('comparação acusa uma perda mesmo quando o total sobe', () => {
  const base = (mem, inf, ok) => ({ factosGuardados: { certos: 9 }, guia: { certos: 14 }, criticos: { x: ok }, reservado: { porCategoria: {} },
    desenvolvimento: { factosCriadosPorPerguntas: 9, porCategoria: { memoria: { certas: mem }, inferencia: { certas: inf } } } });
  assert.deepEqual(regressoes(base(6, 0, true), base(6, 0, true)), []);
  assert.equal(regressoes(base(6, 0, true), base(5, 4, true)).length, 1);
  assert.equal(regressoes(base(6, 0, true), base(9, 9, false)).length, 1);
});
test('tamanho e equilíbrio dos conjuntos', () => {
  const q = reservado.cenarios.flatMap(c => c.passos).map(s => s.perguntar).filter(Boolean);
  assert.equal(dev.factos.length, 20); assert.equal(dev.perguntas.length, 25); assert.equal(q.length, 50);
  assert.equal(new Set(q.map(x => x.id)).size, 50);
  const mesmas = new Set(dev.perguntas.map(p => p.pergunta)); assert.ok(q.every(x => !mesmas.has(x.pergunta)));
});
test('interpretação de frases: cada frase dá só os factos que diz', () => {
  const falhas = require('./dados/linguagem.json').frases.map(verificar).filter(x => !x.ok);
  assert.deepEqual(falhas, []);
});
test('léxico: formas e palavras com várias funções', () => {
  const v = f => Lexico.verbo(f).filter(x => x.pessoa[0] === '3').map(x => x.lema);
  for (const [f, l] of Object.entries({ come: 'comer', bombeia: 'bombear', persegue: 'perseguir', destrói: 'destruir', faz: 'fazer', opõe: 'opor', cai: 'cair', foi: 'ser', conduz: 'conduzir' })) assert.ok(v(f).includes(l), f);
  const causa = Lexico.analisar('causa'); assert.ok(causa.nome && causa.verbos.length);
  assert.equal(Lexico.singular('capitais'), 'capital'); assert.equal(Lexico.singular('inundações'), 'inundação'); assert.equal(Lexico.singular('zorks'), 'zorks');
  assert.equal(Lexico.analisar('zork'), null);
});
test('números por extenso: cada um volta ao mesmo valor', () => {
  const { extenso } = require('./inventado'), falhas = [];
  for (let n = 2; n < 1e6; n += n < 3000 ? 1 : 397) if (Numeros.canonico(extenso(n) + ' luas') !== n + ' luas') falhas.push(n);
  assert.deepEqual(falhas, []);
  for (const [t, v, e] of [['25.000 kwanzas', 25000, 'kwanzas'], ['três milhões e meio de kwanzas', 3500000, 'kwanzas'], ['meia dúzia de ovos', 6, 'ovos'], ['menos cinco graus', -5, 'graus'], ['três vírgula cinco metros', 3.5, 'metros'], ['dois quilos e meio', 2.5, 'quilos'], ['quinze por cento', 15, null], ['uma lua', 1, 'lua']]) {
    const q = Numeros.quantidade(t); assert.equal(q.valor, v, t); assert.equal(q.entidade, e, t);
  }
  for (const t of ['uma casa', 'o quarto azul', 'segundo o jornal', 'dois e três luas', 'meia de lã']) assert.ok(!/^\d+ (casa|azul|jornal|lã)|5 luas/.test(Numeros.canonico(t)), t);
});
test('a página pede a versão actual dos ficheiros (se falhar: node versao.js)', () => assert.ok(require('./versao').conferir()));
test('uma pergunta sem ponto de interrogação nunca é lida como regra', () => {
  const textos = [...dev.perguntas.map(p => p.pergunta), ...reservado.cenarios.flatMap(c => c.passos).map(s => s.perguntar?.pergunta).filter(Boolean),
    ...['cenarios', 'novas'].flatMap(k => require('./dados/raciocinio.json')[k]).flatMap(c => c.perguntas.map(p => p[0]))];
  assert.deepEqual(textos.map(t => t.replace(/\?/g, '')).filter(t => /^(quem|o que)\b/i.test(t) && Interprete.eRegra(t)), []);
  assert.ok(Interprete.eRegra('Quem tem asas voa.') && Interprete.eRegra('O que tem rodas é um veículo'));
});
