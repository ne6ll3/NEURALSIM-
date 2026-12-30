// ============================================================================
// AIO-PATCH — EXPLORAR
// Perguntas abertas sobre um conceito ("Como é...?", "O que sabes de...?") e a
// proximidade entre conceitos. Só lê a memória, através do PropositionStore.
//
// A proximidade não é ensinada nem guardada: calcula-se de cada vez a partir do
// que os dois conceitos têm em comum, e a resposta mostra as razões. Uma
// característica rara aproxima mais do que uma que quase todos têm.
// O "strength" dos comandos é outra coisa: a confiança num facto.
// ============================================================================
const Explorar = (() => {
  const limpa = x => String(x || '').trim().replace(/[\s?.!]+$/, '');
  const semArtigo = x => x.toLowerCase().replace(/^(o|a|os|as|um|uma) /, '');
  const minuscula = x => /^(O|A|Os|As|Um|Uma) /.test(x) ? x.charAt(0).toLowerCase() + x.slice(1) : x;
  const enumerar = v => v.length < 2 ? v.join('') : v.slice(0, -1).join(', ') + ' e ' + v.at(-1);
  const frase = p => PropResponseBuilder.propToSentence(p, 'pt');
  const dito = p => PropResponseBuilder.ditoDe(p);

  // ── O que se sabe de um conceito ──────────────────────────────────────────
  function perfil(nome, soComoE) {
    const s = PropositionStore.sobre(semArtigo(nome));
    const qualidade = f => f.tipo === 'qualidade' || f.tipo === 'ambiguo' || /^(HAS|CONTAINS)$/.test(f.p.relation) || /^(estar|parecer|ficar|medir|pesar|cheirar|saber)( |$)/.test(f.p.predicate || '');
    let factos = s.factos, nota = '';
    if (soComoE) { const q = factos.filter(qualidade); if (q.length) factos = q; else if (factos.length) nota = `Não me ensinaste qualidades de ${nome}. `; }
    const proprios = factos.filter(f => !f.degraus), herdados = factos.filter(f => f.degraus);
    if (!factos.length && (soComoE || !s.usado.length)) return { isUnknown: true, props: [], text: `Não sei nada sobre ${nome} que responda a isso. Podes ensinar-me o que é, como é ou o que tem.` };
    const partes = [];
    if (proprios.length) partes.push(proprios.slice(0, 6).map(f => frase(f.p)).join(' '));
    const porClasse = new Map(); herdados.forEach(f => porClasse.set(f.classe, [...(porClasse.get(f.classe) || []), f]));
    for (const [c, fs] of [...porClasse].slice(0, 3)) partes.push(`Por ser ${c}, ${fs.every(f => f.certo) ? '' : 'em princípio '}${proprios.length ? 'também' : 'sei que'}: ${enumerar([...new Set(fs.slice(0, 4).map(f => dito(f.p)))])}.`);
    if (!soComoE && s.usado.length) partes.push(`Também sei que: ${[...new Set(s.usado.slice(0, 3).map(frase))].join(' ')}`);
    const efeito = !soComoE && PropResponseBuilder.oQueAcontece(`O que acontece a ${nome}?`);
    if (efeito) partes.push(efeito.text);
    return { props: factos.slice(0, 6).map(f => f.p), text: nota + partes.join(' ') };
  }

  // ── Proximidade ───────────────────────────────────────────────────────────
  // As características de um conceito: as classes a que pertence e o que se diz dele ou delas
  function tracos(k) {
    const s = PropositionStore.sobre(k), m = new Map();
    for (const [n, { degraus }] of s.nos) if (n !== s.chave && degraus) m.set('é|' + n, { forca: 1 / degraus, texto: `é ${n}` });
    // "Tem duas luas" e "tem uma lua": ambos têm lua
    for (const f of s.factos) {
      const q = f.p.polarity === 1 && Numeros.quantidade(f.p.superficie?.o || ''), e = q?.entidade && PropositionStore.chave(q.entidade);
      if (e) m.set(`${f.p.predicate}|n|${e}`, { forca: f.degraus ? 0.5 / f.degraus : 1, texto: `${Lexico.conjugar(f.p.predicate, 'p', '3s') || f.p.relationLabel} ${e}` });
    }
    for (const f of s.factos) if (f.tipo !== 'classe' && !m.has(f.id)) m.set(f.id, { forca: f.degraus ? 0.5 / f.degraus : 1, texto: dito(f.p) });
    return m;
  }
  function medida() {
    const todos = new Map(PropositionStore.conceitos().map(k => [k, tracos(k)])), quantos = new Map();
    for (const t of todos.values()) for (const id of t.keys()) quantos.set(id, (quantos.get(id) || 0) + 1);
    const de = k => todos.get(k) || tracos(k), peso = id => Math.log(1 + (todos.size + 1) / (quantos.get(id) || 1));
    function entre(a, b) {
      const A = de(a), B = de(b), razoes = []; let comum = 0, tudo = 0;
      for (const id of new Set([...A.keys(), ...B.keys()])) {
        const x = A.get(id), y = B.get(id), w = peso(id);
        tudo += w * Math.max(x?.forca || 0, y?.forca || 0);
        if (x && y) { const g = w * Math.min(x.forca, y.forca); comum += g; razoes.push([g, x.texto]); }
      }
      // Poucas características dizem pouco: com uma só em comum não se fica a 100%
      const n = new Set([...A.keys(), ...B.keys()]).size, partilha = tudo ? comum / tudo * n / (n + 2) : 0;
      // Uma ligação dita directamente ("a chuva é água") também aproxima
      const ligados = A.has('é|' + b) || B.has('é|' + a) || PropositionStore.comum(a, b).directas.length > 0;
      return { valor: ligados ? 1 - (1 - partilha) / 2 : partilha, ligados, razoes: razoes.sort((p, q) => q[0] - p[0]).map(r => r[1]) };
    }
    return { entre, todos };
  }
  const grau = v => v >= 0.6 ? 'alta' : v >= 0.3 ? 'média' : 'baixa';

  function proximidade(a, b) {
    const x = PropositionStore.chave(semArtigo(a)), y = PropositionStore.chave(semArtigo(b)), r = medida().entre(x, y);
    if (!r.valor) return { isUnknown: true, props: [], text: `Não sei de nada que aproxime ${a} e ${b}. A proximidade sai do que me ensinas sobre cada um.` };
    const ditas = PropositionStore.comum(x, y).directas;
    return { props: ditas, text: `A proximidade entre ${minuscula(a)} e ${b} é ${grau(r.valor)} (${Math.round(r.valor * 100)}%).${ditas.length ? ' ' + ditas.map(frase).join(' ') : ''}${r.razoes.length ? ` Têm em comum: ${[...new Set(r.razoes)].slice(0, 4).join('; ')}.` : ''}` };
  }
  function proximosDe(a) {
    const k = PropositionStore.chave(semArtigo(a)), m = medida();
    const v = [...m.todos.keys()].filter(x => x !== k && !PropositionStore.acima(k).includes(x) && !PropositionStore.acima(x).includes(k)).map(x => [x, m.entre(k, x)]).filter(([, r]) => r.valor >= 0.1).sort((p, q) => q[1].valor - p[1].valor).slice(0, 4);
    if (!v.length) return { isUnknown: true, props: [], text: `Ainda não sei de nada parecido com ${a}. A proximidade sai do que me ensinas sobre cada coisa.` };
    return { props: [], text: `O que conheço de mais próximo: ${v.map(([x, r]) => `${minuscula(PropositionStore.nomeDe(x))} (${Math.round(r.valor * 100)}%${r.razoes.length ? ': ' + r.razoes.slice(0, 2).join('; ') : ''})`).join('; ')}.` };
  }

  const dizParecido = p => p.relation === 'SIMILAR' || /^(parecer|assemelhar)/.test(p.predicate || '');

  // ── Que pergunta é ────────────────────────────────────────────────────────
  const N = '((?:[oa]s? |uma? )?[^,?]+?)';
  function responder(texto) {
    const t = limpa(texto).replace(/^(e|mas|então) /i, ''); let m;
    if ((m = t.match(new RegExp(`proximidade (?:que (?:há|existe) )?entre ${N} e ${N}$`, 'i')) || t.match(new RegExp(`^(?:quão|quanto) (?:são )?(?:próxim[oa]s|parecid[oa]s) são ${N} e ${N}$`, 'i')))) return proximidade(m[1], m[2]);
    const P = '(?:muito |mais ou menos )?(?:parecid|próxim|semelhante|familiar)(?:[oa]s?|s|es)?';
    m = t.match(new RegExp(`^${N} e ${N} são ${P}$`, 'i')) || t.match(new RegExp(`^${N} (?:é|são) ${P} (?:com|de|do|da|a|ao|à) ?${N}$`, 'i'));
    // Se alguém já disse que são ou não são parecidos, vale o que foi dito
    if (m && !/^(o )?(que|quem)$/i.test(m[1])) return PropositionStore.comum(semArtigo(m[1]), semArtigo(m[2])).directas.some(dizParecido) ? null : proximidade(m[1], m[2]);
    if ((m = t.match(new RegExp(`^(?:o )?(?:que|quem) (?:é que )?(?:é|está) (?:mais )?(?:parecid[oa] com|semelhante a|próxim[oa] (?:de|do|da)|familiar (?:de|do|da|a)) ?${N}$`, 'i')))) {
      return PropositionStore.sobre(semArtigo(m[1])).factos.some(f => dizParecido(f.p)) ? null : proximosDe(m[1]);
    }
    m = t.match(new RegExp(`^como (?:é que )?(?:é|são) (?:que é )?${N}$`, 'i'));
    if (m && Interprete.eNome(m[1])) return perfil(m[1], true);
    m = t.match(new RegExp(`^(?:o )?que (?:é que )?(?:tu )?(?:sabes|conheces|aprendeste) (?:sobre|acerca d[eoa]s?|d[eoa]s?|de) ?${N}$`, 'i')) || t.match(new RegExp(`^(?:fala-me|fala me|descreve|descreve-me|explora) (?:sobre |d[eoa]s? )?${N}$`, 'i'));
    return m && Interprete.eNome(m[1]) && !/^(mim|ti|eu)$/i.test(m[1]) ? perfil(m[1], false) : null;
  }
  return { responder, perfil, proximidade, proximosDe, medida };
})();
