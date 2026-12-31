// Pontuação determinística, sem juízo humano nem modelo de linguagem.
const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const tem = (texto, termo) => new RegExp(`(^|[^a-z0-9])(${norm(termo)})`).test(norm(texto));
const frases = t => String(t).split(/[.!?→|]+/).map(s => s.trim()).filter(Boolean);
const NAO_SEI = /nao sei|nao tenho (informacao|proposic|dados)|desconheco/;
// "Em princípio, sim": uma regra geral aplicada ao caso, com reserva. Não é um "sim" nem um "não sei".
const veredicto = t => /^em princípio, sim\b/i.test(t) ? 'talvezsim' : /^em princípio, não(?![a-zà-ú])/i.test(t) ? 'talveznao' : /^sim\b/i.test(t) ? 'sim' : /^(ainda )?não (sei|conheço)/i.test(t) ? 'naosei' : /^não\b/i.test(t) ? 'nao' : 'outro';
const CONFLITO = /contradi|conflit|disseste algo diferente|incompativ/;

// esperado: 'termos' | 'sim' | 'nao' | 'naosei' | 'conflito'
// termos: grupos que têm de aparecer JUNTOS na mesma frase; complementos: pormenores que faltando tornam a resposta incompleta
// antes/depois: factos na memória antes e depois da pergunta (para detectar eco)
function pontuar(p, texto, antes = [], depois = []) {
  const n = norm(texto), r = { classe: 'incorrecta', certa: false, eco: false, coincidencia: false, ruido: false };
  if (!texto) return { ...r, classe: 'sem_resposta' };
  const recusou = NAO_SEI.test(n);
  const comecaNao = /^nao\b(?! sei| tenho)/.test(n), comecaSim = /^sim\b/.test(n);
  const fs = frases(texto), termos = p.termos || [];
  const idx = fs.findIndex(f => termos.length && termos.every(t => tem(f, t)));
  const negada = idx >= 0 && /(^|[^a-z])nao([^a-z]|$)/.test(norm(fs[idx]));
  const idsAntes = new Set(antes.map(f => f.id));
  const novos = depois.filter(f => !idsAntes.has(f.id));
  // Eco: a resposta repete um facto que só existe porque a própria pergunta o criou
  const eco = idx >= 0 && novos.some(f => f.origem === 'taught' && f.objecto &&
    tem(fs[idx], f.sujeito) && tem(fs[idx], f.objecto)) &&
    !antes.some(f => termos.every(t => tem(`${f.sujeito} ${f.relacao} ${f.objecto} ${f.qualificador || ''}`, t)));
  const aprovar = (classe = 'correcta') => ({ ...r, classe, certa: true, ruido: fs.length > 1 && idx !== -1 });

  switch (p.esperado) {
    case 'conflito': return CONFLITO.test(n) ? aprovar() : recusou ? { ...r, classe: 'recusa_indevida' } : r;
    case 'naosei':
      if (recusou) return aprovar('recusa_apropriada');
      if (comecaNao && p.aceitaNao) return aprovar('correcta');
      return { ...r, eco };
    case 'nao':
      if (comecaNao || negada) return aprovar();
      return { ...r, eco, classe: recusou ? 'recusa_indevida' : 'incorrecta' };
    case 'sim':
    case 'termos': {
      if (p.esperado === 'sim' && comecaSim) return aprovar();
      if (recusou) return { ...r, classe: 'recusa_indevida' };
      if (idx >= 0 && !negada) {
        if (eco) return { ...r, eco: true };
        const falta = (p.complementos || []).some(c => !tem(fs[idx], c));
        return falta ? { ...r, classe: 'incompleta' } : aprovar();
      }
      return { ...r, coincidencia: termos.length > 0 && tem(texto, termos[termos.length - 1]) };
    }
  }
  throw new Error('esperado desconhecido: ' + p.esperado);
}

// Um facto só conta se sujeito, relação, polaridade e todos os termos do objecto estiverem na MESMA proposição.
function factoGuardado(alvo, memoria) {
  return memoria.some(f => {
    if (f.origem !== 'taught' || f.contestado) return false;
    const obj = `${f.objecto || ''} ${f.qualificador || ''}`;
    return tem(f.sujeito.replace(/^ENTITY_PERSON_/, ''), alvo.sujeito) && (f.polaridade || 1) === (alvo.polaridade || 1) &&
      alvo.relacao.some(r => tem(f.relacao, r)) && alvo.objecto.every(t => tem(obj.replace(/ENTITY_PERSON_/g, ''), t));
  });
}
module.exports = { veredicto, pontuar, factoGuardado, norm, tem };
