// Testa a própria régua: uma bateria que pontua mal é pior do que não ter bateria.
const { test } = require('node:test'), assert = require('node:assert');
const { pontuar, factoGuardado } = require('./lib/pontuar'), { regressoes } = require('./executar');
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
