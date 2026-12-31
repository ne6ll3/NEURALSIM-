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
  // B tem X, A é B → em princípio, A tem X, salvo se houver uma excepção mais específica.
  // Força abaixo de 1: a resposta leva sempre reserva, e o que se conclui a partir dela também
  heranca:      { nome: 'herança', forca: 0.8, excepcoes: true },
  // A r B, B r C → A r C
  transitiva:   { nome: 'relação transitiva', forca: 0.8, excepcoes: true },
  comparacao:   { nome: 'comparação', forca: 1 },
  simetrica:    { nome: 'relação simétrica', forca: 1 },
  // A faz parte de B → B tem A
  inversa:      { nome: 'relação inversa', forca: 1 },
  // A tem B, B é C → A tem um C
  generalizar:  { nome: 'generalização', forca: 1 },
  // X congela Y → Y congela. Só com verbos em que quem sofre a acção também a faz sozinho
  causativa:    { nome: 'efeito da acção', forca: 1 },
  // A faz X → A pode fazer X
  possibilidade: { nome: 'o que se faz é possível', forca: 1 },
  // Nenhum B é C, A é C → A não é B
  quantidade:   { nome: 'comparação de quantidades', forca: 1 },
  definicao:    { nome: 'definição', forca: 1 },
  disjuncao:    { nome: 'classes incompatíveis', forca: 1 },
};

