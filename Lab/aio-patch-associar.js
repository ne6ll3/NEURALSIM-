// ============================================================================
// AIO-PATCH — ASSOCIAR
// O que o grafo de conceitos acrescenta às respostas: procurar o que está ligado a uma coisa,
// comparar duas coisas, mostrar o caminho entre elas e manter o assunto da conversa.
//
// O grafo escolhe o que consultar; o que se diz são sempre proposições que servem para
// responder, com as suas condições. Um caminho entre factos não é uma conclusão, e é dito
// assim. O que só se sabe de uma das coisas não é negado à outra.
// self.GRAFO_DESLIGADO = true desliga tudo isto (testes/grafo.js mede a diferença).
// ============================================================================
const Associar = (() => {
  const limpa = x => String(x || '').trim().replace(/[\s?.!]+$/, '').replace(/^(?:e|mas|então) (?=\S+ \S)/i, '');
  const semArtigo = x => x.trim().toLowerCase().replace(/^(?:[oa]s?|uma?) /, '');
  const minuscula = x => (x = x.replace(/^([oa]s?) \1 /i, '$1 '), /^(O|A|Os|As|Um|Uma) /.test(x) ? x.charAt(0).toLowerCase() + x.slice(1) : x), cap = x => x.charAt(0).toUpperCase() + x.slice(1);
  const junta = v => v.length < 2 ? v.join('') : v.slice(0, -1).join(', ') + ' e ' + v.at(-1);
  const de = x => /^[oa]s? /.test(x) ? 'd' + x : 'de ' + x;
  const citar = p => PropResponseBuilder.citar(p), dito = p => PropResponseBuilder.ditoDe(p), ligado = () => !self.GRAFO_DESLIGADO;
  const facto = l => l.props.map(id => PropositionStore.get(id)).filter(p => PropositionStore.serve(p.id)).sort((a, b) => (b.source === 'taught') - (a.source === 'taught'))[0];
  const frases = ps => [...new Set(ps.map(p => cap(citar(p)) + '.'))].join(' ');
  const sei = (text, props) => ({ text, props: props.slice(0, 6) }), naoSei = (text, props = []) => ({ ...sei(text, props), isUnknown: true });
  const id = x => Conceitos.unidade(x).id, 
    // Angola está em "capital de Angola", mesmo sem nó próprio
    raizes = x => [...(Conceitos.no(x) ? [id(x)] : []), ...Conceitos.compostosDe(id(x))], existe = x => raizes(x).length > 0;

  // ── Procurar ──────────────────────────────────────────────────────────────
  function associados(x) {
    const k = id(x); if (!existe(x)) return naoSei(`Não sei nada sobre ${minuscula(x)}. Podes ensinar-me.`);
    const perto = Conceitos.vizinhas(k), ps = perto.map(facto).filter(Boolean), vistos = new Set([k, ...perto.flatMap(l => [l.de, l.para])]), longe = [];
    for (const c of Conceitos.compostosDe(k)) for (const l of Conceitos.vizinhas(c)) { const p = facto(l); if (p && !ps.includes(p)) ps.push(p); vistos.add(l.de); vistos.add(l.para); }
    if (!ps.length) return naoSei(`Não sei de nada que esteja ligado a ${minuscula(x)} e que possa afirmar.`);
    // A uma ligação de distância, só pelos nós que não ligam quase tudo a quase tudo
    for (const n of [...vistos].filter(n => n !== k)) { const v = Conceitos.vizinhas(n); if (v.length <= 6) for (const l of v) for (const y of [l.de, l.para]) if (!vistos.has(y)) { vistos.add(y); longe.push(Conceitos.no(y)?.nome); } }
    return sei(`${frases(ps.slice(0, 8))}${ps.length > 8 ? ` E mais ${ps.length - 8}.` : ''}${longe.length ? ` Mais longe, através destes: ${junta(longe.filter(Boolean).slice(0, 5))}.` : ''}`, ps);
  }

  // "Quem é médico?": o que chega ao nó por IS
  function quemE(x) {
    if (/^[oa]s? /i.test(x) || Conceitos.no(x)?.tipo === 'entidade') return null;
    const ps = [...new Set([id(x), ...generos(id(x))])].flatMap(k => Conceitos.vizinhas(k).filter(l => l.para === k && l.relacao === 'IS' && l.polaridade === 1).map(facto)).filter(Boolean);
    return ps.length ? sei(frases(ps.slice(0, 8)) + (ps.length > 8 ? ` E mais ${ps.length - 8}.` : ''), ps) : null;
  }
  // "médica" e "médico": a mesma profissão ou qualidade, dita de pessoas diferentes
  const generos = k => /[oa]$/.test(k) && !k.includes(' ') ? [k.slice(0, -1) + (k.endsWith('a') ? 'o' : 'a')].filter(w => { const a = Lexico.analisar(w); return a?.nome || a?.adjectivo; }) : [];

  // ── Comparar ──────────────────────────────────────────────────────────────
  // O que se diz de cada uma, dela própria ou da sua classe
  const tracos = x => PropositionStore.sobre(semArtigo(x)).factos.filter(f => f.p.predicate && !f.p.context && !f.p.tempo && !(f.p.complementos || []).length);
  const alvo = p => { const o = p.object ? Conceitos.unidade(p.superficie?.o || p.object) : { id: '', quantos: null }; const semGenero = p.relation === 'IS' && !/^uma? /i.test(p.superficie?.o || '') && o.id.endsWith('a') && generos(o.id)[0];
    return { rel: `${p.relation}|${p.preposicao || ''}|${semGenero || o.id}`, quantos: o.quantos }; };
  function contrastes(a, b) {
    const A = tracos(a), B = tracos(b), opostos = [], iguais = [], usados = new Set();
    for (const f of A) for (const g of B) {
      const x = alvo(f.p), y = alvo(g.p); if (x.rel !== y.rel) continue;
      if (f.p === g.p || (f.p.polarity === g.p.polarity && x.quantos === y.quantos)) { usados.add(f.p).add(g.p); continue; }
      usados.add(f.p).add(g.p);
      if (f.p.polarity !== g.p.polarity || (x.quantos !== null && y.quantos !== null)) opostos.push([f.p, g.p]);
      if (f.p.polarity === 1 && g.p.polarity === 1) iguais.push({ p: f.p, q: g.p, texto: `${Lexico.conjugar(f.p.predicate, 'p', '3p') || f.p.relationLabel} ${Conceitos.no(x.rel.split('|')[2])?.nome}` });
    }
    // O que a outra é não é uma diferença, e o que também se conclui dela também não
    const so = (fs, outra) => fs.filter(f => !usados.has(f.p) && id(f.p.object || '') !== id(outra) && PropositionStore.sobre(semArtigo(outra)).nos.get(PropositionStore.chave(f.p.object || '')) === undefined).map(f => f.p);
    return { opostos, iguais, soA: so(A, b), soB: so(B, a) };
  }
  function diferencas(a, b) {
    const falta = [a, b].filter(x => !existe(x)).map(minuscula); if (falta.length) return naoSei(`Não sei nada sobre ${junta(falta)}, e por isso não posso comparar.`);
    const { opostos, soA, soB } = contrastes(a, b), partes = [], u = ps => [...new Set(ps.map(dito))].slice(0, 4), [x, y] = [minuscula(a), minuscula(b)];
    if (opostos.length) partes.push(`Diferenças que conheço: ${opostos.slice(0, 4).map(([p, q]) => `${x} ${dito(p)}, e ${y} ${dito(q)}`).join('; ')}.`);
    if (soA.length) partes.push(`${partes.length ? 'Só' : 'O que sei de diferente: só'} ${de(x)} sei que ${junta(u(soA))}.`);
    if (soB.length) partes.push(`Só ${de(y)} sei que ${junta(u(soB))}.`);
    if (!partes.length) return naoSei(`Não sei de nenhuma diferença entre ${x} e ${y}. O que me ensinaste vale para as duas coisas.`);
    if (soA.length || soB.length) partes.push('O que só sei de um não prova que o outro não o tenha.');
    return sei(partes.join(' '), [...opostos.flat(), ...soA, ...soB]);
  }

  // ── Relacionar ────────────────────────────────────────────────────────────
  // O caminho mais curto entre dois nós, até três ligações. As negadas não ligam nada.
  function caminho(a, b, max = 3) {
    let fila = a.map(k => [k, []]); const vistos = new Set(a);
    for (let n = 0; n < max && fila.length; n++) {
      const seguinte = [];
      for (const [k, via] of fila) for (const l of Conceitos.vizinhas(k).filter(l => l.polaridade === 1).sort((x, y) => x.condicional + x.possivel - y.condicional - y.possivel)) {
        const o = l.de === k ? l.para : l.de; if (vistos.has(o)) continue;
        const v = [...via, l]; if (b.includes(o)) return v;
        vistos.add(o); seguinte.push([o, v]);
      }
      fila = seguinte;
    }
    return null;
  }
  // Completa a resposta a "o que têm em comum" e "que relação há": r é o que as proposições já dizem
  function entre(a, b, soComum, r) {
    if (!ligado()) return null;
    const falta = r.iguais.length || r.directas.length ? [] : [a, b].filter(x => !existe(x)).map(minuscula); if (falta.length) return naoSei(`Não sei nada sobre ${junta(falta)}.`);
    const [x, y] = [minuscula(a), minuscula(b)];
    if (soComum || r.iguais.length) {
      const { iguais } = contrastes(a, b), textos = [...new Set([...r.iguais.map(dito)])], ambos = [...new Set(iguais.map(i => i.texto))];
      if (!ambos.length || (!soComum && r.directas.length)) return null;
      return sei(`${r.directas.length ? frases(r.directas) + ' ' : ''}${textos.length ? `O que sei que vale para ${x} e para ${y}: ${textos.join('; ')}. ` : ''}Ambos ${junta(ambos)}, em quantidades diferentes.`, [...r.iguais, ...iguais.flatMap(i => [i.p, i.q])]);
    }
    if (r.directas.length) return null;
    const via = caminho(raizes(a), raizes(b)); if (!via) return naoSei(`Não sei. O que me ensinaste não mostra nenhuma ligação entre ${x} e ${y}.`);
    const ps = via.map(facto);
    return sei(`${cap(x)} e ${y} estão ligados por ${ps.length === 1 ? 'este facto' : 'estes factos'}: ${ps.map(citar).join('; ')}.${ps.length > 1 ? ' É um caminho entre factos, e não uma conclusão.' : ''}`, ps);
  }

  // ── O assunto da conversa ─────────────────────────────────────────────────
  // foco: a última coisa de que se falou. aberta: a última pergunta com "quem", "quantos", "onde"…
  let focos = [], aberta = null;
  const ABERTA = /^(?:o que|que|quem|quant[oa]s?|onde|quando|como|do que|de que|qual|quais|a que horas) /i;
  const comArtigo = (texto, forma) => { const m = texto.match(new RegExp(`(?:^|\\s)((?:[oa]s?|uma?) )?${forma.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[\\s?.!,]|$)`, 'i')); return minuscula(((m?.[1] || '') + forma).trim()); };
  function focar(texto) {
    if (!ligado()) return;
    const t = String(texto || ''), q = /\?/.test(t) || ABERTA.test(t), ns = Conceitos.mencionados(t); if (!ns.length) return;
    const suj = (q ? Interprete.perguntar(t) : Interprete.ler(t).afirmacoes).map(l => l.sujeito).find(s => s && !s.pronome && existe(s.texto));
    const n = suj ? ns.find(n => n.id === id(suj.texto)) : ns.find(n => Conceitos.no(n.forma)?.tipo === 'entidade') || ns.at(-1); if (!n) return;
    const forma = comArtigo(t, n.forma.replace(/^(?:[oa]s?|uma?) /i, ''));
    if (!suj && /(?:^|\s)(?:ele|ela)s?(?=\s|$)/i.test(t)) return;
    const novo = { id: n.id, forma, feminino: /^as? /.test(forma), masculino: /^os? /.test(forma), plural: /^[oa]s /.test(forma) };
    focos = [novo, ...focos.filter(f => f.id !== n.id)].slice(0, 4);
    aberta = q && ABERTA.test(limpa(t)) ? limpa(t) : null;
  }
  function completar(entrada) {
    focos = focos.filter(f => Conceitos.no(f.id)); const foco = focos[0]; if (!ligado() || !foco) return entrada;
    const t = limpa(entrada); let m;
    // "E Júpiter?" depois de "Quantas luas tem Marte?"
    if (aberta && (m = String(entrada).trim().match(/^e (?:quanto a |sobre )?((?:[oa]s? )?[^\s?]+(?: [^\s?]+)?)\s*\?*$/i)) && existe(m[1]) && !Interprete.perguntar(m[1] + '?').some(l => l.falta === null && l.sujeito)) {
      const i = aberta.toLowerCase().lastIndexOf(foco.forma.toLowerCase()); if (i >= 0) return aberta.slice(0, i) + m[1] + aberta.slice(i + foco.forma.length) + '?';
    }
    // "Ele é gasoso?": o assunto mais recente que concorde em género e número
    if ((m = t.match(/^(.*?)(?:^|\s)(ele|ela|eles|elas)(?=\s|$)(.*)$/i)) && (/\?/.test(entrada) || ABERTA.test(t))) {
      const p = m[2].toLowerCase(), fem = p.startsWith('ela'), pl = p.endsWith('s'), f = focos.find(f => !(fem ? f.masculino : f.feminino) && pl === f.plural);
      return f ? cap(`${m[1]} ${f.forma}${m[3]}`.trim()) + '?' : entrada;
    }
    // "Quantas luas tem?", "O que come?", "Onde vive?": falta dizer de quem
    if (/\?/.test(entrada) && (m = t.match(/^(quant[oa]s? \S+|o que|onde|quando|como|d?o que|de que) (\S+)$/i))) {
      const lemas = Interprete.formasDe(m[2]); if (!lemas.length || lemas.some(l => /^(acontecer|suceder|haver|existir|ser|estar|significar|passar|querer|fazer|chover|nevar|trovejar|amanhecer|anoitecer)$/.test(l))) return entrada;
      // "O que voa?" pergunta quem voa; "O que come?" só é sobre o assunto se se souber o que ele come
      if (/^o que$/i.test(m[1]) && !PropositionStore.sobre(semArtigo(foco.forma)).factos.some(f => f.p.object && lemas.includes(f.p.predicate))) return entrada;
      return `${cap(t)} ${foco.forma}?`;
    }
    if (/\?/.test(entrada) && (m = t.match(/^(?:o que|como) (?:é|são)$/i))) return `${cap(t)} ${foco.forma}?`;
    return entrada;
  }

  // ── Que pergunta é ────────────────────────────────────────────────────────
  const N = '((?:[oa]s? |uma? )?[^,?]+?)', LIG = '(?:relacionad|ligad|associad|conectad)[oa]s?', ART = { à: 'a ', às: 'as ', ao: 'o ', aos: 'os ', a: '', com: '' };
  function responder(texto) {
    if (!ligado()) return null;
    const t = limpa(texto); let m;
    if ((m = t.match(new RegExp(`^(?:o |a )?(?:que|quem|que coisas|que conceitos) (?:é que )?(?:está|estão|é|são) ${LIG} (à|às|ao|aos|a|com) ${N}$`, 'i')) || t.match(new RegExp(`^(?:o )?(?:que|que coisas|que conceitos) (?:é que )?se (?:relacionam?|ligam?|associam?) (à|às|ao|aos|a|com) ${N}$`, 'i')) || t.match(new RegExp(`^(?:o )?que (?:é que )?tem a ver (com) ${N}$`, 'i')))) return associados(ART[m[1].toLowerCase()] + m[2]);
    if ((m = t.match(new RegExp(`^quem (?:é que )?(?:é|são) ${N}$`, 'i')))) return quemE(m[1]);
    if ((m = t.match(new RegExp(`diferen[çc]as? (?:que )?(?:há |existe |existem )?entre ${N} e ${N}$`, 'i')) || t.match(new RegExp(`^em que (?:é que )?(?:diferem|se distinguem|são diferentes) ${N} e ${N}$`, 'i')) || t.match(new RegExp(`^em que (?:é que )?${N} (?:difere|se distingue|é diferente) d(?:e |(?=[oa]))${N}$`, 'i')) || t.match(new RegExp(`^compara ${N} (?:e|com) ${N}$`, 'i')))) return diferencas(m[1], m[2]);
    if ((m = t.match(new RegExp(`^como (?:é que )?se (?:relacionam|ligam|associam) ${N} e ${N}$`, 'i')) || t.match(new RegExp(`^como (?:é que )?(?:está|estão|se relaciona|se liga) ${N} (?:${LIG} )?(?:com|a) ${N}$`, 'i')))) {
      const r = PropositionStore.comum(semArtigo(m[1]), semArtigo(m[2])), g = entre(m[1], m[2], false, r); if (g) return g;
      return sei([frases(r.directas), r.iguais.length ? `O que sei que vale para ${minuscula(m[1])} e para ${minuscula(m[2])}: ${[...new Set(r.iguais.map(dito))].join('; ')}.` : ''].filter(Boolean).join(' '), [...r.directas, ...r.iguais]);
    }
    return null;
  }
  return { responder, entre, completar, focar, caminho, foco: () => focos[0] || null };
})();
