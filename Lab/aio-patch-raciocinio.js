// ============================================================================
// AIO-PATCH — RACIOCÍNIO
// O catálogo de regras e o motor que as aplica. Só lê: não escreve na memória.
// O PropositionStore entrega-lhe os factos ensinados e pergunta-lhe se uma
// afirmação se segue deles.
//
//   Raciocinio.criar(memoria).provar(afirmacao) →
//     { veredicto: 1 | -1 | 0, directo, conflito, premissas, regras, confianca, excepcoes, geral }
//
// Princípio: uma conclusão só sai de uma regra do catálogo, com as premissas à
// vista. Sem regra não há conclusão, por mais provável que pareça.
// ============================================================================
const CATALOGO = {
  // A é B, B é C → A é C. Também com "nenhum B é C" → A não é C.
  classe:       { nome: 'pertença a uma classe', forca: 1 },
  // Luanda é a capital de Angola: os dois nomes designam o mesmo
  identidade:   { nome: 'identidade', forca: 1 },
  // Todos os B fazem X, A é B → A faz X. Só com "todos" ou "nenhum".
  universal:    { nome: 'regra universal', forca: 1 },
  // Todo o B que tem X é Y, A é B e tem X → A é Y. Todas as condições têm de estar provadas.
  condicional:  { nome: 'regra com condições', forca: 1 },
  // B tem X, A é B → A tem X, salvo se houver uma excepção mais específica
  heranca:      { nome: 'herança', forca: 0.8, excepcoes: true },
  // A r B, B r C → A r C
  transitiva:   { nome: 'relação transitiva', forca: 0.8, excepcoes: true },
  comparacao:   { nome: 'comparação', forca: 1 },
  simetrica:    { nome: 'relação simétrica', forca: 1 },
  // A faz parte de B → B tem A
  inversa:      { nome: 'relação inversa', forca: 1 },
  // A tem B, B é C → A tem um C
  generalizar:  { nome: 'generalização', forca: 1 },
  // Nenhum B é C, A é C → A não é B
  disjuncao:    { nome: 'classes incompatíveis', forca: 1 },
};

// O que cada relação permite. Uma relação que não está aqui (gostar, comer,
// poder voar...) só passa de uma classe para os seus membros com "todos".
const PROPRIEDADES = {
  IS:       { herda: true, generaliza: false },
  HAS:      { herda: true, generaliza: true },
  CONTAINS: { herda: true, generaliza: true, transitiva: true },
  REQUIRES: { herda: true, transitiva: true },
  PART_OF:  { transitiva: true },
  CAUSES:   { transitiva: true, generaliza: true },
  ENABLES:  { transitiva: true },
  OPPOSES:  { simetrica: true },
  SIMILAR:  { simetrica: true }, 'parecer (passiva) com': { simetrica: true }, // "é parecido com"
  PREVENTS: {},                       // quem impede quem impede não impede
  comer:    { generaliza: true }, beber: { generaliza: true },
  'ficar em': { transitiva: true, forca: 1 },
};

