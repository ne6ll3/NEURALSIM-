// ============================================================================
// AIO-PATCH — LÉXICO PORTUGUÊS
// Diz o que uma palavra pode ser (nome, adjectivo, verbo, advérbio, nome
// próprio) e a sua forma de base. Uma palavra ambígua devolve todas as
// possibilidades; uma desconhecida devolve null e nunca é adivinhada aqui.
//
// Os dados vêm de lexico-pt-dados.js (gerado, ver ferramentas/lexico) e de
// lexico-pt-angola.js (escrito à mão). As formas regulares são calculadas por
// regras; só as irregulares estão guardadas.
// ============================================================================
const Lexico = (() => {
  const CLASSES = { nome: 1, adjectivo: 2, verbo: 4, adverbio: 8, proprio: 16 };
  const _lemas = new Map();      // forma de base → máscara de classes
  const _irregulares = new Map(); // forma verbal → [{ lema, tempo, pessoa }]

  function juntar(palavra, mascara) {
    const k = palavra.toLowerCase();
    _lemas.set(k, (_lemas.get(k) || 0) | mascara);
  }

  // Cada entrada: comprimento do prefixo comum com a anterior, resto, classes
  function carregar(dados) {
    let anterior = '';
    for (const [, p, resto, c] of dados.lemas.matchAll(/([0-O])([^0-O]*)([0-O])/g)) {
      anterior = anterior.slice(0, p.charCodeAt(0) - 48) + resto;
      _lemas.set(anterior, c.charCodeAt(0) - 48);
    }
    for (const bloco of dados.irregulares.split('|')) {
      const [lema, formas] = bloco.split(':');
      for (const f of (formas || '').split(',')) {
        const [forma, ...codigos] = f.split('.');
        if (!_irregulares.has(forma)) _irregulares.set(forma, []);
        codigos.forEach(c => _irregulares.get(forma).push({ lema, tempo: c[0], pessoa: c.slice(1) }));
      }
    }
  }

  // ── Verbos regulares ──────────────────────────────────────────────────────
  // tempo: p presente, r pretérito, i imperfeito, f futuro, c condicional,
  //        s conjuntivo, g gerúndio, x particípio, n infinitivo
  const T = {
    ar: { p: 'o as a amos ais am', r: 'ei aste ou ámos astes aram', i: 'ava avas ava ávamos áveis avam', s: 'e es e emos eis em', g: 'ando', x: 'ado' },
    er: { p: 'o es e emos eis em', r: 'i este eu emos estes eram', i: 'ia ias ia íamos íeis iam', s: 'a as a amos ais am', g: 'endo', x: 'ido' },
    ir: { p: 'o es e imos is em', r: 'i iste iu imos istes iram', i: 'ia ias ia íamos íeis iam', s: 'a as a amos ais am', g: 'indo', x: 'ido' },
  };
  const PESSOAS = ['1s', '2s', '3s', '1p', '2p', '3p'];
  const DESINENCIAS = []; // [terminação, conjugação, tempo, pessoa]
  for (const [conj, tempos] of Object.entries(T)) {
    for (const [tempo, lista] of Object.entries(tempos)) {
      if (tempo === 'g') DESINENCIAS.push([lista, conj, 'g', '']);
      else if (tempo === 'x') for (const g of ['o', 'a', 'os', 'as']) DESINENCIAS.push([lista.slice(0, -1) + g, conj, 'x', '']);
      else lista.split(' ').forEach((d, i) => DESINENCIAS.push([d, conj, tempo, PESSOAS[i]]));
    }
    'ei ás á emos eis ão'.split(' ').forEach((d, i) => DESINENCIAS.push([conj + d, conj, 'f', PESSOAS[i]]));
    'ia ias ia íamos íeis iam'.split(' ').forEach((d, i) => DESINENCIAS.push([conj + d, conj, 'c', PESSOAS[i]]));
  }

  // Depois de vogal, o "i" leva acento: caído, construíram, saía
  for (const g of ['o', 'a', 'os', 'as']) DESINENCIAS.push(['íd' + g, 'ir', 'x', '']);
  [['íste', 'r', '2s'], ['ímos', 'r', '1p'], ['íram', 'r', '3p'], ['ía', 'i', '1s'], ['ía', 'i', '3s'], ['íam', 'i', '3p']]
    .forEach(([d, t, p]) => DESINENCIAS.push([d, 'ir', t, p]));

  // Radicais possíveis no infinitivo, dada a ortografia antes da terminação
  function radicais(r, d, conj) {
    const v = [r];
    if (conj === 'ar' && /^[eé]/.test(d)) {
      if (r.endsWith('qu')) v.push(r.slice(0, -2) + 'c');
      if (r.endsWith('gu')) v.push(r.slice(0, -1));
      if (r.endsWith('c')) v.push(r.slice(0, -1) + 'ç');
    }
    if (conj !== 'ar' && /^[oa]/.test(d)) {
      if (r.endsWith('ç')) v.push(r.slice(0, -1) + 'c');
      if (r.endsWith('j')) v.push(r.slice(0, -1) + 'g');
      if (r.endsWith('g')) v.push(r + 'u');
    }
    if (conj === 'ar' && r.endsWith('ei')) v.push(r.slice(0, -1)); // passeia → passear
    return v;
  }

  function verbosRegulares(forma) {
    const v = [];
    for (const [d, conj, tempo, pessoa] of DESINENCIAS) {
      if (forma.length <= d.length + 1 || !forma.endsWith(d)) continue;
      for (const r of radicais(forma.slice(0, -d.length), d, conj)) {
        const lema = r + conj;
        if ((_lemas.get(lema) || 0) & CLASSES.verbo) v.push({ lema, tempo, pessoa });
      }
    }
    return v;
  }

  function verbo(forma) {
    forma = forma.replace(/êem$/i, 'eem'); // lêem, vêem: grafia anterior ao acordo
    const f = forma.toLowerCase();
    const v = [...(_irregulares.get(f) || [])];
    for (const x of verbosRegulares(f))
      if (!v.some(y => y.lema === x.lema && y.tempo === x.tempo && y.pessoa === x.pessoa)) v.push(x);
    // faz, traz, conduz, produz: a 3.ª pessoa perde a vogal
    if (/[aeu]z$/.test(f)) for (const fim of ['er', 'ir'])
      if ((_lemas.get(f + fim) || 0) & CLASSES.verbo && !v.some(y => y.lema === f + fim)) v.push({ lema: f + fim, tempo: 'p', pessoa: '3s' });
    // cai, atrai, constitui, dói: o "i" final é do presente, não do pretérito ("caí")
    const i = f.replace(/ói$/, 'oe').replace(/([au])i$/, '$1i');
    if (/([au]i|ói)$/.test(f) && (_lemas.get(i + 'r') || 0) & CLASSES.verbo) {
      for (let k = v.length; k--;) if (v[k].lema === i + 'r') v.splice(k, 1);
      v.push({ lema: i + 'r', tempo: 'p', pessoa: '3s' });
    }
    if ((_lemas.get(f) || 0) & CLASSES.verbo) v.push({ lema: f, tempo: 'n', pessoa: '' });
    return v;
  }

  function conjugar(lema, tempo, pessoa) {
    for (const [forma, usos] of _irregulares)
      if (usos.some(u => u.lema === lema && u.tempo === tempo && u.pessoa === pessoa)) return forma;
    if (tempo === 'p' && pessoa === '3s' && /[aeu]z[ei]r$/.test(lema)) return lema.slice(0, -2);
    if (tempo === 'p' && pessoa === '3s' && /(a|[^gq]u)ir$/.test(lema)) return lema.slice(0, -1);   // sai, cai, constitui
    const d = DESINENCIAS.find(d => d[1] === lema.slice(-2) && d[2] === tempo && d[3] === pessoa);
    return d ? lema.slice(0, -2) + d[0] : null;
  }

  // ── Nomes e adjectivos: singulares e masculinos possíveis ─────────────────
  const PLURAIS = [[/ões$/, 'ão'], [/ães$/, 'ão'], [/ãos$/, 'ão'], [/ais$/, 'al'], [/éis$/, 'el'], [/eis$/, 'el'], [/eis$/, 'il'],
    [/óis$/, 'ol'], [/uis$/, 'ul'], [/is$/, 'il'], [/ns$/, 'm'], [/([rz])es$/, '$1'], [/eses$/, 'ês'], [/([aeiouãáéíóúêôà])s$/, '$1'], [/ses$/, 's']];
  const FEMININOS = [[/ora$/, 'or'], [/esa$/, 'ês'], [/ona$/, 'ão'], [/ã$/, 'ão'], [/eia$/, 'eu'], [/a$/, 'o'], [/a$/, '']];
  const NOMINAL = CLASSES.nome | CLASSES.adjectivo;

  function nominal(forma) {
    if (forma === 'voa' || forma === 'mia') return [];   // só verbos: não são o feminino de "voo" nem de "mio"
    const v = [];
    const juntarSe = x => { const m = (_lemas.get(x) || 0) & NOMINAL; if (m && !v.some(y => y.lema === x)) v.push({ lema: x, mascara: m }); };
    const singulares = [forma, ...PLURAIS.filter(([re]) => re.test(forma)).map(([re, s]) => forma.replace(re, s))];
    singulares.forEach(juntarSe);
    // "física" é um nome e também o feminino de "físico"
    singulares.forEach(s => FEMININOS.forEach(([re, m]) => {
      const x = re.test(s) && s.replace(re, m);
      if (x && (v.length === 0 || (_lemas.get(x) || 0) & CLASSES.adjectivo)) juntarSe(x);
    }));
    return v;
  }

  // O singular de um nome conhecido; para uma palavra desconhecida, ela própria.
  // Não troca o género: "a gata" e "o gato" podem ser coisas diferentes.
  const _cacheSingular = new Map();
  function singular(forma) {
    const f = forma.toLowerCase();
    if (!_cacheSingular.has(f)) {
      if (_cacheSingular.size > 5000) _cacheSingular.clear();
      const existe = x => (_lemas.get(x) || 0) & NOMINAL;
      const candidatos = PLURAIS.filter(([re]) => re.test(f)).map(([re, s]) => f.replace(re, s));
      _cacheSingular.set(f, existe(f) ? f
        : candidatos.find(existe) || candidatos.find(s => nominal(s).length > 0) || f.replace(/ções$/, 'ção').replace(/mentos$/, 'mento').replace(/dores$/, 'dor'));
    }
    return _cacheSingular.get(f);
  }

  // null se a palavra não é conhecida
  function analisar(forma) {
    const f = forma.toLowerCase(), m = _lemas.get(f) || 0;
    const nomes = nominal(f), verbos = verbo(f);
    // inundação, aquecimento, transmissor: nomes regulares formados de um verbo conhecido
    const base = f.replace(/(ções|ção|mentos?|dor(a|es|as)?)$/, '');
    const derivado = base !== f && [base + 'r', base.replace(/i$/, 'e') + 'r'].some(x => (_lemas.get(x) || 0) & CLASSES.verbo);
    const modo = f.endsWith('mente') && nominal(f.slice(0, -5)).length > 0;
    const r = {
      nome:      derivado || nomes.some(n => n.mascara & CLASSES.nome),
      adjectivo: nomes.some(n => n.mascara & CLASSES.adjectivo) || verbos.some(v => v.tempo === 'x'),
      adverbio:  modo || !!(m & CLASSES.adverbio), proprio: !!(m & CLASSES.proprio), verbos,
    };
    return r.nome || r.adjectivo || r.adverbio || r.proprio || verbos.length ? r : null;
  }

  return { CLASSES, carregar, juntar, verbo, conjugar, singular, analisar, get tamanho() { return _lemas.size; } };
})();

if (typeof LEXICO_PT !== 'undefined') Lexico.carregar(LEXICO_PT);
if (typeof LEXICO_ANGOLA !== 'undefined')
  for (const [classe, palavras] of Object.entries(LEXICO_ANGOLA))
    palavras.split(/\s+/).filter(Boolean).forEach(p => Lexico.juntar(p.replace(/_/g, ' '), Lexico.CLASSES[classe]));
