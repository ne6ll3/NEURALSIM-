// Único ponto da bateria que conhece os nomes internos do Lab.
// Se uma fase futura mudar a memória, muda-se este ficheiro e não os testes.
const { abrirLab } = require('./navegador');

async function criarAgente(opcoes) {
  const lab = await abrirLab(opcoes);
  const enviar = (texto, comando = 'chat') => lab.pagina.evaluate(([texto, comando]) => new Promise(ok => {
    const fim = r => { worker.removeEventListener('message', ouvir); clearTimeout(t); ok(r); };
    const ouvir = e => {
      if (e.data.type !== 'chatResponse' && e.data.type !== 'decision') return;
      const texto = e.data.response && e.data.response.text;
      setTimeout(() => fim({ texto: texto || '', frustracao: e.data.metacognition?.frustration ?? null }), 0);
    };
    const t = setTimeout(() => fim({ texto: '', expirou: true }), 6000);
    worker.addEventListener('message', ouvir);
    worker.postMessage({ command: comando, payload: texto });
  }), [texto, comando]);

  return {
    lab,
    perguntar: t => enviar(t, 'chat'),
    ensinar: (t, modo = 'chat') => enviar(t, modo),
    corrigir: (errado, certo) => enviar(`/incorrect:"${errado}" /correct:"${certo}"`),
    // Retrato da memória de factos
    factos: () => lab.noWorker(() => typeof PropositionStore === 'undefined' ? [] :
      PropositionStore.all(0).map(p => ({
        id: p.id, sujeito: p.subject, relacao: p.relation, objecto: p.object, polaridade: p.polarity,
        confianca: p.confidence, origem: p.source, estado: p.state, contestado: !!p.disputed || p.epistemic === 'pendente',
        situacao: p.epistemic, motivo: p.pendingReason || null, historico: (p.history || []).length,
        qualificador: p.qualifier || null, contexto: p.context || null, derivadoDe: p.derivedFrom || null,
      }))),
    ensinarEstruturado: f => lab.noWorker(f => PropositionStore.teachStructured(
      { subject: f[0], relation: f[1], object: f[2], polarity: f[3] ?? 1 }), f),
    inferir: () => lab.noWorker(() => { if (typeof PropositionStore !== 'undefined') PropositionStore.runInference(); }),
    reabrir: () => lab.reabrir(),
    fechar: () => lab.fechar(),
  };
}
module.exports = { criarAgente };
