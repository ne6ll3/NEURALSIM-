// Actualiza a versão pedida pela página, calculada a partir do conteúdo de Lab/.
// node versao.js            escreve;  require('./versao').conferir()  só verifica
const fs = require('fs'), path = require('path'), { createHash } = require('crypto');
const LAB = path.join(__dirname, '..', 'Lab'), ler = f => fs.readFileSync(path.join(LAB, f), 'utf8').replace(/\r\n/g, '\n');
const resumo = x => createHash('sha256').update(x).digest('hex').slice(0, 10);
const RE_S = /const VERSAO = '[^']*'/, RE_H = /src="script\.js[^"]*"/;
function calcular() {
  const agente = resumo(fs.readdirSync(LAB).filter(f => f.endsWith('.js') && f !== 'script.js').sort().map(f => f + ler(f)).join('\n'));
  const script = ler('script.js').replace(RE_S, `const VERSAO = '${agente}'`);
  return { script, html: ler('neuralsim-lab.html').replace(RE_H, `src="script.js?v=${resumo(script)}"`) };
}
const conferir = () => { const c = calcular(); return c.script === ler('script.js') && c.html === ler('neuralsim-lab.html'); };
module.exports = { conferir };
if (require.main === module) { const c = calcular(); fs.writeFileSync(path.join(LAB, 'script.js'), c.script); fs.writeFileSync(path.join(LAB, 'neuralsim-lab.html'), c.html); console.log('versão actualizada'); }
