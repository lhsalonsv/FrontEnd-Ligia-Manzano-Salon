import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { enlaceAyuda } from '../js/utils/ayuda.js';

test('enlaceAyuda: acción, subvista de la URL o capítulo de la página', () => {
  assert.equal(enlaceAyuda('empleados.html'), 'ayuda/empleados.html');
  assert.equal(enlaceAyuda('empleados.html', '', 'dar-de-baja'), 'ayuda/empleados.html#dar-de-baja');
  assert.equal(enlaceAyuda('partidas.html'), 'ayuda/contabilidad.html#partidas');
  assert.equal(enlaceAyuda('comisiones.html', '?vista=AGUINALDO'), 'ayuda/comisiones.html#aguinaldo');
  assert.equal(enlaceAyuda('comisiones.html', '?vista=otra'), 'ayuda/comisiones.html');
  assert.equal(enlaceAyuda('configuracion.html', '?seccion=usuarios', 'x'), 'ayuda/configuracion.html#x'); // la acción manda
  assert.equal(enlaceAyuda('desconocida.html'), 'ayuda/index.html');
});

// Si el manual cambia un título, el ancla deja de existir: esta prueba lo avisa (vuelva a correr manual/generar-html.js)
test('ayuda: cada capítulo y cada ancla que usa el sistema existe en ayuda/', () => {
  const ids = (archivo) => new Set([...readFileSync(`ayuda/${archivo}`, 'utf8').matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
  const revisar = (enlace, origen) => {
    const [archivo, ancla] = enlace.replace('ayuda/', '').split('#');
    assert.ok(existsSync(`ayuda/${archivo}`), `${origen}: falta ayuda/${archivo}`);
    if (ancla) assert.ok(ids(archivo).has(ancla), `${origen}: ayuda/${archivo} no tiene #${ancla}`);
  };
  const paginas = readdirSync('.').filter((f) => f.endsWith('.html') && !f.includes('imprimir') && f !== 'index.html' && f !== 'cambiar-contrasena.html');
  for (const p of paginas) {
    assert.notEqual(enlaceAyuda(p), 'ayuda/index.html', `${p} no tiene capítulo en js/utils/ayuda.js`);
    revisar(enlaceAyuda(p), p);
  }
  for (const [p, q] of [['comisiones.html', 'vista=comisiones'], ['comisiones.html', 'vista=planilla'], ['comisiones.html', 'vista=QUINCENA_25'],
    ['comisiones.html', 'vista=AGUINALDO'], ['configuracion.html', 'seccion=negocio'], ['configuracion.html', 'seccion=reglas'],
    ['configuracion.html', 'seccion=usuarios'], ['reportes.html', 'vista=resumen'], ['reportes.html', 'vista=contador']]) revisar(enlaceAyuda(p, `?${q}`), `${p}?${q}`);
  // data-ayuda de los controladores: el capítulo es el de su página
  const pagina = { agenda: 'agenda', clientes: 'clientes', compras: 'compras', empleados: 'empleados', facturacion: 'facturacion', inventario: 'inventario',
    inventarioFisico: 'inventario-fisico', liquidaciones: 'liquidaciones-tarjeta', pos: 'pos', servicios: 'servicios' };
  for (const [ctrl, p] of Object.entries(pagina)) {
    const fuente = readFileSync(`js/controllersWeb/${ctrl}Controller.js`, 'utf8');
    for (const [, ancla] of fuente.matchAll(/data-ayuda="([^"]+)"/g)) revisar(enlaceAyuda(`${p}.html`, '', ancla), `${ctrl}Controller`);
  }
});
