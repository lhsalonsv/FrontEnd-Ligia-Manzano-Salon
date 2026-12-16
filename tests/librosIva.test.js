import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conFilasDelLibro } from '../js/utils/librosIva.js';

const anulado = (tipoDocumento, fechaDocumento, n) => ({
  idDte: n, tipoDocumento, fecha: '2026-11-20', fechaDocumento, numeroResolucion: `DTE-${tipoDocumento}-M001P001-${n}`, serie: 'S', codigoGeneracion: `A-${n}`,
});
const datos = {
  periodo: '2026-11',
  ventasContribuyentes: [{ correlativo: 1, fecha: '2026-11-05', totalVentas: 127.77, ivaRetenido: 1.13, lineaCsv: 'a' }, { correlativo: 2, fecha: '2026-11-18', totalVentas: 25.45, ivaRetenido: 0, lineaCsv: 'b' }],
  compras: [{ correlativo: 1, fecha: '2026-11-10', totalDocumento: 5, lineaCsv: 'c' }],
  anulados: [anulado('03', '2026-11-12', 7), anulado('03', '2026-10-30', 8), anulado('01', '2026-11-12', 9)],
};

test('un CCF anulado en su mismo mes sale en el libro en 0; el de otro mes y las facturas no', () => {
  const { ventasContribuyentes: v } = conFilasDelLibro(datos);
  assert.deepEqual(v.map((r) => [r.correlativo, r.fecha, r.nombre ?? '']), [[1, '2026-11-05', ''], [2, '2026-11-12', 'ANULADO'], [3, '2026-11-18', '']]);
  assert.equal(v[1].numeroResolucion, 'DTE03M001P0017');
  assert.equal(v[1].ventasGravadas + v[1].debitoFiscal + v[1].totalVentas, 0);
  assert.deepEqual(v.filter((r) => r.lineaCsv !== null).map((r) => r.lineaCsv), ['a', 'b']); // el archivo de Hacienda no cambia
});

test('las liquidaciones van en el libro de compras solo con el anticipo', () => {
  const anticipos = [{ idLiquidacion: 4, fecha: '2026-11-03', nit: '1', dui: '', nrc: '2', nombre: 'Banco', numeroDocumento: 'C', montoSujeto: 100, anticipoIva: 2 }];
  const { compras } = conFilasDelLibro({ ...datos, anticipos });
  assert.deepEqual(compras.map((r) => [r.correlativo, r.totalDocumento, r.anticipoIva ?? 0, r.lineaCsv]), [[1, 0, 2, null], [2, 5, 0, 'c']]);
});

test('sin la lista de anticipos (API anterior a la 1.14) el libro de compras queda igual', () => {
  assert.equal(conFilasDelLibro(datos).compras, datos.compras);
});

test('el total del libro de contribuyentes lleva restado el IVA retenido (ejemplo del auditor)', () => {
  const { ventasContribuyentes: v } = conFilasDelLibro({ ...datos, anulados: [] });
  assert.deepEqual(v.map((r) => [r.totalVentas, r.lineaCsv]), [[126.64, 'a'], [25.45, 'b']]); // 113.07 + 14.70 − 1.13
});
