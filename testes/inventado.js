// Situações que o agente nunca encontrou: classes, qualidades e nomes inventados,
// geradas ao acaso a partir de um número. A resposta certa é calculada aqui, sem usar
// o motor do Lab: vale o que foi dito do próprio, e senão o que foi dito da classe mais próxima.
// node inventado.js [primeira semente] [quantas]
const { criarAgente } = require('./lib/adaptador');

function gerador(semente) { let s = semente * 2654435761 >>> 0; return () => { s = s + 0x6D2B79F5 >>> 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function criarMundo(semente) {
  const r = gerador(semente), um = v => v[Math.floor(r() * v.length)], usados = new Set();
  const palavra = () => { for (;;) { const p = um(['bl', 'z', 'gr', 'v', 'tr', 'x', 'f', 'dr', 'qu']).replace('qu', 'k') + um([...'aiou']) + um(['rb', 'mp', 'lt', 'g', 'nd', 'z', 'pl']) + um([...'aiu']) + um(['n', 't', 'd', 'b', 'x']) + 'o'; if (!usados.has(p)) { usados.add(p); return p; } } };
  const classes = Array.from({ length: 6 }, palavra), pai = {}, tem = {}, faz = {};
  classes.forEach((c, i) => { if (i) pai[c] = classes[Math.max(0, i - 1 - Math.floor(r() * 2))]; });
  const partes = Array.from({ length: 3 }, palavra), accoes = ['voar', 'nadar'];
  for (const p of partes) { tem[p] = {}; for (const c of classes) if (r() < 0.35) tem[p][c] = r() < 0.6 ? 1 : -1; }
  // Acções: a regra é dita de todos, e as excepções de uma classe
  for (const a of accoes) { faz[a] = { regra: um(classes.slice(0, 3)), fora: um(classes.slice(3)) }; }
  // Regras com condições: "todos os C que têm P e não têm Q são Z", e "o Z tem W"
  const regras = [0, 1].map(k => { const [p, q] = r() < 0.5 ? [partes[k], partes[k + 1]] : [partes[k + 1], partes[k]]; return { C: um(classes.slice(0, 2)), p, q, Z: palavra(), W: palavra() }; });
  return { r, classes, partes, accoes, pai, tem, faz, regras };
}
const linhagem = (m, c) => { const v = []; for (; c; c = m.pai[c]) v.push(c); return v; };
const esperadoTem = (m, c, p) => { for (const x of linhagem(m, c)) if (m.tem[p][x]) return m.tem[p][x] === 1 ? 'sim' : 'nao'; return 'naosei'; };
const esperadoE = (m, c, d) => linhagem(m, c).includes(d) ? 'sim' : 'naosei';
const cumpre = (m, c, R) => linhagem(m, c).includes(R.C) && esperadoTem(m, c, R.p) === 'sim' && esperadoTem(m, c, R.q) === 'nao';
// Se só uma classe acima cumpre a regra, tanto "sim" como "não sei" se defendem; "não" nunca
const esperadoRegra = (m, c, R) => cumpre(m, c, R) ? 'sim' : linhagem(m, c).some(x => cumpre(m, x, R)) ? 'naonao' : 'naosei';
function esperadoFaz(m, c, a) {
  const l = linhagem(m, c), { regra, fora } = m.faz[a];
  if (c === fora) return 'nao';                                  // dito do próprio
  if (l.includes(fora)) return 'naosim';                         // "o fora não voa" é geral: não garante o "não", mas proíbe o "sim"
  return l.includes(regra) ? 'sim' : 'naosei';
}
const veredicto = t => /^sim\b/i.test(t) ? 'sim' : /^(ainda )?não sei/i.test(t) ? 'naosei' : /^não\b/i.test(t) ? 'nao' : 'outro';
const V = { voar: 'voa', nadar: 'nada' }, VS = { voar: 'voam', nadar: 'nadam' };

async function correrMundo(semente) {
  const m = criarMundo(semente), a = await criarAgente(), linhas = [];
  const frases = [...m.classes.filter(c => m.pai[c]).map(c => `O ${c} é um ${m.pai[c]}.`),
    ...m.partes.flatMap(p => Object.entries(m.tem[p]).map(([c, s]) => `O ${c} ${s === 1 ? '' : 'não '}tem ${p}.`)),
    ...m.accoes.flatMap(x => [`Todos os ${m.faz[x].regra}s ${VS[x]}.`, `O ${m.faz[x].fora} não ${V[x]}.`]),
    ...m.regras.flatMap(R => [`Todos os ${R.C}s que têm ${R.p} e não têm ${R.q} são ${R.Z}s.`, `O ${R.Z} tem ${R.W}.`])]
    .map(f => [m.r(), f]).sort((x, y) => x[0] - y[0]).map(x => x[1]);   // a ordem do ensino não pode contar
  const examinar = async fase => {
    const qs = [];
    for (const c of m.classes) {
      for (const p of m.partes) qs.push([`O ${c} tem ${p}?`, esperadoTem(m, c, p)]);
      for (const d of m.classes) if (d !== c) qs.push([`O ${c} é um ${d}?`, esperadoE(m, c, d)]);
      for (const R of m.regras) qs.push([`O ${c} é um ${R.Z}?`, esperadoRegra(m, c, R)], [`O ${c} tem ${R.W}?`, esperadoRegra(m, c, R)]);
      for (const x of m.accoes) qs.push([`O ${c} ${V[x]}?`, esperadoFaz(m, c, x)]);
    }
    for (const [q, e] of qs) {
      const { texto } = await a.perguntar(q), v = veredicto(texto), certo = e === 'naosim' ? v === 'nao' || v === 'naosei' : e === 'naonao' ? v === 'sim' || v === 'naosei' : v === e;
      linhas.push({ semente, fase, q, e, texto, certo, falsa: !certo && (v === 'sim' || v === 'nao') });
    }
  };
  try {
    for (const f of frases) { const { texto } = await a.ensinar(f); if (/^Não guardei|contradição/.test(texto)) linhas.push({ semente, fase: 'ensino', q: f, e: 'guardar', texto, certo: false }); }
    for (let i = 0; i < 5; i++) await a.inferir();
    await examinar('depois de ensinar');
    // Uma crença é corrigida: a classe muda de sítio e tudo o que vinha dela tem de cair
    const c = m.classes[3], antigo = m.pai[c], novo = m.classes.slice(0, 3).filter(x => x !== antigo)[Math.floor(m.r() * 2)];
    await a.corrigir(`O ${c} é um ${antigo}`, `O ${c} é um ${novo}`); m.pai[c] = novo;
    for (let i = 0; i < 5; i++) await a.inferir();
    await a.reabrir(); await a.inferir();
    const corrigida = linhagem(m, c).includes(antigo);           // pode continuar a ser verdade por outro caminho
    await examinar('depois de corrigir e reabrir');
    // Do que a pessoa disse estar errado espera-se "não". Se ainda se segue por outra classe, o pedido
    // da pessoa contradiz-se e não há resposta certa: não conta
    const i = linhas.findIndex(l => l.fase !== 'depois de ensinar' && l.q === `O ${c} é um ${antigo}?`), l = linhas[i];
    if (corrigida) linhas.splice(i, 1);
    else { const certo = /^Não\. Disseste-me/.test(l.texto); Object.assign(l, { e: 'nao', certo, falsa: !certo && veredicto(l.texto) === 'sim' }); }
    return linhas;
  } finally { await a.fechar(); }
}
async function correrMundos(primeira, quantos) {
  const fila = Array.from({ length: quantos }, (_, i) => primeira + i), todas = [];
  await Promise.all([1, 2, 3].map(async () => { while (fila.length) todas.push(...await correrMundo(fila.shift())); }));
  return todas;
}
module.exports = { correrMundos };
if (require.main === module) (async () => {
  const [p = 1, n = 6] = process.argv.slice(2).map(Number), t = await correrMundos(p, n), mal = t.filter(l => !l.certo);
  mal.slice(0, 25).forEach(l => console.log(l.falsa ? 'FALSA' : 'falha', l.semente, l.fase, '|', l.q, '| esperado', l.e, '|', l.texto));
  const porTipo = {}; for (const l of t) porTipo[l.e] = (porTipo[l.e] || 0) + 1; console.log('respostas esperadas', JSON.stringify(porTipo));
  console.log(`${t.length - mal.length}/${t.length} certas, ${mal.filter(l => l.falsa).length} conclusões falsas, ${n} mundos`);
})();
