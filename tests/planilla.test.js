import test from 'node:test';
import assert from 'node:assert/strict';
import { quincenaDe, quincenaSiguiente, quincenaAnterior, diasTrabajados, rentaQuincenal, lineaPlanilla, totalesPlanilla, tocaRecalculo, aguinaldo, quincena25 } from '../js/utils/planilla.js';
import { centavos } from '../js/utils/calculos.js';

// js/config.js (de donde sale ApiError) lee window.location
globalThis.window = { location: { hostname: 'localhost' } };
const { estadoPlanillaPrueba, vistaQuincena, cerrarQuincena, reabrirQuincena, guardarAjuste, vistaPrestacion, pagarPrestacion } = await import('../js/mocks/planilla.js');

const reglas = { isssEmpleadoPct: 3, isssTopeMensual: 1000, afpEmpleadoPct: 7.25 };
const quincena = { inicio: '2026-10-16', fin: '2026-10-31' };
const empleado = (sueldoBaseMensual, extra) => ({ sueldoBaseMensual, fechaIngreso: '2020-01-01', fechaBaja: null, afpAdministradora: 'CRECER', numeroIsss: '1', ...extra });
const linea = (sueldo, o = {}, extra = {}) => lineaPlanilla(empleado(sueldo, extra), { quincena, reglas, ...o });

test('las quincenas van del 1 al 15 y del 16 al fin de mes', () => {
  assert.deepEqual(quincenaDe('2026-12-15'), { inicio: '2026-12-01', fin: '2026-12-15' });
  assert.deepEqual(quincenaDe('2028-02-20'), { inicio: '2028-02-16', fin: '2028-02-29' });
  assert.deepEqual(quincenaSiguiente({ fin: '2026-12-31' }), { inicio: '2027-01-01', fin: '2027-01-15' });
  assert.deepEqual(quincenaAnterior({ inicio: '2027-01-01' }), { inicio: '2026-12-16', fin: '2026-12-31' });
});

test('toda quincena completa vale 15 días; a medias se restan los que faltan', () => {
  const q2 = (m, fin) => ({ inicio: `2027-${m}-16`, fin: `2027-${m}-${fin}` });
  const d = (fechaIngreso, fechaBaja, q) => diasTrabajados({ fechaIngreso, fechaBaja }, q);
  assert.equal(d('2020-01-01', null, q2('01', 31)), 15);
  assert.equal(d('2020-01-01', null, q2('02', 28)), 15);
  assert.equal(d('2027-01-20', null, q2('01', 31)), 11); // del 20 al 30
  assert.equal(d('2027-01-31', null, q2('01', 31)), 1);
  assert.equal(d('2020-01-01', '2027-01-20', q2('01', 31)), 5);
  assert.equal(d('2020-01-01', '2027-01-30', q2('01', 31)), 15); // el 31 no se descuenta
  assert.equal(d('2020-01-01', '2027-01-31', q2('01', 31)), 15);
  assert.equal(d('2020-01-01', '2027-02-28', q2('02', 28)), 15);
  assert.equal(d('2027-01-05', '2027-01-10', { inicio: '2027-01-01', fin: '2027-01-15' }), 6);
  assert.equal(d('2027-02-01', null, q2('01', 31)), 0);
  assert.equal(d('2020-01-01', '2027-01-15', q2('01', 31)), 0);
});

test('los casos del contrato salen al centavo', () => {
  // Montos inventados. [sueldo mensual, comisiones, vacación, otros descuentos] → [devengado, AFP, ISSS, renta, líquido]
  for (const [[sueldo, comisiones, conVacacion, otrosDescuentos], esperado] of [
    [[408.8, 0, false, 0], [204.4, 14.82, 6.13, 0, 183.45]],
    [[600, 0, false, 15], [300, 21.75, 9, 0, 254.25]],
    [[600, 40, true, 0], [430, 31.18, 12.9, 19.92, 366]],
    [[600, 250, false, 0], [550, 39.88, 15, 39.5, 455.62]], // pasa el tope del ISSS
    [[500, 90, false, 0], [340, 24.65, 10.2, 11.85, 293.3]], // renta 11.845: medio centavo hacia arriba
  ]) {
    const l = linea(sueldo, { comisiones, ajuste: { diasTrabajados: null, conVacacion, otrosDescuentos, renta: null } });
    assert.deepEqual([l.devengado, l.afp, l.isss, l.renta, l.liquido], esperado);
  }
});

