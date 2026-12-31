// ============================================================================
// AIO-PATCH — TEMPO
// Responde a perguntas sobre quando as coisas acontecem e por que ordem, a partir dos factos
// guardados. As horas vêm de Estrutura; os factos vêm do PropositionStore. Só lê.
//
//   "A noite dura das 18 às 0 horas"  → a noite começa às 18 e acaba às 0
//   "O João come antes de sair"       → comer vem antes de sair, para o João
//
// Princípio: saber quando uma coisa começa não diz quando acaba. O que falta é dito.
// ============================================================================
const Tempo = (() => {
  const INICIO = /^(começar|iniciar|principiar|arrancar|abrir|entrar)$/, FIM = /^(acabar|terminar|findar|fechar|cessar)$/, DURACAO = /^(durar|decorrer|ir|estender)$/;
  const chave = x => PropositionStore.chave(x), citar = p => PropResponseBuilder.citar(p), junta = v => v.length < 2 ? v.join('') : v.slice(0, -1).join(', ') + ' e ' + v.at(-1);
  const cap = x => x.charAt(0).toUpperCase() + x.slice(1), semArtigo = x => String(x).trim().toLowerCase().replace(/^(o|a|os|as|um|uma) /, '');
  const razoes = ps => junta([...new Set(ps.map(citar))]), frases = ps => [...new Set(ps.map(p => cap(citar(p)) + '.'))].join(' ');
  const { hora, dizerHora, PERIODO } = Estrutura;
  const sei = (text, props) => ({ text, props: props.slice(0, 6), source: 'inferred' }), naoSei = (text, props = []) => ({ ...sei(text, props), isUnknown: true });
  // "das", "às" e "à" já vêm separados da preposição na memória: usa-se a frase como foi dita
  const partes = p => [p.context, p.superficie?.o, ...(p.complementos || [])].filter(Boolean);
  const quando = p => { for (const x of [partes(p).slice(p.context ? 1 : 0).join(' '), ...partes(p)]) { const h = hora(x); if (h) return h; } return null; };

  // ── Horas ─────────────────────────────────────────────────────────────────
  function momentos() {
    const v = [];
    for (const p of PropositionStore.ensinados()) { if (p.polarity !== 1 || p.tempo) continue; const h = quando(p); if (h) v.push({ p, h }); }
    return v;
  }
  // O que se sabe do começo e do fim de uma coisa: { inicio, fim, ps, inclui }
  function periodo(nome) {
    const k = chave(semArtigo(nome)), r = { ps: [], inclui: [] };
    const por = (campo, x, p) => { if (r[campo] !== undefined && r[campo] !== x) r.duvida = true; r[campo] = x; r.ps.push(p); };
    for (const { p, h } of momentos()) {
      if (chave(p.subject) !== k) continue;
      if (h.de !== undefined && DURACAO.test(p.predicate)) { por('inicio', h.de, p); por('fim', h.ate, p); }
      else if (h.em !== undefined && INICIO.test(p.predicate)) por('inicio', h.em, p);
      else if (h.em !== undefined && FIM.test(p.predicate)) por('fim', h.em, p);
      else if (h.em !== undefined && p.predicate === 'incluir') { r.inclui.push(h.em); r.ps.push(p); }
    }
    // "A noite começa quando o sol se põe": o começo pode estar noutra coisa, sem hora
    return r.ps.length ? r : null;
  }
  const volta = (x, de) => (x - de + 24) % 24;
  const estaEm = (t, de, ate) => volta(t, de) < (volta(ate, de) || 24);

  function eNesseMomento(nome, t, negada) {
    const r = periodo(nome), n = `${Estrutura.artigo(nome)} ${nome}`; if (!r) return null;
    if (r.duvida) return naoSei(`Não sei: ensinaste-me horas diferentes. ${frases(r.ps)} Qual está certa?`, r.ps);
    const dizer = (sim, ps) => sei(`${sim !== negada ? 'Sim' : 'Não'}: ${dizerHora(t)} ${sim ? '' : 'não '}é ${nome}, porque ${razoes(ps)}.`, ps);
    if (r.inclui.includes(t)) return dizer(true, r.ps);
    if (r.inicio !== undefined && r.fim !== undefined) return t === r.fim && t !== r.inicio ? naoSei(`Não sei ao certo: ${dizerHora(t)} é exactamente quando ${n} acaba. Sei que ${razoes(r.ps)}.`, r.ps) : dizer(estaEm(t, r.inicio, r.fim), r.ps);
    if (r.inicio === t) return dizer(true, r.ps);
    return naoSei(`Não sei ao certo. Sei que ${razoes(r.ps)}, mas não me ensinaste quando ${n} ${r.inicio === undefined ? 'começa' : 'acaba'}.`, r.ps);
  }
  // Os factos que valem a esta hora
  const activos = t => momentos().filter(({ p, h }) => h.em !== undefined ? h.em === t : estaEm(t, h.de, h.ate)).map(x => x.p);
  // O que foi dito com "quando a noite começa", "à noite", "durante a noite"
  function ligados(nome, verbo) {
    const k = semArtigo(nome), re = new RegExp(`(?:^| )(?:quando (?:[oa]s? )?${k} \\S+|quando \\S+ (?:[oa]s? )?${k}|(?:à|a|de|na|no|durante [oa]|ao) ${k})(?= |,|$)`, 'i');
    return PropositionStore.ensinados().filter(p => chave(p.subject) !== chave(k) && partes(p).some(x => { const m = String(x).match(re); if (!m) return false;
      const w = /^ ?quando/i.test(m[0]) && m[0].trim().split(' ').flatMap(Interprete.formasDe); return !w || !verbo || w.some(l => verbo.test(l)); }));
  }

  function porHoras(t) {
    let m;
    const INI = '(começa|inicia|acaba|termina|começam|acabam|terminam)', N = '((?:[oa]s? )?[\\p{L} ]+?)';
    if ((m = t.match(new RegExp(`^(?:quando|a que horas?|que horas?) (?:é que )?(?:se )?${INI} ${N}$`, 'iu'))) || (m = t.match(new RegExp(`^(?:quando|a que horas?) (?:é que )?${N} ${INI}$`, 'iu'))) || (m = t.match(new RegExp(`^${N} (?:é que )?${INI} (?:quando|a que horas?)$`, 'iu')))) {
      const [verbo, nome] = new RegExp(`^${INI}$`, 'i').test(m[1]) ? [m[1], m[2]] : [m[2], m[1]], r = periodo(nome), campo = /^(com|ini)/i.test(verbo) ? 'inicio' : 'fim'; 
      if (!r) return null;
      if (r.duvida) return naoSei(`Não sei: ensinaste-me horas diferentes. ${frases(r.ps)} Qual está certa?`, r.ps);
      if (r[campo] === undefined) return naoSei(`Não sei. Sei só que ${razoes(r.ps)}.`, r.ps);
      const directo = r.ps.find(p => (campo === 'inicio' ? INICIO : FIM).test(p.predicate));
      return directo ? sei(frases([directo]), [directo]) : sei(`${cap(minusculo(nome))} ${verbo.toLowerCase()} ${dizerHora(r[campo])}, porque ${razoes(r.ps)}.`, r.ps);
    }
    if ((m = t.match(new RegExp(`^(?:o )?que (?:é que )?(?:acontece|sucede|se passa|há|se faz) (.+)$`, 'i')))) {
      const x = m[1], h = hora(x);
      if (h?.em !== undefined) { const ps = activos(h.em); return ps.length ? sei(frases(ps), ps) : naoSei(`Não sei. Não me ensinaste nada que aconteça ${dizerHora(h.em)}.`); }
      const q = x.match(new RegExp(`^quando (?:${INI} ${N}|${N} ${INI})$`, 'iu')) || x.match(/^(?:à|a|de|durante [oa]|na|no) ([\p{L}]+)$/iu); if (!q) return null;
      const nome = (q[2] || q[3] || q[1]), verbo = q[4] || (q[2] && q[1]), campo = verbo && (/^(com|ini)/i.test(verbo) ? 'inicio' : 'fim'), r = periodo(nome);
      const ps = ligados(nome, campo && (campo === 'inicio' ? INICIO : FIM)), proprios = r?.ps || [];
      if (r && !r.duvida) for (const { p, h } of momentos()) {
        if (proprios.includes(p) || ps.includes(p)) continue;
        const dentro = campo ? r[campo] !== undefined && (h.em !== undefined ? h.em === r[campo] : estaEm(r[campo], h.de, h.ate)) : r.inicio !== undefined && r.fim !== undefined && (h.em !== undefined ? estaEm(h.em, r.inicio, r.fim) : estaEm(h.de, r.inicio, r.fim) || estaEm(r.inicio, h.de, h.ate));
        if (dentro) ps.push(p);
      }
      if (!ps.length && !proprios.length) return null;
      return ps.length ? sei(frases([...ps, ...proprios]), [...ps, ...proprios]) : naoSei(`Não me ensinaste o que acontece nessa altura. O que sei é: ${frases(proprios)}`, proprios);
    }
    // "O João trabalha às 10 horas?", "O que faz o João às 10 horas?"
    if ((m = t.match(/^(.+?),? ((?:às|as|ao|à) .+)$/i)) && hora(m[2])?.em !== undefined) {
      const h = hora(m[2]).em, f = m[1].match(/^(?:o )?que (?:é que )?(?:faz|está a fazer) (.+)$/i);
      if (f) { const ps = activos(h).filter(p => chave(p.subject) === chave(semArtigo(f[1]))); if (ps.length) return sei(frases(ps), ps); }
      const q = !f && Interprete.perguntar(m[1] + '?').find(q => q.falta === null && q.sujeito && !q.negada && !q.quantificador);
      const v = q ? momentos().filter(({ p }) => p.predicate === q.verbo.lema && chave(p.subject) === chave(q.sujeito.texto) && (!q.objecto || String(p.superficie?.o || p.object || '').toLowerCase().includes(q.objecto.texto.toLowerCase()))) : [];
      const sim = v.find(({ h: x }) => x.em !== undefined ? x.em === h : estaEm(h, x.de, x.ate));
      if (sim) return sei(sim.h.em !== undefined ? `Sim. ${frases([sim.p])}` : `Sim, porque ${razoes([sim.p])}.`, [sim.p]);
      if (v.length) return naoSei(`Não sei ao certo. O que sei é que ${razoes(v.map(x => x.p))}, e ${dizerHora(h)} fica fora disso.`, v.map(x => x.p));
    }
    // "O que faz o João à noite?"
    if ((m = t.match(new RegExp(`^(?:o )?que (?:é que )?(?:faz|fazem) (.+?) (?:à|a|de|durante [oa]) ${PERIODO}$`, 'i')))) {
      const s = chave(semArtigo(m[1])), r = periodo(m[2]), ps = ligados(m[2]).filter(p => chave(p.subject) === s);
      const nessa = [];
      if (r && !r.duvida && r.inicio !== undefined && r.fim !== undefined) for (const { p, h } of momentos()) if (chave(p.subject) === s && h.em !== undefined && estaEm(h.em, r.inicio, r.fim)) nessa.push(p);
      const todos = [...new Set([...ps, ...nessa])]; if (todos.length) return sei(frases(todos), todos);
    }
    // "Quando almoça o João?"
    if (/^(?:quando|a que horas?) /i.test(t)) {
      const q = Interprete.perguntar(t.replace(/^a que horas?/i, 'Quando') + '?').find(q => q.falta === 'circunstancia' && q.sujeito && !q.negada && !q.quantificador);
      const ps = q ? momentos().map(x => x.p).filter(p => p.predicate === q.verbo.lema && chave(p.subject) === chave(q.sujeito.texto) && (!q.objecto || chave(p.object || '') === chave(q.objecto.texto))) : [];
      if (ps.length) return sei(frases(ps), ps);
    }
    const u = Estrutura.numeros(t);
    if ((m = u.match(new RegExp(`^(não )?é (?:de )?${PERIODO} (?:às|as|à|ao) .+$`))) || (m = u.match(new RegExp(`^(?:às|as|à|ao) .+? (?:já |ainda )?(não )?é (?:de )?${PERIODO}$`)))) { const h = hora(u); return h?.em === undefined ? null : eNesseMomento(m[2], h.em, !!m[1]); }
    // "Se o João sai às dezoito, sai à noite?"
    if ((m = u.match(new RegExp(`^se .+ (?:às|as) .+?,? .*(?:à|a|de|durante a|durante o) ${PERIODO}$`)))) { const h = hora(u.replace(/ (à|a|de) (noite|dia|tarde|manhã|madrugada)$/, '')); return h?.em === undefined ? null : eNesseMomento(m[1], h.em, false); }
    return null;
  }
  // "O que acontece quando chove?", "O que faz o João quando sai?": o que foi dito com essa mesma
  // circunstância. As palavras têm de ser as mesmas, menos a flexão do verbo e os artigos.
  function porCircunstancia(t) {
    const m = t.match(/^(?:o )?que (?:é que )?(?:acontece|sucede|se passa|(?:faz|fazem) (.+?)|((?:[oa]s? )?\S+) (?:faz|fazem)) (?:sempre que|assim que|logo que|cada vez que|quando|enquanto) (.+)$/i); if (!m) return null;
    const quem = m[1] || m[2], ws = x => semArtigo(String(x).toLowerCase()).replace(/[,.]/g, '').split(/\s+/).filter(w => !/^([oa]s?|quando|enquanto|se|sempre|assim|logo|cada|vez|que)$/.test(w));
    const igual = (a, b) => a === b || chave(a) === chave(b) || Interprete.formasDe(a).some(l => Interprete.formasDe(b).includes(l));
    const pedido = ws(m[3]), ps = PropositionStore.ensinados().filter(p => {
      if (!p.context || !(/ enquanto /i.test(t) ? /^enquanto/i : /^(quando|sempre|assim|logo|cada)/i).test(p.context) || (quem && chave(p.subject) !== chave(semArtigo(quem)))) return false;
      const dito = ws(p.context); return dito.length === pedido.length && pedido.every(w => dito.some(d => igual(w, d)));
    });
    return ps.length ? sei(frases(ps), ps) : null;
  }
  const minusculo = x => /^(O|A|Os|As) /.test(x) ? x.charAt(0).toLowerCase() + x.slice(1) : x;

  // ── Ordem ─────────────────────────────────────────────────────────────────
  // Cada acontecimento é quem o faz e o que faz ("joão|comer"), ou o próprio nome ("janeiro")
  const VIR = /^(vir|ser|acontecer|ocorrer|chegar)$/;
  function ordem() {
    const arestas = [];
    for (const p of PropositionStore.ensinados()) {
      if (p.polarity !== 1 || p.tempo || p.parcial) continue;
      const m = partes(p).map(x => String(x).match(/^(antes|depois) d(?:e|[oa]s?) (?:[oa]s? )?(.+)$/i)).find(Boolean); if (!m) continue;
      const inf = Interprete.formasDe(m[2].split(' ')[0]).find(l => l === m[2].split(' ')[0].toLowerCase()), s = chave(p.subject);
      const a = VIR.test(p.predicate) && !inf ? s : `${s}|${p.predicate}`, b = inf ? `${s}|${inf}` : VIR.test(p.predicate) ? chave(m[2]) : null; if (!b || a === b) continue;
      arestas.push(/^antes$/i.test(m[1]) ? { de: a, ate: b, p } : { de: b, ate: a, p });
    }
    return arestas;
  }
  // Por que ordem se chega de um acontecimento a outro, com as razões
  function seguintes(de, arestas, sentido = 1) {
    const v = new Map([[de, []]]), fila = [de];
    while (fila.length) { const n = fila.shift(); for (const x of arestas) { const [i, f] = sentido === 1 ? [x.de, x.ate] : [x.ate, x.de]; if (i === n && !v.has(f)) { v.set(f, [...v.get(n), x.p]); fila.push(f); } } }
    v.delete(de); return v;
  }
  function porOrdem(t) {
    let m; const q = '(antes|depois) d(?:e|[oa]s?) (?:[oa]s? )?(\\S+)';
    if ((m = t.match(new RegExp(`^(?:o )?que (?:é que )?(?:faz|vem|acontece) (?:([^?]+?) )?${q}$`, 'i')))) {
      const inf = Interprete.formasDe(m[3]).includes(m[3].toLowerCase()), k = inf ? m[1] && `${chave(semArtigo(m[1]))}|${m[3].toLowerCase()}` : chave(m[3]); if (!k) return null;
      const v = seguintes(k, ordem(), /^antes$/i.test(m[2]) ? -1 : 1); if (!v.size) return null;
      const nomes = [...v.keys()].map(x => x.includes('|') ? Lexico.conjugar(x.split('|')[1], 'p', '3s') || x.split('|')[1] : cap(x)), ps = [...new Set([...v.values()].flat())];
      return sei(`${m[1] && inf ? cap(minusculo(m[1])) + ' ' : ''}${junta(nomes)}, porque ${razoes(ps)}.`, ps);
    }
    if (!(m = t.match(new RegExp(`^(.+?) (\\S+) ${q}$`, 'i')))) return null;
    const lemas = Interprete.formasDe(m[2]), inf = Interprete.formasDe(m[4]).includes(m[4].toLowerCase()), s = chave(semArtigo(m[1])); if (!lemas.length || /^(quem|quando|porque|como|onde|que)$/i.test(m[1])) return null;
    const arestas = ordem(), b = inf ? `${s}|${m[4].toLowerCase()}` : chave(m[4]);
    for (const l of lemas) {
      const a = inf ? `${s}|${l}` : VIR.test(l) ? s : null; if (!a) continue;
      const depois = seguintes(a, arestas).get(b), antes = seguintes(b, arestas).get(a); if (!depois && !antes) continue;
      if (depois && antes) return naoSei(`Não sei: o que me ensinaste sobre a ordem contradiz-se. ${frases([...depois, ...antes])}`, [...depois, ...antes]);
      const sim = /^antes$/i.test(m[3]) ? !!depois : !!antes, ps = depois || antes;
      return sei(ps.length === 1 && sim ? `Sim. ${frases(ps)}` : `${sim ? 'Sim' : 'Não'}: ${minusculo(m[1])} ${sim ? '' : 'não '}${m[2]} ${m[3]} de ${m[4]}, porque ${razoes(ps)}.`, ps);
    }
    return null;
  }

  function responder(texto) {
    const t = String(texto).trim().replace(/[\s?.!]+$/, '').replace(/^(e|mas|então) /i, '');
    return porHoras(t) || porOrdem(t) || porCircunstancia(t);
  }
  return { responder, periodo, hora };
})();
