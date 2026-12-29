// Arranca o Lab num Chromium real, sem alterar os ficheiros do Lab.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const RAIZ = path.resolve(__dirname, '..', '..', 'Lab');

// substituir: { 'ficheiro.js': 'conteúdo' } — usado só pela ablação e pelos testes de carga
async function abrirLab({ substituir = {} } = {}) {
  const servidor = http.createServer((req, res) => {
    const nome = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '');
    const ficheiro = path.join(RAIZ, nome);
    if (!ficheiro.startsWith(RAIZ + path.sep)) { res.writeHead(403); return res.end(); }
    const tipo = nome.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8';
    if (nome in substituir) { res.writeHead(200, { 'content-type': tipo }); return res.end(substituir[nome]); }
    fs.readFile(ficheiro, (erro, dados) => {
      if (erro) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': tipo }); res.end(dados);
    });
  });
  await new Promise(ok => servidor.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${servidor.address().port}/neuralsim-lab.html`;
  const navegador = await chromium.launch();
  const contexto = await navegador.newContext();
  await contexto.route(/googleapis|gstatic/, r => r.abort());

  let pagina, msArranque;
  async function abrir() {
    pagina = await contexto.newPage();
    const t0 = Date.now();
    await pagina.goto(url);
    await pagina.waitForFunction(() => typeof agentReady !== 'undefined' && agentReady, null, { timeout: 15000, polling: 20 });
    msArranque = Date.now() - t0;
  }
  await abrir();

  return {
    get msArranque() { return msArranque; },
    get pagina() { return pagina; },
    noWorker: (fn, arg) => pagina.workers().at(-1).evaluate(fn, arg),
    // Fecha a página e volta a abrir: a IndexedDB mantém-se, a memória do worker não.
    async reabrir() { await pagina.waitForTimeout(700); await pagina.close(); await abrir(); },
    // Fecha a página, põe estas tabelas na IndexedDB do Lab e volta a abrir
    async abrirComMemoria(tabelas) {
      await pagina.close();
      const p = await contexto.newPage();
      await p.route('**/vazia.html', r => r.fulfill({ contentType: 'text/html', body: '' }));
      await p.goto(url.replace('neuralsim-lab.html', 'vazia.html'));
      await p.evaluate(tabelas => new Promise((ok, ko) => {
        const r = indexedDB.open('AIO_Brain_v4');
        r.onsuccess = () => {
          const tx = r.result.transaction(Object.keys(tabelas), 'readwrite');
          for (const [t, linhas] of Object.entries(tabelas)) { tx.objectStore(t).clear(); linhas.forEach(l => tx.objectStore(t).put(l)); }
          tx.oncomplete = () => { r.result.close(); ok(); }; tx.onerror = () => ko(tx.error);
        };
      }), tabelas);
      await p.close(); await abrir();
    },
    async fechar() { await navegador.close(); await new Promise(ok => servidor.close(ok)); },
  };
}
module.exports = { abrirLab, RAIZ };