test('renta: los bordes de la tabla quincenal y el tope del ISSS', () => {
  assert.deepEqual([275, 275.01, 447.62, 447.63, 1019.05, 1019.06].map(rentaQuincenal), [0, 8.83, 26.09, 30, 144.29, 144.28]);
  assert.equal(linea(1400).isss, 15); // 3 % de 500
  assert.equal(linea(1400).afp, 50.75); // sin tope
});

test('ajustes de la contadora, empleados sin AFP o ISSS y reversiones', () => {
  const l = linea(500, { ajuste: { diasTrabajados: 10, conVacacion: false, otrosDescuentos: 0, renta: 4.5 } });
  assert.deepEqual([l.diasSistema, l.diasTrabajados, l.salario, l.renta, l.rentaSistema, l.rentaManual], [15, 10, 166.67, 4.5, 0, true]);
  const sin = linea(500, {}, { afpAdministradora: null, numeroIsss: null });
  assert.deepEqual([sin.isss, sin.afp, sin.liquido], [0, 0, 250]);
  const negativa = linea(408.8, { comisiones: -10 }); // se anuló una factura de la quincena anterior
  assert.deepEqual([negativa.devengado, negativa.isss, negativa.afp], [194.4, 5.83, 14.09]);
  assert.deepEqual(totalesPlanilla([l, sin]).liquido, 395.09);
  assert.deepEqual([tocaRecalculo('2026-12-16'), tocaRecalculo('2026-12-01'), tocaRecalculo('2027-06-16')], [true, false, true]);
});

test('aguinaldo: 15, 19 o 21 días según la antigüedad al 12 de diciembre', () => {
  const a = (fechaIngreso, anio = 2026) => aguinaldo({ fechaIngreso, sueldoBaseMensual: 408.8 }, anio);
  assert.equal(a('2023-03-06').monto, 258.91);
  assert.equal(a('2023-12-12').factor, 19); // cumple 3 años ese día
  assert.equal(a('2023-12-13').factor, 15);
  assert.equal(a('2016-12-12').factor, 21);
  assert.equal(a('2025-12-12').monto, 204.4);
  assert.deepEqual([a('2026-02-03').diasComputados, a('2026-02-03').factor, a('2026-02-03').monto], [312, 12.82, 174.69]);
  assert.equal(a('2026-12-12'), null);
});

test('Quincena 25: media mensualidad o proporcional a los días', () => {
  const q = (fechaIngreso, sueldoBaseMensual = 408.8) => quincena25({ fechaIngreso, sueldoBaseMensual }, 2027);
  assert.deepEqual([q('2023-03-06').monto, q('2026-01-15').completo], [204.4, true]);
  assert.deepEqual([q('2026-02-03').diasComputados, q('2026-02-03').monto], [346, 193.76]);
  assert.equal(q('2027-01-15'), null);
  assert.equal(q('2023-03-06', 1500.01), null);
  assert.equal(q('2023-03-06', 1500).monto, 750);
});

// --- Datos de prueba: las reglas que también cumple la API -----------------------------------
const p = () => estadoPlanillaPrueba('2026-12-17');
const codigo = (c) => (e) => e.detalle?.codigo === c || e.codigo === c;

test('abre en la quincena que toca cerrar y descuenta lo anulado de la anterior', () => {
  const v = vistaQuincena(p());
  assert.deepEqual([v.inicio, v.fin, v.estado, v.porCerrar], ['2026-12-01', '2026-12-15', 'ABIERTA', '2026-12-01']);
  assert.deepEqual(v.empleados.map((e) => e.nombre), ['Daniela Cruz', 'Karla Méndez', 'Marta Hernández', 'Sofía Rivas']); // ni la dueña ni quien ya salió
  const karla = v.empleados[1];
  assert.equal(karla.comisionServicios, 74.78); // 81.42 − 6.64 de la anulada
  assert.equal(karla.comisiones, 80.78);
  assert.equal(v.totales.liquido, centavos(v.empleados.reduce((s, e) => s + e.liquido, 0)));
});

