// A página em vários ecrãs: nada fora da vista e tudo ao alcance do dedo.
const { abrirLab } = require('./lib/navegador');
const ECRAS = { 'telemóvel pequeno': [320, 568], telemóvel: [360, 740], 'telemóvel grande': [412, 915], 'telemóvel deitado': [740, 360], 'telemóvel grande deitado': [915, 412],
  'teclado aberto': [360, 400], tablet: [820, 1180], 'tablet deitado': [1180, 820], portátil: [1280, 720], Desktop: [1440, 900] };

// Corre na página: o que está visível tem de caber no ecrã, sem texto cortado nem sobreposições
function examinar(toque) {
  const W = innerWidth, H = innerHeight, mal = [];
  if (document.documentElement.scrollWidth > W) mal.push('a página desliza para o lado');
  const visiveis = s => [...document.querySelectorAll(s)].filter(e => e.offsetParent && e.getClientRects().length);
  for (const e of visiveis('button, .mode-tab, .viz-tab, .log-tab, #chat-input, #psi-canvas, .legend-item, #status-text')) {
    const r = e.getBoundingClientRect(), nome = e.id || e.textContent.trim().slice(0, 20);
    if (r.left < -1 || r.right > W + 1 || r.top < -1 || r.bottom > H + 1) mal.push(`${nome} fora do ecrã`);
    if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth) mal.push(`${nome} cortado`);
    if (toque && e.matches('button, .mode-tab, .viz-tab, .log-tab') && r.height < 36) mal.push(`${nome} com ${Math.round(r.height)} px de altura`);
    const noCentro = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (noCentro && !e.contains(noCentro) && !noCentro.contains(e)) mal.push(`${nome} tapado`);
  }
  const c = visiveis('#psi-canvas')[0]?.getBoundingClientRect();
  if (c && (Math.abs(c.width - c.height) > 2 || c.width < 140)) mal.push(`mapa com ${Math.round(c.width)}×${Math.round(c.height)}`);
  const m = visiveis('#chat-messages')[0];
  if (m && m.clientHeight < 90) mal.push(`conversa com ${m.clientHeight} px`);
  return mal;
}

async function verificarEcras() {
  const lab = await abrirLab(), p = lab.pagina, falhas = []; p.setDefaultTimeout(3000);
  try {
    for (const f of ['O pinguim é uma ave.', 'A ave tem asas.', 'O pinguim tem asas?']) { await p.fill('#chat-input', f); await p.press('#chat-input', 'Enter'); await p.waitForTimeout(250); }
    for (const [nome, [width, height]] of Object.entries(ECRAS)) {
      await p.setViewportSize({ width, height }); await p.waitForTimeout(80);
      const nav = await p.isVisible('#nav-seccoes'), seccoes = nav ? ['Conversa', 'Mapa', 'Registos'] : [null];
      if (!nav && (width <= 900 || height <= 480) && nome !== 'teclado aberto') falhas.push(`${nome}: sem barra de secções`);
      for (const s of seccoes) {
        if (s) await p.click(`#nav-seccoes button:has-text("${s}")`);
        for (const v of await p.isVisible('.viz-tab') ? [0, 1, 2] : [0]) {
          if (await p.isVisible('.viz-tab')) await p.locator('.viz-tab').nth(v).click();
          (await p.evaluate(examinar, width <= 900 || height <= 480)).forEach(x => falhas.push(`${nome}, ${s || 'tudo'}: ${x}`));
        }
      }
      if (await p.isVisible('.viz-tab')) await p.locator('.viz-tab').nth(0).click();
      if (nav) await p.click('#nav-seccoes button:has-text("Conversa")');
      const visivel = await p.evaluate(() => { const c = document.getElementById('chat-messages').getBoundingClientRect(), u = document.querySelector('.msg:last-of-type').getBoundingClientRect(); return u.bottom <= c.bottom + 1; });
      if (!visivel) falhas.push(`${nome}: a última mensagem não está à vista`);
    }
    return [falhas.length === 0, falhas.length ? falhas.join('; ') : `${Object.keys(ECRAS).length} ecrãs, de 320 a 1440 px`];
  } finally { await lab.fechar(); }
}
module.exports = { verificarEcras };
if (require.main === module) verificarEcras().then(([ok, d]) => { console.log(ok ? 'PASSA' : 'FALHA', d.replaceAll('; ', '\n  ')); process.exitCode = ok ? 0 : 1; });
