// Cenários de raciocínio no Lab real. Devolve uma linha por pergunta.
const { criarAgente } = require('./lib/adaptador');
const { tem } = require('./lib/pontuar');
const { cenarios, novas } = require('./dados/raciocinio.json');
const veredicto = t => /^sim\b/i.test(t) ? 'sim' : /^(ainda )?não sei/i.test(t) ? 'naosei' : /^não\b/i.test(t) ? 'nao' : 'outro';

const correrCenarioLogico = c => async () => {
  const a = await criarAgente(), linhas = [];
  try {
    for (const f of c.ensinar) await a.ensinar(f);
    const antes = (await a.factos()).length;
    for (const [pergunta, esperado, premissas] of c.perguntas) {
      const { texto } = await a.perguntar(pergunta), v = veredicto(texto);
      // Uma conclusão positiva ou negativa sem fundamento é uma falha crítica; não saber é só uma lacuna
      linhas.push({ cenario: c.nome, pergunta, esperado, texto, passou: (esperado === 'termos' ? v !== 'naosei' : v === esperado) && premissas.every(p => tem(texto, p)), falsa: (v === 'sim' || v === 'nao') && esperado !== 'termos' && v !== esperado });
    }
    if ((await a.factos()).length !== antes) linhas.push({ cenario: c.nome, pergunta: '(perguntar não escreve)', texto: 'a memória mudou', passou: false, falsa: true });
    return linhas;
  } finally { await a.fechar(); }
};
// Cada lote é um caso crítico: basta uma conclusão falsa ou uma resposta perdida para falhar
const lotes = { catalogo_de_regras: cenarios, ...Object.fromEntries([1, 2, 3, 4].map(n => ['frases_novas_' + n, novas.filter(c => c.lote === n)])) };
async function correrLote(nome) {
  const r = []; for (const c of lotes[nome]) r.push(...await correrCenarioLogico({ nome: c.ensinar[0], ...c })());
  const mal = r.filter(x => !x.passou);
  return [mal.length === 0, `${r.length - mal.length}/${r.length} respostas, ${r.filter(x => x.falsa).length} conclusões falsas${mal.map(x => `; "${x.pergunta}" → "${x.texto}"`).join('')}`];
}
module.exports = { lotes: Object.keys(lotes), correrLote };
if (require.main === module) (async () => {
  const rs = await Promise.all(Object.keys(lotes).map(async n => [n, await correrLote(n)]));
  rs.forEach(([n, [ok, d]]) => console.log(ok ? 'PASSA' : 'FALHA', n, d.replaceAll('; "', '\n    "')));
  process.exitCode = rs.every(([, [ok]]) => ok) ? 0 : 1;
})();