const Raciocinio = (() => {
  const set = s => new Set(s.split(' '));
  // Dizem algo sobre a espécie inteira, e não sobre cada membro
  const DA_ESPECIE = set('raro rara comum extinto extinta abundante numeroso numerosa frequente escasso escassa diverso diversa variado variada popular endémico endémica nativo nativa');
  const NOMES_DA_ESPECIE = set('espécie raça tipo género classe categoria família variedade ordem símbolo palavra conceito nome grupo conjunto parte metade maioria');
  // "O céu é azul" e "o azul é uma cor" não fazem do céu uma cor
  const QUALIDADES = set('cor qualidade característica propriedade estado forma sabor sentimento emoção temperatura defeito virtude adjectivo tamanho');
  const NAO_SUBSECTIVOS = set('falso falsa suposto suposta alegado alegada artificial imaginário imaginária antigo antiga futuro futura');
  const POSSESSIVO = /^(meu|minha|teu|tua|seu|sua|nosso|nossa|este|esta|esse|essa|aquele|aquela) (.+)$/;
  const MAX_NOS = 200;
  const fam = r => r === 'CATEGORY' ? 'IS' : r;
  const adjectivo = w => { const a = Lexico.analisar(w); return !!a?.adjectivo; };
  const soAdjectivo = w => { const a = Lexico.analisar(w); return !!a?.adjectivo && !a.nome; };
  const raiz = w => w.replace(/[oa]$/, '');

  // Pelo léxico ou pela maiúscula: "a Marta" é uma pessoa, embora marta seja um animal
  const nomeProprio = p => { const a = Lexico.analisar(String(p.subject).toLowerCase().split(' ')[0]); return (!!a?.proprio && !a.nome) || /(^| )\p{Lu}/u.test(p.superficie?.s || ''); };
  const NUMERO = /^(\d\S*|uma?|dois?|duas?|três?|quatro|cinco|seis?|sete|oito|nove|dez|onze|doze|vinte|trinta|cem|mil) (?=.)/; // a chave está no singular
  // "não tem muitos amigos" não diz que não tem amigos
  const quantoDe = p => (String(p.superficie?.o || '').toLowerCase().match(/^(?:(?:de|em|a|com|por|para) )?(muit|pouc|tod|vári|cert|algu)/) || [])[1] || '';
  const mesmaQuantidade = (p, c) => { const f = quantoDe(p), q = quantoDe(c); return f === q || (p.polarity === 1 ? !q : !f); };

  function regraDe(rel, prep) { return PROPRIEDADES[rel] || PROPRIEDADES[rel + (prep ? ' ' + prep : '')] || {}; }

  // Uma regra geral não sai de um caso particular, passado, situado ou incompleto
  const geral = p => !p.context && !p.qualifier && !p.parcial && !p.tempo && !p.complementos?.length && !!p.subject;
  const universal = p => /^(todos|nenhum)$/.test(p.quantificador || '');

  // O que diz "A é B": uma classe, a mesma coisa com outro nome, ou uma qualidade
  function tipoDe(p, chave) {
    if (fam(p.relation) !== 'IS' || !p.object) return null;
    const o = chave(p.object).split(' '), dito = p.superficie?.o || '';
    if (p.relation === 'CATEGORY') return NOMES_DA_ESPECIE.has(o[0]) ? 'especie' : 'classe';
    const a = Lexico.analisar(o[0]);
    if (/^(o|a|os|as) /i.test(dito) || (a?.proprio && !a.nome && !a.adjectivo) || (/^\p{Lu}/u.test(dito) && !a?.nome)) return 'identidade';
    if (NOMES_DA_ESPECIE.has(o[0])) return 'especie';
    if (/^uma?s? /i.test(dito)) return 'classe';
    if (DA_ESPECIE.has(o[0])) return 'especie';
    if (soAdjectivo(o[0])) return 'qualidade';
    return adjectivo(o[0]) ? 'ambiguo' : 'classe';   // "é médico", "é azul"
  }

  // "ser mais alto que" → { eixo: 'alt', sinal: 1 }
  function comparacao(rel) {
    const m = String(rel).match(/^\S+ (?:(mais|menos) (\S+)|(maior|menor|melhor|pior)(?:es)?) que$/);
    if (!m) return null;
    return m[1] ? { eixo: raiz(m[2].replace(/s$/, '')), sinal: m[1] === 'mais' ? 1 : -1 }
      : { eixo: /^m(aior|enor)$/.test(m[3]) ? 'tamanho' : 'qualidade', sinal: /^(maior|melhor)$/.test(m[3]) ? 1 : -1 };
  }

  // Composição de duas premissas, para a inferência que é guardada na memória
  // e para rever conclusões antigas. Devolve o código da relação, ou null.
  function compor(a, b) {
    if (a.polarity !== 1) return null;
    const ra = fam(a.relation), rb = fam(b.relation);
    if (ra === 'IS') {
      if (rb === 'IS') return a.relation === 'IS' && b.relation === 'IS' ? 'IS' : 'CATEGORY';
      return regraDe(b.relation, b.preposicao).herda || universal(b) ? b.relation : null;
    }
    return b.polarity === 1 && a.relation === b.relation && regraDe(a.relation, a.preposicao).transitiva ? a.relation : null;
  }

  // memoria: { chave, porSujeito(chave), porObjecto(chave) } só com factos ensinados e utilizáveis
  // regras: os factos que só valem com condições ("todo o X que A é Y")
  function criar({ chave, porSujeito, porObjecto, regras = [] }) {
    const _sobe = new Map(), emCurso = new Set();

    // As condições da regra verificam-se em s? Devolve as premissas, ou o que falta saber.
    function satisfaz(s, R) {
      const k = s + '|' + R.id;
      if (emCurso.has(k)) return { ok: false, falta: null };
      emCurso.add(k);
      try {
        const classe = R.subject === 'tudo' ? null : chave(R.subject), premissas = [], falta = [];
        if (classe) { const no = acima(s).get(classe); if (no) premissas.push(...no.via); else falta.push({ classe: R.subject }); }
        for (const x of R.condicoes) {
          const r = decidir(derivar({ ...x, s, o: x.object ? chave(x.object) : null, rel: fam(x.relation) }));
          if (r.veredicto === x.polarity) premissas.push(...r.premissas);
          else if (r.veredicto) return { ok: false, falta: null };   // sabe-se que não se verifica
          else falta.push(x);
        }
        return { ok: !falta.length, falta, premissas: [...new Set(premissas)] };
      } finally { emCurso.delete(k); }
    }

    // "É médico" e "é azul" têm a mesma forma. Só conta como classe se houver sinal
    // disso no que foi ensinado, e nunca se for dado como cor, estado ou outra qualidade.
    function usadaComoClasse(p, t, o) {
      if (t !== 'ambiguo' && t !== 'qualidade') return false;
      const sobre = porSujeito(o);
      if (sobre.some(q => fam(q.relation) === 'IS' && q.object && QUALIDADES.has(chave(q.object).split(' ')[0]))) return false;
      return (t === 'ambiguo' && (nomeProprio(p) || p.superficie === null)) || sobre.some(q => q.polarity === 1 && tipoDe(q, chave) === 'classe' || /^(todos |todas )?(os|as) /i.test(q.superficie?.s || '')) ||
        porObjecto(o).some(q => tipoDe(q, chave) === 'classe' && chave(q.object) === o);
    }

    // Tudo o que um conceito é: ele próprio, os outros nomes e as classes acima.
    // Cada nó guarda o caminho de premissas e quantos degraus de classe subiu.
    function acima(s) {
      if (_sobe.has(s)) return _sobe.get(s);
      const nos = new Map([[s, { via: [], degraus: 0 }]]), fila = [s];
      _sobe.set(s, nos);
      const visitar = (k, via, degraus) => { if (!nos.has(k) && nos.size < MAX_NOS) { nos.set(k, { via, degraus }); fila.push(k); } };
      while (fila.length) {
        const n = fila.shift(), { via, degraus } = nos.get(n);
        const m = n.match(POSSESSIVO); if (m) visitar(m[2], via, degraus + 1);
        const w = n.split(' '); // "gato preto" é um gato; "gato falso" não
        if (w.length > 1 && !m && Lexico.analisar(w[0])?.nome && w.slice(1).every(x => soAdjectivo(x) && !NAO_SUBSECTIVOS.has(x))) visitar(w[0], via, degraus + 1);
        for (const p of porSujeito(n)) {
          if (p.polarity !== 1 || !geral(p)) continue;
          const t = tipoDe(p, chave), o = p.object && chave(p.object);
          // "A Eva é aluna", "os alunos são...": o mesmo nome no feminino, mas só para pessoas
          if (/[^e]a$/.test(o || '') && t && t !== 'identidade' && !/^uma /i.test(p.superficie?.o || '') && nomeProprio(p) && Lexico.analisar(o.slice(0, -1) + 'o')?.nome) visitar(o.slice(0, -1) + 'o', [...via, p], degraus + 1);
          if (t === 'classe') visitar(o, [...via, p], degraus + 1);
          else if (t === 'identidade' && degraus === 0) visitar(o, [...via, p], 0);
          else if (usadaComoClasse(p, t, o)) visitar(o, [...via, p], degraus + 1);
        }
        if (degraus === 0) for (const p of porObjecto(n))
          if (p.polarity === 1 && geral(p) && chave(p.object) === n && tipoDe(p, chave) === 'identidade') visitar(chave(p.subject), [...via, p], 0);
        // Esgotado o que foi dito, as regras com condições podem dar mais uma classe
        if (!fila.length) for (const R of regras) {
          const o = R.object && chave(R.object);
          if (R.polarity !== 1 || nos.has(o) || !['classe', 'ambiguo'].includes(tipoDe(R, chave)) || porSujeito(s).some(p => p.polarity === -1 && fam(p.relation) === 'IS' && p.object && chave(p.object) === o)) continue;
          const r = satisfaz(s, R);
          if (r.ok) visitar(o, [...r.premissas, R], 1);
        }
      }
      return nos;
    }

    // O objecto guardado responde ao objecto pedido? Afirmar "luz própria" afirma
    // "luz"; negar "luz" nega "luz própria". O contrário não.
    function mesmoObjecto(p, c, o = c.o) {
      // "a Terra possui a sua lua" diz que tem lua
      const semDono = x => x && c.rel === 'HAS' ? x.replace(/^(seu|sua)s? /, '') : x;
      const g = p.object ? semDono(chave(p.object)) : null; o = semDono(o);
      if (!mesmaQuantidade(p, c)) return false;
      if (g === o) return true;
      const especifico = (a, b) => { if (NUMERO.test(a) && !NUMERO.test(b)) { a = a.replace(NUMERO, ''); if (a === b) return true; } const w = a.split(' '); return w[0] === b && w.length > 1 && ((fam(p.relation) === 'HAS' && /^d[eoa]s?$/.test(w[1])) || w.slice(1).every(x => adjectivo(x) && !NAO_SUBSECTIVOS.has(x))); };
      if (!g || !o) return fam(p.relation) !== 'IS' && (p.polarity === 1 ? !o : !g);
      if (fam(p.relation) === 'IS' && adjectivo(g) && adjectivo(o) && g.length > 3 && raiz(g) === raiz(o)) return true;
      return p.polarity === 1 ? especifico(g, o) : especifico(o, g);
    }
    const mesmaRelacao = (p, c) => {
      const prep = (p.preposicao || null) === (c.preposicao || null), nativa = /^[A-Z_]+$/.test(c.rel);
      if (fam(p.relation) === c.rel && (nativa || prep)) return true;
      if (c.rel === 'HAS' && p.relation === 'CONTAINS') return true;
      return !!c.predicate && p.predicate === c.predicate && prep && !/^(ser|estar|ter)$/.test(c.predicate);
    };
    const PASSADO = set('r i');
    const mesmoTempo = (a, b) => (a || null) === (b || null) || (PASSADO.has(a) && PASSADO.has(b));
    const palavras = x => String(x || '').toLowerCase().match(/[\p{L}\d-]+/gu) || [];
    const condicoes = x => palavras([x.context, ...(x.complementos || [])].filter(Boolean).join(' ')).map(chave).sort().join(' ');
    // Um facto directo tem de valer nas mesmas condições. "Vende fruta no mercado"
    // afirma que vende fruta; "é invisível na água" não afirma que é invisível.
    const mesmasCondicoes = (p, c) => condicoes(p) === condicoes(c) ||
      (!condicoes(c) && !p.context && p.polarity === 1 && !['IS', 'HAS'].includes(fam(p.relation)) && !/^(estar|ficar|parecer)/.test(p.relation));

    // Caminhos numa relação transitiva ou numa comparação
    function caminho(de, ate, vizinhos) {
      const visto = new Set([de]), fila = [[de, []]];
      while (fila.length && visto.size < MAX_NOS) {
        const [n, via] = fila.shift();
        for (const [k, p] of vizinhos(n)) {
          if (visto.has(k)) continue; visto.add(k);
          if (k === ate) return [...via, p];
          fila.push([k, [...via, p]]);
        }
      }
      return null;
    }
    const passos = (rel, prep) => n => porSujeito(n).filter(p => p.relation === rel && p.polarity === 1 && p.object && geral(p) && (/^[A-Z]/.test(rel) || p.preposicao === prep)).map(p => [chave(p.object), p]);
    const maiores = eixo => n => [
      ...porSujeito(n).filter(p => p.polarity === 1 && geral(p) && p.object && comparacao(p.relation)?.eixo === eixo && comparacao(p.relation).sinal === 1).map(p => [chave(p.object), p]),
      ...porObjecto(n).filter(p => p.polarity === 1 && geral(p) && chave(p.object) === n && comparacao(p.relation)?.eixo === eixo && comparacao(p.relation).sinal === -1).map(p => [chave(p.subject), p])];

    // Tudo o que se pode derivar sobre a afirmação, a favor e contra
    function derivar(c) {
      const v = [], gerais = [], nos = acima(c.s), props = regraDe(c.rel, c.preposicao);
      const juntar = (polaridade, no, premissas, regra, forca) => v.push({ polaridade, no, premissas: [...new Set(premissas)], regra, forca: forca || CATALOGO[regra].forca });
      const situado = !!condicoes(c) || !!c.tempo;
      for (const [n, { via, degraus }] of nos) for (const p of porSujeito(n)) {
        if (!mesmaRelacao(p, c)) continue;
        if (degraus === 0) {
          if (!mesmoTempo(p.tempo, c.tempo) || p.parcial || !mesmasCondicoes(p, c)) continue;
          if (mesmoObjecto(p, c)) { juntar(p.polarity, n, [...via, p], 'identidade'); if (!via.length) v.at(-1).directo = true; continue; }
        } else {
          if (situado || !geral(p)) continue;
          if (mesmoObjecto(p, c)) {
            const t = tipoDe(p, chave);
            if (t === 'classe') juntar(p.polarity, n, [...via, p], 'classe');
            else if (universal(p)) juntar(p.polarity, n, [...via, p], 'universal');
            else if (t === 'especie' || t === 'identidade') continue;
            else if (props.herda && !NOMES_DA_ESPECIE.has((c.o || '').split(' ').at(-1))) juntar(p.polarity, n, [...via, p], 'heranca');
            else gerais.push({ polaridade: p.polarity, no: n, premissas: [...via, p] });
            continue;
          }
        }
        // "tem um gato" e "o gato é um animal" → "tem um animal"
        if (!situado && props.generaliza && p.object && c.o && geral(p) && !quantoDe(p) && !quantoDe(c) && (degraus === 0 || props.herda || universal(p))) {
          const [baixo, alto] = p.polarity === 1 ? [chave(p.object), c.o] : [c.o, chave(p.object)];
          const x = acima(baixo).get(alto);
          if (x?.via.length) juntar(p.polarity, n, [...via, p, ...x.via], 'generalizar', degraus ? CATALOGO.heranca.forca : 1);
        }
      }
      const porSaber = [];
      if (!situado) for (const R of regras) {
        if (!mesmaRelacao(R, c) || !mesmoObjecto(R, c)) continue;
        const r = satisfaz(c.s, R);
        if (r.ok) juntar(R.polarity, R.subject === 'tudo' ? 'tudo' : chave(R.subject), [...r.premissas, R], 'condicional');
        else if (r.falta && r.premissas.length) porSaber.push({ regra: R, falta: r.falta, premissas: r.premissas });
      }
      if (situado || !c.o) return { v, gerais, nos, porSaber };

      if (props.transitiva) { const x = caminho(c.s, c.o, passos(c.rel, c.preposicao)); if (x?.length > 1) juntar(1, c.s, x, 'transitiva', props.forca); }
      const cmp = comparacao(c.rel);
      if (cmp) {
        const [a, b] = cmp.sinal === 1 ? [c.s, c.o] : [c.o, c.s];
        const sim = caminho(a, b, maiores(cmp.eixo)), nao = caminho(b, a, maiores(cmp.eixo));
        if (sim) juntar(1, c.s, sim, 'comparacao');
        if (nao) juntar(-1, c.s, nao, 'comparacao');
      }
      if (c.rel === 'HAS' || c.rel === 'CONTAINS') { const x = caminho(c.o, c.s, passos('PART_OF')); if (x) juntar(1, c.s, x, 'inversa'); }
      if (props.simetrica) for (const p of porSujeito(c.o)) if (p.relation === c.rel && geral(p) && p.object && chave(p.object) === c.s) juntar(p.polarity, c.s, [p], 'simetrica');
      if (c.rel === 'IS') {
        const x = nos.get(c.o);
        if (x && !v.some(d => d.polaridade === 1)) juntar(1, c.s, x.via, x.degraus ? 'classe' : 'identidade');
        for (const [n, o] of acima(c.o)) for (const p of porSujeito(n))
          if (p.polarity === -1 && geral(p) && p.object && ['classe', 'ambiguo', 'qualidade'].includes(tipoDe(p, chave)) && nos.has(chave(p.object)))
            juntar(-1, chave(p.object), [...nos.get(chave(p.object)).via, p, ...o.via], 'disjuncao');
      }
      return { v, gerais, nos, porSaber };
    }

    const confianca = d => +d.premissas.reduce((t, p) => t * p.confidence, d.forca).toFixed(3);
    const NADA = { veredicto: 0, premissas: [], regras: [] };
    const resultado = d => ({ veredicto: d.polaridade, directo: !!d.directo, premissas: d.premissas, regras: d.directo ? [] : [d.regra], confianca: confianca(d), excepcoes: !d.directo && d.forca < 1 });

    // afirmacao: { subject, predicate, object, relation: { code }, preposicao, tempo, complementos, context, quantificador }
    // O veredicto é sobre a forma afirmativa; quem pergunta trata da negação.
    function provar(a) {
      const c = { ...a, s: chave(a.subject), o: a.object ? chave(a.object) : null, rel: fam(a.relation.code) };
      if (c.quantificador && !/^(nenhum|todos|alguns|nem todos)$/.test(c.quantificador)) return NADA;
      if (c.quantificador) return provarQuantidade(c);
      const d = derivar(c), r = decidir(d, c.razao);
      if (r.veredicto || r.conflito || r.geral || !d.porSaber?.length) return r;
      return { ...r, porSaber: d.porSaber.sort((a, b) => a.falta.length - b.falta.length)[0] };
    }

    // razao: quem pergunta "porquê" quer as premissas, e não o próprio facto repetido
    function decidir({ v, gerais }, razao = false) {
      const directos = v.filter(d => d.directo);
      if (directos.length) {
        const [f] = directos, outras = razao ? v.filter(d => !d.directo && d.polaridade === f.polaridade && !d.premissas.includes(f.premissas.at(-1))) : [];
        return resultado(outras.sort((d, e) => confianca(e) - confianca(d))[0] || f);
      }
      // O mais específico vence: o que se sabe do pinguim passa à frente do que se sabe das aves
      const vencidas = [], maisGeral = (d, e) => d.no !== e.no && d.no === 'tudo' || d.no !== e.no && e.no !== 'tudo' && acima(e.no).has(d.no) && !acima(d.no).has(e.no);
      let ficam = v.filter(d => { const e = [...v, ...gerais].find(e => e.polaridade !== d.polaridade && maisGeral(d, e)); if (e) vencidas.push([d, e]); return !e; });
      const pro = ficam.filter(d => d.polaridade === 1), contra = ficam.filter(d => d.polaridade === -1);
      if (pro.length && contra.length) return { ...NADA, conflito: [pro[0], contra[0]], premissas: [...pro[0].premissas, ...contra[0].premissas] };
      ficam.sort((d, e) => confianca(e) - confianca(d));
      if (ficam.length) return resultado(ficam[0]);
      // Só o geral mais específico interessa a quem pergunta
      const g = gerais.find(d => !gerais.some(e => maisGeral(d, e)));
      return g ? { ...NADA, geral: g, premissas: g.premissas } : NADA;
    }

    // O que se diria desta afirmação se só se olhasse para as classes acima: a regra
    // de que o facto é excepção ("as aves voam", para "os pinguins não voam")
    function regraContrariada(a, polaridade) {
      const c = { ...a, s: chave(a.subject), o: a.object ? chave(a.object) : null, rel: fam(a.relation.code) };
      if (c.quantificador) return null;
      const { v, gerais } = derivar(c);
      return [...v, ...gerais].find(d => d.no !== c.s && !d.directo && d.polaridade === -polaridade && d.regra !== 'disjuncao') || null;
    }

    // Os membros conhecidos de uma classe, para contra-exemplos
    function abaixo(s) {
      const vistos = new Set([s]), fila = [s], r = [];
      while (fila.length && vistos.size < MAX_NOS) {
        const n = fila.shift();
        for (const p of porObjecto(n)) {
          const k = chave(p.subject);
          if (vistos.has(k) || p.polarity !== 1 || !geral(p) || !acima(k).has(s)) continue;
          vistos.add(k); fila.push(k); r.push(k);
        }
      }
      return r;
    }

    // "Todos os X fazem Y?", "Algum X faz Y?" O veredicto já inclui o quantificador.
    function provarQuantidade(c) {
      const q = c.quantificador, inverter = r => ({ ...r, veredicto: -r.veredicto });
      if (q === 'nem todos') return inverter(provarQuantidade({ ...c, quantificador: 'todos', polarity: 1 }));
      const sinal = q === 'nenhum' ? -1 : c.polarity || 1;          // "nenhum gato voa" = todos não voam
      const { v, gerais } = derivar(c);
      const forte = d => ['classe', 'universal', 'disjuncao'].includes(d.regra) || (d.directo && (universal(d.premissas.at(-1)) || tipoDe(d.premissas.at(-1), chave) === 'classe'));
      const parciais = porSujeito(c.s).filter(p => p.parcial && mesmaRelacao(p, c) && mesmoObjecto(p, c) && !p.tempo && !p.context && /^(alguns|nem todos)$/.test(p.quantificador || ''));
      const exemplo = alvo => {
        for (const p of parciais) if (p.polarity === alvo) return { veredicto: 1, premissas: [p], directo: true, regras: [], confianca: p.confidence };
        const d = v.find(d => d.polaridade === alvo && d.no === c.s) || v.find(d => d.polaridade === alvo && forte(d));
        if (d) return resultado({ ...d, polaridade: 1 });
        for (const k of abaixo(c.s)) { const r = decidir(derivar({ ...c, s: k, quantificador: null })); if (r.veredicto === alvo) return { ...r, veredicto: 1, directo: false, regras: ['classe'], premissas: [...new Set([...acima(k).get(c.s).via, ...r.premissas])] }; }
        return null;
      };
      if (q === 'alguns') {
        const e = exemplo(sinal); if (e) return { ...e, veredicto: sinal };
        const d = v.find(d => d.polaridade === -sinal && forte(d));
        return d ? { ...resultado(d), veredicto: -sinal } : NADA;
      }
      const contra = exemplo(-sinal); if (contra) return { ...contra, veredicto: -sinal, contraExemplo: true };
      const d = v.find(d => d.polaridade === sinal && forte(d));
      if (d) return { ...resultado(d), veredicto: sinal };
      const g = v.find(d => d.polaridade === sinal) || gerais.find(d => d.polaridade === sinal);
      return g ? { ...NADA, geral: g, premissas: g.premissas } : NADA;
    }

    // O que se herda numa relação, para "O que tem o pardal?"
    function herdados(a) {
      const c = { ...a, s: chave(a.subject), rel: fam(a.relation.code) }, certos = [], gerais = [];
      for (const [n, { degraus }] of acima(c.s)) if (n !== c.s) for (const p of porSujeito(n)) {
        if (!p.object || !mesmaRelacao(p, c) || (degraus && !geral(p))) continue;
        const r = provar({ ...a, object: p.object, preposicao: p.preposicao, quantificador: null });
        if (r.veredicto === p.polarity) certos.push({ p, r }); else if (r.geral) gerais.push(r.geral);
      }
      return { certos, gerais };
    }

    return { provar, herdados, regraContrariada, acima };
  }

  return { criar, compor, comparacao, tipoDe, quantoDe };
})();
