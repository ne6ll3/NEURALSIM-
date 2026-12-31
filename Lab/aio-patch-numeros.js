// ============================================================================
// AIO-PATCH — NÚMEROS
// Reconhece números escritos por extenso ou com algarismos e dá-lhes um valor.
// Não sabe o que a pessoa quer (isso é do intérprete) nem conhece a memória.
// Pode ser usado sozinho por qualquer outra parte do Lab.
//
//   1. reconhecer(palavra)   → que peça numérica é esta palavra, ou null
//   2. analisar(palavras, i) → a estrutura numérica que começa em i: { fim, valor, tipo }
//   3. canonico(texto)       → o mesmo texto com os números normalizados
//   4. quantidade(texto)     → { valor, tipo, entidade }: a que se refere o número
//
// Princípio: a gramática conhece as peças (unidades, dezenas, centenas, escalas)
// e a forma como se juntam. Não há uma lista de números já prontos.
// ============================================================================
const Numeros = (() => {
  // ── 1. Reconhecimento ─────────────────────────────────────────────────────
  const PECAS = new Map();
  const por = (tipo, lista) => lista.split(' ').forEach(p => { const [w, v] = p.split(':'); w.split('/').forEach(x => PECAS.set(x, { tipo, valor: +v })); });
  por('unidade', 'zero:0 um/uma:1 dois/duas:2 três/tres:3 quatro:4 cinco:5 seis:6 sete:7 oito:8 nove:9');
  por('dezena1', 'dez:10 onze:11 doze:12 treze:13 catorze/quatorze:14 quinze:15 dezasseis/dezesseis:16 dezassete/dezessete:17 dezoito:18 dezanove/dezenove:19');
  por('dezena', 'vinte:20 trinta:30 quarenta:40 cinquenta/cinqüenta:50 sessenta:60 setenta:70 oitenta:80 noventa:90');
  por('centena', 'cem/cento:100 duzentos/duzentas:200 trezentos/trezentas:300 quatrocentos/quatrocentas:400 quinhentos/quinhentas:500 seiscentos/seiscentas:600 setecentos/setecentas:700 oitocentos/oitocentas:800 novecentos/novecentas:900');
  por('escala', 'mil:1000 milhão/milhões:1000000 bilião/biliões:1000000000000 bilhão/bilhões:1000000000');
  por('colectivo', 'dúzia/dúzias:12 dezena/dezenas:10 centena/centenas:100 milhar/milhares:1000');
  const PARTES = new Map(); 'terço:3 terços:3 quarto:4 quartos:4 quinto:5 quintos:5 sexto:6 sextos:6 sétimo:7 sétimos:7 oitavo:8 oitavos:8 nono:9 nonos:9 décimo:10 décimos:10 centésimo:100 centésimos:100 milésimo:1000 milésimos:1000'.split(' ').forEach(p => { const [w, v] = p.split(':'); PARTES.set(w, +v); });
  const ORDINAIS = new Map(); 'primeiro:1 segundo:2 terceiro:3 quarto:4 quinto:5 sexto:6 sétimo:7 oitavo:8 nono:9 décimo:10 vigésimo:20 trigésimo:30 quadragésimo:40 quinquagésimo:50 centésimo:100'.split(' ').forEach(p => { const [w, v] = p.split(':'); ORDINAIS.set(w, +v); ORDINAIS.set(w.replace(/o$/, 'a'), +v); });

  // "25.000" e "1.250.000" têm milhares; "3,5" e "2.75" têm casas decimais
  function algarismos(w) {
    const m = String(w).match(/^(\d+(?:[.,]\d+)*)(%|º|ª)?$/); if (!m) return null;
    let x = m[1];
    x = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(x) ? x.replace(/\./g, '').replace(',', '.') : x.replace(',', '.');
    const valor = +x; if (Number.isNaN(valor)) return null;
    return { valor, tipo: m[2] === '%' ? 'percentagem' : m[2] ? 'ordinal' : 'cardinal' };
  }
  function reconhecer(w) {
    w = String(w || '').toLowerCase();
    const a = algarismos(w); if (a) return { valor: a.valor, tipo: 'algarismos', forma: a.tipo };
    const p = PECAS.get(w);
    if (p) return p;
    return ORDINAIS.has(w) ? { tipo: 'ordinal', valor: ORDINAIS.get(w) } : null;
  }

  // ── 2. Estrutura ──────────────────────────────────────────────────────────
  const GRUPO = { centena: 3, dezena: 2, dezena1: 1, unidade: 1 };
  // Um número até 999: centena, dezena e unidade, por esta ordem, ligadas por "e"
  function grupo(ws, i) {
    let total = 0, nivel = 4, fim = i, k = i;
    for (;;) {
      const p = reconhecer(ws[k]);
      if (!p || !GRUPO[p.tipo]) break;
      const n = GRUPO[p.tipo];
      if (n >= nivel || (p.tipo === 'dezena1' && nivel <= 2) || (p.valor === 0 && fim > i)) break;
      total += p.valor; nivel = n; fim = k + 1;
      if (ws[k] === 'cem' || n === 1 || ws[fim] !== 'e') break;
      k = fim + 1;
    }
    return fim > i ? { valor: total, fim } : null;
  }

  // "vinte e cinco mil", "mil duzentos e trinta", "três milhões e meio"
  function cardinal(ws, i) {
    let total = 0, fim = i, k = i, ultima = Infinity;
    for (;;) {
      const a = reconhecer(ws[k]);
      let g = a?.tipo === 'algarismos' && a.forma === 'cardinal' && k === i ? { valor: a.valor, fim: k + 1 } : grupo(ws, k);
      const e = reconhecer(ws[g ? g.fim : k]);
      if (e?.tipo === 'escala' && e.valor < ultima && (g || e.valor === 1000)) {
        total += (g ? g.valor : 1) * e.valor; ultima = e.valor; fim = (g ? g.fim : k) + 1;
        if (e.valor > 1000 && ws[fim] === 'e' && ws[fim + 1] === 'meio') { total += e.valor / 2; fim += 2; }
      } else if (g && (fim === i || g.valor < ultima)) { total += g.valor; fim = g.fim; break; } else break;
      k = ws[fim] === 'e' ? fim + 1 : fim;
      if (!reconhecer(ws[k])) break;
    }
    return fim > i ? { valor: total, fim } : null;
  }

  // Devolve { fim, valor, tipo } ou null. "um" e "uma" sozinhos são artigos, e não números.
  function analisar(ws, i = 0) {
    const w = ws[i], sinal = w === 'menos' && ws[i + 1] !== undefined;
    if (w === 'meia' && PECAS.get(ws[i + 1])?.tipo === 'colectivo') return { valor: PECAS.get(ws[i + 1]).valor / 2, tipo: 'cardinal', fim: i + 2, de: true };
    const a = algarismos(w); if (a && a.tipo !== 'cardinal') return { ...a, fim: i + 1 };
    if (sinal) { const n = analisar(ws, i + 1); return n && n.tipo === 'cardinal' && !/^uma?$/.test(ws[i + 1]) ? { ...n, valor: -n.valor } : null; }
    const c = cardinal(ws, i);
    if (c) {
      const col = PECAS.get(ws[c.fim]);
      if (col?.tipo === 'colectivo') return { valor: c.valor * col.valor, tipo: 'cardinal', fim: c.fim + 1, de: true };
      if (PARTES.has(ws[c.fim]) && ws[c.fim + 1] !== undefined ? ws[c.fim + 1] === 'de' : PARTES.has(ws[c.fim])) return { valor: c.valor / PARTES.get(ws[c.fim]), tipo: 'fraccao', fim: c.fim + 1, de: true };
      if (ws[c.fim] === 'por' && ws[c.fim + 1] === 'cento') return { valor: c.valor, tipo: 'percentagem', fim: c.fim + 2 };
      if (/^(vírgula|ponto)$/.test(ws[c.fim])) { const d = cardinal(ws, c.fim + 1); if (d) return { valor: +`${c.valor}.${d.valor}`, tipo: 'cardinal', fim: d.fim }; }
      if (ws[c.fim] === 'e' && /^mei[oa]$/.test(ws[c.fim + 1]) && c.valor < 1000) return { valor: c.valor + 0.5, tipo: 'cardinal', fim: c.fim + 2 };
      if (c.fim === i + 1 && /^uma?$/.test(w)) return null;
      return { valor: c.valor, tipo: 'cardinal', fim: c.fim, de: c.valor >= 1e6 && ws.slice(i, c.fim).some(x => PECAS.get(x)?.valor >= 1e6) };
    }
    if (ORDINAIS.has(w)) { let v = ORDINAIS.get(w), f = i + 1; while (ORDINAIS.has(ws[f]) && ORDINAIS.get(ws[f]) < 10 && v % 10 === 0) v += ORDINAIS.get(ws[f++]); return { valor: v, tipo: 'ordinal', fim: f }; }
    return null;
  }

  // ── 3. Valor canónico ─────────────────────────────────────────────────────
  const SUFIXO = { cardinal: '', ordinal: 'º', percentagem: '%', fraccao: '' };
  const escrever = n => String(+n.valor.toFixed(6)) + SUFIXO[n.tipo];
  const separar = t => String(t || '').toLowerCase().match(/-?\d+(?:[.,]\d+)*(?:%|º|ª)?|[\p{L}\d]+(?:[-'’][\p{L}\d]+)*|[^\s\p{L}\d]/gu) || [];
  // "uma dúzia de ovos" → "12 ovos"; "dois quilos e meio" → "2.5 quilos"
  // Um ordinal sozinho fica como está: "quarto" e "segundo" também são nomes.
  function canonico(texto) {
    const ws = separar(texto), v = [];
    for (let i = 0; i < ws.length;) {
      const n = /^-\d/.test(ws[i]) ? { ...algarismos(ws[i].slice(1)), fim: i + 1, negativo: true } : analisar(ws, i);
      if (!n || n.valor === undefined || (n.tipo === 'ordinal' && n.fim === i + 1)) { v.push(ws[i++]); continue; }
      if (n.negativo) n.valor = -n.valor;
      let j = n.fim; if (n.de && n.tipo !== 'fraccao' && ws[j] === 'de') j++;
      if (n.tipo === 'cardinal' && ws[j] && ws[j + 1] === 'e' && /^mei[oa]$/.test(ws[j + 2])) { v.push(escrever({ ...n, valor: n.valor + 0.5 }), ws[j]); i = j + 3; continue; }
      if (/^[º°]c$/.test(ws[j] || '')) ws[j] = 'graus';
      v.push(escrever(n)); i = j;
    }
    return v.join(' ');
  }

  // ── 4. A que se refere ────────────────────────────────────────────────────
  // "vinte e cinco mil kwanzas" → { valor: 25000, tipo: 'cardinal', entidade: 'kwanzas' }
  function quantidade(texto) {
    const c = canonico(texto).replace(/^(?:cerca de|quase|a|em) /, ''), m = c.match(/^(uma?|-?\d+(?:\.\d+)?)(%|º)?(?: (?:de )?(.+))?$/);
    if (!m || (m[3] && m[3].split(' ').some(x => x === 'e' || reconhecer(x)))) return null;   // são duas coisas
    return { valor: /^um/.test(m[1]) ? 1 : +m[1], tipo: m[2] === '%' ? 'percentagem' : m[2] ? 'ordinal' : 'cardinal', entidade: m[3] || null };
  }

  // "duas caixas de seis ovos" → 2 × 6 = 12 ovos. Com "com" só se for dito "cada": sem isso pode ser o total. Idades e temperaturas não se multiplicam.
  function composta(texto) {
    const t = canonico(texto), cada = / cada(?: uma?)?$/.test(t), m = t.replace(/ cada(?: uma?)?$/, '').match(/^(uma?|\d+(?:\.\d+)?) ([\p{L}-]+) (de|com) (\d+(?:\.\d+)?)(?: ([\p{L}-]+))?$/u);
    if (!m || (m[3] === 'com' && !cada) || /^(anos?|graus?|idade)$/.test(m[5] || '') || reconhecer(m[2]) || reconhecer(m[5])) return null;
    const a = /^um/.test(m[1]) ? 1 : +m[1], b = +m[4];
    return { valor: +(a * b).toFixed(6), entidade: m[5] || null, vezes: a, cada: b, recipiente: m[2], conta: `${a} × ${b}` };
  }

  // ── 5. Intervalos ─────────────────────────────────────────────────────────
  // "abaixo de zero graus" → { max: 0, incMax: false }; "0 ºC ou menos" → { max: 0, incMax: true };
  // "entre 5 e 10 graus" → os dois; "a zero graus" → { ponto: true }; "temperatura negativa" → abaixo de 0
  const N = '(-?\\d+(?:\\.\\d+)?)', cria = (min, incMin, max, incMax, unidade, extra) => ({ min, incMin, max, incMax, unidade: unidade || null, ...extra });
  function intervalo(texto) {
    const t = canonico(texto).replace(/(\d) ?[º°] ?c?(?= |$)/g, '$1 graus').replace(/\bgraus? (?:celsius|centígrados?)/g, 'graus').replace(/\bgrau\b/g, 'graus');
    const U = '(?: (graus|[\\p{L}]+))?', re = x => t.match(new RegExp(x, 'u'));
    let m;
    if ((m = re(`entre (?:os )?${N}${U} e (?:os )?${N}${U}`)) || (m = re(`de ${N}${U} (?:a|até) ${N}${U}`))) return cria(Math.min(+m[1], +m[3]), true, Math.max(+m[1], +m[3]), true, m[4] || m[2]);
    if ((m = re(`(?:igual ou (?:inferior|menor)|(?:inferior|menor) ou igual|no máximo|até) (?:do que |que |a |de |aos |os )*${N}${U}`)) || (m = re(`${N}${U} ou (?:menos|abaixo|inferior)`))) return cria(-Infinity, false, +m[1], true, m[2]);
    if ((m = re(`(?:igual ou (?:superior|maior)|(?:superior|maior) ou igual|pelo menos|a partir) (?:do que |que |a |de |dos |os )*${N}${U}`)) || (m = re(`${N}${U} ou (?:mais|acima|superior)`))) return cria(+m[1], true, Infinity, false, m[2]);
    if ((m = re(`(?:abaixo|inferior|inferiores|menor|menores|menos) (?:do que |que |a |de |dos )*${N}${U}`))) return cria(-Infinity, false, +m[1], false, m[2]);
    if ((m = re(`(?:acima|superior|superiores|maior|maiores|mais) (?:do que |que |a |de |dos )*${N}${U}`))) return cria(+m[1], false, Infinity, false, m[2]);
    if ((m = re(`(?:^| )${N}${U}`))) return cria(+m[1], true, +m[1], true, m[2], { ponto: true });
    if (/temperaturas? (?:\S+ )?negativas?/.test(t)) return cria(-Infinity, false, 0, false, 'graus', { sinal: true });
    if (/temperaturas? (?:\S+ )?positivas?/.test(t)) return cria(0, false, Infinity, false, 'graus', { sinal: true });
    return null;
  }
  // a está todo dentro de b?  não têm nada em comum?
  const dentro = (a, b) => (a.min > b.min || (a.min === b.min && (b.incMin || !a.incMin))) && (a.max < b.max || (a.max === b.max && (b.incMax || !a.incMax)));
  const separados = (a, b) => a.max < b.min || b.max < a.min || (a.max === b.min && !(a.incMax && b.incMin)) || (b.max === a.min && !(b.incMax && a.incMin));

  return { reconhecer, analisar, canonico, quantidade, composta, intervalo, dentro, separados };
})();
