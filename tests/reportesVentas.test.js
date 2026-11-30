// npm test  (cálculos del reporte de ventas y su mock)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { periodoComparacion, variacion, alturas, porcentajes, rangoMes, filasExcel } from '../js/utils/reportesVentas.js';
import { reporteVentasPrueba, datosReportePrueba } from '../js/mocks/reportes.js';
import { centavos } from '../js/utils/calculos.js';
import { fechaIso } from '../js/utils/formato.js';

test('periodoComparacion: mes completo y tramo parcial', () => {
  assert.deepEqual(periodoComparacion('2026-10-01', '2026-10-31'), { desde: '2026-09-01', hasta: '2026-09-30' });
  assert.deepEqual(periodoComparacion('2026-03-01', '2026-03-31'), { desde: '2026-02-01', hasta: '2026-02-28' });
  assert.deepEqual(periodoComparacion('2026-11-01', '2026-11-12'), { desde: '2026-10-01', hasta: '2026-10-12' });
  assert.deepEqual(periodoComparacion('2026-01-01', '2026-01-31'), { desde: '2025-12-01', hasta: '2025-12-31' });
});

test('variacion: 1 decimal, null con 0, signo negativo', () => {
  assert.equal(variacion(108, 100), 8);
  assert.equal(variacion(90, 100), -10);
  assert.equal(variacion(5, 0), null);
  assert.equal(variacion(100, 300), -66.7);
});

test('alturas: relativo al máximo; todos en 0', () => {
  const r = alturas([{ total: 50 }, { total: 100 }, { total: 100 }, { total: 0 }]);
  assert.deepEqual(r.map((d) => d.pct), [50, 100, 100, 0]);
  assert.deepEqual(r.map((d) => d.maximo), [false, true, false, false]);
  const ceros = alturas([{ total: 0 }, { total: 0 }]);
  assert.ok(ceros.every((d) => d.pct === 0 && !d.maximo));
});

test('porcentajes: sobre la suma', () => {
  assert.deepEqual(porcentajes([{ monto: 75 }, { monto: 25 }]).map((f) => f.pct), [75, 25]);
  assert.deepEqual(porcentajes([{ monto: 1 }, { monto: 2 }]).map((f) => f.pct), [33.3, 66.7]);
  assert.deepEqual(porcentajes([]), []);
});

test('rangoMes: mes pasado completo, mes en curso hasta hoy', () => {
  const hoy = new Date(2026, 10, 12);
  assert.deepEqual(rangoMes('2026-10', hoy), { desde: '2026-10-01', hasta: '2026-10-31' });
  assert.deepEqual(rangoMes('2026-11', hoy), { desde: '2026-11-01', hasta: '2026-11-12' });
  assert.deepEqual(rangoMes('2026-02', hoy), { desde: '2026-02-01', hasta: '2026-02-28' });
});

test('filasExcel: bloques separados por fila vacía', () => {
  const r = reporteVentasPrueba(fechaIso(undefined, -10), fechaIso(undefined, -1));
  const filas = filasExcel(r);
  const titulos = filas.filter((f, i) => f.length === 1 && filas[i - 1]?.length === 0).map((f) => f[0]);
  assert.deepEqual(titulos, ['Ventas por día', 'Formas de pago', 'Por persona', 'Servicios más vendidos', 'Productos más vendidos']);
  assert.deepEqual(filas[0], ['Reporte de ventas']);
  assert.deepEqual(filas[3], ['Ventas', r.ventas]);
  assert.ok(filas.every((f) => Array.isArray(f)));
});

test('reporte de prueba: las cuentas cuadran', () => {
  const desde = fechaIso(undefined, -60);
  const hasta = fechaIso(undefined, -1);
  const r = reporteVentasPrueba(desde, hasta);
  const suma = (l, f) => centavos(l.reduce((a, x) => a + f(x), 0));
  assert.equal(centavos(r.servicios + r.productos - r.reembolsos), r.ventas);
  assert.equal(suma(r.porDia, (d) => d.total), centavos(r.servicios + r.productos));
  assert.equal(suma(r.formasPago, (f) => f.monto), centavos(r.servicios + r.productos));
  assert.equal(r.porDia.length, 60);
  assert.ok(r.numeroVentas > 0 && r.ticketPromedio > 0);
  assert.ok(r.masVendidos.servicios.length <= 5);
});

test('reporte de prueba: ANULADA no cuenta y es determinista', () => {
  const { ventas } = datosReportePrueba();
  const anuladas = ventas.filter((v) => v.estado === 'ANULADA');
  assert.ok(anuladas.length > 0);
  const desde = fechaIso(undefined, -120);
  const hasta = fechaIso();
  const r = reporteVentasPrueba(desde, hasta);
  assert.equal(r.numeroVentas, ventas.filter((v) => v.estado === 'COBRADA').length);
  assert.deepEqual(reporteVentasPrueba(desde, hasta), r);
});

test('reporte de prueba: 400 con fechas que no sirven', () => {
  const campos = (d, h) => assert.throws(() => reporteVentasPrueba(d, h), (e) => e.estado === 400 && Boolean(e.detalle.campos));
  campos('2026-11-30', '2026-11-01');
  campos('2026-13-01', '2026-11-01');
  campos('2025-01-01', '2026-11-01');
});