test('cerrar: en orden, con el total que se vio, y lo cerrado queda fijo', () => {
  const e = p();
  assert.throws(() => cerrarQuincena(e, '2026-12-16', { totalLiquido: 0 }, 'X'), codigo('PLANILLA_EN_ORDEN'));
  assert.throws(() => cerrarQuincena(e, '2026-12-01', { totalLiquido: 1 }, 'X'), codigo('PLANILLA_CAMBIO'));
  const { liquido } = vistaQuincena(e, '2026-12-01').totales;
  const cerrada = cerrarQuincena(e, '2026-12-01', { totalLiquido: liquido }, 'X');
  assert.deepEqual([cerrada.estado, cerrada.totales.liquido, cerrada.porCerrar], ['CERRADA', liquido, '2026-12-16']);
  assert.throws(() => guardarAjuste(e, '2026-12-01', 1, { diasTrabajados: null, conVacacion: true, otrosDescuentos: 0, renta: null, motivo: null }), codigo('PLANILLA_CERRADA'));
  // Una anulación de después de cerrar entra en la que sigue
  const vieja = e.comisiones.find((c) => c.idPlanilla === cerrada.idPlanilla && c.monto > 0);
  const antes = vistaQuincena(e, '2026-12-16').totales.comisiones;
  e.comisiones.push({ ...vieja, idComision: 9999, idPlanilla: null, fecha: '2026-12-15T17:00:00-06:00', motivo: 'ANULACION', baseSinIva: -vieja.baseSinIva, monto: -vieja.monto });
  assert.equal(vistaQuincena(e, '2026-12-01').totales.liquido, liquido);
  assert.equal(vistaQuincena(e, '2026-12-16').totales.comisiones, centavos(antes - vieja.monto));
});

test('reabrir: solo la última y sin contabilizar', () => {
  const e = p();
  assert.throws(() => reabrirQuincena(e, '2026-11-01', { motivo: 'x' }), codigo('REGLA_DE_LA_BASE'));
  assert.equal(reabrirQuincena(e, '2026-11-16', { motivo: 'x' }).estado, 'ABIERTA');
  assert.equal(vistaQuincena(e).inicio, '2026-11-16');
});

test('ajustes: piden motivo, salvo la vacación', () => {
  const e = p();
  const ajuste = { diasTrabajados: null, conVacacion: true, otrosDescuentos: 0, renta: null, motivo: null };
  assert.equal(guardarAjuste(e, '2026-12-01', 1, ajuste).empleados[1].vacacion, 61.32);
  assert.throws(() => guardarAjuste(e, '2026-12-01', 1, { ...ajuste, otrosDescuentos: 11 }), (x) => Boolean(x.detalle.campos.motivo));
  assert.throws(() => guardarAjuste(e, '2026-12-01', 1, { ...ajuste, diasTrabajados: 16, motivo: 'x' }), (x) => Boolean(x.detalle.campos.diasTrabajados));
  guardarAjuste(e, '2026-12-01', 1, { ...ajuste, conVacacion: false });
  assert.equal(vistaQuincena(e, '2026-12-01').empleados[1].ajuste, null);
});

test('prestaciones: se pagan una sola vez y desde su fecha', () => {
  const e = p();
  const v = vistaPrestacion(e, 'AGUINALDO', 2026);
  assert.deepEqual(v.empleados.map((x) => [x.nombre, x.factor, x.monto]), [['Daniela Cruz', 15, 204.4], ['Karla Méndez', 19, 258.91], ['Marta Hernández', 15, 204.4], ['Sofía Rivas', 15, 204.4]]);
  const pago = { tipo: 'AGUINALDO', anio: 2026, fechaPago: '2026-12-16', total: v.total };
  assert.throws(() => pagarPrestacion(e, { ...pago, fechaPago: '2026-12-11' }), (x) => Boolean(x.detalle.campos.fechaPago));
  assert.throws(() => pagarPrestacion(e, { ...pago, total: 1 }), codigo('PRESTACION_CAMBIO'));
  assert.equal(pagarPrestacion(e, pago).totalPendiente, 0);
  assert.throws(() => pagarPrestacion(e, { ...pago, total: 0 }), codigo('PRESTACION_PAGADA'));
  assert.equal(vistaPrestacion(e, 'QUINCENA_25', 2027).total, 817.6);
});
