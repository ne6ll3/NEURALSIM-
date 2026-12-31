// ============================================================================
// AIO-PATCH — ESTRUTURA DA FRASE
// Prepara a frase antes de o intérprete a ler: dá a mesma forma a maneiras diferentes de dizer
// o mesmo, e diz o que falta quando uma frase não tem verbo. Não conhece a memória.
//
//   Estrutura.canonico(texto)   → o mesmo sentido, numa forma que o intérprete lê
//   Estrutura.esclarecer(texto) → a pergunta a fazer a quem escreveu, ou null
//   Estrutura.hora(texto)       → { em } | { de, ate } | null, em horas (18.5 = 18h30)
//
// Princípio: se a frase puder querer dizer duas coisas, pergunta-se. Não se escolhe por ela.
// ============================================================================
const Estrutura = (() => {
  const finitos = w => Lexico.verbo(String(w).toLowerCase()).filter(v => v.pessoa !== '' && v.tempo !== 'n');
  const lemaDe = w => Lexico.verbo(String(w).toLowerCase()).find(v => v.tempo === 'n')?.lema;
  const limpo = x => String(x).trim().replace(/[\s.!?]+$/, '');
  const maiuscula = x => x.charAt(0).toUpperCase() + x.slice(1), minuscula = x => x.charAt(0).toLowerCase() + x.slice(1);
  const FEMININOS = /^(noite|tarde|manhã|madrugada|aurora|hora)$/, PERIODO = '(noite|dia|tarde|manhã|madrugada)';
  const artigo = n => FEMININOS.test(n) ? 'a' : 'o';

  // ── Horas ─────────────────────────────────────────────────────────────────
  const n = '(\\d+(?:\\.\\d+)?)', H = `${n}(?: horas?)?(?: e (\\d+)(?: minutos)?)?(?: (?:da|de) (manhã|tarde|noite|madrugada))?`;
  function numeros(texto) {
    return Numeros.canonico(String(texto).toLowerCase().replace(/(\d+)(?:h|:)(\d\d)(?!\d)/g, (_, h, m) => `${h} horas e ${+m}`).replace(/(\d+) ?h(?![\p{L}])/gu, '$1 horas')
      .replace(/(ao|o) meio[- ]dia/g, 'as 12 horas').replace(/(à|a) meia[- ]noite/g, 'as 0 horas')).replace(/ ([.,;])/g, '$1');
  }
  const valor = (h, min, parte) => { let v = +h + (min ? +min / 60 : 0); if (/tarde|noite/.test(parte || '') && v < 12) v += 12; return v <= 24 ? v % 24 : null; };
  const escrever = v => { const h = Math.floor(v), m = Math.round((v - h) * 60); return `${h}${m ? `h${String(m).padStart(2, '0')}` : ''}`; };
  const dizerHora = v => `${v === 1 ? 'à' : 'às'} ${escrever(v)}${Number.isInteger(v) ? (v === 1 ? ' hora' : ' horas') : ''}`;
  // Só conta como hora o que vem depois de "às", "das ... às", "até às", "quando são": "dura três horas" é uma duração
  function hora(texto) {
    const t = numeros(texto); let m;
    if ((m = t.match(new RegExp(`(?:^| )(?:d[ae]s?|entre as|desde as) ${H} (?:às|as|à|a|até|e|até às|até as) (?:as )?${H}(?= |,|$)`)))) {
      const de = valor(m[1], m[2], m[3] || m[6]), ate = valor(m[4], m[5], m[6]);
      return de === null || ate === null || !/hora|d[ae]s |entre as/.test(m[0]) ? null : { de, ate };
    }
    if ((m = t.match(new RegExp(`(?:^| )(?:às|as|à|pelas|durante as|(?:quando )?(?:são|chegam|forem|batem)(?: as)?) ${H}(?= |,|$)`)))) { const em = valor(m[1], m[2], m[3]); return em === null ? null : { em }; }
    return null;
  }

  // ── Uma só forma ──────────────────────────────────────────────────────────
  function canonico(entrada) {
    let t = String(entrada).replace(/(^|\s)([oa]s?) \2 (?=\S)/gi, '$1$2 ');   // "a a lua"
    // "gira entorno da Terra", "envolta da", "ao volta do": a expressão é "em torno de" e "à volta de"
    t = t.replace(/(?<!(?:^|\s)(?:o|no|do|ao|um|seu|este|esse)\s)\bentorno (?=d[eoa]s?\s)/gi, 'em torno ').replace(/(?<=\s)(?:envolt[oa]|ao volta) (?=d[eoa]s?\s)/gi, 'à volta ')
      .replace(/(?<=\s)envolt[oa] a(o|os) (?=\S)/gi, 'à volta d$1 ')
      .replace(/(?<=\s)em (?:torno|redor) (?=d[eoa]s?\s)/gi, 'à volta ');      // o mesmo sentido guarda-se de uma só forma
    // "conduz está energia": depois de um verbo e antes de um nome, é "esta"
    t = t.replace(/(\S+) está (\S+)/g, (x, v, w) => finitos(v).length && !Lexico.analisar(v)?.nome && Lexico.analisar(w.toLowerCase().replace(/[.,?!]$/, ''))?.nome && !finitos(w).length ? `${v} esta ${w}` : x);
    // "Antes de sair, o João come": a ordem é a mesma de "o João come antes de sair"
    t = t.replace(/^(antes|depois) de (\S+)( [^,]+)?, ([^,]+?)([.!?]*)$/i, (x, a, inf, r = '', o, fim) => lemaDe(inf) ? `${maiuscula(o)} ${a.toLowerCase()} de ${inf}${r}${fim}` : x);
    // "Primeiro o Rui acorda, depois come": o Rui acorda antes de comer
    t = t.replace(/^primeiro,? ([^,]+?) ([^\s,]+),? (?:e )?depois,? (\S+?)([.!?]*)$/i, (x, quem, v, w, fim) => { const l = finitos(w)[0]?.lema; return Interprete.eNome(quem) && finitos(v).length && l ? `${maiuscula(quem)} ${v} antes de ${l}${fim}` : x; });
    // "três caixas com doze garrafas cada": é o mesmo que "de doze garrafas"
    if (/ cada(?: uma?)?[\s.!?]*$/i.test(t) && /\d \S+ (com|de) \d+ \S+ cada/.test(Numeros.canonico(t))) t = t.replace(/ com (?!.* com )/i, ' de ').replace(/ cada(?: uma?)?(?=[\s.!?]*$)/i, '');
    // "O João trabalha quando?"
    if (/\?/.test(t)) return t.replace(/^(?!quando|a que)(.+?) (?:quando|a que horas)\s*\?/i, (_, r) => `Quando ${minuscula(r)}?`);
    // "Das 18 às 0 horas é (de) noite": diz quando é que a noite dura
    const u = numeros(limpo(t)).replace(/, /g, ' '), I = `(?:das|de|entre as|desde as) ${H}(?: horas)? (?:às|as|à|até|até às|até as|e) (?:as )?${H}`;
    const m = u.match(new RegExp(`^${I} (?:já )?(?:é|são) (?:sempre )?(?:de |o período d[ao] )?${PERIODO}$`)) || u.match(new RegExp(`^(?:é (?:de )?)${PERIODO} ${I}$`));
    if (m) {
      const h = hora(u), nome = m.slice(1).find(x => new RegExp(`^${PERIODO}$`).test(x || '') && u.replace(new RegExp(H, 'g'), '').includes(x)) || m.at(-1);
      if (h && h.de !== undefined) return `${maiuscula(artigo(nome))} ${nome} dura d${h.de === 1 ? 'a' : 'as'} ${escrever(h.de)} ${dizerHora(h.ate)}.`;
    }
    const p = u.match(new RegExp(`^(?:às|as) ${H} (?:já )?é (?:de )?${PERIODO}$`)) || u.match(new RegExp(`^é (?:de )?${PERIODO} (?:às|as) ${H}$`));
    if (p) { const h = hora(u), nome = u.match(new RegExp(`é (?:de )?${PERIODO}`))[1]; if (h?.em !== undefined) return `${maiuscula(artigo(nome))} ${nome} inclui as ${escrever(h.em)} horas.`; }
    // "Às dezoito horas, a noite começa": a hora passa para o fim
    const c = limpo(t).match(/^((?:às|as|à|ao|pelas) [^,]+), (.+)$/i);
    if (c && hora(c[1])?.em !== undefined && !/ (quando|se|porque) /.test(c[2])) return `${maiuscula(c[2])} ${minuscula(c[1])}.`;
    return t;
  }

  // ── O que falta ───────────────────────────────────────────────────────────
  const semVerbo = ws => !ws.some((w, i) => finitos(w).some(() => !(Lexico.analisar(w.toLowerCase())?.nome || Lexico.analisar(w.toLowerCase())?.adjectivo) || /^(é|são|está|tem)$/i.test(w)));
  function ambigua(entrada) {
    const t = limpo(entrada); if (/\?/.test(entrada)) return null;
    const u = numeros(t), d = u.match(new RegExp(`^(?:durante|nas?|as) (?:as )?${H} (?:é|são) (?:o |um )?(?:período |início )?(?:d[ao] |de )?${PERIODO}$`));
    if (d) { const h = valor(d[1], d[2], d[3]), nome = d.at(-1), a = maiuscula(artigo(nome)); return `Não percebi o que acontece ${dizerHora(h)}. Querias dizer "${a} ${nome} começa ${dizerHora(h)}" ou "${maiuscula(dizerHora(h))} é ${nome}"? Escreve a que queres guardar`; }
    return null;
  }
  function esclarecer(entrada) {
    const t = limpo(entrada), ws = t.split(/\s+/); if (ws.length < 2 || /\?/.test(entrada) || ambigua(entrada)) return null;
    // "Das 18 às 00 horas": só o intervalo, sem dizer o que se passa nele
    const h = /^(?:das?|de|desde as|entre as) \S+(?: horas)? (?:às|as|à|até|e)(?: às| as)? \S+(?: horas)?$/i.test(numeros(t)) && hora(t);
    if (h && h.de !== undefined) return `Percebi o intervalo de tempo: d${h.de === 1 ? 'a' : 'as'} ${escrever(h.de)} ${dizerHora(h.ate)}. Mas falta dizer o que acontece nesse tempo. Escreve, por exemplo, "O João trabalha d${h.de === 1 ? 'a' : 'as'} ${escrever(h.de)} ${dizerHora(h.ate)}".`;
    if (!semVerbo(ws)) return null;
    const q = Numeros.composta(t);
    if (q) return `Percebi a quantidade: ${q.conta} = ${q.valor}${q.entidade ? ' ' + q.entidade : ' unidades'}. Mas falta o verbo: quem tem, ou o que se diz de "${minuscula(t)}"?`;
    // "A Terra dependente do Sol": o adjectivo está onde devia estar o verbo
    for (let i = 1; i < ws.length; i++) {
      const w = ws[i].toLowerCase(), a = Lexico.analisar(w); if (!a?.adjectivo || (a.nome && i < ws.length - 1) || !Interprete.eNome(ws.slice(0, i).join(' ')) || /^(o|a|os|as|um|uma)$/i.test(ws[i - 1])) continue;
      const s = ws.slice(0, i).join(' '), r = ws.slice(i + 1).join(' '), plural = /^(os|as) /i.test(s), raiz = w.match(/^(.+)(ante|ente|inte)s?$/), resto = r ? ' ' + r : '';
      const verbo = raiz && [raiz[2][0] === 'a' ? raiz[1] + 'ar' : raiz[1] + 'er', raiz[1] + 'ir'].find(x => lemaDe(x)), conj = verbo && Lexico.conjugar(verbo, 'p', plural ? '3p' : '3s');
      return `Falta o verbo. Querias dizer ${conj && r ? `"${s} ${conj}${resto}" ou ` : ''}"${s} ${plural ? 'são' : 'é'} ${ws[i]}${resto}"? Escreve a frase completa para eu a guardar.`;
    }
    return Interprete.eNome(ws.slice(0, 2).join(' ')) || Interprete.eNome(t) ? `Falta o verbo: não sei o que queres dizer de "${minuscula(t)}". Escreve a frase completa` + '.' : null;
  }
  return { canonico, ambigua, esclarecer, hora, numeros, escrever, dizerHora, artigo, PERIODO };
})();