// O que cada relação permite, e o que não permite. "transitiva" conclui; "encadeia" só mostra a
// cadeia (A causa B, B causa C) e nunca conclui que A causa C: falta saber se um chega para o outro.
// Uma relação que não está aqui (gostar, comer,
// poder voar...) só passa de uma classe para os seus membros com "todos".
const PROPRIEDADES = {
  IS:       { herda: true, generaliza: false },
  HAS:      { herda: true, generaliza: true },
  CONTAINS: { herda: true, generaliza: true, transitiva: true },
  REQUIRES: { herda: true, encadeia: true },
  PART_OF:  { transitiva: true },
  CAUSES:   { encadeia: true, generaliza: true },
  ENABLES:  { encadeia: true },
  'depender de': { encadeia: true },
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
  // "O frio congela a água" e "a água congela": o mesmo acontecimento, visto dos dois lados
  const INCOATIVOS = set('congelar descongelar derreter fundir solidificar queimar arder ferver aquecer arrefecer esfriar secar molhar partir quebrar rachar evaporar condensar dissolver dilatar contrair encolher esticar amolecer endurecer enferrujar oxidar apodrecer amadurecer explodir rebentar acender apagar abrir fechar encher esvaziar afundar crescer engordar enfraquecer dobrar rasgar entortar escurecer clarear cicatrizar');
  const incoativo = p => { const m = String(p || '').replace(/-se$/, ''); return INCOATIVOS.has(m.replace(/^poder /, '')) ? m : null; };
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
  // "porque ..." explica o facto, não o limita: "o álcool não congela porque tem etanol" vale sempre
  const contexto = p => /^(porque|pois|já que|visto que|uma vez que)(?= )/i.test(p.context || '') ? null : p.context;
  // "os líquidos", "a madeira": a acção recai sobre a classe toda, e não sobre um caso
  const todaAClasse = p => { const o = p.superficie?.o || ''; return /^(tod[oa]s )?(os|as) /i.test(o) || (/^(o|a) (?=\p{Ll})/u.test(o) && !nomeProprio(p)); };
  const geral = p => !contexto(p) && !p.qualifier && !p.parcial && !p.tempo && !p.complementos?.length && !!p.subject;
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
  function criar({ chave, porSujeito, porObjecto, regras = [], definicoes = [], contrarios = () => [] }) {
    const _sobe = new Map(), emCurso = new Set();

    // As condições da regra verificam-se em s? Devolve as premissas, ou o que falta saber.
    function satisfaz(s, R) {
      const k = s + '|' + R.id;
      if (emCurso.has(k)) return { ok: false, falta: null };
      emCurso.add(k);
      try {
        const classe = R.subject === 'tudo' ? null : chave(R.genero || R.subject), premissas = [], falta = []; let forca = 1;
        if (classe) { const no = acima(s).get(classe); if (no) { premissas.push(...no.via); forca = no.forca ?? 1; } else falta.push({ classe: R.genero || R.subject }); }
        for (const x of R.condicoes) {
          const r = decidir(derivar({ ...x, s, o: x.object ? chave(x.object) : null, rel: fam(x.relation) }));
          if (r.veredicto === x.polarity) { premissas.push(...r.premissas); if (r.excepcoes) forca = Math.min(forca, CATALOGO.heranca.forca); }
          else if (r.veredicto) return { ok: false, falta: null, falha: x, premissas: [...new Set([...premissas, ...r.premissas])], provas: r.premissas };   // sabe-se que não se verifica
          else falta.push(x);
        }
        return { ok: !falta.length, falta, forca, premissas: [...new Set(premissas)] };
      } finally { emCurso.delete(k); }
    }

    // "É médico" e "é azul" têm a mesma forma. Só conta como classe se houver sinal
    // disso no que foi ensinado, e nunca se for dado como cor, estado ou outra qualidade.
    function usadaComoClasse(p, t, o) {
      if (t !== 'ambiguo' && t !== 'qualidade') return false;
      if (/^(a|as) /i.test(p.superficie?.s || '') && /o$/.test(o) && t === 'ambiguo') return true;   // "a água é líquido": não concorda, é o nome
      const sobre = porSujeito(o);
      if (sobre.some(q => fam(q.relation) === 'IS' && q.object && QUALIDADES.has(chave(q.object).split(' ')[0]))) return false;
      return (t === 'ambiguo' && (nomeProprio(p) || p.superficie === null)) || sobre.some(q => q.polarity === 1 && tipoDe(q, chave) === 'classe' || /^(todos |todas )?(os|as) |^\S+s$/i.test(q.superficie?.s || '')) ||
        porObjecto(o).some(q => tipoDe(q, chave) === 'classe' && chave(q.object) === o);
    }

    // Tudo o que um conceito é: ele próprio, os outros nomes e as classes acima.
    // Cada nó guarda o caminho de premissas e quantos degraus de classe subiu.
    function acima(s) {
      if (_sobe.has(s)) return _sobe.get(s);
      const nos = new Map([[s, { via: [], degraus: 0 }]]), fila = [s];
      _sobe.set(s, nos);
      let forca = 1;                       // uma classe a que só se chega em princípio não dá conclusões certas
      const visitar = (k, via, degraus) => { if (!nos.has(k) && nos.size < MAX_NOS) { nos.set(k, { via, degraus, forca }); fila.push(k); } };
      while (fila.length) {
        const n = fila.shift(), { via, degraus } = nos.get(n); forca = nos.get(n).forca ?? 1;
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
          // "A água é líquida" e "os líquidos congelam": a mesma classe no feminino
          else if (/[^e]a$/.test(o || '') && !o.includes(' ') && usadaComoClasse(p, t, o.slice(0, -1) + 'o')) visitar(o.slice(0, -1) + 'o', [...via, p], degraus + 1);
        }
        if (degraus === 0) for (const p of porObjecto(n))
          if (p.polarity === 1 && geral(p) && chave(p.object) === n && tipoDe(p, chave) === 'identidade') visitar(chave(p.subject), [...via, p], 0);
        // Esgotado o que foi dito, as regras com condições podem dar mais uma classe
        if (!fila.length) for (const R of regras) {
          const o = R.object && chave(R.object);
          if (R.polarity !== 1 || nos.has(o) || !(['classe', 'ambiguo'].includes(tipoDe(R, chave)) || usadaComoClasse(R, tipoDe(R, chave), o)) || porSujeito(s).some(p => p.polarity === -1 && fam(p.relation) === 'IS' && p.object && chave(p.object) === o)) continue;
          const r = satisfaz(s, R);
          forca = r.forca; if (r.ok) visitar(o, [...r.premissas, R], 1);
        }
      }
      return nos;
    }

    // "4 lado", "mais de 3 lado" → os valores possíveis e de quê
    const _faixas = new Map();
    function faixa(x) {
      if (!x || !/\d|^(mais?|menos?|pelo|no) /.test(x)) return null;
      if (!_faixas.has(x)) { const m = x.replace(/^mai /, 'mais ').replace(/^meno /, 'menos ').replace(/^pelo meno /, 'pelo menos ').match(/^(mais de |menos de |pelo menos |no máximo )?(uma?|-?\d+(?:\.\d+)?) (.+)$/), i = m && (m[1] || /\d/.test(m[2])) && Numeros.intervalo(`${m[1] || ''}${m[2].replace(/^uma?$/, '1')} x`); _faixas.set(x, i ? { i, unidade: m[3] } : null); }
      return _faixas.get(x);
    }
    // O objecto guardado responde ao objecto pedido? Afirmar "luz própria" afirma
    // "luz"; negar "luz" nega "luz própria". O contrário não.
    function mesmoObjecto(p, c, o = c.o) {
      // "a Terra possui a sua lua" diz que tem lua
      const semDono = x => x && c.rel === 'HAS' ? x.replace(/^(seu|sua)s? /, '') : x;
      const g = p.object ? semDono(chave(p.object)) : null; o = semDono(o);
      const fg = p.polarity === 1 && faixa(g), fo = fg && faixa(o); if (fg && fo && fg.unidade === fo.unidade && Numeros.dentro(fg.i, fo.i)) return true;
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
    const condicoes = x => palavras([contexto(x), ...(x.complementos || [])].filter(Boolean).join(' ')).map(chave).sort().join(' ');
    // Um facto directo tem de valer nas mesmas condições. "Vende fruta no mercado"
    // afirma que vende fruta; "é invisível na água" não afirma que é invisível.
    const mesmasCondicoes = (p, c) => condicoes(p) === condicoes(c) ||
      (!condicoes(c) && !contexto(p) && p.polarity === 1 && !['IS', 'HAS'].includes(fam(p.relation)) && !/^(estar|ficar|parecer)/.test(p.relation));

    // Um facto geral com uma circunstância ("congelam com temperatura negativa") também serve
    // para a pergunta sem ela, desde que afirme; a circunstância aparece na resposta.
    const HABITUAL = /^(geralmente|normalmente|habitualmente|frequentemente)$/;
    const naGeneralidade = (p, c) => !p.qualifier && (!p.parcial || (HABITUAL.test(p.quantificador || '') && p.polarity === 1)) && !p.tempo && !c.tempo && !p.condicoes && (condicoes(p) === condicoes(c) || (!condicoes(c) && p.polarity === 1));
    // A circunstância inteira, esteja ela no complemento ou no contexto: "com água"
    const emQue = p => [condicoes(p), p.preposicao && p.object ? p.preposicao + ' ' + chave(p.object) : ''].join(' ').trim();
    const LIGA = set('com por pelo pela pelos pelas de o a os as em no na devido graças à ao quando há');
    const agente = x => condicoes(x).split(' ').filter(w => w && !LIGA.has(w)).join(' ');
    const mesmoAgente = (x, s) => agente(x) === chave(s).split(' ').sort().join(' ');
    const accao = c => !/^(IS|HAS|CONTAINS|PART_OF|SIMILAR|OPPOSES)$/.test(c.rel) && !c.preposicao && !comparacao(c.rel);

    const circunstancial = (p, verbo) => incoativo(p.predicate) === verbo && p.object && /^(com|por|a|em|sob|abaixo|acima)$/.test(p.preposicao || '') && p.polarity === 1 && !p.tempo && !p.parcial && !p.condicoes;

    // O que se diz da acção sobre uma classe vale, em princípio, para cada membro dela,
    // e o que acontece a quem sofre a acção também se diz dele
    function porAccao(c, nos, v, gerais, juntar) {
      if (c.tempo || !accao(c)) return;
      if (c.o && !condicoes(c)) for (const [no, { via: vo, degraus: go }] of acima(c.o)) if (go) for (const p of porObjecto(no)) {
        const s = nos.get(chave(p.subject));
        if (s && chave(p.object) === no && mesmaRelacao(p, c) && naGeneralidade(p, c) && todaAClasse(p)) gerais.push({ polaridade: p.polarity, no: chave(p.subject), noO: no, premissas: [...s.via, p, ...vo] });
      }
      const verbo = incoativo(c.predicate); if (!verbo) return;
      if (c.o) {
        const r = decidir(derivar({ ...c, s: c.o, o: null, object: null }));
        if (r.veredicto === -1) { juntar(-1, c.s, r.premissas, 'causativa'); v.at(-1).noO = c.o; }
        else if (r.geral?.polaridade === -1) gerais.push({ polaridade: -1, no: c.s, noO: r.geral.noO || r.geral.no, premissas: r.geral.premissas });
        for (const [no, { via }] of acima(c.o)) for (const p of porSujeito(no))
          if (incoativo(p.predicate) === verbo && !p.object && p.polarity === 1 && !p.tempo && !p.parcial && !p.condicoes && mesmoAgente(p, c.s) || circunstancial(p, verbo) && /^(com|por)$/.test(p.preposicao) && chave(p.object) === c.s) gerais.push({ polaridade: 1, no: c.s, noO: no, premissas: [...via, p] });
        return;
      }
      // "A água congela com o frio", "a zero graus": congela, nessa circunstância
      if (!condicoes(c)) for (const [n, { via, degraus }] of nos) for (const p of porSujeito(n)) if (circunstancial(p, verbo)) {
        if (degraus) gerais.push({ polaridade: 1, no: n, premissas: [...via, p] }); else { juntar(1, n, [...via, p], 'causativa'); if (!via.length) v.at(-1).directo = true; }
      }
      const sim = [], nao = [];
      for (const [no, { via, degraus }] of nos) for (const p of porObjecto(no)) {
        if (incoativo(p.predicate) !== verbo || chave(p.object) !== no || p.preposicao || p.tempo || p.parcial || p.condicoes || (degraus && !todaAClasse(p)) || (condicoes(c) && !mesmoAgente(c, p.subject))) continue;
        if (p.polarity === 1 && !degraus) juntar(1, no, [...via, p], 'causativa');
        (p.polarity === 1 ? sim : nao).push({ polaridade: p.polarity, no, premissas: [...via, p], de: chave(p.subject) });
      }
      // "O vento não derrete o gelo" só diz que o gelo não derrete se não houver outra coisa que o derreta
      const outros = sim.length || gerais.some(g => g.polaridade === 1);
      gerais.push(...sim, ...nao.filter(n => outros && sim.every(x => x.de === n.de)));
    }

    // "Orbita o Sol" e "o Sol é uma estrela": orbita uma estrela. Não vale para o que só se quer ou se imagina
    const DE_IDEIA = set('querer procurar desejar imaginar precisar esperar sonhar evitar temer prometer pedir faltar parecer ser estar');
    const existe = (p, c) => p.polarity === 1 && /^(?:(?:de|em|a|com|por) )?(?:um|uma|num|numa|dum|duma) /i.test(c.superficie?.o || '') && !!p.predicate && !DE_IDEIA.has(p.predicate.split(' ')[0]) && !/^poder/.test(p.predicate);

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
      const juntar = (polaridade, no, premissas, regra, forca) => v.push({ polaridade, no, premissas: [...new Set(premissas)], regra, forca: Math.min(forca || CATALOGO[regra].forca, nos.get(no)?.forca ?? 1) });
      const situado = !!condicoes(c) || !!c.tempo;
      for (const [n, { via, degraus }] of nos) for (const p of porSujeito(n)) {
        if (!mesmaRelacao(p, c)) continue;
        if (degraus === 0) {
          if (!mesmoTempo(p.tempo, c.tempo) || p.parcial || !mesmasCondicoes(p, c)) continue;
          if (mesmoObjecto(p, c)) { juntar(p.polarity, n, [...via, p], 'identidade'); if (!via.length) v.at(-1).directo = true; continue; }
        } else {
          if (situado || !geral(p)) {
            if (!props.herda && !tipoDe(p, chave) && naGeneralidade(p, c) && mesmoObjecto(p, c)) { if (universal(p)) juntar(p.polarity, n, [...via, p], 'universal'); else gerais.push({ polaridade: p.polarity, no: n, premissas: [...via, p] }); }
            continue;
          }
          if (mesmoObjecto(p, c)) {
            const t = tipoDe(p, chave);
            if (t === 'classe') juntar(p.polarity, n, [...via, p], 'classe');
            else if (universal(p)) juntar(p.polarity, n, [...via, p], 'universal');
            else if (t === 'especie' || t === 'identidade') continue;
            else if (props.herda && !NOMES_DA_ESPECIE.has((c.o || '').split(' ').at(-1))) juntar(p.polarity, n, [...via, p], 'heranca');
            else gerais.push({ polaridade: p.polarity, no: n, premissas: [...via, p], fraco: !!props.herda || DA_ESPECIE.has((c.o || '').split(' ')[0]) });
            continue;
          }
        }
        // Tem quatro lados: não tem três, nem menos de três
        if (!situado && p.polarity === 1 && c.o && geral(p) && (degraus === 0 || props.herda)) {
          const a = faixa(chave(p.object)), b = a && faixa(c.o);
          if (b && a.unidade === b.unidade && Numeros.separados(a.i, b.i)) { juntar(-1, n, [...via, p], 'quantidade', degraus ? CATALOGO.heranca.forca : 1); continue; }
        }
        // "tem um gato" e "o gato é um animal" → "tem um animal"
        if (!situado && (props.generaliza || existe(p, c)) && p.object && c.o && geral(p) && !quantoDe(p) && !quantoDe(c) && (degraus === 0 || props.herda || universal(p))) {
          const [baixo, alto] = p.polarity === 1 ? [chave(p.object), c.o] : [c.o, chave(p.object)];
          const x = acima(baixo).get(alto);
          if (x?.via.length) juntar(p.polarity, n, [...via, p, ...x.via], 'generalizar', Math.min(x.forca ?? 1, degraus && !universal(p) ? CATALOGO.heranca.forca : 1));
        }
      }
      porAccao(c, nos, v, gerais, juntar);
      const porSaber = [];
      if (!situado) for (const R of regras) {
        if (!mesmaRelacao(R, c) || !mesmoObjecto(R, c)) continue;
        const r = satisfaz(c.s, R);
        if (r.ok) juntar(R.polarity, R.subject === 'tudo' ? 'tudo' : chave(R.subject), [...r.premissas, R], 'condicional', r.forca);
        else if (r.falha) porSaber.push({ regra: R, falta: [], falha: r.falha, premissas: r.premissas });
        else if (r.falta && r.premissas.length) porSaber.push({ regra: R, falta: r.falta, premissas: r.premissas });
      }
      // "Os líquidos congelam a zero graus", mas "o álcool não congela a zero graus": a regra não vale para o álcool
      for (const g of gerais) if (!g.definicao) {
        const R = g.premissas.find(p => (contexto(p) || p.complementos?.length || p.preposicao) && p.polarity === g.polaridade && mesmaRelacao({ ...p, preposicao: c.preposicao }, c));
        const q = R && [...nos].filter(([k]) => k !== g.no && !acima(g.no).has(k)).flatMap(([k]) => porSujeito(k)).find(q => q.polarity === -g.polaridade && !q.parcial && !q.tempo && q.predicate === R.predicate && (contexto(q) || q.complementos?.length || q.preposicao) &&
          ((emQue(q) && emQue(q) === emQue(R)) || (typeof Quantidades !== 'undefined' && Quantidades.excepciona(R, q))));
        if (q) g.excepto = q;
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
      if (c.rel === 'IS') for (const D of definicoes) {
        if (chave(D.subject) !== c.o || c.s === c.o) continue;
        const r = satisfaz(c.s, D);
        if (r.ok) { if (D.completa) gerais.push({ polaridade: 1, no: c.s, premissas: [...r.premissas, D.facto], definicao: D }); else porSaber.push({ regra: D, falta: [], premissas: r.premissas }); }
        else if (r.falha) gerais.push({ polaridade: -1, no: c.s, premissas: [...r.provas, D.partes[D.condicoes.indexOf(r.falha)]], definicao: D });
        else if (r.falta && r.premissas.length) porSaber.push({ regra: D, falta: r.falta, premissas: r.premissas });
      }
      return { v, gerais, nos, porSaber };
    }

    // Os casos que cumprem a regra e de que foi dito o contrário: a regra, tal como está, não vale sempre
    const _contra = new Map();
    function contraExemplos(R) {
      if (_contra.has(R)) return _contra.get(R);
      const v = []; _contra.set(R, v);
      for (const q of contrarios(R)) for (const k of [chave(q.subject), ...abaixo(chave(q.subject))]) {
        if (v.some(x => x.k === k)) continue;
        const r = satisfaz(k, R); if (r.ok) v.push({ k, facto: q, premissas: r.premissas });
      }
      return v;
    }
    // Uma conclusão tirada de uma regra que já falhou deixa de ser certa
    function rebaixar(d) {
      d.v = d.v.filter(x => {
        if (x.directo || !x.premissas.some(p => p.condicoes?.length && contraExemplos(p).length)) return true;
        d.gerais.push({ polaridade: x.polaridade, no: x.no, premissas: x.premissas, duvidosa: true }); return false;
      });
      return d;
    }

    const confianca = d => +d.premissas.reduce((t, p) => t * p.confidence, d.forca).toFixed(3);
    const NADA = { veredicto: 0, premissas: [], regras: [] };
    const resultado = d => ({ veredicto: d.polaridade, directo: !!d.directo, premissas: d.premissas, regras: d.directo ? [] : [d.regra], confianca: confianca(d), excepcoes: !d.directo && d.forca < 1, no: d.no, noO: d.noO });

    // afirmacao: { subject, predicate, object, relation: { code }, preposicao, tempo, complementos, context, quantificador }
    // O veredicto é sobre a forma afirmativa; quem pergunta trata da negação.
    function provar(a) {
      const c = { ...a, s: chave(a.subject), o: a.object ? chave(a.object) : null, rel: fam(a.relation.code) };
      if (c.quantificador && !/^(nenhum|todos|alguns|nem todos)$/.test(c.quantificador)) return NADA;
      if (c.quantificador) return provarQuantidade(c);
      const d = rebaixar(derivar(c)), r = possivel(c, decidir(d, c.razao));
      if (r.veredicto || r.conflito || r.geral) return r;
      if (!d.porSaber?.length) { const x = cadeia(c); return x ? { ...r, cadeia: x } : r; }
      return { ...r, porSaber: d.porSaber.sort((a, b) => !!a.falha - !!b.falha || a.falta.length - b.falta.length)[0] };
    }

    // A causa B e B causa C: mostra-se a cadeia a quem pergunta, mas não se conclui nada dela.
    // Todos os elos menos o último têm de ser causas; o último é o que se perguntou.
    const semModal = p => ({ ...p, rel: fam(p.relation || p.rel), predicate: String(p.predicate || '').replace(/^poder /, '') });
    const causa = p => fam(p.relation) === 'CAUSES' || /^poder (causar|provocar|gerar|originar|produzir|criar)$/.test(p.predicate || '');
    function cadeia(c) {
      if (!c.o || condicoes(c) || c.tempo || c.negada) return null;
      const q = semModal(c), propria = !!regraDe(c.rel, c.preposicao).encadeia, visto = new Set([c.s]), fila = [[c.s, []]];
      const ultimo = p => { const x = semModal(p); return (x.predicate === q.predicate || (causa(p) && (c.rel === 'CAUSES' || causa(c)))) && (p.preposicao || null) === (c.preposicao || null) && mesmoObjecto(p, c); };
      while (fila.length && visto.size < MAX_NOS) {
        const [n, via] = fila.shift();
        for (const p of porSujeito(n)) {
          if (p.polarity !== 1 || !p.object || p.parcial || p.tempo) continue;
          if (via.length && ultimo(p)) return [...via, p];
          const k = chave(p.object);
          if (visto.has(k) || !(causa(p) || (propria && fam(p.relation) === c.rel && (p.preposicao || null) === (c.preposicao || null)))) continue;
          visto.add(k); fila.push([k, [...via, p]]);
        }
      }
      return null;
    }

    // "Pode congelar?": se congela, pode. Não congelar não prova que não possa.
    function possivel(c, r) {
      // "A água congela com o frio?" é o mesmo que "o frio congela a água?"
      if (!r.veredicto && !r.conflito && !r.geral && c.o && /^(com|por)$/.test(c.preposicao || '') && incoativo(c.predicate)) return decidir(derivar({ ...c, s: c.o, o: c.s, subject: c.object, object: c.subject, preposicao: null }));
      const V = /^poder (.+)$/.exec(c.predicate || '')?.[1];
      if (!V || r.veredicto || r.conflito) return r;
      const x = decidir(derivar({ ...c, predicate: V, rel: { ser: 'IS', ter: 'HAS' }[V] || V }));
      if (x.veredicto === 1) return { ...x, directo: false, regras: [...new Set([...x.regras, 'possibilidade'])] };
      return x.geral && (!r.geral || (x.geral.no !== r.geral.no && acima(x.geral.no).has(r.geral.no))) ? x : r;
    }

    // razao: quem pergunta "porquê" quer as premissas, e não o próprio facto repetido
    function decidir({ v, gerais }, razao = false) {
      const directos = v.filter(d => d.directo);
      if (directos.length) {
        const [f] = directos, outras = razao ? v.filter(d => !d.directo && d.polaridade === f.polaridade && !d.premissas.includes(f.premissas.at(-1))) : [];
        return resultado(outras.sort((d, e) => confianca(e) - confianca(d))[0] || f);
      }
      // O mais específico vence: o que se sabe do pinguim passa à frente do que se sabe das aves
      const vencidas = [], 
        sobe = (a, b) => a !== b && (a === 'tudo' || (b !== 'tudo' && acima(b).has(a) && !acima(a).has(b))),
        maisGeral = (d, e) => { const o = d.noO && d.noO !== e.noO && (!e.noO || sobe(d.noO, e.noO)), s = sobe(d.no, e.no); return (s && (o || d.noO === e.noO || !d.noO)) || (o && d.no === e.no); };
      let ficam = v.filter(d => { const e = [...v, ...gerais].find(e => e.polaridade !== d.polaridade && maisGeral(d, e)); if (e) vencidas.push([d, e]); return !e; });
      const pro = ficam.filter(d => d.polaridade === 1), contra = ficam.filter(d => d.polaridade === -1);
      if (pro.length && contra.length) return { ...NADA, conflito: [pro[0], contra[0]], premissas: [...pro[0].premissas, ...contra[0].premissas] };
      ficam.sort((d, e) => confianca(e) - confianca(d));
      if (ficam.length) return resultado(ficam[0]);
      // Só o geral mais específico interessa a quem pergunta
      const g = gerais.find(d => !gerais.some(e => maisGeral(d, e)));
      // Duas regras gerais opostas, nenhuma mais específica: não há por onde escolher
      const contrario = g && gerais.find(d => d.polaridade !== g.polaridade && !gerais.some(e => maisGeral(d, e)));
      if (contrario) return { ...NADA, conflito: [g, contrario], premissas: [...g.premissas, ...contrario.premissas] };
      return g ? { ...NADA, geral: g, premissas: g.premissas } : NADA;
    }

    // Os membros conhecidos de uma classe para os quais a afirmação tem este sinal
    function membros(classe, a, sinal) {
      const c = { ...a, o: a.object ? chave(a.object) : null, rel: fam(a.relation.code), quantificador: null }, v = [];
      for (const k of abaixo(classe)) { const r = possivel({ ...c, s: k }, decidir(derivar({ ...c, s: k }))); if ((r.veredicto || r.geral?.polaridade) === sinal && !r.geral?.fraco) v.push({ k, r, nome: porSujeito(k).find(p => p.superficie)?.superficie.s || k }); }
      return v;
    }
    // Quem faz isto à classe a que o objecto pertence: "O que congela a água?"
    function agentes(a, sinal) {
      const c = { ...a, o: chave(a.object), rel: fam(a.relation.code) }, v = [];
      if (!accao(c)) return v;
      for (const [no, { degraus }] of acima(c.o)) if (degraus) for (const p of porObjecto(no)) {
        if (chave(p.object) !== no || p.polarity !== sinal || !mesmaRelacao(p, c)) continue;
        const r = decidir(derivar({ ...c, s: chave(p.subject) }));
        if (r.geral?.polaridade === sinal && !v.some(x => x.p === p)) v.push({ p, r });
      }
      return v;
    }

    // O que se diria desta afirmação se só se olhasse para as classes acima: a regra
    // de que o facto é excepção ("as aves voam", para "os pinguins não voam")
    function regraContrariada(a, polaridade) {
      const c = { ...a, s: chave(a.subject), o: a.object ? chave(a.object) : null, rel: fam(a.relation.code) };
      if (c.quantificador) return null;
      const { v, gerais } = derivar(c);
      return [...v, ...gerais].find(d => (d.no !== c.s || (d.noO && d.noO !== c.o)) && !d.directo && d.polaridade === -polaridade && d.regra !== 'disjuncao') || null;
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
        for (const k of abaixo(c.s)) { const r0 = decidir(derivar({ ...c, s: k, quantificador: null })), r = r0.geral?.no === k && !r0.geral.fraco ? { ...r0, veredicto: r0.geral.polaridade, confianca: 0.5 } : r0; if (r.veredicto === alvo) return { ...r, veredicto: 1, directo: false, regras: ['classe'], premissas: [...new Set([...acima(k).get(c.s).via, ...r.premissas])] }; }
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

    // O que uma regra diz de um caso, para avisar quem a ensinou
    const verificar = (s, R) => satisfaz(s, R);
    return { contraExemplos, verificar, provar, herdados, regraContrariada, acima, membros, agentes };
  }

  return { criar, compor, comparacao, tipoDe, quantoDe, incoativo, sempre: universal };
})();
