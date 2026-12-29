// Medidas de desempenho no computador onde corre. Informativas: não bloqueiam o pull request.
const fs = require('fs'), path = require('path');
const { criarAgente } = require('./lib/adaptador'), { RAIZ } = require('./lib/navegador');
const mediana = v => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const p95 = v => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * .95))];

// Memória ocupada pelo Worker, lida pelo protocolo de depuração do Chromium
async function memoriaWorker(pagina) {
  const s = await pagina.context().newCDPSession(pagina);
  const alvo = new Promise(ok => s.once('Target.attachedToTarget', ok));
  await s.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: false });
  const { sessionId } = await alvo;
  const resposta = new Promise(ok => s.on('Target.receivedMessageFromTarget', e => ok(JSON.parse(e.message))));
  await s.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id: 1, method: 'Runtime.getHeapUsage' }) });
  const m = await resposta; await s.detach();
  return m.result ? +(m.result.usedSize / 1048576).toFixed(1) : null;
}

async function medirDesempenho() {
  const a = await criarAgente(), r = {};
  try {
    r.arranqueVazioMs = a.lab.msArranque;
    r.scriptsKB = Math.round(fs.readdirSync(RAIZ).filter(f => f.endsWith('.js')).reduce((s, f) => s + fs.statSync(path.join(RAIZ, f)).size, 0) / 1024);
    const medir = async () => {
      const t = await a.lab.noWorker(async () => {
        const v = []; for (let i = 0; i < 15; i++) { const t0 = performance.now(); await self.onmessage({ data: { command: 'chat', payload: 'O fogo produz calor?' } }); v.push(performance.now() - t0); }
        return v; });
      return { medianaMs: +mediana(t).toFixed(1), p95Ms: +p95(t).toFixed(1) };
    };
    r.respostaVazio = await medir();
    r.escrita500FactosMs = await a.lab.noWorker(async () => {
      const t0 = performance.now();
      for (let i = 0; i < 500; i++) PropositionStore.teachStructured({ subject: 'suj' + i * 7919, relation: 'CAUSES', object: 'obj' + i * 104729 });
      for (;;) { if (await DB.propositions.count() >= PropositionStore.size) break; await new Promise(k => setTimeout(k, 10)); }
      return Math.round(performance.now() - t0);
    });
    r.resposta500Factos = await medir();
    r.inferencia500FactosMs = await a.lab.noWorker(() => { const t0 = performance.now(); PropositionStore.runInference(); return +(performance.now() - t0).toFixed(1); });
    r.memoriaWorkerMB = await memoriaWorker(a.lab.pagina);
    await a.reabrir(); r.arranque500FactosMs = a.lab.msArranque;
// Nós criados à mão: createNode funde os parecidos a partir de 100, logo o uso normal chega aqui muito devagar
    r.nosNoTeste = await a.lab.noWorker(() => {
      for (let i = 0; i < 2000; i++) {
        const psi = { r: .5, theta: (i * 137) % 360, z: (i % 30) / 10, morphClass: 'SUBSTANTIVO' }, id = 'n' + i;
        brain.nodes.set(id, { id, type: 'emergent', signature: { lexical: 'termo' + i, psi }, weight: .5, activation: 0, lastFired: Date.now(), fireCount: 1, x: 0, y: 0 });
        globalKDTree._points.push({ cart: [0, 0, 0], psi, nodeId: id, form: 'termo' + i });
      }
      return brain.nodes.size;
    });
    r.resposta2000Nos = await medir();
    return r;
  } finally { await a.fechar(); }
}
module.exports = { medirDesempenho };
