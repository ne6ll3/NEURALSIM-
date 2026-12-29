// ============================================================================
// AIO-PATCH — CÓPIAS DE SEGURANÇA DA MEMÓRIA
// Tem de ser o último a carregar: é o primeiro a receber 'init' e guarda uma
// cópia antes de qualquer outro módulo mexer numa memória antiga.
//
// As cópias automáticas ficam noutra base de dados (NeuralSim_Lab_Copias), para
// não alterar o esquema de AIO_Brain_v4, que tem o mesmo nome no SemanticSoft.
// ============================================================================
const MemoryBackup = (() => {
  const TABELAS = ['nodes', 'synapses', 'episodes', 'patterns', 'metacognition', 'stats',
    'propositions', 'patternClusters', 'antipatternFailures', 'antipatternDampened'];
  const FORMATO = 'neuralsim-memoria-1';
  const RECENTES = 5; // além da primeira cópia de sempre, que nunca é retirada

  // FNV-1a: detecta um ficheiro truncado ou alterado; não é uma assinatura.
  // crypto.subtle não existe quando a página é servida por http na rede local.
  function resumo(tabelas) {
    let h = 0x811c9dc5;
    for (const c of JSON.stringify(TABELAS.map(t => tabelas[t]))) h = Math.imul(h ^ c.codePointAt(0), 0x01000193) >>> 0;
    return h.toString(16);
  }
  const contar = tabelas => TABELAS.reduce((n, t) => n + tabelas[t].length, 0);

  async function criar(motivo) {
    await Persistence.flush();
    await DB.open();
    const tabelas = {};
    // JSON à ida e à volta: a cópia guardada é exactamente a que se descarrega
    for (const t of TABELAS) tabelas[t] = JSON.parse(JSON.stringify(await DB[t].toArray()));
    return { formato: FORMATO, motivo, criadaEm: Date.now(), total: contar(tabelas), resumo: resumo(tabelas), tabelas };
  }

  function verificar(c) {
    if (c?.formato !== FORMATO || !TABELAS.every(t => Array.isArray(c.tabelas?.[t]))) return 'O ficheiro não é uma cópia do NeuralSim.';
    if (contar(c.tabelas) !== c.total || resumo(c.tabelas) !== c.resumo) return 'A cópia está incompleta ou foi alterada.';
    return null;
  }

  // ── Armazém das cópias automáticas ────────────────────────────────────────
  function armazem(modo, fn) {
    return new Promise((ok, ko) => {
      const r = indexedDB.open('NeuralSim_Lab_Copias', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('copias', { keyPath: 'criadaEm' });
      r.onerror = () => ko(r.error);
      r.onsuccess = () => {
        const db = r.result, tx = db.transaction('copias', modo), pedido = fn(tx.objectStore('copias'));
        tx.oncomplete = () => { db.close(); ok(pedido?.result); };
        tx.onerror = tx.onabort = () => { db.close(); ko(tx.error); };
      };
    });
  }
  const listar = () => armazem('readonly', s => s.getAll());

  // Guarda, volta a ler e confirma. Lança um erro se a cópia não ficou boa.
  async function guardar(motivo) {
    const copia = await criar(motivo);
    if (copia.total === 0) return null;
    await armazem('readwrite', s => s.put(copia));
    const lida = await armazem('readonly', s => s.get(copia.criadaEm));
    const erro = verificar(lida);
    if (erro) throw new Error(erro);
    const chaves = await armazem('readonly', s => s.getAllKeys());
    const aMais = chaves.slice(1, -RECENTES);
    if (aMais.length > 0) await armazem('readwrite', s => aMais.forEach(k => s.delete(k)));
    return copia;
  }

  // Tudo numa transacção: ou fica a cópia inteira, ou a memória não muda
  async function repor(copia) {
    const erro = verificar(copia);
    if (erro) return { ok: false, motivo: erro };
    AutonomousLoop.stop();
    try {
      await guardar('antes de repor outra cópia');
      await new Promise((ok, ko) => {
        const tx = DB._idb.transaction(TABELAS, 'readwrite');
        tx.oncomplete = ok;
        tx.onerror = tx.onabort = () => ko(tx.error || new Error('transacção cancelada'));
        try {
          for (const t of TABELAS) {
            const s = tx.objectStore(t);
            s.clear();
            copia.tabelas[t].forEach(o => s.put(o));
          }
        } catch (e) { tx.abort(); ko(e); }
      });
      return { ok: true, total: copia.total };
    } catch (e) {
      AutonomousLoop.start();
      return { ok: false, motivo: 'Falha ao gravar (' + e.message + ').' };
    }
  }

  return { criar, guardar, verificar, repor, listar };
})();

(function applyBackupPatch() {
  const _orig = self.onmessage;

  self.onmessage = async function(e) {
    const { command, payload } = e.data;

    if (command === 'init') {
      await DB.open();
      const antigas = (await DB.propositions.toArray()).some(p => p.epistemic === undefined);
      if (antigas) {
        try { await MemoryBackup.guardar('antes de verificar uma memória antiga'); }
        catch (err) {
          // Sem cópia não se mexe em nada: os outros módulos não chegam a arrancar
          self.postMessage({ type: '__worker_error__', message: 'Não consegui guardar uma cópia da memória, por isso não arranquei: ' + err.message });
          return;
        }
      }
      await _orig.call(this, e);
      if (antigas) {
        const r = PropositionStore.migrateLegacy(await DB.episodes.toArray());
        self.postMessage({ type: 'memoryMigrated', ...r });
      }
      return;
    }

    // /copias lista as cópias automáticas; /repor:2 volta a uma delas
    if ((command === 'chat' || command === 'perceive') && /^\/(copias|cópias|repor)/i.test(String(payload).trim())) {
      const copias = (await MemoryBackup.listar()).reverse();
      const n = String(payload).match(/repor\s*:\s*"?(\d+)/i);
      let text;
      if (n) {
        const r = copias[n[1] - 1] ? await MemoryBackup.repor(copias[n[1] - 1]) : { ok: false, motivo: 'Não existe a cópia ' + n[1] + '.' };
        self.postMessage({ type: 'memoryRestored', ...r });
        text = r.ok ? 'Cópia reposta.' : 'Nada mudou.';
      } else {
        text = copias.length === 0 ? 'Ainda não há cópias automáticas.' : copias.map((c, i) =>
          `${i + 1}: ${new Date(c.criadaEm).toLocaleString('pt')}, ${c.total} registos, ${c.motivo}`).join('; ') + '. Usa /repor:1 para voltar à mais recente.';
      }
      self.postMessage({ type: 'chatResponse', cycle: brain.cycle, input: payload,
        response: { text, intent: 'command', regime: 'STABLE', resonance: 100, isCommand: true },
        decision: { action: 'command', confidence: 1 }, metacognition: serializeMeta(), stats: brain.getStats() });
      return;
    }

    if (command === 'backupMemory') {
      self.postMessage({ type: 'memoryBackup', copia: await MemoryBackup.criar('pedida pelo utilizador') });
      return;
    }
    if (command === 'restoreMemory') {
      self.postMessage({ type: 'memoryRestored', ...(await MemoryBackup.repor(payload)) });
      return;
    }
    if (command === 'reset') {
      try { await MemoryBackup.guardar('antes do reset'); }
      catch (err) { self.postMessage({ type: '__worker_error__', message: 'Reset cancelado: não consegui guardar uma cópia. ' + err.message }); return; }
    }
    return _orig.call(this, e);
  };
})();
