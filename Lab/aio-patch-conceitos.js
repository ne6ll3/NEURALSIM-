// ============================================================================
// AIO-PATCH — GRAFO DE CONCEITOS
// Liga as duas memórias. A proposição guarda o facto; o grafo guarda as entidades e os
// conceitos de que ela fala, e as relações entre eles.
//
//   Proposição p_41 "Marte é um planeta"  →  nó marte ──IS──> nó planeta   [p_41]
//
// O grafo é um índice das proposições, refeito ao abrir e acertado sempre que uma é gravada.
// Por isso não há referências órfãs (um nó só existe enquanto uma proposição o usa) nem duas
// versões da verdade: a origem e o estado epistémico lêem-se na proposição, e nunca aqui.
// Não grava nada na base de dados.
// ============================================================================
const Conceitos = (() => {
  const _nos = new Map();        // id → { id, formas: Map(forma → vezes), props: Set }
  const _ligacoes = new Map();   // chave → { chave, de, relacao, verbo, para, polaridade, quantos, condicional, possivel, props: Set }
  const _daProp = new Map();     // id da proposição → { nos: [{ no, papel, forma }], ligacao }
  const chave = x => PropositionStore.chave(x);
  // Aqui o número faz parte da coisa: "18 horas" e "5 graus" não são quantas coisas há
  const MEDIDA = /^(horas?|minutos?|segundos?|dias?|semanas?|mes|mês|meses|anos?|séculos?|graus?|graus celsius|metros?|quilómetros?|centímetros?|quilos?|gramas?|litros?)$/;

  // ── De que coisa se fala ──────────────────────────────────────────────────
  // "duas luas" → o nó é lua, e o 2 pertence à ligação; "sua lua" → lua
  function unidade(texto) {
    const forma = String(texto).trim().replace(/^(?:(?:[oa]s?|uma?|uns|umas|seus?|suas?) )+(?=\S)/i, ''), q = Numeros.quantidade(forma), c = q?.entidade ? null : Numeros.composta(forma);
    if (c) return { id: chave(c.recipiente), forma: c.recipiente, quantos: c.vezes };
    if (q?.entidade && q.tipo === 'cardinal' && !MEDIDA.test(q.entidade)) return { id: chave(q.entidade), forma: q.entidade, quantos: q.valor };
    return { id: chave(forma), forma, quantos: null };
  }

  // ── Uma proposição entra, muda ou sai ─────────────────────────────────────
  function retirar(id) {
    const r = _daProp.get(id); if (!r) return;
    _daProp.delete(id);
    for (const { no, forma } of r.nos) {
      const n = _nos.get(no); if (!n) continue;
      const v = (n.formas.get(forma) || 0) - 1; v > 0 ? n.formas.set(forma, v) : n.formas.delete(forma);
      n.props.delete(id); if (!n.props.size) _nos.delete(no);
    }
    const l = _ligacoes.get(r.ligacao); if (l) { l.props.delete(id); if (!l.props.size) _ligacoes.delete(l.chave); }
  }
  function actualizar(p) {
    retirar(p.id);
    if (p.state === 'archived' || !p.subject) return;
    // "Marte" e não "marte": a forma como foi dito, quando fala da mesma coisa
    const dito = (campo, x) => { const s = p.superficie?.[campo]; return s && unidade(s).id === unidade(x).id ? s : x; };
    const palavras = String(p.predicate || '').split(' '), possivel = /^(poder|conseguir)$/.test(palavras[0]) && palavras.length > 1, verbo = possivel ? palavras.slice(1).join(' ') : p.predicate || '';
    const s = unidade(dito('s', p.subject)), o = p.object ? unidade(dito('o', p.object)) : verbo ? { id: verbo, forma: verbo, quantos: null } : null, r = { nos: [], ligacao: null };
    const ligar = (u, papel) => {
      let n = _nos.get(u.id); if (!n) _nos.set(u.id, n = { id: u.id, formas: new Map(), props: new Set() });
      n.formas.set(u.forma, (n.formas.get(u.forma) || 0) + 1); n.props.add(p.id); r.nos.push({ no: u.id, papel, forma: u.forma });
    };
    ligar(s, 'sujeito'); if (o) ligar(o, p.object ? 'objecto' : 'acção');
    if (o) {
      const l = { de: s.id, relacao: p.object ? p.relation : 'FAZ', verbo: verbo + (p.preposicao ? ' ' + p.preposicao : ''), para: o.id, polaridade: p.polarity, quantos: o.quantos, condicional: !!p.condicoes || (!!p.context && !/^(porque|pois|visto|já que|uma vez que|embora|apesar)/i.test(p.context)), possivel };
      l.chave = Object.values(l).join('|');
      if (!_ligacoes.has(l.chave)) _ligacoes.set(l.chave, { ...l, props: new Set() });
      _ligacoes.get(l.chave).props.add(p.id); r.ligacao = l.chave;
    }
    _daProp.set(p.id, r);
  }

  // ── Consultar ─────────────────────────────────────────────────────────────
  // Uma ligação é válida enquanto alguma das suas proposições servir para responder
  const valida = l => [...l.props].some(id => PropositionStore.serve(id));
  function tipo(n) {
    const de = [...n.props].map(id => _daProp.get(id).nos.find(x => x.no === n.id)?.papel), formas = [...n.formas.keys()], base = formas[0].split(' ')[0].toLowerCase(), a = Lexico.analisar(base);
    if (de.every(x => x === 'acção')) return 'acção';
    if (/^\d+ (?:horas?|dias?|anos?)$/.test(n.id) || /^(noite|dia|tarde|manhã|madrugada)$/.test(n.id)) return 'momento';
    if (a?.nome || a?.adjectivo) return a.proprio && formas.some(f => /^\p{Lu}/u.test(f)) ? 'entidade' : 'conceito';
    return a?.proprio || formas.some(f => /^\p{Lu}/u.test(f)) ? 'entidade' : 'conceito';
  }
  // Um conceito mostra-se no singular ("lua"); uma palavra desconhecida, tal como foi dita
  function nome(n) {
    const formas = [...n.formas.keys()];
    if (tipo(n) === 'entidade') return formas.find(f => /^\p{Lu}/u.test(f)) || formas[0];
    if (/^\d/.test(n.id)) return formas[0].toLowerCase();
    return n.id.split(' ').every(w => Lexico.analisar(w) || /^\d/.test(w)) ? n.id : formas.map(f => f.charAt(0).toLowerCase() + f.slice(1)).sort((a, b) => a.length - b.length)[0];
  }
  const ver = n => n && { id: n.id, nome: nome(n), tipo: tipo(n), formas: [...n.formas.keys()], proposicoes: [...n.props] };
  const no = x => ver(_nos.get(unidade(x).id)) || null;
  const nosDe = id => (_daProp.get(id)?.nos || []).map(({ no, papel }) => ({ no, papel }));
  // As ligações de um nó, pelo seu identificador, sem percorrer o grafo todo
  function vizinhas(k, todas) {
    const v = new Set([...(_nos.get(k)?.props || [])].map(id => _ligacoes.get(_daProp.get(id).ligacao)).filter(Boolean));
    return [...v].filter(l => todas || valida(l)).map(l => ({ ...l, props: [...l.props] }));
  }
  const ligacoesDe = (x, todas) => vizinhas(unidade(x).id, todas);
  // "luz do sol" e "luz própria" para luz: os nós de que este faz parte
  const compostosDe = k => k.includes(' ') ? [] : [..._nos.keys()].filter(id => id.includes(' ') && id.split(' ').includes(k));
  // Os nós de que um texto fala, pela ordem em que aparecem: { id, forma }
  function mencionados(texto) {
    const ws = String(texto).trim().replace(/[?.!]+$/, '').split(/[\s,]+/), v = [];
    for (let i = 0; i < ws.length;) {
      let n = Math.min(4, ws.length - i); for (; n > 0; n--) { const f = ws.slice(i, i + n).join(' '), id = unidade(f).id; if (_nos.has(id) && !/^(?:[oa]s?|uma?)$/i.test(f)) { v.push({ id, forma: f }); break; } }
      i += n || 1;
    }
    return v;
  }
  // "luz do sol" → luz, sol: só as partes que também são nós. Calculado na altura, para nunca apontar para o que já saiu
  const partesDe = x => { const k = unidade(x).id; return k.includes(' ') ? [...new Set(k.split(' '))].filter(w => _nos.has(w)) : []; };
  const resumo = () => ({ nos: _nos.size, ligacoes: _ligacoes.size, proposicoes: _daProp.size, partilhados: [..._nos.values()].filter(n => n.props.size > 1).length });

  // O que está mal, se alguma coisa estiver. Vazio = as duas memórias coincidem
  function verificar() {
    const mal = [], vivas = new Map(PropositionStore.todas().filter(p => p.state !== 'archived' && p.subject).map(p => [p.id, p]));
    for (const id of vivas.keys()) if (!_daProp.has(id)) mal.push(`${id} sem nó`);
    for (const [id, r] of _daProp) {
      if (!vivas.has(id)) mal.push(`${id} já não existe`);
      for (const { no } of r.nos) if (!_nos.get(no)?.props.has(id)) mal.push(`${id} → ${no} sem volta`);
      if (r.ligacao && !_ligacoes.get(r.ligacao)?.props.has(id)) mal.push(`${id} fora da sua ligação`);
    }
    for (const n of _nos.values()) { if (!n.props.size) mal.push(`${n.id} órfão`); for (const id of n.props) if (!_daProp.get(id)?.nos.some(x => x.no === n.id)) mal.push(`${n.id} → ${id} sem volta`); }
    for (const l of _ligacoes.values()) { if (!l.props.size) mal.push(`${l.chave} sem proposição`); if (!_nos.has(l.de) || !_nos.has(l.para)) mal.push(`${l.chave} sem nó`); for (const id of l.props) if (_daProp.get(id)?.ligacao !== l.chave) mal.push(`${l.chave} → ${id} sem volta`); }
    return mal;
  }

  // ── Mostrar: /grafo e /grafo:"Marte" ──────────────────────────────────────
  // As relações conhecidas pelo código (IS, HAS, CAUSES…) e o verbo que foi dito
  const rotulo = l => l.relacao === 'FAZ' ? 'faz' : l.relacao === 'IS' ? 'IS' : /^[A-Z_]+$/.test(l.relacao) ? `${l.relacao} (${l.verbo})` : l.verbo;
  function mostrar(x) {
    if (!x) {
      const r = resumo(), mal = verificar(), antigos = brain.nodes.size;
      if (!r.nos) return 'O grafo ainda está vazio. Ensina-me alguma coisa primeiro.';
      const mais = [..._nos.values()].sort((a, b) => b.props.size - a.props.size).slice(0, 8).map(n => `${nome(n)} (${n.props.size})`);
      return `${r.nos} nós, ${r.ligacoes} ligações e ${r.proposicoes} proposições ligadas. ${mal.length ? `Há ${mal.length} referências por acertar: ${mal.slice(0, 3).join('; ')}.` : 'Nenhuma referência órfã.'} Nós com mais proposições: ${mais.join(', ')}.${antigos ? ` Guardados à parte: ${antigos} nós antigos.` : ''} Para ver um: /grafo:"nome".`;
    }
    const n = no(x); if (!n) return `Não há nenhum nó "${x}".`;
    const linhas = ligacoesDe(x, true).slice(0, 12).map(l => {
      const ps = l.props.map(id => PropositionStore.get(id)), fora = l.de === n.id;
      const extra = [l.polaridade === -1 && 'negada', l.quantos !== null && `quantos: ${l.quantos}`, l.condicional && 'só com condição', l.possivel && 'possível', ...new Set(ps.map(p => `${p.epistemic}, ${p.id}`))].filter(Boolean);
      return `• ${nome(_nos.get(l.de))} → ${rotulo(l)} → ${nome(_nos.get(l.para))} (${extra.join('; ')})`;
    });
    const total = ligacoesDe(x, true).length, partes = partesDe(x);
    return `${n.nome}: ${n.tipo}, em ${n.proposicoes.length} ${n.proposicoes.length === 1 ? 'proposição' : 'proposições'}.${partes.length ? ` Partes: ${partes.join(', ')}.` : ''}\n${linhas.join('\n')}${total > 12 ? `\nE mais ${total - 12}.` : ''}`;
  }

  // ── Os nós antigos ────────────────────────────────────────────────────────
  // Ficam guardados como estavam. O núcleo (aio-worker-v4.js)
  // deixa de criar nós com mensagens inteiras quando este módulo está presente.
  const _estatisticas = brain.getStats;
  brain.getStats = function() { const r = resumo(), a = _estatisticas.call(this); return { ...a, nodes: r.nos, synapses: r.ligacoes, antigos: { nodes: a.nodes, synapses: a.synapses } }; };

  return { actualizar, retirar, no, nosDe, ligacoesDe, vizinhas, compostosDe, mencionados, partesDe, valida, resumo, verificar, mostrar, unidade };
})();
