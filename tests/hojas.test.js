import { test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlHoja, htmlHojaFoliada, textoSiguiente, AVISO_SIN_EMISOR } from '../js/utils/hojas.js';

const hoja = (emisor) => htmlHoja({ emisor, titulo: 'Libro', derecha: 'Mes', grilla: '1fr', columnas: [{ h: 'A', c: (r) => r }], filas: ['x'] });

test('la hoja avisa si faltan los datos del negocio en vez de caerse', () => {
  assert.match(hoja(null), new RegExp(AVISO_SIN_EMISOR));
  const conEmisor = hoja({ nombre: 'Salón', nit: '06140000000000', nrc: '1234567' });
  assert.match(conEmisor, /Salón/);
  assert.doesNotMatch(conEmisor, new RegExp(AVISO_SIN_EMISOR));
});

test('sobre hojas ya foliadas, el folio no se imprime y queda libre su espacio', () => {
  const base = { emisor: null, titulo: 'Libro', derecha: 'Mes', folio: 7, grilla: '1fr', columnas: [{ h: 'A', c: (r) => r }], filas: ['x'] };
  assert.match(htmlHoja(base), /Folio 7/);
  const encima = htmlHoja({ ...base, sobre: true });
  assert.doesNotMatch(encima, /Folio 7/);
  assert.match(encima, /hoja-franja[^>]*print:invisible/);
  assert.match(htmlHojaFoliada({ emisor: { nombre: 'Salón' }, libro: 'Libro de compras', folio: 2 }), /Libro de compras[\s\S]*Salón[\s\S]*0000002/);
  assert.equal(textoSiguiente({ sobre: true, folio: 2 }, 3), 'Ponga en la impresora las hojas con folio 2 a 4.');
  assert.equal(textoSiguiente({ sobre: false, folio: 2 }, 3), 'Siguiente folio: 5');
});
