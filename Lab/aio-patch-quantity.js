// ============================================================================
// AIO-PATCH — QUANTIDADES
// Associa os números às entidades dos factos guardados ("Marte tem duas luas" →
// Marte, 2, luas) e compara-os. O valor vem de Numeros; o que se pede vem de
// Interprete.compararQuantidades; os factos vêm do PropositionStore.
// ============================================================================
const Quantidades = (() => {
  const mesma = (a, b) => PropositionStore.chave(a) === PropositionStore.chave(b);
  const semArtigo = x => x.trim().toLowerCase().replace(/^(o|a|os|as) /, '');

  // Os factos que dizem quantos, para este verbo e esta entidade
  function factos(verbo, entidade) {
    const TER = /^(ter|possuir|conter)$/, v = [];
    for (const p of PropositionStore.ensinados()) {
      if (p.polarity !== 1 || p.context || p.tempo || p.parcial || !p.object || !(p.predicate === verbo || (TER.test(verbo) && TER.test(p.predicate)))) continue;
      const q = Numeros.quantidade(p.superficie?.o || p.object);
      if (q?.entidade && q.tipo === 'cardinal' && (!entidade || mesma(q.entidade, entidade))) v.push({ entidade: q.entidade, sujeito: p.subject, valor: q.valor, p });
    }
    return v;
  }
  // A quantidade dita do sujeito ou, à falta dela, da classe mais próxima. Se foram
  // ensinados dois números diferentes para a mesma coisa, não escolhe nenhum.
  function de(sujeito, todos) {
    for (const k of PropositionStore.acima(semArtigo(sujeito))) {
      const v = todos.filter(f => PropositionStore.chave(f.sujeito) === k);
      if (v.length) return v.every(f => f.valor === v[0].valor) ? v[0] : { duvida: v.map(f => f.p) };
    }
    return null;
  }

  // → { veredicto: 1 | -1 | 0, premissas, vencedores, duvida }
  function resolver(pedido) {
    const todos = factos(pedido.verbo, pedido.entidade);
    if (pedido.tipo === 'maximo') {
      const alvo = pedido.sinal * Math.max(...todos.map(f => f.valor * pedido.sinal));
      return { veredicto: todos.length > 1 ? 1 : 0, vencedores: todos.filter(f => f.valor === alvo).map(f => f.p), premissas: todos.map(f => f.p) };
    }
    const a = de(pedido.a, todos), b = pedido.tipo === 'comparar' ? de(pedido.b, todos) : { valor: pedido.valor };
    if (a?.duvida || b?.duvida) return { veredicto: 0, duvida: a?.duvida || b.duvida, premissas: [] };
    const premissas = [a?.p, b?.p].filter(Boolean);
    if (!a || !b) return { veredicto: 0, premissas };
    if (pedido.tipo === 'exacto') return { veredicto: a.valor === b.valor ? 1 : -1, premissas };
    const d = (a.valor - b.valor) * pedido.sinal;
    return { veredicto: d > 0 || (pedido.inclui && d === 0) ? 1 : -1, premissas };
  }

  // Responde a uma pergunta que compara quantidades, ou null se não for uma
  function responder(texto) {
    let pedido = Interprete.compararQuantidades(texto);
    if (!pedido) {
      // "Marte tem três luas?", sabendo-se que tem duas
      const l = Interprete.perguntar(texto), q = l.length === 1 ? l[0] : null, n = q?.falta === null && !q.negada && !q.quantificador && !q.verbo.tempo && !q.contexto && !q.complementos.length && q.objecto && q.sujeito && Numeros.quantidade(q.objecto.superficie);
      if (!n?.entidade || n.tipo !== 'cardinal' || /^uma? /.test(q.objecto.superficie)) return null;
      pedido = { tipo: 'exacto', a: q.sujeito.texto, verbo: q.verbo.lema, valor: n.valor, entidade: n.entidade };
      if (resolver(pedido).veredicto !== -1) return null;             // o resto já o raciocínio responde
    }
    // "O que custa mais?": a unidade não foi dita, e só se comparam números da mesma
    if (!pedido.entidade) {
      const unidades = [...new Set(factos(pedido.verbo, null).map(f => PropositionStore.chave(f.entidade)))];
      if (unidades.length !== 1) return unidades.length ? { isUnknown: true, props: [], text: `Não sei comparar unidades diferentes: ${unidades.join(', ')}.` } : null;
      pedido.entidade = unidades[0];
    }
    const r = resolver(pedido), dizer = ps => [...new Set(ps.map(p => PropResponseBuilder.propToSentence(p, 'pt')))].join(' ');
    const props = (r.duvida || r.premissas).slice(0, 6);
    if (r.duvida) return { isUnknown: true, props, text: `Não sei: ensinaste-me números diferentes. ${dizer(r.duvida)} Qual está certo?` };
    if (!r.veredicto) return { isUnknown: true, props, text: `Não sei ao certo: faltam-me números de "${pedido.entidade}" para comparar.${props.length ? ' O que sei: ' + dizer(props) : ''}` };
    if (r.vencedores) return { props, text: `${dizer(r.vencedores)}${r.vencedores.length > 1 ? ' São iguais.' : ''} Comparei com: ${dizer(r.premissas.filter(p => !r.vencedores.includes(p))) || 'mais nenhum.'}` };
    return { props, veredicto: r.veredicto, text: `${r.veredicto === 1 ? 'Sim' : 'Não'}. ${dizer(r.premissas)}` };
  }
  // Ao ensinar: já havia outro número para a mesma coisa?
  function diferente(p) {
    const q = p.object && p.polarity === 1 && !p.tempo && !p.context && !p.parcial && Numeros.quantidade(p.superficie?.o || p.object);
    if (!q?.entidade || q.tipo !== 'cardinal') return null;
    return factos(p.predicate, q.entidade).find(f => f.p.id !== p.id && mesma(f.sujeito, p.subject) && f.valor !== q.valor)?.p || null;
  }
  return { factos, resolver, responder, diferente };
})();
