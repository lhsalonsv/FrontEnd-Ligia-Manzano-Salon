// npm test  (rango de fechas de Facturación y Bitácora)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diasDe, moverRango, ajustarRango, rangoDeUrl, paramsRango, exigirRango, textoRango, SIN_RANGO } from '../js/utils/rangoFechas.js';
import { listarDtesPrueba } from '../js/mocks/facturacion.js';
import { fechaIso } from '../js/utils/formato.js';

const r = (desde, hasta = desde) => ({ desde, hasta });

test('diasDe cuenta los dos extremos', () => {
  assert.equal(diasDe(r('2026-09-01')), 1);
  assert.equal(diasDe(r('2026-09-01', '2026-09-07')), 7);
  assert.equal(diasDe(r('2026-12-28', '2027-01-03')), 7);
});

test('las flechas mueven el rango entero', () => {
  assert.deepEqual(moverRango(r('2026-09-01'), -1), r('2026-08-31'));
  assert.deepEqual(moverRango(r('2026-09-01', '2026-09-07'), 1), r('2026-09-08', '2026-09-14'));
  assert.deepEqual(moverRango(r('2026-12-01', '2026-12-31'), -1), r('2026-10-31', '2026-11-30'));
});

test('ajustarRango corrige el extremo que no se tocó', () => {
  assert.deepEqual(ajustarRango(r('2026-09-10', '2026-09-05'), 'desde'), r('2026-09-10'));
  assert.deepEqual(ajustarRango(r('2026-09-10', '2026-09-05'), 'hasta'), r('2026-09-05'));
  assert.deepEqual(ajustarRango(r('2026-01-01', '2026-03-01'), 'desde', { maximo: 31 }), r('2026-01-01', '2026-01-31'));
  assert.deepEqual(ajustarRango(r('2026-01-01', '2026-03-01'), 'hasta', { maximo: 31 }), r('2026-01-30', '2026-03-01'));
  assert.deepEqual(ajustarRango(r('2026-12-01', '2026-12-20'), 'hasta', { tope: '2026-12-10' }), r('2026-12-01', '2026-12-10'));
});

test('rangoDeUrl lee desde/hasta y el ?fecha de antes', () => {
  const p = (q) => new URLSearchParams(q);
  assert.deepEqual(rangoDeUrl(p('fecha=2026-09-01')), r('2026-09-01'));
  assert.deepEqual(rangoDeUrl(p('desde=2026-09-01&hasta=2026-09-07')), r('2026-09-01', '2026-09-07'));
  assert.deepEqual(rangoDeUrl(p('desde=2026-09-07&hasta=2026-09-01')), r('2026-09-07'));
  assert.deepEqual(rangoDeUrl(p('fecha=ayer')), r(fechaIso()));
});

test('un día pide ?fecha (la API de hoy); varios, desde y hasta', () => {
  assert.deepEqual(paramsRango(r('2026-09-01')), { fecha: '2026-09-01' });
  assert.deepEqual(paramsRango(r('2026-09-01', '2026-09-07')), { desde: '2026-09-01', hasta: '2026-09-07' });
});

test('exigirRango: si la API ignoró el rango, no se muestra lo que trajo', () => {
  const rango = r('2026-09-01', '2026-09-07');
  assert.throws(() => exigirRango({ fecha: '2026-12-10', documentos: [] }, rango), { message: SIN_RANGO });
  assert.deepEqual(exigirRango({ ...rango, documentos: [] }, rango).documentos, []);
  assert.ok(exigirRango({ fecha: '2026-09-01' }, r('2026-09-01'))); // un día: como siempre
});

test('textoRango', () => {
  const anio = new Date().getFullYear();
  assert.equal(textoRango(r(`${anio}-09-01`, `${anio}-09-07`)), 'Del 1 al 7 de septiembre');
  assert.equal(textoRango(r(`${anio}-11-28`, `${anio}-12-04`)), 'Del 28 de noviembre al 4 de diciembre');
  assert.equal(textoRango(r('2020-12-28', '2021-01-03')), 'Del 28 de diciembre de 2020 al 3 de enero de 2021');
});

test('el mock de facturación filtra por rango', () => {
  const hoy = fechaIso();
  const semana = listarDtesPrueba(r(fechaIso(new Date(), -6), hoy));
  const dia = listarDtesPrueba(r(hoy));
  assert.equal(semana.hasta, hoy);
  assert.ok(semana.documentos.length >= dia.documentos.length);
  assert.ok(semana.documentos.every((d) => d.fecEmi >= semana.desde && d.fecEmi <= hoy));
});
