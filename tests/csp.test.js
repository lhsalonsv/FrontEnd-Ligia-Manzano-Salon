// npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// La CSP de Vercel bloquea style="…" y en local no se nota: se usa data-estilo con js/utils/estilos.js
test('CSP: ninguna pantalla usa style="…" y las que usan data-estilo importan estilos.js', () => {
  const lista = (dir, ext) => readdirSync(dir).filter((f) => f.endsWith(ext)).map((f) => `${dir}/${f}`);
  for (const f of [...lista('.', '.html'), ...lista('js/controllersWeb', '.js')]) {
    const texto = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!/\sstyle="/.test(texto), `${f} usa style="…"`);
    if (f.endsWith('.js') && texto.includes('data-estilo=')) assert.match(texto, /estilos\.js|hojas\.js/, `${f} no importa estilos.js`);
  }
});
