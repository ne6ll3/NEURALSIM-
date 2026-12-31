// Testa o intérprete sozinho, sem browser: cada frase tem de dar exactamente os
// factos esperados, nem mais nem menos.
const fs = require('fs'), path = require('path'), vm = require('vm');
const LAB = path.join(__dirname, '..', 'Lab');
const ctx = vm.createContext({ console });
vm.runInContext(['lexico-pt-dados', 'lexico-pt-angola', 'aio-patch-lexico', 'aio-patch-numeros', 'aio-patch-estrutura', 'aio-patch-interprete']
  .map(f => fs.readFileSync(path.join(LAB, f + '.js'), 'utf8')).join('\n') + ';this.Interprete = Interprete; this.Lexico = Lexico; this.Numeros = Numeros', ctx);
const { Interprete, Lexico, Numeros } = ctx;

const emLinha = a => ({ s: a.sujeito?.texto, r: a.verbo.lema.replace(' (passiva)', ''), o: a.objecto?.texto ?? null, neg: a.negada ? 1 : 0, q: a.parcial ? 1 : 0, ctx: a.contexto });
function verificar([frase, esperado]) {
  const l = Interprete.ler(frase), lido = l.afirmacoes.map(emLinha);
  const obtido = l.leituras ? 'ambígua: ' + l.descricoes.join(' // ') : lido.length ? JSON.stringify(lido) : 'não lida: ' + l.motivo;
  let ok;
  if (esperado === null) ok = !lido.length && !l.leituras;
  else if (esperado === 'ambigua') ok = !!l.leituras && l.leituras.length > 1;
  else ok = lido.length === esperado.length && esperado.every((e, i) => ['s', 'r', 'o'].every(k => (e[k] ?? null) === (lido[i][k] ?? null)) &&
    (e.neg || 0) === lido[i].neg && (e.q || 0) === lido[i].q && (e.ctx ? (lido[i].ctx || '').includes(e.ctx) : !lido[i].ctx));
  return { frase, ok, obtido };
}
module.exports = { verificar, Interprete, Lexico, Numeros };
if (require.main === module) {
  const r = require(process.argv[2] ? path.resolve(process.argv[2]) : './dados/linguagem.json').frases.map(verificar);
  r.filter(x => !x.ok).forEach(x => console.log('--', x.frase, '→', x.obtido));
  console.log(`${r.filter(x => x.ok).length}/${r.length}`);
}
