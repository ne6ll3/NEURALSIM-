// Gera Lab/lexico-pt-dados.js a partir de duas fontes abertas.
//   node construir.js <pasta de dictionary-pt-pt@2.0.0> <pasta de LR-POR/morphobr>
// Lemas: dicionário europeu da Universidade do Minho (Projecto Natura).
// Formas irregulares: esse dicionário e o MorphoBr, só para as que as regras de
// aio-patch-lexico.js não conseguem calcular.
const fs = require('fs'), path = require('path'), vm = require('vm');
const [, , pt, morpho] = process.argv;
const LAB = path.join(__dirname, '..', '..', 'Lab');
const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(LAB, 'aio-patch-lexico.js'), 'utf8') + ';this.Lexico = Lexico', ctx);
const { Lexico } = ctx, C = Lexico.CLASSES;

const MASCARA = { nc: C.nome, adj: C.adjectivo, a_nc: C.nome | C.adjectivo, v: C.verbo, adv: C.adverbio, np: C.proprio };
const lemas = new Map(), formas = []; // formas: [forma, lema, tempo, pessoa]
const juntar = (p, m) => { p = p.toLowerCase(); if (/^[\p{Ll}][\p{Ll}-]*$/u.test(p)) lemas.set(p, (lemas.get(p) || 0) | m); };
const TEMPO = { p: 'p', pp: 'r', pi: 'i', f: 'f', c: 'c', fc: 'c', pc: 's', g: 'g', ppa: 'x' };

for (const linha of fs.readFileSync(path.join(pt, 'index.dic'), 'utf8').split('\n')) {
  const m = linha.match(/^([^\t/]+)[^\t]*\t\[(.*)\]/); if (!m) continue;
  const [, palavra, attr] = m, derivada = attr.match(/^\$(.+?)\$/);
  const cat = [...attr.matchAll(/CAT=(\w+)/g)].at(-1)?.[1], antiga = attr.match(/PREAO90=([^,\]]+)/)?.[1];
  if (!derivada || cat !== 'v') { if (MASCARA[cat]) { juntar(palavra, MASCARA[cat]); if (antiga) juntar(antiga, MASCARA[cat]); } continue; }
  const lema = derivada[1].toLowerCase(), t = TEMPO[attr.match(/.*T=(\w+)/)?.[1]], p = attr.match(/P=(\d),N=([sp])/);
  if (t) { juntar(lema, C.verbo); formas.push([palavra.toLowerCase(), lema, t, p ? p[1] + p[2] : '']); }
}
const TM = { PRS: 'p', PRF: 'r', IMPF: 'i', FUT: 'f', COND: 'c', SBJR: 's', GRD: 'g', PTPST: 'x', PTPASS: 'x' };
for (const f of fs.readdirSync(path.join(morpho, 'verbs')))
  for (const linha of fs.readFileSync(path.join(morpho, 'verbs', f), 'utf8').split('\n')) {
    const [forma, resto] = linha.split('\t'); if (!resto) continue;
    const [lema, , t, p, n] = resto.split('+');
    if (TM[t] && (lemas.get(lema) || 0) & C.verbo) formas.push([forma, lema, TM[t], /^\d$/.test(p) ? p + (n === 'SG' ? 's' : 'p') : '']);
  }

// As formas irregulares destes dois não vêm em nenhuma das fontes. Cobre também
// os compostos (desfazer, contradizer...).
const FAZER = { p: 'faço fazes faz fazemos fazem', r: 'fiz fizeste fez fizemos fizeram', f: 'farei farás fará faremos farão', c: 'faria farias faria faríamos fariam', s: 'faça faças faça façamos façam', x: 'feito feita feitos feitas' };
const DIZER = { p: 'digo dizes diz dizemos dizem', r: 'disse disseste disse dissemos disseram', f: 'direi dirás dirá diremos dirão', c: 'diria dirias diria diríamos diriam', s: 'diga digas diga digamos digam', x: 'dito dita ditos ditas' };
const PES = ['1s', '2s', '3s', '1p', '3p'];
for (const [raiz, tempos] of [['fazer', FAZER], ['dizer', DIZER]])
  for (const lema of [...lemas.keys()].filter(l => l.endsWith(raiz) && lemas.get(l) & C.verbo))
    for (const [t, fs] of Object.entries(tempos)) fs.split(' ').forEach((f, i) => formas.push([lema.slice(0, -5) + f, lema, t, t === 'x' ? '' : PES[i]]));

function codificar() {
  let codigo = '', ant = '';
  for (const w of [...lemas.keys()].sort()) {
    let i = 0; while (i < w.length && i < 31 && w[i] === ant[i]) i++;
    codigo += String.fromCharCode(48 + i) + w.slice(i) + String.fromCharCode(48 + lemas.get(w)); ant = w;
  }
  return codigo;
}
Lexico.carregar({ lemas: codificar(), irregulares: '' });
// Do MorphoBr só entram os nomes que, faltando, seriam lidos como verbos
// ("baleia" é forma de "balear"). Os outros 60 mil são na maioria derivações
// raras; uma palavra desconhecida já é aceite como nome.
let nomesMorphoBr = 0;
for (const f of fs.readdirSync(path.join(morpho, 'nouns')))
  for (const linha of fs.readFileSync(path.join(morpho, 'nouns', f), 'utf8').split('\n')) {
    const lema = linha.split('\t')[1]?.split('+')[0];
    if (!lema || lemas.get(lema) & C.nome || !Lexico.verbo(lema).some(v => v.pessoa[0] === '3')) continue;
    juntar(lema, C.nome); nomesMorphoBr++;
  }
const codigo = codificar();
const porLema = new Map(); let regulares = 0;
for (const [forma, lema, t, p] of formas) {
  if (p === '2p' || !/^[\p{Ll}-]+$/u.test(forma)) continue;
  if (Lexico.verbo(forma).some(v => v.lema === lema && v.tempo === t && v.pessoa === p)) { regulares++; continue; }
  if (!porLema.has(lema)) porLema.set(lema, new Map());
  const f = porLema.get(lema); if (!f.has(forma)) f.set(forma, new Set()); f.get(forma).add(t + p);
}
const irregulares = [...porLema].map(([l, f]) => l + ':' + [...f].map(([x, c]) => [x, ...c].join('.')).join(',')).join('|');
const saida = `// GERADO por ferramentas/lexico/construir.js — não editar à mão.
// Lemas e formas: "Portuguese (Portugal) dictionary for Hunspell" (C) 2006-2009 José João de Almeida, Rui Vilela,
// Alberto Simões, Universidade do Minho; usado sob a Mozilla Public License 1.1 (https://www.mozilla.org/MPL/1.1/).
// Formas irregulares completadas com MorphoBr (LR-POR), Apache License 2.0. Dados convertidos e reduzidos.
const LEXICO_PT = { lemas: ${JSON.stringify(codigo)}, irregulares: ${JSON.stringify(irregulares)} };
`;
fs.writeFileSync(path.join(LAB, 'lexico-pt-dados.js'), saida);
console.log({ lemas: lemas.size, nomesMorphoBr, formasLidas: formas.length, calculadasPorRegra: regulares, irregulares: [...porLema.values()].reduce((n, f) => n + f.size, 0),
  KB: Math.round(Buffer.byteLength(saida) / 1024), gzipKB: Math.round(require('zlib').gzipSync(saida).length / 1024) });
