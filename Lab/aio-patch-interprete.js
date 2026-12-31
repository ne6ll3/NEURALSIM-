// ============================================================================
// AIO-PATCH — INTÉRPRETE DE FRASES
// Lê uma frase em português e diz quem faz o quê a quem. Só lê: não escreve na
// memória nem conhece a memória. Quem decide guardar é o PropositionStore.
//
//   ler(texto, discurso)  → { afirmacoes, leituras, desconhecidas, motivo }
//     afirmacoes  o que a frase diz, quando há uma só leitura
//     leituras    as várias leituras possíveis, quando a frase é ambígua
//     motivo      porque não foi possível ler; nesse caso nada deve ser guardado
//   perguntar(texto)      → [{ falta, sujeito, verbo, objecto, ... }]
//
// Princípio: uma frase só é lida se TODAS as palavras tiverem um lugar. O que
// não encaixa é devolvido como motivo, nunca ignorado em silêncio.
// ============================================================================
const Interprete = (() => {
  const set = s => new Set(s.split(/\s+/));
  const DEFINIDOS = set('o a os as'), INDEFINIDOS = set('um uma uns umas');
  const DET = new Set([...DEFINIDOS, ...INDEFINIDOS, 'the', 'an']);
  // Referem um caso particular: "o meu gato é preto" nada diz sobre o gato em geral
  const PARTICULARES = set('meu minha meus minhas teu tua teus tuas seu sua seus suas nosso nossa nossos nossas este esta estes estas esse essa esses essas aquele aquela aqueles aquelas');
  const PREP = set('de em a por para com sem sobre entre até desde contra sob durante segundo após perante abaixo acima');
  const NEG = set('não nunca jamais not');
  const PRONOMES = { eu: '1s', tu: '2s', você: '3s', nós: '1p', vocês: '3p', ele: '3s', ela: '3s', eles: '3p', elas: '3p',
    isto: '3s', isso: '3s', aquilo: '3s', tudo: '3s', alguém: '3s', algo: '3s' };
  const VAGOS = set('isto isso aquilo');
  const TERCEIRA = set('ele ela eles elas');
  const CLITICOS = set('se me te nos vos lhe lhes');
  const NEUTROS = set('também já ainda muito bem realmente mesmo');
  const ORDEM = set('antes depois');
  const TEMPORAIS = set('hoje ontem amanhã agora antigamente actualmente atualmente');
  // Restringem a afirmação: deixa de ser uma regra geral
  const PARCIAIS = set('só apenas somente quase raramente geralmente normalmente frequentemente habitualmente ocasionalmente pouco talvez');
  const COPULAS = set('ser estar ficar parecer permanecer continuar is');
  const MODAIS = { poder: '', dever: '', querer: '', conseguir: '', saber: '', costumar: '', ir: '', ter: 'de', haver: 'de', precisar: 'de',
    deixar: 'de', acabar: 'de', estar: 'a', começar: 'a', continuar: 'a', voltar: 'a' };
  const ABRE_CONTEXTO = set('se quando enquanto embora caso porque pois conforme');
  // Com estes, "A e B são ..." descreve o par e não cada um
  const RECIPROCOS = /^(irmãos|irmãs|amigos|amigas|iguais|diferentes|vizinhos|vizinhas|casados|primos|primas|colegas|sócios|rivais|inimigos|opostos|opostas|parecidos|parecidas|semelhantes|equivalentes|gémeos|gémeas|paralelos|paralelas)\b/;
  const FECHADAS = new Set([...'alguns algumas algum alguma muitos muitas poucos poucas outro outra outros outras vários várias'.split(' '), ...DET, ...PREP, ...NEG, ...PARTICULARES, ...CLITICOS, ...ABRE_CONTEXTO, ...Object.keys(PRONOMES),
    ...'e ou mas nem que quem qual quais onde como quanto todo toda todos todas cada qualquer nenhum nenhuma mais menos tão porém'.split(' ')]);

  // ── Palavras ──────────────────────────────────────────────────────────────
  const CONTRACOES = {};
  for (const [p, junto] of [['de', 'd'], ['em', 'n']])
    for (const x of 'o a os as um uma uns umas ele ela eles elas este esta estes estas esse essa esses essas aquele aquela aqueles aquelas isto isso aquilo'.split(' ')) CONTRACOES[junto + x] = [p, x];
  for (const x of DEFINIDOS) CONTRACOES['pel' + x] = ['por', x];
  Object.assign(CONTRACOES, { ao: ['a', 'o'], aos: ['a', 'os'], à: ['a', 'a'], às: ['a', 'as'], aonde: ['a', 'onde'] });

  function palavras(entrada) {
    const v = [];
    for (const [raw] of String(entrada).replace(/(\d) ?[°º] ?[cC](?![\p{L}])/gu, '$1 ºC').replace(/(?<=\s|^)[-−–](?=\d)/g, 'menos ').matchAll(/\d{1,2}(?:h(?:\d\d)?|:\d\d)(?![\p{L}\d])|\d+(?:[.,]\d+)*(?:%|º|ª)?|[\p{L}\d]+(?:[-'’][\p{L}\d]+)*|[.,;:!?()]/gu)) {
      const f = raw.toLowerCase(), c = Object.hasOwn(CONTRACOES, f) ? CONTRACOES[f] : null;
      const clitico = f.match(/^(.{2,})-(se|me|te|nos|vos|lhe|lhes|o|a|os|as|lo|la|los|las|no|na)$/);
      if (c) v.push({ f: c[0], raw: c[0], junto: raw }, { f: c[1], raw: c[1], segundo: true });
      else if (clitico && !Lexico.analisar(f) && formasVerbais(clitico[1]).length) v.push({ f: clitico[1], raw: raw.slice(0, clitico[1].length), clitico: clitico[2], junto1: raw });
      else v.push({ f, raw });
    }
    // "O frio faz congelar a água", "faz a água congelar", "faz com que a água congele": o frio congela a água
    for (let i = 0; i + 1 < v.length; i++) if (/^faz(em)?$/.test(v[i].f) && typeof Raciocinio !== 'undefined') {
      const ini = v[i + 1].f === 'com' && v[i + 2]?.f === 'que' ? i + 3 : i + 1;
      for (let k = ini; k < v.length; k++) {
        const x = formasVerbais(v[k].f).find(x => /^[ns]$/.test(x.tempo) && Raciocinio.incoativo(x.lema));
        if (!x || (k > ini && !nominal(v.slice(ini, k)))) continue;
        const f = Lexico.conjugar(x.lema, 'p', v[i].f === 'faz' ? '3s' : '3p');
        if (f) v.splice(i, k - i + 1, { f, raw: f }, ...v.slice(ini, k));
        break;
      }
    }
    // "Sempre que chove" e "ao sair" abrem uma circunstância, como "quando"
    for (let i = 0; i + 1 < v.length; i++) {
      const a = `${v[i].f} ${v[i + 1].f}`, abre = /^(sempre|assim|logo) que$/.test(a) ? 2 : a === 'cada vez' && v[i + 2]?.f === 'que' ? 3 : 0;
      if (abre) v.splice(i, abre, { f: 'quando', raw: v.slice(i, i + abre).map(t => t.raw).join(' ') });
      else if (v[i].junto && v[i].f === 'a' && v[i + 1].f === 'o' && (i === 0 || v[i - 1].f === ',') && formasVerbais(v[i + 2]?.f || '').some(x => x.tempo === 'n') && !Lexico.analisar(v[i + 2].f)?.nome) v.splice(i, 2, { f: 'quando', raw: v[i].junto });
    }
    // Um número por extenso é uma só palavra para o intérprete, com o valor dado pelo módulo dos números
    const fs = v.map(t => t.f);
    for (let i = 0; i < v.length; i++) {
      const n = Numeros.analisar(fs, i); if (!n || n.tipo === 'fraccao' || n.tipo === 'ordinal') {
        if (fs[i] === 'segundo' && /^(o|do|no)$/.test(fs[i - 1] || '')) v[i] = { ...v[i], f: fs[i] = '2º' };   // "o segundo andar": não é "segundo o jornal"
        continue;
      }
      let fim = n.fim; if (n.de && fs[fim] === 'de' && !v[fim].junto) fim++;
      const t = { f: String(Math.abs(n.valor)) + (n.tipo === 'percentagem' ? '%' : ''), raw: texto(v.slice(i, fim)).replace(/^menos (?=\d)/, '-'), numero: n.valor };
      v.splice(i, fim - i, t); fs.splice(i, fim - i, t.f);
      // "dois quilos e meio": a metade é da mesma unidade
      if (fs[i + 2] === 'e' && /^mei[oa]$/.test(fs[i + 3])) { v.splice(i + 1, 3, { ...v[i + 1], raw: texto(v.slice(i + 1, i + 4)) }); fs.splice(i + 2, 2); }
    }
    // "mais de três lados", "pelo menos dois olhos": o limite faz parte da quantidade
    for (let i = 0; i + 2 < v.length; i++) if (((/^(mais|menos)$/.test(v[i].f) && v[i + 1].f === 'de') || (v[i].f === 'pelo' || v[i].f === 'por' && v[i + 1].f === 'o') || (v[i].f === 'em' && v[i + 1].f === 'o'))) {
      const n = v.findIndex((t, k) => k > i && k <= i + 3 && /^(\d|uma?$)/.test(t.f)), dito = n > 0 && texto(v.slice(i, n)).toLowerCase();
      if (/^(mais de|menos de|pelo menos|no máximo)$/.test(dito)) v.splice(i, n - i + 1, { ...v[n], f: /^\d/.test(v[n].f) ? v[n].f : '1', raw: texto(v.slice(i, n + 1)) });
    }
    // "abaixo de zero graus" é um valor introduzido por uma preposição; "zero graus ou menos" é um só valor
    for (let i = 0; i + 2 < v.length; i++) {
      if (/^(abaixo|acima)$/.test(v[i].f) && v[i + 1].f === 'de' && !v[i + 1].junto && /^\d/.test(v[i + 2].f)) v.splice(i, 2, { f: v[i].f, raw: v[i].raw + ' de' });
      if (i && /^\d/.test(v[i - 1].f) && v[i + 1].f === 'ou' && /^(menos|mais)$/.test(v[i + 2].f)) v.splice(i, 3, { ...v[i], raw: texto(v.slice(i, i + 3)) });
    }
    for (let i = 0; i + 2 < v.length; i++) if (v[i + 1].f === 'ou') {
      const [a, , b] = v.slice(i, i + 3), junto = v.slice(i, i + 3).map(t => t.raw).join(' ');
      // "uma ou mais luas": pelo menos uma; "lua ou luas": é o mesmo nome
      if (/^uma?$/.test(a.f) && /^(mais|vári[oa]s)$/.test(b.f)) v.splice(i, 3, { f: a.f + 's', raw: junto });
      else if (a.f !== b.f && Lexico.singular(b.f) === a.f) v.splice(i, 3, { f: a.f, raw: junto, unido: true });
    }
    return v;
  }

  function texto(ts) {
    let r = '';
    ts.forEach((t, i) => {
      if (t.segundo && i > 0) return;
      const s = t.junto && ts[i + 1]?.segundo ? t.junto : t.junto1 || t.raw;
      r += (r && !/^[.,;:!?)]/.test(s) ? ' ' : '') + s;
    });
    return r;
  }
  // A maiúscula do início da frase só se mantém nos nomes próprios
  const inicial = ts => ts.map((t, i) => i || !(FECHADAS.has(t.f) || comum(t.f)) ? t : { ...t, raw: t.raw.charAt(0).toLowerCase() + t.raw.slice(1),
    ...(t.junto1 && { junto1: t.junto1.charAt(0).toLowerCase() + t.junto1.slice(1) }), ...(t.junto && { junto: t.junto.charAt(0).toLowerCase() + t.junto.slice(1) }) });
  const comum = f => { const a = Lexico.analisar(f); return !!a && !(a.proprio && !a.nome && !a.adjectivo); };

  function formasVerbais(f) {
    if (FECHADAS.has(f) && f !== 'para' && f !== 'como') return [];
    const v = Lexico.verbo(f);
    if (v.length === 0 && typeof BUILTIN_VERB_OPERATORS !== 'undefined' && BUILTIN_VERB_OPERATORS[f] && !/ção$/.test(f)) return [{ lema: f, tempo: 'p', pessoa: '3s' }];
    return v;
  }
  const finito = v => v.pessoa !== '' && v.tempo !== 'n';
  const desconhecida = t => ![FECHADAS, TEMPORAIS, NEUTROS, PARCIAIS, ORDEM].some(c => c.has(t.f)) && !/^\d/.test(t.f) && !/^ºc$/.test(t.f) && !/^[.,;:!?()]$/.test(t.f) && !Lexico.analisar(t.f) && formasVerbais(t.f).length === 0;

  // ── Sintagma nominal: ts inteiro tem de ser um só nome com os seus complementos
  function nominal(ts) {
    if (!ts.length) return null;
    let i = 0; const r = { quant: null, particular: false, det: null };
    const juntar = q => { r.quant = r.quant ? r.quant + ' ' + q : q; };
    if (ts[0].f === 'nem' && /^tod[oa]s?$/.test(ts[1]?.f)) { juntar('nem todos'); i = 2; }
    else if (ts[0].f === 'quase' && /^tod[oa]s$/.test(ts[1]?.f)) { juntar('alguns'); i = 2; }
    else if (/^tod[oa]s?$/.test(ts[0].f) || ts[0].f === 'cada' || ts[0].f === 'qualquer') { juntar('todos'); i = 1; }
    else if (/^nenhu(m|ma)$/.test(ts[0].f)) { juntar('nenhum'); i = 1; }
    else if (/^(algu(m|ns|ma|mas)|muit[oa]s?|pouc[oa]s?|vári[oa]s|cert[oa]s)$/.test(ts[0].f) && ts.length > 1) { juntar('alguns'); i = 1; }
    else if (ts[0].f === 'a' && /^(maioria|minoria)$/.test(ts[1]?.f) && ts[2]?.f === 'de') { juntar('alguns'); i = 3; }
    else if (ts[0].f === 'a' && /^(maior|menor)$/.test(ts[1]?.f) && ts[2]?.f === 'parte' && ts[3]?.f === 'de') { juntar('alguns'); i = 4; }
    if (DET.has(ts[i]?.f)) r.det = ts[i++].f;
    if (PARTICULARES.has(ts[i]?.f)) r.particular = true;
    const ini = i; // o possessivo e o número fazem parte do conceito
    while (PARTICULARES.has(ts[i]?.f) || (/^\d/.test(ts[i]?.f || '') && ts[i + 1]?.f !== 'de')) i++;
    const corpo = ts.slice(i);
    if (corpo.length === 0) { if (i === ini || PARTICULARES.has(ts[i - 1].f)) return null; }
    else if (corpo.length === 1 && Object.hasOwn(PRONOMES, corpo[0].f)) { if (r.det || r.quant) return null; r.pronome = corpo[0].f; }
    else if (!corpoNominal(corpo, r)) return null;
    r.nucleo = ts.slice(ini); r.desconhecidas = ts.filter(desconhecida).map(t => t.raw);
    r.plural = /s$/.test(r.det || '') || PRONOMES[r.pronome]?.[1] === 'p';
    r.genero = /^(o|os|um|uns|the)$/.test(r.det) ? 'm' : r.det && r.det !== 'an' ? 'f' : null;
    return r;
  }

  function corpoNominal(ts, r) {
    let nome = null, i = 0;
    const primeiro = Lexico.analisar(ts[0].f) || {};
    // "nadar", "cantar músicas"
    if (!r.det && !r.quant && formasVerbais(ts[0].f).some(v => v.tempo === 'n') && !primeiro.nome)
      return ts.length === 1 || !!complementos(ts.slice(1), false);
    for (; i < ts.length; i++) {
      const t = ts[i], f = t.f;
      if (PREP.has(f) && f !== 'a') {                     // complemento: tudo o que resta
        if (!nome) return false;
        const resto = ts.slice(i + 1);
        if (nominal(resto)) return true;
        // vários complementos seguidos: "a casa de pedra com janelas"
        for (let k = i + 2; k < ts.length - 1; k++) if (PREP.has(ts[k].f) && nominal(ts.slice(i + 1, k)) && corpoNominal([ts[i - 1], ...ts.slice(k)], {})) return true;
        return false;
      }
      if ((FECHADAS.has(f) && !/^outr/.test(f)) || /^[.,;:!?()]$/.test(f)) return false;
      if (/^outr/.test(f)) continue;
      if (TEMPORAIS.has(f)) return false;
      if (/^\d/.test(f)) { nome = nome || t; continue; }
      const a = Lexico.analisar(f), maiuscula = /^\p{Lu}/u.test(t.raw) && i > 0;
      if (!a || (r.det && i === 0 && !a.nome && !a.adjectivo && a.verbos.length)) { // palavra desconhecida
        if (formasVerbais(f).length && !(r.det && i === 0)) return false; // depois de um artigo não há verbo
        if (nome && !nome.novo && !maiuscula && !Lexico.analisar(nome.f)?.nome) return false;
        nome = nome ? { ...t, novo: true } : { ...t, novo: true }; continue;
      }
      if (!nome) {
        if (a.nome || a.proprio || maiuscula) nome = t;
        else if (a.adjectivo) { if (i === ts.length - 1) { nome = t; r.soAdjectivo = true; } }
        else if (!a.adverbio) return false;
        continue;
      }
      if (a.adjectivo || (a.adverbio && i < ts.length - 1)) continue;
      // Escrita com minúscula, "guarda" é um nome ou um verbo, e não a cidade da Guarda;
      // depois de outro nome próprio ("ana silva") é o apelido
      if (maiuscula || (a.proprio && ((nome.raw === nome.f && Lexico.analisar(nome.f)?.proprio) || (!a.nome && !a.verbos.length)))) continue;
      // "o velho gato": o que parecia o nome era um adjectivo
      if (a.nome && Lexico.analisar(nome.f)?.adjectivo && !nome.trocado) { nome = { ...t, trocado: true }; continue; }
      return false;
    }
    return !!nome;
  }

  // "o gato e o cão", "gatos, cães e peixes": devolve cada parte, ou null
  function lista(ts, prep) {
    if (nominal(ts)) return { partes: [ts], tipo: 'e' };
    const cortes = []; let ou = false;
    ts.forEach((t, i) => { if (t.f === 'e' || t.f === 'ou' || t.f === ',') { cortes.push(i); if (t.f === 'ou') ou = true; } });
    if (!cortes.length || ts[cortes.at(-1)].f === ',') return null;
    if (ts.at(-1).f === 'nada' && cortes.at(-1) === ts.length - 2) return null;   // "tem guelras e nada": é o verbo
    const partes = []; let a = 0;
    for (const c of [...cortes, ts.length]) { partes.push(ts.slice(a + (a && prep && ts[a]?.f === prep ? 1 : 0), c)); a = c + 1; } // "de madeira ou de metal"
    return partes.every(p => nominal(p)) ? { partes, tipo: ou ? 'ou' : 'e' } : null;
  }

  // ── O que vem depois do verbo ─────────────────────────────────────────────
  // Devolve { objecto: tokens|null, prep, extras: [tokens] } ou null
  const MOVIMENTO = set('ir vir chegar voltar regressar viajar descer subir');
  // "a" sozinho: preposição em "foi a Luanda" e "a 100 graus", artigo em "ama a Ana"
  const aPreposicao = (ts, lema) => ts[1]?.segundo || !nominal(ts) || /^\d/.test(ts[1]?.f || '') ||
    (MOVIMENTO.has((lema || '').split(' ').at(-1)) && /^\p{Lu}/u.test(ts[1]?.raw || ''));
  function complementos(ts, copula, lema) {
    if (!ts.length) return { objecto: null, prep: null, extras: [] };
    const extrasDe = r => {                                // sequência de "prep + nome" ou advérbio
      const v = [];
      while (r.length) {
        const a = Lexico.analisar(r[0].f);
        if (PREP.has(r[0].f)) {
          // pára na preposição seguinte: "no Huambo durante a chuva" são dois complementos
          const outra = r.findIndex((t, i) => i > 1 && PREP.has(t.f) && t.f !== 'de');
          let k = outra > 0 && lista(r.slice(1, outra)) ? outra : r.length;
          while (k > 1 && !lista(r.slice(1, k), r[0].f)) k--;
          if (k <= 1) return null;
          v.push(r.slice(0, k)); r = r.slice(k);
        } else if (TEMPORAIS.has(r[0].f) || (a?.adverbio && !FECHADAS.has(r[0].f))) { v.push(r.slice(0, 1)); r = r.slice(1); }
        else return null;
      }
      return v;
    };
    if (PREP.has(ts[0].f) && (ts[0].f !== 'a' || aPreposicao(ts, lema))) {
      const e = extrasDe(ts); if (!e || !e[0]) return null;
      return { objecto: e[0].slice(1), prep: e[0][0].f, extras: e.slice(1) };
    }
    for (let k = ts.length; k > 0; k--) {
      const o = ts.slice(0, k);
      if (!(lista(o) || (copula && atributo(o)))) continue;
      // "vende ginguba no mercado": o lugar é da acção, não faz parte do objecto
      if (!copula && o.some((t, i) => i > 0 && PREP.has(t.f) && t.f !== 'de') && complementos(o.slice(0, o.findIndex((t, i) => i > 0 && PREP.has(t.f) && t.f !== 'de')), false)) continue;
      const e = extrasDe(ts.slice(k));
      if (e) return { objecto: o, prep: null, extras: e };
    }
    const e = extrasDe(ts);
    return e ? { objecto: null, prep: null, extras: e } : null;
  }

  // "muito quente", "preto e branco", "quente e muito seco"
  function atributo(ts) {
    const partes = [[]];
    for (const t of ts) if (t.f === 'e' || t.f === ',' || t.f === 'ou') partes.push([]); else partes.at(-1).push(t);
    return partes.every(p => p.length && p.every((t, i) => {
      const a = Lexico.analisar(t.f);
      return i === p.length - 1 ? a?.adjectivo || a?.nome || desconhecida(t) : a?.adverbio || t.f === 'mais' || t.f === 'menos' || t.f === 'tão';
    }));
  }

  // ── Grupo verbal a partir da posição i ────────────────────────────────────
  // Devolve as leituras: { fim, lema, tempo, pessoas, raw: tokens, neg, prep, passiva, passado }
  function grupoVerbal(ts, i) {
    const ini = i; let neg = null, clitico = '', parcial = null; const antes = [];
    const passar = () => {
      for (;;) {
        const f = ts[i]?.f;
        if (NEG.has(f)) { neg = neg || f; antes.push(ts[i++]); }
        else if (CLITICOS.has(f) && ts[i + 1] && formasVerbais(ts[i + 1].f).length) { clitico = f; i++; antes.push(ts[i - 1]); }
        else if (NEUTROS.has(f) && !(f === 'muito' && !formasVerbais(ts[i + 1]?.f || '').length)) { if (!antes.length && f !== 'também') antes.push(ts[i]); i++; }
        else if (PARCIAIS.has(f) || f === 'sempre') { if (f !== 'sempre') parcial = f; antes.push(ts[i++]); }
        else if (f === 'às' || (f === 'a' && ts[i + 1]?.f === 'as' && ts[i + 2]?.f === 'vezes')) { parcial = 'às vezes'; antes.push(...ts.slice(i, i + 3)); i += 3; }
        else break;
      }
    };
    passar();
    if (!ts[i]) return [];
    const formas = formasVerbais(ts[i].f).filter(finito);
    const porLema = new Map();
    for (const v of formas) {
      const k = v.lema + v.tempo; if (!porLema.has(k)) porLema.set(k, { ...v, pessoas: [] });
      porLema.get(k).pessoas.push(v.pessoa);
    }
    const saida = [];
    for (const v of porLema.values()) {
      const r = { ini, fim: i + 1, lema: v.lema, tempo: v.tempo, pessoas: v.pessoas, raw: [...antes, ts[i]], neg, parcial,
        clitico: ts[i].clitico || clitico, passiva: false, modal: null };
      let j = i + 1;
      for (;;) {                                            // auxiliares: "podem voar", "estava a comer", "tem comido"
        const modal = r.lema.split(' ').at(-1);
        if (Object.hasOwn(MODAIS, modal)) {
          const p = MODAIS[modal], k = p && ts[j]?.f === p ? j + 1 : modal === 'ter' && ts[j]?.f === 'que' ? j + 1 : j;
          const inf = ts[k] && (p === '' || k > j) && formasVerbais(ts[k].f).find(x => x.tempo === 'n');
          if (inf && !(Lexico.analisar(ts[k].f).nome && FECHADAS.has(ts[k - 1]?.f) && p === '')) {
            r.lema = r.lema + (p ? ' ' + p : '') + ' ' + inf.lema; r.modal = modal; r.raw = [...r.raw, ...ts.slice(j, k + 1)]; j = k + 1; r.fim = j; continue;
          }
          const ger = modal === 'estar' && ts[j] && formasVerbais(ts[j].f).find(x => x.tempo === 'g');
          if (ger) { r.lema = r.lema + ' a ' + ger.lema; r.modal = modal; r.raw = [...r.raw, ts[j]]; r.fim = ++j; continue; }
        }
        const part = ts[j] && formasVerbais(ts[j].f).find(x => x.tempo === 'x');
        if (part && r.lema === 'ter') { r.lema = part.lema; r.tempo = 'r'; r.raw = [...r.raw, ts[j]]; r.fim = ++j; }
        // "é comido pelo gato", "é feita de vidro"
        else if (part && r.lema === 'ser' && PREP.has(ts[j + 1]?.f)) {
          saida.push({ ...r, lema: part.lema, passiva: true, raw: [...r.raw, ts[j]], fim: j + 1 });
        }
        break;
      }
      // "é maior do que", "é mais alta do que", "é um tipo de", "faz parte de", "é parecido com"
      const seguinte = ts.slice(r.fim, r.fim + 5).map(t => t.f).join(' ');
      const composto = r.lema === 'ser' && seguinte.match(/^(um tipo de|uma espécie de|um género de|parte de|parecid[oa]s? com|semelhantes? a)(?= )/)
        || r.lema === 'fazer' && seguinte.match(/^(parte de)(?= )/);
      if (composto) {
        const n = composto[1].split(' ').length;
        r.codigo = /^parte/.test(composto[1]) ? 'PART_OF' : /com$|a$/.test(composto[1]) ? 'SIMILAR' : 'CATEGORY';
        // a preposição fica de fora, para se juntar ao artigo seguinte: "faz parte da casa"
        r.raw = [...r.raw, ...ts.slice(r.fim, r.fim + n - 1)]; r.fim += n - 1; r.prepObrigatoria = true;
      } else if (COPULAS.has(r.lema)) {
        const c = seguinte.match(/^((?:mais|menos|tão) \S+|maior(?:es)?|menor(?:es)?|melhor(?:es)?|pior(?:es)?) (de o que|que|como|quanto)(?= |$)/);
        if (c) { const n = c[0].split(' ').length; r.lema += ' ' + ts.slice(r.fim, r.fim + c[1].split(' ').length).map(t => t.f).join(' ') + ' que';
          r.raw = [...r.raw, ...ts.slice(r.fim, r.fim + n)]; r.fim += n; r.comparacao = true; }
      }
      saida.push(r);
    }
    return saida;
  }

  // ── Oração: contexto + sujeito + verbo + complementos ─────────────────────
  // herdado: { sujeito, verbo } da oração anterior, para frases elípticas
  function oracao(ts, herdado) {
    if (!ts.length) return [];
    // Contexto no fim: "... porque choveu", "... quando chove"
    for (let i = 2; i < ts.length - 1; i++) if (ABRE_CONTEXTO.has(ts[i].f)) {
      const r = oracao(ts.slice(0, i), herdado);
      if (r.length) return r.map(x => ({ ...x, contexto: [x.contexto, texto(ts.slice(i))].filter(Boolean).join(', ') }));
    }
    // Contexto no início: "Na física, ...", "Em casa ...", "Hoje ..."
    if (PREP.has(ts[0].f) && ts[0].f !== 'a' || ABRE_CONTEXTO.has(ts[0].f) || TEMPORAIS.has(ts[0].f) || (PARCIAIS.has(ts[0].f) && ts[1]?.f === ',')) {
      const v = ts.findIndex(t => t.f === ',');
      const cortes = v > 0 ? [v] : TEMPORAIS.has(ts[0].f) ? [1] : ABRE_CONTEXTO.has(ts[0].f) ? [] : ts.map((_, k) => k).filter(k => k > 1 && nominal(ts.slice(1, k)));
      for (const k of cortes) {
        // "Se o gelo aquece, transforma-se em água": quem se transforma é o gelo
        const antes = ABRE_CONTEXTO.has(ts[0].f) && oracao(ts.slice(1, k), null)[0];
        const r = oracao(ts.slice(ts[k].f === ',' ? k + 1 : k), antes?.sujeito ? { ...antes, anterior: false } : herdado);
        if (r.length) return r.map(x => ({ ...x, contexto: [texto(ts.slice(0, k)), x.contexto].filter(Boolean).join(', ') }));
      }
      return [];
    }

    // Elipses: "a luz também", "a luz também o é", "o fogo não"
    const fim = ts.map(t => t.f).join(' ').match(/^(.+?) (também|não|sim)(?: (?:o|a) (?:é|são|faz|fazem)| isso| isto)?$/);
    if (fim && herdado) {
      const n = fim[1].split(' ').length, suj = ts.slice(0, n);
      if (nominal(suj)) {
        const h = herdado, novo = { ...h, sujeito: suj, neg: fim[2] === 'também' ? h.neg : fim[2] === 'não' ? 'não' : null, omitido: null };
        // "Nem todo o fenómeno é fogo, a luz também o é": a luz é dada como
        // exemplo de outro fenómeno, e não de outro fogo.
        const q = nominal(h.sujeito);
        if (q?.quant === 'nem todos' && fim[2] === 'também') novo.objecto = q.nucleo;
        return [{ ...novo, anterior: false, raw: h.neg ? h.raw.filter(t => !NEG.has(t.f)) : h.raw, contexto: null, nota: 0 }];
      }
    }

    const v = [];
    for (let i = 0; i < ts.length; i++) {
      for (const g of grupoVerbal(ts, i)) {
        const suj = ts.slice(0, i), resto = ts.slice(g.fim), copula = COPULAS.has(g.lema);
        if (i > 0 && (PREP.has(suj.at(-1).f) && suj.at(-1).f !== 'a' || DET.has(suj.at(-1).f))) continue;
        let nota = (g.tempo === 's' ? 2 : 0);
        const tentar = (sujeito, r, extra = {}) => {
          const c = g.comparacao ? (nominal(r) && { objecto: r, prep: null, extras: [] }) : complementos(r, copula && !g.passiva, g.lema);
          if (!c || (g.prepObrigatoria && !c.prep) || (copula && !g.comparacao && !c.objecto && !c.extras.length && !extra.falta)) return;
          if (g.passiva && c.prep === 'por') {
            // passiva com agente: volta à ordem activa para não trocar quem faz e quem sofre
            const agente = nominal(c.objecto); if (!agente || !sujeito) return;
            const activa = Lexico.conjugar(g.lema, g.tempo, agente.plural ? '3p' : '3s'); if (!activa) return;
            v.push({ ...g, ...extra, passiva: false, raw: [...g.raw.slice(0, -2), { f: activa, raw: activa }], sujeito: c.objecto, objecto: sujeito, prep: null, extras: c.extras, nota, daPassiva: true });
            return;
          }
          v.push({ ...g, sujeito, objecto: c.objecto, prep: c.prep, extras: c.extras, nota, ...extra });
        };
        const pessoa = p => g.pessoas.includes(p);
        if (i > 0) {
          const l = lista(suj); if (!l) continue;
          const s = l.partes.length === 1 ? nominal(suj) : { plural: true };
          const p = s.pronome ? PRONOMES[s.pronome] : s.plural ? '3p' : '3s';
          if (ts[i].f === 'para' && p === '3p') continue;      // "os rios importantes para a vida": é a preposição
          if (!pessoa(p)) { if (!pessoa('3s') && !pessoa('3p')) continue; if (s.pronome) continue; if (s.det || l.partes.length > 1) nota += 1; }
          tentar(suj, resto);
        } else if (g.lema === 'haver' || (g.lema === 'existir' && resto.length)) {
          // "Há gatos pretos": afirma existência, sem agente
          for (let k = resto.length; k > 0; k--) if (nominal(resto.slice(0, k))) {
            const c = complementos(resto.slice(k), false); if (!c) continue;
            v.push({ ...g, lema: 'existir', raw: [...g.raw.slice(0, -1), { f: 'existe', raw: nominal(resto.slice(0, k)).plural || /s$/.test(resto[k - 1].f) ? 'existem' : 'existe' }], sujeito: resto.slice(0, k), objecto: null, prep: null, extras: [...(c.prep ? [[{ f: c.prep, raw: c.prep, junto: undefined }, ...c.objecto]] : []), ...c.extras], nota });
            break;
          }
        } else {
          if (pessoa('1s') && !pessoa('3s')) tentar([{ f: 'eu', raw: 'eu' }], resto);
          else if (pessoa('2s') && !pessoa('3s')) tentar([{ f: 'tu', raw: 'tu' }], resto);
          else if (pessoa('1p')) tentar([{ f: 'nós', raw: 'nós' }], resto);
          else if (herdado?.sujeito && !herdado.anterior) tentar(herdado.sujeito, resto, {});
          else {
            tentar(null, resto, { omitido: true, nota: nota + 1 });
            // Sujeito depois do verbo: "Come o gato o peixe"
            for (let k = resto.length; k > 0; k--) if (nominal(resto.slice(0, k))?.det && !copula && g.clitico !== 'me') {
              tentar(resto.slice(0, k), resto.slice(k), { posposto: true, nota: nota + 1 });
              if (k < resto.length && nominal(resto.slice(k))) v.push({ ...g, sujeito: resto.slice(k), objecto: resto.slice(0, k), prep: null, extras: [], posposto: true, nota: nota + 1 });
            }
          }
        }
      }
    }
    if (v.length === 0) return [];
    const nota = Math.min(...v.map(x => x.nota)), vistas = new Set();
    return v.filter(x => x.nota === nota).filter(x => {
      // "foi" é de ser e de ir: decide o que vem a seguir
      const irmao = v.some(y => y !== x && y.ini === x.ini && y.fim === x.fim && y.lema === 'ir');
      if (x.lema === 'ser' && irmao && (/^(a|para)$/.test(x.prep || '') || v.some(y => y.lema === 'ir' && y.ini === x.ini && y.prep === 'a'))) return false;
      if (x.lema === 'ir' && v.some(y => y.lema === 'ser' && y.ini === x.ini) && !/^(a|para)$/.test(x.prep || '')) return false;
      // "devem beber água": "beber" faz parte do verbo, não é aquilo que devem
      if (v.some(y => y.ini === x.ini && y.nota === nota && y.modal && y.fim > x.fim)) return false;
      // a passiva explica melhor "é feita de vidro" do que "feita" como nome
      if (!x.passiva && !x.daPassiva && v.some(y => (y.passiva || y.daPassiva) && y.ini === x.ini && y.nota === nota)) return false;
      if (x.passiva && v.some(y => y.daPassiva && y.ini === x.ini)) return false;
      // a mesma divisão da frase com outro verbo de base ("viram": ver, virar) não muda quem faz o quê
      const k = JSON.stringify([x.ini, x.sujeito?.map(t => t.f), x.objecto?.map(t => t.f), x.prep]);
      if (vistas.has(k)) return false; vistas.add(k); return true;
    });
  }

  // ── Frase: uma ou mais orações ────────────────────────────────────────────
  const LIGACAO = set('afinal mas porém então e contudo todavia portanto logo ora pois sim');
  function frase(ts, herdado) {
    // "não é nem ave nem peixe"
    const nem = ts.findIndex((t, i) => i > 0 && t.f === 'nem');
    if (nem > 0 && ts.slice(nem + 1).some(t => t.f === 'nem') && ts.slice(0, nem).some(t => NEG.has(t.f)))
      ts = ts.filter((_, i) => i !== nem).map(t => t.f === 'nem' ? { ...t, f: 'e', raw: 'e', nem: true } : t);
    // "não tem patas nem orelhas"
    if (nem > 0 && ts.slice(0, nem).some(t => NEG.has(t.f))) {
      const junto = oracao(ts.map((t, i) => i === nem ? { ...t, f: 'e', raw: 'e', nem: true } : t), herdado);
      if (junto.length) return [junto];
    }
    while (ts.length && (LIGACAO.has(ts[0].f) || ts[0].f === ',')) ts = ts.slice(1);
    if (!ts.length) return null;
    // "Todas as aves voam, excepto o pinguim": a regra, e o seu contrário para cada excepção
    const ex = ts.findIndex((t, i) => i > 1 && (/^(excepto|exceto|salvo)$/.test(t.f) || (t.f === 'menos' && ts[i - 1].f === ',')));
    if (ex > 0) {
      const regra = oracao(ts.slice(0, ts[ex - 1].f === ',' ? ex - 1 : ex), herdado), fora = lista(ts.slice(ex + 1));
      if (regra.length !== 1 || !regra[0].sujeito || !fora || nominal(regra[0].sujeito)?.quant === 'alguns') return null;
      const r = regra[0], nega = !r.neg && nominal(r.sujeito)?.quant !== 'nenhum';
      return [regra, ...fora.partes.map(p => {
        const n = nominal(p), pessoa = n.plural || (!n.det && Lexico.singular(p.at(-1).f) !== p.at(-1).f) ? '3p' : '3s';
        const raw = r.raw.filter(t => !NEG.has(t.f)).map(t => { const v = formasVerbais(t.f).find(finito), f = v && Lexico.conjugar(v.lema, v.tempo, pessoa); return f ? { f, raw: f } : t; });
        return [{ ...r, sujeito: p, neg: nega ? 'não' : null, raw, nota: 0 }];
      })];
    }
    const inteira = oracao(ts, herdado);
    if (inteira.length) return [inteira];
    for (let i = 1; i < ts.length - 1; i++) {
      if (!/^(,|e|mas|porém|enquanto|nem)$/.test(ts[i].f)) continue;
      const esq = oracao(ts.slice(0, i), herdado); if (!esq.length) continue;
      let resto = ts.slice(i + 1);
      const h = esq[0];
      // "não é um peixe, mas sim um mamífero"
      const mas = ts.slice(i).map(t => t.f).join(' ').match(/^(?:, )?(?:mas sim|mas|e sim|e não|mas não) /);
      if (mas && h.neg !== undefined) {
        const r = ts.slice(i + mas[0].trim().split(' ').length), nega = / não /.test(' ' + mas[0]);
        if (r.length && (lista(r) || atributo(r)) && h.objecto)
          return [esq, [{ ...h, objecto: r, extras: [], neg: nega ? 'não' : null, raw: h.raw.filter(t => !NEG.has(t.f)), nota: 0 }]];
      }
      // "não ladra nem morde": a segunda parte também é negada
      if (ts[i].f === 'nem') resto = [{ f: 'não', raw: 'não' }, ...resto];
      const dir = frase(resto, h);
      if (dir) return [esq, ...dir];
    }
    return null;
  }

  // ── Da leitura para a afirmação ───────────────────────────────────────────
  const PARTE = new Set(['alguns', 'nem todos', ...PARCIAIS, 'às vezes']);
  function conceito(ts) {
    const n = nominal(ts);
    if (!n) return { texto: texto(ts).toLowerCase(), superficie: texto(ts), genero: null, conjunto: true };
    return { texto: texto(n.nucleo.map(t => t.unido ? { ...t, raw: t.f } : t)).toLowerCase(), superficie: texto(ts), pronome: n.pronome || null, quant: n.quant, genero: n.genero,
      plural: n.plural, definido: DEFINIDOS.has(n.det), soAdjectivo: !!n.soAdjectivo };
  }

  function afirmacoes(o) {
    const s = o.sujeito && conceito(o.sujeito), base = COPULAS.has(o.lema);
    const verbo = {
      lema: (o.clitico === 'se' ? o.lema + '-se' : o.lema) + (o.passiva ? ' (passiva)' : ''), base: o.lema.split(' ')[0], modal: o.modal, codigo: o.codigo || null,
      prep: o.prep, tempo: o.tempo === 's' || o.tempo === 'p' ? null : o.tempo, comparacao: !!o.comparacao,
      superficie: texto(o.raw.filter(t => !NEG.has(t.f))), negacao: o.neg,
    };
    const suj = o.sujeito ? lista(o.sujeito) : null, obj = o.objecto ? lista(o.objecto, o.prep) : null;
    const nomes = p => p.every(x => { const n = nominal(x), a = Lexico.analisar(x.at(-1).f); return n && (n.det || !a?.adjectivo || (x.length > 1 && Lexico.analisar(x[0].f)?.nome)); });
    // Só se reparte o que é verdade para cada um. "O azul e o amarelo fazem verde" não é.
    const reparteS = suj?.partes.length > 1 && suj.tipo === 'e' && (base || o.lema === 'ter') && !(o.objecto && RECIPROCOS.test(texto(o.objecto).toLowerCase()));
    const reparteO = obj?.partes.length > 1 && obj.tipo === 'e' && (!o.neg || o.objecto.some(t => t.nem)) && !o.prep && (o.objecto.some(t => t.nem) || nomes(obj.partes) && (base || /^(ter|conter|possuir|causar|produzir|provocar|comer|beber)$/.test(o.lema)));
    const v = [];
    for (const a of reparteS ? suj.partes : [o.sujeito]) for (const b of reparteO ? obj.partes : [o.objecto]) {
      const S = a ? conceito(a) : null, O = b ? conceito(b) : null;
      let neg = !!o.neg, quant = S?.quant || null;
      if (quant === 'nenhum' || quant === 'nem todos') neg = !neg;
      if (O?.quant === 'nenhum') neg = true;
      const V = { ...verbo };
      if (reparteS && !/^(os|as|uns|umas)$/.test(a[0].f) && Lexico.singular(a.at(-1).f) === a.at(-1).f) {
        // "O gato e o cão são animais" → "o gato é animal"
        V.superficie = Lexico.conjugar(o.lema, o.tempo, '3s') || V.superficie;
        if (base && O && b.every(t => Lexico.analisar(t.f))) O.texto = O.superficie = O.texto.split(' ').map(Lexico.singular).join(' ');
      }
      const prepO = o.prep && b ? texto([{ f: o.prep, raw: /^(abaixo|acima)$/.test(o.prep) ? o.prep + ' de' : o.prep, junto: juncao(o.prep, b[0]) }, ...b]) : O?.superficie;
      v.push({ sujeito: S, verbo: V, objecto: O && { ...O, superficie: prepO }, negada: neg, quantificador: quant && (o.parcial || quant) || o.parcial || null,
        parcial: PARTE.has(quant) || !!o.parcial, complementos: (o.extras || []).map(texto).filter(x => !/^(também|realmente|mesmo)$/i.test(x)), contexto: o.contexto || null, omitido: !!o.omitido });
    }
    return v;
  }
  // Repõe a contracção quando a preposição e o artigo foram separados
  const juncao = (p, t) => t.segundo ? (Object.entries(CONTRACOES).find(([, c]) => c[0] === p && c[1] === t.f) || [])[0] : undefined;

  const descrever = as => as.map(a => [a.contexto && a.contexto + ',', a.sujeito?.superficie || 'alguém ou alguma coisa',
    a.negada && !/^ne(m|nhum)/.test(a.sujeito?.superficie || '') ? a.verbo.negacao || 'não' : '', a.verbo.superficie, a.objecto?.superficie, ...a.complementos].filter(Boolean).join(' ')).join('; ');

  // "Um planeta é um corpo celeste que não tem luz própria": o que se diz do corpo
  // celeste vale para o planeta, e a frase são duas afirmações. Só com "é um ...":
  // em "tem um cão que ladra" quem ladra é o cão, e em "não é um animal que voa"
  // não se sabe o que falha.
  function comRelativa(ts, herdado) {
    const q = ts.findIndex(t => t.f === 'que');
    if (q < 3 || PREP.has(ts[q - 1].f)) return null;
    const antes = ts.slice(0, ts[q - 1].f === ',' ? q - 1 : q), o = oracao(antes, herdado), h = o[0];
    if (o.length !== 1 || h.lema !== 'ser' || h.neg || h.parcial || h.contexto || h.prep || h.extras.length || h.comparacao || !h.sujeito || !h.objecto) return null;
    const alvo = nominal(h.objecto), suj = lista(h.sujeito);
    if (!alvo || alvo.pronome || (alvo.soAdjectivo && !alvo.det) || DEFINIDOS.has(alvo.det) || !suj || suj.tipo === 'ou' || suj.partes.some(p => /^ne/.test(nominal(p).quant || ''))) return null;
    // "que tem asas e que voa" → "que tem asas e voa"
    const resto = ts.slice(q + 1).filter((t, i, v) => !(t.f === 'que' && /^(e|mas|,)$/.test(v[i - 1]?.f)));
    // Depois de "que" tem de vir o verbo: em "que o homem domesticou" quem age é outro
    if (!grupoVerbal(resto, 0).length) return null;
    const generico = suj.partes.length === 1 && !h.parcial && !nominal(h.sujeito).particular && !(nominal(h.sujeito).quant && nominal(h.sujeito).quant !== 'todos') &&
      h.sujeito.every(t => { const a = Lexico.analisar(t.f); return !(/^\p{Lu}/u.test(t.raw) && t !== h.sujeito[0]) && !(a?.proprio && !a.nome); });
    const inteira = r => r && Object.assign([o, ...r], generico && { definicao: { ilegivel: [] } });
    const r = resto.some(t => t.f === 'que') ? null : frase([...h.sujeito, ...resto], null);
    if (r && r.every(x => x.length === 1)) return inteira(r);
    if (!generico) return r && [o, ...r];
    // Uma definição longa: lê-se condição a condição. O que não se percebe fica dito, e não
    // se deita fora nem se adivinha: a frase inteira guarda-se, e essa parte não serve de premissa.
    const partes = [[]];
    resto.forEach((t, i) => {
      const corta = (t.f === ',' || t.f === 'e' || t.f === 'mas' || t.f === ';') && partes.at(-1).length;
      const n = resto[i + 1]?.f === 'e' && t.f === ',' ? i + 2 : i + 1;
      if (corta && grupoVerbal(resto, n).length && !formasVerbais(resto.slice(n).find(x => !NEG.has(x.f))?.f || '').every(v => v.tempo === 'n')) partes.push([]); else if (!(partes.at(-1).length === 0 && /^(,|e|mas|;)$/.test(t.f))) partes.at(-1).push(t);
    });
    const lidas = [], ilegivel = [];
    for (const p of partes.filter(p => p.length)) { const x = frase([...h.sujeito, ...p], null); if (x && x.every(y => y.length === 1)) lidas.push(...x); else ilegivel.push(texto(p)); }
    return lidas.length ? Object.assign([o, ...lidas], { definicao: { ilegivel } }) : null;
  }

  // Uma regra com condições: "Todo o X que A e B é Y", "Quem A, B". Devolve as
  // afirmações da conclusão, cada uma com as suas condições, ou null.
  function regra(ts) {
    const f = ts.map(t => t.f).join(' ');
    let classe = null, i;
    if (/^(quem|o que|tudo o que|tudo que) /.test(f)) i = f.match(/^(quem|o que|tudo o que|tudo que) /)[0].trim().split(' ').length;
    else {
      const q = ts.findIndex(t => t.f === 'que');
      if (q < 2 || !/^(tod[oa]s?|qualquer|cada|uma?|os|as)$/.test(ts[0].f)) return null;
      const n = nominal(ts.slice(0, q)); if (!n || n.pronome || n.particular || (n.quant && n.quant !== 'todos')) return null;
      classe = conceito(ts.slice(0, q)); i = q + 1;
    }
    const plural = classe && ts[0].f.endsWith('s'), X = plural ? [{ f: 'os', raw: 'os' }, { f: 'x', raw: 'X' }] : [{ f: 'o', raw: 'o' }, { f: 'x', raw: 'X' }];
    const resto = ts.slice(i).filter((t, k, v) => !(t.f === 'que' && /^(e|mas|,)$/.test(v[k - 1]?.f)));
    if (resto.some(t => /^(que|quem|se)$/.test(t.f)) || !grupoVerbal(resto, 0).length) return null;
    const ler1 = p => { const l = p && p.every(o => o.length === 1) ? p.flatMap(o => afirmacoes(o[0])) : []; return l.length && l.every(a => a.sujeito?.texto === 'x' && !(PARTICULARES.has(a.objecto?.texto.split(' ')[0]) && !/^[oa]s? (seu|sua)s? /i.test(a.objecto.superficie || '')) && !a.parcial && !a.contexto && !a.verbo.tempo && !/ ou /.test(a.objecto?.texto || '')) ? l : null; };
    const achadas = [];
    for (let k = 1; k < resto.length; k++) {
      if (/^(e|ou|nem|mas)$/.test(resto[k - 1].f) || NEG.has(resto[k - 1].f) || !grupoVerbal(resto, k).length) continue;
      const condicoes = ler1(frase([...X, ...resto.slice(0, resto[k - 1].f === ',' ? k - 1 : k)], null)); if (!condicoes) continue;
      const conclusao = ler1(frase([...X, ...resto.slice(k)], null)); if (!conclusao) continue;
      achadas.push(conclusao.map(a => ({ ...a, condicoes, quantificador: 'todos', contexto: texto(ts.slice(classe ? i - 1 : 0, i + k)).replace(/,$/, ''),
        sujeito: { ...(classe || { texto: 'tudo', genero: null }), pronome: null, conjunto: true, superficie: texto(ts.slice(0, ts.length - (resto.length - k))).replace(/,$/, '') } })));
    }
    return achadas.length === 1 ? achadas[0] : null;
  }
  const eRegra = entrada => !!regra(inicial(palavras(entrada).filter(t => !/^[.!()]$/.test(t.f))));

  const QUE = 'Esta frase tem uma parte com "que". Divide-a em duas frases curtas, uma para cada ideia';

  // Outras formas de definir, passadas à mesma: "Um Y é um X que A, B e C". Só a forma muda.
  function comoDefinicao(entrada) {
    const t = String(entrada).trim().replace(/[\s.]+$/, ''), P = '(um|uma)', cap = x => x.charAt(0).toUpperCase() + x.slice(1);
    const presente = c => c.split(' ').map((w, i, v) => (i === 0 || /[,]$/.test(v[i - 1]) || v[i - 1] === 'e' || (v[i - 1] === 'não' && (i === 1 || /^(e|.*,)$/.test(v[i - 2])))) && formasVerbais(w.toLowerCase()).some(x => x.tempo === 'n') ? Lexico.conjugar(w.toLowerCase(), 'p', '3s') || w : w).join(' ');
    const todo = d => /^(uma|a)$/i.test(d) ? 'Toda a' : 'Todo o';
    let m;
    if ((m = t.match(new RegExp(`^(?:chama-se|chamamos|dá-se o nome de) (?:de )?(.+?) (?:a|ao|à) ${P} (.+ que .+)$`, 'i')))) return { texto: `${cap(m[1])} é ${m[2]} ${m[3]}` };
    if ((m = t.match(new RegExp(`^(?:define-se|definimos|define-se como) (.+?) como (?:sendo )?${P} (.+ que .+)$`, 'i')))) return { texto: `${cap(m[1])} é ${m[2]} ${m[3]}` };
    if ((m = t.match(new RegExp(`^para (?:ser|que seja) ${P} ([^,]+), ${P} (.+?) (?:tem de|tem que|deve|precisa de|necessita de) (.+)$`, 'i')))) return { texto: `${cap(m[1])} ${m[2]} é ${m[3]} ${m[4]} que ${presente(m[5])}` };
    if ((m = t.match(new RegExp(`^(um|uma|o|a) (.+?) é ${P} (.+?) se e (?:só|somente|apenas) se (.+)$`, 'i')))) return { texto: `${cap(m[3])} ${m[4]} é ${/^(uma|a)$/i.test(m[1]) ? 'uma' : 'um'} ${m[2]} que ${m[5]}` };
    if ((m = t.match(new RegExp(`^(um|uma|o|a) (.+?) (?:só|somente|apenas) é ${P} (.+?) (?:se|quando) (.+)$`, 'i')))) return { texto: `${cap(m[3])} ${m[4]} é ${/^(uma|a)$/i.test(m[1]) ? 'uma' : 'um'} ${m[2]} que ${m[5]}`, soNecessaria: true };
    if ((m = t.match(new RegExp(`^(um|uma) (.+?) é ${P} (.+?) (?:se|quando) (.+)$`, 'i')))) return { texto: `${todo(m[1])} ${m[2]} que ${m[5]} é ${m[3]} ${m[4]}` };
    return null;
  }

  function ler(entrada, discurso = []) {
    entrada = Estrutura.canonico(entrada);
    const outra = comoDefinicao(entrada);
    if (outra) {
      const l = ler(outra.texto, discurso);
      if (l.afirmacoes.length) { l.definicoes.forEach(d => { d.frase = outra.texto; d.soNecessaria = !!outra.soNecessaria; }); return l; }
    }
    const duvida = Estrutura.ambigua(entrada); if (duvida) return { afirmacoes: [], leituras: null, desconhecidas: [], motivo: duvida, verbo: true, definicoes: [] };
    const ts = palavras(entrada).filter(t => !/^[()]$/.test(t.f));
    const frases = [[]];
    for (const t of ts) if (/^[.;:!?]$/.test(t.f)) frases.push([]); else frases.at(-1).push(t);
    const saida = { afirmacoes: [], leituras: null, desconhecidas: [], motivo: null, verbo: false, definicoes: [] };
    let herdado = null;
    for (const f of frases.filter(f => f.length).map(inicial)) {
      const condicional = regra(f);
      if (condicional) { saida.verbo = true; saida.afirmacoes.push(...condicional); saida.desconhecidas.push(...f.filter(desconhecida).map(t => t.raw)); continue; }
      // "Mas também pode conter uma lua": continua a falar do mesmo
      const anterior = herdado || (discurso.ultima ? { ...discurso.ultima, anterior: !/^((mas|e) )?também /.test(f.map(t => t.f).join(' ')) } : null);
      const p = frase(anterior && !anterior.anterior ? f.filter((t, i) => t.f !== 'também' || i > 1) : f, anterior) || comRelativa(f, anterior);
      saida.verbo = saida.verbo || f.some(t => formasVerbais(t.f).some(finito));
      if (!p) {
        const novas = f.filter(desconhecida).filter(t => !/^\p{Lu}/u.test(t.raw) || f.indexOf(t) === 0);
        const meio = novas.find(t => { const i = f.indexOf(t); return i > 0 && nominal(f.slice(0, i)); });
        saida.motivo = f.some(t => t.f === 'que') ? QUE
          : meio && !saida.verbo ? `Não conheço a palavra "${meio.raw}". Se é um verbo, diz-me a mesma ideia com outro` : 'Não percebi com segurança quem faz o quê';
        saida.desconhecidas = novas.map(t => t.raw);
        return { ...saida, afirmacoes: [] };
      }
      const inicio = saida.afirmacoes.length;
      for (const opcoes of p) {
        herdado = opcoes[0];
        const lidas = opcoes.map(afirmacoes);
        if (lidas.length > 1) return { ...saida, afirmacoes: [], leituras: lidas, motivo: 'ambígua', descricoes: lidas.map(descrever) };
        for (const a of lidas[0]) {
          // Pronomes: usa o que foi dito antes, se só houver uma possibilidade
          for (const papel of ['sujeito', 'objecto']) {
            const x = a[papel]; if (!x?.pronome) continue;
            if (VAGOS.has(x.pronome)) return { ...saida, afirmacoes: [], motivo: `Não sei a que se refere "${x.pronome}". Escreve o nome em vez do pronome` };
            if (!TERCEIRA.has(x.pronome)) continue;
            const g = /^ela/.test(x.pronome) ? 'f' : 'm', pl = /s$/.test(x.pronome);
            const anteriores = saida.afirmacoes.length ? referentes(saida.afirmacoes) : discurso;
            const c = [...anteriores].filter(r => (!r.genero || r.genero === g) && !!r.plural === pl);
            if (c.length === 1) a[papel] = { ...c[0], pronome: null };
            else if (c.length === 0) return { ...saida, afirmacoes: [], motivo: `Não sei a quem se refere "${x.pronome}". Escreve o nome em vez do pronome` };
            else return { ...saida, afirmacoes: [], motivo: 'ambígua', leituras: c.map(r => [{ ...a, [papel]: r }]), descricoes: c.map(r => descrever([{ ...a, [papel]: r }])) };
          }
          if (/^(l?[oa]s?|n[oa])$/.test(opcoes[0].clitico || '')) return { ...saida, afirmacoes: [], motivo: `Não sei a que se refere "-${opcoes[0].clitico}". Escreve o nome em vez do pronome` };
          // "Durante as dezoito, horas é...": o número ficou de um lado e as horas do outro
          if (a.sujeito?.texto === 'horas' && a.contexto) return { ...saida, afirmacoes: [], motivo: 'Não percebi a que horas te referes. Escreve, por exemplo, "A noite começa às dezoito horas"' };
          if (a.omitido) return { ...saida, afirmacoes: [], motivo: `Falta dizer quem ou o quê. Li "${descrever([a])}"` };
          saida.afirmacoes.push(a);
        }
      }
      if (p.definicao) saida.definicoes.push({ inicio, fim: saida.afirmacoes.length, frase: texto(f).replace(/^./, c => c.toUpperCase()), ...p.definicao });
      saida.desconhecidas.push(...f.filter((t, i) => desconhecida(t) && !(i > 0 && /^\p{Lu}/u.test(t.raw))).map(t => t.raw));
    }
    if (!saida.afirmacoes.length) saida.motivo = saida.motivo || 'Não encontrei nenhuma afirmação';
    saida.ultima = herdado;
    return saida;
  }

  // Aquilo a que "ele" ou "ela" se pode referir na frase seguinte
  function referentes(as) {
    const v = [];
    for (const a of as) for (const x of [a.sujeito, a.objecto])
      if (x && !x.pronome && !x.soAdjectivo && !x.conjunto && !(x === a.objecto && COPULAS.has(a.verbo.base)) && !v.some(y => y.texto === x.texto))
        v.push({ ...x, superficie: x === a.objecto ? x.superficie.replace(/^(de|em|a|por|para|com) /, '') : x.superficie });
    return v;
  }

  // ── Perguntas ─────────────────────────────────────────────────────────────
  // falta: 'sujeito' | 'objecto' | 'circunstancia' | null (pergunta de sim ou não)
  function perguntar(entrada) {
    entrada = Estrutura.canonico(String(entrada).split('?')[0] + '?');
    let ts = palavras(String(entrada).split('?')[0]).filter(t => !/^[.,;:!?()]$/.test(t.f) || t.f === ',');
    ts = inicial(ts);
    const tirar = re => { const m = ts.map(t => t.f).join(' ').match(re); if (m) ts = ts.slice(m[0].trim().split(' ').length); return !!m; };
    while (tirar(/^(e|mas|então|logo|portanto|assim|olá|por favor|,)(?= )/) || tirar(/^(será que|é verdade que|achas que|sabes se|sabes|sabe|diz me|diz-me|podes dizer me|gostava de saber)(?= )/));
    // "Deveria ser um planeta?" pergunta se se conclui que é
    ts = ts.flatMap((t, i, v) => /^(deve|deveria|devia|deverá)$/.test(t.f) && v[i + 1]?.f === 'ser' ? [{ f: 'é', raw: 'é' }] : t.f === 'ser' && /^(deve|deveria|devia|deverá)$/.test(v[i - 1]?.f) ? [] : [t]);
    // "O João tem quantos kwanzas?" → "Quantos kwanzas tem o João?"
    const qt = ts.findIndex(t => /^quant[oa]s?$/.test(t.f));
    if (qt > 1) for (let i = 1; i < qt; i++) if (nominal(ts.slice(0, i)) && grupoVerbal(ts, i).some(g => g.fim === qt)) { ts = [...ts.slice(qt), ...ts.slice(i, qt), ...ts.slice(0, i)]; break; }
    // As várias maneiras de perguntar a razão passam a uma só: "porque ..."
    const PORQUE = { f: 'porque', raw: 'porque' }, inicio = ts.map(t => t.f).join(' ');
    const razao = inicio.match(/^como (?:é que )?(?:tu )?(?:sabes|sabe) que(?= )/) || inicio.match(/^por (?:que|qual) (?:razão|motivo)(?: é que)?(?= )/)
      || inicio.match(/^por (?:que|quê)(?: é que)?(?= )/);
    if (razao) {
      const r = ts.slice(razao[0].split(' ').length);
      // "Por que cidade passa o rio?" pergunta pela cidade
      if (!/^por (que|quê)$/.test(razao[0]) || DET.has(r[0].f) || formasVerbais(r[0].f).some(finito) || nominal(r.slice(0, 1))?.pronome || NEG.has(r[0].f) || /^\p{Lu}/u.test(r[0].raw)) ts = [PORQUE, ...r];
    } else if (/^(porquê|porque)$/.test(ts.at(-1)?.f) && ts.length > 2) ts = [PORQUE, ...ts.slice(0, -1)];
    let INC = { f: 'isto', raw: '?' };
    let causa = false, classe = null, quantos = null;
    const saida = [], juntar = (o, falta, prep) => { for (const x of o) for (const a of afirmacoes(x)) saida.push({ ...a, falta, razao: causa, prepPedida: prep || null, sujeito: falta === 'sujeito' ? null : a.sujeito, objecto: falta === 'objecto' ? null : a.objecto }); };
    const f = () => ts.map(t => t.f).join(' ');
    let prep = null;
    if (PREP.has(ts[0]?.f) && /^(o )?(que|quê|quem|qual|quais|onde)( |$)/.test(ts.slice(1).map(t => t.f).join(' '))) { prep = ts[0].f; ts = ts.slice(1); }
    const m = f().match(/^(o que|o quê|que|what|quem|quais|qual|onde|quando|como|porque|porquê|por que|quant[oa]s?)(?= |$)/);
    // "O gato come o quê?"
    const final = !m && f().match(/ ((?:de|em|a|por|para|com) )?(o quê|quê|quem|onde)$/);
    if (final?.[1] === 'por ') { juntar(oracao([...ts.slice(0, -1), INC], null).filter(x => x.daPassiva), 'sujeito'); return saida; }
    if (final) { ts = ts.slice(0, -final[0].trim().split(' ').length); juntar(oracao(ts, null), 'objecto', final[1]?.trim()); return saida; }
    if (!m) { juntar(oracao(ts, null).filter(x => !x.omitido), null); return saida; }

    ts = ts.slice(m[1].split(' ').length); tirar(/^é que(?= )/);
    const circ = /^(quando|como|porque|porquê|por que)$/.test(m[1]), local = m[1] === 'onde';
    causa = /^por/.test(m[1]);
    // "animais" também é uma forma de "animar": seguido de um verbo, é o nome
    if (/^(que|quais|quant)/.test(m[1]) && ts[0] && (!formasVerbais(ts[0].f).some(finito) || (Lexico.analisar(ts[0].f)?.nome && ts[1] && !COPULAS.has(formasVerbais(ts[0].f).find(finito).lema) && (NEG.has(ts[1].f) || formasVerbais(ts[1].f).some(finito))))) {  // "Que animal come ..."
      let k = 1; while (k < ts.length && !NEG.has(ts[k].f) && !formasVerbais(ts[k].f).some(finito)) k++;
      if (nominal(ts.slice(0, k))) { if (/^quant/.test(m[1])) quantos = conceito(ts.slice(0, k)).texto; else { classe = conceito(ts.slice(0, k)); if (/s$/.test(ts[0].f)) INC = { f: 'eles', raw: '?' }; } ts = ts.slice(k); }
    }
    for (const g of grupoVerbal(ts, 0)) {
      const resto = ts.slice(g.fim), n = lista(resto) && nominal(resto), copula = COPULAS.has(g.lema);
      const eq = p => g.pessoas.includes(p);
      // Quem ou o que faz isto ao que vem a seguir?
      if (!prep && !circ && !local) juntar(oracao([INC, ...ts], null), 'sujeito');
      // A quem ou a que é que aquilo faz isto?
      const plural = n && (n.plural || (!n.det && Lexico.singular(resto.at(-1).f) !== resto.at(-1).f));
      if (n && !(copula && !prep && !local && !circ && !n.pronome) && (eq(plural ? '3p' : '3s') || n.pronome))
        saida.push({ ...afirmacoes({ ...g, sujeito: resto, objecto: null, prep: null, extras: [] })[0], falta: circ ? 'circunstancia' : 'objecto', prepPedida: prep, local });
      // "Quando fica a rua molhada?": o sujeito e o que se diz dele vêm depois do verbo
      if (circ || local) for (let k = 1; k < resto.length; k++) if (nominal(resto.slice(0, k)))
        juntar(oracao([...resto.slice(0, k), ...ts.slice(0, g.fim), ...resto.slice(k)], null), circ ? 'circunstancia' : null);
      if (!resto.length && (eq('1s') || eq('2s')) && !eq('3s'))
        saida.push({ ...afirmacoes({ ...g, sujeito: [{ f: eq('1s') ? 'eu' : 'tu', raw: eq('1s') ? 'eu' : 'tu' }], objecto: null, prep: null, extras: [] })[0], falta: circ ? 'circunstancia' : 'objecto', prepPedida: prep });
    }
    // "Porque a terra é um planeta?": a afirmação inteira vem a seguir
    if (causa) { const o = oracao(ts, null).filter(x => !x.omitido && !x.posposto); if (o.length) { saida.length = 0; juntar(o, 'circunstancia'); } }
    // "O que o gato come?"
    if (!saida.length) for (let i = 1; i < ts.length; i++) if (nominal(ts.slice(0, i))) for (const g of grupoVerbal(ts, i)) {
      const c = complementos(ts.slice(g.fim), false);
      if (c) saida.push({ ...afirmacoes({ ...g, sujeito: ts.slice(0, i), objecto: c.objecto, prep: c.prep, extras: c.extras })[0], falta: circ ? 'circunstancia' : 'objecto', prepPedida: prep, local });
    }
    return saida.map(q => ({ ...q, classe, quantos, quando: m[1] === 'quando' }));
  }

  // Uma pergunta de sim ou não com várias afirmações, dividida numa pergunta para cada
  function repartir(entrada) {
    const l = /\?/.test(entrada) ? ler(String(entrada).split('?')[0]) : { afirmacoes: [] };
    return l.afirmacoes.length > 1 ? l.afirmacoes.map(a => descrever([a]) + '?') : [];
  }

  // "Bombear é impulsionar ou empurrar": só infinitivos, sem artigos. Devolve os verbos.
  function sinonimos(entrada) {
    const f = palavras(entrada).map(t => t.f).filter(f => f !== '.');
    if (f[1] !== 'é' || f.length < 3) return null;
    const verbos = f.filter((_, i) => i % 2 === 0), ligacoes = f.filter((_, i) => i % 2 === 1).slice(1);
    return ligacoes.every(x => x === 'ou' || x === 'e' || x === ',') && verbos.every(v => Lexico.verbo(v).some(x => x.tempo === 'n')) ? verbos : null;
  }

  // Uma pergunta que compara quantidades: só diz o que se pede. As contas são de quem tem os factos.
  function compararQuantidades(entrada) {
    const t = String(entrada).trim().replace(/[\s?.!]+$/, ''), V = '(\\S+)', verbo = w => { const l = formasVerbais(w.toLowerCase()).filter(finito).map(v => v.lema); return l.some(x => COPULAS.has(x)) ? null : l[0]; }, sinal = w => /^mais|^pelo/i.test(w) ? 1 : -1;
    let m = t.match(new RegExp(`^(?:quem|o que|qual(?: é o que)?|que \\S+) ${V} (mais|menos)(?: (\\S+))?$`, 'i'));
    if (m && verbo(m[1])) return { tipo: 'maximo', verbo: verbo(m[1]), sinal: sinal(m[2]), entidade: m[3] || null };
    m = t.match(new RegExp(`^(.+?) ${V} (mais|menos)(?: (?!do que|que)(\\S+))? (?:do )?que (.+)$`, 'i'));
    if (m && verbo(m[2])) return { tipo: 'comparar', a: m[1], verbo: verbo(m[2]), sinal: sinal(m[3]), entidade: m[4] || null, b: m[5] };
    m = t.match(new RegExp(`^(.+?) ${V} (mais de|menos de|pelo menos|no máximo) (.+)$`, 'i'));
    const n = m && verbo(m[2]) && Numeros.quantidade(m[4]);
    return n?.entidade ? { tipo: 'limite', a: m[1], verbo: verbo(m[2]), sinal: sinal(m[3]), inclui: /^(pelo|no)/i.test(m[3]), valor: n.valor, entidade: n.entidade } : null;
  }

  // A mesma pergunta dita de outra maneira. Só se usa se a primeira leitura não der
  // resposta, e nunca perde uma condição: passa-a para "com ...", que tem de ser provada.
  function outrasFormas(entrada) {
    let t = String(entrada).trim().replace(/[\s?.!]+$/, '');
    const v = [], por = x => { if (x && x !== t && !v.includes(x)) v.push(t = x); };
    por(t.replace(/^(?:por favor,? )?(?:explica|diz|conta|mostra)(?:-me| me)? /i, ''));
    por(t.replace(/,? ou não$/i, ''));
    por(t.replace(/^(?:é|será) possível (?:que )?(.+)$/i, (_, r) => {
      const ts = r.split(' '), k = ts.findIndex(w => formasVerbais(w.toLowerCase()).some(x => /^[ns]$/.test(x.tempo)) && !Lexico.analisar(w.toLowerCase())?.nome);
      const l = k > 0 && formasVerbais(ts[k].toLowerCase()).find(x => /^[ns]$/.test(x.tempo)).lema;
      return l ? [...ts.slice(0, k), /^(os|as) /i.test(r) ? 'podem' : 'pode', l, ...ts.slice(k + 1)].join(' ') : _;
    }));
    por(t.replace(/(?<= )(?:consegue|é capaz de)(?= \S+r( |$))/i, 'pode').replace(/(?<= )(?:conseguem|são capazes de)(?= \S+r( |$))/i, 'podem'));
    por(t.replace(/(?<= )(vai|irá|vão|irão) (\S+r)(?= |$)/i, (_, a, w) => (formasVerbais(w.toLowerCase()).some(x => x.tempo === 'n') && Lexico.conjugar(w.toLowerCase(), 'p', /o$/i.test(a) ? '3p' : '3s')) || _));
    por(t.replace(/(?<= )(fica|ficam) (\S+d[oa]s?)(?= |$)/i, (_, a, w) => { const x = formasVerbais(w.toLowerCase()).find(x => x.tempo === 'x'); return (x && Lexico.conjugar(x.lema, 'p', /m$/i.test(a) ? '3p' : '3s')) || _; }));
    const C = /(?:se|quando) (?:houver |há |(?:o |a |os |as )?(\S+) (?:for|é|está|estiver|fica|ficar|forem|são|estiverem) )(.+?)/.source;
    por(t.replace(new RegExp(`^${C}, (.+)$`, 'i'), (_, n, a, q) => `${q} com ${[n, a].filter(Boolean).join(' ')}`));
    por(t.replace(new RegExp(`^([^,]+?),? ${C}$`, 'i'), (_, q, n, a) => `${q} com ${[n, a].filter(Boolean).join(' ')}`));
    const ts = t.match(/^com (.+)$/i)?.[1].split(/,? /);
    if (ts) for (let k = ts.length - 2; k > 0; k--) if (nominal(palavras(ts.slice(0, k).join(' '))) && oracao(palavras(ts.slice(k).join(' ')), null).length) { por(`${ts.slice(k).join(' ')} com ${ts.slice(0, k).join(' ')}`); break; }
    return v.map(x => x + '?');
  }

  // Palavras que o léxico não conhece, para sugerir a que se queria escrever
  const estranhas = entrada => palavras(entrada).filter(desconhecida).map(t => t.f);

  const eNome = x => { const ts = palavras(x); return ts.length > 0 && !!nominal(ts); };

  const formasDe = w => [...new Set(formasVerbais(String(w).toLowerCase()).map(v => v.lema))];

  return { formasDe, outrasFormas, compararQuantidades, eNome, eRegra, estranhas, ler, perguntar, repartir, sinonimos, referentes, descrever, palavras };
})();
