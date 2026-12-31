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
      else { const c = entidade && Numeros.composta(p.superficie?.o || p.object); if (c?.entidade && mesma(c.entidade, entidade)) v.push({ entidade: c.entidade, sujeito: p.subject, valor: c.valor, p, conta: c.conta }); }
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
  // "Quantos ovos tem o João?": tem duas caixas, e cada caixa tem seis
  function porContas(texto) {
    const q = Interprete.perguntar(texto).find(q => q.quantos && q.sujeito && !q.negada); if (!q) return null;
    const verbo = q.verbo.lema, a = de(q.sujeito.texto, factos(verbo, q.quantos)), s = q.sujeito.superficie, dito = p => PropResponseBuilder.citar(p);
    const v = q.verbo.superficie, frase = (n, e) => `${s} ${v} ${n} ${e}`, cap = x => x.charAt(0).toUpperCase() + x.slice(1);
    if (a?.conta) return { props: [a.p], source: 'inferred', text: `${cap(frase(a.valor, a.entidade))}, porque ${dito(a.p)} (${a.conta} = ${a.valor}).` };
    if (a) return null;
    for (const f of factos(verbo, null)) {
      if (!PropositionStore.acima(semArtigo(q.sujeito.texto)).includes(PropositionStore.chave(f.sujeito))) continue;
      const c = de(f.entidade, factos('ter', q.quantos)); if (!c || c.duvida) continue;
      const total = +(f.valor * c.valor).toFixed(6);
      return { props: [f.p, c.p], source: 'inferred', text: `Em princípio, ${frase(total, c.entidade)}, porque ${dito(f.p)} e ${dito(c.p)} (${f.valor} × ${c.valor} = ${total}). É uma regra geral e pode haver excepções.` };
    }
    return null;
  }
  function responder(texto) {
    const l0 = limiar(texto) || porContas(texto); if (l0) return l0;
    let pedido = Interprete.compararQuantidades(texto);
    if (!pedido) {
      // "Marte tem três luas?", sabendo-se que tem duas
      const l = Interprete.perguntar(texto), q = l.length === 1 ? l[0] : null, n = q?.falta === null && !q.verbo.prep && !q.negada && !q.quantificador && !q.verbo.tempo && !q.contexto && !q.complementos.length && q.objecto && q.sujeito && Numeros.quantidade(q.objecto.superficie);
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
  // ── Limites: "congela a zero graus" ───────────────────────────────────────
  // O verbo diz para que lado o limite se abre: o que congela a 0 também congela a -5,
  // o que ferve a 100 também ferve a 120. Só para estes verbos.
  const LADO = { congelar: -1, solidificar: -1, condensar: -1, derreter: 1, fundir: 1, ferver: 1, evaporar: 1, queimar: 1, arder: 1 };
  const PONTO = [[/^ponto de (congela(ção|mento)|solidificação)$/, 'congelar'], [/^ponto de (fusão|derretimento)$/, 'derreter'], [/^ponto de (ebulição|fervura)$/, 'ferver']];
  const aberto = (i, verbo) => !i.ponto ? i : LADO[verbo] === -1 ? { ...i, min: -Infinity, incMin: false, abriu: true } : { ...i, max: Infinity, incMax: false, abriu: true };

  // O que não congela a 0 também não congela a 10
  const fechado = (i, verbo) => !i.ponto ? i : LADO[verbo] === -1 ? { ...i, max: Infinity, incMax: false, abriu: true } : { ...i, min: -Infinity, incMin: false, abriu: true };
  // O facto diz o contrário da regra num valor que a regra abrange?
  const textoDe = p => [p.context, p.superficie?.o, ...(p.complementos || [])].filter(Boolean).join(' ');
  function excepciona(regra, facto) {
    if (!LADO[regra.predicate]) return false;
    const a = Numeros.intervalo(textoDe(regra)), b = Numeros.intervalo(textoDe(facto));
    return !!a && !!b && Numeros.dentro(b, aberto(a, regra.predicate));
  }

  // Os limites ensinados para este verbo, do próprio e depois das classes acima
  function limites(sujeito, verbo, sinal = 1) {
    const v = [], todos = PropositionStore.ensinados();
    PropositionStore.acima(sujeito).forEach((k, nivel) => {
      const via = nivel ? PropositionStore.caminho(sujeito, k) : [];
      for (const p of todos) {
        if (p.tempo || p.parcial || p.polarity !== sinal) continue;
        let t = null;
        const ponto = String(p.subject).match(/^(ponto de \S+) d(?:e|[oa]s?) (.+)$/);
        if (ponto && PropositionStore.chave(ponto[2]) === k && PONTO.some(([r, x]) => x === verbo && r.test(ponto[1]))) t = p.superficie?.o || p.object;
        else if (p.predicate === verbo && PropositionStore.chave(p.subject) === k && (!p.object || p.preposicao)) t = [p.context, p.superficie?.o, ...(p.complementos || [])].filter(Boolean).join(' ');
        else if (p.predicate === verbo && !p.preposicao && p.object && PropositionStore.chave(p.object) === k) t = `${p.superficie?.s || p.subject}`;
        const i = t && Numeros.intervalo(t); if (i && (i.unidade || 'graus') === 'graus') v.push({ i: sinal === 1 ? aberto(i, verbo) : fechado(i, verbo), dito: i, nivel, premissas: [...via, p] });
      }
    });
    return v;
  }

  // "A água congela a menos cinco graus?", "Se a temperatura for de 10 graus, a água congela?"
  function limiar(texto) {
    const limpo = String(texto).trim().replace(/[\s?.!]+$/, '').replace(/^(e|mas|então|será que) /i, ''), p = Numeros.intervalo(limpo);
    if (!p || (p.unidade || 'graus') !== 'graus' || !Interprete.formasDe) return null;
    const ws = limpo.split(/[\s,]+/);
    let k = -1, verbo = null;
    ws.forEach((w, i) => { if (k < 0) { const l = Interprete.formasDe(w).find(x => LADO[x]); if (l) { k = i; verbo = l; } } });
    if (k < 1 || /^(o|que|quem|quando|porque|onde|como)$/i.test(ws[0]) && /^(que|quem|quando|porque|onde|como)$/i.test(ws[/^o$/i.test(ws[0]) ? 1 : 0])) return null;
    // O sujeito está logo antes do verbo; antes dele pode vir "não", "pode", "vai" ou a condição
    let fim = k, negada = false; while (fim > 0 && /^(não|pode|podem|vai|vão|consegue|conseguem|também|já)$/i.test(ws[fim - 1])) { if (/^não$/i.test(ws[fim - 1])) negada = true; fim--; }
    const virgula = limpo.lastIndexOf(','), antes = ws.slice(0, fim).join(' ');
    let s = virgula >= 0 && limpo.slice(0, virgula).split(/[\s,]+/).length < fim ? ws.slice(limpo.slice(0, virgula).split(/[\s,]+/).length, fim).join(' ') : antes;
    if (!s || !Interprete.eNome(s)) return null;
    s = s.replace(/^(O|A|Os|As) /, x => x.toLowerCase());
    const resto = ws.slice(k + 1).join(' '), valor = resto && Numeros.intervalo(resto) ? ' ' + resto : '';
    const ls = limites(semArtigo(s), verbo), nega = limites(semArtigo(s), verbo, -1); if (!ls.length && !nega.length) return null;
    const perto = ls.filter(l => l.nivel === ls[0].nivel), dizer = l => l.premissas.map(x => PropResponseBuilder.citar(x));
    const f = Lexico.conjugar(verbo, 'p', /^(os|as) /i.test(s) ? '3p' : '3s'), junta = v => v.length < 2 ? v.join('') : v.slice(0, -1).join(', ') + ' e ' + v.at(-1);
    const faixa = i => i.min === -Infinity ? `${i.incMax ? `${i.max} ºC ou menos` : `menos de ${i.max} ºC (o próprio ${i.max} não conta)`}` : i.max === Infinity ? `${i.incMin ? `${i.min} ºC ou mais` : `mais de ${i.min} ºC (o próprio ${i.min} não conta)`}` : `${i.min} a ${i.max} ºC`;
    const sim = perto.find(l => Numeros.dentro(p, l.i)), reserva = perto[0]?.nivel ? 'Em princípio, ' : '', cap = x => reserva ? x : x.charAt(0).toUpperCase() + x.slice(1);
    const GERAL = ' É uma regra geral e pode haver excepções.', regra = reserva ? GERAL : '';
    const pr = l => ({ props: l.premissas.slice(0, 6), source: 'inferred' });
    // O que se ensinou que não acontece passa à frente da regra da classe
    const contra = nega.filter(n => !ls.length || n.nivel < ls[0].nivel), nunca = contra.find(n => Numeros.dentro(p, n.i));
    if (nunca) { const r = nunca.nivel ? 'Em princípio, ' : '', d = negada ? 'sim' : 'não'; return { ...pr(nunca), text: `${r}${r ? d : cap(d).replace(/^./, x => x.toUpperCase())}: ${s} não ${f}${valor}${nunca.nivel || nunca.dito.min !== p.min || nunca.dito.max !== p.max ? `, porque ${junta(dizer(nunca))}` : ''}.${r ? GERAL : ''}` }; }
    if (!ls.length) return null;
    const falha = contra.find(n => perto.some(l => Numeros.dentro(n.dito, l.i)));
    if (falha) return { ...pr(falha), isUnknown: true, text: `Não sei ao certo. A regra geral é que ${junta(dizer({ premissas: perto[0].premissas.slice(-1) }))}, mas ensinaste-me uma excepção: ${junta(dizer(falha))}. Não sei a partir de que valor ${s} ${f}.` };
    if (sim) return { ...pr(sim), text: `${reserva}${cap(negada ? 'não' : 'sim')}: ${s} ${f}${valor}, porque ${junta(dizer(sim))}${sim.i.ponto && p.ponto && sim.i.max !== p.max && sim.i.min !== p.min ? `, e isso vale para ${faixa(sim.i)}` : ''}.${regra}` };
    // Fora de um ponto de mudança sabe-se que não; fora de "temperatura negativa" só se sabe que não foi dito
    const nao = perto.every(l => Numeros.separados(p, l.i)), firme = perto.find(l => l.i.ponto);
    if (nao && firme) return { ...pr(firme), text: `${reserva}${cap(negada ? 'sim' : 'não')}: ${s} não ${f}${valor}, porque ${junta(dizer(firme))}, e isso vale para ${faixa(firme.i)}.${regra}` };
    const l = perto[0];
    return { ...pr(l), isUnknown: true, text: nao ? `Não sei ao certo. Sei que ${junta(dizer(l))}, ou seja, com ${faixa(l.i)}. O valor da tua pergunta fica de fora.` : `Depende: ${junta(dizer(l))}, ou seja, com ${faixa(l.i)}. Só parte dos valores da tua pergunta está aí.` };
  }

  // Ao ensinar: já havia outro número para a mesma coisa?
  function diferente(p) {
    const q = p.object && !p.preposicao && p.polarity === 1 && !p.tempo && !p.context && !p.parcial && Numeros.quantidade(p.superficie?.o || p.object);
    if (!q?.entidade || q.tipo !== 'cardinal') return null;
    return factos(p.predicate, q.entidade).find(f => f.p.id !== p.id && mesma(f.sujeito, p.subject) && f.valor !== q.valor)?.p || null;
  }
  return { factos, resolver, excepciona, responder, diferente };
})();
