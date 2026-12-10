import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rangoPagina } from '../js/utils/paginador.js';

test('paginador: no aparece si todo cabe en una página', () => {
  assert.equal(rangoPagina({ pagina: 0, tamano: 50, total: 0 }), null);
  assert.equal(rangoPagina({ pagina: 0, tamano: 50, total: 50 }), null);
  assert.equal(rangoPagina({ pagina: 0, tamano: 100, total: 99 }), null);
});

test('paginador: rango y botones de cada página', () => {
  assert.deepEqual(rangoPagina({ pagina: 0, tamano: 50, total: 51 }), { desde: 1, hasta: 50, anterior: false, siguiente: true });
  assert.deepEqual(rangoPagina({ pagina: 1, tamano: 50, total: 132 }), { desde: 51, hasta: 100, anterior: true, siguiente: true });
  assert.deepEqual(rangoPagina({ pagina: 2, tamano: 50, total: 132 }), { desde: 101, hasta: 132, anterior: true, siguiente: false });
});
